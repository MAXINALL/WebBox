import { api } from '../../ipc.js';
import { escapeHtml, formatBytes, closeModalWithAnimation } from '../../utils/dom.js';
import { bus } from '../../utils/event-bus.js';
import { showToast } from '../../utils/logger.js';
import { getCachedRunning, renderAppList } from './app-manager.js';

let modalAbortController = null;
let mobileModalAC = null;

export function openMobileConnectModal(lanUrl) {
  const qrModal = document.getElementById('mobile-connect-modal');
  const qrImg = document.getElementById('mobile-connect-qr');
  const urlInput = document.getElementById('mobile-connect-url-input');
  const closeBtn = document.getElementById('btn-mobile-connect-close');
  const copyBtn = document.getElementById('btn-mobile-connect-copy');

  if (!qrModal || !qrImg || !urlInput) return;

  urlInput.value = lanUrl;
  qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(lanUrl)}`;
  qrModal.classList.remove('is-hidden');
  qrModal.classList.add('is-flex');

  if (mobileModalAC) mobileModalAC.abort();
  mobileModalAC = new AbortController();
  const { signal } = mobileModalAC;

  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(lanUrl);
        copyBtn.textContent = '已复制!';
        setTimeout(() => { copyBtn.textContent = '复制'; }, 1500);
      } catch (err) {
        showToast('复制链接失败', 'error');
      }
    }, { signal });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      if (mobileModalAC) {
        mobileModalAC.abort();
        mobileModalAC = null;
      }
      closeModalWithAnimation(qrModal);
    }, { signal });
  }
}

export function openAppSettings(app) {
  const modal = document.getElementById('settings-modal');
  const nameInput = document.getElementById('settings-app-name');
  const groupInput = document.getElementById('settings-app-group');
  const backupNowBtn = document.getElementById('btn-settings-backup-now');
  const backupStatus = document.getElementById('settings-backup-status');
  const lanSection = document.getElementById('settings-lan-section');
  const lanUrlCode = document.getElementById('settings-lan-url');
  const copyLanBtn = document.getElementById('btn-settings-copy-lan');
  const saveBtn = document.getElementById('btn-settings-save');
  const cancelBtn = document.getElementById('btn-settings-cancel');
  const restoreBtn = document.getElementById('btn-settings-restore-now');
  const shortcutBtn = document.getElementById('btn-settings-shortcut');
  const shortcutStatus = document.getElementById('settings-shortcut-status');

  const restoreExpandArea = document.getElementById('settings-restore-expand-area');
  const restoreSelect = document.getElementById('settings-restore-select');
  const restoreConfirmBtn = document.getElementById('btn-settings-restore-confirm');
  const restoreCancelBtn = document.getElementById('btn-settings-restore-cancel');

  if (!modal) return;

  if (modalAbortController) {
    modalAbortController.abort();
  }
  modalAbortController = new AbortController();
  const { signal } = modalAbortController;

  nameInput.value = app.name || '';
  if (groupInput) {
    groupInput.value = (app.tags && app.tags[0]) ? app.tags[0] : '';
  }
  backupStatus.textContent = '';
  backupStatus.className = 'status-msg';
  if (restoreExpandArea) {
    restoreExpandArea.classList.remove('is-flex');
    restoreExpandArea.classList.add('is-hidden');
  }
  if (shortcutStatus) {
    shortcutStatus.textContent = '';
    shortcutStatus.className = 'status-msg';
  }

  const cachedRunning = getCachedRunning();
  const runningApp = cachedRunning.find(r => r.id === app.id);
  if (runningApp && runningApp.lan_url) {
    lanSection.classList.remove('is-hidden');
    lanSection.classList.add('is-block');
    lanUrlCode.textContent = runningApp.lan_url;
  } else {
    lanSection.classList.remove('is-block');
    lanSection.classList.add('is-hidden');
  }

  const closeAndCleanup = () => {
    if (modalAbortController) {
      modalAbortController.abort();
      modalAbortController = null;
    }
    closeModalWithAnimation(modal);
  };

  if (cancelBtn) {
    cancelBtn.addEventListener('click', closeAndCleanup, { signal });
  }

  if (shortcutBtn) {
    shortcutBtn.addEventListener('click', async () => {
      if (shortcutStatus) {
        shortcutStatus.textContent = '创建中...';
        shortcutStatus.className = 'status-msg';
      }
      try {
        await api.createDesktopShortcut(app.id);
        if (shortcutStatus) {
          shortcutStatus.textContent = '快捷方式已创建于桌面';
          shortcutStatus.className = 'status-msg success';
        }
      } catch (e) {
        if (shortcutStatus) {
          shortcutStatus.textContent = `创建失败: ${e}`;
          shortcutStatus.className = 'status-msg error';
        }
      }
    }, { signal });
  }

  if (restoreBtn) {
    restoreBtn.addEventListener('click', async () => {
      if (!restoreExpandArea || !restoreSelect) return;

      let backups = [];
      try {
        backups = await api.listAppBackups(app.id);
      } catch (e) {
        showToast(`获取备份列表失败: ${e}`, 'error');
        return;
      }

      if (backups.length === 0) {
        showToast('暂无可用历史备份版本', 'warn');
        return;
      }

      restoreSelect.innerHTML = backups.map(b => {
        const sizeStr = formatBytes(b.size);
        return `<option value="${escapeHtml(b.folder_name)}">${escapeHtml(b.formatted_time)} (大小: ${sizeStr})</option>`;
      }).join('');

      restoreExpandArea.classList.remove('is-hidden');
      restoreExpandArea.classList.add('is-flex');
    }, { signal });
  }

  if (restoreCancelBtn) {
    restoreCancelBtn.addEventListener('click', () => {
      if (restoreExpandArea) {
        restoreExpandArea.classList.remove('is-flex');
        restoreExpandArea.classList.add('is-hidden');
      }
    }, { signal });
  }

  if (restoreConfirmBtn) {
    restoreConfirmBtn.addEventListener('click', async () => {
      const selectedFolder = restoreSelect.value;
      if (!selectedFolder) return;
      restoreConfirmBtn.disabled = true;
      backupStatus.textContent = '还原中...';
      backupStatus.className = 'status-msg';
      try {
        await api.restoreBackup(app.id, selectedFolder);
        if (restoreExpandArea) {
          restoreExpandArea.classList.remove('is-flex');
          restoreExpandArea.classList.add('is-hidden');
        }
        backupStatus.textContent = '还原成功';
        backupStatus.className = 'status-msg success';
      } catch (e) {
        backupStatus.textContent = `还原失败: ${e}`;
        backupStatus.className = 'status-msg error';
      } finally {
        restoreConfirmBtn.disabled = false;
      }
    }, { signal });
  }

  if (backupNowBtn) {
    backupNowBtn.addEventListener('click', async () => {
      backupStatus.textContent = '备份中...';
      backupStatus.className = 'status-msg';
      try {
        await api.backupApp(app.id);
        backupStatus.textContent = '备份成功';
        backupStatus.className = 'status-msg success';
      } catch (e) {
        backupStatus.textContent = `备份失败: ${e}`;
        backupStatus.className = 'status-msg error';
      }
    }, { signal });
  }

  if (copyLanBtn) {
    copyLanBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(lanUrlCode.textContent);
        copyLanBtn.textContent = '已复制!';
        setTimeout(() => {
          copyLanBtn.textContent = '复制网址';
        }, 1500);
      } catch (e) {
        showToast('复制失败', 'error');
      }
    }, { signal });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      if (!name) {
        showToast('应用名称不能为空', 'warn');
        return;
      }
      const group = groupInput ? groupInput.value.trim() : '';
      const tags = group ? [group] : [];

      try {
        await api.updateApp(app.id, { name, tags });
        closeAndCleanup();

        const updatedApps = await api.listApps();
        const updatedRunning = await api.getRunning();
        renderAppList(updatedApps, updatedRunning);
        bus.emit('apps-updated', updatedApps);
      } catch (e) {
        showToast(`保存失败: ${e}`, 'error');
      }
    }, { signal });
  }

  modal.classList.remove('is-hidden');
  modal.classList.add('is-flex');
}
