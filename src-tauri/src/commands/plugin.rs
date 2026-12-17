
use std::path::Path;

/// 校验插件目录名：只允许纯目录名，拒绝空串、`.`、`..` 及路径分隔符
pub fn validate_plugin_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name == "."
        || name == ".."
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':')
    {
        return Err("非法插件名称".to_string());
    }
    Ok(())
}

/// 若压缩包解出单一包裹子目录且内含 manifest.json，将其内容提升到 dest_dir
fn normalize_extracted_plugin_dir(dest_dir: &Path) -> Result<(), String> {
    if dest_dir.join("manifest.json").exists() {
        return Ok(());
    }

    let entries: Vec<_> = std::fs::read_dir(dest_dir)
        .map_err(|e| format!("读取解压目录失败: {}", e))?
        .flatten()
        .collect();

    if entries.len() == 1 && entries[0].file_type().map(|t| t.is_dir()).unwrap_or(false) {
        let nested_dir = entries[0].path();
        if nested_dir.join("manifest.json").exists() {
            for item in std::fs::read_dir(&nested_dir)
                .map_err(|e| format!("读取插件子目录失败: {}", e))?
                .flatten()
            {
                let target = dest_dir.join(item.file_name());
                std::fs::rename(item.path(), &target)
                    .map_err(|e| format!("提升插件文件失败: {}", e))?;
            }
            let _ = std::fs::remove_dir(&nested_dir);
            return Ok(());
        }
    }

    Err("插件压缩包内缺少 manifest.json".to_string())
}

#[tauri::command]
pub async fn install_plugin_from_zip(zip_path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let plugins_dir = crate::config::config_dir().join("plugins");
        if !plugins_dir.exists() {
            std::fs::create_dir_all(&plugins_dir)
                .map_err(|e| format!("无法创建插件目录: {}", e))?;
        }

        let path = Path::new(&zip_path);
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or_else(|| "非法的压缩包文件名".to_string())?;
        validate_plugin_name(stem)?;

        let dest_dir = plugins_dir.join(stem);
        let temp_dir = plugins_dir.join(format!("{}_install_tmp", stem));
        if temp_dir.exists() {
            std::fs::remove_dir_all(&temp_dir).ok();
        }
        std::fs::create_dir_all(&temp_dir)
            .map_err(|e| format!("无法创建临时解压目录: {}", e))?;

        let zip_escaped = super::system_utils::escape_ps_single_quoted(&zip_path);
        let temp_escaped =
            super::system_utils::escape_ps_single_quoted(&temp_dir.to_string_lossy());
        let script = format!(
            "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
            zip_escaped, temp_escaped
        );

        let output = super::system_utils::run_powershell_script(&script)
            .map_err(|e| format!("启动 powershell 解压失败: {}", e))?;

        if !output.status.success() {
            let _ = std::fs::remove_dir_all(&temp_dir);
            let err_msg = String::from_utf8_lossy(&output.stderr);
            return Err(format!("解压插件失败: {}", err_msg));
        }

        if let Err(e) = normalize_extracted_plugin_dir(&temp_dir) {
            let _ = std::fs::remove_dir_all(&temp_dir);
            return Err(e);
        }

        if dest_dir.exists() {
            std::fs::remove_dir_all(&dest_dir)
                .map_err(|e| format!("清理旧版本插件失败: {}", e))?;
        }
        if let Err(e) = std::fs::rename(&temp_dir, &dest_dir) {
            let _ = std::fs::remove_dir_all(&temp_dir);
            return Err(format!("写入插件目录失败: {}", e));
        }

        Ok(())
    })
    .await
    .map_err(|e| format!("安装插件任务失败: {}", e))?
}

#[tauri::command]
pub fn list_plugins() -> Result<Vec<serde_json::Value>, String> {
    let plugins_dir = crate::config::config_dir().join("plugins");
    if !plugins_dir.exists() {
        return Ok(Vec::new());
    }

    let mut list = Vec::new();
    let entries = std::fs::read_dir(&plugins_dir)
        .map_err(|e| format!("读取插件目录失败: {}", e))?;

    for entry in entries.flatten() {
        if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            let manifest_path = entry.path().join("manifest.json");
            if manifest_path.exists() {
                if let Ok(content) = std::fs::read_to_string(&manifest_path) {
                    if let Ok(mut json) = serde_json::from_str::<serde_json::Value>(&content) {
                        if let Some(obj) = json.as_object_mut() {
                            obj.insert(
                                "_dir".to_string(),
                                serde_json::Value::String(
                                    entry.path().to_string_lossy().to_string(),
                                ),
                            );
                        }
                        list.push(json);
                    }
                }
            }
        }
    }

    Ok(list)
}

