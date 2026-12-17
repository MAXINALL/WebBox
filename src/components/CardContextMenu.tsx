import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { AppWidgetOption } from '@/hooks/useDashboardPlugins';
import type { AppMeta, RunningInfo } from '@/types';
import { CheckGlyph } from './Icons';

export interface ContextMenuState {
  app: AppMeta;
  x: number;
  y: number;
}

export function CardContextMenu({
  contextMenu,
  activeRunning,
  widgets,
  activeMode,
  onClose,
  onOpenSettings,
  onTogglePin,
  onToggleLanShare,
  onOpenInBrowser,
  onStopApp,
  onSetDisplayMode,
  onRemoveApp,
}: {
  contextMenu: ContextMenuState | null;
  activeRunning?: RunningInfo;
  widgets: AppWidgetOption[];
  activeMode: string;
  onClose: () => void;
  onOpenSettings: (app: AppMeta) => void;
  onTogglePin: (app: AppMeta) => void;
  onToggleLanShare: (app: AppMeta) => void;
  onOpenInBrowser: (app: AppMeta) => void;
  onStopApp: (app: AppMeta) => void;
  onSetDisplayMode: (appId: string, mode: string) => void;
  onRemoveApp: (app: AppMeta) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || !contextMenu) return;
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const x = Math.min(contextMenu.x, window.innerWidth - rect.width - pad);
    const y = Math.min(contextMenu.y, window.innerHeight - rect.height - pad);
    el.style.setProperty('--ctx-x', `${Math.max(pad, x)}px`);
    el.style.setProperty('--ctx-y', `${Math.max(pad, y)}px`);
  }, [contextMenu]);

  if (!contextMenu) return null;

  return createPortal(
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
          onClose();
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
          onClose();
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
          onClose();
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
          onClose();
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
            onClose();
            onStopApp(target);
          }}
          className="ctx-item"
        >
          停止后台服务
        </button>
      )}

      {widgets.length > 0 && (
        <>
          <div className="ctx-divider" />
          <div className="ctx-section-label">显示方式</div>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={activeMode === 'icon'}
            onClick={() => {
              const targetId = contextMenu.app.id;
              onClose();
              onSetDisplayMode(targetId, 'icon');
            }}
            className="ctx-item"
          >
            <span>默认</span>
            {activeMode === 'icon' && <CheckGlyph className="size-3.5 opacity-80" />}
          </button>
          {widgets.map((w) => (
            <button
              key={w.id}
              type="button"
              role="menuitemradio"
              aria-checked={activeMode === w.id}
              onClick={() => {
                const targetId = contextMenu.app.id;
                onClose();
                onSetDisplayMode(targetId, w.id);
              }}
              className="ctx-item"
            >
              <span>{w.name}</span>
              {activeMode === w.id && <CheckGlyph className="size-3.5 opacity-80" />}
            </button>
          ))}
        </>
      )}

      <div className="ctx-divider" />
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          const target = contextMenu.app;
          onClose();
          onRemoveApp(target);
        }}
        className="ctx-item is-danger"
      >
        移除
      </button>
    </div>,
    document.body,
  );
}
