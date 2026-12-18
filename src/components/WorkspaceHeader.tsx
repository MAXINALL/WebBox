import type { MouseEvent, ReactNode } from 'react';
import type { NavDirection } from '@/utils/motion';
import { WindowControls } from './WindowControls';

export function WorkspaceHeader({
  title,
  titleKey,
  actionKey,
  navDir,
  actions,
  onHeaderDoubleClick,
}: {
  title: string;
  titleKey: string;
  actionKey: string;
  navDir: NavDirection;
  actions?: ReactNode;
  onHeaderDoubleClick: (e: MouseEvent<HTMLElement>) => void;
}) {
  return (
    <header
      data-tauri-drag-region
      onDoubleClick={onHeaderDoubleClick}
      className="workspace-header flex h-[54px] shrink-0 items-center justify-between px-6"
    >
      <div className="flex items-center gap-2 overflow-hidden" data-tauri-drag-region>
        <h1
          key={titleKey}
          data-dir={navDir}
          className="header-title-enter text-[15.5px] font-semibold tracking-tight"
          data-tauri-drag-region
        >
          {title}
        </h1>
      </div>

      <div className="min-w-8 flex-1 self-stretch" data-tauri-drag-region />

      <div className="flex items-center gap-1.5">
        {actions && (
          <div key={actionKey} className="header-action-enter flex items-center">
            {actions}
          </div>
        )}
        <WindowControls />
      </div>
    </header>
  );
}
