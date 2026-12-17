export interface AppMeta {
  id: string;
  name: string;
  path: string;
  entry: string;
  created_at: string;
  tags: string[];
  thumbnail?: string | null;
  port?: number | null;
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

export type SettingsTab =
  | 'general'
  | 'categories'
  | 'backup'
  | 'storage'
  | 'plugins'
  | 'logs'
  | 'about';

export interface PluginSettingField {
  key: string;
  type: 'toggle' | 'select' | 'textarea' | 'number' | 'text';
  label: string;
  description?: string;
  default?: unknown;
  options?: Array<string | { label: string; value: string }>;
  rows?: number;
  placeholder?: string;
}
