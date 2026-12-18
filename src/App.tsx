import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { GlassStyles, setGlassTempo } from '@/components/liquid-glass';
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import { api, isTauriRuntime } from '@/ipc';
import type { AppConfig, AppMeta, RunningInfo, SettingsTab } from '@/types';
import { runViewTransition, type NavDirection } from '@/utils/motion';
import { AppGrid } from './components/AppGrid';
import { AppSettingsDialog, ConflictDialog, ConfirmDialog, LanShareDialog } from './components/AppModals';
import { FolderGlyph } from './components/Icons';
import { DiagnosticsAboutTab, type DiagnosticsActions } from './components/SettingsDiagnosticsTabs';
import { GeneralSettingsTab } from './components/SettingsGeneralTabs';
import { PluginsSettingsTab } from './components/SettingsPluginsTab';
import { StorageSettingsTab } from './components/SettingsStorageTab';
import { SETTINGS_NAV, SETTINGS_TITLES, Sidebar } from './components/Sidebar';
import { WorkspaceHeader } from './components/WorkspaceHeader';
import { useAppImporter } from './hooks/useAppImporter';
import { useDashboardPlugins } from './hooks/useDashboardPlugins';

export default function App() {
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

  const [viewMode, setViewMode] = useState<'apps' | 'settings'>('apps');
  const [activeGroup, setActiveGroup] = useState<string>('全部');
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>('general');
  const [navDir, setNavDir] = useState<NavDirection>('fade');
  const [darkTheme, setDarkTheme] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [pluginReloadNonce, setPluginReloadNonce] = useState(0);

  const [editingApp, setEditingApp] = useState<AppMeta | null>(null);
  const [lanShareModal, setLanShareModal] = useState<{ app: AppMeta; url: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<AppMeta | null>(null);

  const viewModeRef = useRef(viewMode);
  const activeSettingsTabRef = useRef(activeSettingsTab);
  const appsRef = useRef(apps);
  const diagnosticsActionsRef = useRef<DiagnosticsActions | null>(null);

  useEffect(() => {
    viewModeRef.current = viewMode;
    activeSettingsTabRef.current = activeSettingsTab;
    appsRef.current = apps;
  }, [viewMode, activeSettingsTab, apps]);

  useEffect(() => {
    setGlassTempo('quick');
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkTheme) {
      root.setAttribute('data-theme', 'dark');
    } else {
      root.removeAttribute('data-theme');
    }
  }, [darkTheme]);

  const loadAssets = useCallback(async (appList: AppMeta[]) => {
    const entries = await Promise.all(
      appList.map(async (a) => {
        const [cover, icon] = await Promise.all([
          api.getAppCover(a.id).catch(() => null),
          api.getAppIcon(a.id).catch(() => null),
        ]);
        return { id: a.id, cover, icon };
      }),
    );
    const nextCovers: Record<string, string> = {};
    const nextIcons: Record<string, string> = {};
    for (const item of entries) {
      if (item.cover) nextCovers[item.id] = item.cover;
      if (item.icon) nextIcons[item.id] = item.icon;
    }
    setCovers(nextCovers);
    setIcons(nextIcons);
  }, []);

  const refreshData = useCallback(async () => {
    const [cfgRes, appsRes, runningRes] = await Promise.all([
      api.getGlobalConfig().catch(() => null),
      api.listApps().catch(() => []),
      api.getRunning().catch(() => []),
    ]);
    if (cfgRes) {
      setConfig(cfgRes);
      if (cfgRes.theme === 'dark' || cfgRes.theme === 'light') {
        setDarkTheme(cfgRes.theme === 'dark');
      }
    }
    setApps(appsRes);
    setRunningList(runningRes);
    await loadAssets(appsRes);
  }, [loadAssets]);

  useEffect(() => {
    void (async () => {
      try {
        const cfg = await api.getGlobalConfig();
        setConfig(cfg);
        setActiveGroup(cfg.default_category || '全部');
        setDarkTheme(cfg.theme === 'dark');
      } catch {
        setActiveGroup('全部');
      }
      const [appList, running] = await Promise.all([
        api.listApps().catch(() => []),
        api.getRunning().catch(() => []),
      ]);
      setApps(appList);
      setRunningList(running);
      await loadAssets(appList);
    })();
  }, [loadAssets]);

  const { dragHover, conflictState, addAppFromPath } = useAppImporter({
    appsRef,
    viewModeRef,
    activeSettingsTabRef,
    refreshData,
    setCovers,
  });

  const pluginState = useDashboardPlugins(apps);

  const runningMap = useMemo(() => {
    const map = new Map<string, RunningInfo>();
    runningList.forEach((r) => map.set(r.id, r));
    return map;
  }, [runningList]);

  const groupsList = useMemo(() => {
    const set = new Set<string>();
    config.custom_categories?.forEach((c) => c && set.add(c));
    apps.forEach((a) => {
      if (a.tags?.[0]) set.add(a.tags[0]);
    });
    const list = ['全部', ...Array.from(set).sort()];
    if (apps.some((a) => !a.tags || !a.tags[0])) list.push('未分类');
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

  const handleImportPicker = async () => {
    try {
      const folder = await api.pickFolder();
      if (folder) await addAppFromPath(folder);
    } catch (err) {
      toast.error(`导入失败: ${err}`);
    }
  };

  const handleLaunchApp = async (app: AppMeta) => {
    try {
      const res = await api.startApp(app.id);
      if (isTauriRuntime()) {
        await api.openAppWindow(app.id, res.url, app.name);
      } else {
        toast.success(`已打开「${app.name}」`);
      }
      setRunningList(await api.getRunning().catch(() => []));
    } catch (err) {
      toast.error(`打开失败: ${err}`);
    }
  };

  const handleTogglePin = async (app: AppMeta) => {
    try {
      await api.updateApp(app.id, { pinned: !app.pinned });
      await refreshData();
      toast.success(!app.pinned ? `已将「${app.name}」设为焦点` : '已取消焦点置顶');
    } catch (err) {
      toast.error(`操作失败: ${err}`);
    }
  };

  const handleToggleLanShare = async (app: AppMeta) => {
    try {
      const running = runningMap.get(app.id);
      if (running?.lan_shared && running.lan_url) {
        setLanShareModal({ app, url: running.lan_url });
        return;
      }
      const res = await api.startApp(app.id);
      await api.setAppLanShare(app.id, true);
      setRunningList(await api.getRunning().catch(() => []));
      setLanShareModal({ app, url: res.lan_url || res.url });
    } catch (err) {
      toast.error(`开启局域网共享失败: ${err}`);
    }
  };

  const handleOpenInBrowser = async (app: AppMeta) => {
    try {
      const res = await api.startApp(app.id);
      await api.openInBrowser(res.url);
      setRunningList(await api.getRunning().catch(() => []));
    } catch (err) {
      toast.error(`打开浏览器失败: ${err}`);
    }
  };

  const handleStopApp = async (app: AppMeta) => {
    try {
      await api.stopApp(app.id);
      setRunningList(await api.getRunning().catch(() => []));
      toast.success(`已停止「${app.name}」后台服务`);
    } catch (err) {
      toast.error(`停止失败: ${err}`);
    }
  };

  const handleReorderVisible = async (newFilteredIds: string[]) => {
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
      toast.error(`保存排序失败: ${err}`);
    }
  };

  const handleToggleTheme = async (nextDark: boolean) => {
    runViewTransition(() => {
      setDarkTheme(nextDark);
    }, 'theme-switch');
    try {
      await api.updateGlobalConfig({ theme: nextDark ? 'dark' : 'light' });
      setConfig((prev) => ({ ...prev, theme: nextDark ? 'dark' : 'light' }));
    } catch {
      // ignore
    }
  };

  const handleSelectGroup = (nextGroup: string) => {
    if (nextGroup === activeGroup) return;
    const prevIdx = groupsList.indexOf(activeGroup);
    const nextIdx = groupsList.indexOf(nextGroup);
    setNavDir(nextIdx > prevIdx ? 'down' : 'up');
    setActiveGroup(nextGroup);
  };

  const handleOpenSettings = () => {
    setNavDir('forward');
    setViewMode('settings');
  };

  const handleCloseSettings = () => {
    setNavDir('backward');
    setViewMode('apps');
  };

  const handleSelectSettingsTab = (nextTab: SettingsTab) => {
    if (nextTab === activeSettingsTab) return;
    const prevIdx = SETTINGS_NAV.findIndex((item) => item.id === activeSettingsTab);
    const nextIdx = SETTINGS_NAV.findIndex((item) => item.id === nextTab);
    setNavDir(nextIdx > prevIdx ? 'down' : 'up');
    setActiveSettingsTab(nextTab);
  };

  const handleHeaderDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!isTauriRuntime()) return;
    if ((e.target as HTMLElement).closest('button')) return;
    void getCurrentWindow().toggleMaximize().catch(() => {});
  };

  const stageKey = viewMode === 'apps' ? `apps:${activeGroup}` : `settings:${activeSettingsTab}`;
  const headerTitle = viewMode === 'apps' ? activeGroup : SETTINGS_TITLES[activeSettingsTab];

  return (
    <div className="desktop-shell relative flex h-dvh w-screen overflow-hidden">
      <GlassStyles />
      <GlassToaster side="bottom" align="end" />

      <Sidebar
        viewMode={viewMode}
        groupsList={groupsList}
        activeGroup={activeGroup}
        activeSettingsTab={activeSettingsTab}
        darkTheme={darkTheme}
        recommendations={pluginState.recommendations}
        sidebarItems={pluginState.sidebarItems}
        countInGroup={countInGroup}
        onSelectGroup={handleSelectGroup}
        onLaunchRecommendation={(name) => void api.launchAppByName(name)}
        onToggleTheme={() => void handleToggleTheme(!darkTheme)}
        onOpenSettings={handleOpenSettings}
        onCloseSettings={handleCloseSettings}
        onSelectSettingsTab={handleSelectSettingsTab}
      />

      <div className="flex min-w-0 flex-1 p-2.5 pl-0">
        <main className="workspace-pane relative flex h-full w-full flex-col overflow-hidden rounded-[20px]">
          <WorkspaceHeader
            viewMode={viewMode}
            title={headerTitle}
            titleKey={stageKey}
            navDir={navDir}
            activeSettingsTab={activeSettingsTab}
            onHeaderDoubleClick={handleHeaderDoubleClick}
            onImportPicker={() => void handleImportPicker()}
            onReloadPlugins={() => setPluginReloadNonce((n) => n + 1)}
            onOpenPluginsFolder={() => void api.openPluginsFolder()}
            onDiagnosticsRefresh={() => diagnosticsActionsRef.current?.refresh()}
            onDiagnosticsCopy={() => diagnosticsActionsRef.current?.copy()}
            onOpenLogsFolder={() => void api.openLogsFolder()}
            onDiagnosticsClear={() => diagnosticsActionsRef.current?.clear()}
          />

          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6 pt-4 pb-6">
            <div key={stageKey} data-dir={navDir} className="view-stage min-h-full">
              {viewMode === 'apps' ? (
                <AppGrid
                  apps={visibleApps}
                  covers={covers}
                  icons={icons}
                  pluginIcons={pluginState.pluginIconsByAppId}
                  badgesByAppName={pluginState.badgesByAppName}
                  widgetsByAppId={pluginState.widgetsByAppId}
                  activeModeByAppId={pluginState.activeModeByAppId}
                  activeNativeWidgetByAppId={pluginState.activeNativeWidgetByAppId}
                  activePluginCardByAppId={pluginState.activePluginCardByAppId}
                  runningMap={runningMap}
                  onLaunch={(app) => void handleLaunchApp(app)}
                  onImport={() => void handleImportPicker()}
                  onOpenSettings={(app) => setEditingApp(app)}
                  onTogglePin={(app) => void handleTogglePin(app)}
                  onToggleLanShare={(app) => void handleToggleLanShare(app)}
                  onOpenInBrowser={(app) => void handleOpenInBrowser(app)}
                  onStopApp={(app) => void handleStopApp(app)}
                  onRemoveApp={(app) => setRemoveTarget(app)}
                  onSetDisplayMode={(id, mode) => void pluginState.setAppDisplayMode(id, mode)}
                  onReorder={(ids) => void handleReorderVisible(ids)}
                />
              ) : activeSettingsTab === 'general' ? (
                <GeneralSettingsTab
                  config={config}
                  apps={apps}
                  darkTheme={darkTheme}
                  alwaysOnTop={alwaysOnTop}
                  onToggleTheme={(next) => void handleToggleTheme(next)}
                  onToggleAlwaysOnTop={async (next) => {
                    setAlwaysOnTop(next);
                    await api.setAlwaysOnTop(next).catch(() => {});
                  }}
                  onConfigUpdated={refreshData}
                />
              ) : activeSettingsTab === 'storage' ? (
                <StorageSettingsTab
                  config={config}
                  apps={apps}
                  runningMap={runningMap}
                  onConfigUpdated={refreshData}
                />
              ) : activeSettingsTab === 'plugins' ? (
                <PluginsSettingsTab
                  reloadNonce={pluginReloadNonce}
                  onPluginsChanged={() => {
                    pluginState.refreshPlugins();
                    void refreshData();
                  }}
                />
              ) : (
                <DiagnosticsAboutTab actionsRef={diagnosticsActionsRef} />
              )}
            </div>
          </div>
        </main>
      </div>

      {dragHover && (
        <div className="drop-scrim drop-scrim-enter fixed inset-0 z-50 flex flex-col items-center justify-center gap-3">
          <FolderGlyph className="size-9 text-[var(--ink-primary)] opacity-80" />
          <span className="text-[15px] font-semibold">
            {viewMode === 'settings' && activeSettingsTab === 'plugins'
              ? '松开安装插件'
              : '松开导入应用'}
          </span>
        </div>
      )}

      <AppSettingsDialog
        app={editingApp}
        coverUrl={editingApp ? covers[editingApp.id] : undefined}
        onClose={() => setEditingApp(null)}
        onSaved={refreshData}
        onCoverChanged={(id, nextUri) => {
          setCovers((prev) => {
            const next = { ...prev };
            if (nextUri) next[id] = nextUri;
            else delete next[id];
            return next;
          });
        }}
      />

      <LanShareDialog
        app={lanShareModal?.app || null}
        lanUrl={lanShareModal?.url || ''}
        onClose={() => setLanShareModal(null)}
        onStopShare={async (app) => {
          await api.setAppLanShare(app.id, false);
          setRunningList(await api.getRunning().catch(() => []));
          setLanShareModal(null);
          toast.success('已停止局域网共享');
        }}
      />

      <ConflictDialog
        pendingName={conflictState?.name || null}
        onResolve={(action) => conflictState?.resolve(action)}
      />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={removeTarget ? `移除「${removeTarget.name}」` : '移除应用'}
        description="将从桌面列表移除并清理导入副本，原文件夹不受影响。"
        confirmLabel="移除"
        destructive
        onCancel={() => setRemoveTarget(null)}
        onConfirm={async () => {
          if (!removeTarget) return;
          const target = removeTarget;
          setRemoveTarget(null);
          try {
            await api.removeApp(target.id);
            await refreshData();
            toast.success(`已移除「${target.name}」`);
          } catch (err) {
            toast.error(`移除失败: ${err}`);
          }
        }}
      />
    </div>
  );
}
