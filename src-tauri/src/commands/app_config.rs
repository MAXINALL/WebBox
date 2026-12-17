use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;
use crate::config::{AppConfig, AppMeta};
use crate::server::ServerManager;
use super::backup::copy_dir_all;

// 检测目录中的 HTML 入口文件，优先检测 index.html
pub fn detect_entry_file(path: &std::path::Path) -> Result<String, String> {
    if path.join("index.html").exists() {
        return Ok("index.html".to_string());
    }
    let entries = std::fs::read_dir(path)
        .map_err(|e| format!("无法读取目录: {}", e))?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(ext) = p.extension() {
                if ext == "html" {
                    if let Some(file_name) = p.file_name() {
                        return Ok(file_name.to_string_lossy().to_string());
                    }
                }
            }
        }
    }
    Err("未找到任何 .html 文件".to_string())
}

#[tauri::command]
pub async fn list_apps(
    config: State<'_, Mutex<AppConfig>>,
) -> Result<Vec<AppMeta>, String> {
    let cfg = config.lock().await;
    Ok(cfg.apps.clone())
}

#[tauri::command]
pub async fn add_app(
    name: String,
    path: String,
    entry: Option<String>,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<AppMeta, String> {
    let id = nanoid::nanoid!(8);
    let id_for_copy = id.clone();
    let path_for_copy = path.clone();

    let (registered_path, registered_entry) = tokio::task::spawn_blocking(move || -> Result<(String, String), String> {
        let fs_path = std::path::Path::new(&path_for_copy);
        if !fs_path.exists() {
            return Err(format!("路径不存在: {}", path_for_copy));
        }

        let target_dir = crate::config::config_dir().join("imported_apps").join(&id_for_copy);
        std::fs::create_dir_all(&target_dir)
            .map_err(|e| format!("无法创建导入应用存储目录: {}", e))?;

        let copy_res = if fs_path.is_file() {
            let dest_file = target_dir.join("index.html");
            std::fs::copy(fs_path, &dest_file)
                .map(|_| (target_dir.to_string_lossy().to_string(), "index.html".to_string()))
                .map_err(|e| format!("复制 HTML 单文件失败: {}", e))
        } else if fs_path.is_dir() {
            let entry_file = entry.unwrap_or_else(|| {
                detect_entry_file(fs_path).unwrap_or_else(|_| "index.html".to_string())
            });
            copy_dir_all(fs_path, &target_dir)
                .map(|_| (target_dir.to_string_lossy().to_string(), entry_file))
                .map_err(|e| format!("复制目录失败: {}", e))
        } else {
            Err("无效的文件路径类型".to_string())
        };

        if copy_res.is_err() {
            let _ = std::fs::remove_dir_all(&target_dir);
        }
        copy_res
    })
    .await
    .map_err(|e| format!("导入应用任务失败: {}", e))??;

    let app_meta = AppMeta {
        id: id.clone(),
        name,
        path: registered_path,
        entry: registered_entry,
        created_at: chrono::Utc::now(),
        tags: Vec::new(),
        thumbnail: None,
        port: None,
        backup_enabled: Some(false),
        backup_dir: None,
        backup_freq: Some("close".to_string()),
        window_width: None,
        window_height: None,
        window_x: None,
        window_y: None,
        window_maximized: None,
        pinned: Some(false),
    };

    let owned_cfg = {
        let mut cfg = config.lock().await;
        cfg.apps.push(app_meta.clone());
        (*cfg).clone()
    };

    tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg))
        .await
        .map_err(|e| format!("保存应用配置任务失败: {}", e))??;
    crate::logger::log_message("info", "APP_CONFIG", &format!("成功导入应用: 名称={}, ID={}, 入口={}", app_meta.name, app_meta.id, app_meta.entry));

    Ok(app_meta)
}

