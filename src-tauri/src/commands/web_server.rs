use crate::config::{validate_app_id, AppConfig};
use crate::server::ServerManager;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Mutex;

static APP_WINDOW_SEQ: AtomicU64 = AtomicU64::new(1);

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

fn emit_running_changed(app_handle: &AppHandle) {
    let _ = app_handle.emit("webbox://running-changed", ());
}

fn encode_base64_url_param(raw_b64: &str) -> String {
    raw_b64
        .replace('+', "%2B")
        .replace('/', "%2F")
        .replace('=', "%3D")
}

#[tauri::command]
pub async fn start_app(
    id: String,
    servers: State<'_, ServerManager>,
    config: State<'_, Mutex<AppConfig>>,
    app_handle: AppHandle,
) -> Result<StartResult, String> {
    validate_app_id(&id)?;

    let existing = {
        let running = servers.running.lock().await;
        running.get(&id).map(|app| (app.port, app.url.clone(), app.lan_shared))
    };
    if let Some((port, url, lan_shared)) = existing {
        let lan_url = if lan_shared {
            tokio::task::spawn_blocking(crate::server::get_local_ip)
                .await
                .ok()
                .flatten()
                .map(|ip| format!("http://{}:{}", ip, port))
        } else {
            None
        };
        return Ok(StartResult { port, url, lan_url });
    }

    let (path, entry, requested_port) = {
        let cfg = config.lock().await;
        let app = cfg
            .apps
            .iter()
            .find(|a| a.id == id)
            .ok_or_else(|| format!("找不到应用: {}", id))?;
        (app.path.clone(), app.entry.clone(), app.port.unwrap_or(0))
    };

    let check_path = path.clone();
    let check_entry = entry.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let fs_path = std::path::Path::new(&check_path);
        if !fs_path.exists() {
            return Err(format!("应用目录不存在: {}", check_path));
        }
        if !fs_path.join(&check_entry).exists() {
            return Err(format!("应用入口文件不存在: {}", check_entry));
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("校验应用路径任务失败: {}", e))??;

    let (port, handle, shutdown_tx) = crate::server::spawn_server(
        &path,
        &entry,
        requested_port,
        false,
        app_handle.clone(),
    )
    .await
    .map_err(|e| {
        if requested_port != 0 {
            format!(
                "绑定应用的固定端口 {} 失败: {}。为了保证应用本地存储数据的完整性，系统已阻止此次启动，请检查该端口是否被其他程序占用，或稍后再试。",
                requested_port, e
            )
        } else {
            format!("启动应用服务失败: {}", e)
        }
    })?;

    let url = format!("http://127.0.0.1:{}", port);

    let (duplicate_running, extra_server) = {
        let mut running = servers.running.lock().await;
        if let Some(app) = running.get(&id) {
            (
                Some((app.port, app.url.clone(), app.lan_shared)),
                Some(crate::server::RunningApp {
                    id: id.clone(),
                    port,
                    url: url.clone(),
                    handle,
                    shutdown_tx: Some(shutdown_tx),
                    lan_shared: false,
                }),
            )
        } else {
            running.insert(
                id.clone(),
                crate::server::RunningApp {
                    id: id.clone(),
                    port,
                    url: url.clone(),
                    handle,
                    shutdown_tx: Some(shutdown_tx),
                    lan_shared: false,
                },
            );
            (None, None)
        }
    };

    if let Some(extra) = extra_server {
        crate::server::stop_running_app(extra).await;
    }

    if let Some((existing_port, existing_url, existing_lan)) = duplicate_running {
        let lan_url = if existing_lan {
            tokio::task::spawn_blocking(crate::server::get_local_ip)
                .await
                .ok()
                .flatten()
                .map(|ip| format!("http://{}:{}", ip, existing_port))
        } else {
            None
        };
        return Ok(StartResult {
            port: existing_port,
            url: existing_url,
            lan_url,
        });
    }

    let owned_cfg_to_save = {
        let mut cfg = config.lock().await;
        let mut to_save = None;
        if let Some(app) = cfg.apps.iter_mut().find(|a| a.id == id) {
            if app.port != Some(port) {
                app.port = Some(port);
                to_save = Some((*cfg).clone());
            }
        }
        to_save
    };

    if let Some(owned_cfg) = owned_cfg_to_save {
        if let Err(e) =
            tokio::task::spawn_blocking(move || crate::config::save_config(&owned_cfg))
                .await
                .map_err(|e| e.to_string())
                .and_then(|r| r)
        {
            crate::logger::log_message("warn", "APP_SERVER", &format!("保存分配端口失败: {}", e));
        }
    }

    emit_running_changed(&app_handle);
    crate::logger::log_message(
        "info",
        "APP_SERVER",
        &format!("应用启动成功: ID={}, 端口={}, URL={}", id, port, url),
    );
    Ok(StartResult {
        port,
        url,
        lan_url: None,
    })
}

