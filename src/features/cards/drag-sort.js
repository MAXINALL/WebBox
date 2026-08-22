import { api } from '../../ipc.js';

let dragStart = null;
let dragLock = false;
let suppressClickOnce = false;
let reorderHandler = null;
const DRAG_THRESHOLD = 6;

export function setReorderHandler(fn) {
  reorderHandler = fn;
}

export function isDragLocked() {
  return dragLock;
}

export function onCardPointerDown(e) {
  if (dragStart) return;
  if (
    e.target.closest('button') ||
    e.target.closest('.card-more-dropdown') ||
    e.target.closest('[data-mw-act]') ||
    e.target.closest('.card-badge')
  ) {
    return;
  }
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  const card = e.currentTarget;
  try { card.setPointerCapture(e.pointerId); } catch (_) {}
  dragStart = {
    card,
    x: e.clientX,
    y: e.clientY,
    pointerId: e.pointerId,
    moved: false,
    placeholder: null,
  };

  window.addEventListener('pointermove', onCardPointerMove);
  window.addEventListener('pointerup', onCardPointerUp);
  window.addEventListener('pointercancel', onCardPointerCancel);
}

function onCardPointerMove(e) {
  if (!dragStart || e.pointerId !== dragStart.pointerId) return;
  const dx = e.clientX - dragStart.x;
  const dy = e.clientY - dragStart.y;

  if (!dragStart.moved) {
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    beginDrag();
  }

  const card = dragStart.card;
  card.style.translate = `${dx}px ${dy}px`;
  updatePlaceholder(e.clientX, e.clientY);
}

function beginDrag() {
  const card = dragStart.card;
  clearFlipAnim(card);
  const rect = card.getBoundingClientRect();
  dragStart.moved = true;
  dragStart.phIndex = -1;

  document.querySelectorAll('.card-more-dropdown.show').forEach(d => d.classList.remove('show'));

  const ph = document.createElement('div');
  ph.className = 'card-placeholder';
  ph.style.width = rect.width + 'px';
  ph.style.height = rect.height + 'px';
  card.parentNode.insertBefore(ph, card);
  dragStart.placeholder = ph;

  document.body.appendChild(card);
  try { card.setPointerCapture(dragStart.pointerId); } catch (_) {}
  card.classList.add('dragging');
  card.style.position = 'fixed';
  card.style.margin = '0';
  card.style.width = rect.width + 'px';
  card.style.height = rect.height + 'px';
  card.style.left = rect.left + 'px';
  card.style.top = rect.top + 'px';
  card.style.zIndex = '9999';
  card.style.pointerEvents = 'none';
  card.style.scale = '1.03';

  dragLock = true;
  suppressClickOnce = true;
  document.addEventListener('click', suppressClickHandler, true);
}

function suppressClickHandler(e) {
  if (!suppressClickOnce) return;
  e.stopPropagation();
  e.preventDefault();
  suppressClickOnce = false;
  document.removeEventListener('click', suppressClickHandler, true);
}

function clearFlipAnim(el) {
  if (el._flipTimer) {
    clearTimeout(el._flipTimer);
    el._flipTimer = null;
  }
  el.style.transition = '';
  el.style.transform = '';
}

function updatePlaceholder(x, y) {
  const container = document.getElementById('app-list');
  const ph = dragStart.placeholder;
  if (!container || !ph) return;
  const siblings = Array.from(container.querySelectorAll('.app-card'));

  let targetIndex = siblings.length;
  for (let i = 0; i < siblings.length; i++) {
    const r = siblings[i].getBoundingClientRect();
    const midY = r.top + r.height / 2;
    const midX = r.left + r.width / 2;
    if (y < midY || (Math.abs(y - midY) <= r.height / 2 && x < midX)) {
      targetIndex = i;
      break;
    }
  }

  if (targetIndex === dragStart.phIndex) return;
  dragStart.phIndex = targetIndex;

  const moving = siblings.concat(ph);
  const firstRects = new Map();
  moving.forEach(el => firstRects.set(el, el.getBoundingClientRect()));

  if (targetIndex >= siblings.length) {
    container.appendChild(ph);
  } else {
    container.insertBefore(ph, siblings[targetIndex]);
  }

  moving.forEach(el => {
    const first = firstRects.get(el);
    const last = el.getBoundingClientRect();
    const dx = first.left - last.left;
    const dy = first.top - last.top;
    if (dx === 0 && dy === 0) return;
    if (el._flipTimer) clearTimeout(el._flipTimer);
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    void el.offsetWidth;
    requestAnimationFrame(() => {
      el.style.transition = 'transform 220ms cubic-bezier(0.2, 0, 0, 1)';
      el.style.transform = '';
    });
    el._flipTimer = setTimeout(() => {
      el.style.transition = '';
      el.style.transform = '';
      el._flipTimer = null;
    }, 260);
  });
}

function onCardPointerUp(e) {
  if (dragStart && e.pointerId !== dragStart.pointerId) return;
  endDrag(true);
}

function onCardPointerCancel(e) {
  if (dragStart && e.pointerId !== dragStart.pointerId) return;
  endDrag(true);
}

function endDrag(persist) {
  window.removeEventListener('pointermove', onCardPointerMove);
  window.removeEventListener('pointerup', onCardPointerUp);
  window.removeEventListener('pointercancel', onCardPointerCancel);

  const start = dragStart;
  dragStart = null;
  if (!start || !start.moved) return;

  const card = start.card;
  const ph = start.placeholder;

  if (ph && ph.parentNode) {
    const from = card.getBoundingClientRect();
    ph.parentNode.insertBefore(card, ph);
    ph.remove();
    card.classList.remove('dragging');
    card.style.position = '';
    card.style.margin = '';
    card.style.width = '';
    card.style.height = '';
    card.style.left = '';
    card.style.top = '';
    card.style.zIndex = '';
    card.style.pointerEvents = '';
    card.style.translate = '';
    card.style.scale = '';
    const to = card.getBoundingClientRect();
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    if (card._flipTimer) clearTimeout(card._flipTimer);
    card.style.transition = 'none';
    card.style.transform = `translate(${dx}px, ${dy}px) scale(1.03)`;
    void card.offsetWidth;
    requestAnimationFrame(() => {
      card.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
      card.style.transform = '';
    });
    card._flipTimer = setTimeout(() => {
      card.style.transition = '';
      card.style.transform = '';
      card._flipTimer = null;
    }, 320);
  }

  dragLock = false;
  setTimeout(() => {
    suppressClickOnce = false;
    document.removeEventListener('click', suppressClickHandler, true);
  }, 0);

  if (!persist) return;

  const container = document.getElementById('app-list');
  const newFilteredIds = Array.from(container.querySelectorAll('.app-card')).map(c => c.getAttribute('data-app-id'));
  
  if (typeof reorderHandler === 'function') {
    reorderHandler(newFilteredIds);
  }
}
