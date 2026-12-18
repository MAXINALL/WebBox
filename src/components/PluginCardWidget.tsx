import type { ReactNode } from 'react';
import { AppEmblem } from './Icons';

export interface PluginCardItem {
  label: string;
  state?: 'current' | 'done' | 'active' | 'idle';
}

export interface PluginCardData {
  type: 'card';
  badge?: string;
  meta?: string;
  title: string;
  subtitle?: string;
  stat?: string;
  statLabel?: string;
  items?: PluginCardItem[];
}

export function isPluginCardData(value: unknown): value is PluginCardData {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PluginCardData>;
  return candidate.type === 'card' && typeof candidate.title === 'string';
}

export function PluginCardBody({
  data,
  appName,
  iconSrc,
  pluginSvg,
  badges,
  featured,
}: {
  data: PluginCardData;
  appName: string;
  iconSrc?: string;
  pluginSvg?: string;
  badges?: ReactNode;
  featured?: boolean;
}) {
  const items = Array.isArray(data.items)
    ? data.items.filter((item) => item && typeof item.label === 'string')
    : [];

  return (
    <div className={`flex h-full flex-col justify-between ${featured ? 'p-5' : 'p-4'}`}>
      <div className="flex items-center justify-between gap-2 pr-8">
        <div className="flex min-w-0 items-center gap-2">
          <AppEmblem name={appName} iconSrc={iconSrc} pluginSvg={pluginSvg} compact />
          <span className="truncate text-[12.5px] font-medium text-[var(--ink-secondary)]">
            {appName}
          </span>
          {data.badge && <span className="widget-phase-pill">{data.badge}</span>}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {data.meta && (
            <span className="text-[12px] text-[var(--text-muted)] tabular-nums">{data.meta}</span>
          )}
          {badges}
        </div>
      </div>

      <div className="my-auto flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className={`truncate leading-tight font-semibold tracking-[-0.03em] text-[var(--ink-primary)] ${
              featured ? 'text-[22px]' : 'text-[17px]'
            }`}
          >
            {data.title}
          </span>
          {data.subtitle && (
            <span className="truncate text-[12.5px] text-[var(--ink-secondary)]">
              {data.subtitle}
            </span>
          )}
        </div>

        {(data.stat || data.statLabel) && (
          <div className="shrink-0 text-right">
            {data.stat && (
              <div className="text-[20px] leading-none font-semibold text-[var(--ink-primary)] tabular-nums">
                {data.stat}
              </div>
            )}
            {data.statLabel && (
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">{data.statLabel}</div>
            )}
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="widget-mini-grid">
          {items.map((item, idx) => {
            const stateClass =
              item.state === 'current'
                ? 'is-current'
                : item.state === 'done'
                  ? 'is-done'
                  : item.state === 'active'
                    ? 'is-active'
                    : '';

            return (
              <div key={`${item.label}-${idx}`} className={`widget-mini-chip ${stateClass}`}>
                <span className="truncate text-[11px] font-medium text-[var(--ink-primary)]">
                  {item.label}
                </span>
                <span className="widget-mini-chip-bar" />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