#[tauri::command]
pub async fn stop_app(
    id: String,
    servers: State<'_, ServerManager>,
    app_handle: AppHandle,
) -> Result<(), String> {
    validate_app_id(&id)?;
    let removed = {
        let mut running = servers.running.lock().await;
        running.remove(&id)
    };

    if let Some(app) = removed {
        let stopped_port = app.port;
        crate::server::stop_running_app(app).await;
        crate::logger::log_message(
            "info",
            "APP_SERVER",
            &format!("应用服务已停止: ID={}, 原端口={}", id, stopped_port),
        );
        emit_running_changed(&app_handle);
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
    let snapshot: Vec<(String, u16, String, bool)> = {
        let running = servers.running.lock().await;
        running
            .values()
            .map(|app| (app.id.clone(), app.port, app.url.clone(), app.lan_shared))
            .collect()
    };

    let has_lan = snapshot.iter().any(|(_, _, _, shared)| *shared);
    let local_ip = if has_lan {
        tokio::task::spawn_blocking(crate::server::get_local_ip)
            .await
            .ok()
            .flatten()
    } else {
        None
    };

    let list = snapshot
        .into_iter()
        .map(|(id, port, url, lan_shared)| {
            let lan_url = if lan_shared {
                local_ip.as_ref().map(|ip| format!("http://{}:{}", ip, port))
            } else {
                None
            };
            RunningInfo {
                id,
                port,
                url,
                lan_url,
                lan_shared,
            }
        })
        .collect();
    Ok(list)
}

#[tauri::command]
pub async fn set_app_lan_share(
    id: String,
    shared: bool,
    servers: State<'_, ServerManager>,
    config: State<'_, Mutex<AppConfig>>,
    app_handle: AppHandle,
) -> Result<(), String> {
    validate_app_id(&id)?;
    let window_label = format!("app_win_{}", id);
    let has_window = app_handle.get_webview_window(&window_label).is_some();

    if !shared && !has_window {
        let removed = {
            let mut running = servers.running.lock().await;
            running.remove(&id)
        };
        if let Some(app) = removed {
            let port = app.port;
            crate::server::stop_running_app(app).await;
            crate::logger::log_message(
                "info",
                "APP_SERVER",
                &format!("局域网共享已关闭，回收应用服务: ID={}, 端口={}", id, port),
            );
            emit_running_changed(&app_handle);
        }
        return Ok(());
    }

    let old_app = {
        let mut running = servers.running.lock().await;
        match running.get(&id) {
            None => return Ok(()),
            Some(app) if app.lan_shared == shared => return Ok(()),
            _ => running.remove(&id),
        }
    };

    let Some(old_app) = old_app else {
        return Ok(());
    };
    let port = old_app.port;
    let prev_shared = old_app.lan_shared;

    let (path, entry) = match {
        let cfg = config.lock().await;
        cfg.apps
            .iter()
            .find(|a| a.id == id)
            .map(|a| (a.path.clone(), a.entry.clone()))
            .ok_or_else(|| format!("找不到应用: {}", id))
    } {
        Ok(pair) => pair,
        Err(e) => {
            let mut running = servers.running.lock().await;
            running.insert(id.clone(), old_app);
            return Err(e);
        }
    };

    // 先彻底停止并等待旧 TcpListener 释放，再以目标绑定地址（127.0.0.1 / 0.0.0.0）重建
    crate::server::stop_running_app(old_app).await;

    match crate::server::spawn_server(&path, &entry, port, shared, app_handle.clone()).await {
        Ok((bound_port, new_handle, shutdown_tx)) => {
            let mut running = servers.running.lock().await;
            running.insert(
                id.clone(),
                crate::server::RunningApp {
                    id: id.clone(),
                    port: bound_port,
                    url: format!("http://127.0.0.1:{}", bound_port),
                    handle: new_handle,
                    shutdown_tx: Some(shutdown_tx),
                    lan_shared: shared,
                },
            );
            drop(running);
            emit_running_changed(&app_handle);
            crate::logger::log_message(
                "info",
                "APP_SERVER",
                &format!("切换局域网共享状态: ID={}, lan_shared={}, 端口={}", id, shared, bound_port),
            );
            Ok(())
        }
        Err(e) => {
            if let Ok((fallback_port, fallback_handle, fallback_tx)) =
                crate::server::spawn_server(&path, &entry, port, prev_shared, app_handle.clone()).await
            {
                let mut running = servers.running.lock().await;
                running.insert(
                    id.clone(),
                    crate::server::RunningApp {
                        id: id.clone(),
                        port: fallback_port,
                        url: format!("http://127.0.0.1:{}", fallback_port),
                        handle: fallback_handle,
                        shutdown_tx: Some(fallback_tx),
                        lan_shared: prev_shared,
                    },
                );
            }
            emit_running_changed(&app_handle);
            Err(format!("切换局域网监听地址失败: {}", e))
        }
    }
}

#[tauri::command]
pub async fn open_in_browser(url: String, app_handle: AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app_handle
        .opener()
        .open_url(url, None::<String>)
        .map_err(|e| format!("无法打开浏览器: {}", e))
}

#[tauri::command]
pub async fn pick_folder(app_handle: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let folder =
        tokio::task::spawn_blocking(move || app_handle.dialog().file().blocking_pick_folder())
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

fn valid_window_size(w: Option<f64>, h: Option<f64>) -> (f64, f64) {
    match (w, h) {
        (Some(ww), Some(hh))
            if (480.0..=7680.0).contains(&ww) && (360.0..=4320.0).contains(&hh) =>
        {
            (ww, hh)
        }
        _ => (1024.0, 768.0),
    }
}

fn valid_window_pos(x: Option<i32>, y: Option<i32>) -> Option<(f64, f64)> {
    match (x, y) {
        (Some(xx), Some(yy))
            if (-3200..=7680).contains(&xx) && (-2160..=4320).contains(&yy) =>
        {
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
    validate_app_id(&id)?;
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

    let app_local_data = app_handle
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("获取应用本地数据目录失败: {}", e))?;
    let data_directory = app_local_data.join("webview_data").join(&id);

    let init_script = tokio::task::spawn_blocking(super::system_utils::get_initialization_script)
        .await
        .map_err(|e| format!("构建初始化脚本失败: {}", e))?;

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

    let app_win = builder
        .build()
        .map_err(|e| format!("无法创建 Webview 窗口: {}", e))?;
    if win_max {
        let _ = app_win.maximize();
    }

    let win_seq = APP_WINDOW_SEQ.fetch_add(1, Ordering::Relaxed);
    {
        let servers = app_handle.state::<ServerManager>();
        let mut epochs = servers.window_epochs.lock().await;
        epochs.insert(id.clone(), win_seq);
    }

    let id_clone = id.clone();
    let label_clone = window_label.clone();
    let app_handle_clone = app_handle.clone();
    app_win.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { .. } = event {
            let sampled_geom = app_handle_clone.get_webview_window(&label_clone).map(|win| {
                let is_max = win.is_maximized().unwrap_or(false);
                let scale = win.scale_factor().unwrap_or(1.0).max(0.5);
                let size = win
                    .inner_size()
                    .ok()
                    .map(|s| (s.width as f64 / scale, s.height as f64 / scale));
                let pos = win.outer_position().ok().map(|p| {
                    (
                        (p.x as f64 / scale).round() as i32,
                        (p.y as f64 / scale).round() as i32,
                    )
                });
                (is_max, size, pos)
            });

            let app_handle = app_handle_clone.clone();
            let id = id_clone.clone();
            let closed_label = label_clone.clone();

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
                                    if (480.0..=7680.0).contains(&w)
                                        && (360.0..=4320.0).contains(&h)
                                    {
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

                    (
                        cfg.global_backup_enabled.unwrap_or(false),
                        cfg.global_backup_dir.clone(),
                        to_save,
                    )
                };

                if let Some(owned_cfg) = owned_cfg_to_save {
                    let _ = tokio::task::spawn_blocking(move || {
                        crate::config::save_config(&owned_cfg)
                    })
                    .await;
                }

                if global_backup_enabled {
                    if let Some(ref b_dir) = global_backup_dir {
                        if !b_dir.is_empty() {
                            if let Err(e) =
                                super::backup::backup_app_data_if_needed(&id, b_dir, &app_handle)
                                    .await
                            {
                                crate::logger::log_message(
                                    "warn",
                                    "BACKUP",
                                    &format!("关窗自动备份失败 (ID={}): {}", id, e),
                                );
                            }
                        }
                    }
                }

                let is_latest_window_close = {
                    let servers = app_handle.state::<ServerManager>();
                    let mut epochs = servers.window_epochs.lock().await;
                    if epochs.get(&id).copied() == Some(win_seq) {
                        epochs.remove(&id);
                        true
                    } else {
                        false
                    }
                };
                if !is_latest_window_close {
                    return;
                }

                let is_shortcut = std::env::args().any(|x| x == "--open-app");
                let has_other_windows = app_handle.webview_windows().iter().any(|(lbl, _)| {
                    lbl != &closed_label && (lbl == "main" || lbl.starts_with("app_win_"))
                });

                let removed_app = {
                    let servers = app_handle.state::<ServerManager>();
                    let mut running = servers.running.lock().await;
                    let stop_it = is_shortcut
                        || running.get(&id).map(|a| !a.lan_shared).unwrap_or(false);
                    if stop_it {
                        running.remove(&id)
                    } else {
                        None
                    }
                };

                if let Some(app) = removed_app {
                    let port = app.port;
                    crate::server::stop_running_app(app).await;
                    crate::logger::log_message(
                        "info",
                        "APP_SERVER",
                        &format!("窗口关闭，自动回收应用服务: ID={}, 端口={}", id, port),
                    );
                    emit_running_changed(&app_handle);
                }

                if is_shortcut && !has_other_windows {
                    app_handle.exit(0);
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
    validate_app_id(&id)?;
    let (path, app_name) = {
        let cfg = config.lock().await;
        let app = cfg
            .apps
            .iter()
            .find(|a| a.id == id)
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
        let dst_escaped =
            super::system_utils::escape_ps_single_quoted(&dest_file.to_string_lossy());
        let script = format!(
            "Get-ChildItem -LiteralPath '{}' -Force | Compress-Archive -DestinationPath '{}' -Force",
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
    validate_app_id(&id)?;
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

    let app_local_data = app_handle
        .path()
        .app_local_data_dir()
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
    })
    .await
    .map_err(|e| format!("计算存储空间任务失败: {}", e))?
}

#[tauri::command]
pub async fn clear_app_cache(
    id: String,
    app_handle: AppHandle,
    servers: State<'_, ServerManager>,
) -> Result<(), String> {
    validate_app_id(&id)?;
    let window_label = format!("app_win_{}", id);
    if app_handle.get_webview_window(&window_label).is_some() {
        return Err("应用窗口仍处于打开状态，请先关闭窗口后再清除缓存。".to_string());
    }
    {
        let running = servers.running.lock().await;
        if running.contains_key(&id) {
            return Err("应用正在运行中，无法清除缓存，请先停止应用。".to_string());
        }
    }

    let app_local_data = app_handle
        .path()
        .app_local_data_dir()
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
        let app = cfg
            .apps
            .iter()
            .find(|a| a.name == app_name)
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
            let b64_params = encode_base64_url_param(&BASE64_STANDARD.encode(json_str.as_bytes()));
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

    #[test]
    fn base64_url_param_escapes_plus_slash_eq() {
        assert_eq!(encode_base64_url_param("a+b/c=="), "a%2Bb%2Fc%3D%3D");
    }
}
