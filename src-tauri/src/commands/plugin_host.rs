//! 插件宿主命令（Plugin Host-Command）执行器。
//!
//! 设计目标：把「运行系统命令」的能力从网页可达面移除，改为由插件在
//! `manifest.json` 的 `hostCommands` 段**声明式注册**受控命令。网页（桌面 WebView
//! 与局域网浏览器）只能按 `(插件名, 命令名, 参数)` 触发这些已声明、已校验的命令，
//! 底层脚本/程序永不由网页直接指定。
//!
//! 关键安全约束：
//! - 命令必须在某个「已启用」插件的 manifest 中显式声明，否则拒绝。
//! - 参数按声明的 schema 逐项校验；拒绝未声明的多余参数。
//! - PowerShell 脚本路径必须落在插件自身目录内（canonicalize + 前缀校验，防穿越）。
//! - 参数**结构化传递**（经 stdin 与环境变量 WEBBOX_PARAMS 的 JSON），
//!   绝不拼接进脚本文本 —— 因此不存在脚本注入。
//!
//! 实现风格：与本项目其余代码一致，采用「按需读磁盘」而非缓存注册表，
//! 从而无需任何全局状态/State 引线，且启用/禁用/安装插件后即时生效。

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::Deserialize;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

/// manifest.json 中与宿主命令相关的部分（其余字段忽略）。
#[derive(Deserialize)]
struct HostManifest {
    #[serde(default, rename = "hostCommands")]
    host_commands: Vec<HostCommandDef>,
}

/// 单条宿主命令声明。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HostCommandDef {
    name: String,
    /// "powershell" | "process"
    runtime: String,
    /// runtime=powershell 时：插件目录内的 .ps1 相对路径。
    #[serde(default)]
    script: Option<String>,
    /// runtime=process 时：可执行文件名/路径（不经 shell 调用）。
    #[serde(default)]
    program: Option<String>,
    /// runtime=process 时：静态前置参数。
    #[serde(default)]
    args_template: Vec<String>,
    /// 参数白名单 schema：键为参数名。
    #[serde(default)]
    params: HashMap<String, ParamRule>,
    /// 执行超时秒数（默认 30 秒，上限 300 秒）。
    #[serde(default)]
    timeout_secs: Option<u64>,
}

/// 单个参数的校验规则（轻量 schema）。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParamRule {
    /// "string" | "number" | "bool"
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
    /// 枚举：取值必须落在此集合内。
    #[serde(default)]
    allowed: Option<Vec<serde_json::Value>>,
}

/// 判断插件是否被禁用（读取 shared_data/_disabled_plugins.json）。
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

/// 校验入参对象是否符合 schema：拒绝未声明键、检查必填/类型/长度/范围/枚举。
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

    // 1) 拒绝任何未在 schema 中声明的参数键。
    for k in obj.keys() {
        if !schema.contains_key(k) {
            return Err(format!("未声明的参数: {}", k));
        }
    }

    // 2) 逐条规则校验。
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
            _ => true, // 未知类型不强制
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
        if !allowed.iter().any(|a| a == v) {
            return Err(format!("参数 {} 不在允许取值范围内", key));
        }
    }
    Ok(())
}

/// 插件名防穿越校验：只允许纯目录名（非空且不含 `..` `/` `\` `:`）。
fn check_plugin_name(plugin: &str) -> Result<(), String> {
    if plugin.is_empty()
        || plugin.contains("..")
        || plugin.contains('/')
        || plugin.contains('\\')
        || plugin.contains(':')
    {
        return Err("非法插件名".into());
    }
    Ok(())
}

/// 解析并校验 PowerShell 脚本路径：拒绝穿越字符，canonicalize 后必须仍落在插件目录内。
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

/// 命令 stdout 优先按 JSON 解析，失败则原样返回字符串。
fn parse_command_output(output: String) -> serde_json::Value {
    let trimmed = output.trim();
    if !trimmed.is_empty() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
            return v;
        }
    }
    serde_json::Value::String(output)
}

/// 宿主命令执行核心（自由函数）：桌面 IPC 命令与局域网 `/api/invoke` 分支共用。
pub async fn run_plugin_host_command(
    plugin: String,
    command: String,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    // 插件名防穿越：只允许纯目录名。
    check_plugin_name(&plugin)?;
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

    // 参数白名单校验。
    validate_params(&def.params, &params)?;
    let params_json = serde_json::to_string(&params).unwrap_or_else(|_| "{}".to_string());

    // 插件目录规范化，用于脚本路径前缀校验。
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
            let pj = params_json.clone();
            tokio::task::spawn_blocking(move || exec_powershell(&script_str, &pj, timeout))
                .await
                .map_err(|e| format!("任务执行失败: {}", e))??
        }
        "process" => {
            let program = def
                .program
                .ok_or_else(|| "process 命令缺少 program 字段".to_string())?;
            let args = def.args_template.clone();
            let pj = params_json.clone();
            tokio::task::spawn_blocking(move || exec_process(&program, &args, &pj, timeout))
                .await
                .map_err(|e| format!("任务执行失败: {}", e))??
        }
        other => return Err(format!("不支持的 runtime: {}", other)),
    };

    // 输出优先按 JSON 解析，失败则原样返回字符串。
    Ok(parse_command_output(output))
}

/// 桌面 IPC 命令入口。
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

