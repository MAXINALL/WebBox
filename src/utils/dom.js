/**
 * DOM 与字符串安全转义工具
 */

export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatBytes(bytes) {
  if (bytes === undefined || bytes === null) return '-';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export function closeModalWithAnimation(modalEl, onClosed) {
  if (!modalEl) return;
  modalEl.classList.add('is-closing');
  setTimeout(() => {
    modalEl.classList.remove('is-closing', 'is-flex', 'is-active');
    modalEl.classList.add('is-hidden');
    if (typeof onClosed === 'function') onClosed();
  }, 150);
}
