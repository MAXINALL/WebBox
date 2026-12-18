import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { GlassButton } from '@/components/liquid-glass';
import type { AppWidgetOption } from '@/hooks/useDashboardPlugins';
import { useFlipGrid } from '@/hooks/useFlipGrid';
import { usePointerDragSort } from '@/hooks/usePointerDragSort';
import type { AppMeta, RunningInfo } from '@/types';
import { CardContextMenu, type ContextMenuState } from './CardContextMenu';
import { AppEmblem, DotsGlyph, FolderGlyph, PlusGlyph } from './Icons';
import { PluginWidgetHost, type PluginWidgetDescriptor } from './PluginWidgetHost';

interface AppGridProps {
  apps: AppMeta[];
  covers: Record<string, string>;
  icons: Record<string, string>;
  pluginIcons: Record<string, string>;
  badgesByAppId: Record<string, string>;
  widgetsByAppId: Record<string, AppWidgetOption[]>;
  activeModeByAppId: Record<string, string>;
  activePluginWidgetByAppId: Record<string, PluginWidgetDescriptor>;
  pluginRefreshKey: number;
  runningMap: Map<string, RunningInfo>;
  onLaunch: (app: AppMeta) => void;
  onImport: () => void;
  onOpenSettings: (app: AppMeta) => void;
  onTogglePin: (app: AppMeta) => void;
  onToggleLanShare: (app: AppMeta) => void;
  onOpenInBrowser: (app: AppMeta) => void;
  onStopApp: (app: AppMeta) => void;
  onRemoveApp: (app: AppMeta) => void;
  onSetDisplayMode: (appId: string, mode: string) => void;
  onRequestWidgetRefresh: () => void;
  onReorder: (orderedIds: string[]) => void;
}

