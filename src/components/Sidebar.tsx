import { useEffect, useRef, useState } from 'react';
import { GlassLens } from '@/components/liquid-glass';
import type { RecommendationItem, SidebarPluginItem } from '@/hooks/useDashboardPlugins';
import type { SettingsTab } from '@/types';
import { BackGlyph, BrandMark, MoonGlyph, SettingsGlyph, SunGlyph } from './Icons';

export const SETTINGS_NAV: Array<{ id: SettingsTab; label: string }> = [
  { id: 'general', label: '通用' },
  { id: 'storage', label: '数据与存储' },
  { id: 'plugins', label: '插件' },
  { id: 'diagnostics', label: '诊断与关于' },
];

export const SETTINGS_TITLES: Record<SettingsTab, string> = SETTINGS_NAV.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<SettingsTab, string>,
);

export function Sidebar({
  viewMode,
  groupsList,
  activeGroup,
  activeSettingsTab,
  darkTheme,
  recommendations,
  sidebarItems,
  countInGroup,
  onSelectGroup,
  onLaunchRecommendation,
  onToggleTheme,
  onOpenSettings,
  onCloseSettings,
  onSelectSettingsTab,
}: {
  viewMode: 'apps' | 'settings';
  groupsList: string[];
  activeGroup: string;
  activeSettingsTab: SettingsTab;
  darkTheme: boolean;
  recommendations: RecommendationItem[];
  sidebarItems: SidebarPluginItem[];
  countInGroup: (group: string) => number;
  onSelectGroup: (group: string) => void;
  onLaunchRecommendation: (appName: string) => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onSelectSettingsTab: (tab: SettingsTab) => void;
}) {
  const prevModeRef = useRef(viewMode);
  const [hasSwitchedMode, setHasSwitchedMode] = useState(false);

  useEffect(() => {
    if (prevModeRef.current !== viewMode) {
      prevModeRef.current = viewMode;
      setHasSwitchedMode(true);
    }
  }, [viewMode]);

  const animateModeSwitch = hasSwitchedMode || prevModeRef.current !== viewMode;

  return (
    <aside className="flex w-[208px] shrink-0 flex-col justify-between px-3 py-4">
      {viewMode === 'apps' ? (
        <div
          key="apps-sidebar"
          data-dir="backward"
          className={`${animateModeSwitch ? 'sidebar-mode-enter ' : ''}flex min-h-0 flex-1 flex-col justify-between`}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-5">
            <div className="flex items-center gap-2.5 px-3 pt-0.5" data-tauri-drag-region>
              <BrandMark className="size-[22px] shrink-0 text-[var(--brand-mark)]" />
              <span className="text-[14.5px] font-semibold tracking-tight" data-tauri-drag-region>
                网页盒子
              </span>
            </div>

            <nav
              role="radiogroup"
              aria-label="应用分类"
              aria-orientation="vertical"
              data-glass-host=""
              className="relative isolate flex flex-col gap-0.5"
            >
              <GlassLens value={activeGroup} orientation="vertical" />
              {groupsList.map((group) => {
                const selected = activeGroup === group;
                return (
                  <button
                    key={group}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onSelectGroup(group)}
                    className={`relative flex h-8.5 w-full cursor-pointer items-center justify-between rounded-[11px] px-3 text-[13px] transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40 ${
                      selected
                        ? 'font-semibold text-[var(--ink-primary)] [[data-glass-traveling]_&]:text-[var(--ink-secondary)]'
                        : 'font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {selected && (
                      <span
                        aria-hidden
                        data-glass-highlight=""
                        className="sidebar-lens-pill absolute inset-0 rounded-[11px] [[data-glass-moving]_&]:opacity-0"
                      />
                    )}
                    <span className="relative z-20 truncate">{group}</span>
                    <span className="relative z-20 text-[11.5px] tabular-nums opacity-60">
                      {countInGroup(group)}
                    </span>
                  </button>
                );
              })}
            </nav>

            {(recommendations.length > 0 || sidebarItems.length > 0) && (
              <div className="flex flex-col gap-0.5">
                <div className="sidebar-section-label px-3 pb-1 text-[11px] font-medium">
                  扩展快捷
                </div>
                {recommendations.map((rec, idx) => (
                  <button
                    key={`rec:${idx}:${rec.appName}`}
                    type="button"
                    onClick={() => onLaunchRecommendation(rec.appName)}
                    className="sidebar-nav-btn flex h-8 w-full cursor-pointer items-center rounded-[10px] px-3 text-[12.5px] font-medium outline-none"
                  >
                    <span className="truncate">{rec.appName}</span>
                  </button>
                ))}
                {sidebarItems.map((item, idx) => (
                  <button
                    key={`item:${idx}:${item.label}`}
                    type="button"
                    onClick={() => item.onClick?.()}
                    className="sidebar-nav-btn flex h-8 w-full cursor-pointer items-center rounded-[10px] px-3 text-[12.5px] font-medium outline-none"
                  >
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="min-h-4 flex-1" data-tauri-drag-region />
          </div>

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={onToggleTheme}
              className="sidebar-nav-btn flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-[11px] px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40"
            >
              <span key={darkTheme ? 'sun' : 'moon'} className="icon-swap-in inline-flex">
                {darkTheme ? <SunGlyph className="size-4" /> : <MoonGlyph className="size-4" />}
              </span>
              <span>{darkTheme ? '浅色外观' : '深色外观'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="sidebar-nav-btn flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-[11px] px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40"
            >
              <SettingsGlyph className="size-4" />
              <span>设置</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          key="settings-sidebar"
          data-dir="forward"
          className={`${animateModeSwitch ? 'sidebar-mode-enter ' : ''}flex flex-1 flex-col gap-4`}
        >
          <div className="flex items-center" data-tauri-drag-region>
            <button
              type="button"
              onClick={onCloseSettings}
              className="sidebar-nav-btn back-nav-btn flex h-8.5 w-full cursor-pointer items-center gap-2 rounded-[11px] px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40"
            >
              <BackGlyph className="back-nav-glyph size-4" />
              <span>返回</span>
            </button>
          </div>

          <nav
            role="radiogroup"
            aria-label="设置导航"
            aria-orientation="vertical"
            data-glass-host=""
            className="relative isolate flex flex-col gap-0.5"
          >
            <GlassLens value={activeSettingsTab} orientation="vertical" />
            {SETTINGS_NAV.map((item) => {
              const selected = activeSettingsTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onSelectSettingsTab(item.id)}
                  className={`relative flex h-8.5 w-full cursor-pointer items-center rounded-[11px] px-3 text-[13px] transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40 ${
                    selected
                      ? 'font-semibold text-[var(--ink-primary)] [[data-glass-traveling]_&]:text-[var(--ink-secondary)]'
                      : 'font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {selected && (
                    <span
                      aria-hidden
                      data-glass-highlight=""
                      className="sidebar-lens-pill absolute inset-0 rounded-[11px] [[data-glass-moving]_&]:opacity-0"
                    />
                  )}
                  <span className="relative z-20">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="min-h-4 flex-1" data-tauri-drag-region />
        </div>
      )}
    </aside>
  );
}
