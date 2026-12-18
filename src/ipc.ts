import { invoke } from '@tauri-apps/api/core';
import type {
  AppConfig,
  AppMeta,
  BackupEntry,
  LogSettings,
  MediaInfo,
  PluginInfo,
  RunningInfo,
  StartResult,
  StorageSizes,
} from './types';

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__)
  );
}

const emptyConfig: AppConfig = {
  version: 1,
  apps: [],
  custom_categories: [],
  default_category: '全部',
  global_backup_dir: null,
  global_backup_enabled: false,
  theme: 'light',
};

const emptyMediaInfo: MediaInfo = {
  ok: false,
  title: '',
  artist: '',
  album: '',
  position: 0,
  duration: 0,
  playing: false,
  status: 'closed',
  thumbnail: null,
  app_name: '',
};

async function call<T>(cmd: string, args: Record<string, unknown> | undefined, fallback: () => T): Promise<T> {
  if (isTauriRuntime()) {
    return invoke<T>(cmd, args);
  }
  return fallback();
}

export const api = {
  listApps: () => call<AppMeta[]>('list_apps', undefined, () => []),
  addApp: (name: string, path: string, entry?: string) =>
    call<AppMeta>('add_app', { name, path, entry }, () => {
      throw new Error('仅支持桌面运行环境');
    }),
  removeApp: (id: string) => call<void>('remove_app', { id }, () => undefined),
  updateApp: (
    id: string,
    updates: Partial<{
      name: string;
      path: string;
      entry: string;
      tags: string[];
      backupEnabled: boolean;
      backupDir: string;
      backupFreq: string;
      pinned: boolean;
    }>,
  ) =>
    call<AppMeta>('update_app', { id, ...updates }, () => {
      throw new Error('仅支持桌面运行环境');
    }),
  reorderApps: (orderedIds: string[]) => call<void>('reorder_apps', { orderedIds }, () => undefined),

  startApp: (id: string) =>
    call<StartResult>('start_app', { id }, () => ({ port: 0, url: '', lan_url: null })),
  stopApp: (id: string) => call<void>('stop_app', { id }, () => undefined),
  launchAppByName: (name: string) => call<void>('launch_app_by_name', { name }, () => undefined),
  getRunning: () => call<RunningInfo[]>('get_running_apps', undefined, () => []),
  setAppLanShare: (id: string, shared: boolean) =>
    call<void>('set_app_lan_share', { id, shared }, () => undefined),

  openInBrowser: (url: string) => call<void>('open_in_browser', { url }, () => undefined),
  pickFolder: () => call<string | null>('pick_folder', undefined, () => null),
  detectEntry: (path: string) => call<string>('detect_entry', { path }, () => 'index.html'),
  getAppCover: (id: string) => call<string | null>('get_app_cover', { id }, () => null),
  getAppIcon: (id: string) => call<string | null>('get_app_icon', { id }, () => null),
  pickAppCover: (id: string) => call<string | null>('pick_app_cover', { id }, () => null),
  clearAppCover: (id: string) => call<void>('clear_app_cover', { id }, () => undefined),
  openAppWindow: (id: string, url: string, title: string) =>
    call<void>('open_app_window', { id, url, title }, () => undefined),
  exportApp: (id: string, destDir: string) => call<string>('export_app', { id, destDir }, () => destDir),
  backupApp: (id: string) => call<string>('backup_app', { id }, () => ''),

  getMediaInfo: () => call<MediaInfo>('get_media_info', undefined, () => emptyMediaInfo),
  controlMedia: (action: 'play' | 'pause' | 'play_pause' | 'next' | 'prev') =>
    call<void>('control_media', { action, value: null }, () => undefined),

  getAppStorageSizes: (id: string) =>
    call<StorageSizes>('get_app_storage_sizes', { id }, () => ({
      app_size: 0,
      cache_size: 0,
      backup_size: null,
    })),
  clearAppCache: (id: string) => call<void>('clear_app_cache', { id }, () => undefined),
  clearAppBackup: (id: string) => call<void>('clear_app_backup', { id }, () => undefined),
  getGlobalConfig: () => call<AppConfig>('get_global_config', undefined, () => emptyConfig),
  updateGlobalConfig: (updates: {
    customCategories?: string[];
    defaultCategory?: string;
    globalBackupDir?: string;
    globalBackupEnabled?: boolean;
    theme?: string;
  }) => call<void>('update_global_config', updates, () => undefined),
  restoreBackup: (id: string, backupFolderName: string) =>
    call<void>('restore_backup', { id, backupFolderName }, () => undefined),
  createDesktopShortcut: (id: string) =>
    call<void>('create_desktop_shortcut', { id }, () => undefined),
  listAppBackups: (id: string) => call<BackupEntry[]>('list_app_backups', { id }, () => []),

  setAlwaysOnTop: (value: boolean) => call<void>('set_always_on_top', { value }, () => undefined),
  listPlugins: () => call<PluginInfo[]>('list_plugins', undefined, () => []),
  openPluginsFolder: () => call<void>('open_plugins_folder', undefined, () => undefined),
  installPluginFromZip: (zipPath: string) =>
    call<void>('install_plugin_from_zip', { zipPath }, () => undefined),
  getPluginScript: (name: string) => call<string>('get_plugin_script', { name }, () => ''),

  getLogSettings: () =>
    call<LogSettings>('get_log_settings', undefined, () => ({ enabled: true, level: 'info' })),
  updateLogSettings: (enabled: boolean, level: string) =>
    call<LogSettings>('update_log_settings', { enabled, level }, () => ({ enabled, level })),
  getLogs: (lines: number) => call<string[]>('get_logs', { lines }, () => []),
  clearLogs: () => call<void>('clear_logs', undefined, () => undefined),
  openLogsFolder: () => call<void>('open_logs_folder', undefined, () => undefined),
  openConfigFolder: () => call<void>('open_config_folder', undefined, () => undefined),
  logClientMessage: (level: string, message: string, stack?: string) =>
    call<void>('log_client_message', { level, message, stack }, () => undefined),
  readSharedData: (filename: string) =>
    call<string | null>('read_shared_data', { filename }, () => null),
};

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}
