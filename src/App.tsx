import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { GlassButton, GlassStyles, setGlassTempo } from '@/components/liquid-glass';
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import { api, isTauriRuntime } from '@/ipc';
import type { AppMeta, SettingsTab } from '@/types';
import type { NavDirection } from '@/utils/motion';
import { AppGrid } from './components/AppGrid';
import { AppSettingsDialog, ConflictDialog, ConfirmDialog, LanShareDialog } from './components/AppModals';
import { FolderGlyph, PlusGlyph } from './components/Icons';
import { DiagnosticsAboutTab } from './components/SettingsDiagnosticsTabs';
import { GeneralSettingsTab } from './components/SettingsGeneralTabs';
import { PluginsSettingsTab } from './components/SettingsPluginsTab';
import { StorageSettingsTab } from './components/SettingsStorageTab';
import { SETTINGS_NAV, SETTINGS_TITLES, Sidebar } from './components/Sidebar';
import { WorkspaceHeader } from './components/WorkspaceHeader';
import { useAppImporter } from './hooks/useAppImporter';
import { useAppLibrary } from './hooks/useAppLibrary';
import { useDashboardPlugins } from './hooks/useDashboardPlugins';

export default function App() {
  const [viewMode, setViewMode] = useState<'apps' | 'settings'>('apps');
  const [activeGroup, setActiveGroup] = useState<string>('全部');
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>('general');
  const [navDir, setNavDir] = useState<NavDirection>('fade');
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [pluginReloadNonce, setPluginReloadNonce] = useState(0);
  const [settingsHeaderActions, setSettingsHeaderActions] = useState<ReactNode>(null);

  const [editingApp, setEditingApp] = useState<AppMeta | null>(null);
  const [lanShareModal, setLanShareModal] = useState<{ app: AppMeta; url: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<AppMeta | null>(null);

  const viewModeRef = useRef(viewMode);
  const activeSettingsTabRef = useRef(activeSettingsTab);

  useEffect(() => {
    viewModeRef.current = viewMode;
    activeSettingsTabRef.current = activeSettingsTab;
  }, [viewMode, activeSettingsTab]);

  useEffect(() => {
    setGlassTempo('quick');
  }, []);

  const library = useAppLibrary({
    activeGroup,
    setActiveGroup,
    onOpenLanShareModal: setLanShareModal,
  });

  const pluginState = useDashboardPlugins(library.apps);

  const handlePluginInstalled = useCallback(() => {
    setPluginReloadNonce((n) => n + 1);
    pluginState.refreshPlugins();
  }, [pluginState]);

  const { dragHover, conflictState, addAppFromPath } = useAppImporter({
    appsRef: library.appsRef,
    viewModeRef,
    activeSettingsTabRef,
    refreshData: () => library.refreshData({ reloadAssets: true }),
    setCovers: library.setCovers,
    onPluginInstalled: handlePluginInstalled,
  });

  const handleImportPicker = useCallback(async () => {
    try {
      const folder = await api.pickFolder();
      if (folder) await addAppFromPath(folder);
    } catch (err) {
      toast.error(`导入失败: ${err}`);
    }
  }, [addAppFromPath]);

  const handleSelectGroup = (nextGroup: string) => {
    if (nextGroup === activeGroup) return;
    const prevIdx = library.groupsList.indexOf(activeGroup);
    const nextIdx = library.groupsList.indexOf(nextGroup);
    setNavDir(nextIdx > prevIdx ? 'down' : 'up');
    setActiveGroup(nextGroup);
  };

  const handleOpenSettings = () => {
    setNavDir('forward');
    setViewMode('settings');
  };

  const handleCloseSettings = () => {
    setNavDir('backward');
    setSettingsHeaderActions(null);
    setViewMode('apps');
  };

  const handleSelectSettingsTab = (nextTab: SettingsTab) => {
    if (nextTab === activeSettingsTab) return;
    const prevIdx = SETTINGS_NAV.findIndex((item) => item.id === activeSettingsTab);
    const nextIdx = SETTINGS_NAV.findIndex((item) => item.id === nextTab);
    setNavDir(nextIdx > prevIdx ? 'down' : 'up');
    setSettingsHeaderActions(null);
    setActiveSettingsTab(nextTab);
  };

  const handleHeaderDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!isTauriRuntime()) return;
    if ((e.target as HTMLElement).closest('button')) return;
    void getCurrentWindow().toggleMaximize().catch(() => {});
  };

  const stageKey = viewMode === 'apps' ? `apps:${activeGroup}` : `settings:${activeSettingsTab}`;
  const headerTitle = viewMode === 'apps' ? activeGroup : SETTINGS_TITLES[activeSettingsTab];
  const headerActionKey = viewMode === 'apps' ? 'apps' : `settings:${activeSettingsTab}`;
  const headerActions = useMemo(
    () =>
      viewMode === 'apps' ? (
        <GlassButton
          size="sm"
          material="tinted"
          className="bg-[var(--accent-bg)] text-[var(--accent-fg)]"
          icon={<PlusGlyph />}
          iconPosition="start"
          onClick={() => void handleImportPicker()}
        >
          添加
        </GlassButton>
      ) : (
        settingsHeaderActions
      ),
    [handleImportPicker, settingsHeaderActions, viewMode],
  );

  return (
    <div className="desktop-shell relative flex h-dvh w-screen overflow-hidden">
      <GlassStyles />
      <GlassToaster side="bottom" align="end" />

      <Sidebar
        viewMode={viewMode}
        groupsList={library.groupsList}
        activeGroup={activeGroup}
        activeSettingsTab={activeSettingsTab}
        darkTheme={library.darkTheme}
        recommendations={pluginState.recommendations}
        sidebarItems={pluginState.sidebarItems}
        countInGroup={library.countInGroup}
        onSelectGroup={handleSelectGroup}
        onLaunchRecommendation={(name) => {
          void api.launchAppByName(name).catch((err) => {
            toast.error(`启动失败: ${err}`);
          });
        }}
        onToggleTheme={() => void library.handleToggleTheme(!library.darkTheme)}
        onOpenSettings={handleOpenSettings}
        onCloseSettings={handleCloseSettings}
        onSelectSettingsTab={handleSelectSettingsTab}
      />

      <div className="flex min-w-0 flex-1 p-2.5 pl-0">
        <main className="workspace-pane relative flex h-full w-full flex-col overflow-hidden rounded-[20px]">
          <WorkspaceHeader
            title={headerTitle}
            titleKey={stageKey}
            actionKey={headerActionKey}
            navDir={navDir}
            actions={headerActions}
            onHeaderDoubleClick={handleHeaderDoubleClick}
          />

          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6 pt-4 pb-6">
            <div key={stageKey} data-dir={navDir} className="view-stage min-h-full">
              {viewMode === 'apps' ? (
                <AppGrid
                  apps={library.visibleApps}
                  covers={library.covers}
                  icons={library.icons}
                  pluginIcons={pluginState.pluginIconsByAppId}
                  badgesByAppId={pluginState.badgesByAppId}
                  widgetsByAppId={pluginState.widgetsByAppId}
                  activeModeByAppId={pluginState.activeModeByAppId}
                  activePluginWidgetByAppId={pluginState.activePluginWidgetByAppId}
                  pluginRefreshKey={pluginState.refreshTick}
                  runningMap={library.runningMap}
                  onLaunch={(app) => void library.handleLaunchApp(app)}
                  onImport={() => void handleImportPicker()}
                  onOpenSettings={(app) => setEditingApp(app)}
                  onTogglePin={(app) => void library.handleTogglePin(app)}
                  onToggleLanShare={(app) => void library.handleToggleLanShare(app)}
                  onOpenInBrowser={(app) => void library.handleOpenInBrowser(app)}
                  onStopApp={(app) => void library.handleStopApp(app)}
                  onRemoveApp={(app) => setRemoveTarget(app)}
                  onSetDisplayMode={(id, mode) => void pluginState.setAppDisplayMode(id, mode)}
                  onRequestWidgetRefresh={pluginState.triggerWidgetRefresh}
                  onReorder={(ids) => void library.handleReorderVisible(ids)}
                />
              ) : activeSettingsTab === 'general' ? (
                <GeneralSettingsTab
                  config={library.config}
                  apps={library.apps}
                  darkTheme={library.darkTheme}
                  alwaysOnTop={alwaysOnTop}
                  onToggleTheme={(next) => void library.handleToggleTheme(next)}
                  onToggleAlwaysOnTop={async (next) => {
                    const prev = alwaysOnTop;
                    setAlwaysOnTop(next);
                    try {
                      await api.setAlwaysOnTop(next);
                    } catch (err) {
                      setAlwaysOnTop(prev);
                      toast.error(`设置窗口置顶失败: ${err}`);
                    }
                  }}
                  onConfigUpdated={() => library.refreshData({ reloadAssets: false })}
                />
              ) : activeSettingsTab === 'storage' ? (
                <StorageSettingsTab
                  config={library.config}
                  apps={library.apps}
                  runningMap={library.runningMap}
                  onConfigUpdated={() => library.refreshData({ reloadAssets: false })}
                />
              ) : activeSettingsTab === 'plugins' ? (
                <PluginsSettingsTab
                  reloadNonce={pluginReloadNonce}
                  onHeaderActionsChange={setSettingsHeaderActions}
                  onPluginsChanged={() => {
                    pluginState.refreshPlugins();
                    void library.refreshData({ reloadAssets: false });
                  }}
                  onPluginSettingsChanged={() => {
                    pluginState.refreshPlugins();
                  }}
                />
              ) : (
                <DiagnosticsAboutTab onHeaderActionsChange={setSettingsHeaderActions} />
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
        coverUrl={editingApp ? library.covers[editingApp.id] : undefined}
        onClose={() => setEditingApp(null)}
        onSaved={() => library.refreshData({ reloadAssets: true })}
        onCoverChanged={(id, nextUri) => {
          library.setCovers((prev) => {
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
          try {
            await api.setAppLanShare(app.id, false);
            await library.refreshRunning();
            setLanShareModal(null);
            toast.success('已停止局域网共享');
          } catch (err) {
            toast.error(`停止共享失败: ${err}`);
          }
        }}
      />

      <ConflictDialog
        pendingKey={conflictState?.id ?? null}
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
            await library.refreshData({ reloadAssets: true });
            toast.success(`已移除「${target.name}」`);
          } catch (err) {
            toast.error(`移除失败: ${err}`);
          }
        }}
      />
    </div>
  );
}
