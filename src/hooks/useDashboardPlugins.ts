import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import type {
  PluginWidgetDescriptor,
  PluginWidgetRenderResult,
} from '@/components/PluginWidgetHost';
import { isTauriRuntime } from '@/ipc';
import type { AppMeta } from '@/types';

export interface AppWidgetOption {
  id: string;
  name: string;
}

export interface SidebarPluginItem {
  label: string;
  onClick?: () => void;
}

export interface RecommendationItem {
  appName: string;
  completed?: boolean;
  icon?: string;
}

interface CardPreviewRawEntry {
  id: string;
  name: string;
  mount?: PluginWidgetDescriptor['mount'];
  render?: PluginWidgetDescriptor['render'];
}

interface CardBadgeEntry {
  appId?: string;
  appName?: string;
  badge: string;
}

interface WebBoxDashboardApi {
  fs?: {
    read: (filename: string) => Promise<string>;
    write: (filename: string, content: string) => Promise<void>;
  };
  getIcon?: (name: string) => string | null | undefined;
  dashboard?: {
    slots?: {
      recommendations?: Array<{
        pluginName: string;
        getCards?: () => Promise<RecommendationItem[]>;
      }>;
      'card-badges'?: Array<{
        pluginName: string;
        getBadges?: () => Promise<CardBadgeEntry[]>;
      }>;
      'card-icons'?: Array<{
        pluginName: string;
        getIcon?: (
          appName: string,
          app?: { id: string; name: string },
        ) => Promise<string | null | undefined> | string | null | undefined;
      }>;
      'sidebar-items'?: Array<{
        pluginName: string;
        getItems?: () => Promise<SidebarPluginItem[]>;
      }>;
      'card-preview'?: Array<{
        pluginName: string;
        getPreviews?: (
          appName: string,
          app?: { id: string; name: string },
        ) => Promise<CardPreviewRawEntry[]>;
        getPreview?: (
          appName: string,
          app?: { id: string; name: string },
        ) => Promise<PluginWidgetRenderResult | null>;
      }>;
    };
  };
}

function getWebBoxApi(): WebBoxDashboardApi | undefined {
  return (globalThis as unknown as { WebBox?: WebBoxDashboardApi }).WebBox;
}

export interface DashboardPluginState {
  widgetsByAppId: Record<string, AppWidgetOption[]>;
  activeModeByAppId: Record<string, string>;
  activePluginWidgetByAppId: Record<string, PluginWidgetDescriptor>;
  badgesByAppId: Record<string, string>;
  pluginIconsByAppId: Record<string, string>;
  recommendations: RecommendationItem[];
  sidebarItems: SidebarPluginItem[];
  refreshTick: number;
  setAppDisplayMode: (appId: string, mode: string) => Promise<void>;
  refreshPlugins: () => void;
  triggerWidgetRefresh: () => void;
}

