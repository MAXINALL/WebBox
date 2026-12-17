import { api } from '../../ipc.js';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { escapeHtml, closeModalWithAnimation } from '../../utils/dom.js';
import { showToast } from '../../utils/logger.js';
import { bus } from '../../utils/event-bus.js';
import { getAppGradient, getAppIcon } from './card-icons.js';
import { isDragLocked, onCardPointerDown, setReorderHandler } from './drag-sort.js';
import { openAppSettings } from './app-settings-modal.js';

setReorderHandler(reorderAppList);

export function closeDropdownWithAnimation(dropdown) {
  if (!dropdown || !dropdown.classList.contains('show')) return;
  dropdown.classList.add('is-closing');
  const trigger = dropdown.querySelector('.btn-more-trigger');
  if (trigger) trigger.setAttribute('aria-expanded', 'false');
  setTimeout(() => {
    dropdown.classList.remove('show', 'is-closing');
  }, 120);
}

let cachedApps = [];
let cachedRunning = [];
let activeGroup = '全部';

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
    const modal = document.getElementById('conflict-modal');
    const message = document.getElementById('conflict-message');
    const overwriteBtn = document.getElementById('btn-conflict-overwrite');
    const renameBtn = document.getElementById('btn-conflict-rename');
    const cancelBtn = document.getElementById('btn-conflict-cancel');

    if (!modal || !message || !overwriteBtn || !renameBtn || !cancelBtn) {
      const fallback = prompt(
        `检测到同名网页「${name}」已存在。\n\n` +
        `输入 [1]：覆盖更新当前网页的物理路径与配置\n` +
        `输入 [2]：重命名导入（将重命名为「${name}_新导入」）\n` +
        `输入其它任意字符或取消：终止导入`,
        "1"
      );
      if (fallback === "1") resolve("overwrite");
      else if (fallback === "2") resolve("rename");
      else resolve("cancel");
      return;
    }

    message.textContent = `检测到同名网页「${name}」已存在。请选择您的操作：`;
    modal.classList.remove('is-hidden');
    modal.classList.add('is-active');

    const handleResolve = (action) => {
      closeModalWithAnimation(modal, () => {
        overwriteBtn.replaceWith(overwriteBtn.cloneNode(true));
        renameBtn.replaceWith(renameBtn.cloneNode(true));
        cancelBtn.replaceWith(cancelBtn.cloneNode(true));
        resolve(action);
      });
    };

    document.getElementById('btn-conflict-overwrite').addEventListener('click', () => handleResolve('overwrite'));
    document.getElementById('btn-conflict-rename').addEventListener('click', () => handleResolve('rename'));
    document.getElementById('btn-conflict-cancel').addEventListener('click', () => handleResolve('cancel'));
  });
}

