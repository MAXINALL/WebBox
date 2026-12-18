use tauri::Manager;
use crate::server::ServerManager;

mod config;
mod server;
mod commands;
pub mod logger;

/// GPU 护栏：主窗口隐藏/显示时，同步暂停/恢复页面内所有 CSS 动画。
fn set_main_anims_paused(app: &tauri::AppHandle, paused: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let js = if paused {
            "document.body && document.body.classList.add('webbox-anims-paused');"
        } else {
            "document.body && document.body.classList.remove('webbox-anims-paused');"
        };
        let _ = win.eval(js);
    }
}

fn create_and_show_main_window(app: &tauri::AppHandle) -> Result<(), String> {
    if let Some(main_win) = app.get_webview_window("main") {
        main_win.show().ok();
        main_win.set_focus().ok();
        set_main_anims_paused(app, false);
        return Ok(());
    }

    let init_script = commands::get_initialization_script();
    let main_win = tauri::WebviewWindowBuilder::new(
        app,
        "main",
        tauri::WebviewUrl::default(),
    )
    .title("网页盒子")
    .inner_size(860.0, 580.0)
    .min_inner_size(680.0, 460.0)
    .decorations(false)
    .transparent(true)
    .resizable(true)
    .center()
    .initialization_script(&init_script)
    .build()
    .map_err(|e| format!("创建主窗口失败: {}", e))?;

    #[cfg(target_os = "windows")]
    {
        let _ = window_vibrancy::apply_mica(&main_win, None);
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(debug_assertions)]
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_mcp_bridge::Builder::new().bind_address("127.0.0.1").build());
    #[cfg(not(debug_assertions))]
    let builder = tauri::Builder::default();

    let initial_config = match config::load_config() {
        Ok(cfg) => cfg,
        Err(e) => {
            logger::log_message("error", "CONFIG", &format!("启动加载配置失败: {}", e));
            config::AppConfig::default()
        }
    };

    builder
        // ── 插件 ──
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let app_handle = app.clone();
            if let Some(pos) = args.iter().position(|x| x == "--open-app") {
                if let Some(id) = args.get(pos + 1) {
                    let id = id.clone();
                    tauri::async_runtime::spawn(async move {
                        match commands::start_app(
                            id.clone(),
                            app_handle.state(),
                            app_handle.state(),
                            app_handle.clone()
                        ).await {
                            Ok(res) => {
                                let name = {
                                    let config_mutex = app_handle.state::<tokio::sync::Mutex<crate::config::AppConfig>>();
                                    let cfg = config_mutex.lock().await;
                                    cfg.apps.iter().find(|a| a.id == id).map(|a| a.name.clone()).unwrap_or_else(|| "网页盒子".to_string())
                                };
                                if let Err(e) = commands::open_app_window(id, res.url, name, app_handle).await {
                                    logger::log_message("error", "SHORTCUT", &format!("无法打开应用窗口: {}", e));
                                }
                            }
                            Err(e) => {
                                logger::log_message("error", "SHORTCUT", &format!("无法启动服务器: {}", e));
                            }
                        }
                    });
                }
            } else {
                let _ = create_and_show_main_window(app);
            }
        }))

        // ── 全局状态 ──
        .manage(tokio::sync::Mutex::new(initial_config))
        .manage(server::ServerManager::new())

        // ── IPC 命令注册 ──
        .invoke_handler(tauri::generate_handler![
            commands::list_apps,
            commands::add_app,
            commands::remove_app,
            commands::reorder_apps,
            commands::update_app,
            commands::start_app,
            commands::stop_app,
            commands::get_running_apps,
            commands::set_app_lan_share,
            commands::open_in_browser,
            commands::pick_folder,
            commands::detect_entry,
            commands::get_app_cover,
            commands::get_app_icon,
            commands::pick_app_cover,
            commands::clear_app_cover,
            commands::open_app_window,
            commands::export_app,
            commands::backup_app,
            commands::get_app_storage_sizes,
            commands::clear_app_cache,
            commands::clear_app_backup,
            commands::get_global_config,
            commands::update_global_config,
            commands::restore_backup,
            commands::create_desktop_shortcut,
            commands::list_app_backups,
            commands::write_shared_data,
            commands::read_shared_data,
            commands::list_shared_data,
            commands::remove_shared_data,
            commands::shared_data_exists,
            commands::get_shared_data_base_path,
            commands::send_notification,
            commands::launch_app_by_name,
            commands::set_always_on_top,
            commands::set_window_size,
            commands::set_window_position,
            commands::set_window_decorations,
            commands::minimize_window,
            commands::close_window,
            commands::install_plugin_from_zip,
            commands::list_plugins,
            commands::open_plugins_folder,
            commands::get_plugin_script,
            commands::notify_dashboard_updated,
            commands::control_media,
            commands::get_media_info,
            commands::get_media_sessions,
            commands::set_active_media_session,
            commands::invoke_plugin_command,
            commands::open_config_folder,
            logger::get_log_settings,
            logger::update_log_settings,
            logger::get_logs,
            logger::clear_logs,
            logger::open_logs_folder,
            logger::log_client_message,
        ])

        // ── 窗口事件拦截（最小化到托盘） ──
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    if window.label() == "main" {
                        window.hide().ok();
                        set_main_anims_paused(window.app_handle(), true);
                        api.prevent_close();
                    }
                }
                tauri::WindowEvent::Destroyed => {
                    if window.label() == "main" {
                        let servers = window.state::<ServerManager>();
                        tauri::async_runtime::block_on(async {
                            let mut running = servers.running.lock().await;
                            for (_, app) in running.drain() {
                                app.handle.abort();
                            }
                        });
                    }
                }
                _ => {}
            }
        })

        // ── 静默启动 / 系统托盘 / 调度器 ──
        .setup(|app| {
            let config_dir = config::config_dir();
            let plugins_dir = config_dir.join("plugins");
            if !plugins_dir.exists() {
                std::fs::create_dir_all(&plugins_dir).ok();
            }
            let shared_data_dir = config_dir.join("shared_data");
            if !shared_data_dir.exists() {
                std::fs::create_dir_all(&shared_data_dir).ok();
            }

            // 清理历史残留的临时目录
            for (dir, suffixes) in [
                (config_dir.join("imported_apps"), ["_restore_tmp", "_old_tmp", "_update_tmp"].as_slice()),
                (plugins_dir.clone(), ["_install_tmp", "_old_tmp"].as_slice()),
            ] {
                if dir.exists() {
                    if let Ok(entries) = std::fs::read_dir(&dir) {
                        for entry in entries.flatten() {
                            if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                                let name = entry.file_name().to_string_lossy().to_string();
                                if suffixes.iter().any(|s| name.ends_with(s)) {
                                    let _ = std::fs::remove_dir_all(entry.path());
                                }
                            }
                        }
                    }
                }
            }
            if let Ok(app_local_data) = app.path().app_local_data_dir() {
                let webview_data_dir = app_local_data.join("webview_data");
                if webview_data_dir.exists() {
                    if let Ok(entries) = std::fs::read_dir(&webview_data_dir) {
                        for entry in entries.flatten() {
                            if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                                let name = entry.file_name().to_string_lossy().to_string();
                                if name.ends_with("_restore_tmp") || name.ends_with("_old_tmp") {
                                    let _ = std::fs::remove_dir_all(entry.path());
                                }
                            }
                        }
                    }
                }
            }

            let args: Vec<String> = std::env::args().collect();
            let is_silent = args.iter().any(|x| x == "--open-app");

            if !is_silent {
                create_and_show_main_window(app.handle())?;
            }

            // ── 系统托盘配置 ──
            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::TrayIconBuilder;

            let quit_i = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let show_i = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            if let Some(icon) = app.default_window_icon() {
                let _tray = TrayIconBuilder::new()
                    .icon(icon.clone())
                    .menu(&menu)
                    .on_menu_event(|app, event| {
                        match event.id.as_ref() {
                            "quit" => {
                                let servers = app.state::<ServerManager>();
                                tauri::async_runtime::block_on(async {
                                    let mut running = servers.running.lock().await;
                                    for (_, app_run) in running.drain() {
                                        app_run.handle.abort();
                                    }
                                });
                                app.exit(0);
                            }
                            "show" => {
                                let _ = create_and_show_main_window(app);
                            }
                            _ => {}
                        }
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let tauri::tray::TrayIconEvent::Click {
                            button: tauri::tray::MouseButton::Left,
                            button_state: tauri::tray::MouseButtonState::Up,
                            ..
                        } = event {
                            let app = tray.app_handle();
                            if let Some(main_win) = app.get_webview_window("main") {
                                if main_win.is_visible().unwrap_or(false) {
                                    main_win.hide().ok();
                                    set_main_anims_paused(app, true);
                                } else {
                                    main_win.show().ok();
                                    main_win.set_focus().ok();
                                    set_main_anims_paused(app, false);
                                }
                            } else {
                                let _ = create_and_show_main_window(app);
                            }
                        }
                    })
                    .build(app)?;
            }

            // ── 后台调度器定时任务 ──
            let app_handle_clone = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(10));
                let mut last_executed_epoch_min: i64 = -1;

                loop {
                    interval.tick().await;

                    let now = chrono::Local::now();
                    let current_epoch_min = now.timestamp() / 60;
                    if current_epoch_min == last_executed_epoch_min {
                        continue;
                    }
                    last_executed_epoch_min = current_epoch_min;

                    let content_opt = tokio::task::spawn_blocking(|| -> Option<String> {
                        let schedules_file = crate::config::config_dir()
                            .join("shared_data")
                            .join("_schedules.json");
                        if !schedules_file.exists() {
                            return None;
                        }
                        let _lock = crate::commands::SHARED_DATA_LOCK.lock().ok();
                        std::fs::read_to_string(&schedules_file).ok()
                    })
                    .await
                    .ok()
                    .flatten();

                    let Some(content) = content_opt else {
                        continue;
                    };

                    #[derive(serde::Deserialize, Debug, Clone)]
                    struct ScheduleTask {
                        cron: String,
                        action: String,
                        title: Option<String>,
                        body: Option<String>,
                        #[serde(rename = "appName")]
                        app_name: Option<String>,
                        params: Option<serde_json::Value>,
                    }

                    let tasks: Vec<ScheduleTask> = match serde_json::from_str(&content) {
                        Ok(t) => t,
                        Err(e) => {
                            logger::log_message("warn", "CRON", &format!("解析 _schedules.json 失败: {}", e));
                            continue;
                        }
                    };

                    for task in tasks {
                        if commands::matches_cron(&task.cron, now) {
                            match task.action.as_str() {
                                "notify" => {
                                    let title = task.title.unwrap_or_else(|| "提醒".to_string());
                                    let body = task.body.unwrap_or_default();
                                    tauri::async_runtime::spawn(async move {
                                        let _ = commands::send_notification(title, body).await;
                                    });
                                }
                                "popup" => {
                                    if let Some(app_name) = task.app_name {
                                        let ah = app_handle_clone.clone();
                                        let params = task.params.clone();
                                        tauri::async_runtime::spawn(async move {
                                            let _ = commands::launch_app_by_name_internal(
                                                &app_name,
                                                params,
                                                &ah,
                                            )
                                            .await;
                                        });
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                }
            });

            if let Some(pos) = args.iter().position(|x| x == "--open-app") {
                if let Some(id) = args.get(pos + 1) {
                    let id = id.clone();
                    let app_handle = app.handle().clone();
                    tauri::async_runtime::spawn(async move {
                        match commands::start_app(
                            id.clone(),
                            app_handle.state(),
                            app_handle.state(),
                            app_handle.clone()
                        ).await {
                            Ok(res) => {
                                let name = {
                                    let config_mutex = app_handle.state::<tokio::sync::Mutex<crate::config::AppConfig>>();
                                    let cfg = config_mutex.lock().await;
                                    cfg.apps.iter().find(|a| a.id == id).map(|a| a.name.clone()).unwrap_or_else(|| "网页盒子".to_string())
                                };
                                if let Err(e) = commands::open_app_window(id, res.url, name, app_handle.clone()).await {
                                    logger::log_message("error", "SHORTCUT", &format!("无法打开应用窗口: {}", e));
                                    app_handle.exit(1);
                                }
                            }
                            Err(e) => {
                                logger::log_message("error", "SHORTCUT", &format!("无法启动服务器: {}", e));
                                app_handle.exit(1);
                            }
                        }
                    });
                }
            }
            Ok(())
        })

        .run(tauri::generate_context!())
        .expect("error while running application");
}
