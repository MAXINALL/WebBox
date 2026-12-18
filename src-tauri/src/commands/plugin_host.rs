//! 插件宿主命令（Plugin Host-Command）执行器。
//!
//! 将运行外部命令的能力收束到插件 `manifest.json` 的 `hostCommands` 声明中，
//! 执行前校验插件启用状态、路径沙箱与参数 schema，并通过 stdin/环境变量传参。

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::Deserialize;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

use super::plugin::validate_plugin_name;

const MAX_CMD_OUTPUT_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Deserialize)]
struct HostManifest {
    #[serde(default, rename = "hostCommands")]
    host_commands: Vec<HostCommandDef>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HostCommandDef {
    name: String,
    runtime: String,
    #[serde(default)]
    script: Option<String>,
    #[serde(default)]
    program: Option<String>,
    #[serde(default)]
    args_template: Vec<String>,
    #[serde(default)]
    params: HashMap<String, ParamRule>,
    #[serde(default)]
    timeout_secs: Option<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParamRule {
    #[serde(default, rename = "type")]
    ty: Option<String>,
    #[serde(default)]
    required: bool,
    #[serde(default)]
    max_len: Option<usize>,
    #[serde(default)]
    min: Option<f64>,
    #[serde(default)]
    max: Option<f64>,
    #[serde(default)]
    allowed: Option<Vec<serde_json::Value>>,
}

fn is_plugin_disabled(name: &str) -> bool {
    let _lock = crate::commands::shared_fs::SHARED_DATA_LOCK.lock().ok();
    let f = crate::config::config_dir()
        .join("shared_data")
        .join("_disabled_plugins.json");
    if let Ok(c) = std::fs::read_to_string(&f) {
        if let Ok(list) = serde_json::from_str::<Vec<String>>(&c) {
            return list.iter().any(|p| p == name);
        }
    }
    false
}

fn validate_params(
    schema: &HashMap<String, ParamRule>,
    params: &serde_json::Value,
) -> Result<(), String> {
    let empty = serde_json::Map::new();
    let obj = match params {
        serde_json::Value::Object(m) => m,
        serde_json::Value::Null => &empty,
        _ => return Err("params 必须是对象".into()),
    };

    for k in obj.keys() {
        if !schema.contains_key(k) {
            return Err(format!("未声明的参数: {}", k));
        }
    }

    for (key, rule) in schema {
        match obj.get(key) {
            None => {
                if rule.required {
                    return Err(format!("缺少必填参数: {}", key));
                }
            }
            Some(v) => validate_one(key, rule, v)?,
        }
    }
    Ok(())
}

fn validate_one(key: &str, rule: &ParamRule, v: &serde_json::Value) -> Result<(), String> {
    if let Some(ty) = &rule.ty {
        let ok = match ty.as_str() {
            "string" => v.is_string(),
            "number" => v.is_number(),
            "bool" | "boolean" => v.is_boolean(),
            other => return Err(format!("参数 {} 声明了不支持的类型 {}", key, other)),
        };
        if !ok {
            return Err(format!("参数 {} 类型应为 {}", key, ty));
        }
    }
    if let Some(s) = v.as_str() {
        if let Some(ml) = rule.max_len {
            if s.chars().count() > ml {
                return Err(format!("参数 {} 超过最大长度 {}", key, ml));
            }
        }
    }
    if let Some(n) = v.as_f64() {
        if let Some(mn) = rule.min {
            if n < mn {
                return Err(format!("参数 {} 小于最小值 {}", key, mn));
            }
        }
        if let Some(mx) = rule.max {
            if n > mx {
                return Err(format!("参数 {} 大于最大值 {}", key, mx));
            }
        }
    }
    if let Some(allowed) = &rule.allowed {
        let matched = allowed.iter().any(|a| match (a.as_f64(), v.as_f64()) {
            (Some(x), Some(y)) => (x - y).abs() < f64::EPSILON,
            _ => a == v,
        });
        if !matched {
            return Err(format!("参数 {} 不在允许取值范围内", key));
        }
    }
    Ok(())
}

fn resolve_script_path(
    plugin_dir: &Path,
    plugin_dir_canon: &Path,
    script_rel: &str,
) -> Result<PathBuf, String> {
    if script_rel.contains("..")
        || script_rel.contains(':')
        || script_rel.starts_with('/')
        || script_rel.starts_with('\\')
    {
        return Err("非法脚本路径".into());
    }
    let resolved = plugin_dir
        .join(script_rel)
        .canonicalize()
        .map_err(|e| format!("解析脚本路径失败: {}", e))?;
    if !resolved.starts_with(plugin_dir_canon) {
        return Err("脚本路径越出插件目录".into());
    }
    Ok(resolved)
}

fn parse_command_output(output: String) -> serde_json::Value {
    let trimmed = output.trim();
    if !trimmed.is_empty() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
            return v;
        }
    }
    serde_json::Value::String(output)
}