#[tauri::command]
pub async fn remove_app(
    id: String,
    config: State<'_, Mutex<AppConfig>>,
    servers: State<'_, ServerManager>,
    app_handle: AppHandle,
) -> Result<(), String> {
    let _ = super::web_server::stop_app(id.clone(), servers, app_handle.clone()).await;

    let removed_app = {
        let mut cfg = config.lock().await;
        let pos = cfg.apps.iter().position(|a| a.id == id);
        if let Some(idx) = pos {
            let app = cfg.apps.remove(idx);
            let owned_cfg = (*cfg).clone();
            Some((app, owned_cfg))
        } else {
            None
        }
    };

    if let Some((app, owned_cfg)) = removed_app {
        let app_local_data = app_handle.path().app_local_data_dir()
            .map_err(|e| format!("无法获取本地数据目录: {}", e))?;
        let id_clone = id.clone();

        tokio::task::spawn_blocking(move || -> Result<(), String> {
            crate::config::save_config(&owned_cfg)?;

            for ext in ["svg", "png", "jpg", "jpeg", "webp"] {
                let thumb_path = crate::config::thumbnails_dir().join(format!("{}.{}", id_clone, ext));
                if thumb_path.exists() {
                    let _ = std::fs::remove_file(thumb_path);
                }
            }

            let app_dir = crate::config::config_dir().join("imported_apps").join(&id_clone);
            if app_dir.exists() {
                let _ = std::fs::remove_dir_all(app_dir);
            }

            let webview_data_dir = app_local_data.join("webview_data").join(&id_clone);
            if webview_data_dir.exists() {
                let _ = std::fs::remove_dir_all(webview_data_dir);
            }
            Ok(())
        })
        .await
        .map_err(|e| format!("删除应用任务失败: {}", e))??;

        crate::logger::log_message("info", "APP_CONFIG", &format!("已彻底删除应用: 名称={}, ID={}", app.name, id));
    }
    Ok(())
}

#[tauri::command]
pub async fn update_app(
    id: String,
    name: Option<String>,
    path: Option<String>,
    entry: Option<String>,
    tags: Option<Vec<String>>,
    backup_enabled: Option<bool>,
    backup_dir: Option<String>,
    backup_freq: Option<String>,
    pinned: Option<bool>,
    config: State<'_, Mutex<AppConfig>>,
    servers: State<'_, ServerManager>,
) -> Result<AppMeta, String> {
    if path.is_some() {
        let mut running = servers.running.lock().await;
        if let Some(app) = running.remove(&id) {
            app.handle.abort();
        }
    }

    let mut registered_path = None;
    let mut registered_entry = None;

    if let Some(p) = path {
        let fs_path = std::path::Path::new(&p);
        if !fs_path.exists() {
            return Err(format!("要覆盖更新的源路径不存在: {}", p));
        }

        let target_dir = crate::config::config_dir().join("imported_apps").join(&id);
        let fs_path_buf = fs_path.to_path_buf();
        let is_file = fs_path.is_file();
        let entry_clone = entry.clone();

        let (r_path, r_entry) = tokio::task::spawn_blocking(move || -> Result<(String, String), String> {
            if target_dir.exists() {
                std::fs::remove_dir_all(&target_dir)
                    .map_err(|e| format!("删除旧本体目录失败: {}", e))?;
            }
            std::fs::create_dir_all(&target_dir)
                .map_err(|e| format!("创建本体目录失败: {}", e))?;

            if is_file {
                let dest_file = target_dir.join("index.html");
                std::fs::copy(&fs_path_buf, &dest_file)
                    .map_err(|e| format!("复制 HTML 单文件失败: {}", e))?;
                Ok((target_dir.to_string_lossy().to_string(), "index.html".to_string()))
            } else {
                let entry_file = entry_clone.unwrap_or_else(|| {
                    detect_entry_file(&fs_path_buf).unwrap_or_else(|_| "index.html".to_string())
                });
                copy_dir_all(&fs_path_buf, &target_dir).map_err(|e| format!("复制目录失败: {}", e))?;
                Ok((target_dir.to_string_lossy().to_string(), entry_file))
            }
        }).await.map_err(|e| format!("更新目录任务执行失败: {}", e))??;

        registered_path = Some(r_path);
        registered_entry = Some(r_entry);
    }

    let mut cfg = config.lock().await;
    let pos = cfg.apps.iter().position(|a| a.id == id)
        .ok_or_else(|| format!("找不到应用: {}", id))?;

    let mut app = cfg.apps[pos].clone();
    let mut changed = false;
    if let Some(n) = name {
        if app.name != n {
            app.name = n;
            changed = true;
        }
    }
    
    if let (Some(ref r_path), Some(ref r_entry)) = (&registered_path, &registered_entry) {
        app.path = r_path.clone();
        app.entry = r_entry.clone();
        changed = true;
    } else if let Some(e) = entry {
        if app.entry != e {
            app.entry = e;
            changed = true;
        }
    }
    
    if let Some(t) = tags {
        if app.tags != t {
            app.tags = t;
            changed = true;
        }
    }
    if let Some(be) = backup_enabled {
        app.backup_enabled = Some(be);
        changed = true;
    }
    if let Some(bd) = backup_dir {
        app.backup_dir = Some(bd);
        changed = true;
    }
    if let Some(bf) = backup_freq {
        app.backup_freq = Some(bf);
        changed = true;
    }
    if let Some(pin) = pinned {
        app.pinned = Some(pin);
        changed = true;
    }

    if changed {
        cfg.apps[pos] = app.clone();
        crate::config::save_config(&cfg)?;
    }

    Ok(app)
}

