import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  const menuRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value) || options[0];

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !menuRef.current) return;
    const tRect = triggerRef.current.getBoundingClientRect();
    const mRect = menuRef.current.getBoundingClientRect();
    const pad = 10;
    const x = Math.min(tRect.right - mRect.width, window.innerWidth - mRect.width - pad);
    const y = Math.min(tRect.bottom + 6, window.innerHeight - mRect.height - pad);
    menuRef.current.style.setProperty('--ctx-x', `${Math.max(pad, x)}px`);
    menuRef.current.style.setProperty('--ctx-y', `${Math.max(pad, y)}px`);
  }, [open]);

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
        <ChevronDownGlyph className="size-3.5 opacity-60" />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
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
