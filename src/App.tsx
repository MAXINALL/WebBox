import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { GlassButton, GlassStyles, setGlassTempo } from '@/components/liquid-glass';
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import { api, isTauriRuntime } from '@/ipc';
import type { AppConfig, AppMeta, RunningInfo, SettingsTab } from '@/types';
import { AppGrid } from './components/AppGrid';
import { AppSettingsDialog, ConflictDialog, ConfirmDialog, LanShareDialog } from './components/AppModals';
import { BackGlyph, BrandMark, FolderGlyph, MoonGlyph, PlusGlyph, SettingsGlyph, SunGlyph } from './components/Icons';
import {
  AboutSettingsTab,
  LogsSettingsTab,
  PluginsSettingsTab,
  StorageSettingsTab,
} from './components/SettingsAdvancedTabs';
import {
  BackupSettingsTab,
  CategoriesSettingsTab,
  GeneralSettingsTab,
} from './components/SettingsGeneralTabs';
import { WindowControls } from './components/WindowControls';

const SETTINGS_NAV: Array<{
  section: string;
  items: Array<{ id: SettingsTab; label: string }>;
}> = [
  {
    section: '偏好',
    items: [
      { id: 'general', label: '常规' },
      { id: 'categories', label: '分类' },
    ],
  },
  {
    section: '数据',
    items: [
      { id: 'backup', label: '备份' },
      { id: 'storage', label: '存储' },
    ],
  },
  {
    section: '扩展与诊断',
    items: [
      { id: 'plugins', label: '插件' },
      { id: 'logs', label: '日志' },
      { id: 'about', label: '关于' },
    ],
  },
];

