import { api } from '../../ipc.js';
import { escapeHtml, formatBytes } from '../../utils/dom.js';
import { bus } from '../../utils/event-bus.js';
import { getCachedRunning, renderAppList, getCachedApps } from './app-manager.js';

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

  const newBackupNowBtn = backupNowBtn.cloneNode(true);
  backupNowBtn.replaceWith(newBackupNowBtn);
  const newCopyLanBtn = copyLanBtn.cloneNode(true);
  copyLanBtn.replaceWith(newCopyLanBtn);
  const newSaveBtn = saveBtn.cloneNode(true);
  saveBtn.replaceWith(newSaveBtn);
  const newCancelBtn = cancelBtn.cloneNode(true);
  cancelBtn.replaceWith(newCancelBtn);
  const newRestoreBtn = restoreBtn.cloneNode(true);
  restoreBtn.replaceWith(newRestoreBtn);
  const newShortcutBtn = shortcutBtn.cloneNode(true);
  shortcutBtn.replaceWith(newShortcutBtn);

  if (newCancelBtn) {
    newCancelBtn.addEventListener('click', () => {
      modal.classList.remove('is-flex');
      modal.classList.add('is-hidden');
    });
  }

  if (newShortcutBtn) {
    newShortcutBtn.addEventListener('click', async () => {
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
    });
  }

  newRestoreBtn.addEventListener('click', async () => {
    if (!restoreExpandArea || !restoreSelect) return;
    
    let backups = [];
    try {
      backups = await api.listAppBackups(app.id);
    } catch (e) {
      alert(`获取备份列表失败: ${e}`);
      return;
    }

    if (backups.length === 0) {
      alert('暂无可用历史备份版本！');
      return;
    }

    restoreSelect.innerHTML = backups.map(b => {
      const sizeStr = formatBytes(b.size);
      return `<option value="${escapeHtml(b.folder_name)}">${escapeHtml(b.formatted_time)} (大小: ${sizeStr})</option>`;
    }).join('');

    restoreExpandArea.classList.remove('is-hidden');
    restoreExpandArea.classList.add('is-flex');
  });

  if (restoreCancelBtn) {
    const newRestoreCancel = restoreCancelBtn.cloneNode(true);
    restoreCancelBtn.replaceWith(newRestoreCancel);
    newRestoreCancel.addEventListener('click', () => {
      if (restoreExpandArea) {
        restoreExpandArea.classList.remove('is-flex');
        restoreExpandArea.classList.add('is-hidden');
      }
    });
  }

  if (restoreConfirmBtn) {
    const newRestoreConfirm = restoreConfirmBtn.cloneNode(true);
    restoreConfirmBtn.replaceWith(newRestoreConfirm);
    newRestoreConfirm.addEventListener('click', async () => {
      const selectedFolder = restoreSelect.value;
      if (!selectedFolder) return;
      newRestoreConfirm.disabled = true;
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
        newRestoreConfirm.disabled = false;
      }
    });
  }

  newBackupNowBtn.addEventListener('click', async () => {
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
  });

  newCopyLanBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lanUrlCode.textContent);
      newCopyLanBtn.textContent = '已复制!';
      setTimeout(() => {
        newCopyLanBtn.textContent = '复制网址';
      }, 1500);
    } catch (e) {
      alert('复制失败');
    }
  });

  newSaveBtn.addEventListener('click', async () => {
    const name = nameInput.value.trim();
    if (!name) {
      alert('应用名称不能为空');
      return;
    }
    const group = groupInput ? groupInput.value.trim() : '';
    const tags = group ? [group] : [];

    try {
      await api.updateApp(app.id, { name, tags });
      modal.classList.remove('is-flex');
      modal.classList.add('is-hidden');

      const updatedApps = await api.listApps();
      const updatedRunning = await api.getRunning();
      renderAppList(updatedApps, updatedRunning);
      bus.emit('apps-updated', updatedApps);
    } catch (e) {
      alert(`保存失败: ${e}`);
    }
  });

  modal.classList.remove('is-hidden');
  modal.classList.add('is-flex');
}
