use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

// 共享数据并发文件锁，防止写冲突
pub static SHARED_DATA_LOCK: Mutex<()> = Mutex::new(());
static SHARED_TMP_SEQ: AtomicU64 = AtomicU64::new(0);
const MAX_SHARED_DATA_BYTES: usize = 10 * 1024 * 1024;

/// 内部安全防护函数：计算并防范路径穿越及符号链接越狱
pub fn get_shared_data_path(filename: &str) -> Result<PathBuf, String> {
    let trimmed = filename.trim();
    if trimmed.is_empty()
        || filename != trimmed
        || trimmed == "."
        || trimmed.contains("..")
        || trimmed.contains(':')
        || trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || trimmed.split(['/', '\\']).any(|seg| seg == "." || seg == "..")
    {
        return Err("非法文件名：禁止空路径、首尾空白、点目录、路径穿越或根目录访问".to_string());
    }

    let rel = Path::new(trimmed);
    for comp in rel.components() {
        match comp {
            Component::Normal(_) => {}
            Component::CurDir | Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("非法文件名：包含禁止的路径分量".to_string());
            }
        }
    }

    let base_dir = crate::config::config_dir().join("shared_data");
    if !base_dir.exists() {
        std::fs::create_dir_all(&base_dir).map_err(|e| format!("创建共享目录失败: {}", e))?;
    }
    let canon_base = base_dir
        .canonicalize()
        .map_err(|e| format!("解析共享目录失败: {}", e))?;

    let target = base_dir.join(rel);

    // 校验目标自身或最近已存在祖先目录，防符号链接越出共享沙箱
    let mut check_path = target.as_path();
    loop {
        if check_path.exists() {
            let canon_check = check_path
                .canonicalize()
                .map_err(|e| format!("路径校验失败: {}", e))?;
            if !canon_check.starts_with(&canon_base) {
                return Err("非法路径越权访问".to_string());
            }
            break;
        }
        match check_path.parent() {
            Some(parent) => check_path = parent,
            None => return Err("非法路径越权访问".to_string()),
        }
    }

    Ok(target)
}

/// 判断相对路径是否命中下划线开头的系统保留文件或目录（如 `_schedules.json`、`_plugin_settings/...`）
pub fn is_system_reserved_file(filename: &str) -> bool {
    filename
        .trim()
        .split(['/', '\\'])
        .any(|part| {
            let p = part.trim();
            !p.is_empty() && p.starts_with('_')
        })
}

fn write_shared_data_sync(filename: &str, content: &str) -> Result<(), String> {
    if content.len() > MAX_SHARED_DATA_BYTES {
        return Err(format!("写入内容超出大小限制（最大 {} MB）", MAX_SHARED_DATA_BYTES / 1024 / 1024));
    }

    let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = get_shared_data_path(filename)?;

    if let Some(parent) = path.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建子目录失败: {}", e))?;
        }
        let seq = SHARED_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let tmp_name = format!(
            ".{}.{}.{}.tmp",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("data"),
            std::process::id(),
            seq
        );
        let tmp_path = parent.join(tmp_name);
        std::fs::write(&tmp_path, content).map_err(|e| format!("写入临时文件失败: {}", e))?;
        if let Err(e) = std::fs::rename(&tmp_path, &path) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("原子更新共享文件失败: {}", e));
        }
        return Ok(());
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

fn read_shared_data_sync(filename: &str) -> Result<Option<String>, String> {
    let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = get_shared_data_path(filename)?;

    if !path.exists() {
        return Ok(None);
    }

    let content = std::fs::read_to_string(&path).map_err(|e| format!("读取文件失败: {}", e))?;
    Ok(Some(content))
}

fn list_shared_data_sync(subdir: Option<String>, exclude_reserved: bool) -> Result<Vec<String>, String> {
    let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let base_dir = crate::config::config_dir().join("shared_data");
    let target_dir = if let Some(sub) = subdir {
        if exclude_reserved && is_system_reserved_file(&sub) {
            return Err("局域网禁止访问系统保留目录".to_string());
        }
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
            if exclude_reserved && is_system_reserved_file(&rel_str) {
                continue;
            }
            result.push(rel_str);
        }
    }

    Ok(result)
}

#[tauri::command]
pub async fn write_shared_data(
    filename: String,
    content: String,
    window: tauri::Window,
) -> Result<(), String> {
    if window.label() != "main" && is_system_reserved_file(&filename) {
        return Err("子应用窗口禁止修改系统保留文件".to_string());
    }
    tokio::task::spawn_blocking(move || write_shared_data_sync(&filename, &content))
        .await
        .map_err(|e| format!("写入任务失败: {}", e))?
}

/// 局域网写入入口：禁止覆写任何下划线开头的系统保留配置
pub async fn write_shared_data_lan(filename: String, content: String) -> Result<(), String> {
    if is_system_reserved_file(&filename) {
        return Err("局域网禁止修改系统保留文件".to_string());
    }
    tokio::task::spawn_blocking(move || write_shared_data_sync(&filename, &content))
        .await
        .map_err(|e| format!("写入任务失败: {}", e))?
}

fn shared_data_exists_sync(filename: &str) -> Result<bool, String> {
    let _lock = SHARED_DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = get_shared_data_path(filename)?;
    Ok(path.exists())
}

