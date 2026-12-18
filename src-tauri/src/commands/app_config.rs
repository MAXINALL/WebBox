use std::collections::HashSet;
use std::io::Read;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;
use crate::config::{validate_app_id, AppConfig, AppMeta};
use crate::server::ServerManager;
use super::backup::copy_dir_all;

// 检测目录中的 HTML 入口文件，优先检测 index.html
pub fn detect_entry_file(path: &std::path::Path) -> Result<String, String> {
    if path.join("index.html").exists() {
        return Ok("index.html".to_string());
    }
    let entries = std::fs::read_dir(path)
        .map_err(|e| format!("无法读取目录: {}", e))?;
    let mut html_files: Vec<String> = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            let ext_ok = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("html") || e.eq_ignore_ascii_case("htm"))
                .unwrap_or(false);
            if ext_ok {
                if let Some(file_name) = p.file_name() {
                    html_files.push(file_name.to_string_lossy().to_string());
                }
            }
        }
    }
    html_files.sort();
    html_files
        .into_iter()
        .next()
        .ok_or_else(|| "未找到任何 .html 文件".to_string())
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

        if fs_path.is_file() {
            let ext_ok = fs_path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("html") || e.eq_ignore_ascii_case("htm"))
                .unwrap_or(false);
            if !ext_ok {
                return Err("导入单文件仅支持 .html 或 .htm 文件".to_string());
            }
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
            let entry_file = match entry {
                Some(e) if !e.trim().is_empty() => e,
                _ => detect_entry_file(fs_path)?,
            };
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

    let save_res = tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg))
        .await
        .map_err(|e| format!("保存应用配置任务失败: {}", e))
        .and_then(|r| r);

    if let Err(err) = save_res {
        let mut cfg = config.lock().await;
        cfg.apps.retain(|a| a.id != id);
        drop(cfg);
        let rollback_id = id.clone();
        let _ = tokio::task::spawn_blocking(move || {
            let target_dir = crate::config::config_dir().join("imported_apps").join(&rollback_id);
            let _ = std::fs::remove_dir_all(&target_dir);
        })
        .await;
        return Err(err);
    }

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
    validate_app_id(&id)?;
    let _ = super::web_server::stop_app(id.clone(), servers, app_handle.clone()).await;

    let removed_app = {
        let mut cfg = config.lock().await;
        let pos = cfg.apps.iter().position(|a| a.id == id);
        if let Some(idx) = pos {
            let app = cfg.apps.remove(idx);
            let owned_cfg = (*cfg).clone();
            Some((idx, app, owned_cfg))
        } else {
            None
        }
    };

    if let Some((orig_idx, app, owned_cfg)) = removed_app {
        let app_local_data = match app_handle
            .path()
            .app_local_data_dir()
            .map_err(|e| format!("无法获取本地数据目录: {}", e))
        {
            Ok(dir) => dir,
            Err(err) => {
                let mut cfg = config.lock().await;
                if !cfg.apps.iter().any(|a| a.id == app.id) {
                    let insert_at = orig_idx.min(cfg.apps.len());
                    cfg.apps.insert(insert_at, app);
                }
                return Err(err);
            }
        };
        let id_clone = id.clone();

        let op_res = tokio::task::spawn_blocking(move || -> Result<(), String> {
            crate::config::save_config(&owned_cfg)?;

            remove_custom_covers(&id_clone);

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
        .map_err(|e| format!("删除应用任务失败: {}", e))
        .and_then(|r| r);

        if let Err(err) = op_res {
            let mut cfg = config.lock().await;
            if !cfg.apps.iter().any(|a| a.id == app.id) {
                let insert_at = orig_idx.min(cfg.apps.len());
                cfg.apps.insert(insert_at, app);
            }
            return Err(err);
        }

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
    app_handle: AppHandle,
) -> Result<AppMeta, String> {
    validate_app_id(&id)?;

    {
        let cfg = config.lock().await;
        if !cfg.apps.iter().any(|a| a.id == id) {
            return Err(format!("找不到应用: {}", id));
        }
    }

    let mut registered_path = None;
    let mut registered_entry = None;

    if let Some(p) = path {
        let _ = super::web_server::stop_app(id.clone(), servers, app_handle.clone()).await;

        let id_clone = id.clone();
        let entry_clone = entry.clone();

        let (r_path, r_entry) = tokio::task::spawn_blocking(move || -> Result<(String, String), String> {
            let fs_path = std::path::Path::new(&p);
            if !fs_path.exists() {
                return Err(format!("要覆盖更新的源路径不存在: {}", p));
            }
            let is_file = fs_path.is_file();
            if is_file {
                let ext_ok = fs_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("html") || e.eq_ignore_ascii_case("htm"))
                    .unwrap_or(false);
                if !ext_ok {
                    return Err("覆盖更新单文件仅支持 .html 或 .htm 文件".to_string());
                }
            }

            let apps_root = crate::config::config_dir().join("imported_apps");
            std::fs::create_dir_all(&apps_root)
                .map_err(|e| format!("无法创建应用存储根目录: {}", e))?;
            let target_dir = apps_root.join(&id_clone);

            if let (Ok(src_canon), Ok(dst_canon)) = (fs_path.canonicalize(), target_dir.canonicalize()) {
                if src_canon == dst_canon {
                    return Err("源目录与当前托管目录相同，无需覆盖自身".to_string());
                }
            }

            let temp_dir = apps_root.join(format!("{}_update_tmp", id_clone));
            let old_dir = apps_root.join(format!("{}_old_tmp", id_clone));
            if temp_dir.exists() {
                std::fs::remove_dir_all(&temp_dir).ok();
            }
            if old_dir.exists() {
                std::fs::remove_dir_all(&old_dir).ok();
            }
            std::fs::create_dir_all(&temp_dir)
                .map_err(|e| format!("创建更新临时目录失败: {}", e))?;

            let entry_result = if is_file {
                let dest_file = temp_dir.join("index.html");
                std::fs::copy(fs_path, &dest_file)
                    .map(|_| "index.html".to_string())
                    .map_err(|e| format!("复制 HTML 单文件失败: {}", e))
            } else {
                let entry_file = match entry_clone {
                    Some(e) if !e.trim().is_empty() => e,
                    _ => detect_entry_file(fs_path)?,
                };
                copy_dir_all(fs_path, &temp_dir)
                    .map(|_| entry_file)
                    .map_err(|e| format!("复制目录失败: {}", e))
            };

            let entry_file = match entry_result {
                Ok(f) => f,
                Err(e) => {
                    let _ = std::fs::remove_dir_all(&temp_dir);
                    return Err(e);
                }
            };

            if target_dir.exists() {
                if let Err(e) = std::fs::rename(&target_dir, &old_dir) {
                    let _ = std::fs::remove_dir_all(&temp_dir);
                    return Err(format!("备份旧应用目录失败: {}", e));
                }
            }

            if let Err(e) = std::fs::rename(&temp_dir, &target_dir) {
                if old_dir.exists() {
                    let _ = std::fs::rename(&old_dir, &target_dir);
                }
                let _ = std::fs::remove_dir_all(&temp_dir);
                return Err(format!("替换应用目录失败: {}", e));
            }

            if old_dir.exists() {
                let _ = std::fs::remove_dir_all(&old_dir);
            }

            Ok((target_dir.to_string_lossy().to_string(), entry_file))
        }).await.map_err(|e| format!("更新目录任务执行失败: {}", e))??;

        registered_path = Some(r_path);
        registered_entry = Some(r_entry);
    }

    let (app_result, owned_cfg_opt, prev_app_opt) = {
        let mut cfg = config.lock().await;
        let pos = cfg.apps.iter().position(|a| a.id == id)
            .ok_or_else(|| format!("找不到应用: {}", id))?;

        let prev_app = cfg.apps[pos].clone();
        let mut app = prev_app.clone();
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

        let owned = if changed {
            cfg.apps[pos] = app.clone();
            Some((*cfg).clone())
        } else {
            None
        };
        (app, owned, if changed { Some(prev_app) } else { None })
    };

    if let Some(owned_cfg) = owned_cfg_opt {
        let save_res = tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg))
            .await
            .map_err(|e| format!("保存应用配置任务失败: {}", e))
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
    }

    Ok(app_result)
}

