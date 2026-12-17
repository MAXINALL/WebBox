import { invoke } from '@tauri-apps/api/core';
import type {
  AppConfig,
  AppMeta,
  BackupEntry,
  LogSettings,
  PluginInfo,
  RunningInfo,
  StartResult,
  StorageSizes,
} from './types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);
}

// Standalone Vite preview state (active only when running outside Tauri desktop host)
const previewState: {
  config: AppConfig;
  covers: Record<string, string>;
  running: RunningInfo[];
  logSettings: LogSettings;
  plugins: PluginInfo[];
} = {
  config: {
    version: 1,
    apps: [
      {
        id: 'mayuan01',
        name: '马原期末题库',
        path: 'D:\\Study\\mayuan',
        entry: 'index.html',
        created_at: new Date().toISOString(),
        tags: ['刷题'],
        pinned: true,
        backup_enabled: true,
      },
      {
        id: 'jds00002',
        name: '近代史客观题',
        path: 'D:\\Study\\jindaishi',
        entry: 'index.html',
        created_at: new Date().toISOString(),
        tags: ['刷题'],
        pinned: false,
      },
      {
        id: 'cet60003',
        name: '英语六级核心词',
        path: 'D:\\Study\\cet6',
        entry: 'index.html',
        created_at: new Date().toISOString(),
        tags: ['学习'],
        pinned: false,
      },
      {
        id: 'focus004',
        name: '番茄专注',
        path: 'D:\\Tools\\pomodoro',
        entry: 'index.html',
        created_at: new Date().toISOString(),
        tags: ['效率'],
        pinned: false,
      },
    ],
    custom_categories: ['刷题', '学习', '效率'],
    default_category: '全部',
    global_backup_dir: 'D:\\Backups\\WebAppBox',
    global_backup_enabled: false,
    theme: 'light',
  },
  covers: {
    mayuan01: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#eef1f6"/><rect x="48" y="48" width="544" height="304" rx="22" fill="#ffffff" stroke="#d9dfe8" stroke-width="2"/><rect x="84" y="88" width="112" height="24" rx="12" fill="#eef2f8"/><rect x="84" y="138" width="380" height="22" rx="8" fill="#181c24" opacity="0.82"/><rect x="84" y="176" width="260" height="16" rx="6" fill="#181c24" opacity="0.22"/><rect x="84" y="230" width="224" height="58" rx="14" fill="#edf7f0" stroke="#79ba92" stroke-width="2"/><rect x="328" y="230" width="224" height="58" rx="14" fill="#f7f8fa" stroke="#e1e5ec" stroke-width="2"/></svg>',
    )}`,
    focus004: `data:image/svg+xml;utf8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#f3f4f7"/><circle cx="240" cy="200" r="96" fill="none" stroke="#dce1e8" stroke-width="14"/><path d="M240 104 A96 96 0 1 1 152 240" fill="none" stroke="#181c24" stroke-width="14" stroke-linecap="round"/><text x="372" y="218" font-family="monospace" font-size="68" font-weight="700" fill="#181c24">25:00</text></svg>',
    )}`,
  },
  running: [
    {
      id: 'mayuan01',
      port: 18420,
      url: 'http://127.0.0.1:18420',
      lan_url: 'http://192.168.1.24:18420',
      lan_shared: true,
    },
  ],
  logSettings: { enabled: true, level: 'info' },
  plugins: [],
};

async function call<T>(cmd: string, args: Record<string, unknown> | undefined, fallback: () => T): Promise<T> {
  if (isTauriRuntime()) {
    return invoke<T>(cmd, args);
  }
  return fallback();
}

export const api = {
  listApps: () => call<AppMeta[]>('list_apps', undefined, () => [...previewState.config.apps]),
  addApp: (name: string, path: string, entry?: string) =>
    call<AppMeta>('add_app', { name, path, entry }, () => {
      const next: AppMeta = {
        id: `app-${Date.now()}`,
        name,
        path,
        entry: entry || 'index.html',
        created_at: new Date().toISOString(),
        tags: [],
        pinned: false,
      };
      previewState.config.apps.push(next);
      return next;
    }),
  removeApp: (id: string) =>
    call<void>('remove_app', { id }, () => {
      previewState.config.apps = previewState.config.apps.filter((a) => a.id !== id);
    }),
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
      const app = previewState.config.apps.find((a) => a.id === id);
      if (!app) throw new Error('应用不存在');
      if (updates.name !== undefined) app.name = updates.name;
      if (updates.path !== undefined) app.path = updates.path;
      if (updates.entry !== undefined) app.entry = updates.entry;
      if (updates.tags !== undefined) app.tags = updates.tags;
      if (updates.pinned !== undefined) app.pinned = updates.pinned;
      if (updates.backupEnabled !== undefined) app.backup_enabled = updates.backupEnabled;
      return { ...app };
    }),
  reorderApps: (orderedIds: string[]) =>
    call<void>('reorder_apps', { orderedIds }, () => {
      const map = new Map(previewState.config.apps.map((a) => [a.id, a]));
      const next: AppMeta[] = [];
      for (const id of orderedIds) {
        const item = map.get(id);
        if (item) next.push(item);
      }
      for (const a of previewState.config.apps) {
        if (!orderedIds.includes(a.id)) next.push(a);
      }
      previewState.config.apps = next;
    }),

  startApp: (id: string) =>
    call<StartResult>('start_app', { id }, () => ({
      port: 18420,
      url: 'http://127.0.0.1:18420',
      lan_url: 'http://192.168.1.24:18420',
    })),
  stopApp: (id: string) =>
    call<void>('stop_app', { id }, () => {
      previewState.running = previewState.running.filter((r) => r.id !== id);
    }),
  getRunning: () => call<RunningInfo[]>('get_running_apps', undefined, () => [...previewState.running]),
  setAppLanShare: (id: string, shared: boolean) =>
    call<void>('set_app_lan_share', { id, shared }, () => {
      const item = previewState.running.find((r) => r.id === id);
      if (item) item.lan_shared = shared;
      else if (shared) {
        previewState.running.push({
          id,
          port: 18420,
          url: 'http://127.0.0.1:18420',
          lan_url: 'http://192.168.1.24:18420',
          lan_shared: true,
        });
      }
    }),

  openInBrowser: (url: string) => call<void>('open_in_browser', { url }, () => undefined),
  pickFolder: () => call<string | null>('pick_folder', undefined, () => null),
  detectEntry: (path: string) => call<string>('detect_entry', { path }, () => 'index.html'),
  getAppCover: (id: string) => call<string | null>('get_app_cover', { id }, () => previewState.covers[id] ?? null),
  pickAppCover: (id: string) =>
    call<string | null>('pick_app_cover', { id }, () => previewState.covers[id] ?? null),
  clearAppCover: (id: string) =>
    call<void>('clear_app_cover', { id }, () => {
      delete previewState.covers[id];
    }),
  openAppWindow: (id: string, url: string, title: string) =>
    call<void>('open_app_window', { id, url, title }, () => undefined),
  exportApp: (id: string, destDir: string) => call<string>('export_app', { id, destDir }, () => destDir),
  backupApp: (id: string) => call<string>('backup_app', { id }, () => '已完成备份'),

  getAppStorageSizes: (id: string) =>
    call<StorageSizes>('get_app_storage_sizes', { id }, () => ({
      app_size: 420 * 1024,
      cache_size: 128 * 1024,
      backup_size: 380 * 1024,
    })),
  clearAppCache: (id: string) => call<void>('clear_app_cache', { id }, () => undefined),
  clearAppBackup: (id: string) => call<void>('clear_app_backup', { id }, () => undefined),
  getGlobalConfig: () =>
    call<AppConfig>('get_global_config', undefined, () => ({ ...previewState.config })),
  updateGlobalConfig: (updates: {
    customCategories?: string[];
    defaultCategory?: string;
    globalBackupDir?: string;
    globalBackupEnabled?: boolean;
    theme?: string;
  }) =>
    call<void>('update_global_config', updates, () => {
      if (updates.customCategories !== undefined) {
        previewState.config.custom_categories = updates.customCategories;
      }
      if (updates.defaultCategory !== undefined) {
        previewState.config.default_category = updates.defaultCategory;
      }
      if (updates.globalBackupDir !== undefined) {
        previewState.config.global_backup_dir = updates.globalBackupDir;
      }
      if (updates.globalBackupEnabled !== undefined) {
        previewState.config.global_backup_enabled = updates.globalBackupEnabled;
      }
      if (updates.theme !== undefined) {
        previewState.config.theme = updates.theme;
      }
    }),
  restoreBackup: (id: string, backupFolderName: string) =>
    call<void>('restore_backup', { id, backupFolderName }, () => undefined),
  createDesktopShortcut: (id: string) =>
    call<void>('create_desktop_shortcut', { id }, () => undefined),
  listAppBackups: (id: string) =>
    call<BackupEntry[]>('list_app_backups', { id }, () => [
      { folder_name: 'backup_latest', formatted_time: '今天 11:30', size: 380 * 1024 },
    ]),

  setAlwaysOnTop: (value: boolean) => call<void>('set_always_on_top', { value }, () => undefined),
  listPlugins: () => call<PluginInfo[]>('list_plugins', undefined, () => [...previewState.plugins]),
  openPluginsFolder: () => call<void>('open_plugins_folder', undefined, () => undefined),
  installPluginFromZip: (zipPath: string) =>
    call<void>('install_plugin_from_zip', { zipPath }, () => undefined),
  getPluginScript: (name: string) => call<string>('get_plugin_script', { name }, () => ''),

  getLogSettings: () =>
    call<LogSettings>('get_log_settings', undefined, () => ({ ...previewState.logSettings })),
  updateLogSettings: (enabled: boolean, level: string) =>
    call<LogSettings>('update_log_settings', { enabled, level }, () => {
      previewState.logSettings = { enabled, level };
      return previewState.logSettings;
    }),
  getLogs: (lines: number) =>
    call<string[]>('get_logs', { lines }, () => [
      '[INFO] [SYSTEM] 网页盒子桌面外壳就绪',
      '[INFO] [APP_CONFIG] 已加载应用配置',
    ]),
  clearLogs: () => call<void>('clear_logs', undefined, () => undefined),
  openLogsFolder: () => call<void>('open_logs_folder', undefined, () => undefined),
  openConfigFolder: () => call<void>('open_config_folder', undefined, () => undefined),
  logClientMessage: (level: string, message: string, stack?: string) =>
    call<void>('log_client_message', { level, message, stack }, () => undefined),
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
