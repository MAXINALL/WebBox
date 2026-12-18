import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api } from '@/ipc';
import type { PluginInfo, PluginSettingField } from '@/types';
import { CompactSelect } from './CompactSelect';
import { BackGlyph } from './Icons';

interface WebBoxWindowApi {
  fs?: {
    read: (path: string) => Promise<string>;
    write: (path: string, content: string) => Promise<void>;
  };
  dashboard?: {
    slots?: Record<string, Array<{ pluginName: string }>> & {
      settings?: Array<{
        pluginName: string;
        getSchema?: () => PluginSettingField[];
        onSettingsChanged?: (values: Record<string, unknown>) => void;
      }>;
    };
  };
}

function getWebBoxGlobal(): WebBoxWindowApi | undefined {
  return (globalThis as unknown as { WebBox?: WebBoxWindowApi }).WebBox;
}

function clearPluginRegistrations(name: string) {
  const slots = getWebBoxGlobal()?.dashboard?.slots;
  if (slots) {
    for (const key of Object.keys(slots)) {
      const list = slots[key];
      if (Array.isArray(list)) {
        slots[key] = list.filter((entry) => entry?.pluginName !== name);
      }
    }
  }
  const win = globalThis as unknown as { WebBoxPlugins?: Record<string, unknown> };
  if (win.WebBoxPlugins && Object.prototype.hasOwnProperty.call(win.WebBoxPlugins, name)) {
    delete win.WebBoxPlugins[name];
  }
  const existingEl = document.querySelector(`script[data-plugin-name="${CSS.escape(name)}"]`);
  if (existingEl) {
    existingEl.remove();
  }
}

async function ensurePluginScriptLoaded(name: string, forceReload = false): Promise<boolean> {
  const win = globalThis as unknown as {
    createPluginSandbox?: (w: unknown, n: string) => unknown;
    WebBox?: unknown;
    WebBoxPlugins?: Record<string, unknown>;
  };
  if (forceReload) {
    clearPluginRegistrations(name);
  } else {
    if (win.WebBoxPlugins && Object.prototype.hasOwnProperty.call(win.WebBoxPlugins, name)) {
      return false;
    }
    const selector = `script[data-plugin-name="${CSS.escape(name)}"]`;
    if (document.querySelector(selector)) {
      return false;
    }
  }
  const jsCode = await api.getPluginScript(name);
  if (!jsCode || !win.createPluginSandbox || !win.WebBox) {
    return false;
  }
  const scriptEl = document.createElement('script');
  scriptEl.dataset.pluginName = name;
  const pluginJson = JSON.stringify(name);
  scriptEl.textContent = `(function(WebBox, exports) {\ntry {\n${jsCode}\n} catch (err) { console.error('[WebBox Plugin]', ${pluginJson}, err); }\n})(window.createPluginSandbox(window.WebBox, ${pluginJson}), (window.WebBoxPlugins = window.WebBoxPlugins || {})[${pluginJson}] = {});`;
  document.body.appendChild(scriptEl);
  return true;
}

