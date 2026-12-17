import { invoke } from '@tauri-apps/api/core';

export const api = {
  // 配置 CRUD
  listApps:      ()                       => invoke('list_apps'),
  addApp:        (name, path, entry)      => invoke('add_app', { name, path, entry }),
  removeApp:     (id)                     => invoke('remove_app', { id }),
  updateApp:     (id, updates)            => invoke('update_app', { id, ...updates }),
  reorderApps:   (orderedIds)             => invoke('reorder_apps', { orderedIds }),

  // 服务控制
  startApp:      (id)                     => invoke('start_app', { id }),
  stopApp:       (id)                     => invoke('stop_app', { id }),
  getRunning:    ()                       => invoke('get_running_apps'),
  setAppLanShare:(id, shared)             => invoke('set_app_lan_share', { id, shared }),

  // 工具
  openInBrowser: (url)                    => invoke('open_in_browser', { url }),
  pickFolder:    ()                       => invoke('pick_folder'),
  detectEntry:   (path)                   => invoke('detect_entry', { path }),
  getThumbnail:  (id)                     => invoke('get_thumbnail', { id }),
  openAppWindow: (id, url, title)         => invoke('open_app_window', { id, url, title }),
  exportApp:     (id, destDir)            => invoke('export_app', { id, destDir }),
  backupApp:     (id)                     => invoke('backup_app', { id }),

  // 存储与全局设置
  getAppStorageSizes: (id)                => invoke('get_app_storage_sizes', { id }),
  clearAppCache:      (id)                => invoke('clear_app_cache', { id }),
  clearAppBackup:     (id)                => invoke('clear_app_backup', { id }),
  getGlobalConfig:    ()                  => invoke('get_global_config'),
  updateGlobalConfig: (updates)           => invoke('update_global_config', updates),
  restoreBackup:      (id, backupFolderName) => invoke('restore_backup', { id, backupFolderName }),
  createDesktopShortcut: (id)             => invoke('create_desktop_shortcut', { id }),
  listAppBackups:     (id)                => invoke('list_app_backups', { id }),

  // 网页盒子平台 API
  setAlwaysOnTop:       (value)           => invoke('set_always_on_top', { value }),
  listPlugins:          ()                => invoke('list_plugins'),
  openPluginsFolder:    ()                => invoke('open_plugins_folder'),
  installPluginFromZip: (zipPath)         => invoke('install_plugin_from_zip', { zipPath }),
  launchAppByName:      (appName, params) => invoke('launch_app_by_name', { appName, params }),
  getPluginScript:      (name)            => invoke('get_plugin_script', { name }),

  // 媒体模拟控制命令
  controlMedia:         (action)          => invoke('control_media', { action }),

  // 系统日志与诊断
  getLogSettings:       ()                => invoke('get_log_settings'),
  updateLogSettings:    (enabled, level)  => invoke('update_log_settings', { enabled, level }),
  getLogs:              (lines)           => invoke('get_logs', { lines }),
  clearLogs:            ()                => invoke('clear_logs'),
  openLogsFolder:       ()                => invoke('open_logs_folder'),
  openConfigFolder:     ()                => invoke('open_config_folder'),
  logClientMessage:     (level, message, stack) => invoke('log_client_message', { level, message, stack }),
};