export function AppGrid({
  apps,
  covers,
  icons,
  pluginIcons,
  badgesByAppId,
  widgetsByAppId,
  activeModeByAppId,
  activePluginWidgetByAppId,
  pluginRefreshKey,
  runningMap,
  onLaunch,
  onImport,
  onOpenSettings,
  onTogglePin,
  onToggleLanShare,
  onOpenInBrowser,
  onStopApp,
  onRemoveApp,
  onSetDisplayMode,
  onRequestWidgetRefresh,
  onReorder,
}: AppGridProps) {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const pinnedApps = useMemo(() => apps.filter((a) => Boolean(a.pinned)), [apps]);
  const unpinnedApps = useMemo(() => apps.filter((a) => !a.pinned), [apps]);
  const pinnedIds = useMemo(() => pinnedApps.map((a) => a.id), [pinnedApps]);
  const unpinnedIds = useMemo(() => unpinnedApps.map((a) => a.id), [unpinnedApps]);

  const handleSectionReorder = useCallback(
    (nextSectionIds: string[]) => {
      const pinnedSet = new Set(pinnedIds);
      const nextMerged = nextSectionIds.some((id) => pinnedSet.has(id))
        ? [...nextSectionIds, ...unpinnedIds]
        : [...pinnedIds, ...nextSectionIds];
      onReorder(nextMerged);
    },
    [onReorder, pinnedIds, unpinnedIds],
  );

  const {
    draggingId,
    previewOrder,
    setFloatingEl,
    dropOriginRef,
    beginPointerCandidate,
    shouldSuppressClick,
  } = usePointerDragSort(handleSectionReorder);

  useEffect(() => {
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const orderedApps = useMemo(() => {
    if (!previewOrder || !draggingId) {
      return [...pinnedApps, ...unpinnedApps];
    }
    const isDraggingPinned = pinnedIds.includes(draggingId);
    const isDraggingUnpinned = unpinnedIds.includes(draggingId);
    if (!isDraggingPinned && !isDraggingUnpinned) {
      return [...pinnedApps, ...unpinnedApps];
    }
    const map = new Map(apps.map((a) => [a.id, a]));
    const mappedPreview = previewOrder
      .map((id) => map.get(id))
      .filter((x): x is AppMeta => Boolean(x));
    return isDraggingPinned ? [...mappedPreview, ...unpinnedApps] : [...pinnedApps, ...mappedPreview];
  }, [apps, draggingId, pinnedApps, pinnedIds, previewOrder, unpinnedApps, unpinnedIds]);

  useFlipGrid(gridRef, orderedApps.map((a) => a.id).join(','), draggingId, dropOriginRef);

  if (apps.length === 0) {
    return (
      <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-4 text-center">
        <FolderGlyph className="size-9 text-[var(--text-muted)]" />
        <h2 className="text-[15px] font-semibold">拖入网页文件或文件夹</h2>
        <GlassButton
          size="sm"
          material="tinted"
          className="bg-[var(--accent-bg)] text-[var(--accent-fg)]"
          icon={<PlusGlyph />}
          iconPosition="start"
          onClick={onImport}
        >
          选择文件夹
        </GlassButton>
      </div>
    );
  }

  const handleCardClick = (app: AppMeta, e: ReactMouseEvent<HTMLElement>) => {
    if (shouldSuppressClick()) return;
    const path = e.nativeEvent.composedPath?.() ?? [e.target];
    for (const node of path) {
      if (
        node instanceof Element &&
        node.matches('.card-corner-btn, button, a, input, [data-no-drag]')
      ) {
        return;
      }
      if (node === e.currentTarget) break;
    }
    onLaunch(app);
  };

  const openContextMenuForApp = (
    app: AppMeta,
    x: number,
    y: number,
    anchorCorner: 'top-left' | 'top-right',
  ) => {
    setContextMenu({
      app,
      x,
      y,
      anchorCorner,
      running: runningMap.get(app.id),
      widgets: widgetsByAppId[app.id] || [],
      activeMode: activeModeByAppId[app.id] || 'icon',
    });
  };

  const renderBadges = (app: AppMeta) => {
    const running = runningMap.get(app.id);
    const badgeText = badgesByAppId[app.id];
    if (!badgeText && !running?.lan_shared) return null;
    return (
      <div className="flex shrink-0 items-center gap-1.5">
        {badgeText && <span className="card-badge-plugin">{badgeText}</span>}
        {running?.lan_shared && (
          <span className="meta-pill rounded-full px-2.5 py-0.5 text-[11px] font-medium">
            局域网
          </span>
        )}
      </div>
    );
  };

  const renderCardContent = (app: AppMeta, isDragPreview = false) => {
    const badges = renderBadges(app);
    const pluginWidget = !isDragPreview ? activePluginWidgetByAppId[app.id] : undefined;
    if (pluginWidget) {
      return (
        <PluginWidgetHost
          widget={pluginWidget}
          app={app}
          iconSrc={icons[app.id]}
          featured={Boolean(app.pinned)}
          refreshKey={pluginRefreshKey}
          onRequestRefresh={onRequestWidgetRefresh}
        />
      );
    }

    const cover = covers[app.id];
    if (cover) {
      return (
        <div className="app-cover-well relative h-full w-full overflow-hidden">
          <img
            src={cover}
            alt={app.name}
            draggable={false}
            className="app-cover-img h-full w-full object-cover"
          />
          <div className="app-cover-scrim pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 px-4 pt-8 pb-3.5">
            <span className="app-cover-title truncate text-[14.5px] font-semibold tracking-tight">
              {app.name}
            </span>
            {badges}
          </div>
        </div>
      );
    }

    return (
      <div className={`flex h-full flex-col justify-between ${app.pinned ? 'p-5' : 'p-4'}`}>
        <div className="flex items-start justify-between gap-2 pr-8">
          <AppEmblem
            name={app.name}
            iconSrc={icons[app.id]}
            pluginSvg={pluginIcons[app.id]}
          />
          {badges}
        </div>
        <span
          className={`truncate font-semibold tracking-tight text-[var(--ink-primary)] ${
            app.pinned ? 'text-[18px]' : 'text-[15px]'
          }`}
        >
          {app.name}
        </span>
      </div>
    );
  };

  const renderCornerBtn = (app: AppMeta) => (
    <button
      type="button"
      aria-label={`${app.name} 更多操作`}
      onClick={(e) => {
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        openContextMenuForApp(app, rect.right, rect.bottom + 6, 'top-right');
      }}
      className="card-corner-btn absolute top-3 right-3 flex size-7 cursor-pointer items-center justify-center rounded-full"
    >
      <DotsGlyph className="size-3.5" />
    </button>
  );

  const draggingApp = draggingId ? orderedApps.find((a) => a.id === draggingId) || null : null;

  return (
    <div className="flex flex-col">
      <div
        ref={gridRef}
        className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4"
      >
        {orderedApps.map((app) => (
          <div
            key={app.id}
            role="button"
            tabIndex={0}
            data-card-id={app.id}
            data-app-name={app.name}
            onPointerDown={(e) =>
              beginPointerCandidate(
                e,
                app.id,
                gridRef.current,
                app.pinned ? pinnedIds : unpinnedIds,
              )
            }
            onClick={(e) => handleCardClick(app, e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onLaunch(app);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openContextMenuForApp(app, e.clientX, e.clientY, 'top-left');
            }}
            className={`app-tile card-enter group relative cursor-pointer overflow-hidden rounded-[22px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
              app.pinned ? 'is-featured h-[188px]' : 'h-[152px]'
            } ${draggingId === app.id ? 'is-drag-source' : ''}`}
          >
            {renderCardContent(app)}
            {renderCornerBtn(app)}
          </div>
        ))}
      </div>

      {draggingApp &&
        createPortal(
          <div
            ref={setFloatingEl}
            className="drag-floating-card overflow-hidden rounded-[22px] text-left"
          >
            {renderCardContent(draggingApp, true)}
          </div>,
          document.body,
        )}

      <CardContextMenu
        contextMenu={contextMenu}
        onClose={() => setContextMenu(null)}
        onOpenSettings={onOpenSettings}
        onTogglePin={onTogglePin}
        onToggleLanShare={onToggleLanShare}
        onOpenInBrowser={onOpenInBrowser}
        onStopApp={onStopApp}
        onSetDisplayMode={onSetDisplayMode}
        onRemoveApp={onRemoveApp}
      />
    </div>
  );
}
