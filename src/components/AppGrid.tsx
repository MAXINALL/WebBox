import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GlassButton } from '@/components/liquid-glass';
import type { AppMeta, RunningInfo } from '@/types';
import { AppMark, DotsGlyph, FolderGlyph, PlusGlyph } from './Icons';

interface ContextMenuState {
  app: AppMeta;
  x: number;
  y: number;
}

interface AppGridProps {
  apps: AppMeta[];
  covers: Record<string, string>;
  runningMap: Map<string, RunningInfo>;
  onLaunch: (app: AppMeta) => void;
  onImport: () => void;
  onOpenSettings: (app: AppMeta) => void;
  onTogglePin: (app: AppMeta) => void;
  onToggleLanShare: (app: AppMeta) => void;
  onOpenInBrowser: (app: AppMeta) => void;
  onStopApp: (app: AppMeta) => void;
  onRemoveApp: (app: AppMeta) => void;
  onReorder: (orderedIds: string[]) => void;
}

export function AppGrid({
  apps,
  covers,
  runningMap,
  onLaunch,
  onImport,
  onOpenSettings,
  onTogglePin,
  onToggleLanShare,
  onOpenInBrowser,
  onStopApp,
  onRemoveApp,
  onReorder,
}: AppGridProps) {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || !contextMenu) return;
    const rect = el.getBoundingClientRect();
    const pad = 12;
    const x = Math.min(contextMenu.x, window.innerWidth - rect.width - pad);
    const y = Math.min(contextMenu.y, window.innerHeight - rect.height - pad);
    el.style.setProperty('--ctx-x', `${Math.max(pad, x)}px`);
    el.style.setProperty('--ctx-y', `${Math.max(pad, y)}px`);
  }, [contextMenu]);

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
        <div className="icon-well flex size-12 items-center justify-center rounded-[13px] border">
          <FolderGlyph className="size-5 opacity-70" />
        </div>
        <h2 className="text-[15px] font-semibold">拖入网页文件或文件夹</h2>
        <GlassButton
          size="md"
          material="tinted"
          className="primary-action-pill"
          icon={<PlusGlyph />}
          iconPosition="start"
          onClick={onImport}
        >
          选择文件夹
        </GlassButton>
      </div>
    );
  }

  // Split covered apps and compact apps cleanly so covered 16:10 cards never leave blank vertical gaps beside compact tiles
  const sortedApps = [...apps].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  const coveredApps = sortedApps.filter((a) => Boolean(covers[a.id]));
  const compactApps = sortedApps.filter((a) => !covers[a.id]);

  const handleDropOnCard = (targetId: string) => {
    if (!draggedId || draggedId === targetId) return;
    const ids = apps.map((a) => a.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDraggedId(null);
    onReorder(next);
  };

  const renderCornerBtn = (app: AppMeta) => (
    <button
      type="button"
      aria-label={`${app.name} 更多操作`}
      onClick={(e) => {
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        setContextMenu({ app, x: rect.right - 176, y: rect.bottom + 6 });
      }}
      className="card-corner-btn absolute top-2.5 right-2.5 flex size-7 cursor-pointer items-center justify-center rounded-[8px] opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
    >
      <DotsGlyph className="size-3.5" />
    </button>
  );

  const activeRunning = contextMenu ? runningMap.get(contextMenu.app.id) : undefined;

  return (
    <div className="flex flex-col gap-5">
      {coveredApps.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(235px,1fr))] gap-4">
          {coveredApps.map((app) => {
            const running = runningMap.get(app.id);
            const cover = covers[app.id];
            const isFocal = Boolean(app.pinned) && coveredApps.length > 1;
            return (
              <div
                key={app.id}
                draggable
                onDragStart={() => setDraggedId(app.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOnCard(app.id)}
                onDragEnd={() => setDraggedId(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({ app, x: e.clientX, y: e.clientY });
                }}
                className={`app-card-surface group relative flex flex-col overflow-hidden rounded-[14px] ${
                  isFocal ? 'sm:col-span-2' : ''
                } ${draggedId === app.id ? 'is-dragging' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => onLaunch(app)}
                  className="flex h-full w-full cursor-pointer flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <div className="app-cover-well aspect-[16/10] w-full overflow-hidden">
                    <img
                      src={cover}
                      alt={app.name}
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-t border-[var(--hairline)] px-3.5">
                    <span className="truncate text-[14px] font-semibold tracking-tight">{app.name}</span>
                    {running?.lan_shared && (
                      <span className="meta-pill shrink-0 rounded-[6px] px-2 py-0.5 text-[11px] font-medium">
                        局域网
                      </span>
                    )}
                  </div>
                </button>
                {renderCornerBtn(app)}
              </div>
            );
          })}
        </div>
      )}

      {compactApps.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
          {compactApps.map((app) => {
            const running = runningMap.get(app.id);
            return (
              <div
                key={app.id}
                draggable
                onDragStart={() => setDraggedId(app.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOnCard(app.id)}
                onDragEnd={() => setDraggedId(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({ app, x: e.clientX, y: e.clientY });
                }}
                className={`app-card-surface group relative flex h-[72px] items-center overflow-hidden rounded-[13px] ${
                  draggedId === app.id ? 'is-dragging' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => onLaunch(app)}
                  className="flex h-full w-full cursor-pointer items-center justify-between gap-3 px-4 pr-11 text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="icon-well flex size-9 shrink-0 items-center justify-center rounded-[10px] border">
                      <AppMark />
                    </span>
                    <span className="truncate text-[14px] font-semibold tracking-tight">{app.name}</span>
                  </div>
                  {running?.lan_shared && (
                    <span className="meta-pill shrink-0 rounded-[6px] px-2 py-0.5 text-[11px] font-medium">
                      局域网
                    </span>
                  )}
                </button>
                {renderCornerBtn(app)}
              </div>
            );
          })}
        </div>
      )}

      {contextMenu && (
        <div
          ref={menuRef}
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="glass-context-menu"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = contextMenu.app;
              setContextMenu(null);
              onOpenSettings(target);
            }}
            className="ctx-item"
          >
            编辑与设置
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = contextMenu.app;
              setContextMenu(null);
              onTogglePin(target);
            }}
            className="ctx-item"
          >
            {contextMenu.app.pinned ? '取消焦点置顶' : '设为焦点置顶'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = contextMenu.app;
              setContextMenu(null);
              onToggleLanShare(target);
            }}
            className="ctx-item"
          >
            {activeRunning?.lan_shared ? '管理 / 关闭局域网共享' : '开启局域网共享'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = contextMenu.app;
              setContextMenu(null);
              onOpenInBrowser(target);
            }}
            className="ctx-item"
          >
            在浏览器打开
          </button>
          {activeRunning && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = contextMenu.app;
                setContextMenu(null);
                onStopApp(target);
              }}
              className="ctx-item"
            >
              停止后台服务
            </button>
          )}
          <div className="ctx-divider" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = contextMenu.app;
              setContextMenu(null);
              onRemoveApp(target);
            }}
            className="ctx-item is-danger"
          >
            移除
          </button>
        </div>
      )}
    </div>
  );
}
