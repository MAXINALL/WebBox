use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static PLUGIN_TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// 校验插件目录名：只允许纯目录名，拒绝空串、首尾空白、首尾英文句点、`..` 及路径分隔符
pub fn validate_plugin_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name != name.trim()
        || name.starts_with('.')
        || name.ends_with('.')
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

        let seq = PLUGIN_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let temp_dir = plugins_dir.join(format!("_{}_{}_install_tmp", std::process::id(), seq));
        if temp_dir.exists() {
            std::fs::remove_dir_all(&temp_dir).ok();
        }
        std::fs::create_dir_all(&temp_dir)
            .map_err(|e| format!("无法创建临时解压目录: {}", e))?;

        let zip_escaped = super::system_utils::escape_ps_single_quoted(&zip_path);
        let temp_escaped =
            super::system_utils::escape_ps_single_quoted(&temp_dir.to_string_lossy());
        let script = format!(
            "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
            zip_escaped, temp_escaped
        );

        let output = super::system_utils::run_powershell_script(&script)
            .map_err(|e| {
                let _ = std::fs::remove_dir_all(&temp_dir);
                format!("启动 powershell 解压失败: {}", e)
            })?;

        if !output.status.success() {
            let _ = std::fs::remove_dir_all(&temp_dir);
            let err_msg = String::from_utf8_lossy(&output.stderr);
            return Err(format!("解压插件失败: {}", err_msg));
        }

        if let Err(e) = normalize_extracted_plugin_dir(&temp_dir) {
            let _ = std::fs::remove_dir_all(&temp_dir);
            return Err(e);
        }

        #[derive(serde::Deserialize)]
        struct InstallManifest {
            name: String,
        }
        let manifest_raw = std::fs::read_to_string(temp_dir.join("manifest.json"))
            .map_err(|e| {
                let _ = std::fs::remove_dir_all(&temp_dir);
                format!("读取插件 manifest.json 失败: {}", e)
            })?;
        let manifest: InstallManifest = serde_json::from_str(&manifest_raw).map_err(|e| {
            let _ = std::fs::remove_dir_all(&temp_dir);
            format!("插件 manifest.json 格式非法: {}", e)
        })?;
        let plugin_name = manifest.name.trim().to_string();
        if let Err(e) = validate_plugin_name(&plugin_name) {
            let _ = std::fs::remove_dir_all(&temp_dir);
            return Err(e);
        }

        let dest_dir = plugins_dir.join(&plugin_name);
        let old_dir = plugins_dir.join(format!("{}_old_tmp", plugin_name));
        if old_dir.exists() {
            std::fs::remove_dir_all(&old_dir).ok();
        }

        if dest_dir.exists() {
            if let Err(e) = std::fs::rename(&dest_dir, &old_dir) {
                let _ = std::fs::remove_dir_all(&temp_dir);
                return Err(format!("备份旧版本插件失败: {}", e));
            }
        }
        if let Err(e) = std::fs::rename(&temp_dir, &dest_dir) {
            if old_dir.exists() {
                let _ = std::fs::rename(&old_dir, &dest_dir);
            }
            let _ = std::fs::remove_dir_all(&temp_dir);
            return Err(format!("写入插件目录失败: {}", e));
        }
        if old_dir.exists() {
            let _ = std::fs::remove_dir_all(&old_dir);
        }

        Ok(())
    })
    .await
    .map_err(|e| format!("安装插件任务失败: {}", e))?
}

#[tauri::command]
pub async fn list_plugins() -> Result<Vec<serde_json::Value>, String> {
    tokio::task::spawn_blocking(|| -> Result<Vec<serde_json::Value>, String> {
        let plugins_dir = crate::config::config_dir().join("plugins");
        if !plugins_dir.exists() {
            return Ok(Vec::new());
        }

        let mut list = Vec::new();
        let entries = std::fs::read_dir(&plugins_dir)
            .map_err(|e| format!("读取插件目录失败: {}", e))?;

        for entry in entries.flatten() {
            if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                let dir_name = entry.file_name().to_string_lossy().to_string();
                if dir_name.ends_with("_install_tmp") || dir_name.ends_with("_old_tmp") {
                    continue;
                }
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
    })
    .await
    .map_err(|e| format!("列举插件任务失败: {}", e))?
}

#[tauri::command]
pub async fn open_plugins_folder(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let plugins_dir = tokio::task::spawn_blocking(|| -> Result<std::path::PathBuf, String> {
        let dir = crate::config::config_dir().join("plugins");
        if !dir.exists() {
            std::fs::create_dir_all(&dir)
                .map_err(|e| format!("无法创建插件目录: {}", e))?;
        }
        Ok(dir)
    })
    .await
    .map_err(|e| format!("准备插件目录任务失败: {}", e))??;

    if let Some(path_str) = plugins_dir.to_str() {
        app_handle
            .opener()
            .open_path(path_str, None::<&str>)
            .map_err(|e| format!("打开插件文件夹失败: {}", e))?;
    }

    Ok(())
}

/// 在给定插件根目录内解析并校验插件入口脚本路径（防路径穿越）
pub fn resolve_plugin_entry_in(plugins_dir: &Path, name: &str) -> Result<PathBuf, String> {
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

pub fn read_disabled_plugins_sync() -> Vec<String> {
    let disabled_path = crate::config::config_dir()
        .join("shared_data")
        .join("_disabled_plugins.json");
    std::fs::read_to_string(disabled_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn get_plugin_script(name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let plugins_dir = crate::config::config_dir().join("plugins");
        let js_path = resolve_plugin_entry_in(&plugins_dir, &name)?;
        std::fs::read_to_string(&js_path).map_err(|e| format!("读取插件 JS 文件失败: {}", e))
    })
    .await
    .map_err(|e| format!("读取插件脚本任务失败: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plugin_name_rejects_traversal() {
        for bad in ["", ".", "..", "demo ", " demo", "demo.", "../evil", "a/b", r"a\b", "c:"] {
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
