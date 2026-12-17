use tauri::{State, AppHandle, Manager};
use tokio::sync::Mutex;
use crate::config::AppConfig;
use crate::server::ServerManager;

#[derive(serde::Serialize, Clone)]
pub struct StartResult {
    pub port: u16,
    pub url: String,
    pub lan_url: Option<String>,
}

#[derive(serde::Serialize, Clone)]
pub struct RunningInfo {
    pub id: String,
    pub port: u16,
    pub url: String,
    pub lan_url: Option<String>,
    pub lan_shared: bool,
}

#[tauri::command]
pub async fn start_app(
    id: String,
    servers: State<'_, ServerManager>,
    config: State<'_, Mutex<AppConfig>>,
    _app_handle: AppHandle,
) -> Result<StartResult, String> {
    let running = servers.running.lock().await;
    if let Some(app) = running.get(&id) {
        let local_ip = crate::server::get_local_ip();
        let lan_url = local_ip.map(|ip| format!("http://{}:{}", ip, app.port));
        return Ok(StartResult {
            port: app.port,
            url: app.url.clone(),
            lan_url,
        });
    }
    drop(running);

    let (path, entry, requested_port) = {
        let cfg = config.lock().await;
        let app = cfg.apps.iter().find(|a| a.id == id)
            .ok_or_else(|| format!("找不到应用: {}", id))?;
        (app.path.clone(), app.entry.clone(), app.port.unwrap_or(0))
    };

    let fs_path = std::path::Path::new(&path);
    if !fs_path.exists() {
        return Err(format!("应用目录不存在: {}", path));
    }
    if !fs_path.join(&entry).exists() {
        return Err(format!("应用入口文件不存在: {}", entry));
    }

    let (port, handle) = match crate::server::spawn_server(&path, &entry, requested_port).await {
        Ok(res) => res,
        Err(e) => {
            if requested_port != 0 {
                return Err(format!("绑定应用的固定端口 {} 失败: {}。为了保证应用本地存储数据的完整性，系统已阻止此次启动，请检查该端口是否被其他程序占用，或稍后再试。", requested_port, e));
            } else {
                crate::server::spawn_server(&path, &entry, 0).await?
            }
        }
    };
    let url = format!("http://127.0.0.1:{}", port);

    let mut running = servers.running.lock().await;
    if let Some(app) = running.get(&id) {
        handle.abort();
        let local_ip = crate::server::get_local_ip();
        let lan_url = local_ip.map(|ip| format!("http://{}:{}", ip, app.port));
        return Ok(StartResult {
            port: app.port,
            url: app.url.clone(),
            lan_url,
        });
    }

    let mut port_changed = false;
    {
        let mut cfg = config.lock().await;
        if let Some(app) = cfg.apps.iter_mut().find(|a| a.id == id) {
            if app.port != Some(port) {
                app.port = Some(port);
                port_changed = true;
            }
        }
        if port_changed {
            let _ = crate::config::save_config(&cfg);
        }
    }

    let running_app = crate::server::RunningApp {
        id: id.clone(),
        port,
        url: url.clone(),
        handle,
        lan_shared: false,
    };

    running.insert(id.clone(), running_app);

    let local_ip = crate::server::get_local_ip();
    let lan_url = local_ip.map(|ip| format!("http://{}:{}", ip, port));
    crate::logger::log_message("info", "APP_SERVER", &format!("应用启动成功: ID={}, 端口={}, URL={}", id, port, url));
    Ok(StartResult { port, url, lan_url })
}

#[tauri::command]
pub async fn stop_app(
    id: String,
    servers: State<'_, ServerManager>,
    app_handle: AppHandle,
) -> Result<(), String> {
    let mut running = servers.running.lock().await;
    if let Some(app) = running.remove(&id) {
        app.handle.abort();
        crate::logger::log_message("info", "APP_SERVER", &format!("应用服务已停止: ID={}, 原端口={}", id, app.port));
    }

    let window_label = format!("app_win_{}", id);
    if let Some(win) = app_handle.get_webview_window(&window_label) {
        let _ = win.close();
    }
    Ok(())
}

