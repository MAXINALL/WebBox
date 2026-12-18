use std::path::Path;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Mutex;
use crate::config::{validate_app_id, AppConfig};
use crate::server::ServerManager;

#[derive(serde::Serialize, Clone)]
pub struct BackupInfo {
    pub folder_name: String,
    pub formatted_time: String,
    pub size: u64,
}

pub fn calculate_path_size(path: &Path) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return 0;
    };
    if meta.file_type().is_symlink() {
        return 0;
    }
    if meta.is_file() {
        return meta.len();
    }
    let mut total = 0u64;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            total += calculate_path_size(&entry.path());
        }
    }
    total
}

const SKIPPED_WEBVIEW_CACHE_DIRS: &[&str] = &[
    "cache",
    "code cache",
    "gpucache",
    "shadercache",
    "grshadercache",
    "graphitedawncache",
    "dawnwebgpucache",
    "dawngraphitecache",
    "crashpad",
    "temp",
    "component_crx_cache",
    "extensions_crx_cache",
    "optimization_guide_model_store",
];

pub fn is_skipped_webview_cache_dir(dir_name: &str) -> bool {
    let lower = dir_name.to_ascii_lowercase();
    SKIPPED_WEBVIEW_CACHE_DIRS.contains(&lower.as_str())
}

pub fn copy_dir_filtered(src: &Path, dst: &Path, skip_cache: bool) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        if ty.is_symlink() {
            continue;
        }
        let name_lossy = entry.file_name().to_string_lossy().to_string();
        if ty.is_dir() {
            if skip_cache && is_skipped_webview_cache_dir(&name_lossy) {
                continue;
            }
            copy_dir_filtered(&entry.path(), &dst.join(entry.file_name()), skip_cache)?;
        } else {
            if skip_cache && name_lossy.eq_ignore_ascii_case("LOCK") {
                continue;
            }
            if let Err(e) = std::fs::copy(entry.path(), dst.join(entry.file_name())) {
                if !skip_cache {
                    return Err(e);
                }
                // 仅在 WebView2 文件正被占用（sharing violation / permission denied）时跳过，磁盘满或目录缺失仍上报失败
                let is_busy_err = matches!(
                    e.kind(),
                    std::io::ErrorKind::PermissionDenied
                ) || matches!(e.raw_os_error(), Some(32) | Some(33));
                if !is_busy_err {
                    return Err(e);
                }
            }
        }
    }
    Ok(())
}

pub fn copy_dir_all(src: &Path, dst: &Path) -> std::io::Result<()> {
    copy_dir_filtered(src, dst, false)
}

fn format_backup_time(time_str: &str) -> String {
    if let Ok(dt) = chrono::NaiveDateTime::parse_from_str(time_str, "%Y%m%d_%H%M%S_%3f") {
        return dt.format("%Y-%m-%d %H:%M:%S").to_string();
    }
    if let Ok(dt) = chrono::NaiveDateTime::parse_from_str(time_str, "%Y%m%d_%H%M%S") {
        return dt.format("%Y-%m-%d %H:%M:%S").to_string();
    }
    time_str.to_string()
}

#[tauri::command]
pub async fn list_app_backups(
    id: String,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<Vec<BackupInfo>, String> {
    validate_app_id(&id)?;
    let resolved_backup_dir = {
        let cfg = config.lock().await;
        cfg.global_backup_dir.clone()
    };

    let mut backups = Vec::new();
    if let Some(ref b_dir) = resolved_backup_dir {
        if !b_dir.is_empty() {
            let backup_parent = Path::new(b_dir).to_path_buf();
            let prefix = format!("{}_backup_", id);

            backups = tokio::task::spawn_blocking(move || -> Result<Vec<BackupInfo>, String> {
                let mut list = Vec::new();
                if let Ok(entries) = std::fs::read_dir(&backup_parent) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.is_dir() {
                            if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                                if file_name.starts_with(&prefix) {
                                    let time_str = &file_name[prefix.len()..];
                                    let formatted_time = format_backup_time(time_str);
                                    let size = calculate_path_size(&path);
                                    list.push(BackupInfo {
                                        folder_name: file_name.to_string(),
                                        formatted_time,
                                        size,
                                    });
                                }
                            }
                        }
                    }
                }
                Ok(list)
            })
            .await
            .map_err(|e| format!("获取备份列表任务执行失败: {}", e))??;
        }
    }

    backups.sort_by(|a, b| b.folder_name.cmp(&a.folder_name));
    Ok(backups)
}

