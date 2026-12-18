import { useCallback, useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { detectNativeWidgetKind, type NativeWidgetKind } from '@/components/NativeWidgets';
import { isPluginCardData, type PluginCardData } from '@/components/PluginCardWidget';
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
        getBadges?: () => Promise<Array<{ appName: string; badge: string }>>;
      }>;
      'card-icons'?: Array<{
        pluginName: string;
        getIcon?: (appName: string) => Promise<string | null | undefined> | string | null | undefined;
      }>;
      'sidebar-items'?: Array<{
        pluginName: string;
        getItems?: () => Promise<SidebarPluginItem[]>;
      }>;
      'card-preview'?: Array<{
        pluginName: string;
        getPreviews?: (appName: string) => Promise<
          Array<{
            id: string;
            name: string;
            render?: () => Promise<unknown>;
          }>
        >;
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
  activeNativeWidgetByAppId: Record<string, NativeWidgetKind>;
  activePluginCardByAppId: Record<string, PluginCardData>;
  badgesByAppName: Record<string, string>;
  pluginIconsByAppId: Record<string, string>;
  recommendations: RecommendationItem[];
  sidebarItems: SidebarPluginItem[];
  setAppDisplayMode: (appId: string, mode: string) => Promise<void>;
  refreshPlugins: () => void;
}

