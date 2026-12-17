import { api } from '../../ipc.js';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { escapeHtml, openDialog, closeDialog, confirmDialog } from '../../utils/dom.js';
import { bus } from '../../utils/event-bus.js';
import { showToast } from '../../utils/logger.js';
import { getAppIcon } from './card-icons.js';
import { isDragLocked, onCardPointerDown, setReorderHandler } from './drag-sort.js';
import { openAppSettings, openMobileConnectModal } from './app-settings-modal.js';

setReorderHandler(reorderAppList);

export function closeDropdownWithAnimation(dropdown) {
  if (!dropdown || !dropdown.classList.contains('show')) return;
  dropdown.classList.add('is-closing');
  const trigger = dropdown.querySelector('.btn-more-trigger');
  if (trigger) trigger.setAttribute('aria-expanded', 'false');
  setTimeout(() => {
    dropdown.classList.remove('show', 'is-closing');
  }, 110);
}

let cachedApps = [];
let cachedRunning = [];
let activeGroup = '全部';
let conflictModalAC = null;

export function getCachedApps() { return cachedApps; }
export function getCachedRunning() { return cachedRunning; }
export function getActiveGroup() { return activeGroup; }

export function setFilterGroup(group) {
  activeGroup = group;
  renderAppList(cachedApps, cachedRunning);
}

export function reorderAppList(newFilteredIds) {
  const set = new Set(newFilteredIds);
  const iter = newFilteredIds[Symbol.iterator]();
  cachedApps = cachedApps.map(app => {
    if (set.has(app.id)) {
      const id = iter.next().value;
      return cachedApps.find(a => a.id === id) || app;
    }
    return app;
  });
  const fullIds = cachedApps.map(a => a.id);
  api.reorderApps(fullIds).catch(err => console.error('保存卡片排序失败:', err));
}

function showConflictModal(name) {
  return new Promise((resolve) => {
    const dialog = document.getElementById('conflict-modal');
    const message = document.getElementById('conflict-message');
    const overwriteBtn = document.getElementById('btn-conflict-overwrite');
    const renameBtn = document.getElementById('btn-conflict-rename');
    const cancelBtn = document.getElementById('btn-conflict-cancel');

    if (!dialog || !message || !overwriteBtn || !renameBtn || !cancelBtn) {
      resolve('cancel');
      return;
    }

    message.textContent = `已存在同名应用「${name}」，选择处理方式：`;
    if (conflictModalAC) conflictModalAC.abort();
    conflictModalAC = new AbortController();
    const { signal } = conflictModalAC;

    const handleResolve = async (action) => {
      if (conflictModalAC) {
        conflictModalAC.abort();
        conflictModalAC = null;
      }
      await closeDialog(dialog);
      resolve(action);
    };

    overwriteBtn.addEventListener('click', () => handleResolve('overwrite'), { signal });
    renameBtn.addEventListener('click', () => handleResolve('rename'), { signal });
    cancelBtn.addEventListener('click', () => handleResolve('cancel'), { signal });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      handleResolve('cancel');
    }, { signal });

    openDialog(dialog);
  });
}

export async function addAppFromPath(path) {
  try {
    const baseName = path.split(/[/\\]/).filter(Boolean).pop().replace(/\.html?$/i, '');
    const existingApp = cachedApps.find(a => a.name.toLowerCase() === baseName.toLowerCase());

    if (existingApp) {
      const action = await showConflictModal(baseName);
      if (action === 'overwrite') {
        const entry = await api.detectEntry(path);
        const runningList = await api.getRunning();
        const wasRunning = runningList.some(r => r.id === existingApp.id);
        if (wasRunning) {
          try {
            const appWin = await WebviewWindow.getByLabel(`app_win_${existingApp.id}`);
            if (appWin) await appWin.close();
          } catch (e) {
            console.warn('关闭应用窗口失败:', e);
          }
          try {
            await api.stopApp(existingApp.id);
          } catch (e) {
            console.warn('停止应用失败:', e);
          }
        }

        try {
          await api.updateApp(existingApp.id, { path, entry });
        } catch (e) {
          showToast(`覆盖更新失败: ${e}`, 'error');
          cachedRunning = await api.getRunning();
          renderAppList(cachedApps, cachedRunning);
          return;
        }

        if (wasRunning) {
          try {
            const startRes = await api.startApp(existingApp.id);
            await api.openAppWindow(existingApp.id, startRes.url, existingApp.name);
          } catch (e) {
            showToast(`更新后打开失败: ${e}`, 'error');
          }
        }

        cachedApps = await api.listApps();
        cachedRunning = await api.getRunning();
        renderAppList(cachedApps, cachedRunning);
        bus.emit('apps-updated', cachedApps);
        showToast(wasRunning ? `已更新「${existingApp.name}」并重新打开` : `已覆盖更新「${existingApp.name}」`);
        return;
      } else if (action === 'rename') {
        let newName = `${baseName}_新导入`;
        let counter = 1;
        while (cachedApps.some(a => a.name.toLowerCase() === newName.toLowerCase())) {
          newName = `${baseName}_新导入_${counter}`;
          counter++;
        }
        const entry = await api.detectEntry(path);
        await api.addApp(newName, path, entry);
      } else {
        return;
      }
    } else {
      const entry = await api.detectEntry(path);
      await api.addApp(baseName, path, entry);
    }

    cachedApps = await api.listApps();
    cachedRunning = await api.getRunning();
    renderAppList(cachedApps, cachedRunning);
    bus.emit('apps-updated', cachedApps);
    showToast(`已添加「${baseName}」`);
  } catch (error) {
    showToast(`导入失败: ${error}`, 'error');
  }
}

