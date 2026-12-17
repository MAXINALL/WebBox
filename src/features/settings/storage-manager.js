import { api } from '../../ipc.js';
import { escapeHtml, formatBytes, openDialog, closeDialog, confirmDialog } from '../../utils/dom.js';
import { showToast } from '../../utils/logger.js';
import { createCustomSelectComponent } from '../../components/custom-select.js';
import { getCachedApps, getCachedRunning } from '../cards/app-manager.js';

let storageRestoreSelect = null;

function openRestoreBackupModal(appId, appName, backups) {
  const modal = document.getElementById('restore-modal');
  const titleDesc = document.getElementById('restore-modal-app-name');
  const mount = document.getElementById('container-storage-restore-select');
  const confirmBtn = document.getElementById('btn-storage-restore-confirm');
  const cancelBtn = document.getElementById('btn-storage-restore-cancel');

  if (!modal || !mount || !confirmBtn || !cancelBtn) return;

  if (storageRestoreSelect) {
    storageRestoreSelect.destroy();
    storageRestoreSelect = null;
  }

  if (titleDesc) titleDesc.textContent = `选择「${appName}」要还原的快照版本`;

  const options = backups.map(b => ({
    label: `${b.formatted_time} (${formatBytes(b.size)})`,
    value: b.folder_name,
  }));
  mount.innerHTML = '';
  storageRestoreSelect = createCustomSelectComponent({
    options,
    value: options[0].value,
  });
  mount.appendChild(storageRestoreSelect.element);

  const ac = new AbortController();
  const cleanup = async () => {
    ac.abort();
    if (storageRestoreSelect) {
      storageRestoreSelect.destroy();
      storageRestoreSelect = null;
    }
    await closeDialog(modal);
  };

  cancelBtn.addEventListener('click', cleanup, { signal: ac.signal });
  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    cleanup();
  }, { signal: ac.signal });

  confirmBtn.addEventListener('click', async () => {
    const selectedFolder = storageRestoreSelect ? storageRestoreSelect.getValue() : '';
    if (!selectedFolder) return;
    confirmBtn.disabled = true;
    try {
      await api.restoreBackup(appId, selectedFolder);
      await cleanup();
      showToast('备份已还原');
      loadStorageData();
    } catch (err) {
      showToast(`还原失败: ${err}`, 'error');
    } finally {
      confirmBtn.disabled = false;
    }
  }, { signal: ac.signal });

  openDialog(modal);
}

export async function loadStorageData() {
  const totalAppEl = document.getElementById('storage-total-app');
  const totalCacheEl = document.getElementById('storage-total-cache');
  const totalBackupEl = document.getElementById('storage-total-backup');
  const listContainer = document.getElementById('storage-app-list');

  if (!totalAppEl || !listContainer) return;

  totalAppEl.textContent = '...';
  totalCacheEl.textContent = '...';
  totalBackupEl.textContent = '...';

  let apps = getCachedApps();
  if (!apps || apps.length === 0) {
    try {
      apps = await api.listApps();
    } catch (e) {
      apps = [];
    }
  }
  const running = getCachedRunning();
  const runningIds = new Set(running.map(r => r.id));

  listContainer.innerHTML = '<div class="storage-loading-hint">正在统计...</div>';

  let totalAppBytes = 0;
  let totalCacheBytes = 0;
  let totalBackupBytes = 0;

  const appSizes = await Promise.all(
    apps.map(async (app) => {
      try {
        const sizes = await api.getAppStorageSizes(app.id);
        return { app, sizes };
      } catch (e) {
        console.error(`获取应用 ${app.name} 存储大小失败:`, e);
        return { app, sizes: { app_size: 0, cache_size: 0, backup_size: null } };
      }
    })
  );

  for (const { sizes } of appSizes) {
    totalAppBytes += sizes.app_size || 0;
    totalCacheBytes += sizes.cache_size || 0;
    totalBackupBytes += sizes.backup_size || 0;
  }

  if (appSizes.length === 0) {
    listContainer.innerHTML = '<div class="settings-empty-tip">暂无应用</div>';
  } else {
    listContainer.innerHTML = appSizes.map(({ app, sizes }) => {
      const isRunning = runningIds.has(app.id);
      const hasBackup = sizes.backup_size !== null && sizes.backup_size > 0;
      const backupStr = sizes.backup_size !== null ? formatBytes(sizes.backup_size) : '未配置';
      return `
        <div class="codex-settings-row" data-app-id="${app.id}" data-app-name="${escapeHtml(app.name)}">
          <div class="codex-row-text">
            <div class="codex-row-title">${escapeHtml(app.name)}</div>
            <div class="codex-row-desc">应用 ${formatBytes(sizes.app_size)} · 缓存 ${formatBytes(sizes.cache_size)} · 备份 ${backupStr}</div>
          </div>
          <div class="storage-row-actions">
            <button class="btn-codex-action btn-clear-cache" type="button" ${isRunning ? 'disabled title="请先关闭应用"' : ''}>清缓存</button>
            <button class="btn-codex-action btn-restore-backup" type="button" ${!hasBackup ? 'disabled' : ''}>恢复</button>
            <button class="btn-codex-action danger btn-clear-backup" type="button" ${!hasBackup ? 'disabled' : ''}>删备份</button>
          </div>
        </div>
      `;
    }).join('');
  }

  totalAppEl.textContent = formatBytes(totalAppBytes);
  totalCacheEl.textContent = formatBytes(totalCacheBytes);
  totalBackupEl.textContent = formatBytes(totalBackupBytes);

  listContainer.querySelectorAll('.codex-settings-row').forEach(row => {
    const appId = row.dataset.appId;
    const appName = row.dataset.appName || appId;
    if (!appId) return;

    const btnClearCache = row.querySelector('.btn-clear-cache');
    if (btnClearCache) {
      btnClearCache.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: '清除缓存',
          message: `确定清除「${appName}」的本地浏览器缓存？`,
          confirmText: '清除',
          danger: true
        });
        if (!ok) return;
        btnClearCache.disabled = true;
        try {
          await api.clearAppCache(appId);
          showToast('缓存已清除');
          loadStorageData();
        } catch (e) {
          showToast(`清除缓存失败: ${e}`, 'error');
          btnClearCache.disabled = false;
        }
      });
    }

    const btnRestoreBackup = row.querySelector('.btn-restore-backup');
    if (btnRestoreBackup) {
      btnRestoreBackup.addEventListener('click', async () => {
        try {
          const backups = await api.listAppBackups(appId);
          if (backups.length === 0) {
            showToast('暂无可用历史备份', 'warn');
            return;
          }
          openRestoreBackupModal(appId, appName, backups);
        } catch (e) {
          showToast(`获取备份列表失败: ${e}`, 'error');
        }
      });
    }

    const btnClearBackup = row.querySelector('.btn-clear-backup');
    if (btnClearBackup) {
      btnClearBackup.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: '删除备份',
          message: `确定删除「${appName}」的所有历史备份？`,
          confirmText: '删除',
          danger: true
        });
        if (!ok) return;
        btnClearBackup.disabled = true;
        try {
          await api.clearAppBackup(appId);
          showToast('备份已删除');
          loadStorageData();
        } catch (e) {
          showToast(`删除备份失败: ${e}`, 'error');
          btnClearBackup.disabled = false;
        }
      });
    }
  });
}
