/**
 * DOM、安全转义与原生 Top-Layer 对话框工具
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

let _supportsTopLayerExit;
function canTransitionDisplay() {
  if (_supportsTopLayerExit !== undefined) return _supportsTopLayerExit;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = 'none';
  _supportsTopLayerExit = getComputedStyle(probe).display === 'block';
  probe.remove();
  return _supportsTopLayerExit;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

export function openDialog(dialogEl) {
  if (!dialogEl) return;
  dialogEl.removeAttribute('data-closing');
  dialogEl.returnValue = '';
  if (!dialogEl.open && typeof dialogEl.showModal === 'function') {
    dialogEl.showModal();
  }
}

export async function closeDialog(dialogEl, returnValue = '') {
  if (!dialogEl || !dialogEl.open) return;
  if (!supportsTopLayerExit()) {
    dialogEl.setAttribute('data-closing', '');
    const animations = dialogEl.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400)),
      ]);
    }
    if (!dialogEl.hasAttribute('data-closing')) return;
    dialogEl.removeAttribute('data-closing');
  }
  if (dialogEl.open) {
    dialogEl.close(returnValue);
  }
  dialogEl.returnValue = '';
}

export function initDialogLightDismiss() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const isOutside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, dialog)) {
        closeDialog(dialog);
      }
    });
  }
}

/**
 * 基于原生 #confirm-modal 的轻量确认对话框
 */
export function confirmDialog({ title = '确认操作', message = '', confirmText = '确认', danger = false } = {}) {
  const dialog = document.getElementById('confirm-modal');
  const titleEl = document.getElementById('confirm-title');
  const msgEl = document.getElementById('confirm-message');
  const cancelBtn = document.getElementById('btn-confirm-cancel');
  const okBtn = document.getElementById('btn-confirm-ok');

  if (!dialog || !cancelBtn || !okBtn) {
    return Promise.resolve(window.confirm(message || title));
  }

  titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.textContent = confirmText;
  okBtn.classList.toggle('btn-danger-fill', Boolean(danger));

  return new Promise((resolve) => {
    const ac = new AbortController();
    const finish = async (accepted) => {
      ac.abort();
      await closeDialog(dialog);
      resolve(accepted);
    };

    cancelBtn.addEventListener('click', () => finish(false), { signal: ac.signal });
    okBtn.addEventListener('click', () => finish(true), { signal: ac.signal });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(false);
    }, { signal: ac.signal });

    openDialog(dialog);
    if (danger) {
      cancelBtn.focus();
    } else {
      okBtn.focus();
    }
  });
}
