import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

const DRAG_THRESHOLD = 6;

interface DragSnapshot {
  id: string;
  sectionIds: string[];
  currentIds: string[];
  container: HTMLElement;
  startX: number;
  startY: number;
  originLeft: number;
  originTop: number;
  width: number;
  height: number;
  moved: boolean;
}

export interface ActiveDragPreview {
  id: string;
  label: string;
}

export function usePointerDragSort(onReorder: (orderedIds: string[]) => void) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragLabel, setDragLabel] = useState<string>('');
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);

  const dragRef = useRef<DragSnapshot | null>(null);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const updateFloatingPosition = useCallback((x: number, y: number, w: number, h: number) => {
    const el = floatingRef.current;
    if (!el) return;
    el.style.setProperty('--drag-x', `${Math.round(x)}px`);
    el.style.setProperty('--drag-y', `${Math.round(y)}px`);
    el.style.setProperty('--drag-w', `${Math.round(w)}px`);
    el.style.setProperty('--drag-h', `${Math.round(h)}px`);
  }, []);

  useEffect(() => {
    if (!draggingId || !dragRef.current) return;
    const d = dragRef.current;
    updateFloatingPosition(d.originLeft, d.originTop, d.width, d.height);
  }, [draggingId, updateFloatingPosition]);

  useEffect(() => {
    const handleMove = (e: globalThis.PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;

      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;

      if (!d.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        d.moved = true;
        suppressClickRef.current = true;
        setDraggingId(d.id);
        setPreviewOrder(d.currentIds);
      }

      updateFloatingPosition(d.originLeft + dx, d.originTop + dy, d.width, d.height);

      const cards = Array.from(d.container.querySelectorAll<HTMLElement>('[data-card-id]'));
      if (cards.length < 2) return;

      let targetIdx = cards.length - 1;
      for (let i = 0; i < cards.length; i++) {
        const r = cards[i].getBoundingClientRect();
        const midY = r.top + r.height / 2;
        const midX = r.left + r.width / 2;
        if (e.clientY < midY - r.height * 0.25 || (Math.abs(e.clientY - midY) <= r.height * 0.5 && e.clientX < midX)) {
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
        const changed = d.currentIds.some((id, idx) => id !== d.sectionIds[idx]);
        if (changed) {
          onReorderRef.current(d.currentIds);
        }
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 50);
      }

      setDraggingId(null);
      setDragLabel('');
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
  }, [updateFloatingPosition]);

  const beginPointerCandidate = useCallback(
    (
      e: ReactPointerEvent<HTMLElement>,
      id: string,
      label: string,
      container: HTMLElement | null,
      sectionIds: string[],
    ) => {
      if (e.button !== 0 || !container) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'button, a, input, select, textarea, .card-corner-btn, [data-no-drag], [data-mw-act]',
        )
      ) {
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      setDragLabel(label);
      dragRef.current = {
        id,
        sectionIds,
        currentIds: [...sectionIds],
        container,
        startX: e.clientX,
        startY: e.clientY,
        originLeft: rect.left,
        originTop: rect.top,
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
    dragLabel,
    previewOrder,
    floatingRef,
    beginPointerCandidate,
    shouldSuppressClick,
  };
}