const SETTINGS_TITLES: Record<SettingsTab, string> = {
  general: '常规',
  categories: '分类',
  backup: '备份',
  storage: '存储',
  plugins: '插件',
  logs: '日志',
  about: '关于',
};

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

  const [viewMode, setViewMode] = useState<'apps' | 'settings'>('apps');
  const [activeGroup, setActiveGroup] = useState<string>('全部');
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>('general');
  const [darkTheme, setDarkTheme] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [dragHover, setDragHover] = useState(false);

  const [editingApp, setEditingApp] = useState<AppMeta | null>(null);
  const [lanShareModal, setLanShareModal] = useState<{ app: AppMeta; url: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<AppMeta | null>(null);
  const [conflictState, setConflictState] = useState<{
    name: string;
    resolve: (action: 'overwrite' | 'rename' | 'cancel') => void;
  } | null>(null);

  const viewModeRef = useRef(viewMode);
  const activeSettingsTabRef = useRef(activeSettingsTab);
  const appsRef = useRef(apps);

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

  const loadCovers = useCallback(async (appList: AppMeta[]) => {
    const entries = await Promise.all(
      appList.map(async (a) => {
        try {
          const uri = await api.getAppCover(a.id);
          return [a.id, uri] as const;
        } catch {
          return [a.id, null] as const;
        }
      }),
    );
    const next: Record<string, string> = {};
    for (const [id, uri] of entries) {
      if (uri) next[id] = uri;
    }
    setCovers(next);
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
    await loadCovers(appsRes);
  }, [loadCovers]);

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
      await loadCovers(appList);
    })();
  }, [loadCovers]);

  const askConflict = (name: string): Promise<'overwrite' | 'rename' | 'cancel'> =>
    new Promise((resolve) => {
      setConflictState({
        name,
        resolve: (action) => {
          setConflictState(null);
          resolve(action);
        },
      });
    });

  const addAppFromPath = useCallback(
    async (path: string) => {
      try {
        const parts = path.split(/[/\\]/).filter(Boolean);
        const baseName = (parts.pop() || '网页应用').replace(/\.html?$/i, '');
        const existing = appsRef.current.find((a) => a.name.toLowerCase() === baseName.toLowerCase());

        if (existing) {
          const action = await askConflict(baseName);
          if (action === 'cancel') return;
          if (action === 'overwrite') {
            const entry = await api.detectEntry(path);
            const running = await api.getRunning();
            const wasRunning = running.some((r) => r.id === existing.id);
            if (wasRunning) {
              try {
                const win = await WebviewWindow.getByLabel(`app_win_${existing.id}`);
                if (win) await win.close();
              } catch {
                // ignore
              }
              await api.stopApp(existing.id).catch(() => {});
            }
            await api.updateApp(existing.id, { path, entry });
            if (wasRunning) {
              const res = await api.startApp(existing.id);
              await api.openAppWindow(existing.id, res.url, existing.name);
            }
            await refreshData();
            toast.success(`已覆盖更新「${existing.name}」`);
            return;
          }
          let newName = `${baseName}_新导入`;
          let counter = 1;
          while (appsRef.current.some((a) => a.name.toLowerCase() === newName.toLowerCase())) {
            newName = `${baseName}_新导入_${counter}`;
            counter += 1;
          }
          const entry = await api.detectEntry(path);
          await api.addApp(newName, path, entry);
          await refreshData();
          toast.success(`已添加「${newName}」`);
          return;
        }

        const entry = await api.detectEntry(path);
        await api.addApp(baseName, path, entry);
        await refreshData();
        toast.success(`已添加「${baseName}」`);
      } catch (err) {
        toast.error(`导入失败: ${err}`);
      }
    },
    [refreshData],
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const unlisteners: Array<Promise<() => void>> = [];
    unlisteners.push(listen('tauri://drag-enter', () => setDragHover(true)));
    unlisteners.push(listen('tauri://drag-leave', () => setDragHover(false)));
    unlisteners.push(
      listen<{ paths?: string[] }>('tauri://drag-drop', async (event) => {
        setDragHover(false);
        const paths = event.payload?.paths || [];
        const onPlugins = viewModeRef.current === 'settings' && activeSettingsTabRef.current === 'plugins';
        for (const p of paths) {
          if (p.toLowerCase().endsWith('.zip') && onPlugins) {
            try {
              await api.installPluginFromZip(p);
              toast.success('插件已安装');
            } catch (err) {
              toast.error(`安装插件失败: ${err}`);
            }
          } else {
            await addAppFromPath(p);
          }
        }
      }),
    );
    unlisteners.push(
      listen<string>('thumbnail-updated', async (event) => {
        if (!event.payload) return;
        const uri = await api.getAppCover(event.payload).catch(() => null);
        setCovers((prev) => {
          const next = { ...prev };
          if (uri) next[event.payload] = uri;
          else delete next[event.payload];
          return next;
        });
      }),
    );
    return () => {
      unlisteners.forEach((p) => {
        p.then((u) => u()).catch(() => {});
      });
    };
  }, [addAppFromPath]);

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
        toast.success(`已在窗口打开「${app.name}」`);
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
    setDarkTheme(nextDark);
    try {
      await api.updateGlobalConfig({ theme: nextDark ? 'dark' : 'light' });
      setConfig((prev) => ({ ...prev, theme: nextDark ? 'dark' : 'light' }));
    } catch {
      // ignore
    }
  };

  return (
    <div className="desktop-shell relative flex h-dvh w-screen overflow-hidden">
      <GlassStyles />
      <GlassToaster side="bottom" align="end" />

      {/* Left Quiet Mica Sidebar */}
      <aside className="flex w-[216px] shrink-0 flex-col justify-between px-3 py-4">
        {viewMode === 'apps' ? (
          <>
            <div className="flex flex-col gap-5">
              <div className="flex items-center gap-2.5 px-2.5 pt-0.5" data-tauri-drag-region>
                <div className="primary-action-pill flex size-7 items-center justify-center rounded-[8px]">
                  <BrandMark className="size-3.5" />
                </div>
                <span className="text-[14px] font-semibold tracking-tight" data-tauri-drag-region>
                  网页盒子
                </span>
              </div>

              <nav aria-label="应用分类" className="flex flex-col gap-0.5">
                {groupsList.map((group) => {
                  const selected = activeGroup === group;
                  return (
                    <button
                      key={group}
                      type="button"
                      onClick={() => setActiveGroup(group)}
                      className={`sidebar-nav-item flex h-8 w-full cursor-pointer items-center justify-between rounded-[8px] px-2.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                        selected ? 'is-active font-semibold' : ''
                      }`}
                    >
                      <span className="truncate">{group}</span>
                      <span className="text-[11.5px] tabular-nums opacity-60">
                        {countInGroup(group)}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => void handleToggleTheme(!darkTheme)}
                className="sidebar-nav-item flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
              >
                {darkTheme ? <SunGlyph className="size-4" /> : <MoonGlyph className="size-4" />}
                <span>{darkTheme ? '浅色外观' : '深色外观'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('settings')}
                className="sidebar-nav-item flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
              >
                <SettingsGlyph className="size-4" />
                <span>设置</span>
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-4">
            <button
              type="button"
              onClick={() => setViewMode('apps')}
              className="sidebar-nav-item flex h-8 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 text-[13px] font-medium"
            >
              <BackGlyph className="size-4" />
              <span>返回</span>
            </button>

            {SETTINGS_NAV.map((group) => (
              <div key={group.section} className="flex flex-col gap-0.5">
                <div className="sidebar-section-label px-2.5 pb-1 text-[11px] font-medium">
                  {group.section}
                </div>
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSettingsTab(item.id)}
                    className={`sidebar-nav-item flex h-8 w-full cursor-pointer items-center rounded-[8px] px-2.5 text-[13px] font-medium ${
                      activeSettingsTab === item.id ? 'is-active font-semibold' : ''
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </aside>

      {/* Right Elevated Inset Main Pane */}
      <div className="flex min-w-0 flex-1 p-2 pl-0">
        <main className="inset-pane flex h-full w-full flex-col overflow-hidden rounded-[14px] border">
          <header className="pane-header flex h-13 shrink-0 items-center justify-between border-b px-6">
            <div className="flex items-center gap-2" data-tauri-drag-region>
              <h1 className="text-[15px] font-semibold tracking-tight" data-tauri-drag-region>
                {viewMode === 'apps' ? activeGroup : SETTINGS_TITLES[activeSettingsTab]}
              </h1>
            </div>

            <div className="min-w-8 flex-1 self-stretch" data-tauri-drag-region />

            <div className="flex items-center gap-1">
              {viewMode === 'apps' && (
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="primary-action-pill"
                  icon={<PlusGlyph />}
                  iconPosition="start"
                  onClick={() => void handleImportPicker()}
                >
                  添加
                </GlassButton>
              )}
              <WindowControls />
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {viewMode === 'apps' ? (
              <AppGrid
                apps={visibleApps}
                covers={covers}
                runningMap={runningMap}
                onLaunch={(app) => void handleLaunchApp(app)}
                onImport={() => void handleImportPicker()}
                onOpenSettings={(app) => setEditingApp(app)}
                onTogglePin={(app) => void handleTogglePin(app)}
                onToggleLanShare={(app) => void handleToggleLanShare(app)}
                onOpenInBrowser={(app) => void handleOpenInBrowser(app)}
                onStopApp={(app) => void handleStopApp(app)}
                onRemoveApp={(app) => setRemoveTarget(app)}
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
            ) : activeSettingsTab === 'categories' ? (
              <CategoriesSettingsTab config={config} apps={apps} onConfigUpdated={refreshData} />
            ) : activeSettingsTab === 'backup' ? (
              <BackupSettingsTab config={config} onConfigUpdated={refreshData} />
            ) : activeSettingsTab === 'storage' ? (
              <StorageSettingsTab apps={apps} runningMap={runningMap} />
            ) : activeSettingsTab === 'plugins' ? (
              <PluginsSettingsTab onPluginsChanged={() => void refreshData()} />
            ) : activeSettingsTab === 'logs' ? (
              <LogsSettingsTab />
            ) : (
              <AboutSettingsTab onOpenLogs={(tab) => setActiveSettingsTab(tab)} />
            )}
          </div>
        </main>
      </div>

      {/* File Drop Overlay */}
      {dragHover && (
        <div className="drop-scrim fixed inset-0 z-50 flex flex-col items-center justify-center gap-3">
          <div className="icon-well flex size-14 items-center justify-center rounded-[16px] border">
            <FolderGlyph className="size-6" />
          </div>
          <span className="text-[15px] font-semibold">
            {viewMode === 'settings' && activeSettingsTab === 'plugins'
              ? '松开安装插件'
              : '松开导入应用'}
          </span>
        </div>
      )}

      {/* Dialogs */}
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
