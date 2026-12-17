import { useEffect, useState } from 'react';
import {
  GlassButton,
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
            };
            if (win.createPluginSandbox && win.WebBox) {
              const scriptEl = document.createElement('script');
              scriptEl.dataset.pluginName = name;
              const pluginJson = JSON.stringify(name);
              scriptEl.textContent = `(function(WebBox, exports) {\n${jsCode}\n})(window.createPluginSandbox(window.WebBox, ${pluginJson}), (window.WebBoxPlugins = window.WebBoxPlugins || {})[${pluginJson}] = {});`;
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
      <div className="flex max-w-2xl flex-col gap-4 pr-2">
        <div className="flex items-center gap-3">
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-[var(--glass-elevated-bg)] text-[var(--ink-primary)]"
            icon={<BackGlyph />}
            iconPosition="start"
            onClick={() => setEditingPlugin(null)}
          >
            返回
          </GlassButton>
          <span className="text-[14px] font-semibold">{editingPlugin}</span>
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
                  className="settings-row flex flex-wrap items-center justify-between gap-3 px-5 py-4"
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
                      size="sm"
                    />
                  ) : field.type === 'select' ? (
                    <CompactSelect
                      ariaLabel={field.label}
                      value={String(val)}
                      options={(field.options || []).map((opt) =>
                        typeof opt === 'object' ? opt : { label: String(opt), value: String(opt) },
                      )}
                      onValueChange={(next) => void savePluginField(editingPlugin, field.key, next)}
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
    <div className="flex max-w-2xl flex-col gap-3.5 pr-2">
      <div className="flex items-center justify-between gap-3 px-0.5">
        <span className="text-[12.5px] text-[var(--ink-secondary)]">拖入 .zip 安装</span>
        <GlassButtonGroup
          size="sm"
          material="tinted"
          aria-label="插件目录操作"
          className="bg-[var(--glass-elevated-bg)] text-[var(--ink-primary)]"
        >
          <GlassButtonGroupItem onClick={() => void loadPlugins()}>刷新</GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem onClick={() => void api.openPluginsFolder()}>
            打开目录
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>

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
                    <GlassButton
                      size="sm"
                      material="tinted"
                      className="bg-[var(--glass-control-bg)] text-[var(--ink-primary)]"
                      onClick={() => void openPluginConfig(p.name)}
                    >
                      配置
                    </GlassButton>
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
    </div>
  );
}