export async function addAppFromPath(path) {
  try {
    const baseName = path.split(/[/\\]/).filter(Boolean).pop().replace('.html', '');
    const existingApp = cachedApps.find(a => a.name.toLowerCase() === baseName.toLowerCase());
    
    if (existingApp) {
      const action = await showConflictModal(baseName);
      
      if (action === "overwrite") {
        const entry = await api.detectEntry(path);
        const wasRunning = cachedRunning.some(r => r.id === existingApp.id);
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
            showToast(`覆盖更新后重启失败: ${e}`, 'error');
          }
        }

        cachedApps = await api.listApps();
        cachedRunning = await api.getRunning();
        renderAppList(cachedApps, cachedRunning);
        bus.emit('apps-updated', cachedApps);

        showToast(wasRunning
          ? `已覆盖更新「${existingApp.name}」并重新加载`
          : `已成功覆盖更新「${existingApp.name}」`);
        return;
      } else if (action === "rename") {
        let newName = baseName + "_新导入";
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
  } catch (error) {
    alert(`导入网页失败: ${error}`);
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
  
  const runningMap = new Map(cachedRunning.map(r => [r.id, r]));
  
  let index = 0;
  cachedApps.forEach((app) => {
    const hasTags = Array.isArray(app.tags) && app.tags.length > 0;
    const isMatched = !activeGroup || activeGroup === '全部' || 
                      (hasTags && app.tags.includes(activeGroup)) ||
                      (!hasTags && activeGroup === '未分类');
    if (isMatched) {
      appendAppCard(app, runningMap.get(app.id) || null, index);
      index++;
    }
  });
  
  checkEmptyState();
  bus.emit('request-dashboard-render');
}

function appendAppCard(app, runningInfo, index = 0) {
  const card = document.createElement('div');
  card.className = 'app-card' + (runningInfo ? ' running-state' : '');
  card.style.animationDelay = `${index * 50}ms`;
  card.setAttribute('data-app-name', app.name);
  card.setAttribute('data-app-id', app.id);

  const isRunning = !!runningInfo;
  const groupName = (app.tags && app.tags[0]) ? app.tags[0] : '未分类';
  const hasLanUrl = isRunning && runningInfo.lan_url;

  const gradient = getAppGradient(app.name);
  const defaultIcon = getAppIcon(app.name);
  card.style.setProperty('--card-gradient', gradient);

  card.innerHTML = `
    <div class="card-thumbnail">
      <div class="card-glass-icon">${defaultIcon}</div>
    </div>
    <div class="card-body">
      <div class="card-header-row">
        <div class="card-title-container">
          <h3 class="card-title">${escapeHtml(app.name)}</h3>
          <span class="card-badge btn-edit-group" title="点击修改分类">
            ${escapeHtml(groupName)}
          </span>
        </div>
        <span class="status-dot ${isRunning ? 'running' : ''}"></span>
      </div>
      <div class="card-actions">
        <button class="btn-start btn-primary ${isRunning ? 'running' : ''}"
                data-id="${app.id}">
          ${isRunning ? '停止' : '启动'}
        </button>
        <button class="btn-open btn-secondary ${isRunning ? 'is-inline-flex' : 'is-hidden'}">
          打开窗口
        </button>
        <div class="card-more-dropdown">
          <button class="btn-more-trigger btn-secondary" title="更多操作" aria-expanded="false">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="12" r="2"></circle>
              <circle cx="12" cy="5" r="2"></circle>
              <circle cx="12" cy="19" r="2"></circle>
            </svg>
          </button>
          <div class="card-more-menu">
            <div class="card-more-item show-as-trigger" tabindex="0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="9" y1="3" x2="9" y2="21"></line>
              </svg>
              <span>显示为</span>
              <div class="show-as-submenu" data-app-id="${app.id}"></div>
            </div>
            <div class="card-more-item btn-show-lan-qr ${hasLanUrl ? 'is-flex' : 'is-hidden'}" tabindex="0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="18" cy="5" r="3"></circle>
                <circle cx="6" cy="12" r="3"></circle>
                <circle cx="18" cy="19" r="3"></circle>
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
              </svg>
              <span>分享</span>
            </div>
            <div class="card-more-item btn-settings" tabindex="0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06-.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l.06-.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
              </svg>
              <span>设置</span>
            </div>
            <div class="card-more-item btn-export" tabindex="0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
                <polyline points="16 6 12 2 8 6"></polyline>
                <line x1="12" y1="2" x2="12" y2="15"></line>
              </svg>
              <span>导出</span>
            </div>
            <div class="card-more-item btn-delete danger" tabindex="0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                <line x1="10" y1="11" x2="10" y2="17"></line>
                <line x1="14" y1="11" x2="14" y2="17"></line>
              </svg>
              <span>删除</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  bindCardEvents(card, app, runningInfo);
  document.getElementById('app-list').appendChild(card);
}

function bindCardEvents(card, app, runningInfo) {
  let runningUrl = runningInfo ? runningInfo.url : null;
  let lanUrl = runningInfo ? runningInfo.lan_url : null;

  const btnStart = card.querySelector('.btn-start');
  const btnOpen = card.querySelector('.btn-open');
  const btnSettings = card.querySelector('.btn-settings');
  const btnExport = card.querySelector('.btn-export');
  const btnDelete = card.querySelector('.btn-delete');
  const dot = card.querySelector('.status-dot');
  const dropdown = card.querySelector('.card-more-dropdown');
  const trigger = card.querySelector('.btn-more-trigger');
  const btnShowLanQr = card.querySelector('.btn-show-lan-qr');

  if (trigger && dropdown) {
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.card-more-dropdown.show').forEach(d => {
        if (d !== dropdown) {
          closeDropdownWithAnimation(d);
        }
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
        closeDropdownWithAnimation(dropdown);
        trigger.focus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        const item = e.target.closest('.card-more-item, .submenu-item');
        if (item && !item.classList.contains('show-as-trigger')) {
          e.preventDefault();
          item.click();
        }
      }
    });
  }

  if (btnShowLanQr) {
    btnShowLanQr.addEventListener('click', async (e) => {
      e.stopPropagation();
      closeDropdownWithAnimation(dropdown);

      if (lanUrl) {
        const qrModal = document.getElementById('mobile-connect-modal');
        const qrImg = document.getElementById('mobile-connect-qr');
        const urlInput = document.getElementById('mobile-connect-url-input');
        const closeBtn = document.getElementById('btn-mobile-connect-close');
        const copyBtn = document.getElementById('btn-mobile-connect-copy');

        if (qrModal && qrImg && urlInput) {
          urlInput.value = lanUrl;
          qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(lanUrl)}`;
          qrModal.classList.remove('is-hidden');
          qrModal.classList.add('is-flex');

          const newCopyBtn = copyBtn.cloneNode(true);
          copyBtn.replaceWith(newCopyBtn);
          newCopyBtn.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(lanUrl);
              newCopyBtn.textContent = '已复制!';
              setTimeout(() => {
                newCopyBtn.textContent = '复制';
              }, 1500);
            } catch (err) {
              alert('复制链接失败');
            }
          });

          const newCloseBtn = closeBtn.cloneNode(true);
          closeBtn.replaceWith(newCloseBtn);
          newCloseBtn.addEventListener('click', () => {
            closeModalWithAnimation(qrModal);
          });
        }
      }
    });
  }

  btnStart.addEventListener('click', async () => {
    const isRunning = btnStart.classList.contains('running');

    if (isRunning) {
      try {
        await api.stopApp(app.id);
        btnStart.textContent = '启动';
        btnStart.classList.remove('running');
        dot.classList.remove('running');
        card.classList.remove('running-state');
        
        btnOpen.classList.remove('is-inline-flex');
        btnOpen.classList.add('is-hidden');
        
        lanUrl = null;
        if (btnShowLanQr) {
          btnShowLanQr.classList.remove('is-flex');
          btnShowLanQr.classList.add('is-hidden');
        }
        
        runningUrl = null;
        cachedRunning = await api.getRunning();
      } catch (error) {
        alert(`停止服务失败: ${error}`);
      }
    } else {
      btnStart.textContent = '启动中...';
      btnStart.disabled = true;
      try {
        const result = await api.startApp(app.id);
        btnStart.textContent = '停止';
        btnStart.disabled = false;
        btnStart.classList.add('running');
        dot.classList.add('running');
        card.classList.add('running-state');
        runningUrl = result.url;
        lanUrl = result.lan_url;

        await api.openAppWindow(app.id, result.url, app.name);

        btnOpen.classList.remove('is-hidden');
        btnOpen.classList.add('is-inline-flex');

        if (result.lan_url && btnShowLanQr) {
          btnShowLanQr.classList.remove('is-hidden');
          btnShowLanQr.classList.add('is-flex');
        }
        
        cachedRunning = await api.getRunning();
      } catch (error) {
        alert(`启动服务失败: ${error}`);
        btnStart.textContent = '启动';
        btnStart.disabled = false;
      }
    }
  });

  btnDelete.addEventListener('click', async () => {
    if (confirm(`确定删除「${app.name}」？`)) {
      try {
        await api.removeApp(app.id);
        card.classList.add('card-exit');
        card.addEventListener('animationend', async () => {
          card.remove();
          cachedApps = await api.listApps();
          cachedRunning = await api.getRunning();
          checkEmptyState();
          bus.emit('apps-updated', cachedApps);
        });
      } catch (error) {
        alert(`删除应用失败: ${error}`);
      }
    }
  });

  btnOpen.addEventListener('click', () => {
    if (runningUrl) {
      api.openAppWindow(app.id, runningUrl, app.name);
    }
  });

  btnSettings.addEventListener('click', () => openAppSettings(app));
  card.querySelector('.btn-edit-group').addEventListener('click', () => openAppSettings(app));

  btnExport.addEventListener('click', async () => {
    try {
      const targetFolder = await api.pickFolder();
      if (targetFolder) {
        const savedZipPath = await api.exportApp(app.id, targetFolder);
        showToast(`已导出至：${savedZipPath}`);
      }
    } catch (error) {
      showToast(`导出项目失败: ${error}`, 'error');
    }
  });

  card.addEventListener('pointerdown', onCardPointerDown);
}

document.addEventListener('click', () => {
  document.querySelectorAll('.card-more-dropdown.show').forEach(d => {
    closeDropdownWithAnimation(d);
  });
});
