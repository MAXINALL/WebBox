import { useEffect, useState } from 'react';
import { GlassButton } from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api, formatBytes } from '@/ipc';
import type {
  AppMeta,
  BackupEntry,
  LogSettings,
  PluginInfo,
  PluginSettingField,
  RunningInfo,
  SettingsTab,
  StorageSizes,
} from '@/types';
import { ConfirmDialog } from './AppModals';
import { BackGlyph } from './Icons';

interface WebBoxWindowApi {
  fs?: {
    read: (path: string) => Promise<string>;
    write: (path: string, content: string) => Promise<void>;
  };
  dashboard?: {
    slots?: {
      settings?: Array<{
        pluginName: string;
        getSchema?: () => PluginSettingField[];
        onSettingsChanged?: (values: Record<string, unknown>) => void;
      }>;
    };
  };
}

function getWebBoxGlobal(): WebBoxWindowApi | undefined {
  return (window as unknown as { WebBox?: WebBoxWindowApi }).WebBox;
}

export function StorageSettingsTab({
  apps,
  runningMap,
}: {
  apps: AppMeta[];
  runningMap: Map<string, RunningInfo>;
}) {
  const [rows, setRows] = useState<Array<{ app: AppMeta; sizes: StorageSizes }>>([]);
  const [loading, setLoading] = useState(true);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [restoreModal, setRestoreModal] = useState<{
    app: AppMeta;
    backups: BackupEntry[];
    selected: string | null;
  } | null>(null);

  const loadStorage = async () => {
    setLoading(true);
    try {
      const results = await Promise.all(
        apps.map(async (app) => {
          try {
            const sizes = await api.getAppStorageSizes(app.id);
            return { app, sizes };
          } catch {
            return { app, sizes: { app_size: 0, cache_size: 0, backup_size: null } };
          }
        }),
      );
      setRows(results);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStorage();
  }, [apps]);

  const totalApp = rows.reduce((sum, r) => sum + (r.sizes.app_size || 0), 0);
  const totalCache = rows.reduce((sum, r) => sum + (r.sizes.cache_size || 0), 0);
  const totalBackup = rows.reduce((sum, r) => sum + (r.sizes.backup_size || 0), 0);

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div className="grid grid-cols-3 gap-3">
        <div className="app-card-surface rounded-[12px] p-3.5">
          <div className="text-[12px] text-[var(--ink-secondary)]">应用本体</div>
          <div className="mt-1 text-[16px] font-semibold tabular-nums">{formatBytes(totalApp)}</div>
        </div>
        <div className="app-card-surface rounded-[12px] p-3.5">
          <div className="text-[12px] text-[var(--ink-secondary)]">浏览器缓存</div>
          <div className="mt-1 text-[16px] font-semibold tabular-nums">{formatBytes(totalCache)}</div>
        </div>
        <div className="app-card-surface rounded-[12px] p-3.5">
          <div className="text-[12px] text-[var(--ink-secondary)]">历史备份</div>
          <div className="mt-1 text-[16px] font-semibold tabular-nums">{formatBytes(totalBackup)}</div>
        </div>
      </div>

      <div>
        {loading ? (
          <div className="py-6 text-[13px] text-[var(--ink-secondary)]">正在统计...</div>
        ) : rows.length === 0 ? (
          <div className="py-6 text-[13px] text-[var(--ink-secondary)]">暂无应用</div>
        ) : (
          rows.map(({ app, sizes }) => {
            const isRunning = runningMap.has(app.id);
            const hasBackup = sizes.backup_size !== null && sizes.backup_size > 0;
            const backupStr = sizes.backup_size !== null ? formatBytes(sizes.backup_size) : '未配置';
            return (
              <div
                key={app.id}
                className="hairline-row flex flex-wrap items-center justify-between gap-3 py-3.5"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-[14px] font-medium">{app.name}</span>
                  <span className="text-[12px] text-[var(--ink-secondary)] tabular-nums">
                    应用 {formatBytes(sizes.app_size)} · 缓存 {formatBytes(sizes.cache_size)} · 备份 {backupStr}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <GlassButton
                    size="sm"
                    disabled={isRunning}
                    onClick={() =>
                      setConfirmState({
                        title: '清除缓存',
                        description: `确定清除「${app.name}」的本地浏览器缓存？`,
                        confirmLabel: '清除',
                        onConfirm: async () => {
                          await api.clearAppCache(app.id);
                          toast.success('缓存已清除');
                          await loadStorage();
                        },
                      })
                    }
                  >
                    清缓存
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    disabled={!hasBackup}
                    onClick={async () => {
                      try {
                        const list = await api.listAppBackups(app.id);
                        if (list.length === 0) {
                          toast.warning('暂无可用备份');
                          return;
                        }
                        setRestoreModal({
                          app,
                          backups: list,
                          selected: list[0].folder_name,
                        });
                      } catch (err) {
                        toast.error(`读取备份失败: ${err}`);
                      }
                    }}
                  >
                    恢复
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    disabled={!hasBackup}
                    onClick={() =>
                      setConfirmState({
                        title: '删除备份',
                        description: `确定清除「${app.name}」的全部历史备份？`,
                        confirmLabel: '删除',
                        onConfirm: async () => {
                          await api.clearAppBackup(app.id);
                          toast.success('已删除备份');
                          await loadStorage();
                        },
                      })
                    }
                  >
                    删备份
                  </GlassButton>
                </div>
              </div>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || '确定'}
        destructive
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          const action = confirmState?.onConfirm;
          setConfirmState(null);
          if (action) void action();
        }}
      />

      <GlassDialog
        open={Boolean(restoreModal)}
        onOpenChange={(open) => {
          if (!open) setRestoreModal(null);
        }}
      >
        <GlassDialogContent>
          <GlassDialogTitle>恢复历史备份</GlassDialogTitle>
          <GlassDialogDescription>
            {restoreModal ? `选择「${restoreModal.app.name}」要还原的快照版本` : ''}
          </GlassDialogDescription>
          {restoreModal && (
            <GlassSelect
              label=""
              className="w-full gap-0 [&_label]:hidden"
              value={restoreModal.selected}
              onValueChange={(val) =>
                setRestoreModal((prev) => (prev ? { ...prev, selected: val } : null))
              }
              options={restoreModal.backups.map((b) => ({
                value: b.folder_name,
                label: `${b.formatted_time} (${formatBytes(b.size)})`,
              }))}
            />
          )}
          <GlassDialogFooter>
            <GlassDialogClose>取消</GlassDialogClose>
            <GlassDialogClose
              variant="solid"
              onClick={async () => {
                if (!restoreModal?.selected) return;
                try {
                  await api.restoreBackup(restoreModal.app.id, restoreModal.selected);
                  setRestoreModal(null);
                  toast.success('备份已还原');
                  await loadStorage();
                } catch (err) {
                  toast.error(`还原失败: ${err}`);
                }
              }}
            >
              还原
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}

export function PluginsSettingsTab({ onPluginsChanged }: { onPluginsChanged: () => void }) {
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [disabled, setDisabled] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingPlugin, setEditingPlugin] = useState<string | null>(null);
  const [pluginValues, setPluginValues] = useState<Record<string, unknown>>({});

  const loadPlugins = async () => {
    setLoading(true);
    try {
      const list = await api.listPlugins();
      setPlugins(list);
      let disabledList: string[] = [];
      try {
        const raw = await getWebBoxGlobal()?.fs?.read('_disabled_plugins.json');
        if (raw) disabledList = JSON.parse(raw);
      } catch {
        disabledList = [];
      }
      setDisabled(disabledList);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPlugins();
  }, []);

  const togglePlugin = async (name: string, nextEnabled: boolean) => {
    const nextDisabled = nextEnabled
      ? disabled.filter((n) => n !== name)
      : disabled.includes(name)
        ? disabled
        : [...disabled, name];
    setDisabled(nextDisabled);
    try {
      await getWebBoxGlobal()?.fs?.write('_disabled_plugins.json', JSON.stringify(nextDisabled, null, 2));
      if (nextEnabled) {
        const selector = `script[data-plugin-name="${CSS.escape(name)}"]`;
        if (!document.querySelector(selector)) {
          const jsCode = await api.getPluginScript(name);
          if (jsCode) {
            const win = window as unknown as {
              createPluginSandbox?: (w: unknown, n: string) => unknown;
              WebBox?: unknown;
              WebBoxPlugins?: Record<string, unknown>;
            };
            const scriptEl = document.createElement('script');
            scriptEl.dataset.pluginName = name;
            const pluginJson = JSON.stringify(name);
            scriptEl.textContent = `(function(WebBox, exports) {\n${jsCode}\n})(window.createPluginSandbox(window.WebBox, ${pluginJson}), (window.WebBoxPlugins = window.WebBoxPlugins || {})[${pluginJson}] = {});`;
            if (win.createPluginSandbox && win.WebBox) {
              document.body.appendChild(scriptEl);
            }
          }
        }
      }
      onPluginsChanged();
    } catch (err) {
      toast.error(`切换插件状态失败: ${err}`);
    }
  };

  const openPluginConfig = async (pluginName: string) => {
    let saved: Record<string, unknown> = {};
    try {
      const raw = await getWebBoxGlobal()?.fs?.read(`_plugin_settings/${pluginName}.json`);
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = {};
    }
    setPluginValues(saved);
    setEditingPlugin(pluginName);
  };

  const savePluginField = async (pluginName: string, key: string, value: unknown) => {
    const next = { ...pluginValues, [key]: value };
    setPluginValues(next);
    try {
      await getWebBoxGlobal()?.fs?.write(
        `_plugin_settings/${pluginName}.json`,
        JSON.stringify(next, null, 2),
      );
      const slot = getWebBoxGlobal()?.dashboard?.slots?.settings?.find(
        (s) => s.pluginName === pluginName,
      );
      slot?.onSettingsChanged?.(next);
    } catch (err) {
      toast.error(`保存插件配置失败: ${err}`);
    }
  };

  if (editingPlugin) {
    const slot = getWebBoxGlobal()?.dashboard?.slots?.settings?.find(
      (s) => s.pluginName === editingPlugin,
    );
    const schema = slot?.getSchema?.() || [];

    return (
      <div className="flex max-w-2xl flex-col gap-4">
        <div className="flex items-center gap-3">
          <GlassButton
            size="sm"
            icon={<BackGlyph />}
            iconPosition="start"
            onClick={() => setEditingPlugin(null)}
          >
            返回插件列表
          </GlassButton>
          <span className="text-[14px] font-semibold">{editingPlugin}</span>
        </div>

        <div>
          {schema.length === 0 ? (
            <div className="py-6 text-[13px] text-[var(--ink-secondary)]">该插件没有可配置项</div>
          ) : (
            schema.map((field) => {
              const val = pluginValues[field.key] ?? field.default ?? '';
              return (
                <div
                  key={field.key}
                  className="hairline-row flex flex-wrap items-center justify-between gap-3 py-4"
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[14px] font-medium">{field.label}</span>
                    {field.description && (
                      <span className="text-[12.5px] text-[var(--ink-secondary)]">
                        {field.description}
                      </span>
                    )}
                  </div>

                  {field.type === 'toggle' ? (
                    <Switch
                      label=""
                      checked={Boolean(val)}
                      onChange={(next) => void savePluginField(editingPlugin, field.key, next)}
                      size="md"
                    />
                  ) : field.type === 'select' ? (
                    <GlassSelect
                      label=""
                      className="w-48 gap-0 [&_label]:hidden"
                      value={String(val)}
                      onValueChange={(next) => {
                        if (next !== null) void savePluginField(editingPlugin, field.key, next);
                      }}
                      options={(field.options || []).map((opt) =>
                        typeof opt === 'object' ? opt : { label: String(opt), value: String(opt) },
                      )}
                    />
                  ) : field.type === 'textarea' ? (
                    <textarea
                      rows={field.rows || 3}
                      value={String(val)}
                      placeholder={field.placeholder}
                      onChange={(e) => void savePluginField(editingPlugin, field.key, e.target.value)}
                      className="native-textarea mt-1"
                    />
                  ) : (
                    <input
                      type={field.type === 'number' ? 'number' : 'text'}
                      value={String(val)}
                      placeholder={field.placeholder}
                      onChange={(e) =>
                        void savePluginField(
                          editingPlugin,
                          field.key,
                          field.type === 'number' ? Number(e.target.value) : e.target.value,
                        )
                      }
                      className="native-field w-52"
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-[var(--ink-secondary)]">
          将插件 .zip 压缩包拖入此处即可安装
        </span>
        <div className="flex items-center gap-2">
          <GlassButton size="sm" onClick={() => void loadPlugins()}>
            刷新
          </GlassButton>
          <GlassButton size="sm" onClick={() => void api.openPluginsFolder()}>
            打开插件目录
          </GlassButton>
        </div>
      </div>

      <div>
        {loading ? (
          <div className="py-6 text-[13px] text-[var(--ink-secondary)]">加载中...</div>
        ) : plugins.length === 0 ? (
          <div className="py-8 text-[13px] text-[var(--ink-secondary)]">暂无已安装插件</div>
        ) : (
          plugins.map((p) => {
            const isEnabled = !disabled.includes(p.name);
            const hasSettings = Boolean(
              getWebBoxGlobal()?.dashboard?.slots?.settings?.some((s) => s.pluginName === p.name),
            );
            return (
              <div
                key={p.name}
                className="hairline-row flex items-center justify-between gap-4 py-4"
              >
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-medium">{p.displayName || p.name}</span>
                    <span className="meta-pill rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium">
                      v{p.version || '1.0.0'}
                    </span>
                  </div>
                  <span className="text-[12.5px] text-[var(--ink-secondary)]">
                    {p.description || '扩展功能插件'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  {isEnabled && hasSettings && (
                    <GlassButton size="sm" onClick={() => void openPluginConfig(p.name)}>
                      配置
                    </GlassButton>
                  )}
                  <Switch
                    label=""
                    checked={isEnabled}
                    onChange={(next) => void togglePlugin(p.name, next)}
                    size="md"
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function LogsSettingsTab() {
  const [settings, setSettings] = useState<LogSettings>({ enabled: true, level: 'info' });
  const [lines, setLines] = useState<string[]>([]);
  const [clearConfirm, setClearConfirm] = useState(false);

  const loadLogs = async () => {
    try {
      const [cfg, logLines] = await Promise.all([api.getLogSettings(), api.getLogs(150)]);
      setSettings(cfg);
      setLines(logLines);
    } catch (err) {
      setLines([`读取日志失败: ${err}`]);
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const updateLogCfg = async (enabled: boolean, level: string) => {
    try {
      const updated = await api.updateLogSettings(enabled, level);
      setSettings(updated);
      toast.success('已更新日志设置');
    } catch (err) {
      toast.error(`保存失败: ${err}`);
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div>
        <div className="hairline-row flex items-center justify-between gap-4 py-4">
          <span className="text-[14px] font-medium">启用运行日志</span>
          <Switch
            label=""
            checked={settings.enabled}
            onChange={(next) => void updateLogCfg(next, settings.level)}
            size="md"
          />
        </div>
        <div className="hairline-row flex items-center justify-between gap-4 py-4">
          <span className="text-[14px] font-medium">日志级别</span>
          <GlassSelect
            label=""
            className="w-40 gap-0 [&_label]:hidden"
            value={settings.level}
            onValueChange={(next) => {
              if (next) void updateLogCfg(settings.enabled, next);
            }}
            options={[
              { value: 'debug', label: '调试' },
              { value: 'info', label: '常规' },
              { value: 'warn', label: '警告' },
              { value: 'error', label: '错误' },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-[var(--ink-secondary)]">最近 150 条</span>
        <div className="flex items-center gap-2">
          <GlassButton size="sm" onClick={() => void loadLogs()}>
            刷新
          </GlassButton>
          <GlassButton
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lines.join('\n'));
                toast.success('已复制日志');
              } catch {
                toast.error('复制失败');
              }
            }}
          >
            复制
          </GlassButton>
          <GlassButton size="sm" onClick={() => void api.openLogsFolder()}>
            打开目录
          </GlassButton>
          <GlassButton size="sm" onClick={() => setClearConfirm(true)}>
            清空
          </GlassButton>
        </div>
      </div>

      <pre className="log-box h-64 overflow-y-auto rounded-[12px] p-4">
        {lines.length > 0 ? lines.join('\n') : '暂无日志'}
      </pre>

      <ConfirmDialog
        open={clearConfirm}
        title="清空日志"
        description="确定清空全部历史日志文件？"
        confirmLabel="清空"
        destructive
        onCancel={() => setClearConfirm(false)}
        onConfirm={async () => {
          setClearConfirm(false);
          try {
            await api.clearLogs();
            await loadLogs();
            toast.success('日志已清空');
          } catch (err) {
            toast.error(`清空失败: ${err}`);
          }
        }}
      />
    </div>
  );
}

export function AboutSettingsTab({ onOpenLogs }: { onOpenLogs: (tab: SettingsTab) => void }) {
  return (
    <div className="max-w-2xl">
      <div className="hairline-row flex items-center justify-between py-4">
        <span className="text-[14px] font-medium">网页盒子</span>
        <span className="font-mono text-[13px] text-[var(--ink-secondary)]">v1.0.3</span>
      </div>
      <div className="hairline-row flex items-center justify-between py-4">
        <span className="text-[14px] font-medium">配置与本地数据目录</span>
        <GlassButton size="sm" onClick={() => void api.openConfigFolder()}>
          打开配置目录
        </GlassButton>
      </div>
      <div className="hairline-row flex items-center justify-between py-4">
        <span className="text-[14px] font-medium">运行日志诊断</span>
        <GlassButton size="sm" onClick={() => onOpenLogs('logs')}>
          查看日志
        </GlassButton>
      </div>
    </div>
  );
}