#[tauri::command]
pub async fn detect_entry(path: String) -> Result<String, String> {
    let p = std::path::Path::new(&path);
    if !p.exists() {
        return Err(format!("路径不存在: {}", path));
    }
    detect_entry_file(p)
}

#[tauri::command]
pub async fn get_global_config(
    config: State<'_, Mutex<AppConfig>>,
) -> Result<AppConfig, String> {
    let cfg = config.lock().await;
    Ok(cfg.clone())
}

#[tauri::command]
pub async fn update_global_config(
    custom_categories: Option<Vec<String>>,
    default_category: Option<String>,
    global_backup_dir: Option<String>,
    global_backup_enabled: Option<bool>,
    theme: Option<String>,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<(), String> {
    let owned_cfg = {
        let mut cfg = config.lock().await;
        if let Some(cats) = custom_categories {
            cfg.custom_categories = cats;
        }
        if let Some(cat) = default_category {
            let trimmed = cat.trim().to_string();
            if !trimmed.is_empty() {
                cfg.default_category = trimmed;
            }
        }
        if let Some(dir) = global_backup_dir {
            cfg.global_backup_dir = if dir.trim().is_empty() { None } else { Some(dir) };
        }
        if let Some(enabled) = global_backup_enabled {
            cfg.global_backup_enabled = Some(enabled);
        }
        if let Some(t) = theme {
            let trimmed = t.trim().to_string();
            if trimmed == "light" || trimmed == "dark" {
                cfg.theme = Some(trimmed);
            }
        }
        (*cfg).clone()
    };

    tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg))
        .await
        .map_err(|e| format!("保存全局配置任务失败: {}", e))??;
    Ok(())
}

#[tauri::command]
pub async fn reorder_apps(
    ordered_ids: Vec<String>,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<(), String> {
    let mut cfg = config.lock().await;

    // 建立 id -> AppMeta 映射，按给定顺序重排
    let map: std::collections::HashMap<String, AppMeta> =
        cfg.apps.iter().map(|a| (a.id.clone(), a.clone())).collect();

    let mut new_apps: Vec<AppMeta> = Vec::with_capacity(cfg.apps.len());
    for id in ordered_ids.iter() {
        if let Some(app) = map.get(id) {
            new_apps.push(app.clone());
        }
    }
    // 兜底：ordered_ids 未覆盖到的 app（理论上不应出现）按原顺序追加，避免丢失
    for app in cfg.apps.iter() {
        if !ordered_ids.contains(&app.id) {
            new_apps.push(app.clone());
        }
    }

    // 写回新顺序，再克隆出拥有所有权的配置，供阻塞任务使用（MutexGuard 不能逃逸到 'static 闭包）
    cfg.apps = new_apps;
    let owned_cfg = (*cfg).clone();
    drop(cfg);

    // 阻塞 IO 放入 spawn_blocking（异步命令铁律）
    tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg))
        .await
        .map_err(|e| format!("保存排序任务失败: {}", e))??;

    Ok(())
}

