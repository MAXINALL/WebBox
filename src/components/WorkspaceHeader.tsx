import type { MouseEvent } from 'react';
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass';
import type { SettingsTab } from '@/types';
import type { NavDirection } from '@/utils/motion';
import { PlusGlyph } from './Icons';
import { WindowControls } from './WindowControls';

export function WorkspaceHeader({
  viewMode,
  title,
  titleKey,
  navDir,
  activeSettingsTab,
  onHeaderDoubleClick,
  onImportPicker,
  onReloadPlugins,
  onOpenPluginsFolder,
  onDiagnosticsRefresh,
  onDiagnosticsCopy,
  onOpenLogsFolder,
  onDiagnosticsClear,
}: {
  viewMode: 'apps' | 'settings';
  title: string;
  titleKey: string;
  navDir: NavDirection;
  activeSettingsTab: SettingsTab;
  onHeaderDoubleClick: (e: MouseEvent<HTMLElement>) => void;
  onImportPicker: () => void;
  onReloadPlugins: () => void;
  onOpenPluginsFolder: () => void;
  onDiagnosticsRefresh: () => void;
  onDiagnosticsCopy: () => void;
  onOpenLogsFolder: () => void;
  onDiagnosticsClear: () => void;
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
        {viewMode === 'apps' && (
          <div key="apps-actions" className="header-action-enter flex items-center">
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[var(--accent-bg)] text-[var(--accent-fg)]"
              icon={<PlusGlyph />}
              iconPosition="start"
              onClick={onImportPicker}
            >
              添加
            </GlassButton>
          </div>
        )}

        {viewMode === 'settings' && activeSettingsTab === 'plugins' && (
          <div key="plugins-actions" className="header-action-enter flex items-center">
            <GlassButtonGroup
              size="sm"
              material="tinted"
              aria-label="插件目录操作"
              className="bg-[var(--glass-elevated-bg)] text-[var(--ink-primary)]"
            >
              <GlassButtonGroupItem onClick={onReloadPlugins}>刷新</GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem onClick={onOpenPluginsFolder}>打开目录</GlassButtonGroupItem>
            </GlassButtonGroup>
          </div>
        )}

        {viewMode === 'settings' && activeSettingsTab === 'diagnostics' && (
          <div key="diagnostics-actions" className="header-action-enter flex items-center">
            <GlassButtonGroup
              size="sm"
              material="tinted"
              aria-label="日志操作"
              className="bg-[var(--glass-elevated-bg)] text-[var(--ink-primary)]"
            >
              <GlassButtonGroupItem onClick={onDiagnosticsRefresh}>刷新</GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem onClick={onDiagnosticsCopy}>复制</GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem onClick={onOpenLogsFolder}>打开目录</GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem onClick={onDiagnosticsClear}>清空</GlassButtonGroupItem>
            </GlassButtonGroup>
          </div>
        )}

        <WindowControls />
      </div>
    </header>
  );
}