#[tauri::command]
pub async fn backup_app(
    id: String,
    config: State<'_, Mutex<AppConfig>>,
    app_handle: AppHandle,
) -> Result<(), String> {
    validate_app_id(&id)?;
    let global_backup_dir = {
        let cfg = config.lock().await;
        cfg.global_backup_dir.clone()
    };

    let b_dir = match global_backup_dir {
        Some(d) if !d.is_empty() => d,
        _ => return Err("未配置全局备份目录，无法执行备份。".to_string()),
    };

    backup_app_data_if_needed(&id, &b_dir, &app_handle).await
}

pub async fn backup_app_data_if_needed(
    id: &str,
    global_backup_dir: &str,
    app_handle: &AppHandle,
) -> Result<(), String> {
    validate_app_id(id)?;
    let backup_parent = Path::new(global_backup_dir).to_path_buf();
    let timestamp = chrono::Local::now().format("%Y%m%d_%H%M%S_%3f").to_string();
    let backup_dir_name = format!("{}_backup_{}", id, timestamp);
    let backup_dir = backup_parent.join(&backup_dir_name);

    let app_local_data = app_handle
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("获取应用本地数据目录失败: {}", e))?;
    let dest_dir = app_local_data.join("webview_data").join(id);

    let configured_app_dir = {
        let cfg_mutex = app_handle.state::<Mutex<AppConfig>>();
        let cfg = cfg_mutex.lock().await;
        cfg.apps.iter().find(|a| a.id == id).map(|a| a.path.clone())
    };
    let app_source_dir = configured_app_dir
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| crate::config::config_dir().join("imported_apps").join(id));

    let id_clone = id.to_string();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        if !backup_parent.exists() {
            std::fs::create_dir_all(&backup_parent)
                .map_err(|e| format!("创建全局备份根目录失败: {}", e))?;
        }

        let mut created_backup = false;

        if dest_dir.exists() {
            let storage_backup = backup_dir.join("storage");
            if let Err(e) = copy_dir_filtered(&dest_dir, &storage_backup, true) {
                let _ = std::fs::remove_dir_all(&backup_dir);
                return Err(format!("备份应用数据失败: {}", e));
            }
            created_backup = true;
        }

        if app_source_dir.exists() {
            let app_body_backup = backup_dir.join("app_body");
            if let Err(e) = copy_dir_filtered(&app_source_dir, &app_body_backup, false) {
                let _ = std::fs::remove_dir_all(&backup_dir);
                return Err(format!("备份应用本体失败: {}", e));
            }
            created_backup = true;
        }

        if !created_backup {
            if backup_dir.exists() {
                let _ = std::fs::remove_dir_all(&backup_dir);
            }
            return Err("没有找到可备份的数据或本地程序".to_string());
        }

        // 清理超期备份 (保留最近 10 个)
        let prefix = format!("{}_backup_", id_clone);
        let mut list = Vec::new();
        if let Ok(entries) = std::fs::read_dir(&backup_parent) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                        if file_name.starts_with(&prefix) {
                            list.push(path);
                        }
                    }
                }
            }
        }

        list.sort_by(|a, b| b.file_name().cmp(&a.file_name()));

        if list.len() > 10 {
            for old_path in list.iter().skip(10) {
                let _ = std::fs::remove_dir_all(old_path);
            }
        }

        Ok(())
    })
    .await
    .map_err(|e| format!("备份阻塞任务失败: {}", e))??;

    Ok(())
}