export function checkEmptyState() {
  const container = document.getElementById('app-list');
  const emptyState = document.getElementById('empty-state');
  if (!container || !emptyState) return;

  if (container.children.length === 0) {
    emptyState.classList.remove('is-hidden');
    emptyState.classList.add('is-flex');
  } else {
    emptyState.classList.remove('is-flex');
    emptyState.classList.add('is-hidden');
  }
}

export function renderAppList(apps, runningList) {
  if (isDragLocked()) return;
  cachedApps = apps || [];
  cachedRunning = runningList || [];

  const container = document.getElementById('app-list');
  if (!container) return;
  container.innerHTML = '';

  let count = 0;
  cachedApps.forEach((app) => {
    const hasTags = Array.isArray(app.tags) && app.tags.length > 0;
    const isMatched = !activeGroup || activeGroup === '全部' ||
                      (hasTags && app.tags.includes(activeGroup)) ||
                      (!hasTags && activeGroup === '未分类');
    if (isMatched) {
      appendAppCard(app, count);
      count++;
    }
  });

  const titleEl = document.getElementById('active-group-title');
  const countEl = document.getElementById('active-group-count');
  if (titleEl) titleEl.textContent = activeGroup || '全部';
  if (countEl) countEl.textContent = String(count);

  checkEmptyState();
  bus.emit('request-dashboard-render');
}

function appendAppCard(app, index = 0) {
  const card = document.createElement('div');
  card.className = 'app-card';
  card.tabIndex = 0;
  card.style.animationDelay = `${index * 35}ms`;
  card.setAttribute('data-app-name', app.name);
  card.setAttribute('data-app-id', app.id);

  const groupName = (app.tags && app.tags[0]) ? app.tags[0] : '未分类';
  const defaultIcon = getAppIcon(app.name);

  card.innerHTML = `
    <div class="card-main-row">
      <div class="card-icon-badge">
        <div class="card-glass-icon">${defaultIcon}</div>
      </div>
      <div class="card-meta">
        <div class="card-title-line">
          <h3 class="card-title">${escapeHtml(app.name)}</h3>
        </div>
        <div class="card-subtitle">${escapeHtml(groupName)}</div>
      </div>
      <div class="card-more-dropdown">
        <button class="btn-more-trigger" type="button" title="更多" aria-expanded="false" aria-label="更多">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="12" cy="12" r="2"></circle>
            <circle cx="12" cy="5" r="2"></circle>
            <circle cx="12" cy="19" r="2"></circle>
          </svg>
        </button>
        <div class="card-more-menu">
          <div class="card-more-item btn-settings" tabindex="0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
            <span>设置</span>
          </div>
          <div class="card-more-item btn-show-lan-qr" tabindex="0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="18" cy="5" r="3"></circle>
              <circle cx="6" cy="12" r="3"></circle>
              <circle cx="18" cy="19" r="3"></circle>
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
            </svg>
            <span>局域网共享</span>
          </div>
          <div class="card-more-item show-as-trigger is-hidden" tabindex="0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="9" y1="3" x2="9" y2="21"></line>
            </svg>
            <span>显示为</span>
            <div class="show-as-submenu" data-app-id="${app.id}"></div>
          </div>
          <div class="card-more-item btn-export" tabindex="0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
              <polyline points="16 6 12 2 8 6"></polyline>
              <line x1="12" y1="2" x2="12" y2="15"></line>
            </svg>
            <span>导出</span>
          </div>
          <div class="card-more-divider"></div>
          <div class="card-more-item btn-delete danger" tabindex="0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            </svg>
            <span>删除</span>
          </div>
        </div>
      </div>
    </div>
  `;

  bindCardEvents(card, app);
  document.getElementById('app-list').appendChild(card);
}

