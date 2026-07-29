import { api } from './ipc.js';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';

export function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

let cachedApps = [];
let cachedRunning = [];

// 卡片拖动排序相关状态
let dragStart = null;
let dragLock = false;
let suppressClickOnce = false;
const DRAG_THRESHOLD = 6;

const MORANDI_GRADIENTS = [
  'linear-gradient(135deg, #e3f2fd 0%, #efebe9 100%)', // 柔雾灰蓝
  'linear-gradient(135deg, #f5f5f5 0%, #e0f2f1 100%)', // 莫兰迪青白
  'linear-gradient(135deg, #efebe9 0%, #e8f5e9 100%)', // 泥沙浅绿
  'linear-gradient(135deg, #f3e5f5 0%, #efebe9 100%)', // 烟紫柔粉
  'linear-gradient(135deg, #fff8e1 0%, #efebe9 100%)', // 极浅金杏
  'linear-gradient(135deg, #fff3e0 0%, #efebe9 100%)', // 迷雾暖橘
  'linear-gradient(135deg, #eceff1 0%, #f5f5f5 100%)', // 极雅银灰
  'linear-gradient(135deg, #f1f8e9 0%, #efebe9 100%)', // 嫩芽淡绿
  'linear-gradient(135deg, #efebe9 0%, #f5f5f5 100%)'  // 素雅奶茶
];

