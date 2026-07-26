
#[tauri::command]
pub fn install_plugin_from_zip(zip_path: String) -> Result<(), String> {
    let plugins_dir = crate::config::config_dir().join("plugins");
    if !plugins_dir.exists() {
        std::fs::create_dir_all(&plugins_dir).map_err(|e| format!("无法创建插件目录: {}", e))?;
    }

    let path = std::path::Path::new(&zip_path);
    let stem = path.file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "非法的压缩包文件名".to_string())?;

    let dest_dir = plugins_dir.join(stem);
    if dest_dir.exists() {
        std::fs::remove_dir_all(&dest_dir).ok();
    }
    std::fs::create_dir_all(&dest_dir).map_err(|e| format!("无法创建目标插件目录: {}", e))?;

    let script = format!(
        "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
        zip_path.replace("'", "''"),
        dest_dir.to_string_lossy().replace("'", "''")
    );

    let output = super::system_utils::run_powershell_script(&script)
        .map_err(|e| format!("启动 powershell 解压失败: {}", e))?;

    if !output.status.success() {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        return Err(format!("解压插件失败: {}", err_msg));
    }

    Ok(())
}

#[tauri::command]
pub fn list_plugins() -> Result<Vec<serde_json::Value>, String> {
    let plugins_dir = crate::config::config_dir().join("plugins");
    if !plugins_dir.exists() {
        return Ok(Vec::new());
    }
    
    let mut list = Vec::new();
    let entries = std::fs::read_dir(&plugins_dir).map_err(|e| format!("读取插件目录失败: {}", e))?;

    for entry in entries.flatten() {
        if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            let manifest_path = entry.path().join("manifest.json");
            if manifest_path.exists() {
                if let Ok(content) = std::fs::read_to_string(&manifest_path) {
                    if let Ok(mut json) = serde_json::from_str::<serde_json::Value>(&content) {
                        if let Some(obj) = json.as_object_mut() {
                            obj.insert("_dir".to_string(), serde_json::Value::String(entry.path().to_string_lossy().to_string()));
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
        std::fs::create_dir_all(&plugins_dir).map_err(|e| format!("无法创建插件目录: {}", e))?;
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

#[tauri::command]
pub fn get_plugin_script(name: String) -> Result<String, String> {
    let plugins_dir = crate::config::config_dir().join("plugins");
    let plugin_dir = plugins_dir.join(&name);
    let manifest_path = plugin_dir.join("manifest.json");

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
    
    // 防范路径穿越
    if main_file.contains("..") || main_file.contains(':') || main_file.starts_with('/') || main_file.starts_with('\\') {
        return Err("非法插件入口文件名".to_string());
    }

    let js_path = plugin_dir.join(main_file);

    if !js_path.exists() {
        return Err("找不到插件入口 JS 文件".to_string());
    }

    std::fs::read_to_string(&js_path).map_err(|e| format!("读取插件 JS 文件失败: {}", e))
}
