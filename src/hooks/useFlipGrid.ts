import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { DropOrigin } from '@/hooks/usePointerDragSort';
import { getFlipEasing, isMotionReduced } from '@/utils/motion';

export function useFlipGrid(
  containerRef: RefObject<HTMLElement | null>,
  depsKey: string,
  skipId?: string | null,
  dropOriginRef?: RefObject<DropOrigin | null>,
) {
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const animsRef = useRef<WeakMap<Element, Animation>>(new WeakMap());

  useEffect(() => {
    const handleResize = () => {
      prevRectsRef.current.clear();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-card-id]'));
    for (const el of nodes) {
      animsRef.current.get(el)?.cancel();
      animsRef.current.delete(el);
    }

    const nextRects = new Map<string, DOMRect>();
    const prevRects = prevRectsRef.current;
    const reduced = isMotionReduced();
    const dropOrigin = !skipId ? dropOriginRef?.current : null;
    if (dropOrigin && dropOriginRef) {
      dropOriginRef.current = null;
    }

    for (const el of nodes) {
      const id = el.dataset.cardId;
      if (!id) continue;
      const rect = el.getBoundingClientRect();
      nextRects.set(id, rect);

      if (reduced || id === skipId) continue;

      const from =
        dropOrigin && dropOrigin.id === id
          ? { left: dropOrigin.left, top: dropOrigin.top }
          : prevRects.get(id);
      if (!from) continue;

      const dx = from.left - rect.left;
      const dy = from.top - rect.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;

      const anim = el.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        {
          duration: dropOrigin && dropOrigin.id === id ? 230 : 280,
          easing: getFlipEasing(),
        },
      );
      animsRef.current.set(el, anim);
    }

    prevRectsRef.current = nextRects;
  }, [containerRef, depsKey, skipId, dropOriginRef]);
}