#[tauri::command]
pub async fn get_running_apps(
    servers: State<'_, ServerManager>,
) -> Result<Vec<RunningInfo>, String> {
    let local_ip = crate::server::get_local_ip();
    let running = servers.running.lock().await;
    let list = running.values().map(|app| {
        let lan_url = local_ip.as_ref().map(|ip| format!("http://{}:{}", ip, app.port));
        RunningInfo {
            id: app.id.clone(),
            port: app.port,
            url: app.url.clone(),
            lan_url,
            lan_shared: app.lan_shared,
        }
    }).collect();
    Ok(list)
}

#[tauri::command]
pub async fn set_app_lan_share(
    id: String,
    shared: bool,
    servers: State<'_, ServerManager>,
    app_handle: AppHandle,
) -> Result<(), String> {
    let window_label = format!("app_win_{}", id);
    let has_window = app_handle.get_webview_window(&window_label).is_some();

    let mut running = servers.running.lock().await;
    if shared || has_window {
        if let Some(app) = running.get_mut(&id) {
            app.lan_shared = shared;
        }
    } else if let Some(app) = running.remove(&id) {
        app.handle.abort();
        crate::logger::log_message(
            "info",
            "APP_SERVER",
            &format!("局域网共享已关闭，回收应用服务: ID={}, 端口={}", id, app.port),
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn open_in_browser(url: String, app_handle: AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app_handle.opener().open_url(url, None::<String>)
        .map_err(|e| format!("无法打开浏览器: {}", e))
}

#[tauri::command]
pub async fn pick_folder(app_handle: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let folder = tokio::task::spawn_blocking(move || app_handle.dialog().file().blocking_pick_folder())
        .await
        .map_err(|e| format!("文件夹选择对话框失败: {}", e))?;

    match folder {
        Some(file_path) => match file_path {
            tauri_plugin_dialog::FilePath::Path(path_buf) => {
                Ok(Some(path_buf.to_string_lossy().to_string()))
            }
            tauri_plugin_dialog::FilePath::Url(url) => {
                if let Ok(path_buf) = url.to_file_path() {
                    Ok(Some(path_buf.to_string_lossy().to_string()))
                } else {
                    Ok(Some(url.to_string()))
                }
            }
        },
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn get_thumbnail(id: String) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let thumb_path = crate::thumbnail::thumbnail_path(&id);
        if !thumb_path.exists() {
            return Ok(None);
        }
        let data = std::fs::read(&thumb_path)
            .map_err(|e| format!("读取缩略图文件失败: {}", e))?;
        use base64::prelude::*;
        let b64 = BASE64_STANDARD.encode(data);
        Ok(Some(format!("data:image/png;base64,{}", b64)))
    })
    .await
    .map_err(|e| format!("读取缩略图任务失败: {}", e))?
}

fn valid_window_size(w: Option<f64>, h: Option<f64>) -> (f64, f64) {
    match (w, h) {
        (Some(ww), Some(hh)) if (480.0..=7680.0).contains(&ww) && (360.0..=4320.0).contains(&hh) => (ww, hh),
        _ => (1024.0, 768.0),
    }
}

fn valid_window_pos(x: Option<i32>, y: Option<i32>) -> Option<(f64, f64)> {
    match (x, y) {
        (Some(xx), Some(yy)) if (-3200..=7680).contains(&xx) && (-2160..=4320).contains(&yy) => {
            Some((xx as f64, yy as f64))
        }
        _ => None,
    }
}

#[tauri::command]
pub async fn open_app_window(
    id: String,
    url: String,
    title: String,
    app_handle: AppHandle,
) -> Result<(), String> {
    let window_label = format!("app_win_{}", id);

    if let Some(win) = app_handle.get_webview_window(&window_label) {
        if url.contains("_webbox_params=") {
            if let Ok(url_json) = serde_json::to_string(&url) {
                let _ = win.eval(&format!("window.location.href = {};", url_json));
            }
        }
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    let (win_w, win_h, win_pos, win_max) = {
        let config_mutex = app_handle.state::<tokio::sync::Mutex<AppConfig>>();
        let cfg = config_mutex.lock().await;
        if let Some(app) = cfg.apps.iter().find(|a| a.id == id) {
            let (w, h) = valid_window_size(app.window_width, app.window_height);
            let pos = valid_window_pos(app.window_x, app.window_y);
            (w, h, pos, app.window_maximized.unwrap_or(false))
        } else {
            (1024.0, 768.0, None, false)
        }
    };

    let app_local_data = app_handle.path().app_local_data_dir()
        .map_err(|e| format!("获取应用本地数据目录失败: {}", e))?;
    let data_directory = app_local_data.join("webview_data").join(&id);

    let init_script = super::system_utils::get_initialization_script();

    let mut builder = tauri::WebviewWindowBuilder::new(
        &app_handle,
        &window_label,
        tauri::WebviewUrl::External(url.parse().map_err(|e| format!("URL 解析错误: {}", e))?),
    )
    .title(title)
    .inner_size(win_w, win_h)
    .min_inner_size(480.0, 360.0)
    .data_directory(data_directory)
    .initialization_script(&init_script);

    if let Some((x, y)) = win_pos {
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }

    let app_win = builder.build().map_err(|e| format!("无法创建 Webview 窗口: {}", e))?;
    if win_max {
        let _ = app_win.maximize();
    }

    let id_clone = id.clone();
    let label_clone = window_label.clone();
    let app_handle_clone = app_handle.clone();
    app_win.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { .. } = event {
            let sampled_geom = app_handle_clone.get_webview_window(&label_clone).map(|win| {
                let is_max = win.is_maximized().unwrap_or(false);
                let scale = win.scale_factor().unwrap_or(1.0).max(0.5);
                let size = win.inner_size().ok().map(|s| {
                    (s.width as f64 / scale, s.height as f64 / scale)
                });
                let pos = win.outer_position().ok().map(|p| {
                    ((p.x as f64 / scale).round() as i32, (p.y as f64 / scale).round() as i32)
                });
                (is_max, size, pos)
            });

            let app_handle = app_handle_clone.clone();
            let id = id_clone.clone();

            tauri::async_runtime::spawn(async move {
                let (global_backup_enabled, global_backup_dir, owned_cfg_to_save) = {
                    let config_mutex = app_handle.state::<tokio::sync::Mutex<AppConfig>>();
                    let mut cfg = config_mutex.lock().await;
                    let mut to_save = None;

                    if let Some((is_max, size_opt, pos_opt)) = sampled_geom {
                        if let Some(app) = cfg.apps.iter_mut().find(|a| a.id == id) {
                            app.window_maximized = Some(is_max);
                            if !is_max {
                                if let Some((w, h)) = size_opt {
                                    if (480.0..=7680.0).contains(&w) && (360.0..=4320.0).contains(&h) {
                                        app.window_width = Some(w);
                                        app.window_height = Some(h);
                                    }
                                }
                                if let Some((x, y)) = pos_opt {
                                    if (-3200..=7680).contains(&x) && (-2160..=4320).contains(&y) {
                                        app.window_x = Some(x);
                                        app.window_y = Some(y);
                                    }
                                }
                            }
                            to_save = Some((*cfg).clone());
                        }
                    }

                    (cfg.global_backup_enabled.unwrap_or(false), cfg.global_backup_dir.clone(), to_save)
                };

                if let Some(owned_cfg) = owned_cfg_to_save {
                    let _ = tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg)).await;
                }

                if global_backup_enabled {
                    if let Some(ref b_dir) = global_backup_dir {
                        if !b_dir.is_empty() {
                            let _ = super::backup::backup_app_data_if_needed(&id, b_dir, &app_handle).await;
                        }
                    }
                }

                let args: Vec<String> = std::env::args().collect();
                let is_shortcut = args.iter().any(|x| x == "--open-app");

                if is_shortcut {
                    // 快捷方式模式：关闭子窗口即退出整个程序，服务器随进程结束自然停止
                    let servers = app_handle.state::<ServerManager>();
                    let mut running = servers.running.lock().await;
                    if let Some(app) = running.remove(&id) {
                        app.handle.abort();
                    }
                    std::process::exit(0);
                } else {
                    // 仅当未开启局域网共享时，关窗自动回收后台服务
                    let servers = app_handle.state::<ServerManager>();
                    let mut running = servers.running.lock().await;
                    let should_stop = running.get(&id).map(|a| !a.lan_shared).unwrap_or(false);
                    if should_stop {
                        if let Some(app) = running.remove(&id) {
                            app.handle.abort();
                            crate::logger::log_message(
                                "info",
                                "APP_SERVER",
                                &format!("窗口关闭，自动回收应用服务: ID={}, 端口={}", id, app.port),
                            );
                        }
                    }
                }
            });
        }
    });

    Ok(())
}