pub async fn run_plugin_host_command(
    plugin: String,
    command: String,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    validate_plugin_name(&plugin)?;

    tokio::task::spawn_blocking(move || -> Result<serde_json::Value, String> {
        if is_plugin_disabled(&plugin) {
            return Err(format!("插件已禁用: {}", plugin));
        }

        let plugin_dir = crate::config::config_dir().join("plugins").join(&plugin);
        let manifest_path = plugin_dir.join("manifest.json");
        if !manifest_path.exists() {
            return Err(format!("找不到插件: {}", plugin));
        }
        let content = std::fs::read_to_string(&manifest_path)
            .map_err(|e| format!("读取 manifest 失败: {}", e))?;
        let manifest: HostManifest =
            serde_json::from_str(&content).map_err(|e| format!("解析 manifest 失败: {}", e))?;

        let def = manifest
            .host_commands
            .into_iter()
            .find(|c| c.name == command)
            .ok_or_else(|| format!("未注册的插件命令: {}.{}", plugin, command))?;

        validate_params(&def.params, &params)?;
        let params_json = serde_json::to_string(&params).unwrap_or_else(|_| "{}".to_string());

        let plugin_dir_canon = plugin_dir
            .canonicalize()
            .map_err(|e| format!("解析插件目录失败: {}", e))?;

        let timeout = Duration::from_secs(def.timeout_secs.unwrap_or(30).clamp(1, 300));
        let runtime = def.runtime.to_lowercase();
        let output = match runtime.as_str() {
            "powershell" => {
                let script_rel = def
                    .script
                    .ok_or_else(|| "powershell 命令缺少 script 字段".to_string())?;
                let resolved = resolve_script_path(&plugin_dir, &plugin_dir_canon, &script_rel)?;
                let script_str = resolved.to_string_lossy().to_string();
                exec_powershell(&script_str, &params_json, timeout)?
            }
            "process" => {
                let program = def
                    .program
                    .ok_or_else(|| "process 命令缺少 program 字段".to_string())?;
                exec_process(&program, &def.args_template, &params_json, timeout)?
            }
            other => return Err(format!("不支持的 runtime: {}", other)),
        };

        Ok(parse_command_output(output))
    })
    .await
    .map_err(|e| format!("任务执行失败: {}", e))?
}

#[tauri::command]
pub async fn invoke_plugin_command(
    plugin: String,
    command: String,
    mut params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    if params.is_null() {
        params = serde_json::Value::Object(serde_json::Map::new());
    }
    run_plugin_host_command(plugin, command, params).await
}

fn kill_process_tree(child: &mut std::process::Child) {
    #[cfg(target_os = "windows")]
    {
        let pid = child.id().to_string();
        let mut kill_cmd = std::process::Command::new("taskkill");
        kill_cmd.args(["/F", "/T", "/PID", &pid]);
        kill_cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        let _ = kill_cmd.output();
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn wait_child_with_timeout(
    mut child: std::process::Child,
    timeout: Duration,
) -> Result<std::process::Output, String> {
    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let out_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(pipe) = stdout_pipe {
            let _ = pipe.take(MAX_CMD_OUTPUT_BYTES).read_to_end(&mut buf);
        }
        buf
    });
    let err_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(pipe) = stderr_pipe {
            let _ = pipe.take(MAX_CMD_OUTPUT_BYTES).read_to_end(&mut buf);
        }
        buf
    });

    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if start.elapsed() >= timeout {
                    kill_process_tree(&mut child);
                    let _ = out_handle.join();
                    let _ = err_handle.join();
                    return Err(format!("命令执行超时（超过 {} 秒）", timeout.as_secs()));
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(e) => {
                kill_process_tree(&mut child);
                let _ = out_handle.join();
                let _ = err_handle.join();
                return Err(format!("等待进程状态失败: {}", e));
            }
        }
    };

    let stdout = out_handle.join().unwrap_or_default();
    let stderr = err_handle.join().unwrap_or_default();
    Ok(std::process::Output {
        status,
        stdout,
        stderr,
    })
}