/// 校验备份目录名：必须以 `{id}_backup_` 开头且不含路径穿越字符
pub fn validate_backup_folder_name(id: &str, folder_name: &str) -> Result<(), String> {
    let prefix = format!("{}_backup_", id);
    if !folder_name.starts_with(&prefix)
        || folder_name.contains("..")
        || folder_name.contains('/')
        || folder_name.contains('\\')
        || folder_name.contains(':')
    {
        return Err("备份目录名称非法。".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn restore_backup(
    id: String,
    backup_folder_name: String,
    app_handle: AppHandle,
    servers: State<'_, ServerManager>,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<(), String> {
    validate_app_id(&id)?;
    let window_label = format!("app_win_{}", id);
    if app_handle.get_webview_window(&window_label).is_some() {
        return Err("应用窗口仍处于打开状态，请先关闭窗口后再从备份恢复。".to_string());
    }
    {
        let running = servers.running.lock().await;
        if running.contains_key(&id) {
            return Err("应用正在运行中，无法从备份恢复，请先停止应用。".to_string());
        }
    }

    let global_backup_dir = {
        let cfg = config.lock().await;
        let _app = cfg
            .apps
            .iter()
            .find(|a| a.id == id)
            .ok_or_else(|| format!("找不到应用: {}", id))?;
        cfg.global_backup_dir.clone()
    };

    let b_dir = match global_backup_dir {
        Some(d) if !d.is_empty() => d,
        _ => return Err("未配置全局备份目录，无法还原。".to_string()),
    };

    validate_backup_folder_name(&id, &backup_folder_name)?;

    let app_local_data = app_handle
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("获取应用本地数据目录失败: {}", e))?;
    let dest_dir_buf = app_local_data.join("webview_data").join(&id);
    let id_clone = id.clone();

    let body_restored = tokio::task::spawn_blocking(move || -> Result<bool, String> {
        let backup_parent_canon = Path::new(&b_dir)
            .canonicalize()
            .map_err(|_| "全局备份根目录不存在".to_string())?;
        let backup_path_buf = Path::new(&b_dir).join(&backup_folder_name);
        if !backup_path_buf.exists() {
            return Err("选中的备份目录不存在，请刷新重试。".to_string());
        }
        let backup_canon = backup_path_buf
            .canonicalize()
            .map_err(|_| "无法解析选中的备份目录".to_string())?;
        if !backup_canon.starts_with(&backup_parent_canon) {
            return Err("备份目录路径越界。".to_string());
        }

        let storage_backup = backup_path_buf.join("storage");
        let has_new_structure = storage_backup.exists();
        let looks_like_storage = backup_path_buf.join("Local Storage").exists()
            || backup_path_buf.join("IndexedDB").exists()
            || backup_path_buf.join("Session Storage").exists()
            || backup_path_buf.join("Cookies").exists()
            || backup_path_buf.join("Service Worker").exists()
            || backup_path_buf.join("EBWebView").exists();

        let mut storage_rollback_dir: Option<std::path::PathBuf> = None;

        if has_new_structure || looks_like_storage {
            let src = if has_new_structure {
                &storage_backup
            } else {
                &backup_path_buf
            };
            let dest_parent_dir = dest_dir_buf
                .parent()
                .ok_or_else(|| "无法获取缓存 parent 目录".to_string())?;
            let temp_dest = dest_parent_dir.join(format!("{}_restore_tmp", id_clone));
            if temp_dest.exists() {
                std::fs::remove_dir_all(&temp_dest).ok();
            }

            copy_dir_all(src, &temp_dest).map_err(|e| format!("还原数据复制失败: {}", e))?;

            let old_backup = dest_parent_dir.join(format!("{}_old_tmp", id_clone));
            if old_backup.exists() {
                std::fs::remove_dir_all(&old_backup).ok();
            }
            if dest_dir_buf.exists() {
                let mut success = false;
                let mut last_err = None;
                for _ in 0..10 {
                    match std::fs::rename(&dest_dir_buf, &old_backup) {
                        Ok(_) => {
                            success = true;
                            break;
                        }
                        Err(e) => {
                            last_err = Some(e);
                            std::thread::sleep(std::time::Duration::from_millis(200));
                        }
                    }
                }
                if !success {
                    let _ = std::fs::remove_dir_all(&temp_dest);
                    let err_msg = last_err
                        .map(|e| e.to_string())
                        .unwrap_or_else(|| "未知错误".to_string());
                    return Err(format!(
                        "备份原缓存目录失败（由于浏览器进程尚未释放文件锁，请稍后重试）: {}",
                        err_msg
                    ));
                }
                storage_rollback_dir = Some(old_backup.clone());
            }
            if let Err(e) = std::fs::rename(&temp_dest, &dest_dir_buf) {
                if let Some(ref rb) = storage_rollback_dir {
                    let _ = std::fs::rename(rb, &dest_dir_buf);
                }
                let _ = std::fs::remove_dir_all(&temp_dest);
                return Err(format!("替换缓存目录失败: {}", e));
            }
        }

        let app_body_backup = backup_path_buf.join("app_body");
        let mut body_restored = false;
        if app_body_backup.exists() {
            let target_dir = crate::config::config_dir()
                .join("imported_apps")
                .join(&id_clone);
            let target_parent_dir = target_dir
                .parent()
                .ok_or_else(|| "无法获取本地应用 parent 目录".to_string())?;
            let temp_target = target_parent_dir.join(format!("{}_restore_tmp", id_clone));
            if temp_target.exists() {
                std::fs::remove_dir_all(&temp_target).ok();
            }
            if let Err(e) = std::fs::create_dir_all(&temp_target)
                .and_then(|_| copy_dir_all(&app_body_backup, &temp_target))
            {
                let _ = std::fs::remove_dir_all(&temp_target);
                if let Some(ref rb) = storage_rollback_dir {
                    let _ = std::fs::remove_dir_all(&dest_dir_buf);
                    let _ = std::fs::rename(rb, &dest_dir_buf);
                }
                return Err(format!("还原本体复制失败: {}", e));
            }

            let old_target_backup = target_parent_dir.join(format!("{}_old_tmp", id_clone));
            if old_target_backup.exists() {
                std::fs::remove_dir_all(&old_target_backup).ok();
            }
            if target_dir.exists() {
                if let Err(e) = std::fs::rename(&target_dir, &old_target_backup) {
                    let _ = std::fs::remove_dir_all(&temp_target);
                    if let Some(ref rb) = storage_rollback_dir {
                        let _ = std::fs::remove_dir_all(&dest_dir_buf);
                        let _ = std::fs::rename(rb, &dest_dir_buf);
                    }
                    return Err(format!("备份原本体目录失败: {}", e));
                }
            }
            if let Err(e) = std::fs::rename(&temp_target, &target_dir) {
                if old_target_backup.exists() {
                    let _ = std::fs::rename(&old_target_backup, &target_dir);
                }
                let _ = std::fs::remove_dir_all(&temp_target);
                if let Some(ref rb) = storage_rollback_dir {
                    let _ = std::fs::remove_dir_all(&dest_dir_buf);
                    let _ = std::fs::rename(rb, &dest_dir_buf);
                }
                return Err(format!("替换本体目录失败: {}", e));
            }
            if old_target_backup.exists() {
                let _ = std::fs::remove_dir_all(&old_target_backup);
            }
            body_restored = true;
        }

        if let Some(ref rb) = storage_rollback_dir {
            if rb.exists() {
                let _ = std::fs::remove_dir_all(rb);
            }
        }
        Ok(body_restored)
    })
    .await
    .map_err(|e| format!("还原阻塞任务执行失败: {}", e))??;

    if body_restored {
        let target_dir = crate::config::config_dir().join("imported_apps").join(&id);
        let new_path = target_dir.to_string_lossy().to_string();
        let (owned_cfg_to_save, prev_app_opt) = {
            let mut cfg = config.lock().await;
            let mut to_save = None;
            let mut prev_app = None;
            if let Some(app) = cfg.apps.iter_mut().find(|a| a.id == id) {
                if app.path != new_path || app.thumbnail.is_some() {
                    prev_app = Some(app.clone());
                    app.path = new_path;
                    app.thumbnail = None;
                    to_save = Some((*cfg).clone());
                }
            }
            (to_save, prev_app)
        };

        let id_for_cleanup = id.clone();
        let save_res = tokio::task::spawn_blocking(move || -> Result<(), String> {
            super::app_config::remove_custom_covers(&id_for_cleanup);
            if let Some(owned_cfg) = owned_cfg_to_save {
                crate::config::save_config(&owned_cfg)?;
            }
            Ok(())
        })
        .await
        .map_err(|e| format!("清理并保存还原配置失败: {}", e))
        .and_then(|r| r);

        if let Err(err) = save_res {
            if let Some(prev_app) = prev_app_opt {
                let mut cfg = config.lock().await;
                if let Some(slot) = cfg.apps.iter_mut().find(|a| a.id == id) {
                    *slot = prev_app;
                }
            }
            return Err(err);
        }

        if let Some(main_win) = app_handle.get_webview_window("main") {
            let _ = main_win.emit("thumbnail-updated", id);
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn clear_app_backup(
    id: String,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<(), String> {
    validate_app_id(&id)?;
    let global_backup_dir = {
        let cfg = config.lock().await;
        cfg.global_backup_dir.clone()
    };

    if let Some(b_dir) = global_backup_dir {
        if !b_dir.is_empty() {
            tokio::task::spawn_blocking(move || {
                let backup_parent = Path::new(&b_dir);
                let prefix = format!("{}_backup_", id);
                if let Ok(entries) = std::fs::read_dir(backup_parent) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.is_dir() {
                            if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                                if file_name.starts_with(&prefix) {
                                    let _ = std::fs::remove_dir_all(path);
                                }
                            }
                        }
                    }
                }
            })
            .await
            .map_err(|e| format!("清理备份任务失败: {}", e))?;
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_backup_folder_blocks_traversal() {
        assert!(validate_backup_folder_name("abc12345", "abc12345_backup_20260822_120000").is_ok());
        assert!(validate_backup_folder_name("abc12345", "abc12345_backup_../evil").is_err());
        assert!(validate_backup_folder_name("abc12345", "other_backup_20260822_120000").is_err());
        assert!(validate_backup_folder_name("abc12345", "abc12345_backup_a/b").is_err());
    }

    #[test]
    fn backup_skips_webview_caches_and_keeps_user_data() {
        let base = std::env::temp_dir().join(format!("webbox_bak_test_{}", std::process::id()));
        let src = base.join("src");
        let dst = base.join("dst");
        std::fs::create_dir_all(src.join("EBWebView/Default/Local Storage/leveldb")).unwrap();
        std::fs::create_dir_all(src.join("EBWebView/Default/IndexedDB")).unwrap();
        std::fs::create_dir_all(src.join("EBWebView/Default/Cache/Cache_Data")).unwrap();
        std::fs::create_dir_all(src.join("EBWebView/Default/Code Cache/js")).unwrap();
        std::fs::create_dir_all(src.join("EBWebView/Default/GPUCache")).unwrap();

        std::fs::write(
            src.join("EBWebView/Default/Local Storage/leveldb/0001.ldb"),
            b"quiz",
        )
        .unwrap();
        std::fs::write(src.join("EBWebView/Default/IndexedDB/data.db"), b"idb").unwrap();
        std::fs::write(
            src.join("EBWebView/Default/Cache/Cache_Data/f_001"),
            b"junk",
        )
        .unwrap();
        std::fs::write(src.join("EBWebView/Default/Code Cache/js/001"), b"junk").unwrap();
        std::fs::write(src.join("EBWebView/Default/GPUCache/data_0"), b"junk").unwrap();

        copy_dir_filtered(&src, &dst, true).unwrap();

        assert!(dst.join("EBWebView/Default/Local Storage/leveldb/0001.ldb").exists());
        assert!(dst.join("EBWebView/Default/IndexedDB/data.db").exists());
        assert!(!dst.join("EBWebView/Default/Cache").exists());
        assert!(!dst.join("EBWebView/Default/Code Cache").exists());
        assert!(!dst.join("EBWebView/Default/GPUCache").exists());

        let _ = std::fs::remove_dir_all(&base);
    }
}