export function PluginsSettingsTab({
  reloadNonce,
  onHeaderActionsChange,
  onPluginsChanged,
  onPluginSettingsChanged,
}: {
  reloadNonce: number;
  onHeaderActionsChange?: (actions: ReactNode) => void;
  onPluginsChanged: () => void;
  onPluginSettingsChanged: () => void;
}) {
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [disabled, setDisabled] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingPlugin, setEditingPlugin] = useState<string | null>(null);
  const [subpageDir, setSubpageDir] = useState<'forward' | 'backward' | 'fade'>('fade');
  const [pluginValues, setPluginValues] = useState<Record<string, unknown>>({});

  const loadSeqRef = useRef(0);
  const prevReloadNonceRef = useRef(reloadNonce);
  const pluginValuesRef = useRef<Record<string, unknown>>({});
  const pendingSaveRef = useRef<{ timer: number; flush: () => Promise<void> } | null>(null);
  const onPluginSettingsChangedRef = useRef(onPluginSettingsChanged);
  onPluginSettingsChangedRef.current = onPluginSettingsChanged;
  const onHeaderActionsChangeRef = useRef(onHeaderActionsChange);
  onHeaderActionsChangeRef.current = onHeaderActionsChange;

  const flushPendingSave = useCallback(async () => {
    const pending = pendingSaveRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingSaveRef.current = null;
    await pending.flush();
  }, []);

  const loadPlugins = useCallback(async (forceReload = false) => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const list = await api.listPlugins();
      if (seq !== loadSeqRef.current) return;
      setPlugins(list);

      let disabledList: string[] = [];
      try {
        const raw = await getWebBoxGlobal()?.fs?.read('_disabled_plugins.json');
        if (raw) disabledList = JSON.parse(raw);
      } catch {
        disabledList = [];
      }
      if (seq !== loadSeqRef.current) return;
      setDisabled(disabledList);

      let loadedAnyNew = false;
      for (const plugin of list) {
        if (disabledList.includes(plugin.name)) continue;
        try {
          const loaded = await ensurePluginScriptLoaded(plugin.name, forceReload);
          if (loaded) loadedAnyNew = true;
        } catch (err) {
          console.warn(`[SettingsPluginsTab] 动态加载插件 ${plugin.name} 失败:`, err);
        }
      }
      if (loadedAnyNew && seq === loadSeqRef.current) {
        onPluginSettingsChangedRef.current();
      }
    } catch (err) {
      if (seq === loadSeqRef.current) {
        toast.error(`读取插件列表失败: ${err}`);
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const nonceChanged = prevReloadNonceRef.current !== reloadNonce;
    prevReloadNonceRef.current = reloadNonce;
    void loadPlugins(nonceChanged);
  }, [loadPlugins, reloadNonce]);

  useEffect(() => {
    return () => {
      void flushPendingSave();
    };
  }, [flushPendingSave]);

  useEffect(() => {
    onHeaderActionsChangeRef.current?.(
      <GlassButtonGroup
        size="sm"
        material="tinted"
        aria-label="插件目录操作"
        className="bg-[var(--glass-elevated-bg)] text-[var(--ink-primary)]"
      >
        <GlassButtonGroupItem onClick={() => void loadPlugins()}>刷新</GlassButtonGroupItem>
        <GlassButtonGroupSeparator />
        <GlassButtonGroupItem
          onClick={() => {
            void api.openPluginsFolder().catch((err) => {
              toast.error(`打开插件目录失败: ${err}`);
            });
          }}
        >
          打开目录
        </GlassButtonGroupItem>
      </GlassButtonGroup>,
    );
    return () => {
      onHeaderActionsChangeRef.current?.(null);
    };
  }, [loadPlugins]);

  const togglePlugin = async (name: string, nextEnabled: boolean) => {
    const prevDisabled = disabled;
    const nextDisabled = nextEnabled
      ? disabled.filter((n) => n !== name)
      : disabled.includes(name)
        ? disabled
        : [...disabled, name];
    setDisabled(nextDisabled);
    try {
      const fsApi = getWebBoxGlobal()?.fs;
      if (!fsApi) {
        throw new Error('运行时文件桥接未就绪');
      }
      if (nextEnabled) {
        await ensurePluginScriptLoaded(name, false);
      }
      await fsApi.write('_disabled_plugins.json', JSON.stringify(nextDisabled, null, 2));
      onPluginsChanged();
    } catch (err) {
      setDisabled(prevDisabled);
      toast.error(`切换插件状态失败: ${err}`);
    }
  };

  const openPluginConfig = async (pluginName: string) => {
    await flushPendingSave();
    let saved: Record<string, unknown> = {};
    try {
      const raw = await getWebBoxGlobal()?.fs?.read(`_plugin_settings/${pluginName}.json`);
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = {};
    }
    pluginValuesRef.current = saved;
    setPluginValues(saved);
    setSubpageDir('forward');
    setEditingPlugin(pluginName);
  };

  const persistPluginValues = useCallback(
    async (pluginName: string, values: Record<string, unknown>) => {
      try {
        await getWebBoxGlobal()?.fs?.write(
          `_plugin_settings/${pluginName}.json`,
          JSON.stringify(values, null, 2),
        );
        const slot = getWebBoxGlobal()?.dashboard?.slots?.settings?.find(
          (s) => s.pluginName === pluginName,
        );
        slot?.onSettingsChanged?.(values);
        onPluginSettingsChangedRef.current();
      } catch (err) {
        toast.error(`保存插件配置失败: ${err}`);
      }
    },
    [],
  );

  const savePluginField = (pluginName: string, key: string, value: unknown, debounce: boolean) => {
    const next = { ...pluginValuesRef.current, [key]: value };
    pluginValuesRef.current = next;
    setPluginValues(next);

    if (pendingSaveRef.current) {
      window.clearTimeout(pendingSaveRef.current.timer);
      pendingSaveRef.current = null;
    }

    if (!debounce) {
      void persistPluginValues(pluginName, next);
      return;
    }

    const flush = () => persistPluginValues(pluginName, pluginValuesRef.current);
    const timer = window.setTimeout(() => {
      pendingSaveRef.current = null;
      void flush();
    }, 300);
    pendingSaveRef.current = { timer, flush };
  };

  if (editingPlugin) {
    const slot = getWebBoxGlobal()?.dashboard?.slots?.settings?.find(
      (s) => s.pluginName === editingPlugin,
    );
    const schema = slot?.getSchema?.() || [];
    const pluginMeta = plugins.find((p) => p.name === editingPlugin);

    return (
      <div
        key={`config-${editingPlugin}`}
        data-dir={subpageDir}
        className="view-stage flex max-w-2xl flex-col gap-4 pr-2"
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              void flushPendingSave();
              setSubpageDir('backward');
              setEditingPlugin(null);
            }}
            className="quiet-btn back-nav-btn"
          >
            <BackGlyph className="back-nav-glyph size-3.5" />
            <span>返回</span>
          </button>
          <span className="text-[14px] font-semibold">
            {pluginMeta?.displayName || editingPlugin}
          </span>
        </div>

        <div className="settings-surface overflow-hidden rounded-[18px]">
          {schema.length === 0 ? (
            <div className="px-5 py-6 text-[13px] text-[var(--ink-secondary)]">该插件没有可配置项</div>
          ) : (
            schema.map((field) => {
              const val = pluginValues[field.key] ?? field.default ?? '';
              return (
                <div
                  key={field.key}
                  className="settings-row flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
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
                      onChange={(next) => savePluginField(editingPlugin, field.key, next, false)}
                      size="sm"
                    />
                  ) : field.type === 'select' ? (
                    <CompactSelect
                      ariaLabel={field.label}
                      value={String(val)}
                      options={(field.options || []).map((opt) =>
                        typeof opt === 'object' ? opt : { label: String(opt), value: String(opt) },
                      )}
                      onValueChange={(next) => savePluginField(editingPlugin, field.key, next, false)}
                    />
                  ) : field.type === 'textarea' ? (
                    <textarea
                      rows={field.rows || 3}
                      value={String(val)}
                      placeholder={field.placeholder}
                      onChange={(e) => savePluginField(editingPlugin, field.key, e.target.value, true)}
                      className="native-textarea mt-1"
                    />
                  ) : field.type === 'button' ? (
                    <button
                      type="button"
                      onClick={() => field.onClick?.(pluginValuesRef.current)}
                      className="quiet-btn"
                    >
                      {field.buttonText || field.label}
                    </button>
                  ) : (
                    <input
                      type={field.type === 'number' ? 'number' : 'text'}
                      value={String(val)}
                      min={field.type === 'number' ? field.min : undefined}
                      max={field.type === 'number' ? field.max : undefined}
                      placeholder={field.placeholder}
                      onChange={(e) => {
                        if (field.type === 'number') {
                          const raw = e.target.value;
                          if (raw === '') {
                            savePluginField(editingPlugin, field.key, '', true);
                            return;
                          }
                          const parsed = Number(raw);
                          if (Number.isFinite(parsed)) {
                            savePluginField(editingPlugin, field.key, parsed, true);
                          }
                        } else {
                          savePluginField(editingPlugin, field.key, e.target.value, true);
                        }
                      }}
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
    <div
      key="plugins-list"
      data-dir={subpageDir}
      className="view-stage flex max-w-2xl flex-col gap-3 pr-2"
    >
      <div className="settings-surface overflow-hidden rounded-[18px]">
        {loading ? (
          <div className="px-5 py-6 text-[13px] text-[var(--ink-secondary)]">加载中...</div>
        ) : plugins.length === 0 ? (
          <div className="px-5 py-8 text-[13px] text-[var(--ink-secondary)]">暂无已安装插件</div>
        ) : (
          plugins.map((p) => {
            const isEnabled = !disabled.includes(p.name);
            const hasSettings = Boolean(
              getWebBoxGlobal()?.dashboard?.slots?.settings?.some((s) => s.pluginName === p.name),
            );
            return (
              <div
                key={p.name}
                className="settings-row flex items-center justify-between gap-4 px-5 py-3.5"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[14px] font-medium">
                      {p.displayName || p.name}
                    </span>
                    <span className="meta-pill shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums">
                      v{p.version || '1.0.0'}
                    </span>
                  </div>
                  <span className="line-clamp-1 text-[12.5px] text-[var(--ink-secondary)]">
                    {p.description || '扩展功能插件'}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  {isEnabled && hasSettings && (
                    <button
                      type="button"
                      onClick={() => void openPluginConfig(p.name)}
                      className="quiet-btn"
                    >
                      配置
                    </button>
                  )}
                  <Switch
                    label=""
                    checked={isEnabled}
                    onChange={(next) => void togglePlugin(p.name, next)}
                    size="sm"
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
      <span className="px-1 text-[12px] text-[var(--text-muted)]">将 .zip 压缩包拖入窗口即可安装</span>
    </div>
  );
}
