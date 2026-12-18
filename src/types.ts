export interface AppMeta {
  id: string;
  name: string;
  path: string;
  entry: string;
  created_at: string;
  tags: string[];
  backup_enabled?: boolean | null;
  backup_dir?: string | null;
  backup_freq?: string | null;
  pinned?: boolean | null;
}

export interface AppConfig {
  version: number;
  apps: AppMeta[];
  custom_categories: string[];
  default_category: string;
  global_backup_dir?: string | null;
  global_backup_enabled?: boolean | null;
  theme?: string | null;
}

export interface StartResult {
  port: number;
  url: string;
  lan_url?: string | null;
}

export interface RunningInfo {
  id: string;
  port: number;
  url: string;
  lan_url?: string | null;
  lan_shared: boolean;
}

export interface StorageSizes {
  app_size: number;
  cache_size: number;
  backup_size: number | null;
}

export interface BackupEntry {
  folder_name: string;
  formatted_time: string;
  size: number;
}

export interface PluginInfo {
  name: string;
  displayName?: string;
  version?: string;
  description?: string;
  _dir?: string;
}

export interface LogSettings {
  enabled: boolean;
  level: 'debug' | 'info' | 'warn' | 'error' | string;
}

export type SettingsTab = 'general' | 'storage' | 'plugins' | 'diagnostics';

export interface MediaInfo {
  ok: boolean;
  title: string;
  artist: string;
  album: string;
  position: number;
  duration: number;
  playing: boolean;
  status: string;
  thumbnail?: string | null;
  appName: string;
  shuffle?: boolean;
  repeatMode?: number;
  playbackRate?: number;
  controls?: Record<string, boolean>;
}

export interface PluginSettingField {
  key: string;
  type: 'toggle' | 'select' | 'textarea' | 'number' | 'text' | 'button';
  label: string;
  description?: string;
  default?: unknown;
  min?: number;
  max?: number;
  options?: Array<string | { label: string; value: string }>;
  rows?: number;
  placeholder?: string;
  buttonText?: string;
  onClick?: (currentValues: Record<string, unknown>) => void;
}
