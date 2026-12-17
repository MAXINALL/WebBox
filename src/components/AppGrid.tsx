import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlassButton } from '@/components/liquid-glass';
import type { AppWidgetOption } from '@/hooks/useDashboardPlugins';
import { usePointerDragSort } from '@/hooks/usePointerDragSort';
import type { AppMeta, RunningInfo } from '@/types';
import { CardContextMenu, type ContextMenuState } from './CardContextMenu';
import { AppEmblem, DotsGlyph, FolderGlyph, PlusGlyph } from './Icons';

interface AppGridProps {
  apps: AppMeta[];
  covers: Record<string, string>;
  icons: Record<string, string>;
  pluginIcons: Record<string, string>;
  badgesByAppName: Record<string, string>;
  widgetsByAppId: Record<string, AppWidgetOption[]>;
  activeModeByAppId: Record<string, string>;
  widgetHtmlByAppId: Record<string, string>;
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

function PluginWidgetSlot({ html }: { html: string }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = html;
    const scripts = Array.from(host.querySelectorAll('script'));
    scripts.forEach((oldScript) => {
      const nextScript = document.createElement('script');
      nextScript.textContent = oldScript.textContent || '';
      oldScript.parentNode?.replaceChild(nextScript, oldScript);
    });
  }, [html]);

  return (
    <div
      ref={hostRef}
      onClick={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a, input, [data-mw-act]')) {
          e.stopPropagation();
        }
      }}
      className="card-widget-host px-4 py-3"
    />
  );
}

