import { useLayoutEffect, useRef, useState } from 'react';
import { isMotionReduced } from '@/utils/motion';

export type MenuOrigin = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface MenuPosition {
  x: number;
  y: number;
  origin: MenuOrigin;
}

export function useAnimatedMenu<T>(
  state: T | null,
  positioner: (state: T, el: HTMLElement) => MenuPosition,
) {
  const [rendered, setRendered] = useState<T | null>(state);
  const [closing, setClosing] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const positionerRef = useRef(positioner);
  positionerRef.current = positioner;

  useLayoutEffect(() => {
    if (state) {
      setClosing(false);
      setRendered(state);
      return;
    }
    if (!rendered) return;

    const el = menuRef.current;
    if (!el || isMotionReduced()) {
      setClosing(false);
      setRendered(null);
      return;
    }

    let cancelled = false;
    setClosing(true);

    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      const animations = el.getAnimations();
      if (animations.length === 0) {
        setClosing(false);
        setRendered(null);
        return;
      }
      void Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise<void>((resolve) => window.setTimeout(resolve, 170)),
      ]).then(() => {
        if (cancelled) return;
        setClosing(false);
        setRendered(null);
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [state, rendered]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || !rendered) return;
    const { x, y, origin } = positionerRef.current(rendered, el);
    el.style.setProperty('--ctx-x', `${Math.round(x)}px`);
    el.style.setProperty('--ctx-y', `${Math.round(y)}px`);
    el.dataset.origin = origin;
  }, [rendered]);

  return {
    menuRef,
    rendered,
    closing,
  };
}
