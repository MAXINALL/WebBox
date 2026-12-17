import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/ipc';
import type { MediaInfo } from '@/types';
import { AppEmblem, NextTrackGlyph, PauseGlyph, PlayGlyph } from './Icons';

export type NativeWidgetKind = 'media' | 'clock';

export function detectNativeWidgetKind(appName: string): NativeWidgetKind | null {
  const n = (appName || '').toLowerCase();
  if (/(音乐|歌曲|歌单|音频|遥控|music|audio|player|spotify)/.test(n)) return 'media';
  if (/(时钟|番茄|专注|计时|倒计时|clock|timer)/.test(n)) return 'clock';
  return null;
}

function toThumbnailSrc(raw?: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith('data:')) return raw;
  return `data:image/jpeg;base64,${raw}`;
}

export function NativeMediaCardBody({
  appName,
  iconSrc,
  pluginSvg,
  badges,
}: {
  appName: string;
  iconSrc?: string;
  pluginSvg?: string;
  badges?: ReactNode;
}) {
  const [media, setMedia] = useState<MediaInfo | null>(null);

  const pollMedia = useCallback(async () => {
    try {
      const info = await api.getMediaInfo();
      setMedia(info);
    } catch {
      // ignore outside desktop media host
    }
  }, []);

  useEffect(() => {
    void pollMedia();
    const timer = window.setInterval(() => {
      if (!document.hidden) void pollMedia();
    }, 2500);

    const onVisibility = () => {
      if (!document.hidden) void pollMedia();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pollMedia]);

  const sendControl = async (action: 'play_pause' | 'next') => {
    try {
      await api.controlMedia(action);
      window.setTimeout(() => void pollMedia(), 180);
    } catch {
      // ignore
    }
  };

  const thumbSrc = toThumbnailSrc(media?.thumbnail);
  const hasTrack = Boolean(media?.ok && media.title);

  if (!hasTrack) {
    return (
      <div className="flex h-full flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2 pr-8">
          <AppEmblem name={appName} iconSrc={iconSrc} pluginSvg={pluginSvg} />
          {badges}
        </div>
        <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--ink-primary)]">
          {appName}
        </span>
      </div>
    );
  }

  const subtitle = [media?.artist, media?.app_name].filter(Boolean).join(' · ') || appName;
  const progressWidth =
    media?.ok && media.duration > 0
      ? Math.max(0, Math.min(1000, Math.round((media.position / media.duration) * 1000)))
      : 0;

  return (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="flex items-start justify-between gap-2 pr-8">
        {thumbSrc ? (
          <div className="widget-art-box">
            <img
              src={thumbSrc}
              alt=""
              draggable={false}
              className="widget-art-img h-full w-full object-cover"
            />
          </div>
        ) : (
          <AppEmblem name={appName} iconSrc={iconSrc} pluginSvg={pluginSvg} />
        )}

        <div className="flex items-center gap-1" data-no-drag="true">
          <button
            type="button"
            aria-label={media?.playing ? '暂停' : '播放'}
            onClick={(e) => {
              e.stopPropagation();
              void sendControl('play_pause');
            }}
            className="widget-transport-btn"
          >
            <span key={media?.playing ? 'pause' : 'play'} className="icon-swap-in inline-flex">
              {media?.playing ? <PauseGlyph /> : <PlayGlyph />}
            </span>
          </button>
          <button
            type="button"
            aria-label="下一曲"
            onClick={(e) => {
              e.stopPropagation();
              void sendControl('next');
            }}
            className="widget-transport-btn"
          >
            <NextTrackGlyph />
          </button>
        </div>
      </div>

      <div className="mt-auto flex flex-col gap-2">
        <div className="flex items-end justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[14px] font-semibold tracking-tight text-[var(--ink-primary)]">
              {media?.title}
            </span>
            <span className="truncate text-[12px] text-[var(--ink-secondary)]">{subtitle}</span>
          </div>
          {badges}
        </div>

        {media?.ok && media.duration > 0 && (
          <svg
            viewBox="0 0 1000 3"
            preserveAspectRatio="none"
            className="h-[2.5px] w-full overflow-hidden rounded-full"
            aria-hidden
          >
            <rect x="0" y="0" width="1000" height="3" className="widget-progress-track" />
            {progressWidth > 0 && (
              <rect x="0" y="0" width={progressWidth} height="3" className="widget-progress-fill" />
            )}
          </svg>
        )}
      </div>
    </div>
  );
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function NativeClockCardBody({
  appName,
  iconSrc,
  pluginSvg,
  badges,
}: {
  appName: string;
  iconSrc?: string;
  pluginSvg?: string;
  badges?: ReactNode;
}) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setNow(new Date());
    };
    const timer = window.setInterval(tick, 1000);
    const onVisibility = () => {
      if (!document.hidden) setNow(new Date());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const dateStr = `${now.getMonth() + 1}月${now.getDate()}日`;
  const weekday = WEEKDAYS[now.getDay()];

  return (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="flex items-start justify-between gap-2 pr-8">
        <AppEmblem name={appName} iconSrc={iconSrc} pluginSvg={pluginSvg} />
        {badges}
      </div>

      <div className="mt-auto flex flex-col gap-1.5">
        <div className="flex items-baseline gap-0.5">
          <span className="font-sans text-[32px] leading-none font-semibold tracking-[-0.04em] text-[var(--ink-primary)] tabular-nums">
            {hh}:{mm}
          </span>
          <span className="font-sans text-[13px] font-medium text-[var(--text-muted)] tabular-nums">
            :{ss}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[12.5px] font-medium text-[var(--ink-secondary)]">
            {appName}
          </span>
          <span className="shrink-0 text-[12px] text-[var(--text-muted)] tabular-nums">
            {dateStr} {weekday}
          </span>
        </div>
      </div>
    </div>
  );
}