/// 等待子进程退出并在超时时强制终止，避免管道阻塞或僵尸进程
fn wait_child_with_timeout(
    mut child: std::process::Child,
    timeout: Duration,
) -> Result<std::process::Output, String> {
    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let out_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stdout_pipe {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    let err_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stderr_pipe {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });

    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = out_handle.join();
                    let _ = err_handle.join();
                    return Err(format!("命令执行超时（超过 {} 秒）", timeout.as_secs()));
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = out_handle.join();
                let _ = err_handle.join();
                return Err(format!("等待进程状态失败: {}", e));
            }
        }
    };

    let stdout = out_handle.join().unwrap_or_default();
    let stderr = err_handle.join().unwrap_or_default();
    Ok(std::process::Output { status, stdout, stderr })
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
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动{}失败: {}", label, e))?;
    if let Some(mut si) = child.stdin.take() {
        let _ = si.write_all(params_json.as_bytes());
    }
    let out = wait_child_with_timeout(child, timeout)?;
    finalize_output(out)
}

/// 执行 PowerShell 脚本文件；参数经 stdin 与环境变量 WEBBOX_PARAMS（JSON）传入。
fn exec_powershell(script_path: &str, params_json: &str, timeout: Duration) -> Result<String, String> {
    let mut cmd = std::process::Command::new("powershell");
    cmd.args(&[
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script_path,
    ]);
    spawn_and_wait(cmd, params_json, timeout, " PowerShell ")
}

/// 执行任意可执行程序（不经 shell）；参数经 stdin 与环境变量 WEBBOX_PARAMS 传入。
fn exec_process(program: &str, args: &[String], params_json: &str, timeout: Duration) -> Result<String, String> {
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

    // U1：插件名拒绝穿越字符
    #[test]
    fn plugin_name_rejects_traversal() {
        for bad in ["", "..", "a/b", r"a\b", "c:", "../evil", r"..\evil"] {
            assert!(check_plugin_name(bad).is_err(), "应拒绝插件名: {:?}", bad);
        }
    }

    // U2：合法插件名通过
    #[test]
    fn plugin_name_accepts_plain() {
        assert!(check_plugin_name("music-widgets").is_ok());
        assert!(check_plugin_name("plugin_123").is_ok());
    }

    // U3：拒绝未声明参数键
    #[test]
    fn params_reject_undeclared_key() {
        let schema = HashMap::new();
        let err = validate_params(&schema, &json!({ "x": 1 })).unwrap_err();
        assert!(err.contains("未声明的参数"), "{}", err);
    }

    // U4：缺失必填参数
    #[test]
    fn params_missing_required() {
        let mut schema = HashMap::new();
        schema.insert("a".to_string(), rule(Some("string"), true));
        let err = validate_params(&schema, &json!({})).unwrap_err();
        assert!(err.contains("缺少必填"), "{}", err);
    }

    // U5：类型不符
    #[test]
    fn params_type_mismatch() {
        let mut schema = HashMap::new();
        schema.insert("n".to_string(), rule(Some("number"), false));
        let err = validate_params(&schema, &json!({ "n": "abc" })).unwrap_err();
        assert!(err.contains("类型"), "{}", err);
    }

    // U6：超过最大长度
    #[test]
    fn params_maxlen_exceeded() {
        let mut r = rule(Some("string"), false);
        r.max_len = Some(3);
        let mut schema = HashMap::new();
        schema.insert("s".to_string(), r);
        let err = validate_params(&schema, &json!({ "s": "abcd" })).unwrap_err();
        assert!(err.contains("最大长度"), "{}", err);
    }

    // U7：数值越界（min/max）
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

    // U8：枚举 allowed
    #[test]
    fn params_allowed_enum() {
        let mut r = rule(Some("string"), false);
        r.allowed = Some(vec![json!("a"), json!("b")]);
        let mut schema = HashMap::new();
        schema.insert("mode".to_string(), r);
        let err = validate_params(&schema, &json!({ "mode": "c" })).unwrap_err();
        assert!(err.contains("允许取值"), "{}", err);
        assert!(validate_params(&schema, &json!({ "mode": "a" })).is_ok());
    }

    // U9：无必填时 params=null 放行
    #[test]
    fn params_null_ok_when_no_required() {
        let mut schema = HashMap::new();
        schema.insert("opt".to_string(), rule(Some("string"), false));
        assert!(validate_params(&schema, &serde_json::Value::Null).is_ok());
    }

    // U10：合法组合通过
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

    // U11：脚本路径拒绝越界/穿越（字符级，无需真实文件）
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

    // U12：插件目录内的合法脚本通过，且解析结果以插件目录为前缀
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

    // U13：输出 JSON 优先解析、文本回退
    #[test]
    fn parse_output_json_and_text() {
        let json_str = serde_json::to_string(&json!({ "a": 1 })).unwrap();
        assert_eq!(parse_command_output(json_str), json!({ "a": 1 }));
        assert_eq!(parse_command_output("hello world".to_string()), json!("hello world"));
        assert_eq!(parse_command_output(String::new()), json!(""));
    }

    // 附加：bool 类型校验
    #[test]
    fn params_bool_type() {
        let mut schema = HashMap::new();
        schema.insert("flag".to_string(), rule(Some("bool"), false));
        assert!(validate_params(&schema, &json!({ "flag": true })).is_ok());
        assert!(validate_params(&schema, &json!({ "flag": "yes" })).is_err());
    }

    // 超时护栏：长时间休眠的子进程会被及时终止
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
