import type { SettingsTab } from '@/types';
import { BackGlyph, BrandMark, MoonGlyph, SettingsGlyph, SunGlyph } from './Icons';

export const SETTINGS_NAV: Array<{
  section: string;
  items: Array<{ id: SettingsTab; label: string }>;
}> = [
  {
    section: '偏好',
    items: [
      { id: 'general', label: '常规' },
      { id: 'categories', label: '分类' },
    ],
  },
  {
    section: '数据',
    items: [
      { id: 'backup', label: '备份' },
      { id: 'storage', label: '存储' },
    ],
  },
  {
    section: '扩展与诊断',
    items: [
      { id: 'plugins', label: '插件' },
      { id: 'logs', label: '日志' },
      { id: 'about', label: '关于' },
    ],
  },
];

export const SETTINGS_TITLES: Record<SettingsTab, string> = {
  general: '常规',
  categories: '分类',
  backup: '备份',
  storage: '存储',
  plugins: '插件',
  logs: '日志',
  about: '关于',
};

export function Sidebar({
  viewMode,
  groupsList,
  activeGroup,
  activeSettingsTab,
  darkTheme,
  countInGroup,
  onSelectGroup,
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
  countInGroup: (group: string) => number;
  onSelectGroup: (group: string) => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onSelectSettingsTab: (tab: SettingsTab) => void;
}) {
  return (
    <aside className="flex w-[216px] shrink-0 flex-col justify-between px-3 py-4">
      {viewMode === 'apps' ? (
        <>
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-2.5 px-2.5 pt-0.5" data-tauri-drag-region>
              <div className="primary-action-pill flex size-7 items-center justify-center rounded-[8px]">
                <BrandMark className="size-3.5" />
              </div>
              <span className="text-[14px] font-semibold tracking-tight" data-tauri-drag-region>
                网页盒子
              </span>
            </div>

            <nav aria-label="应用分类" className="flex flex-col gap-0.5">
              {groupsList.map((group) => {
                const selected = activeGroup === group;
                return (
                  <button
                    key={group}
                    type="button"
                    onClick={() => onSelectGroup(group)}
                    className={`sidebar-nav-item flex h-8 w-full cursor-pointer items-center justify-between rounded-[8px] px-2.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                      selected ? 'is-active font-semibold' : ''
                    }`}
                  >
                    <span className="truncate">{group}</span>
                    <span className="text-[11.5px] tabular-nums opacity-60">
                      {countInGroup(group)}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={onToggleTheme}
              className="sidebar-nav-item flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              {darkTheme ? <SunGlyph className="size-4" /> : <MoonGlyph className="size-4" />}
              <span>{darkTheme ? '浅色外观' : '深色外观'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="sidebar-nav-item flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <SettingsGlyph className="size-4" />
              <span>设置</span>
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={onCloseSettings}
            className="sidebar-nav-item flex h-8 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 text-[13px] font-medium"
          >
            <BackGlyph className="size-4" />
            <span>返回</span>
          </button>

          {SETTINGS_NAV.map((group) => (
            <div key={group.section} className="flex flex-col gap-0.5">
              <div className="sidebar-section-label px-2.5 pb-1 text-[11px] font-medium">
                {group.section}
              </div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSettingsTab(item.id)}
                  className={`sidebar-nav-item flex h-8 w-full cursor-pointer items-center rounded-[8px] px-2.5 text-[13px] font-medium ${
                    activeSettingsTab === item.id ? 'is-active font-semibold' : ''
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