#[tauri::command]
pub async fn export_app(
    id: String,
    dest_dir: String,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<String, String> {
    let (path, app_name) = {
        let cfg = config.lock().await;
        let app = cfg.apps.iter().find(|a| a.id == id)
            .ok_or_else(|| format!("找不到应用: {}", id))?;
        (app.path.clone(), app.name.clone())
    };

    tokio::task::spawn_blocking(move || -> Result<String, String> {
        let fs_path = std::path::Path::new(&path);
        if !fs_path.exists() {
            return Err("应用源文件目录不存在".to_string());
        }

        let dest_dir_path = std::path::Path::new(&dest_dir);
        if !dest_dir_path.exists() {
            std::fs::create_dir_all(dest_dir_path)
                .map_err(|e| format!("创建目标路径目录失败: {}", e))?;
        }

        let mut safe_name = super::system_utils::sanitize_filename(&app_name);
        if safe_name == "app" && !app_name.trim().eq_ignore_ascii_case("app") {
            safe_name = id.clone();
        }
        let dest_file = dest_dir_path.join(format!("{}.zip", safe_name));
        if dest_file.exists() {
            std::fs::remove_file(&dest_file).ok();
        }

        let src_escaped = super::system_utils::escape_ps_single_quoted(&fs_path.to_string_lossy());
        let dst_escaped = super::system_utils::escape_ps_single_quoted(&dest_file.to_string_lossy());
        let script = format!(
            "Compress-Archive -Path '{}/*' -DestinationPath '{}' -Force",
            src_escaped, dst_escaped
        );

        let output = super::system_utils::run_powershell_script(&script)
            .map_err(|e| format!("启动 powershell 导出失败: {}", e))?;

        if !output.status.success() {
            let err_msg = String::from_utf8_lossy(&output.stderr);
            return Err(format!("导出应用失败: {}", err_msg));
        }

        Ok(dest_file.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("导出应用任务失败: {}", e))?
}

#[derive(serde::Serialize)]
pub struct AppStorageSizes {
    pub app_size: u64,
    pub cache_size: u64,
    pub backup_size: Option<u64>,
}

#[tauri::command]
pub async fn get_app_storage_sizes(
    id: String,
    app_handle: AppHandle,
    config: State<'_, Mutex<AppConfig>>,
) -> Result<AppStorageSizes, String> {
    let (global_backup_dir, app_path) = {
        let cfg = config.lock().await;
        let path = cfg
            .apps
            .iter()
            .find(|a| a.id == id)
            .map(|a| a.path.clone())
            .unwrap_or_else(|| {
                crate::config::config_dir()
                    .join("imported_apps")
                    .join(&id)
                    .to_string_lossy()
                    .to_string()
            });
        (cfg.global_backup_dir.clone(), path)
    };

    let app_local_data = app_handle.path().app_local_data_dir()
        .map_err(|e| format!("获取应用本地数据目录失败: {}", e))?;
    let webview_data_dir = app_local_data.join("webview_data").join(&id);

    tokio::task::spawn_blocking(move || {
        let app_dir = std::path::Path::new(&app_path);
        let app_size = if app_dir.exists() {
            super::backup::calculate_path_size(app_dir)
        } else {
            0
        };

        let cache_size = if webview_data_dir.exists() {
            super::backup::calculate_path_size(&webview_data_dir)
        } else {
            0
        };

        let backup_size = match global_backup_dir {
            Some(ref b_dir) if !b_dir.trim().is_empty() => {
                let mut sum = 0u64;
                let backup_parent = std::path::Path::new(b_dir);
                let prefix = format!("{}_backup_", id);
                if let Ok(entries) = std::fs::read_dir(backup_parent) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.is_dir() {
                            if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                                if file_name.starts_with(&prefix) {
                                    sum += super::backup::calculate_path_size(&path);
                                }
                            }
                        }
                    }
                }
                Some(sum)
            }
            _ => None,
        };

        Ok(AppStorageSizes {
            app_size,
            cache_size,
            backup_size,
        })
    }).await.map_err(|e| format!("计算存储空间任务失败: {}", e))?
}