async function openAppDirectly(app, card) {
  if (card.dataset.opening === '1') return;
  card.dataset.opening = '1';
  try {
    const result = await api.startApp(app.id);
    await api.openAppWindow(app.id, result.url, app.name);
  } catch (error) {
    showToast(`打开失败: ${error}`, 'error');
  } finally {
    delete card.dataset.opening;
  }
}

function bindCardEvents(card, app) {
  const btnSettings = card.querySelector('.btn-settings');
  const btnExport = card.querySelector('.btn-export');
  const btnDelete = card.querySelector('.btn-delete');
  const dropdown = card.querySelector('.card-more-dropdown');
  const trigger = card.querySelector('.btn-more-trigger');
  const btnShowLanQr = card.querySelector('.btn-show-lan-qr');

  card.addEventListener('click', (e) => {
    if (e.target.closest('.card-more-dropdown') || e.target.closest('button') || e.target.closest('[data-mw-act]')) {
      return;
    }
    openAppDirectly(app, card);
  });

  card.addEventListener('keydown', (e) => {
    if (e.target === card && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openAppDirectly(app, card);
    }
  });

  if (trigger && dropdown) {
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.card-more-dropdown.show').forEach(d => {
        if (d !== dropdown) closeDropdownWithAnimation(d);
      });
      const willShow = !dropdown.classList.contains('show');
      if (willShow) {
        dropdown.classList.add('show');
        dropdown.classList.remove('is-closing');
        trigger.setAttribute('aria-expanded', 'true');
      } else {
        closeDropdownWithAnimation(dropdown);
      }
    });

    dropdown.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeDropdownWithAnimation(dropdown);
        trigger.focus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        const item = e.target.closest('.card-more-item, .submenu-item');
        if (item && !item.classList.contains('show-as-trigger')) {
          e.preventDefault();
          e.stopPropagation();
          item.click();
        }
      }
    });
  }

  if (btnShowLanQr) {
    btnShowLanQr.addEventListener('click', async (e) => {
      e.stopPropagation();
      closeDropdownWithAnimation(dropdown);
      try {
        const startRes = await api.startApp(app.id);
        await api.setAppLanShare(app.id, true);
        if (startRes.lan_url) {
          openMobileConnectModal(app.id, startRes.lan_url);
        } else {
          showToast('未获取到局域网地址', 'warn');
        }
      } catch (err) {
        showToast(`开启共享失败: ${err}`, 'error');
      }
    });
  }

  btnSettings.addEventListener('click', (e) => {
    e.stopPropagation();
    closeDropdownWithAnimation(dropdown);
    openAppSettings(app);
  });

  btnExport.addEventListener('click', async (e) => {
    e.stopPropagation();
    closeDropdownWithAnimation(dropdown);
    try {
      const targetFolder = await api.pickFolder();
      if (targetFolder) {
        const savedZipPath = await api.exportApp(app.id, targetFolder);
        showToast(`已导出至 ${savedZipPath}`);
      }
    } catch (error) {
      showToast(`导出失败: ${error}`, 'error');
    }
  });

  btnDelete.addEventListener('click', async (e) => {
    e.stopPropagation();
    closeDropdownWithAnimation(dropdown);
    const ok = await confirmDialog({
      title: '删除应用',
      message: `确定删除「${app.name}」及其本地缓存数据？`,
      confirmText: '删除',
      danger: true
    });
    if (!ok) return;
    try {
      await api.removeApp(app.id);
      card.classList.add('card-exit');
      card.addEventListener('animationend', async () => {
        card.remove();
        cachedApps = await api.listApps();
        cachedRunning = await api.getRunning();
        renderAppList(cachedApps, cachedRunning);
        bus.emit('apps-updated', cachedApps);
      }, { once: true });
    } catch (error) {
      showToast(`删除失败: ${error}`, 'error');
    }
  });

  card.addEventListener('pointerdown', onCardPointerDown);
}

document.addEventListener('click', () => {
  document.querySelectorAll('.card-more-dropdown.show').forEach(d => {
    closeDropdownWithAnimation(d);
  });
});