export function AppGrid({
  apps,
  covers,
  icons,
  pluginIcons,
  badgesByAppName,
  widgetsByAppId,
  activeModeByAppId,
  widgetHtmlByAppId,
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
  const widgetGridRef = useRef<HTMLDivElement>(null);
  const coverGridRef = useRef<HTMLDivElement>(null);
  const compactGridRef = useRef<HTMLDivElement>(null);

  const {
    draggingId,
    dragLabel,
    previewOrder,
    floatingRef,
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

  const sortedApps = [...apps].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)),
  );
  const rawWidgetApps = sortedApps.filter((a) => Boolean(widgetHtmlByAppId[a.id]));
  const rawCoveredApps = sortedApps.filter(
    (a) => !widgetHtmlByAppId[a.id] && Boolean(covers[a.id]),
  );
  const rawCompactApps = sortedApps.filter(
    (a) => !widgetHtmlByAppId[a.id] && !covers[a.id],
  );

  const applyPreviewOrder = (list: AppMeta[]) => {
    if (!previewOrder || !list.some((a) => a.id === draggingId)) return list;
    const map = new Map(list.map((a) => [a.id, a]));
    return previewOrder.map((id) => map.get(id)).filter((x): x is AppMeta => Boolean(x));
  };

  const widgetApps = applyPreviewOrder(rawWidgetApps);
  const coveredApps = applyPreviewOrder(rawCoveredApps);
  const compactApps = applyPreviewOrder(rawCompactApps);

  const handleCardClick = (app: AppMeta, target: EventTarget | null) => {
    if (shouldSuppressClick()) return;
    const el = target as HTMLElement | null;
    if (el?.closest('.card-corner-btn, button, a, input, [data-mw-act]')) return;
    onLaunch(app);
  };

  const renderCornerBtn = (app: AppMeta) => (
    <button
      type="button"
      aria-label={`${app.name} 更多操作`}
      onClick={(e) => {
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        setContextMenu({ app, x: rect.right - 184, y: rect.bottom + 6 });
      }}
      className="card-corner-btn absolute top-2.5 right-2.5 flex size-7 cursor-pointer items-center justify-center rounded-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
    >
      <DotsGlyph className="size-3.5" />
    </button>
  );

  const renderBadges = (app: AppMeta) => {
    const running = runningMap.get(app.id);
    const badgeText = badgesByAppName[app.name];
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

  const activeRunning = contextMenu ? runningMap.get(contextMenu.app.id) : undefined;
  const menuWidgets = contextMenu ? widgetsByAppId[contextMenu.app.id] || [] : [];
  const activeMenuMode = contextMenu ? activeModeByAppId[contextMenu.app.id] || 'icon' : 'icon';

  return (
    <div className="flex flex-col gap-5">
      {widgetApps.length > 0 && (
        <div
          ref={widgetGridRef}
          className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3.5"
        >
          {widgetApps.map((app) => {
            const sectionIds = widgetApps.map((x) => x.id);
            return (
              <div
                key={app.id}
                role="button"
                tabIndex={0}
                data-card-id={app.id}
                data-app-name={app.name}
                onPointerDown={(e) =>
                  beginPointerCandidate(e, app.id, app.name, widgetGridRef.current, sectionIds)
                }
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
                  setContextMenu({ app, x: e.clientX, y: e.clientY });
                }}
                className={`app-tile group relative flex cursor-pointer flex-col overflow-hidden rounded-[16px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                  draggingId === app.id ? 'is-drag-source' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2.5 px-4 py-3 pr-10">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <AppEmblem
                      compact
                      name={app.name}
                      iconSrc={icons[app.id]}
                      pluginSvg={pluginIcons[app.id]}
                    />
                    <span className="truncate text-[14px] font-semibold tracking-tight">
                      {app.name}
                    </span>
                  </div>
                  {renderBadges(app)}
                </div>
                <PluginWidgetSlot html={widgetHtmlByAppId[app.id]} />
                {renderCornerBtn(app)}
              </div>
            );
          })}
        </div>
      )}

      {coveredApps.length > 0 && (
        <div
          ref={coverGridRef}
          className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4"
        >
          {coveredApps.map((app) => {
            const cover = covers[app.id];
            const sectionIds = coveredApps.map((x) => x.id);
            return (
              <div
                key={app.id}
                role="button"
                tabIndex={0}
                data-card-id={app.id}
                data-app-name={app.name}
                onPointerDown={(e) =>
                  beginPointerCandidate(e, app.id, app.name, coverGridRef.current, sectionIds)
                }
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
                  setContextMenu({ app, x: e.clientX, y: e.clientY });
                }}
                className={`app-tile group relative flex cursor-pointer flex-col overflow-hidden rounded-[16px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                  draggingId === app.id ? 'is-drag-source' : ''
                }`}
              >
                <div className="app-cover-well aspect-[16/10] w-full overflow-hidden">
                  <img
                    src={cover}
                    alt={app.name}
                    draggable={false}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex h-11 shrink-0 items-center justify-between gap-2 px-4">
                  <span className="truncate text-[14.5px] font-semibold tracking-tight">
                    {app.name}
                  </span>
                  {renderBadges(app)}
                </div>
                {renderCornerBtn(app)}
              </div>
            );
          })}
        </div>
      )}

      {compactApps.length > 0 && (
        <div
          ref={compactGridRef}
          className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3.5"
        >
          {compactApps.map((app) => {
            const sectionIds = compactApps.map((x) => x.id);
            return (
              <div
                key={app.id}
                role="button"
                tabIndex={0}
                data-card-id={app.id}
                data-app-name={app.name}
                onPointerDown={(e) =>
                  beginPointerCandidate(e, app.id, app.name, compactGridRef.current, sectionIds)
                }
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
                  setContextMenu({ app, x: e.clientX, y: e.clientY });
                }}
                className={`app-tile group relative flex h-[76px] cursor-pointer items-center justify-between gap-3 overflow-hidden rounded-[16px] px-4 pr-11 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                  draggingId === app.id ? 'is-drag-source' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <AppEmblem
                    name={app.name}
                    iconSrc={icons[app.id]}
                    pluginSvg={pluginIcons[app.id]}
                  />
                  <span className="truncate text-[14.5px] font-semibold tracking-tight">
                    {app.name}
                  </span>
                </div>
                {renderBadges(app)}
                {renderCornerBtn(app)}
              </div>
            );
          })}
        </div>
      )}

      {draggingId &&
        createPortal(
          <div
            ref={floatingRef}
            className="app-tile drag-floating-card flex items-center gap-3 rounded-[16px] px-4"
          >
            <AppEmblem name={dragLabel} iconSrc={icons[draggingId]} pluginSvg={pluginIcons[draggingId]} />
            <span className="truncate text-[14.5px] font-semibold tracking-tight">{dragLabel}</span>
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
