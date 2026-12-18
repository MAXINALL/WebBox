import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api, isTauriRuntime } from '@/ipc';
import type { AppConfig, AppMeta, RunningInfo } from '@/types';
import { runViewTransition } from '@/utils/motion';

export function useAppLibrary({
  activeGroup,
  setActiveGroup,
  onOpenLanShareModal,
}: {
  activeGroup: string;
  setActiveGroup: (group: string) => void;
  onOpenLanShareModal: (modal: { app: AppMeta; url: string } | null) => void;
}) {
  const [config, setConfig] = useState<AppConfig>({
    version: 1,
    apps: [],
    custom_categories: [],
    default_category: '全部',
    global_backup_dir: null,
    global_backup_enabled: false,
    theme: 'light',
  });
  const [apps, setApps] = useState<AppMeta[]>([]);
  const [runningList, setRunningList] = useState<RunningInfo[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [darkTheme, setDarkTheme] = useState(false);

  const appsRef = useRef(apps);
  const refreshSeqRef = useRef(0);
  const assetsSeqRef = useRef(0);
  const reorderSeqRef = useRef(0);
  const lastAssetIdsKeyRef = useRef('');

  useEffect(() => {
    appsRef.current = apps;
  }, [apps]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkTheme) {
      root.setAttribute('data-theme', 'dark');
    } else {
      root.removeAttribute('data-theme');
    }
  }, [darkTheme]);

  const loadAssets = useCallback(async (appList: AppMeta[]) => {
    const seq = ++assetsSeqRef.current;
    const entries = await Promise.all(
      appList.map(async (a) => {
        const [cover, icon] = await Promise.all([
          api.getAppCover(a.id).catch(() => null),
          api.getAppIcon(a.id).catch(() => null),
        ]);
        return { id: a.id, cover, icon };
      }),
    );
    if (seq !== assetsSeqRef.current) return;
    const nextCovers: Record<string, string> = {};
    const nextIcons: Record<string, string> = {};
    for (const item of entries) {
      if (item.cover) nextCovers[item.id] = item.cover;
      if (item.icon) nextIcons[item.id] = item.icon;
    }
    setCovers(nextCovers);
    setIcons(nextIcons);
    lastAssetIdsKeyRef.current = appList.map((a) => `${a.id}:${a.entry}`).join('|');
  }, []);

  const refreshRunning = useCallback(async () => {
    try {
      const list = await api.getRunning();
      setRunningList(list);
    } catch {
      // ignore transient running query errors
    }
  }, []);

  const refreshData = useCallback(
    async (options?: { reloadAssets?: boolean; applyDefaultCategory?: boolean }) => {
      const seq = ++refreshSeqRef.current;
      const [cfgResult, appsResult, runningResult] = await Promise.allSettled([
        api.getGlobalConfig(),
        api.listApps(),
        api.getRunning(),
      ]);
      if (seq !== refreshSeqRef.current) return;

      if (cfgResult.status === 'fulfilled') {
        const cfg = cfgResult.value;
        setConfig(cfg);
        if (options?.applyDefaultCategory) {
          setActiveGroup(cfg.default_category || '全部');
        }
        if (cfg.theme === 'dark' || cfg.theme === 'light') {
          setDarkTheme(cfg.theme === 'dark');
        }
      } else if (options?.applyDefaultCategory) {
        setActiveGroup('全部');
      }

      if (runningResult.status === 'fulfilled') {
        setRunningList(runningResult.value);
      }

      if (appsResult.status === 'fulfilled') {
        const nextApps = appsResult.value;
        setApps(nextApps);
        const idsKey = nextApps.map((a) => `${a.id}:${a.entry}`).join('|');
        const shouldReloadAssets =
          options?.reloadAssets !== undefined
            ? options.reloadAssets
            : idsKey !== lastAssetIdsKeyRef.current;
        if (shouldReloadAssets) {
          await loadAssets(nextApps);
        }
      } else {
        toast.error(`读取应用列表失败: ${appsResult.reason}`);
      }
    },
    [loadAssets, setActiveGroup],
  );

  useEffect(() => {
    void refreshData({ reloadAssets: true, applyDefaultCategory: true });
  }, [refreshData]);

  useEffect(() => {
    const onFocus = () => {
      void refreshRunning();
    };
    window.addEventListener('focus', onFocus);
    const unlisteners: Array<Promise<() => void>> = [];
    if (isTauriRuntime()) {
      unlisteners.push(listen('webbox://running-changed', () => void refreshRunning()));
    }
    return () => {
      window.removeEventListener('focus', onFocus);
      unlisteners.forEach((p) => {
        p.then((u) => u()).catch(() => {});
      });
    };
  }, [refreshRunning]);

  const runningMap = useMemo(() => {
    const map = new Map<string, RunningInfo>();
    runningList.forEach((r) => map.set(r.id, r));
    return map;
  }, [runningList]);

  const groupsList = useMemo(() => {
    const set = new Set<string>();
    config.custom_categories?.forEach((c) => c && set.add(c));
    apps.forEach((a) => {
      a.tags?.forEach((t) => {
        if (t) set.add(t);
      });
    });
    const list = ['全部', ...Array.from(set).sort()];
    if (apps.some((a) => !a.tags || a.tags.length === 0)) list.push('未分类');
    return list;
  }, [config.custom_categories, apps]);

  const countInGroup = useCallback(
    (group: string) => {
      if (group === '全部') return apps.length;
      if (group === '未分类') return apps.filter((a) => !a.tags || a.tags.length === 0).length;
      return apps.filter((a) => a.tags?.includes(group)).length;
    },
    [apps],
  );

  const visibleApps = useMemo(() => {
    if (!activeGroup || activeGroup === '全部') return apps;
    if (activeGroup === '未分类') return apps.filter((a) => !a.tags || a.tags.length === 0);
    return apps.filter((a) => a.tags?.includes(activeGroup));
  }, [apps, activeGroup]);

  const handleLaunchApp = async (app: AppMeta) => {
    try {
      const res = await api.startApp(app.id);
      if (isTauriRuntime()) {
        await api.openAppWindow(app.id, res.url, app.name);
      } else {
        toast.success(`已打开「${app.name}」`);
      }
      await refreshRunning();
    } catch (err) {
      toast.error(`打开失败: ${err}`);
    }
  };

  const handleTogglePin = async (app: AppMeta) => {
    try {
      await api.updateApp(app.id, { pinned: !app.pinned });
      await refreshData({ reloadAssets: false });
      toast.success(!app.pinned ? `已将「${app.name}」设为焦点` : '已取消焦点置顶');
    } catch (err) {
      toast.error(`操作失败: ${err}`);
    }
  };

  const handleToggleLanShare = async (app: AppMeta) => {
    try {
      const running = runningMap.get(app.id);
      if (running?.lan_shared) {
        if (running.lan_url) {
          onOpenLanShareModal({ app, url: running.lan_url });
          return;
        }
        toast.error('未检测到可用的局域网 IP 地址');
        return;
      }
      const res = await api.startApp(app.id);
      await api.setAppLanShare(app.id, true);
      const latestRunning = await api.getRunning();
      setRunningList(latestRunning);
      const lanUrl = latestRunning.find((r) => r.id === app.id)?.lan_url || res.lan_url;
      if (!lanUrl) {
        await api.setAppLanShare(app.id, false).catch(() => {});
        await refreshRunning();
        toast.error('未检测到可用的局域网 IP 地址');
        return;
      }
      onOpenLanShareModal({ app, url: lanUrl });
    } catch (err) {
      toast.error(`开启局域网共享失败: ${err}`);
    }
  };

  const handleOpenInBrowser = async (app: AppMeta) => {
    try {
      const res = await api.startApp(app.id);
      await api.openInBrowser(res.url);
      await refreshRunning();
    } catch (err) {
      toast.error(`打开浏览器失败: ${err}`);
    }
  };

  const handleStopApp = async (app: AppMeta) => {
    try {
      await api.stopApp(app.id);
      await refreshRunning();
      toast.success(`已停止「${app.name}」后台服务`);
    } catch (err) {
      toast.error(`停止失败: ${err}`);
    }
  };

  const handleReorderVisible = async (newFilteredIds: string[]) => {
    const seq = ++reorderSeqRef.current;
    const filteredSet = new Set(newFilteredIds);
    const iter = newFilteredIds[Symbol.iterator]();
    const reordered = apps.map((a) => {
      if (!filteredSet.has(a.id)) return a;
      const nextId = iter.next().value;
      return apps.find((item) => item.id === nextId) || a;
    });
    setApps(reordered);
    try {
      await api.reorderApps(reordered.map((a) => a.id));
    } catch (err) {
      if (seq === reorderSeqRef.current) {
        await refreshData({ reloadAssets: false });
      }
      toast.error(`保存排序失败: ${err}`);
    }
  };

  const handleToggleTheme = async (nextDark: boolean) => {
    const prevDark = darkTheme;
    runViewTransition(() => {
      setDarkTheme(nextDark);
    }, 'theme-switch');
    try {
      await api.updateGlobalConfig({ theme: nextDark ? 'dark' : 'light' });
      setConfig((prev) => ({ ...prev, theme: nextDark ? 'dark' : 'light' }));
    } catch (err) {
      setDarkTheme(prevDark);
      toast.error(`保存外观设置失败: ${err}`);
    }
  };

  return {
    config,
    apps,
    appsRef,
    covers,
    setCovers,
    icons,
    darkTheme,
    runningMap,
    groupsList,
    countInGroup,
    visibleApps,
    refreshData,
    refreshRunning,
    handleLaunchApp,
    handleTogglePin,
    handleToggleLanShare,
    handleOpenInBrowser,
    handleStopApp,
    handleReorderVisible,
    handleToggleTheme,
  };
}
