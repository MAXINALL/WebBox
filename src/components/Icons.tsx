export function BrandMark({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <rect x="3.5" y="3.5" width="7.2" height="7.2" rx="1.8" stroke="currentColor" strokeWidth="1.7" />
      <rect x="13.3" y="3.5" width="7.2" height="7.2" rx="1.8" stroke="currentColor" strokeWidth="1.7" />
      <rect x="3.5" y="13.3" width="7.2" height="7.2" rx="1.8" stroke="currentColor" strokeWidth="1.7" />
      <rect x="13.3" y="13.3" width="7.2" height="7.2" rx="1.8" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

export function AppMark({ className = 'size-[18px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <rect x="4" y="4.5" width="16" height="15" rx="3.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M4 9.5H20" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="7.5" cy="7" r="0.8" fill="currentColor" />
      <circle cx="10.2" cy="7" r="0.8" fill="currentColor" />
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
      <circle cx="4.8" cy="10" r="1.35" />
      <circle cx="10" cy="10" r="1.35" />
      <circle cx="15.2" cy="10" r="1.35" />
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
