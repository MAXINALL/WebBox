import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnimatedMenu, type MenuOrigin } from '@/hooks/useAnimatedMenu';
import { CheckGlyph, ChevronDownGlyph } from './Icons';

export interface CompactSelectOption {
  value: string;
  label: string;
}

export function CompactSelect({
  ariaLabel,
  value,
  options,
  onValueChange,
}: {
  ariaLabel: string;
  value: string;
  options: CompactSelectOption[];
  onValueChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.value === value) || options[0];

  const { menuRef, rendered, closing } = useAnimatedMenu(open ? true : null, (_state, el) => {
    const tRect = triggerRef.current?.getBoundingClientRect();
    const mRect = el.getBoundingClientRect();
    const pad = 10;
    if (!tRect) return { x: pad, y: pad, origin: 'top-right' as MenuOrigin };

    const x = Math.max(pad, Math.min(tRect.right - mRect.width, window.innerWidth - mRect.width - pad));
    const flipUp = window.innerHeight - tRect.bottom - pad < mRect.height && tRect.top > mRect.height + pad;
    const rawY = flipUp ? tRect.top - mRect.height - 6 : tRect.bottom + 6;
    const y = Math.max(pad, Math.min(rawY, window.innerHeight - mRect.height - pad));
    return { x, y, origin: flipUp ? 'bottom-right' : 'top-right' };
  });

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="quiet-btn"
      >
        <span className="max-w-36 truncate">{current?.label || value}</span>
        <ChevronDownGlyph className="select-chevron size-3.5 opacity-60" />
      </button>

      {rendered &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            data-closing={closing ? 'true' : undefined}
            onClick={(e) => e.stopPropagation()}
            className="glass-context-menu min-w-[152px]"
          >
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    setOpen(false);
                    onValueChange(opt.value);
                  }}
                  className="ctx-item"
                >
                  <span className="truncate">{opt.label}</span>
                  {selected && <CheckGlyph className="size-3.5 opacity-80" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
