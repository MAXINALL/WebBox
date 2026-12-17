use std::path::PathBuf;
use std::sync::Mutex;

// 共享数据并发文件锁，防止写冲突
pub static SHARED_DATA_LOCK: Mutex<()> = Mutex::new(());

/// 内部安全防护函数：计算并防范路径穿越
pub fn get_shared_data_path(filename: &str) -> Result<PathBuf, String> {
    if filename.contains("..") || filename.contains(':') || filename.starts_with('/') || filename.starts_with('\\') {
        return Err("非法文件名：禁止路径穿越或根目录访问".to_string());
    }
    
    let base_dir = crate::config::config_dir().join("shared_data");
    let target = base_dir.join(filename);

    if let Ok(canon_target) = target.canonicalize() {
        if let Ok(canon_base) = base_dir.canonicalize() {
            if !canon_target.starts_with(&canon_base) {
                return Err("非法路径越权访问".to_string());
            }
        }
    }

    Ok(target)
}

/// 判断相对路径是否命中下划线开头的系统保留文件或目录（如 `_schedules.json`、`_plugin_settings/...`）
pub fn is_system_reserved_file(filename: &str) -> bool {
    filename
        .split(['/', '\\'])
        .any(|part| !part.is_empty() && part.starts_with('_'))
}

fn write_shared_data_sync(filename: &str, content: &str) -> Result<(), String> {
    let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = get_shared_data_path(filename)?;

    if let Some(parent) = path.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建子目录失败: {}", e))?;
        }
    }

    std::fs::write(&path, content).map_err(|e| format!("写入文件失败: {}", e))
}

fn remove_shared_data_sync(filename: &str) -> Result<(), String> {
    let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = get_shared_data_path(filename)?;

    if path.exists() {
        if path.is_dir() {
            std::fs::remove_dir_all(&path).map_err(|e| format!("删除目录失败: {}", e))?;
        } else {
            std::fs::remove_file(&path).map_err(|e| format!("删除文件失败: {}", e))?;
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn write_shared_data(filename: String, content: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || write_shared_data_sync(&filename, &content))
        .await
        .map_err(|e| format!("写入任务失败: {}", e))?
}

/// 局域网写入入口：禁止覆写任何下划线开头的系统保留配置
pub async fn write_shared_data_lan(filename: String, content: String) -> Result<(), String> {
    if is_system_reserved_file(&filename) {
        return Err("局域网禁止修改系统保留文件".to_string());
    }
    write_shared_data(filename, content).await
}

#[tauri::command]
pub async fn read_shared_data(filename: String) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let path = get_shared_data_path(&filename)?;

        if !path.exists() {
            return Ok(None);
        }

        let content = std::fs::read_to_string(&path).map_err(|e| format!("读取文件失败: {}", e))?;
        Ok(Some(content))
    })
    .await
    .map_err(|e| format!("读取任务失败: {}", e))?
}

#[tauri::command]
pub async fn list_shared_data(subdir: Option<String>) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let base_dir = crate::config::config_dir().join("shared_data");
        let target_dir = if let Some(sub) = subdir {
            get_shared_data_path(&sub)?
        } else {
            base_dir.clone()
        };

        if !target_dir.exists() || !target_dir.is_dir() {
            return Ok(Vec::new());
        }

        let mut result = Vec::new();
        let entries = std::fs::read_dir(&target_dir).map_err(|e| format!("读取目录失败: {}", e))?;

        for entry in entries.flatten() {
            if let Ok(rel) = entry.path().strip_prefix(&base_dir) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                result.push(rel_str);
            }
        }

        Ok(result)
    })
    .await
    .map_err(|e| format!("列举目录任务失败: {}", e))?
}

#[tauri::command]
pub async fn remove_shared_data(filename: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || remove_shared_data_sync(&filename))
        .await
        .map_err(|e| format!("删除任务失败: {}", e))?
}

/// 局域网删除入口：禁止删除任何下划线开头的系统保留配置
pub async fn remove_shared_data_lan(filename: String) -> Result<(), String> {
    if is_system_reserved_file(&filename) {
        return Err("局域网禁止修改系统保留文件".to_string());
    }
    remove_shared_data(filename).await
}

#[tauri::command]
pub async fn shared_data_exists(filename: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let path = get_shared_data_path(&filename)?;
        Ok(path.exists())
    })
    .await
    .map_err(|e| format!("检查文件存在任务失败: {}", e))?
}

#[tauri::command]
pub async fn get_shared_data_base_path() -> Result<String, String> {
    let base_dir = crate::config::config_dir().join("shared_data");
    Ok(base_dir.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_reserved_file_detection() {
        assert!(is_system_reserved_file("_schedules.json"));
        assert!(is_system_reserved_file("_disabled_plugins.json"));
        assert!(is_system_reserved_file("_plugin_settings/clock.json"));
        assert!(is_system_reserved_file(r"sub\_hidden.json"));
        assert!(!is_system_reserved_file("quiz/progress_v1.json"));
        assert!(!is_system_reserved_file("notes.json"));
    }

    #[test]
    fn shared_data_path_blocks_traversal() {
        assert!(get_shared_data_path("../apps.json").is_err());
        assert!(get_shared_data_path(r"..\apps.json").is_err());
        assert!(get_shared_data_path("C:\\Windows\\win.ini").is_err());
        assert!(get_shared_data_path("/etc/passwd").is_err());
        assert!(get_shared_data_path("quiz/bank.json").is_ok());
    }
}