export function useDashboardPlugins(apps: AppMeta[]): DashboardPluginState {
  const [refreshTick, setRefreshTick] = useState(0);
  const [widgetsByAppId, setWidgetsByAppId] = useState<Record<string, AppWidgetOption[]>>({});
  const [activeModeByAppId, setActiveModeByAppId] = useState<Record<string, string>>({});
  const [activePluginWidgetByAppId, setActivePluginWidgetByAppId] = useState<
    Record<string, PluginWidgetDescriptor>
  >({});
  const [badgesByAppId, setBadgesByAppId] = useState<Record<string, string>>({});
  const [pluginIconsByAppId, setPluginIconsByAppId] = useState<Record<string, string>>({});
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [sidebarItems, setSidebarItems] = useState<SidebarPluginItem[]>([]);

  const previewSettingsRef = useRef<Record<string, string>>({});
  const appsRef = useRef(apps);
  appsRef.current = apps;
  const metaSeqRef = useRef(0);

  const refreshPlugins = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const readDisabledPlugins = useCallback(async (): Promise<string[]> => {
    const wb = getWebBoxApi();
    try {
      const raw = await wb?.fs?.read('_disabled_plugins.json');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      console.warn('[useDashboardPlugins] 读取 _disabled_plugins.json 失败:', err);
      return [];
    }
  }, []);

  const loadMetadataSlots = useCallback(
    async (targetApps: AppMeta[], disabledList: string[], isCurrent: () => boolean) => {
      const seq = ++metaSeqRef.current;
      const wb = getWebBoxApi();
      const slots = wb?.dashboard?.slots || {};
      const recSlots = (slots.recommendations || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );
      const badgeSlots = (slots['card-badges'] || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );
      const sidebarSlots = (slots['sidebar-items'] || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );

      const recs: RecommendationItem[] = [];
      const recIconMap = new Map<string, string>();
      for (const s of recSlots) {
        try {
          const cards = await s.getCards?.();
          if (Array.isArray(cards)) {
            for (const c of cards) {
              recs.push(c);
              if (c.appName && c.icon) recIconMap.set(c.appName, c.icon);
            }
          }
        } catch (err) {
          console.warn(`[useDashboardPlugins] 插件 ${s.pluginName} recommendations 失败:`, err);
        }
      }

      const rawById: Record<string, string> = {};
      const rawByName: Record<string, string> = {};
      for (const s of badgeSlots) {
        try {
          const list = await s.getBadges?.();
          if (Array.isArray(list)) {
            for (const item of list) {
              if (!item?.badge) continue;
              if (item.appId) rawById[item.appId] = item.badge;
              else if (item.appName) rawByName[item.appName] = item.badge;
            }
          }
        } catch (err) {
          console.warn(`[useDashboardPlugins] 插件 ${s.pluginName} card-badges 失败:`, err);
        }
      }

      const nextBadgesByAppId: Record<string, string> = {};
      for (const app of targetApps) {
        const badge = rawById[app.id] ?? rawByName[app.name];
        if (badge) nextBadgesByAppId[app.id] = badge;
      }

      const extraItems: SidebarPluginItem[] = [];
      for (const s of sidebarSlots) {
        try {
          const items = await s.getItems?.();
          if (Array.isArray(items)) extraItems.push(...items);
        } catch (err) {
          console.warn(`[useDashboardPlugins] 插件 ${s.pluginName} sidebar-items 失败:`, err);
        }
      }

      if (!isCurrent() || seq !== metaSeqRef.current) return recIconMap;
      setBadgesByAppId(nextBadgesByAppId);
      setRecommendations(recs.filter((r) => !r.completed));
      setSidebarItems(extraItems);
      return recIconMap;
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const wb = getWebBoxApi();

    const loadAll = async () => {
      const disabledList = await readDisabledPlugins();

      let savedPrefs: Record<string, string> = {};
      try {
        const rawPrefs = await wb?.fs?.read('native_widget_settings.json');
        if (rawPrefs) savedPrefs = JSON.parse(rawPrefs);
      } catch (err) {
        console.warn('[useDashboardPlugins] 读取 native_widget_settings.json 失败:', err);
        savedPrefs = {};
      }
      if (!active) return;

      const recIconMap = await loadMetadataSlots(apps, disabledList, () => active);
      if (!active) return;

      const slots = wb?.dashboard?.slots || {};
      const iconSlots = (slots['card-icons'] || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );
      const previewSlots = (slots['card-preview'] || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );

      const nextWidgets: Record<string, AppWidgetOption[]> = {};
      const nextModes: Record<string, string> = {};
      const nextPluginWidgets: Record<string, PluginWidgetDescriptor> = {};
      const nextIcons: Record<string, string> = {};

      await Promise.all(
        apps.map(async (app) => {
          const appArg = { id: app.id, name: app.name };
          let customIcon: string | null = null;
          for (const s of iconSlots) {
            try {
              const res = await s.getIcon?.(app.name, appArg);
              if (res) {
                customIcon = res;
                break;
              }
            } catch (err) {
              console.warn(`[useDashboardPlugins] 插件 ${s.pluginName} card-icons 失败:`, err);
            }
          }
          if (!customIcon && recIconMap.has(app.name)) {
            customIcon = recIconMap.get(app.name) || null;
          }
          if (customIcon) {
            const trimmed = customIcon.trim();
            if (trimmed.startsWith('<svg')) {
              nextIcons[app.id] = trimmed;
            } else if (typeof wb?.getIcon === 'function') {
              const svg = wb.getIcon(trimmed);
              if (svg) nextIcons[app.id] = svg;
            }
          }

          const options: AppWidgetOption[] = [];
          const descriptors = new Map<string, PluginWidgetDescriptor>();

          for (const slot of previewSlots) {
            try {
              if (typeof slot.getPreviews === 'function') {
                const previews = await slot.getPreviews(app.name, appArg);
                if (Array.isArray(previews)) {
                  for (const item of previews) {
                    if (
                      !item?.id ||
                      !item?.name ||
                      (typeof item.mount !== 'function' && typeof item.render !== 'function')
                    ) {
                      continue;
                    }
                    const optionId = `${slot.pluginName}:${item.id}`;
                    if (!options.some((o) => o.id === optionId)) {
                      options.push({ id: optionId, name: item.name });
                    }
                    descriptors.set(optionId, {
                      id: optionId,
                      name: item.name,
                      mount: item.mount,
                      render: item.render,
                    });
                  }
                }
              } else if (typeof slot.getPreview === 'function') {
                const legacy = await slot.getPreview(app.name, appArg);
                if (legacy && typeof legacy.html === 'string' && legacy.html.trim()) {
                  const optionId = `${slot.pluginName}:default`;
                  if (!options.some((o) => o.id === optionId)) {
                    options.push({ id: optionId, name: slot.pluginName });
                  }
                  descriptors.set(optionId, {
                    id: optionId,
                    name: slot.pluginName,
                    render: async () => slot.getPreview!(app.name, appArg),
                  });
                }
              }
            } catch (err) {
              console.warn(`[useDashboardPlugins] 插件 ${slot.pluginName} card-preview 失败:`, err);
            }
          }

          if (options.length > 0) {
            nextWidgets[app.id] = options;
            const preferred = savedPrefs[app.id];
            const mode =
              preferred === 'icon'
                ? 'icon'
                : preferred && options.some((o) => o.id === preferred)
                  ? preferred
                  : options[0].id;
            nextModes[app.id] = mode;

            const desc = descriptors.get(mode);
            if (desc) {
              nextPluginWidgets[app.id] = desc;
            }
          }
        }),
      );

      if (!active) return;
      previewSettingsRef.current = savedPrefs;
      setWidgetsByAppId(nextWidgets);
      setActiveModeByAppId(nextModes);
      setActivePluginWidgetByAppId(nextPluginWidgets);
      setPluginIconsByAppId(nextIcons);
    };

    void loadAll();
    return () => {
      active = false;
    };
  }, [apps, loadMetadataSlots, readDisabledPlugins, refreshTick]);

  const triggerWidgetRefresh = useCallback(() => {
    window.dispatchEvent(new CustomEvent('webbox:widget-refresh'));
    void (async () => {
      const disabledList = await readDisabledPlugins();
      await loadMetadataSlots(appsRef.current, disabledList, () => true);
    })();
  }, [loadMetadataSlots, readDisabledPlugins]);

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        triggerWidgetRefresh();
      }, 180);
    };

    const onVisibility = () => {
      if (!document.hidden) schedule();
    };
    window.addEventListener('focus', schedule);
    document.addEventListener('visibilitychange', onVisibility);

    const unlisteners: Array<Promise<() => void>> = [];
    if (isTauriRuntime()) {
      unlisteners.push(listen('webbox://dashboard-updated', schedule));
    }

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', schedule);
      document.removeEventListener('visibilitychange', onVisibility);
      unlisteners.forEach((p) => {
        p.then((u) => u()).catch(() => {});
      });
    };
  }, [triggerWidgetRefresh]);

  const setAppDisplayMode = useCallback(async (appId: string, mode: string) => {
    const next = { ...previewSettingsRef.current, [appId]: mode };
    previewSettingsRef.current = next;
    const wb = getWebBoxApi();
    try {
      await wb?.fs?.write('native_widget_settings.json', JSON.stringify(next, null, 2));
    } catch (err) {
      console.warn('[useDashboardPlugins] 保存 native_widget_settings.json 失败:', err);
    }
    setRefreshTick((t) => t + 1);
  }, []);

  return {
    widgetsByAppId,
    activeModeByAppId,
    activePluginWidgetByAppId,
    badgesByAppId,
    pluginIconsByAppId,
    recommendations,
    sidebarItems,
    refreshTick,
    setAppDisplayMode,
    refreshPlugins,
    triggerWidgetRefresh,
  };
}