const MAX_COVER_BYTES: u64 = 4 * 1024 * 1024;
const COVER_EXTS: [&str; 5] = ["svg", "png", "jpg", "jpeg", "webp"];

fn cover_mime(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "svg" => Some("image/svg+xml"),
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn read_cover_data_uri(path: &std::path::Path) -> Result<Option<String>, String> {
    if !path.is_file() {
        return Ok(None);
    }
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    let mime = match cover_mime(ext) {
        Some(m) => m,
        None => return Ok(None),
    };
    let meta = std::fs::metadata(path).map_err(|e| format!("读取封面信息失败: {}", e))?;
    if meta.len() > MAX_COVER_BYTES {
        return Err("封面图片不能超过 4MB".to_string());
    }
    let bytes = std::fs::read(path).map_err(|e| format!("读取封面文件失败: {}", e))?;
    use base64::prelude::*;
    let b64 = BASE64_STANDARD.encode(bytes);
    Ok(Some(format!("data:{};base64,{}", mime, b64)))
}

fn remove_custom_covers(id: &str) {
    let dir = crate::config::thumbnails_dir();
    for ext in COVER_EXTS {
        let p = dir.join(format!("{}.{}", id, ext));
        if p.exists() {
            let _ = std::fs::remove_file(p);
        }
    }
}

#[tauri::command]
pub async fn get_app_cover(
    id: String,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<Option<String>, String> {
    let app_path = {
        let cfg = config.lock().await;
        cfg.apps.iter().find(|a| a.id == id).map(|a| a.path.clone())
    };

    tokio::task::spawn_blocking(move || -> Result<Option<String>, String> {
        let thumbs_dir = crate::config::thumbnails_dir();
        for ext in COVER_EXTS {
            let p = thumbs_dir.join(format!("{}.{}", id, ext));
            if let Some(uri) = read_cover_data_uri(&p)? {
                return Ok(Some(uri));
            }
        }
        if let Some(dir_str) = app_path {
            let dir = std::path::Path::new(&dir_str);
            for stem in ["cover", "preview"] {
                for ext in COVER_EXTS {
                    let p = dir.join(format!("{}.{}", stem, ext));
                    if let Some(uri) = read_cover_data_uri(&p)? {
                        return Ok(Some(uri));
                    }
                }
            }
        }
        Ok(None)
    })
    .await
    .map_err(|e| format!("读取应用封面任务失败: {}", e))?
}

#[tauri::command]
pub async fn pick_app_cover(
    id: String,
    app_handle: AppHandle,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    tokio::task::spawn_blocking(move || -> Result<Option<String>, String> {
        let picked = app_handle
            .dialog()
            .file()
            .add_filter("图片封面", &["png", "jpg", "jpeg", "webp", "svg"])
            .blocking_pick_file();

        let src_path = match picked {
            Some(tauri_plugin_dialog::FilePath::Path(p)) => p,
            Some(tauri_plugin_dialog::FilePath::Url(url)) => url
                .to_file_path()
                .map_err(|_| "不支持的封面路径格式".to_string())?,
            None => return Ok(None),
        };

        let ext = src_path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();
        if cover_mime(&ext).is_none() {
            return Err("仅支持 PNG、JPG、WEBP 或 SVG 图片".to_string());
        }

        let uri = read_cover_data_uri(&src_path)?
            .ok_or_else(|| "无效的图片文件".to_string())?;

        remove_custom_covers(&id);
        let dest = crate::config::thumbnails_dir().join(format!("{}.{}", id, ext));
        std::fs::copy(&src_path, &dest)
            .map_err(|e| format!("保存封面文件失败: {}", e))?;

        Ok(Some(uri))
    })
    .await
    .map_err(|e| format!("选择封面任务失败: {}", e))?
}

#[tauri::command]
pub async fn clear_app_cover(id: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        remove_custom_covers(&id);
        Ok(())
    })
    .await
    .map_err(|e| format!("清除封面任务失败: {}", e))?
}
