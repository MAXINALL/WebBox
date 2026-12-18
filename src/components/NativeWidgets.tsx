import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/ipc';
import type { MediaInfo } from '@/types';
import {
  AppEmblem,
  NextTrackGlyph,
  PauseGlyph,
  PlayGlyph,
  PrevTrackGlyph,
} from './Icons';

export { NativeStudyCardBody } from './StudyWidget';

export type NativeWidgetKind = 'media' | 'clock' | 'study';

export function detectNativeWidgetKind(appName: string): NativeWidgetKind | null {
  const n = (appName || '').toLowerCase();
  if (/(音乐|歌曲|歌单|音频|遥控|music|audio|player|spotify)/.test(n)) return 'media';
  if (/(时钟|番茄|专注|计时|倒计时|clock|timer)/.test(n)) return 'clock';
  if (/(复习|轮习|学习看板|studyloop)/.test(n)) return 'study';
  return null;
}

function isRenderPaused(): boolean {
  return (
    document.hidden ||
    (typeof document.body !== 'undefined' &&
      document.body.classList.contains('webbox-anims-paused'))
  );
}

function toThumbnailSrc(raw?: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith('data:')) return raw;
  return `data:image/jpeg;base64,${raw}`;
}

function formatMediaTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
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
  const [displayPos, setDisplayPos] = useState(0);

  const pollMedia = useCallback(async () => {
    try {
      const info = await api.getMediaInfo();
      setMedia(info);
      setDisplayPos(Number.isFinite(info?.position) ? Math.max(0, info.position) : 0);
    } catch {
      // ignore outside desktop media host
    }
  }, []);

  useEffect(() => {
    void pollMedia();
    const timer = window.setInterval(() => {
      if (!isRenderPaused()) void pollMedia();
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

  const isPlaying = Boolean(media?.ok && media.playing);
  const duration = media?.ok && Number.isFinite(media.duration) ? Math.max(0, media.duration) : 0;

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      if (isRenderPaused()) return;
      setDisplayPos((prev) => (duration > 0 ? Math.min(duration, prev + 1) : prev + 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying, duration]);

  const sendControl = async (action: 'prev' | 'play_pause' | 'next') => {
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

  const subtitle = media?.artist || media?.app_name || appName;
  const progressWidth =
    duration > 0 ? Math.max(0, Math.min(1000, Math.round((displayPos / duration) * 1000))) : 0;

  return (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="flex items-center gap-3 pr-8">
        <div className="widget-art-box">
          {thumbSrc ? (
            <img
              src={thumbSrc}
              alt=""
              draggable={false}
              className="widget-art-img h-full w-full object-cover"
            />
          ) : (
            <AppEmblem name={appName} iconSrc={iconSrc} pluginSvg={pluginSvg} />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[14.5px] leading-snug font-semibold tracking-tight text-[var(--ink-primary)]">
            {media?.title}
          </span>
          <span className="truncate text-[12px] leading-snug text-[var(--ink-secondary)]">
            {subtitle}
          </span>
        </div>
      </div>

      <div className="mt-auto flex flex-col gap-2.5">
        {duration > 0 && (
          <svg
            viewBox="0 0 1000 3"
            preserveAspectRatio="none"
            className="h-[3px] w-full overflow-hidden rounded-full"
            aria-hidden
          >
            <rect x="0" y="0" width="1000" height="3" rx="1.5" className="widget-progress-track" />
            {progressWidth > 0 && (
              <rect
                x="0"
                y="0"
                width={progressWidth}
                height="3"
                rx="1.5"
                className="widget-progress-fill"
              />
            )}
          </svg>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
              {duration > 0
                ? `${formatMediaTime(displayPos)} / ${formatMediaTime(duration)}`
                : isPlaying
                  ? '播放中'
                  : '已暂停'}
            </span>
            {badges}
          </div>

          <div className="flex shrink-0 items-center gap-1" data-no-drag="true">
            <button
              type="button"
              aria-label="上一曲"
              onClick={(e) => {
                e.stopPropagation();
                void sendControl('prev');
              }}
              className="widget-transport-ghost"
            >
              <PrevTrackGlyph className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={isPlaying ? '暂停' : '播放'}
              onClick={(e) => {
                e.stopPropagation();
                void sendControl('play_pause');
              }}
              className="widget-transport-primary"
            >
              <span key={isPlaying ? 'pause' : 'play'} className="icon-swap-in inline-flex">
                {isPlaying ? (
                  <PauseGlyph className="size-3.5" />
                ) : (
                  <PlayGlyph className="size-3.5" />
                )}
              </span>
            </button>
            <button
              type="button"
              aria-label="下一曲"
              onClick={(e) => {
                e.stopPropagation();
                void sendControl('next');
              }}
              className="widget-transport-ghost"
            >
              <NextTrackGlyph className="size-3.5" />
            </button>
          </div>
        </div>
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
      if (!isRenderPaused()) setNow(new Date());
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