#[tauri::command]
pub async fn detect_entry(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let p = std::path::Path::new(&path);
        if !p.exists() {
            return Err(format!("路径不存在: {}", path));
        }
        if p.is_file() {
            return Ok("index.html".to_string());
        }
        detect_entry_file(p)
    })
    .await
    .map_err(|e| format!("检测入口文件任务失败: {}", e))?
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
    let (prev_cfg, owned_cfg) = {
        let mut cfg = config.lock().await;
        let prev = (*cfg).clone();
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
        let next = (*cfg).clone();
        (prev, next)
    };

    let save_res = tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg))
        .await
        .map_err(|e| format!("保存全局配置任务失败: {}", e))
        .and_then(|r| r);
    if let Err(err) = save_res {
        let mut cfg = config.lock().await;
        *cfg = prev_cfg;
        return Err(err);
    }
    Ok(())
}

#[tauri::command]
pub async fn reorder_apps(
    ordered_ids: Vec<String>,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<(), String> {
    let (prev_apps, owned_cfg) = {
        let mut cfg = config.lock().await;
        let prev_apps = cfg.apps.clone();

        let map: std::collections::HashMap<String, AppMeta> =
            cfg.apps.iter().map(|a| (a.id.clone(), a.clone())).collect();

        let mut seen = HashSet::with_capacity(cfg.apps.len());
        let mut new_apps: Vec<AppMeta> = Vec::with_capacity(cfg.apps.len());
        for id in ordered_ids.iter() {
            if seen.insert(id.clone()) {
                if let Some(app) = map.get(id) {
                    new_apps.push(app.clone());
                }
            }
        }
        for app in cfg.apps.iter() {
            if seen.insert(app.id.clone()) {
                new_apps.push(app.clone());
            }
        }

        cfg.apps = new_apps;
        let next = (*cfg).clone();
        (prev_apps, next)
    };

    let save_res = tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg))
        .await
        .map_err(|e| format!("保存排序任务失败: {}", e))
        .and_then(|r| r);
    if let Err(err) = save_res {
        let mut cfg = config.lock().await;
        cfg.apps = prev_apps;
        return Err(err);
    }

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

