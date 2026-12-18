import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlassButton } from '@/components/liquid-glass';
import type { AppWidgetOption } from '@/hooks/useDashboardPlugins';
import { useFlipGrid } from '@/hooks/useFlipGrid';
import { usePointerDragSort } from '@/hooks/usePointerDragSort';
import type { AppMeta, RunningInfo } from '@/types';
import { CardContextMenu, type ContextMenuState } from './CardContextMenu';
import { AppEmblem, DotsGlyph, FolderGlyph, PlusGlyph } from './Icons';
import { NativeClockCardBody, NativeMediaCardBody, type NativeWidgetKind } from './NativeWidgets';
import { PluginCardBody, type PluginCardData } from './PluginCardWidget';

interface AppGridProps {
  apps: AppMeta[];
  covers: Record<string, string>;
  icons: Record<string, string>;
  pluginIcons: Record<string, string>;
  badgesByAppName: Record<string, string>;
  widgetsByAppId: Record<string, AppWidgetOption[]>;
  activeModeByAppId: Record<string, string>;
  activeNativeWidgetByAppId: Record<string, NativeWidgetKind>;
  activePluginCardByAppId: Record<string, PluginCardData>;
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
  onReorder: (orderedIds: string[]) => void;
}

export function AppGrid({
  apps,
  covers,
  icons,
  pluginIcons,
  badgesByAppName,
  widgetsByAppId,
  activeModeByAppId,
  activeNativeWidgetByAppId,
  activePluginCardByAppId,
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
  onReorder,
}: AppGridProps) {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const {
    draggingId,
    previewOrder,
    setFloatingEl,
    dropOriginRef,
    beginPointerCandidate,
    shouldSuppressClick,
  } = usePointerDragSort(onReorder);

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

  const sortedApps = [...apps].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)),
  );
  const orderedApps = (() => {
    if (!previewOrder || !sortedApps.some((a) => a.id === draggingId)) return sortedApps;
    const map = new Map(sortedApps.map((a) => [a.id, a]));
    return previewOrder.map((id) => map.get(id)).filter((x): x is AppMeta => Boolean(x));
  })();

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

  const handleCardClick = (app: AppMeta, target: EventTarget | null) => {
    if (shouldSuppressClick()) return;
    const el = target as HTMLElement | null;
    if (el?.closest('.card-corner-btn, button, a, input, [data-no-drag]')) return;
    onLaunch(app);
  };

  const renderBadges = (app: AppMeta) => {
    const running = runningMap.get(app.id);
    const badgeText = badgesByAppName[app.name];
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

  const renderCardContent = (app: AppMeta) => {
    const widgetKind = activeNativeWidgetByAppId[app.id];
    const badges = renderBadges(app);

    if (widgetKind === 'media') {
      return (
        <NativeMediaCardBody
          appName={app.name}
          iconSrc={icons[app.id]}
          pluginSvg={pluginIcons[app.id]}
          badges={badges}
        />
      );
    }

    if (widgetKind === 'clock') {
      return (
        <NativeClockCardBody
          appName={app.name}
          iconSrc={icons[app.id]}
          pluginSvg={pluginIcons[app.id]}
          badges={badges}
        />
      );
    }

    const pluginCard = activePluginCardByAppId[app.id];
    if (pluginCard) {
      return (
        <PluginCardBody
          data={pluginCard}
          appName={app.name}
          iconSrc={icons[app.id]}
          pluginSvg={pluginIcons[app.id]}
          badges={badges}
          featured={Boolean(app.pinned)}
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
        setContextMenu({
          app,
          x: rect.right,
          y: rect.bottom + 6,
          anchorCorner: 'top-right',
        });
      }}
      className="card-corner-btn absolute top-3 right-3 flex size-7 cursor-pointer items-center justify-center rounded-full"
    >
      <DotsGlyph className="size-3.5" />
    </button>
  );

  const sectionIds = orderedApps.map((x) => x.id);
  const draggingApp = draggingId ? orderedApps.find((a) => a.id === draggingId) || null : null;
  const activeRunning = contextMenu ? runningMap.get(contextMenu.app.id) : undefined;
  const menuWidgets = contextMenu ? widgetsByAppId[contextMenu.app.id] || [] : [];
  const activeMenuMode = contextMenu ? activeModeByAppId[contextMenu.app.id] || 'icon' : 'icon';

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
            onPointerDown={(e) => beginPointerCandidate(e, app.id, gridRef.current, sectionIds)}
            onClick={(e) => handleCardClick(app, e.target)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onLaunch(app);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu({ app, x: e.clientX, y: e.clientY, anchorCorner: 'top-left' });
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
            {renderCardContent(draggingApp)}
          </div>,
          document.body,
        )}

      <CardContextMenu
        contextMenu={contextMenu}
        activeRunning={activeRunning}
        widgets={menuWidgets}
        activeMode={activeMenuMode}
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