export function useDashboardPlugins(apps: AppMeta[]): DashboardPluginState {
  const [refreshTick, setRefreshTick] = useState(0);
  const [previewSettings, setPreviewSettings] = useState<Record<string, string>>({});
  const [widgetsByAppId, setWidgetsByAppId] = useState<Record<string, AppWidgetOption[]>>({});
  const [activeModeByAppId, setActiveModeByAppId] = useState<Record<string, string>>({});
  const [activeNativeWidgetByAppId, setActiveNativeWidgetByAppId] = useState<
    Record<string, NativeWidgetKind>
  >({});
  const [activePluginCardByAppId, setActivePluginCardByAppId] = useState<
    Record<string, PluginCardData>
  >({});
  const [badgesByAppName, setBadgesByAppName] = useState<Record<string, string>>({});
  const [pluginIconsByAppId, setPluginIconsByAppId] = useState<Record<string, string>>({});
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [sidebarItems, setSidebarItems] = useState<SidebarPluginItem[]>([]);

  const refreshPlugins = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const wb = getWebBoxApi();

    const loadAll = async () => {
      let disabledList: string[] = [];
      try {
        const raw = await wb?.fs?.read('_disabled_plugins.json');
        if (raw) disabledList = JSON.parse(raw);
      } catch {
        disabledList = [];
      }

      let savedPrefs: Record<string, string> = {};
      try {
        const rawPrefs = await wb?.fs?.read('native_widget_settings.json');
        if (rawPrefs) savedPrefs = JSON.parse(rawPrefs);
      } catch {
        savedPrefs = {};
      }

      const slots = wb?.dashboard?.slots || {};
      const recSlots = (slots.recommendations || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );
      const badgeSlots = (slots['card-badges'] || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );
      const iconSlots = (slots['card-icons'] || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );
      const sidebarSlots = (slots['sidebar-items'] || []).filter(
        (s) => !disabledList.includes(s.pluginName),
      );
      const previewSlots = (slots['card-preview'] || []).filter(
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
        } catch {
          // ignore failing plugin slot
        }
      }

      const badgesMap: Record<string, string> = {};
      for (const s of badgeSlots) {
        try {
          const list = await s.getBadges?.();
          if (Array.isArray(list)) {
            for (const item of list) {
              if (item?.appName && item.badge) {
                badgesMap[item.appName] = item.badge;
              }
            }
          }
        } catch {
          // ignore
        }
      }

      const extraItems: SidebarPluginItem[] = [];
      for (const s of sidebarSlots) {
        try {
          const items = await s.getItems?.();
          if (Array.isArray(items)) extraItems.push(...items);
        } catch {
          // ignore
        }
      }

      const nextWidgets: Record<string, AppWidgetOption[]> = {};
      const nextModes: Record<string, string> = {};
      const nextNativeWidgets: Record<string, NativeWidgetKind> = {};
      const nextPluginCards: Record<string, PluginCardData> = {};
      const nextIcons: Record<string, string> = {};

      await Promise.all(
        apps.map(async (app) => {
          let customIcon: string | null = null;
          for (const s of iconSlots) {
            try {
              const res = await s.getIcon?.(app.name);
              if (res) {
                customIcon = res;
                break;
              }
            } catch {
              // ignore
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
          const pluginRenderers = new Map<string, () => Promise<unknown>>();

          const nativeKind = detectNativeWidgetKind(app.name);
          const pluginEnabled =
            (nativeKind === 'media' && !disabledList.includes('music-widgets')) ||
            (nativeKind === 'clock' && !disabledList.includes('clock-widgets'));

          if (nativeKind && pluginEnabled) {
            const label = nativeKind === 'media' ? '媒体控制小组件' : '实时时钟小组件';
            options.push({ id: nativeKind, name: label });
          }

          for (const slot of previewSlots) {
            try {
              const previews = await slot.getPreviews?.(app.name);
              if (!Array.isArray(previews)) continue;
              for (const item of previews) {
                if (!item?.id || !item?.name || typeof item.render !== 'function') continue;
                const optionId = `${slot.pluginName}:${item.id}`;
                if (!options.some((o) => o.id === optionId)) {
                  options.push({ id: optionId, name: item.name });
                }
                pluginRenderers.set(optionId, item.render);
              }
            } catch {
              // ignore failing preview slot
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

            if (mode === 'media' || mode === 'clock') {
              nextNativeWidgets[app.id] = mode;
            } else if (pluginRenderers.has(mode)) {
              try {
                const res = await pluginRenderers.get(mode)?.();
                if (isPluginCardData(res)) {
                  nextPluginCards[app.id] = res;
                }
              } catch {
                // ignore failing plugin preview render
              }
            }
          }
        }),
      );

      if (!active) return;
      setPreviewSettings(savedPrefs);
      setWidgetsByAppId(nextWidgets);
      setActiveModeByAppId(nextModes);
      setActiveNativeWidgetByAppId(nextNativeWidgets);
      setActivePluginCardByAppId(nextPluginCards);
      setBadgesByAppName(badgesMap);
      setPluginIconsByAppId(nextIcons);
      setRecommendations(recs.filter((r) => !r.completed));
      setSidebarItems(extraItems);
    };

    void loadAll();
    return () => {
      active = false;
    };
  }, [apps, refreshTick]);

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setRefreshTick((t) => t + 1), 200);
    };

    const onVisibility = () => {
      if (!document.hidden) schedule();
    };
    window.addEventListener('focus', schedule);
    document.addEventListener('visibilitychange', onVisibility);

    const unlisteners: Array<Promise<() => void>> = [];
    if (isTauriRuntime()) {
      unlisteners.push(listen('webbox://dashboard-updated', schedule));
      unlisteners.push(listen('shared-data-updated', schedule));
    }

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', schedule);
      document.removeEventListener('visibilitychange', onVisibility);
      unlisteners.forEach((p) => {
        p.then((u) => u()).catch(() => {});
      });
    };
  }, []);

  const setAppDisplayMode = useCallback(
    async (appId: string, mode: string) => {
      const next = { ...previewSettings, [appId]: mode };
      setPreviewSettings(next);
      const wb = getWebBoxApi();
      try {
        await wb?.fs?.write('native_widget_settings.json', JSON.stringify(next, null, 2));
      } catch {
        // ignore persistence error
      }
      setRefreshTick((t) => t + 1);
    },
    [previewSettings],
  );

  return {
    widgetsByAppId,
    activeModeByAppId,
    activeNativeWidgetByAppId,
    activePluginCardByAppId,
    badgesByAppName,
    pluginIconsByAppId,
    recommendations,
    sidebarItems,
    setAppDisplayMode,
    refreshPlugins,
  };
}
