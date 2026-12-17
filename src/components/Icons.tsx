export function BrandMark({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" fill="currentColor" className={className} aria-hidden>
      <path d="M910.222222 256a28.444444 28.444444 0 0 1 28.444445 28.444444v568.888889a85.333333 85.333333 0 0 1-85.333334 85.333334H199.111111a85.333333 85.333333 0 0 1-85.333333-85.333334V284.444444a28.444444 28.444444 0 0 1 28.444444-28.444444h768z m-234.666666 256h-298.666667a35.555556 35.555556 0 0 0 0 71.111111h298.666667a35.555556 35.555556 0 0 0 0-71.111111z" />
      <path d="M760.888889 81.777778c8.021333 0 15.701333 3.015111 21.560889 8.362666l2.787555 2.844445L930.133333 262.883556a32 32 0 0 1-46.108444 44.259555l-2.588445-2.702222-135.338666-158.634667H306.318222l-135.196444 158.890667c-10.638222 12.487111-28.814222 14.791111-42.126222 5.859555l-2.986667-2.247111a32 32 0 0 1-5.888-42.126222l2.275555-2.986667 144.782223-170.126222c5.205333-6.115556 12.515556-10.012444 20.394666-11.008l3.982223-0.256h469.333333z" />
    </svg>
  );
}

type SemanticKind =
  | 'music'
  | 'clock'
  | 'code'
  | 'activity'
  | 'book'
  | 'finance'
  | 'tool'
  | 'compass'
  | 'layers'
  | 'globe';

function detectSemanticKind(appName: string): SemanticKind {
  const n = (appName || '').toLowerCase();
  if (/(音乐|歌曲|歌单|播客|音频|遥控|music|audio|player|spotify)/.test(n)) return 'music';
  if (/(锻炼|运动|健康|健身|跑步|训练|workout|fit|health)/.test(n)) return 'activity';
  if (/(刷题|题库|客观题|试题|习题|考试|代码|开发|编程|code|quiz)/.test(n)) return 'code';
  if (/(专注|番茄|时钟|计时|倒计时|timer|clock)/.test(n)) return 'clock';
  if (/(阅读|图书|小说|日记|英语|词汇|词|书|book|note)/.test(n)) return 'book';
  if (/(账本|记账|财富|钱包|理财|money|budget)/.test(n)) return 'finance';
  if (/(工具|计算|转换|设置|配置|tool|calc)/.test(n)) return 'tool';

  const fallbacks: SemanticKind[] = ['compass', 'layers', 'globe'];
  let hash = 0;
  for (let i = 0; i < n.length; i++) {
    hash = n.charCodeAt(i) + ((hash << 5) - hash);
  }
  return fallbacks[Math.abs(hash) % fallbacks.length];
}

export function AppSemanticMark({
  name,
  className = 'size-5',
}: {
  name: string;
  className?: string;
}) {
  const kind = detectSemanticKind(name);

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {kind === 'music' && (
        <>
          <path d="M9 18V5l11-2v13" />
          <circle cx="6.5" cy="18" r="2.5" />
          <circle cx="17.5" cy="16" r="2.5" />
        </>
      )}
      {kind === 'clock' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.5V12l3 2" />
        </>
      )}
      {kind === 'code' && (
        <>
          <polyline points="16 17 21 12 16 7" />
          <polyline points="8 7 3 12 8 17" />
          <line x1="13.5" y1="5.5" x2="10.5" y2="18.5" />
        </>
      )}
      {kind === 'activity' && <polyline points="21.5 12 17.5 12 14.5 20 9.5 4 6.5 12 2.5 12" />}
      {kind === 'book' && (
        <>
          <path d="M2 4.5h6a3.5 3.5 0 0 1 3.5 3.5v11.5a2.5 2.5 0 0 0-2.5-2.5H2z" />
          <path d="M22 4.5h-6A3.5 3.5 0 0 0 12.5 8v11.5A2.5 2.5 0 0 1 15 17h7z" />
        </>
      )}
      {kind === 'finance' && (
        <>
          <rect x="3" y="6" width="18" height="13" rx="3" />
          <path d="M3 10.5h18" />
          <circle cx="16.5" cy="14.5" r="1" fill="currentColor" stroke="none" />
        </>
      )}
      {kind === 'tool' && (
        <>
          <line x1="4" y1="8" x2="20" y2="8" />
          <line x1="4" y1="16" x2="20" y2="16" />
          <circle cx="9" cy="8" r="2" fill="currentColor" />
          <circle cx="15" cy="16" r="2" fill="currentColor" />
        </>
      )}
      {kind === 'compass' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <polygon points="15.5 8.5 13.8 13.8 8.5 15.5 10.2 10.2 15.5 8.5" />
        </>
      )}
      {kind === 'layers' && (
        <>
          <polygon points="12 3 21 7.8 12 12.6 3 7.8 12 3" />
          <polyline points="3 12.2 12 17 21 12.2" />
          <polyline points="3 16.5 12 21.3 21 16.5" />
        </>
      )}
      {kind === 'globe' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
        </>
      )}
    </svg>
  );
}

export function PlusGlyph({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path d="M10 4.5V15.5M4.5 10H15.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function DotsGlyph({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className={className} aria-hidden>
      <circle cx="4.8" cy="10" r="1.3" />
      <circle cx="10" cy="10" r="1.3" />
      <circle cx="15.2" cy="10" r="1.3" />
    </svg>
  );
}

export function ChevronDownGlyph({ className = 'size-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path d="M5.5 7.8L10 12.3L14.5 7.8" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CheckGlyph({ className = 'size-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path d="M4.8 10.4L8.3 13.8L15.4 6.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SettingsGlyph({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 3.3V5M10 15V16.7M3.3 10H5M15 10H16.7M5.3 5.3L6.5 6.5M13.5 13.5L14.7 14.7M14.7 5.3L13.5 6.5M6.5 13.5L5.3 14.7"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BackGlyph({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path
        d="M12.5 4.8L7.3 10L12.5 15.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SunGlyph({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <circle cx="10" cy="10" r="3.4" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 2.8V4.4M10 15.6V17.2M2.8 10H4.4M15.6 10H17.2M4.9 4.9L6 6M14 14L15.1 15.1M15.1 4.9L14 6M6 14L4.9 15.1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function MoonGlyph({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path
        d="M15.8 12.6A6.5 6.5 0 0 1 7.4 4.2a6.5 6.5 0 1 0 8.4 8.4Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FolderGlyph({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <path
        d="M3.5 6.5A2 2 0 0 1 5.5 4.5H9.5L11.5 7H18.5A2 2 0 0 1 20.5 9V17.5A2 2 0 0 1 18.5 19.5H5.5A2 2 0 0 1 3.5 17.5V6.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MinimizeGlyph() {
  return (
    <svg width="10" height="1" viewBox="0 0 10 1" fill="none" aria-hidden>
      <line x1="0" y1="0.5" x2="10" y2="0.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function MaximizeGlyph({ maximized }: { maximized: boolean }) {
  if (maximized) {
    return (
      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden>
        <path d="M3.5 1.5h7v7h-7z" stroke="currentColor" strokeWidth="1.2" />
        <path d="M1.5 3.5v7h7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden>
      <rect x="0.7" y="0.7" width="8.6" height="8.6" rx="1" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function CloseGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden>
      <path d="M1 1L9 9M9 1L1 9" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}
