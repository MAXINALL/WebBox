import { api } from '../../ipc.js';
import { formatBytes, openDialog, closeDialog } from '../../utils/dom.js';
import { bus } from '../../utils/event-bus.js';
import { showToast } from '../../utils/logger.js';
import { createCustomSelectComponent } from '../../components/custom-select.js';
import { getCachedRunning, renderAppList } from './app-manager.js';

let modalAbortController = null;
let mobileModalAC = null;
let restoreSelectComponent = null;

function destroyRestoreSelect() {
  if (restoreSelectComponent) {
    restoreSelectComponent.destroy();
    restoreSelectComponent = null;
  }
}

export function openMobileConnectModal(appId, lanUrl) {
  const qrModal = document.getElementById('mobile-connect-modal');
  const qrImg = document.getElementById('mobile-connect-qr');
  const urlInput = document.getElementById('mobile-connect-url-input');
  const closeBtn = document.getElementById('btn-mobile-connect-close');
  const stopBtn = document.getElementById('btn-mobile-connect-stop');
  const copyBtn = document.getElementById('btn-mobile-connect-copy');

  if (!qrModal || !qrImg || !urlInput) return;

  urlInput.value = lanUrl;
  qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(lanUrl)}`;

  if (mobileModalAC) mobileModalAC.abort();
  mobileModalAC = new AbortController();
  const { signal } = mobileModalAC;

  const cleanup = async () => {
    if (mobileModalAC) {
      mobileModalAC.abort();
      mobileModalAC = null;
    }
    await closeDialog(qrModal);
  };

  if (copyBtn) {
    copyBtn.textContent = '复制';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(lanUrl);
        copyBtn.textContent = '已复制';
        setTimeout(() => { copyBtn.textContent = '复制'; }, 1500);
      } catch (err) {
        showToast('复制链接失败', 'error');
      }
    }, { signal });
  }

  if (stopBtn) {
    stopBtn.addEventListener('click', async () => {
      try {
        await api.setAppLanShare(appId, false);
        await cleanup();
        showToast('已停止局域网共享');
      } catch (err) {
        showToast(`停止共享失败: ${err}`, 'error');
      }
    }, { signal });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', cleanup, { signal });
  }

  qrModal.addEventListener('cancel', (e) => {
    e.preventDefault();
    cleanup();
  }, { signal });

  openDialog(qrModal);
}

export function openAppSettings(app) {
  const modal = document.getElementById('settings-modal');
  const nameInput = document.getElementById('settings-app-name');
  const groupInput = document.getElementById('settings-app-group');
  const backupNowBtn = document.getElementById('btn-settings-backup-now');
  const backupStatus = document.getElementById('settings-backup-status');
  const saveBtn = document.getElementById('btn-settings-save');
  const cancelBtn = document.getElementById('btn-settings-cancel');
  const restoreBtn = document.getElementById('btn-settings-restore-now');
  const shortcutBtn = document.getElementById('btn-settings-shortcut');
  const shortcutStatus = document.getElementById('settings-shortcut-status');

  const restoreExpandArea = document.getElementById('settings-restore-expand-area');
  const restoreMount = document.getElementById('container-restore-select');
  const restoreConfirmBtn = document.getElementById('btn-settings-restore-confirm');
  const restoreCancelBtn = document.getElementById('btn-settings-restore-cancel');

  if (!modal) return;

  if (modalAbortController) {
    modalAbortController.abort();
  }
  destroyRestoreSelect();
  modalAbortController = new AbortController();
  const { signal } = modalAbortController;

  nameInput.value = app.name || '';
  if (groupInput) {
    groupInput.value = (app.tags && app.tags[0]) ? app.tags[0] : '';
  }
  backupStatus.textContent = '';
  backupStatus.className = 'status-msg';
  if (restoreExpandArea) {
    restoreExpandArea.classList.add('is-hidden');
  }
  if (shortcutStatus) {
    shortcutStatus.textContent = '';
    shortcutStatus.className = 'status-msg';
  }

  const closeAndCleanup = async () => {
    if (modalAbortController) {
      modalAbortController.abort();
      modalAbortController = null;
    }
    destroyRestoreSelect();
    await closeDialog(modal);
  };

  if (cancelBtn) {
    cancelBtn.addEventListener('click', closeAndCleanup, { signal });
  }

  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeAndCleanup();
  }, { signal });

  if (shortcutBtn) {
    shortcutBtn.addEventListener('click', async () => {
      if (shortcutStatus) {
        shortcutStatus.textContent = '创建中...';
        shortcutStatus.className = 'status-msg';
      }
      try {
        await api.createDesktopShortcut(app.id);
        if (shortcutStatus) {
          shortcutStatus.textContent = '已创建于桌面';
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
      if (!restoreExpandArea || !restoreMount) return;

      let backups = [];
      try {
        backups = await api.listAppBackups(app.id);
      } catch (e) {
        showToast(`获取备份列表失败: ${e}`, 'error');
        return;
      }

      if (backups.length === 0) {
        showToast('暂无可用历史备份', 'warn');
        return;
      }

      destroyRestoreSelect();
      restoreMount.innerHTML = '';
      const options = backups.map(b => ({
        label: `${b.formatted_time} (${formatBytes(b.size)})`,
        value: b.folder_name,
      }));
      restoreSelectComponent = createCustomSelectComponent({
        options,
        value: options[0].value,
      });
      restoreMount.appendChild(restoreSelectComponent.element);

      restoreExpandArea.classList.remove('is-hidden');
    }, { signal });
  }

  if (restoreCancelBtn) {
    restoreCancelBtn.addEventListener('click', () => {
      if (restoreExpandArea) {
        restoreExpandArea.classList.add('is-hidden');
      }
      destroyRestoreSelect();
    }, { signal });
  }

  if (restoreConfirmBtn) {
    restoreConfirmBtn.addEventListener('click', async () => {
      const selectedFolder = restoreSelectComponent ? restoreSelectComponent.getValue() : '';
      if (!selectedFolder) return;
      restoreConfirmBtn.disabled = true;
      backupStatus.textContent = '还原中...';
      backupStatus.className = 'status-msg';
      try {
        await api.restoreBackup(app.id, selectedFolder);
        if (restoreExpandArea) {
          restoreExpandArea.classList.add('is-hidden');
        }
        destroyRestoreSelect();
        backupStatus.textContent = '已还原';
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
        backupStatus.textContent = '已备份';
        backupStatus.className = 'status-msg success';
      } catch (e) {
        backupStatus.textContent = `备份失败: ${e}`;
        backupStatus.className = 'status-msg error';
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
        await closeAndCleanup();

        const updatedApps = await api.listApps();
        const updatedRunning = getCachedRunning();
        renderAppList(updatedApps, updatedRunning);
        bus.emit('apps-updated', updatedApps);
      } catch (e) {
        showToast(`保存失败: ${e}`, 'error');
      }
    }, { signal });
  }

  openDialog(modal);
}
