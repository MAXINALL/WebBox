export function BrandMark({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" fill="currentColor" className={className} aria-hidden>
      <path d="M910.222222 256a28.444444 28.444444 0 0 1 28.444445 28.444444v568.888889a85.333333 85.333333 0 0 1-85.333334 85.333334H199.111111a85.333333 85.333333 0 0 1-85.333333-85.333334V284.444444a28.444444 28.444444 0 0 1 28.444444-28.444444h768z m-234.666666 256h-298.666667a35.555556 35.555556 0 0 0 0 71.111111h298.666667a35.555556 35.555556 0 0 0 0-71.111111z" />
      <path d="M760.888889 81.777778c8.021333 0 15.701333 3.015111 21.560889 8.362666l2.787555 2.844445L930.133333 262.883556a32 32 0 0 1-46.108444 44.259555l-2.588445-2.702222-135.338666-158.634667H306.318222l-135.196444 158.890667c-10.638222 12.487111-28.814222 14.791111-42.126222 5.859555l-2.986667-2.247111a32 32 0 0 1-5.888-42.126222l2.275555-2.986667 144.782223-170.126222c5.205333-6.115556 12.515556-10.012444 20.394666-11.008l3.982223-0.256h469.333333z" />
    </svg>
  );
}

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
  'defs',
  'clippath',
  'lineargradient',
  'radialgradient',
  'stop',
  'title',
  'mask',
]);

export function sanitizeSvgMarkup(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(raw.trim(), 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') return null;

    const cleanNode = (el: Element) => {
      const children = Array.from(el.children);
      for (const child of children) {
        if (!ALLOWED_SVG_TAGS.has(child.tagName.toLowerCase())) {
          child.remove();
        } else {
          cleanNode(child);
        }
      }

      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (
          name.startsWith('on') ||
          name === 'style' ||
          ((name === 'href' || name === 'xlink:href') &&
            (val.startsWith('javascript:') ||
              val.startsWith('vbscript:') ||
              (val.startsWith('data:') && !val.startsWith('data:image/'))))
        ) {
          el.removeAttribute(attr.name);
        }
      }
    };

    cleanNode(root);
    return new XMLSerializer().serializeToString(root);
  } catch {
    return null;
  }
}

export function AppEmblem({
  iconSrc,
  pluginSvg,
  compact = false,
}: {
  name?: string;
  iconSrc?: string | null;
  pluginSvg?: string | null;
  compact?: boolean;
}) {
  if (iconSrc) {
    return (
      <span className="app-emblem">
        <img
          src={iconSrc}
          alt=""
          draggable={false}
          className={
            compact ? 'size-5 rounded-[5px] object-contain' : 'size-7 rounded-[7px] object-contain'
          }
        />
      </span>
    );
  }

  const safeSvg = pluginSvg ? sanitizeSvgMarkup(pluginSvg) : null;
  if (safeSvg) {
    return (
      <span
        className={`app-emblem ${compact ? '[&>svg]:size-5' : '[&>svg]:size-6'}`}
        dangerouslySetInnerHTML={{ __html: safeSvg }}
      />
    );
  }

  return (
    <span className="app-emblem">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={compact ? 'size-5' : 'size-6'}
        aria-hidden
      >
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" fill="currentColor" fillOpacity="0.16" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" fill="currentColor" fillOpacity="0.16" />
      </svg>
    </span>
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
