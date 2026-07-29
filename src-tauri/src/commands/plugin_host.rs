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
use std::io::Write;
use std::process::Stdio;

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
    /// 预留：执行超时（毫秒）。v1 暂不强制（与既有原语一致），保留以便后续启用。
    #[serde(default)]
    #[allow(dead_code)]
    timeout_ms: Option<u64>,
    /// 参数白名单 schema：键为参数名。
    #[serde(default)]
    params: HashMap<String, ParamRule>,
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

/// 宿主命令执行核心（自由函数）：桌面 IPC 命令与局域网 `/api/invoke` 分支共用。
pub async fn run_plugin_host_command(
    plugin: String,
    command: String,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    // 插件名防穿越：只允许纯目录名。
    if plugin.is_empty()
        || plugin.contains("..")
        || plugin.contains('/')
        || plugin.contains('\\')
        || plugin.contains(':')
    {
        return Err("非法插件名".into());
    }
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

    let runtime = def.runtime.to_lowercase();
    let output = match runtime.as_str() {
        "powershell" => {
            let script_rel = def
                .script
                .ok_or_else(|| "powershell 命令缺少 script 字段".to_string())?;
            if script_rel.contains("..")
                || script_rel.contains(':')
                || script_rel.starts_with('/')
                || script_rel.starts_with('\\')
            {
                return Err("非法脚本路径".into());
            }
            let resolved = plugin_dir
                .join(&script_rel)
                .canonicalize()
                .map_err(|e| format!("解析脚本路径失败: {}", e))?;
            if !resolved.starts_with(&plugin_dir_canon) {
                return Err("脚本路径越出插件目录".into());
            }
            let script_str = resolved.to_string_lossy().to_string();
            let pj = params_json.clone();
            tokio::task::spawn_blocking(move || exec_powershell(&script_str, &pj))
                .await
                .map_err(|e| format!("任务执行失败: {}", e))??
        }
        "process" => {
            let program = def
                .program
                .ok_or_else(|| "process 命令缺少 program 字段".to_string())?;
            let args = def.args_template.clone();
            let pj = params_json.clone();
            tokio::task::spawn_blocking(move || exec_process(&program, &args, &pj))
                .await
                .map_err(|e| format!("任务执行失败: {}", e))??
        }
        other => return Err(format!("不支持的 runtime: {}", other)),
    };

    // 输出优先按 JSON 解析，失败则原样返回字符串。
    let trimmed = output.trim();
    if !trimmed.is_empty() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
            return Ok(v);
        }
    }
    Ok(serde_json::Value::String(output))
}

/// 桌面 IPC 命令入口。
#[tauri::command]
pub async fn invoke_plugin_command(
    plugin: String,
    command: String,
    #[allow(unused_mut)] mut params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    if params.is_null() {
        params = serde_json::Value::Object(serde_json::Map::new());
    }
    run_plugin_host_command(plugin, command, params).await
}

/// 执行 PowerShell 脚本文件；参数经 stdin 与环境变量 WEBBOX_PARAMS（JSON）传入。
fn exec_powershell(script_path: &str, params_json: &str) -> Result<String, String> {
    let mut cmd = std::process::Command::new("powershell");
    cmd.args(&[
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script_path,
    ]);
    cmd.env("WEBBOX_PARAMS", params_json);
    cmd.stdin(Stdio::piped());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 PowerShell 失败: {}", e))?;
    if let Some(mut si) = child.stdin.take() {
        let _ = si.write_all(params_json.as_bytes());
        // si 在此 drop，关闭 stdin，脚本可读到 EOF。
    }
    let out = child
        .wait_with_output()
        .map_err(|e| format!("等待 PowerShell 进程失败: {}", e))?;
    finalize_output(out)
}

/// 执行任意可执行程序（不经 shell）；参数经 stdin 与环境变量 WEBBOX_PARAMS 传入。
fn exec_process(program: &str, args: &[String], params_json: &str) -> Result<String, String> {
    let mut cmd = std::process::Command::new(program);
    cmd.args(args);
    cmd.env("WEBBOX_PARAMS", params_json);
    cmd.stdin(Stdio::piped());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动进程 '{}' 失败: {}", program, e))?;
    if let Some(mut si) = child.stdin.take() {
        let _ = si.write_all(params_json.as_bytes());
    }
    let out = child
        .wait_with_output()
        .map_err(|e| format!("等待进程失败: {}", e))?;
    finalize_output(out)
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