pub fn remove_custom_covers(id: &str) {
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
    validate_app_id(&id)?;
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
    validate_app_id(&id)?;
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
    validate_app_id(&id)?;
    tokio::task::spawn_blocking(move || {
        remove_custom_covers(&id);
        Ok(())
    })
    .await
    .map_err(|e| format!("清除封面任务失败: {}", e))?
}

const MAX_ICON_BYTES: u64 = 512 * 1024;
const MAX_DATA_ICON_LEN: usize = 256 * 1024;
const ICON_FILENAMES: [&str; 7] = [
    "favicon.svg",
    "favicon.png",
    "favicon.ico",
    "icon.svg",
    "icon.png",
    "logo.svg",
    "logo.png",
];

fn icon_mime(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "svg" => Some("image/svg+xml"),
        "png" => Some("image/png"),
        "ico" => Some("image/x-icon"),
        "webp" => Some("image/webp"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        _ => None,
    }
}

fn read_icon_data_uri(path: &std::path::Path) -> Option<String> {
    if !path.is_file() {
        return None;
    }
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    let mime = icon_mime(ext)?;
    let meta = std::fs::metadata(path).ok()?;
    if meta.len() == 0 || meta.len() > MAX_ICON_BYTES {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    use base64::prelude::*;
    Some(format!("data:{};base64,{}", mime, BASE64_STANDARD.encode(bytes)))
}

fn extract_attr_value(tag: &str, attr_name: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let needle = format!("{}=", attr_name);
    let mut search_from = 0;
    while let Some(pos) = lower[search_from..].find(&needle) {
        let abs = search_from + pos;
        let prev_ok = abs == 0
            || lower.as_bytes()[abs - 1].is_ascii_whitespace();
        let after_eq = abs + needle.len();
        if prev_ok && after_eq <= tag.len() {
            let rest = tag[after_eq..].trim_start();
            if let Some(first) = rest.chars().next() {
                if first == '"' || first == '\'' {
                    let inner = &rest[1..];
                    if let Some(end) = inner.find(first) {
                        return Some(inner[..end].trim().to_string());
                    }
                } else {
                    let end = rest.find(|c: char| c.is_ascii_whitespace() || c == '>').unwrap_or(rest.len());
                    return Some(rest[..end].trim().to_string());
                }
            }
        }
        search_from = after_eq;
    }
    None
}

pub fn extract_html_icon_href(html: &str) -> Option<String> {
    let limit = html.char_indices().take(16384).last().map(|(i, c)| i + c.len_utf8()).unwrap_or(0);
    let slice = &html[..limit];
    let lower = slice.to_ascii_lowercase();
    let mut cursor = 0;
    while let Some(start) = lower[cursor..].find("<link") {
        let tag_start = cursor + start;
        let next_char = lower.as_bytes().get(tag_start + 5).copied().unwrap_or(b' ');
        if !next_char.is_ascii_whitespace() && next_char != b'>' {
            cursor = tag_start + 5;
            continue;
        }
        let Some(end_rel) = lower[tag_start..].find('>') else {
            break;
        };
        let tag = &slice[tag_start..=tag_start + end_rel];
        if let Some(rel) = extract_attr_value(tag, "rel") {
            let is_icon = rel
                .to_ascii_lowercase()
                .split_whitespace()
                .any(|tok| tok == "icon" || tok == "shortcut" || tok == "apple-touch-icon");
            if is_icon {
                if let Some(href) = extract_attr_value(tag, "href") {
                    if !href.is_empty() {
                        return Some(href);
                    }
                }
            }
        }
        cursor = tag_start + end_rel + 1;
    }
    None
}

#[tauri::command]
pub async fn get_app_icon(
    id: String,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<Option<String>, String> {
    validate_app_id(&id)?;
    let (app_path, app_entry) = {
        let cfg = config.lock().await;
        match cfg.apps.iter().find(|a| a.id == id) {
            Some(a) => (a.path.clone(), a.entry.clone()),
            None => return Ok(None),
        }
    };

    tokio::task::spawn_blocking(move || -> Result<Option<String>, String> {
        let dir = std::path::Path::new(&app_path);
        if !dir.is_dir() {
            return Ok(None);
        }

        for name in ICON_FILENAMES {
            if let Some(uri) = read_icon_data_uri(&dir.join(name)) {
                return Ok(Some(uri));
            }
        }

        let entry_path = dir.join(app_entry);
        if let Ok(file) = std::fs::File::open(&entry_path) {
            let mut bytes = Vec::with_capacity(16384);
            if file.take(16384).read_to_end(&mut bytes).is_ok() {
                let html = String::from_utf8_lossy(&bytes);
                if let Some(href) = extract_html_icon_href(&html) {
                    let lower = href.to_ascii_lowercase();
                    if lower.starts_with("data:image/") && href.len() <= MAX_DATA_ICON_LEN {
                        return Ok(Some(href));
                    }
                    if !lower.starts_with("http://") && !lower.starts_with("https://") && !href.starts_with("//") {
                        let clean_rel = href.split(&['?', '#'][..]).next().unwrap_or("").trim_start_matches("./").trim_start_matches('/');
                        if !clean_rel.is_empty() && !clean_rel.contains("..") && !clean_rel.contains(':') {
                            if let (Ok(dir_canon), Ok(target_canon)) = (dir.canonicalize(), dir.join(clean_rel).canonicalize()) {
                                if target_canon.starts_with(&dir_canon) {
                                    if let Some(uri) = read_icon_data_uri(&target_canon) {
                                        return Ok(Some(uri));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        Ok(None)
    })
    .await
    .map_err(|e| format!("读取应用图标任务失败: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html_icon_href_extracts_inline_and_relative_links() {
        let html1 = r#"<!doctype html><html><head><link rel="icon" href="data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E"></head></html>"#;
        assert_eq!(
            extract_html_icon_href(html1).as_deref(),
            Some("data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E")
        );

        let html2 = r#"<html><head><LINK HREF="./assets/app-icon.png?v=2" REL="shortcut icon" /></head></html>"#;
        assert_eq!(
            extract_html_icon_href(html2).as_deref(),
            Some("./assets/app-icon.png?v=2")
        );

        let html3 = r#"<html><head><link rel="stylesheet" href="app.css"></head></html>"#;
        assert_eq!(extract_html_icon_href(html3), None);
    }
}