function getAppGradient(appName) {
  let hash = 0;
  for (let i = 0; i < appName.length; i++) {
    hash = appName.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % MORANDI_GRADIENTS.length;
  return MORANDI_GRADIENTS[index];
}

export function getAppIcon(appName) {
  const name = appName.toLowerCase();
  let iconName = 'globe';

  if (name.includes('锻炼') || name.includes('运动') || name.includes('健康') || name.includes('健身') || name.includes('跑步') || name.includes('workout') || name.includes('fit')) {
    iconName = 'activity';
  } else if (name.includes('刷题') || name.includes('代码') || name.includes('开发') || name.includes('编程') || name.includes('工程') || name.includes('code')) {
    iconName = 'code';
  } else if (name.includes('账本') || name.includes('记账') || name.includes('财富') || name.includes('钱包') || name.includes('金钱') || name.includes('理财') || name.includes('money')) {
    iconName = 'dollar-sign';
  } else if (name.includes('阅读') || name.includes('图书') || name.includes('小说') || name.includes('日记') || name.includes('书') || name.includes('book')) {
    iconName = 'book-open';
  } else if (name.includes('设置') || name.includes('系统') || name.includes('配置') || name.includes('settings')) {
    iconName = 'settings';
  } else if (name.includes('工具') || name.includes('计算') || name.includes('转换') || name.includes('tool')) {
    iconName = 'tool';
  } else if (name.includes('游戏') || name.includes('娱乐') || name.includes('game') || name.includes('play')) {
    iconName = 'play';
  } else {
    const icons = ['compass', 'hard-drive', 'layers', 'sliders', 'database'];
    let hash = 0;
    for (let i = 0; i < appName.length; i++) {
      hash = appName.charCodeAt(i) + ((hash << 5) - hash);
    }
    iconName = icons[Math.abs(hash) % icons.length];
  }

  if (typeof window.getWebBoxIcon === 'function') {
    const iconSvg = window.getWebBoxIcon(iconName);
    if (iconSvg) return iconSvg;
  }
  if (window.WebBox && typeof window.WebBox.getIcon === 'function') {
    const iconSvg = window.WebBox.getIcon(iconName);
    if (iconSvg) return iconSvg;
  }
  
  return `
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="2" y1="12" x2="22" y2="12"></line>
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
    </svg>
  `;
}

// Custom GUI Modal driver returning a Promise
function showConflictModal(name) {
  return new Promise((resolve) => {
    const modal = document.getElementById('conflict-modal');
    const message = document.getElementById('conflict-message');
    const overwriteBtn = document.getElementById('btn-conflict-overwrite');
    const renameBtn = document.getElementById('btn-conflict-rename');
    const cancelBtn = document.getElementById('btn-conflict-cancel');

    // Fallback if elements are missing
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
    modal.style.display = 'flex';

    const handleResolve = (action) => {
      modal.style.display = 'none';
      
      // Clean listeners by cloning nodes
      overwriteBtn.replaceWith(overwriteBtn.cloneNode(true));
      renameBtn.replaceWith(renameBtn.cloneNode(true));
      cancelBtn.replaceWith(cancelBtn.cloneNode(true));
      
      resolve(action);
    };

    // Bind click events on fresh clones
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
        
        // 覆盖前先停止运行中的服务并关闭其窗口，避免文件占用导致覆盖失败
        const wasRunning = cachedRunning.some(r => r.id === existingApp.id);
        if (wasRunning) {
          try {
            const appWin = await WebviewWindow.getByLabel(`app_win_${existingApp.id}`);
            if (appWin) {
              await appWin.close();
            }
          } catch (e) {
            // 关闭窗口失败不阻断流程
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
          alert(`覆盖更新失败: ${e}`);
          // 即使失败也要刷新一下运行状态
          cachedRunning = await api.getRunning();
          renderAppList(cachedApps, cachedRunning);
          return;
        }
        
        // 刷新列表
        cachedApps = await api.listApps();
        cachedRunning = await api.getRunning();
        renderAppList(cachedApps, cachedRunning);
        if (window.refreshGroupBar) {
          window.refreshGroupBar(cachedApps);
        }
        
        // 清除该应用的缩略图缓存，确保下次加载时重新拉取
        clearThumbnailCache(existingApp.id);
        
        // 给出明确的成功反馈
        const msg = wasRunning
          ? `已成功覆盖更新「${existingApp.name}」。\n应用已停止，请重新启动以加载新内容。`
          : `已成功覆盖更新「${existingApp.name}」。`;
        alert(msg);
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
        return; // Cancel/Cancel import
      }
    } else {
      const entry = await api.detectEntry(path);
      await api.addApp(baseName, path, entry);
    }
    
    cachedApps = await api.listApps();
    cachedRunning = await api.getRunning();
    renderAppList(cachedApps, cachedRunning);
    
    if (window.refreshGroupBar) {
      window.refreshGroupBar(cachedApps);
    }
  } catch (error) {
    alert(`导入网页失败: ${error}`);
  }
}

export function renderAppList(apps, runningList) {
  if (dragLock) return; // 拖动排序进行中，禁止重建卡片以免丢失被拖元素
  cachedApps = apps;
  cachedRunning = runningList;
  
  const container = document.getElementById('app-list');
  if (!container) return;
  container.innerHTML = '';
  
  const runningMap = new Map(runningList.map(r => [r.id, r]));
  
  let index = 0;
  apps.forEach((app) => {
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

  if (window.renderDashboardSlots) {
    window.renderDashboardSlots();
  }
}

export function checkEmptyState() {
  const container = document.getElementById('app-list');
  const emptyState = document.getElementById('empty-state');
  if (!container || !emptyState) return;
  
  if (container.children.length === 0) {
    emptyState.style.display = 'flex';
  } else {
    emptyState.style.display = 'none';
  }
}
window.checkEmptyState = checkEmptyState;

export async function loadThumbnail(imgEl, appId) {
  if (!imgEl) return;
  try {
    if (thumbnailCache.has(appId)) {
      const cachedData = thumbnailCache.get(appId);
      if (cachedData) {
        imgEl.src = cachedData;
        imgEl.style.display = 'block';
        const placeholder = imgEl.parentElement.querySelector('.card-thumbnail-placeholder');
        if (placeholder) placeholder.style.display = 'none';
      } else {
        imgEl.style.display = 'none';
        const placeholder = imgEl.parentElement.querySelector('.card-thumbnail-placeholder');
        if (placeholder) placeholder.style.display = 'flex';
      }
      return;
    }

    const data = await api.getThumbnail(appId);
    thumbnailCache.set(appId, data);

    if (data) {
      imgEl.src = data;
      imgEl.style.display = 'block';
      const placeholder = imgEl.parentElement.querySelector('.card-thumbnail-placeholder');
      if (placeholder) {
        placeholder.style.display = 'none';
      }
    } else {
      imgEl.style.display = 'none';
      const placeholder = imgEl.parentElement.querySelector('.card-thumbnail-placeholder');
      if (placeholder) {
        placeholder.style.display = 'flex';
      }
    }
  } catch (e) {
    console.error('加载缩略图失败:', e);
  }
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

  card.innerHTML = `
    <div class="card-thumbnail" style="background: ${gradient};">
      <div class="card-glass-icon">${defaultIcon}</div>
    </div>
    <div class="card-body">
      <div class="card-header-row">
        <div class="card-title-container" style="display: flex; align-items: center; gap: 8px;">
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
        <button class="btn-open btn-secondary" style="display: ${isRunning ? 'inline-flex' : 'none'};">
          打开窗口
        </button>
        <div class="card-more-dropdown">
          <button class="btn-more-trigger btn-secondary" title="更多操作">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="12" r="2"></circle>
              <circle cx="12" cy="5" r="2"></circle>
              <circle cx="12" cy="19" r="2"></circle>
            </svg>
          </button>
          <div class="card-more-menu">
            <div class="card-more-item show-as-trigger">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="9" y1="3" x2="9" y2="21"></line>
              </svg>
              <span>显示为</span>
              <div class="show-as-submenu" data-app-id="${app.id}"></div>
            </div>
            <div class="card-more-item btn-show-lan-qr" style="display: ${hasLanUrl ? 'flex' : 'none'};">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="18" cy="5" r="3"></circle>
                <circle cx="6" cy="12" r="3"></circle>
                <circle cx="18" cy="19" r="3"></circle>
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
              </svg>
              <span>分享</span>
            </div>
            <div class="card-more-item btn-settings">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
              </svg>
              <span>设置</span>
            </div>
            <div class="card-more-item btn-export">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
                <polyline points="16 6 12 2 8 6"></polyline>
                <line x1="12" y1="2" x2="12" y2="15"></line>
              </svg>
              <span>导出</span>
            </div>
            <div class="card-more-item btn-delete danger">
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

  // 三点收纳菜单展开/折叠
  if (trigger && dropdown) {
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.card-more-dropdown').forEach(d => {
        if (d !== dropdown) d.classList.remove('show');
      });
      dropdown.classList.toggle('show');
    });
  }

  // 手机连接二维码与带 Token 复制绑定
  if (btnShowLanQr) {
    btnShowLanQr.addEventListener('click', async (e) => {
      e.stopPropagation();
      dropdown.classList.remove('show');
      console.log("[WebBox Frontend Log] 点击分享按钮, 准备打开弹窗. 当前 lanUrl =", lanUrl);

      if (lanUrl) {
        const qrModal = document.getElementById('mobile-connect-modal');
        const qrImg = document.getElementById('mobile-connect-qr');
        const urlInput = document.getElementById('mobile-connect-url-input');
        const closeBtn = document.getElementById('btn-mobile-connect-close');
        const copyBtn = document.getElementById('btn-mobile-connect-copy');

        if (qrModal && qrImg && urlInput) {
          urlInput.value = lanUrl;
          console.log("[WebBox Frontend Log] 写入输入框 lanUrl =", lanUrl);
          qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(lanUrl)}`;
          console.log("[WebBox Frontend Log] 渲染二维码 src =", qrImg.src);
          qrModal.style.display = 'flex';

          const newCopyBtn = copyBtn.cloneNode(true);
          copyBtn.replaceWith(newCopyBtn);
          newCopyBtn.addEventListener('click', async () => {
            console.log("[WebBox Frontend Log] 点击复制链接按钮, 准备写入剪切板 =", lanUrl);
            try {
              await navigator.clipboard.writeText(lanUrl);
              newCopyBtn.textContent = '已复制!';
              console.log("[WebBox Frontend Log] 写入剪切板成功!");
              setTimeout(() => {
                newCopyBtn.textContent = '复制';
              }, 1500);
            } catch (err) {
              console.error("[WebBox Frontend Log] 复制剪切板失败:", err);
              alert('复制链接失败');
            }
          });

          const newCloseBtn = closeBtn.cloneNode(true);
          closeBtn.replaceWith(newCloseBtn);
          newCloseBtn.addEventListener('click', () => {
            console.log("[WebBox Frontend Log] 关闭分享弹窗");
            qrModal.style.display = 'none';
          });
        }
      }
    });
  }

  // 启动/停止服务
  btnStart.addEventListener('click', async (e) => {
    const isRunning = btnStart.classList.contains('running');

    if (isRunning) {
      try {
        await api.stopApp(app.id);
        btnStart.textContent = '启动';
        btnStart.classList.remove('running');
        dot.classList.remove('running');
        card.classList.remove('running-state'); // 移除运行状态类名
        
        btnOpen.style.display = 'none';
        
        // 隐藏复制链接选项并清除链接缓存
        lanUrl = null;
        if (btnShowLanQr) btnShowLanQr.style.display = 'none';
        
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
        card.classList.add('running-state'); // 添加运行状态类名
        runningUrl = result.url;
        lanUrl = result.lan_url;

        await api.openAppWindow(app.id, result.url, app.name);

        btnOpen.style.display = 'inline-flex';

        // 如果存在局域网访问地址，动态展现复制链接选项
        if (result.lan_url && btnShowLanQr) {
          btnShowLanQr.style.display = 'flex';
        }
        
        cachedRunning = await api.getRunning();
      } catch (error) {
        alert(`启动服务失败: ${error}`);
        btnStart.textContent = '启动';
        btnStart.disabled = false;
      }
    }
  });

  // 删除卡片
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
          if (window.refreshGroupBar) {
            window.refreshGroupBar(cachedApps);
          }
        });
      } catch (error) {
        alert(`删除应用失败: ${error}`);
      }
    }
  });

  // 打开内嵌窗口
  btnOpen.addEventListener('click', () => {
    if (runningUrl) {
      api.openAppWindow(app.id, runningUrl, app.name);
    }
  });

  // 打开设置模态框 (通过设置按钮或分类标签)
  btnSettings.addEventListener('click', () => openAppSettings(app));
  card.querySelector('.btn-edit-group').addEventListener('click', () => openAppSettings(app));

  // 导出网页项目
  btnExport.addEventListener('click', async () => {
    try {
      const targetFolder = await api.pickFolder();
      if (targetFolder) {
        await api.exportApp(app.id, targetFolder);
        alert(`网页项目已成功导出！已保存至：\n${targetFolder}/${app.name}`);
      }
    } catch (error) {
      alert(`导出项目失败: ${error}`);
    }
  });

  // 长按/拖动排序：整卡可拖动，按钮点击不受影响（位移阈值区分拖动与点击）
  card.addEventListener('pointerdown', onCardPointerDown);
}

