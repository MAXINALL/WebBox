import { createPortal } from 'react-dom';
import { useAnimatedMenu, type MenuOrigin } from '@/hooks/useAnimatedMenu';
import type { AppWidgetOption } from '@/hooks/useDashboardPlugins';
import type { AppMeta, RunningInfo } from '@/types';
import { CheckGlyph } from './Icons';

export interface ContextMenuState {
  app: AppMeta;
  x: number;
  y: number;
  anchorCorner?: 'top-left' | 'top-right';
  running?: RunningInfo;
  widgets: AppWidgetOption[];
  activeMode: string;
}

export function CardContextMenu({
  contextMenu,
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
  onClose: () => void;
  onOpenSettings: (app: AppMeta) => void;
  onTogglePin: (app: AppMeta) => void;
  onToggleLanShare: (app: AppMeta) => void;
  onOpenInBrowser: (app: AppMeta) => void;
  onStopApp: (app: AppMeta) => void;
  onSetDisplayMode: (appId: string, mode: string) => void;
  onRemoveApp: (app: AppMeta) => void;
}) {
  const { menuRef, rendered, closing } = useAnimatedMenu(contextMenu, (menu, el) => {
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const isRightAligned = menu.anchorCorner === 'top-right';
    const rawX = isRightAligned ? menu.x - rect.width : menu.x;
    const flipLeft = !isRightAligned && rawX + rect.width > window.innerWidth - pad;
    const x = Math.max(pad, Math.min(rawX, window.innerWidth - rect.width - pad));

    const spaceBelow = window.innerHeight - menu.y - pad;
    const flipUp = spaceBelow < rect.height && menu.y > rect.height + pad;
    const rawY = flipUp ? menu.y - rect.height - 6 : menu.y;
    const y = Math.max(pad, Math.min(rawY, window.innerHeight - rect.height - pad));

    const origin: MenuOrigin = `${flipUp ? 'bottom' : 'top'}-${isRightAligned || flipLeft ? 'right' : 'left'}`;
    return { x, y, origin };
  });

  if (!rendered) return null;

  const { running: activeRunning, widgets, activeMode } = rendered;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      data-closing={closing ? 'true' : undefined}
      onClick={(e) => e.stopPropagation()}
      className="glass-context-menu"
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          const target = rendered.app;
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
          const target = rendered.app;
          onClose();
          onTogglePin(target);
        }}
        className="ctx-item"
      >
        {rendered.app.pinned ? '取消焦点置顶' : '设为焦点置顶'}
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          const target = rendered.app;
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
          const target = rendered.app;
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
            const target = rendered.app;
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
              const targetId = rendered.app.id;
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
                const targetId = rendered.app.id;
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
          const target = rendered.app;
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