#[tauri::command]
pub fn open_plugins_folder() -> Result<(), String> {
    let plugins_dir = crate::config::config_dir().join("plugins");
    if !plugins_dir.exists() {
        std::fs::create_dir_all(&plugins_dir)
            .map_err(|e| format!("无法创建插件目录: {}", e))?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(plugins_dir)
            .spawn()
            .map_err(|e| format!("打开插件文件夹失败: {}", e))?;
    }

    Ok(())
}

/// 在给定插件根目录内解析并校验插件入口脚本路径（防路径穿越）
fn resolve_plugin_entry_in(plugins_dir: &Path, name: &str) -> Result<std::path::PathBuf, String> {
    validate_plugin_name(name)?;
    let plugins_canon = plugins_dir
        .canonicalize()
        .map_err(|e| format!("解析插件根目录失败: {}", e))?;
    let plugin_dir = plugins_dir.join(name);
    let plugin_canon = plugin_dir
        .canonicalize()
        .map_err(|_| "找不到插件目录".to_string())?;
    if !plugin_canon.starts_with(&plugins_canon) {
        return Err("非法插件目录越界".to_string());
    }

    let manifest_path = plugin_canon.join("manifest.json");
    if !manifest_path.exists() {
        return Err("找不到插件 manifest.json".to_string());
    }

    let manifest_content = std::fs::read_to_string(&manifest_path)
        .map_err(|e| format!("读取 manifest 失败: {}", e))?;

    #[derive(serde::Deserialize)]
    struct Manifest {
        main: Option<String>,
    }

    let manifest: Manifest = serde_json::from_str(&manifest_content)
        .map_err(|e| format!("解析 manifest 失败: {}", e))?;

    let main_file = manifest.main.unwrap_or_else(|| "index.js".to_string());
    if main_file.contains("..")
        || main_file.contains(':')
        || main_file.starts_with('/')
        || main_file.starts_with('\\')
    {
        return Err("非法插件入口文件名".to_string());
    }

    let js_path = plugin_canon
        .join(main_file)
        .canonicalize()
        .map_err(|_| "找不到插件入口 JS 文件".to_string())?;
    if !js_path.starts_with(&plugin_canon) {
        return Err("插件入口文件越出插件目录".to_string());
    }

    Ok(js_path)
}

#[tauri::command]
pub fn get_plugin_script(name: String) -> Result<String, String> {
    let plugins_dir = crate::config::config_dir().join("plugins");
    let js_path = resolve_plugin_entry_in(&plugins_dir, &name)?;
    std::fs::read_to_string(&js_path).map_err(|e| format!("读取插件 JS 文件失败: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plugin_name_rejects_traversal() {
        for bad in ["", ".", "..", "../evil", "a/b", r"a\b", "c:"] {
            assert!(validate_plugin_name(bad).is_err(), "应拒绝: {}", bad);
        }
        assert!(validate_plugin_name("clock-widgets").is_ok());
    }

    #[test]
    fn resolve_plugin_entry_blocks_escape() {
        let base = std::env::temp_dir().join(format!("webbox_plug_test_{}", std::process::id()));
        let plugins_dir = base.join("plugins");
        let valid_dir = plugins_dir.join("demo");
        std::fs::create_dir_all(&valid_dir).unwrap();
        std::fs::write(valid_dir.join("manifest.json"), r#"{"name":"demo","main":"index.js"}"#).unwrap();
        std::fs::write(valid_dir.join("index.js"), "console.log(1);").unwrap();

        assert!(resolve_plugin_entry_in(&plugins_dir, "../outside").is_err());
        assert!(resolve_plugin_entry_in(&plugins_dir, "demo").is_ok());

        let _ = std::fs::remove_dir_all(&base);
    }
}