function openAppSettings(app) {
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

  // Pre-fill values
  nameInput.value = app.name || '';
  if (groupInput) {
    groupInput.value = (app.tags && app.tags[0]) ? app.tags[0] : '';
  }
  backupStatus.textContent = '';
  backupStatus.className = 'status-msg';
  if (restoreExpandArea) {
    restoreExpandArea.style.display = 'none';
  }
  if (shortcutStatus) {
    shortcutStatus.textContent = '';
    shortcutStatus.className = 'status-msg';
  }

  // Check if running
  const runningApp = cachedRunning.find(r => r.id === app.id);
  if (runningApp && runningApp.lan_url) {
    lanSection.style.display = 'block';
    lanUrlCode.textContent = runningApp.lan_url;
  } else {
    lanSection.style.display = 'none';
  }

  // Clone buttons to clean up old event listeners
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

  // Bind fresh listeners
  if (newCancelBtn) {
    newCancelBtn.addEventListener('click', () => {
      modal.style.display = 'none';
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
    
    // Fetch list of backups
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

    // Helper format function
    function formatBytes(bytes) {
      if (bytes === 0) return '0 B';
      const k = 1024;
      const sizes = ['B', 'KB', 'MB', 'GB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    // Populate options
    restoreSelect.innerHTML = backups.map(b => {
      const sizeStr = formatBytes(b.size);
      return `<option value="${escapeHtml(b.folder_name)}">${escapeHtml(b.formatted_time)} (大小: ${sizeStr})</option>`;
    }).join('');

    if (window.syncCustomSelects) {
      window.syncCustomSelects();
    }

    // Show expand area
    restoreExpandArea.style.display = 'flex';
  });

  // Bind cancel and confirm button click events for restore dropdown inline
  if (restoreCancelBtn) {
    const newRestoreCancel = restoreCancelBtn.cloneNode(true);
    restoreCancelBtn.replaceWith(newRestoreCancel);
    newRestoreCancel.addEventListener('click', () => {
      if (restoreExpandArea) restoreExpandArea.style.display = 'none';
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
        if (restoreExpandArea) restoreExpandArea.style.display = 'none';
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
      // Execute backup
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
      // Using camelCase keys to match Rust struct fields expected by Tauri invoke
      await api.updateApp(app.id, {
        name,
        tags
      });
      modal.style.display = 'none';

      // Refresh list
      cachedApps = await api.listApps();
      cachedRunning = await api.getRunning();
      renderAppList(cachedApps, cachedRunning);
      if (window.refreshGroupBar) {
        window.refreshGroupBar(cachedApps);
      }
    } catch (e) {
      alert(`保存失败: ${e}`);
    }
  });

  newCancelBtn.addEventListener('click', () => {
    modal.style.display = 'none';
  });

  modal.style.display = 'flex';
}

// Set active filter group and rerender
export let activeGroup = '全部';
export function setFilterGroup(group) {
  activeGroup = group;
  renderAppList(cachedApps, cachedRunning);
}

// Export getActiveGroup and thumbnail utility
export function getActiveGroup() { return activeGroup; }

const thumbnailCache = new Map();
export function clearThumbnailCache(appId) {
  thumbnailCache.delete(appId);
}

export function getCachedApps() { return cachedApps; }
export function getCachedRunning() { return cachedRunning; }

// 全局单例监听：点击任意区域时自动收起所有已打开的卡片下拉菜单
document.addEventListener('click', () => {
  document.querySelectorAll('.card-more-dropdown.show').forEach(d => {
    d.classList.remove('show');
  });
});

// ───────────────────────── 卡片拖动排序（手机小组件式） ─────────────────────────
// 设计：整卡可长按/拖动；按位移阈值(>6px)区分拖动与点击；松手按落点插入排序并持久化。
function onCardPointerDown(e) {
  // 已有拖动会话时忽略后续指针（多指触控防护，避免状态被覆盖）
  if (dragStart) return;
  // 「更多」菜单按钮不触发拖动，交由其自身逻辑处理
  if (e.target.closest('.card-more-dropdown') || e.target.closest('.btn-more-trigger')) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return; // 仅响应左键/触摸/笔

  const card = e.currentTarget;
  // 捕获指针：保证窗口外释放时也能收到 pointerup，避免拖动态卡死
  try { card.setPointerCapture(e.pointerId); } catch (_) { /* 指针已失活时忽略 */ }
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
  // 跟随指针：仅用独立 translate 属性（即时、无过渡，避免拖尾延迟）
  card.style.translate = `${dx}px ${dy}px`;
  updatePlaceholder(e.clientX, e.clientY);
}

function beginDrag() {
  const card = dragStart.card;
  // 打断可能仍在进行的落定/FLIP 动画，避免残留 transform 干扰位置测量
  clearFlipAnim(card);
  const rect = card.getBoundingClientRect();
  dragStart.moved = true;
  dragStart.phIndex = -1;

  // 收起所有已展开的「更多」菜单，避免随卡飞行
  document.querySelectorAll('.card-more-dropdown.show').forEach(d => d.classList.remove('show'));

  // 占位符：保留落点槽位
  const ph = document.createElement('div');
  ph.className = 'card-placeholder';
  ph.style.width = rect.width + 'px';
  ph.style.height = rect.height + 'px';
  card.parentNode.insertBefore(ph, card);
  dragStart.placeholder = ph;

  // 卡片脱离文档流，fixed 跟随指针（其余卡片自动补位，形成实时重排反馈）
  document.body.appendChild(card);
  // 重新挂载会隐式释放 pointer capture，需重新捕获以保证窗口外释放也能收到 pointerup
  try { card.setPointerCapture(dragStart.pointerId); } catch (_) { /* 指针已失活时忽略 */ }
  card.classList.add('dragging');
  card.style.position = 'fixed';
  card.style.margin = '0';
  card.style.width = rect.width + 'px';
  card.style.height = rect.height + 'px';
  card.style.left = rect.left + 'px';
  card.style.top = rect.top + 'px';
  card.style.zIndex = '9999';
  card.style.pointerEvents = 'none';
  // 提起动画：通过独立 scale 属性 + .dragging 的 spring 过渡实现（仅 transform/opacity，符合 GPU 铁律）
  card.style.scale = '1.03';

  dragLock = true;

  // 进入拖动后抑制后续误触发的 click（尤其被拖卡上的启动/按钮）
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

// 清理元素上的 FLIP 动画残留（内联样式 + 待触发的清理定时器），避免新旧动画互相打断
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
  // 被拖卡已移出容器，这里拿到的是剩余卡片
  const siblings = Array.from(container.querySelectorAll('.app-card'));

  // 计算目标插入索引（行优先：指针在卡片中线上方，或同行且左侧 → 插到它前面）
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

  // 落点未变化则跳过，避免每帧无意义重排/动画
  if (targetIndex === dragStart.phIndex) return;
  dragStart.phIndex = targetIndex;

  // FLIP：先记录所有受影响元素（兄弟姐妹 + 占位符）的起始位置
  const moving = siblings.concat(ph);
  const firstRects = new Map();
  moving.forEach(el => firstRects.set(el, el.getBoundingClientRect()));

  // 移动占位符到目标位置（触发重排）
  if (targetIndex >= siblings.length) {
    container.appendChild(ph);
  } else {
    container.insertBefore(ph, siblings[targetIndex]);
  }

  // FLIP：测量终态 → 反向位移 → 下一帧过渡到自然位置（仅 transform，符合 GPU 铁律）
  moving.forEach(el => {
    const first = firstRects.get(el);
    const last = el.getBoundingClientRect();
    const dx = first.left - last.left;
    const dy = first.top - last.top;
    if (dx === 0 && dy === 0) return;
    if (el._flipTimer) clearTimeout(el._flipTimer); // 去重：防止上一轮定时器打断本轮动画
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    void el.offsetWidth; // 强制 reflow，确保初始 transform 生效后再过渡
    requestAnimationFrame(() => {
      el.style.transition = 'transform 220ms cubic-bezier(0.2, 0, 0, 1)';
      el.style.transform = '';
    });
    // 定时清理内联样式，避免后续叠加；超时必定触发，无监听器泄漏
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

  // 落定动画（FLIP 反向）：从当前跟随位置平滑滑入占位符槽位，再缩放归位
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
    if (card._flipTimer) clearTimeout(card._flipTimer); // 去重：防止旧定时器打断落定动画
    card.style.transition = 'none';
    card.style.transform = `translate(${dx}px, ${dy}px) scale(1.03)`;
    void card.offsetWidth; // 强制 reflow，确保初始 transform 生效后再过渡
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
  // 给浏览器派发 click 的机会；超时后强制解除抑制，避免误伤后续正常点击
  setTimeout(() => {
    suppressClickOnce = false;
    document.removeEventListener('click', suppressClickHandler, true);
  }, 0);

  if (!persist) return;

  // 计算当前展示集合的新顺序，并合并回全局 cachedApps（保持其它筛选项原位）
  const container = document.getElementById('app-list');
  const newFilteredIds = Array.from(container.querySelectorAll('.app-card')).map(c => c.getAttribute('data-app-id'));
  applyNewOrder(newFilteredIds);

  const fullIds = cachedApps.map(a => a.id);
  api.reorderApps(fullIds).catch(err => console.error('保存卡片排序失败:', err));
}

function applyNewOrder(newFilteredIds) {
  const set = new Set(newFilteredIds);
  const iter = newFilteredIds[Symbol.iterator]();
  cachedApps = cachedApps.map(app => {
    if (set.has(app.id)) {
      const id = iter.next().value;
      return cachedApps.find(a => a.id === id) || app;
    }
    return app;
  });
}