fn spawn_and_wait(
    mut cmd: std::process::Command,
    params_json: &str,
    timeout: Duration,
    label: &str,
) -> Result<String, String> {
    cmd.env("WEBBOX_PARAMS", params_json);
    cmd.stdin(Stdio::piped());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动{}失败: {}", label, e))?;

    let stdin_handle = child.stdin.take().map(|mut si| {
        let payload = params_json.as_bytes().to_vec();
        std::thread::spawn(move || {
            let _ = si.write_all(&payload);
        })
    });

    let out = wait_child_with_timeout(child, timeout);
    if let Some(h) = stdin_handle {
        let _ = h.join();
    }
    finalize_output(out?)
}

fn exec_powershell(script_path: &str, params_json: &str, timeout: Duration) -> Result<String, String> {
    let mut cmd = std::process::Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script_path,
    ]);
    spawn_and_wait(cmd, params_json, timeout, " PowerShell ")
}

fn exec_process(
    program: &str,
    args: &[String],
    params_json: &str,
    timeout: Duration,
) -> Result<String, String> {
    let mut cmd = std::process::Command::new(program);
    cmd.args(args);
    spawn_and_wait(cmd, params_json, timeout, &format!("进程 '{}'", program))
}

fn finalize_output(out: std::process::Output) -> Result<String, String> {
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    if out.status.success() {
        Ok(stdout)
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).to_string();
        let code = out
            .status
            .code()
            .map(|c| c.to_string())
            .unwrap_or_else(|| "未知".to_string());
        Err(format!("命令失败(code={}): {}{}", code, stdout, stderr))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn rule(ty: Option<&str>, required: bool) -> ParamRule {
        ParamRule {
            ty: ty.map(|s| s.to_string()),
            required,
            max_len: None,
            min: None,
            max: None,
            allowed: None,
        }
    }

    #[test]
    fn plugin_name_rejects_traversal() {
        for bad in ["", ".", "..", "a/b", r"a\b", "c:", "../evil", r"..\evil"] {
            assert!(validate_plugin_name(bad).is_err(), "应拒绝插件名: {:?}", bad);
        }
    }

    #[test]
    fn plugin_name_accepts_plain() {
        assert!(validate_plugin_name("music-widgets").is_ok());
        assert!(validate_plugin_name("plugin_123").is_ok());
    }

    #[test]
    fn params_reject_undeclared_key() {
        let schema = HashMap::new();
        let err = validate_params(&schema, &json!({ "x": 1 })).unwrap_err();
        assert!(err.contains("未声明的参数"), "{}", err);
    }

    #[test]
    fn params_missing_required() {
        let mut schema = HashMap::new();
        schema.insert("a".to_string(), rule(Some("string"), true));
        let err = validate_params(&schema, &json!({})).unwrap_err();
        assert!(err.contains("缺少必填"), "{}", err);
    }

    #[test]
    fn params_type_mismatch() {
        let mut schema = HashMap::new();
        schema.insert("n".to_string(), rule(Some("number"), false));
        let err = validate_params(&schema, &json!({ "n": "abc" })).unwrap_err();
        assert!(err.contains("类型"), "{}", err);
    }

    #[test]
    fn params_unknown_type_rejected() {
        let mut schema = HashMap::new();
        schema.insert("n".to_string(), rule(Some("object"), false));
        let err = validate_params(&schema, &json!({ "n": {} })).unwrap_err();
        assert!(err.contains("不支持的类型"), "{}", err);
    }

    #[test]
    fn params_maxlen_exceeded() {
        let mut r = rule(Some("string"), false);
        r.max_len = Some(3);
        let mut schema = HashMap::new();
        schema.insert("s".to_string(), r);
        let err = validate_params(&schema, &json!({ "s": "abcd" })).unwrap_err();
        assert!(err.contains("最大长度"), "{}", err);
    }

    #[test]
    fn params_min_max_range() {
        let mut r = rule(Some("number"), false);
        r.min = Some(0.0);
        r.max = Some(100.0);
        let mut schema = HashMap::new();
        schema.insert("v".to_string(), r);
        let e_hi = validate_params(&schema, &json!({ "v": 200 })).unwrap_err();
        assert!(e_hi.contains("大于最大值"), "{}", e_hi);
        let e_lo = validate_params(&schema, &json!({ "v": -1 })).unwrap_err();
        assert!(e_lo.contains("小于最小值"), "{}", e_lo);
    }

    #[test]
    fn params_allowed_enum() {
        let mut r = rule(Some("string"), false);
        r.allowed = Some(vec![json!("a"), json!("b")]);
        let mut schema = HashMap::new();
        schema.insert("mode".to_string(), r);
        let err = validate_params(&schema, &json!({ "mode": "c" })).unwrap_err();
        assert!(err.contains("允许取值"), "{}", err);
        assert!(validate_params(&schema, &json!({ "mode": "a" })).is_ok());

        let mut rn = rule(Some("number"), false);
        rn.allowed = Some(vec![json!(1.0)]);
        let mut n_schema = HashMap::new();
        n_schema.insert("num".to_string(), rn);
        assert!(validate_params(&n_schema, &json!({ "num": 1 })).is_ok());
    }

    #[test]
    fn params_null_ok_when_no_required() {
        let mut schema = HashMap::new();
        schema.insert("opt".to_string(), rule(Some("string"), false));
        assert!(validate_params(&schema, &serde_json::Value::Null).is_ok());
    }

    #[test]
    fn params_valid_passes() {
        let mut r_s = rule(Some("string"), true);
        r_s.max_len = Some(10);
        let mut r_n = rule(Some("number"), false);
        r_n.min = Some(0.0);
        r_n.max = Some(100.0);
        let mut schema = HashMap::new();
        schema.insert("text".to_string(), r_s);
        schema.insert("vol".to_string(), r_n);
        assert!(validate_params(&schema, &json!({ "text": "hi", "vol": 50 })).is_ok());
    }

    #[test]
    fn script_path_rejects_escape() {
        let dir = std::env::temp_dir();
        let canon = dir.canonicalize().unwrap();
        for bad in ["../evil.ps1", "a/../../evil.ps1", "/abs.ps1", r"\abs.ps1", "c:evil.ps1"] {
            assert!(
                resolve_script_path(&dir, &canon, bad).is_err(),
                "应拒绝脚本路径: {:?}",
                bad
            );
        }
    }

    #[test]
    fn script_path_accepts_inside() {
        let base = std::env::temp_dir().join(format!("webbox_test_{}", std::process::id()));
        let scripts = base.join("scripts");
        std::fs::create_dir_all(&scripts).unwrap();
        std::fs::write(scripts.join("ok.ps1"), "# test").unwrap();
        let canon = base.canonicalize().unwrap();
        let resolved = resolve_script_path(&base, &canon, "scripts/ok.ps1").unwrap();
        assert!(resolved.starts_with(&canon), "解析路径应落在插件目录内");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn parse_output_json_and_text() {
        let json_str = serde_json::to_string(&json!({ "a": 1 })).unwrap();
        assert_eq!(parse_command_output(json_str), json!({ "a": 1 }));
        assert_eq!(parse_command_output("hello world".to_string()), json!("hello world"));
        assert_eq!(parse_command_output(String::new()), json!(""));
    }

    #[test]
    fn params_bool_type() {
        let mut schema = HashMap::new();
        schema.insert("flag".to_string(), rule(Some("bool"), false));
        assert!(validate_params(&schema, &json!({ "flag": true })).is_ok());
        assert!(validate_params(&schema, &json!({ "flag": "yes" })).is_err());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn process_execution_respects_timeout() {
        let args = vec![
            "-NoProfile".to_string(),
            "-NonInteractive".to_string(),
            "-Command".to_string(),
            "Start-Sleep -Seconds 5".to_string(),
        ];
        let err = exec_process("powershell", &args, "{}", Duration::from_secs(1)).unwrap_err();
        assert!(err.contains("超时"), "实际返回: {}", err);
    }
}
