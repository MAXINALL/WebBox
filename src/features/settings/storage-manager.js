import { api } from '../../ipc.js';
import { escapeHtml, formatBytes } from '../../utils/dom.js';
import { getCachedApps, getCachedRunning } from '../cards/app-manager.js';

export async function loadStorageData() {
  const totalAppEl = document.getElementById('storage-total-app');
  const totalCacheEl = document.getElementById('storage-total-cache');
  const totalBackupEl = document.getElementById('storage-total-backup');
  const listContainer = document.getElementById('storage-app-list');

  if (!totalAppEl || !listContainer) return;

  totalAppEl.textContent = '计算中...';
  totalCacheEl.textContent = '计算中...';
  totalBackupEl.textContent = '计算中...';

  let apps = getCachedApps();
  if (!apps || apps.length === 0) {
    try {
      apps = await api.listApps();
    } catch(e) {
      apps = [];
    }
  }
  const running = getCachedRunning();
  const runningIds = new Set(running.map(r => r.id));

  listContainer.innerHTML = `<div class="storage-loading-hint">正在读取存储大小，请稍候...</div>`;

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

  listContainer.innerHTML = appSizes.map(({ app, sizes }) => {
    const isRunning = runningIds.has(app.id);
    const hasBackup = sizes.backup_size !== null && sizes.backup_size > 0;
    const backupStr = sizes.backup_size !== null ? formatBytes(sizes.backup_size) : '未配置';
    return `
      <div class="codex-settings-row" data-app-id="${app.id}">
        <div class="codex-row-text">
          <div class="codex-row-title">${escapeHtml(app.name)}</div>
          <div class="codex-row-desc">本体 ${formatBytes(sizes.app_size)} · 缓存 ${formatBytes(sizes.cache_size)} · 备份 ${backupStr}</div>
        </div>
        <div class="card-controls storage-row-actions">
          <button class="btn-codex-action btn-clear-cache" ${isRunning ? 'disabled title="运行中无法清除"' : ''}>清除缓存</button>
          <button class="btn-codex-action btn-restore-backup" ${!hasBackup ? 'disabled' : ''}>恢复备份</button>
          <button class="btn-codex-action danger btn-clear-backup" ${!hasBackup ? 'disabled' : ''}>删除备份</button>
        </div>
      </div>
    `;
  }).join('');

  totalAppEl.textContent = formatBytes(totalAppBytes);
  totalCacheEl.textContent = formatBytes(totalCacheBytes);
  totalBackupEl.textContent = formatBytes(totalBackupBytes);

  listContainer.querySelectorAll('.codex-settings-row').forEach(row => {
    const appId = row.dataset.appId;
    if (!appId) return;

    const btnClearCache = row.querySelector('.btn-clear-cache');
    if (btnClearCache) {
      btnClearCache.addEventListener('click', async () => {
        if (confirm('确定要清除该应用的缓存数据吗？此操作不可逆。')) {
          btnClearCache.disabled = true;
          try {
            await api.clearAppCache(appId);
            loadStorageData();
          } catch (e) {
            alert(`清除缓存失败: ${e}`);
            btnClearCache.disabled = false;
          }
        }
      });
    }

    const btnRestoreBackup = row.querySelector('.btn-restore-backup');
    if (btnRestoreBackup) {
      btnRestoreBackup.addEventListener('click', async () => {
        try {
          const backups = await api.listAppBackups(appId);
          if (backups.length === 0) {
            alert('暂无可用历史备份版本！');
            return;
          }
          const optionsText = backups.map((b, idx) => `[${idx + 1}] ${b.formatted_time} (${formatBytes(b.size)})`).join('\n');
          const choice = prompt(`请选择要还原的版本编号 (1 ~ ${backups.length})：\n\n${optionsText}`, "1");
          if (!choice) return;
          const selectedIdx = parseInt(choice, 10) - 1;
          if (selectedIdx >= 0 && selectedIdx < backups.length) {
            btnRestoreBackup.disabled = true;
            try {
              await api.restoreBackup(appId, backups[selectedIdx].folder_name);
              alert('还原备份成功！');
              loadStorageData();
            } catch (err) {
              alert(`还原失败: ${err}`);
            } finally {
              btnRestoreBackup.disabled = false;
            }
          } else {
            alert('输入的编号无效');
          }
        } catch (e) {
          alert(`获取备份列表失败: ${e}`);
        }
      });
    }

    const btnClearBackup = row.querySelector('.btn-clear-backup');
    if (btnClearBackup) {
      btnClearBackup.addEventListener('click', async () => {
        if (confirm('确定要删除该应用的备份数据吗？此操作不可逆。')) {
          btnClearBackup.disabled = true;
          try {
            await api.clearAppBackup(appId);
            loadStorageData();
          } catch (e) {
            alert(`删除备份失败: ${e}`);
            btnClearBackup.disabled = false;
          }
        }
      });
    }
  });
}
