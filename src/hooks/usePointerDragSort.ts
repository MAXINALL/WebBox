import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

const DRAG_THRESHOLD = 6;

export interface DropOrigin {
  id: string;
  left: number;
  top: number;
}

interface DragSnapshot {
  id: string;
  sectionIds: string[];
  currentIds: string[];
  container: HTMLElement;
  startX: number;
  startY: number;
  originLeft: number;
  originTop: number;
  lastX: number;
  lastY: number;
  width: number;
  height: number;
  moved: boolean;
}

function applyFloatingCoords(el: HTMLElement, x: number, y: number, w: number, h: number) {
  el.style.setProperty('--drag-x', `${Math.round(x)}px`);
  el.style.setProperty('--drag-y', `${Math.round(y)}px`);
  el.style.setProperty('--drag-w', `${Math.round(w)}px`);
  el.style.setProperty('--drag-h', `${Math.round(h)}px`);
}

export function usePointerDragSort(onReorder: (orderedIds: string[]) => void) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);

  const dragRef = useRef<DragSnapshot | null>(null);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const dropOriginRef = useRef<DropOrigin | null>(null);
  const suppressClickRef = useRef(false);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const setFloatingEl = useCallback((el: HTMLDivElement | null) => {
    floatingRef.current = el;
    const d = dragRef.current;
    if (el && d) {
      applyFloatingCoords(el, d.lastX, d.lastY, d.width, d.height);
    }
  }, []);

  useEffect(() => {
    const handleMove = (e: globalThis.PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;

      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      d.lastX = d.originLeft + dx;
      d.lastY = d.originTop + dy;

      if (!d.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        d.moved = true;
        suppressClickRef.current = true;
        setDraggingId(d.id);
        setPreviewOrder(d.currentIds);
      }

      if (floatingRef.current) {
        applyFloatingCoords(floatingRef.current, d.lastX, d.lastY, d.width, d.height);
      }

      const sectionSet = new Set(d.sectionIds);
      const cards = Array.from(d.container.querySelectorAll<HTMLElement>('[data-card-id]')).filter(
        (el) => Boolean(el.dataset.cardId && sectionSet.has(el.dataset.cardId)),
      );
      if (cards.length < 2) return;

      let targetIdx = cards.length - 1;
      for (let i = 0; i < cards.length; i++) {
        const r = cards[i].getBoundingClientRect();
        const midY = r.top + r.height / 2;
        const midX = r.left + r.width / 2;
        if (
          e.clientY < midY - r.height * 0.25 ||
          (Math.abs(e.clientY - midY) <= r.height * 0.5 && e.clientX < midX)
        ) {
          targetIdx = i;
          break;
        }
      }

      const oldIdx = d.currentIds.indexOf(d.id);
      if (oldIdx !== -1 && targetIdx !== oldIdx) {
        const next = [...d.currentIds];
        const [moved] = next.splice(oldIdx, 1);
        next.splice(targetIdx, 0, moved);
        d.currentIds = next;
        setPreviewOrder(next);
      }
    };

    const finishDrag = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;

      if (d.moved) {
        dropOriginRef.current = { id: d.id, left: d.lastX, top: d.lastY };
        const changed = d.currentIds.some((id, idx) => id !== d.sectionIds[idx]);
        if (changed) {
          onReorderRef.current(d.currentIds);
        }
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 50);
      }

      setDraggingId(null);
      setPreviewOrder(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, []);

  const beginPointerCandidate = useCallback(
    (
      e: ReactPointerEvent<HTMLElement>,
      id: string,
      container: HTMLElement | null,
      sectionIds: string[],
    ) => {
      if (e.button !== 0 || !container || sectionIds.length < 2) return;
      const path = e.nativeEvent.composedPath?.() ?? [e.target];
      for (const node of path) {
        if (
          node instanceof Element &&
          node.matches('button, a, input, select, textarea, .card-corner-btn, [data-no-drag]')
        ) {
          return;
        }
        if (node === e.currentTarget) break;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      dropOriginRef.current = null;
      dragRef.current = {
        id,
        sectionIds,
        currentIds: [...sectionIds],
        container,
        startX: e.clientX,
        startY: e.clientY,
        originLeft: rect.left,
        originTop: rect.top,
        lastX: rect.left,
        lastY: rect.top,
        width: rect.width,
        height: rect.height,
        moved: false,
      };
    },
    [],
  );

  const shouldSuppressClick = useCallback(() => suppressClickRef.current, []);

  return {
    draggingId,
    previewOrder,
    setFloatingEl,
    dropOriginRef,
    beginPointerCandidate,
    shouldSuppressClick,
  };
}