#[tauri::command]
pub async fn read_shared_data(filename: String, window: tauri::Window) -> Result<Option<String>, String> {
    if window.label() != "main" && is_system_reserved_file(&filename) {
        return Err("子应用窗口禁止读取系统保留文件".to_string());
    }
    tokio::task::spawn_blocking(move || read_shared_data_sync(&filename))
        .await
        .map_err(|e| format!("读取任务失败: {}", e))?
}

/// 局域网读取入口：禁止读取系统保留文件
pub async fn read_shared_data_lan(filename: String) -> Result<Option<String>, String> {
    if is_system_reserved_file(&filename) {
        return Err("局域网禁止读取系统保留文件".to_string());
    }
    tokio::task::spawn_blocking(move || read_shared_data_sync(&filename))
        .await
        .map_err(|e| format!("读取任务失败: {}", e))?
}

#[tauri::command]
pub async fn list_shared_data(
    subdir: Option<String>,
    window: tauri::Window,
) -> Result<Vec<String>, String> {
    let exclude_reserved = window.label() != "main";
    tokio::task::spawn_blocking(move || list_shared_data_sync(subdir, exclude_reserved))
        .await
        .map_err(|e| format!("列举目录任务失败: {}", e))?
}

/// 局域网列举入口：屏蔽系统保留文件与目录
pub async fn list_shared_data_lan(subdir: Option<String>) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || list_shared_data_sync(subdir, true))
        .await
        .map_err(|e| format!("列举目录任务失败: {}", e))?
}

#[tauri::command]
pub async fn remove_shared_data(filename: String, window: tauri::Window) -> Result<(), String> {
    if window.label() != "main" && is_system_reserved_file(&filename) {
        return Err("子应用窗口禁止删除系统保留文件".to_string());
    }
    tokio::task::spawn_blocking(move || remove_shared_data_sync(&filename))
        .await
        .map_err(|e| format!("删除任务失败: {}", e))?
}

/// 局域网删除入口：禁止删除任何下划线开头的系统保留配置
pub async fn remove_shared_data_lan(filename: String) -> Result<(), String> {
    if is_system_reserved_file(&filename) {
        return Err("局域网禁止修改系统保留文件".to_string());
    }
    tokio::task::spawn_blocking(move || remove_shared_data_sync(&filename))
        .await
        .map_err(|e| format!("删除任务失败: {}", e))?
}

#[tauri::command]
pub async fn shared_data_exists(filename: String, window: tauri::Window) -> Result<bool, String> {
    if window.label() != "main" && is_system_reserved_file(&filename) {
        return Err("子应用窗口禁止访问系统保留文件".to_string());
    }
    tokio::task::spawn_blocking(move || shared_data_exists_sync(&filename))
        .await
        .map_err(|e| format!("检查文件存在任务失败: {}", e))?
}

/// 局域网存在性检查入口：禁止探测系统保留文件
pub async fn shared_data_exists_lan(filename: String) -> Result<bool, String> {
    if is_system_reserved_file(&filename) {
        return Err("局域网禁止访问系统保留文件".to_string());
    }
    tokio::task::spawn_blocking(move || shared_data_exists_sync(&filename))
        .await
        .map_err(|e| format!("检查文件存在任务失败: {}", e))?
}

#[tauri::command]
pub async fn get_shared_data_base_path() -> Result<String, String> {
    tokio::task::spawn_blocking(|| {
        let base_dir = crate::config::config_dir().join("shared_data");
        if !base_dir.exists() {
            std::fs::create_dir_all(&base_dir)
                .map_err(|e| format!("创建共享目录失败: {}", e))?;
        }
        Ok(base_dir.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("读取共享目录路径任务失败: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_reserved_file_detection() {
        assert!(is_system_reserved_file("_schedules.json"));
        assert!(is_system_reserved_file(" _schedules.json"));
        assert!(is_system_reserved_file("\t_disabled_plugins.json"));
        assert!(is_system_reserved_file("sub/ _secret.json"));
        assert!(is_system_reserved_file("_disabled_plugins.json"));
        assert!(is_system_reserved_file("_plugin_settings/clock.json"));
        assert!(is_system_reserved_file(r"sub\_hidden.json"));
        assert!(!is_system_reserved_file("quiz/progress_v1.json"));
        assert!(!is_system_reserved_file("notes.json"));
    }

    #[test]
    fn shared_data_path_blocks_traversal_and_dot() {
        assert!(get_shared_data_path("").is_err());
        assert!(get_shared_data_path("   ").is_err());
        assert!(get_shared_data_path(" _schedules.json").is_err());
        assert!(get_shared_data_path("\t_disabled_plugins.json").is_err());
        assert!(get_shared_data_path("notes.json ").is_err());
        assert!(get_shared_data_path(".").is_err());
        assert!(get_shared_data_path("./foo.json").is_err());
        assert!(get_shared_data_path("sub/./foo.json").is_err());
        assert!(get_shared_data_path("../apps.json").is_err());
        assert!(get_shared_data_path(r"..\apps.json").is_err());
        assert!(get_shared_data_path("C:\\Windows\\win.ini").is_err());
        assert!(get_shared_data_path("/etc/passwd").is_err());
        assert!(get_shared_data_path("quiz/bank.json").is_ok());
    }
}