#[tauri::command]
pub async fn clear_app_cache(
    id: String,
    app_handle: AppHandle,
    servers: State<'_, ServerManager>,
) -> Result<(), String> {
    {
        let running = servers.running.lock().await;
        if running.contains_key(&id) {
            return Err("应用正在运行中，无法清除缓存，请先停止应用。".to_string());
        }
    }

    let app_local_data = app_handle.path().app_local_data_dir()
        .map_err(|e| format!("获取应用本地数据目录失败: {}", e))?;
    let webview_data_dir = app_local_data.join("webview_data").join(&id);

    tokio::task::spawn_blocking(move || {
        if webview_data_dir.exists() {
            std::fs::remove_dir_all(&webview_data_dir)
                .map_err(|e| format!("删除应用缓存数据失败（可能文件正被系统进程占用）: {}", e))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("清除缓存任务失败: {}", e))?
}

#[tauri::command]
pub async fn launch_app_by_name(
    app_name: String,
    params: Option<serde_json::Value>,
    app_handle: AppHandle,
) -> Result<(), String> {
    launch_app_by_name_internal(&app_name, params, &app_handle).await
}

pub async fn launch_app_by_name_internal(
    app_name: &str,
    params: Option<serde_json::Value>,
    app_handle: &AppHandle,
) -> Result<(), String> {
    let (target_id, target_name) = {
        let config_mutex = app_handle.state::<tokio::sync::Mutex<AppConfig>>();
        let cfg = config_mutex.lock().await;
        let app = cfg.apps.iter().find(|a| a.name == app_name)
            .ok_or_else(|| format!("未找到名称为 '{}' 的应用", app_name))?;
        (app.id.clone(), app.name.clone())
    };

    let servers = app_handle.state::<ServerManager>();
    let config = app_handle.state::<tokio::sync::Mutex<AppConfig>>();

    let start_res = start_app(target_id.clone(), servers, config, app_handle.clone()).await?;

    let mut target_url = start_res.url;
    if let Some(params_obj) = params {
        if let Ok(json_str) = serde_json::to_string(&params_obj) {
            use base64::prelude::*;
            let b64_params = BASE64_STANDARD.encode(json_str.as_bytes());
            if target_url.contains('?') {
                target_url.push_str(&format!("&_webbox_params={}", b64_params));
            } else {
                target_url.push_str(&format!("?_webbox_params={}", b64_params));
            }
        }
    }

    open_app_window(target_id, target_url, target_name, app_handle.clone()).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_geometry_validation_clamps_invalid_values() {
        assert_eq!(valid_window_size(Some(1280.0), Some(800.0)), (1280.0, 800.0));
        assert_eq!(valid_window_size(Some(100.0), Some(100.0)), (1024.0, 768.0));
        assert_eq!(valid_window_size(None, None), (1024.0, 768.0));
        assert_eq!(valid_window_pos(Some(120), Some(80)), Some((120.0, 80.0)));
        assert_eq!(valid_window_pos(Some(-32000), Some(-32000)), None);
    }
}
