import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { api } from './ipc.js';
import { renderAppList, addAppFromPath, getActiveGroup, setFilterGroup, loadThumbnail, clearThumbnailCache, getCachedApps, getCachedRunning, escapeHtml } from './apps.js';

// ── GPU 护栏：页面不可见时暂停一切 CSS 动画 ──
// WebView2 在窗口隐藏（如最小化到托盘）时不会自动挂起渲染管线，
// 无限循环动画会让核显持续全速合成。这里配合 styles.css 的
// body.webbox-anims-paused 规则，把不可见期间的动画整体停帧。
// Rust 侧在 hide()/show() 时也会通过 eval 同步该 class（双保险，
// 因为 WebView2 的 document.hidden 未必随窗口 hide() 翻转）。
document.addEventListener('visibilitychange', () => {
  document.body.classList.toggle('webbox-anims-paused', document.hidden);
});

/**
 * 纯正组件化 CustomSelect 下拉选择控件（彻底淘汰原生 select 标签与后期 DOM 节点隐蔽找补逻辑）
 * @param {Array<{label: string, value: string}>} options
 * @param {string} value
 * @param {function(string): void} onChange
 */
export function createCustomSelectComponent({ options, value, onChange, containerId }) {
  const container = document.createElement('div');
  container.className = 'custom-select';
  if (containerId) {
    const target = document.getElementById(containerId);
    if (target) {
      target.innerHTML = '';
      target.appendChild(container);
    }
  }
  
  const trigger = document.createElement('div');
  trigger.className = 'custom-select-trigger';
  
  const selectedText = document.createElement('span');
  selectedText.className = 'selected-text';
  
  const arrow = document.createElement('span');
  arrow.innerHTML = `
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
  `;
  
  trigger.appendChild(selectedText);
  trigger.appendChild(arrow);
  
  const dropdown = document.createElement('div');
  dropdown.className = 'custom-select-dropdown';
  
  container.appendChild(trigger);
  container.appendChild(dropdown);
  
  let currentOptions = options || [];
  let currentValue = value || (currentOptions[0] ? currentOptions[0].value : '');

  const renderDropdown = () => {
    dropdown.innerHTML = '';
    const activeOpt = currentOptions.find(o => o.value === currentValue || o.label === currentValue) || currentOptions[0];
    selectedText.textContent = activeOpt ? activeOpt.label : '请选择';

    currentOptions.forEach(opt => {
      const item = document.createElement('div');
      item.className = 'custom-select-item';
      if (activeOpt && (opt.value === activeOpt.value)) {
        item.classList.add('selected');
      }
      
      const textSpan = document.createElement('span');
      textSpan.textContent = opt.label;
      item.appendChild(textSpan);
      
      const checkSpan = document.createElement('span');
      checkSpan.className = 'custom-select-item-check';
      checkSpan.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
      `;
      item.appendChild(checkSpan);
      
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        currentValue = opt.value;
        renderDropdown();
        dropdown.classList.remove('show');
        trigger.classList.remove('active');
        if (typeof onChange === 'function') {
          onChange(currentValue);
        }
      });
      
      dropdown.appendChild(item);
    });
  };

  renderDropdown();

  const updatePosition = () => {
    const rect = trigger.getBoundingClientRect();
    dropdown.style.top = `${rect.bottom + 6}px`;
    dropdown.style.left = `${rect.left}px`;
    dropdown.style.width = `${rect.width}px`;
  };

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.custom-select-dropdown.show').forEach(d => {
      if (d !== dropdown) {
        d.classList.remove('show');
        if (d.previousElementSibling) d.previousElementSibling.classList.remove('active');
      }
    });
    
    if (!dropdown.classList.contains('show')) {
      updatePosition();
    }
    dropdown.classList.toggle('show');
    trigger.classList.toggle('active');
  });

  window.addEventListener('resize', () => {
    if (dropdown.classList.contains('show')) {
      updatePosition();
    }
  });

  document.addEventListener('click', () => {
    dropdown.classList.remove('show');
    trigger.classList.remove('active');
  });

  return {
    element: container,
    getValue: () => currentValue,
    setValue: (val) => {
      currentValue = val;
      renderDropdown();
    },
    updateOptions: (newOptions, newVal) => {
      currentOptions = newOptions || [];
      if (newVal !== undefined) currentValue = newVal;
      renderDropdown();
    }
  };
}

// 全局无感秒级自动局部刷新：接收数据变动或打卡更新广播。
// GPU 护栏：广播可能由任意运行中应用的每次 fs.write 触发（高频、无节拍保证），
// 直接全量重渲染会形成"广播风暴"——重渲染越密核显越烧，且窗口隐藏时也在空转。
// 这里统一做三件事：防抖合并（300ms 内多次广播只渲染一次）、
// 隐藏时挂起（恢复可见后补一次）、避免与上一次渲染重叠。
let dashRefreshTimer = null;
let dashRefreshPendingWhileHidden = false;

function requestDashboardRefresh() {
  if (document.hidden) {
    dashRefreshPendingWhileHidden = true;
    return;
  }
  if (dashRefreshTimer) clearTimeout(dashRefreshTimer);
  dashRefreshTimer = setTimeout(() => {
    dashRefreshTimer = null;
    if (window.renderDashboardSlots) {
      window.renderDashboardSlots();
    }
  }, 300);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && dashRefreshPendingWhileHidden) {
    dashRefreshPendingWhileHidden = false;
    requestDashboardRefresh();
  }
});

try {
  listen('webbox://dashboard-updated', () => {
    requestDashboardRefresh();
  });
} catch(e) {}

// Render the left vertical categories dynamically based on existing groups
export function renderGroupBar(apps) {
  const bar = document.getElementById('group-bar');
  if (!bar) return;

  const groupsSet = new Set();
  
  // Merge custom categories
  if (window.globalConfig && window.globalConfig.custom_categories) {
    window.globalConfig.custom_categories.forEach(cat => {
      if (cat) groupsSet.add(cat);
    });
  }

  // Merge app categories
  if (Array.isArray(apps)) {
    apps.forEach(app => {
      if (app.tags && app.tags[0]) {
        groupsSet.add(app.tags[0]);
      }
    });
  }

  const groupsList = ['全部'];
  const sortedCustom = Array.from(groupsSet).sort();
  groupsList.push(...sortedCustom);

  // If there are apps that are uncategorized, show '未分类'
  let hasUncategorized = Array.isArray(apps) && apps.some(app => !app.tags || !app.tags[0]);
  if (hasUncategorized) {
    groupsList.push('未分类');
  }

  const currentActiveGroup = getActiveGroup();

  bar.innerHTML = groupsList.map(group => {
    const isActive = (group === currentActiveGroup);
    return `<button class="group-tab ${isActive ? 'active' : ''}" data-group="${group}">
      <span>${escapeHtml(group)}</span>
    </button>`;
  }).join('');

  // Bind group click filters
  bar.querySelectorAll('.group-tab').forEach(tab => {
    tab.addEventListener('click', (e) => {
      const button = e.target.closest('.group-tab');
      if (button) {
        const selected = button.dataset.group;
        setFilterGroup(selected);
        renderGroupBar(apps);
      }
    });
  });
}

// Share refresh function globally so apps.js can trigger group bar updates
window.refreshGroupBar = (apps) => {
  renderGroupBar(apps);
};

// Global settings temporary state
let tempCustomCategories = [];
let tempDefaultCategory = '全部';

function renderCustomCategoriesWall() {
  const container = document.getElementById('custom-categories-wall');
  if (!container) return;
  container.innerHTML = '';

  // 1. 合并自定义分类与已添加应用中的真实分类标签 (Set 自动去重)
  const allCategoriesSet = new Set(tempCustomCategories);
  const currentApps = typeof getCachedApps === 'function' ? getCachedApps() : [];
  currentApps.forEach(app => {
    if (Array.isArray(app.tags)) {
      app.tags.forEach(t => {
        if (t) allCategoriesSet.add(t);
      });
    }
  });

  const allCategoriesList = Array.from(allCategoriesSet);

  // 2. 渲染现有所有真实分类胶囊
  allCategoriesList.forEach((cat) => {
    const chip = document.createElement('div');
    chip.className = 'category-chip';
    chip.innerHTML = `
      <span>${escapeHtml(cat)}</span>
      <span class="category-chip-delete" title="删除分类">×</span>
    `;
    chip.querySelector('.category-chip-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      tempCustomCategories = tempCustomCategories.filter(c => c !== cat);
      renderCustomCategoriesWall();
      autoSaveCategories();
    });
    container.appendChild(chip);
  });

  // 3. 渲染内联快捷添加胶囊按钮
  const addBtn = document.createElement('button');
  addBtn.className = 'category-add-chip-btn';
  addBtn.innerHTML = `<span>+ 添加分类</span>`;

  addBtn.addEventListener('click', () => {
    const inlineInput = document.createElement('input');
    inlineInput.type = 'text';
    inlineInput.className = 'category-inline-input';
    inlineInput.placeholder = '输入分类...';

    const commitAdd = () => {
      const val = inlineInput.value.trim();
      if (val && !tempCustomCategories.includes(val)) {
        tempCustomCategories.push(val);
        autoSaveCategories();
      }
      renderCustomCategoriesWall();
    };

    inlineInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        commitAdd();
      } else if (e.key === 'Escape') {
        renderCustomCategoriesWall();
      }
    });

    inlineInput.addEventListener('blur', () => {
      commitAdd();
    });

    container.replaceChild(inlineInput, addBtn);
    inlineInput.focus();
  });

  container.appendChild(addBtn);
}

async function autoSaveCategories() {
  try {
    const selectEl = document.getElementById('global-default-category');
    const selectedDefault = selectEl ? selectEl.value : '全部';
    const globalBackupDirInput = document.getElementById('global-backup-dir');
    const selectedGlobalBackupDir = globalBackupDirInput ? globalBackupDirInput.value.trim() : '';
    const globalBackupEnabledInput = document.getElementById('global-backup-enabled');
    const selectedGlobalBackupEnabled = globalBackupEnabledInput ? globalBackupEnabledInput.checked : false;

    await api.updateGlobalConfig({
      customCategories: tempCustomCategories,
      defaultCategory: selectedDefault,
      globalBackupDir: selectedGlobalBackupDir || null,
      globalBackupEnabled: selectedGlobalBackupEnabled
    });
    window.globalConfig = await api.getGlobalConfig();
    renderGroupBar(getCachedApps());
  } catch(e) {
    console.error("自动保存分类失败:", e);
  }
}

function renderTempCategories() {
  const listEl = document.getElementById('custom-categories-list');
  if (!listEl) return;
  listEl.innerHTML = tempCustomCategories.map(cat => `
    <span class="category-chip">
      <span>${escapeHtml(cat)}</span>
      <button class="btn-remove-cat" data-cat="${escapeHtml(cat)}">&times;</button>
    </span>
  `).join('');

  // Bind delete button
  listEl.querySelectorAll('.btn-remove-cat').forEach(btn => {
    btn.addEventListener('click', () => {
      const catToRemove = btn.dataset.cat;
      tempCustomCategories = tempCustomCategories.filter(c => c !== catToRemove);
      renderTempCategories();
      updateDefaultCategoryDropdown();
    });
  });
}

let defaultCategorySelectComponent = null;

function updateDefaultCategoryDropdown() {
  const mountContainer = document.getElementById('container-default-category-select');
  if (!mountContainer) return;

  const apps = getCachedApps();
  const allAvailable = new Set(['全部', '未分类']);
  tempCustomCategories.forEach(c => { if (c) allAvailable.add(c); });
  apps.forEach(app => {
    if (Array.isArray(app.tags)) {
      app.tags.forEach(t => { if (t) allAvailable.add(t); });
    }
  });

  const optionsList = Array.from(allAvailable).map(cat => ({ label: cat, value: cat }));

  if (!defaultCategorySelectComponent) {
    mountContainer.innerHTML = '';
    defaultCategorySelectComponent = createCustomSelectComponent({
      options: optionsList,
      value: tempDefaultCategory,
      onChange: (selectedVal) => {
        tempDefaultCategory = selectedVal;
        autoSaveCategories();
      }
    });
    mountContainer.appendChild(defaultCategorySelectComponent.element);
  } else {
    defaultCategorySelectComponent.updateOptions(optionsList, tempDefaultCategory);
  }
}

function formatBytes(bytes) {
  if (bytes === undefined || bytes === null) return '-';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

async function loadStorageData() {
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

  listContainer.innerHTML = `<div style="text-align: center; padding: 20px; color: var(--text-secondary);">正在读取存储大小，请稍候...</div>`;

  let totalAppBytes = 0;
  let totalCacheBytes = 0;
  let totalBackupBytes = 0;

  const appSizes = [];

  for (const app of apps) {
    try {
      const sizes = await api.getAppStorageSizes(app.id);
      appSizes.push({ app, sizes });
      totalAppBytes += sizes.app_size || 0;
      totalCacheBytes += sizes.cache_size || 0;
      totalBackupBytes += sizes.backup_size || 0;
    } catch (e) {
      console.error(`获取应用 ${app.name} 存储大小失败:`, e);
      appSizes.push({ app, sizes: { app_size: 0, cache_size: 0, backup_size: null } });
    }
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
        <div class="card-controls" style="display: flex; gap: 8px;">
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

  // 绑定缓存与备份动作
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
      btnRestoreBackup.addEventListener('click', () => {
        window.showBackupRestoreDialog(appId, () => {
          loadStorageData();
        });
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

function switchGlobalTab(tabName) {
  const tabs = document.querySelectorAll('.settings-tab-btn');
  tabs.forEach(tab => {
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  const generalContent = document.getElementById('tab-content-general');
  const categoriesContent = document.getElementById('tab-content-categories');
  const backupContent = document.getElementById('tab-content-backup');
  const storageContent = document.getElementById('tab-content-storage');
  const pluginsContent = document.getElementById('tab-content-plugins');

  const allContents = [generalContent, categoriesContent, backupContent, storageContent, pluginsContent];
  allContents.forEach(c => {
    if (c) {
      c.classList.add('tab-content-hidden');
      c.style.display = 'none';
    }
  });

  const activeMap = {
    general: generalContent,
    categories: categoriesContent,
    backup: backupContent,
    storage: storageContent,
    plugins: pluginsContent
  };

  const target = activeMap[tabName];
  if (target) {
    target.classList.remove('tab-content-hidden');
    target.style.display = 'flex';
  }

  if (tabName === 'categories') renderCustomCategoriesWall();
  if (tabName === 'storage') loadStorageData();
  if (tabName === 'plugins') loadPluginsData();
}
window.switchGlobalTab = switchGlobalTab;
window.loadStorageData = loadStorageData;
window.renderCustomCategoriesWall = renderCustomCategoriesWall;

async function loadPluginsData() {
  const listEl = document.getElementById('installed-plugins-list');
  if (!listEl) return;
  listEl.innerHTML = '<div style="color: var(--text-muted); font-size: 12px; padding: 12px;">加载中...</div>';

  try {
    const plugins = await api.listPlugins();
    let disabledStr = '[]';
    try {
      disabledStr = await window.WebBox.fs.read('_disabled_plugins.json') || '[]';
    } catch(e) {}
    const disabledList = JSON.parse(disabledStr);

    if (plugins.length === 0) {
      listEl.innerHTML = '<div style="color: var(--text-muted); font-size: 12px; padding: 12px;">未安装任何插件。拖入 .zip 插件包或点击上方按钮进行安装。</div>';
      return;
    }

    listEl.innerHTML = '';
    plugins.forEach(p => {
      const isEnabled = !disabledList.includes(p.name);
      const card = document.createElement('div');
      card.className = 'codex-settings-row';
      card.innerHTML = `
        <div class="codex-row-text">
          <div class="codex-row-title">
            ${escapeHtml(p.displayName || p.name)}
            <span class="plugin-version" style="font-size: 11px; font-weight: 400; color: var(--text-muted);">v${escapeHtml(p.version || '1.0.0')}</span>
          </div>
          <div class="codex-row-desc">${escapeHtml(p.description || '无描述')}</div>
        </div>
        <div class="plugin-toggle-container" style="display: flex; align-items: center; gap: 10px;">
          <div class="switch-container">
            <input type="checkbox" id="plugin-switch-${p.name}" class="form-switch-checkbox plugin-toggle-checkbox" data-name="${p.name}" ${isEnabled ? 'checked' : ''} />
            <label for="plugin-switch-${p.name}" class="form-switch-label"></label>
          </div>
        </div>
      `;

      const toggleContainer = card.querySelector('.plugin-toggle-container');
      const checkbox = card.querySelector('.plugin-toggle-checkbox');

      // 如果已启用，检查是否配置了设置槽位，并在开关前添加配置齿轮按钮
      if (isEnabled) {
        const slots = window.WebBox?.dashboard?.slots?.settings || [];
        const hasSettings = slots.some(s => s.pluginName === p.name);
        if (hasSettings) {
          const settingsBtn = document.createElement('button');
          settingsBtn.className = 'btn-plugin-settings';
          settingsBtn.title = '插件设置';
          settingsBtn.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06-.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l.06-.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
          `;
          settingsBtn.addEventListener('click', () => {
            openPluginSettings(p.name);
          });
          toggleContainer.insertBefore(settingsBtn, toggleContainer.firstChild);
        }
      }

      checkbox.addEventListener('change', async (e) => {
        const name = e.target.dataset.name;
        let currentDisabled = [];
        try {
          const s = await window.WebBox.fs.read('_disabled_plugins.json') || '[]';
          currentDisabled = JSON.parse(s);
        } catch(err) {}

        if (e.target.checked) {
          currentDisabled = currentDisabled.filter(n => n !== name);
          // 如果该插件还没有在当前 window 载入过，则进行动态加载并执行
          if (!window.WebBoxPlugins[name] || Object.keys(window.WebBoxPlugins[name]).length === 0) {
            try {
              const jsCode = await api.getPluginScript(name);
              const scriptEl = document.createElement('script');
              scriptEl.textContent = `(function(WebBox, exports) {\n${jsCode}\n})(window.createPluginSandbox(window.WebBox, '${name}'), window.WebBoxPlugins['${name}'] = {});`;
              document.body.appendChild(scriptEl);
            } catch (err) {
              console.error(`动态加载并执行插件 ${name} 失败:`, err);
            }
          }
        } else {
          if (!currentDisabled.includes(name)) {
            currentDisabled.push(name);
          }
        }
        await window.WebBox.fs.write('_disabled_plugins.json', JSON.stringify(currentDisabled, null, 2));
        
        // 重新加载列表以更新配置按钮，并重新渲染槽位
        await loadPluginsData();
        if (window.renderDashboardSlots) {
          window.renderDashboardSlots();
        }
      });

      listEl.appendChild(card);
    });
  } catch (err) {
    listEl.innerHTML = `<div style="color: var(--status-error); font-size: 12px; padding: 12px;">加载失败: ${err}</div>`;
  }
}

let appPreviewSettings = null;

async function loadAppPreviewSettings() {
  if (appPreviewSettings !== null) return;
  try {
    if (window.WebBox && window.WebBox.fs) {
      const s = await window.WebBox.fs.read('app_preview_settings.json');
      if (s) {
        appPreviewSettings = JSON.parse(s);
      }
    }
  } catch (e) {
    console.error("加载卡片展示偏好配置失败:", e);
  }
  if (!appPreviewSettings) {
    appPreviewSettings = {};
  }
}

async function saveAppPreviewSettings(appId, mode) {
  if (!appPreviewSettings) {
    appPreviewSettings = {};
  }
  appPreviewSettings[appId] = mode;
  try {
    if (window.WebBox && window.WebBox.fs) {
      await window.WebBox.fs.write('app_preview_settings.json', JSON.stringify(appPreviewSettings, null, 2));
      if (window.renderDashboardSlots) {
        window.renderDashboardSlots();
      }
    }
  } catch (e) {
    console.error("保存卡片展示偏好配置失败:", e);
  }
}

// 并发保护：函数内部有大量 await（插件 getCards/getPreviews 等），
// 重叠执行会交错清空/重建同一批 DOM，造成无谓的重排重绘叠加。
// 渲染中若再被调用，只标记一次"待重渲染"，当前轮结束后补跑。
let _dashRendering = false;
let _dashRerunQueued = false;

async function renderDashboardSlots() {
  if (_dashRendering) {
    _dashRerunQueued = true;
    return;
  }
  _dashRendering = true;
  try {
    await renderDashboardSlotsInner();
  } finally {
    _dashRendering = false;
    if (_dashRerunQueued) {
      _dashRerunQueued = false;
      renderDashboardSlots();
    }
  }
}

async function renderDashboardSlotsInner() {
  await loadAppPreviewSettings();
  const focusSection = document.getElementById('sidebar-focus-section');
  const focusNav = document.getElementById('sidebar-focus-nav');
  
  // 读取已禁用的插件列表
  let disabledList = [];
  try {
    const s = await window.WebBox.fs.read('_disabled_plugins.json') || '[]';
    disabledList = JSON.parse(s);
  } catch (err) {}

  // 1. 获取所有数据（在修改 DOM 之前完成所有的 await，避免并发竞态）
  let recommendations = [];
  let badges = [];
  let sidebarItems = [];
  const pluginIconMap = new Map();

  // 1a. Recommendations / 今日聚焦
  if (focusSection && focusNav) {
    const slots = (window.WebBox?.dashboard?.slots?.recommendations || []).filter(slot => !disabledList.includes(slot.pluginName));
    for (const slot of slots) {
      try {
        if (typeof slot.getCards === 'function') {
          const cards = await slot.getCards();
          if (Array.isArray(cards)) {
            recommendations.push(...cards);
          }
        }
      } catch (e) {
        console.error("加载推荐卡片失败:", e);
      }
    }
  }

  // 建立插件名称与其自定义图标的映射
  recommendations.forEach(card => {
    if (card.appName && card.icon) {
      pluginIconMap.set(card.appName, card.icon);
    }
  });

  // 1b. Card Badges
  const badgeSlots = (window.WebBox?.dashboard?.slots?.['card-badges'] || []).filter(slot => !disabledList.includes(slot.pluginName));
  for (const slot of badgeSlots) {
    try {
      if (typeof slot.getBadges === 'function') {
        const result = await slot.getBadges();
        if (Array.isArray(result)) {
          badges.push(...result);
        }
      }
    } catch (e) {
      console.error("加载插件角标失败:", e);
    }
  }

  // 1c. Card Icons Slots
  const cardIconSlots = (window.WebBox?.dashboard?.slots?.['card-icons'] || []).filter(slot => !disabledList.includes(slot.pluginName));

  // 1d. Sidebar Items
  const sidebarSlots = (window.WebBox?.dashboard?.slots?.['sidebar-items'] || []).filter(slot => !disabledList.includes(slot.pluginName));
  for (const slot of sidebarSlots) {
    try {
      if (typeof slot.getItems === 'function') {
        const result = await slot.getItems();
        if (Array.isArray(result)) {
          sidebarItems.push(...result);
        }
      }
    } catch (e) {
      console.error("加载侧边栏插件条目失败:", e);
    }
  }

  // 2. 同步更新 DOM（无 await，保证原子操作）
  
  // 2a. 渲染侧边栏：今日聚焦专区 (100% 由插件注册驱动)
  if (focusSection && focusNav) {
    focusNav.innerHTML = '';
    
    if (recommendations && recommendations.length > 0) {
      // 过滤出所有未完成项
      const uncompletedCards = recommendations.filter(card => !card.completed);
      
      if (uncompletedCards.length === 0) {
        // 所有注册项目均已打卡完成：呈现一行极淡总结
        focusNav.innerHTML = `<div class="sidebar-empty-hint">今日待办全完成</div>`;
      } else {
        //仅展示未完成的聚焦项目（已完成项直接消掉隐去）
        for (const card of uncompletedCards) {
          const btnEl = document.createElement('button');
          btnEl.className = 'sidebar-btn';
          btnEl.innerHTML = `<span class="sidebar-btn-text" title="${escapeHtml(card.appName)}">${escapeHtml(card.appName)}</span>`;

          btnEl.addEventListener('click', async () => {
            try {
              await api.launchAppByName(card.appName);
            } catch (e) {
              alert(`启动应用失败: ${e}`);
            }
          });
          focusNav.appendChild(btnEl);
        }
      }
    } else {
      // 没有任何插件注册聚焦项目时，优雅显示无焦点提示行
      focusNav.innerHTML = `<div class="sidebar-empty-hint">暂无聚焦</div>`;
    }
    focusSection.style.display = 'flex';
  }

  // 2b. 渲染侧边栏：插件扩展专区
  const pluginsSection = document.getElementById('sidebar-plugins-section');
  const pluginsNav = document.getElementById('sidebar-plugins-nav');

  if (pluginsSection && pluginsNav) {
    pluginsNav.innerHTML = '';
    if (sidebarItems && sidebarItems.length > 0) {
      for (const item of sidebarItems) {
        const btnEl = document.createElement('button');
        btnEl.className = 'sidebar-btn';
        btnEl.innerHTML = `<span class="sidebar-btn-text" title="${escapeHtml(item.label)}">${escapeHtml(item.label)}</span>`;
        btnEl.addEventListener('click', () => {
          if (typeof item.onClick === 'function') {
            item.onClick();
          }
        });
        pluginsNav.appendChild(btnEl);
      }
    } else {
      pluginsNav.innerHTML = `<div class="sidebar-empty-hint">暂无插件</div>`;
    }
    pluginsSection.style.display = 'flex';
  }

  // 2b. Render Card Badges
  document.querySelectorAll('.card-badge-plugin').forEach(b => b.remove());
  for (const item of badges) {
    const cardEl = document.querySelector(`.app-card[data-app-name="${item.appName}"]`);
    if (cardEl) {
      const badgeEl = document.createElement('div');
      badgeEl.className = 'card-badge card-badge-plugin';
      badgeEl.textContent = item.badge;
      badgeEl.style.backgroundColor = item.color || 'var(--accent)';
      cardEl.appendChild(badgeEl);
    }
  }

  // 2c. Render Card Custom Icons & Preview Widgets
  const previewSlots = (window.WebBox?.dashboard?.slots?.['card-preview'] || []).filter(slot => !disabledList.includes(slot.pluginName));
  
  for (const cardEl of document.querySelectorAll('.app-card')) {
    const appName = cardEl.getAttribute('data-app-name');
    const appId = cardEl.getAttribute('data-app-id');
    const thumbnailEl = cardEl.querySelector('.card-thumbnail');
    const glassIconEl = cardEl.querySelector('.card-glass-icon');
    if (!thumbnailEl) continue;

    // 1. 获取并渲染卡片图标（优先专用 card-icons 槽 -> 其次推荐 recommendations 槽 -> 最后保留默认 getAppIcon 兜底）
    let customIcon = null;
    for (const slot of cardIconSlots) {
      if (typeof slot.getIcon === 'function') {
        try {
          const icon = await slot.getIcon(appName);
          if (icon) {
            customIcon = icon;
            break;
          }
        } catch (e) {
          console.error(`获取 ${appName} 专用卡片图标失败:`, e);
        }
      }
    }

    if (!customIcon && pluginIconMap.has(appName)) {
      customIcon = pluginIconMap.get(appName);
    }

    if (glassIconEl && customIcon) {
      if (customIcon.trim().startsWith('<svg')) {
        glassIconEl.innerHTML = customIcon;
      } else if (window.WebBox && typeof window.WebBox.getIcon === 'function') {
        glassIconEl.innerHTML = window.WebBox.getIcon(customIcon) || '';
      }
    }

    // 2. 获取该应用已启用的所有预览小组件列表
    const appWidgets = [];
    for (const slot of previewSlots) {
      if (typeof slot.getPreviews === 'function') {
        try {
          const list = await slot.getPreviews(appName);
          if (Array.isArray(list)) {
            appWidgets.push(...list);
          }
        } catch(e) {
          console.error(`获取 ${appName} getPreviews 列表失败:`, e);
        }
      } else if (typeof slot.getPreview === 'function') {
        // 向下兼容单组件 getPreview
        try {
          const previewObj = await slot.getPreview(appName);
          if (previewObj) {
            appWidgets.push({
              id: 'default_widget',
              name: '默认小组件',
              render: slot.getPreview
            });
          }
        } catch(e) {
          console.error(`获取 ${appName} getPreview 失败:`, e);
        }
      }
    }

    // 3. 确定当前卡片展示偏好
    let currentMode = appPreviewSettings[appId];
    if (!currentMode) {
      currentMode = appWidgets.length > 0 ? appWidgets[0].id : 'icon';
    }

    // 4. 动态构建“显示为”二级级联子菜单
    const submenuEl = cardEl.querySelector('.show-as-submenu');
    if (submenuEl) {
      submenuEl.innerHTML = '';
      
      // “图标”选项
      const iconItem = document.createElement('div');
      iconItem.className = 'submenu-item' + (currentMode === 'icon' ? ' active' : '');
      iconItem.textContent = '图标';
      iconItem.addEventListener('click', async (e) => {
        e.stopPropagation();
        await saveAppPreviewSettings(appId, 'icon');
      });
      submenuEl.appendChild(iconItem);

      // 小组件列表选项
      appWidgets.forEach(widget => {
        const item = document.createElement('div');
        item.className = 'submenu-item' + (currentMode === widget.id ? ' active' : '');
        item.textContent = widget.name;
        item.addEventListener('click', async (e) => {
          e.stopPropagation();
          await saveAppPreviewSettings(appId, widget.id);
        });
        submenuEl.appendChild(item);
      });
    }

    // 5. 清理并根据偏好模式渲染卡片头部
    const oldWidget = thumbnailEl.querySelector('.card-widget-container');
    if (oldWidget) oldWidget.remove();

    let widgetRendered = false;

    if (currentMode !== 'icon') {
      const targetWidget = appWidgets.find(w => w.id === currentMode);
      if (targetWidget && typeof targetWidget.render === 'function') {
        try {
          const previewObj = await targetWidget.render(appName);
          if (previewObj && previewObj.type === 'html' && previewObj.html) {
            // 隐藏默认的悬浮毛玻璃字标
            if (glassIconEl) glassIconEl.style.display = 'none';

            // 创建小组件容器，并且叠加在莫兰迪渐变背景上
            const widgetContainer = document.createElement('div');
            widgetContainer.className = 'card-widget-container';
            widgetContainer.style.position = 'absolute';
            widgetContainer.style.inset = '0';
            widgetContainer.style.zIndex = '5';
            widgetContainer.style.display = 'flex';
            widgetContainer.style.width = '100%';
            widgetContainer.style.height = '100%';
            widgetContainer.innerHTML = previewObj.html;

            thumbnailEl.appendChild(widgetContainer);
            widgetRendered = true;
          }
        } catch (e) {
          console.error(`渲染 ${appName} 的插件小组件失败:`, e);
        }
      }
    }

    // 若未渲染小组件（或处于图标模式），确保毛玻璃字标正常显示
    if (!widgetRendered && glassIconEl) {
      glassIconEl.style.display = 'flex';
    }
  }

  // 2d. Render Sidebar Items
  document.querySelectorAll('.sidebar-plugin-item').forEach(item => item.remove());
  const sidebarNav = document.querySelector('.group-tabs-list');
  if (sidebarNav) {
    for (const item of sidebarItems) {
      const itemEl = document.createElement('div');
      itemEl.className = 'sidebar-plugin-item';
      itemEl.innerHTML = `
        <span class="icon">${item.icon || '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'}</span>
        <span>${item.label}</span>
      `;
      itemEl.addEventListener('click', () => {
        if (typeof item.onClick === 'function') {
          item.onClick();
        }
      });
      sidebarNav.appendChild(itemEl);
    }
  }
}

window.renderDashboardSlots = renderDashboardSlots;

let currentEditingPlugin = null;

async function autoSavePluginSettings(pluginName) {
  if (!pluginName) return;
  const fields = document.querySelectorAll('.plugin-setting-field');
  const values = {};
  fields.forEach(field => {
    const key = field.dataset.key;
    const type = field.dataset.type;
    if (!key) return;
    
    if (type === 'toggle') {
      values[key] = field.checked;
    } else if (type === 'number') {
      values[key] = Number(field.value);
    } else {
      values[key] = field.value;
    }
  });
  
  try {
    await window.WebBox.fs.write(`_plugin_settings/${pluginName}.json`, JSON.stringify(values, null, 2));
    
    const slots = window.WebBox?.dashboard?.slots?.settings || [];
    const slot = slots.find(s => s.pluginName === pluginName);
    if (slot && typeof slot.onSettingsChanged === 'function') {
      try {
        slot.onSettingsChanged(values);
      } catch (err) {
        console.error(`插件 ${pluginName} settingsChanged 回调执行出错:`, err);
      }
    }
  } catch (e) {
    console.error(`自动保存插件 ${pluginName} 设置失败:`, e);
  }
}

async function openPluginSettings(pluginName) {
  currentEditingPlugin = pluginName;
  
  const listView = document.getElementById('plugins-list-view');
  const detailView = document.getElementById('plugin-detail-view');
  const titleEl = document.getElementById('plugin-detail-title');
  const descEl = document.getElementById('plugin-detail-desc');
  const bodyEl = document.getElementById('plugin-detail-form-body');
  
  if (!listView || !detailView || !bodyEl) return;
  
  if (titleEl) {
    titleEl.textContent = `更新 ${pluginName}`;
  }
  
  listView.style.display = 'none';
  detailView.style.display = 'block';
  bodyEl.innerHTML = '<div style="color: var(--text-muted); font-size: 13px; padding: 16px;">加载中...</div>';
  
  try {
    const slots = window.WebBox?.dashboard?.slots?.settings || [];
    const slot = slots.find(s => s.pluginName === pluginName);
    if (!slot || typeof slot.getSchema !== 'function') {
      bodyEl.innerHTML = '<div style="color: var(--status-error); font-size: 13px; padding: 16px;">该插件未配置可用的设置项。</div>';
      return;
    }
    
    const schema = slot.getSchema();
    if (!Array.isArray(schema) || schema.length === 0) {
      bodyEl.innerHTML = '<div style="color: var(--text-muted); font-size: 13px; padding: 16px;">该插件没有需要配置的选项。</div>';
      return;
    }
    
    let savedValues = {};
    try {
      const raw = await window.WebBox.fs.read(`_plugin_settings/${pluginName}.json`);
      if (raw) {
        savedValues = JSON.parse(raw);
      }
    } catch (e) {
      // 首次加载文件不存在，忽略
    }
    
    bodyEl.innerHTML = '';
    schema.forEach(field => {
      if (!field.key || !field.type || !field.label) {
        console.warn('忽略非法的插件配置字段:', field);
        return;
      }
      
      const val = savedValues[field.key] !== undefined ? savedValues[field.key] : (field.default !== undefined ? field.default : '');
      
      const rowEl = document.createElement('div');
      rowEl.className = 'codex-settings-row';
      rowEl.style.flexDirection = 'column';
      rowEl.style.alignItems = 'stretch';
      rowEl.style.gap = '8px';
      
      const textWrapper = document.createElement('div');
      textWrapper.className = 'codex-row-text';
      
      const titleItem = document.createElement('div');
      titleItem.className = 'codex-row-title';
      titleItem.textContent = field.label;
      textWrapper.appendChild(titleItem);
      
      if (field.description) {
        const itemDesc = document.createElement('div');
        itemDesc.className = 'codex-row-desc';
        itemDesc.textContent = field.description;
        textWrapper.appendChild(itemDesc);
      }
      
      rowEl.appendChild(textWrapper);
      
      const controlWrapper = document.createElement('div');
      controlWrapper.className = 'settings-row-control';
      controlWrapper.style.width = '100%';

      if (field.type === 'toggle') {
        rowEl.style.flexDirection = 'row';
        rowEl.style.alignItems = 'center';
        rowEl.style.justifyContent = 'space-between';
        
        const switchWrap = document.createElement('div');
        switchWrap.className = 'switch-container';

        const checkInput = document.createElement('input');
        checkInput.type = 'checkbox';
        checkInput.className = 'form-switch-checkbox plugin-setting-field';
        checkInput.checked = !!val;
        checkInput.id = `plugin-opt-${field.key}`;
        checkInput.dataset.key = field.key;
        checkInput.dataset.type = 'toggle';

        checkInput.addEventListener('change', () => autoSavePluginSettings(pluginName));

        const checkLabel = document.createElement('label');
        checkLabel.className = 'form-switch-label';
        checkLabel.htmlFor = checkInput.id;

        switchWrap.appendChild(checkInput);
        switchWrap.appendChild(checkLabel);
        controlWrapper.appendChild(switchWrap);
      } else if (field.type === 'select') {
        const optionsList = Array.isArray(field.options) ? field.options.map(opt => typeof opt === 'object' ? opt : { label: String(opt), value: String(opt) }) : [];
        
        const hiddenField = document.createElement('input');
        hiddenField.type = 'hidden';
        hiddenField.value = val;
        hiddenField.dataset.key = field.key;
        hiddenField.dataset.type = 'select';
        hiddenField.className = 'plugin-setting-field';

        const customSelect = createCustomSelectComponent({
          options: optionsList,
          value: val,
          onChange: (selectedVal) => {
            hiddenField.value = selectedVal;
            autoSavePluginSettings(pluginName);
          }
        });

        controlWrapper.appendChild(hiddenField);
        controlWrapper.appendChild(customSelect.element);
      } else if (field.type === 'textarea') {
        const inputEl = document.createElement('textarea');
        inputEl.className = 'form-input plugin-setting-field';
        inputEl.style.width = '100%';
        inputEl.style.minHeight = '60px';
        inputEl.rows = field.rows || 3;
        inputEl.value = val;
        inputEl.dataset.key = field.key;
        inputEl.dataset.type = 'textarea';
        if (field.placeholder) inputEl.placeholder = field.placeholder;
        inputEl.addEventListener('input', () => autoSavePluginSettings(pluginName));
        controlWrapper.appendChild(inputEl);
      } else if (field.type === 'number') {
        const inputEl = document.createElement('input');
        inputEl.type = 'number';
        inputEl.className = 'form-input plugin-setting-field';
        inputEl.style.width = '100%';
        inputEl.value = val;
        inputEl.dataset.key = field.key;
        inputEl.dataset.type = 'number';
        if (field.min !== undefined) inputEl.min = field.min;
        if (field.max !== undefined) inputEl.max = field.max;
        inputEl.addEventListener('input', () => autoSavePluginSettings(pluginName));
        controlWrapper.appendChild(inputEl);
      } else if (field.type === 'button') {
        const btnEl = document.createElement('button');
        btnEl.type = 'button';
        btnEl.className = 'btn-codex-action';
        btnEl.style.width = '100%';
        btnEl.style.padding = '8px 14px';
        btnEl.textContent = field.buttonText || field.label || '点击执行';

        btnEl.addEventListener('click', (e) => {
          e.preventDefault();
          if (typeof field.onClick === 'function') {
            const currentValues = {};
            const fields = document.querySelectorAll('.plugin-setting-field');
            fields.forEach(f => {
              const k = f.dataset.key;
              const t = f.dataset.type;
              if (!k) return;
              if (t === 'toggle') {
                currentValues[k] = f.checked;
              } else if (t === 'number') {
                currentValues[k] = Number(f.value);
              } else {
                currentValues[k] = f.value;
              }
            });
            field.onClick(currentValues);
          }
        });

        controlWrapper.appendChild(btnEl);
      } else {
        const inputEl = document.createElement('input');
        inputEl.type = 'text';
        inputEl.className = 'form-input plugin-setting-field';
        inputEl.style.width = '100%';
        inputEl.value = val;
        inputEl.dataset.key = field.key;
        inputEl.dataset.type = 'text';
        if (field.placeholder) inputEl.placeholder = field.placeholder;
        inputEl.addEventListener('input', () => autoSavePluginSettings(pluginName));
        controlWrapper.appendChild(inputEl);
      }

      rowEl.appendChild(controlWrapper);
      bodyEl.appendChild(rowEl);
    });

    const oldTip = detailView.querySelector('.plugin-detail-footer-tip');
    if (oldTip) oldTip.remove();

    const footerTip = document.createElement('div');
    footerTip.className = 'plugin-detail-footer-tip';
    footerTip.style.marginTop = '16px';
    footerTip.style.paddingBottom = '32px';
    footerTip.style.color = 'var(--text-secondary)';
    footerTip.style.fontSize = '12px';
    footerTip.style.opacity = '0.65';
    footerTip.style.display = 'flex';
    footerTip.style.alignItems = 'center';
    footerTip.style.gap = '6px';
    footerTip.innerHTML = `
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
        <polyline points="22 4 12 14.01 9 11.01"></polyline>
      </svg>
      <span>更改已实时自动持久化保存</span>
    `;
    detailView.appendChild(footerTip);
    
  } catch (e) {
    bodyEl.innerHTML = `<div style="color: var(--status-error); font-size: 13px; padding: 16px;">加载设置项失败: ${e}</div>`;
  }
}
window.openPluginSettings = openPluginSettings;

function toggleView(isSettings) {
  const mainNav = document.getElementById('sidebar-main-nav');
  const settingsNav = document.getElementById('sidebar-settings-nav');
  const mainAppsView = document.getElementById('main-apps-view');
  const settingsView = document.getElementById('settings-view');

  if (isSettings) {
    if (mainNav) { mainNav.style.display = 'none'; mainNav.classList.add('tab-content-hidden'); }
    if (settingsNav) { settingsNav.style.display = 'flex'; settingsNav.classList.remove('tab-content-hidden'); }
    if (mainAppsView) { mainAppsView.style.display = 'none'; mainAppsView.classList.add('tab-content-hidden'); }
    if (settingsView) { settingsView.style.display = 'flex'; settingsView.classList.remove('tab-content-hidden'); }
  } else {
    if (mainNav) { mainNav.style.display = 'flex'; mainNav.classList.remove('tab-content-hidden'); }
    if (settingsNav) { settingsNav.style.display = 'none'; settingsNav.classList.add('tab-content-hidden'); }
    if (mainAppsView) { mainAppsView.style.display = 'flex'; mainAppsView.classList.remove('tab-content-hidden'); }
    if (settingsView) { settingsView.style.display = 'none'; settingsView.classList.add('tab-content-hidden'); }
    if (window.checkEmptyState) window.checkEmptyState();
  }
}
window.toggleView = toggleView;

function setupEventListenersSynchronously() {
  // 1a-0. 绑定自定义标题栏窗口控制逻辑
  const appWindow = getCurrentWindow();
  const titlebarMin = document.getElementById('titlebar-minimize');
  const titlebarMax = document.getElementById('titlebar-maximize');
  const titlebarClose = document.getElementById('titlebar-close');

  const updateMaximizeIcon = async () => {
    if (!titlebarMax) return;
    try {
      const isMax = await appWindow.isMaximized();
      if (isMax) {
        // 渲染重叠双方框 (窗口化/还原图标)
        titlebarMax.innerHTML = `
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3.5 1.5h7v7h-7z"/>
            <path d="M1.5 3.5v7h7"/>
          </svg>
        `;
        titlebarMax.title = "还原";
      } else {
        // 渲染单方框 (最大化图标)
        titlebarMax.innerHTML = `
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.2">
            <rect x="1" y="1" width="8" height="8" rx="0.5"/>
          </svg>
        `;
        titlebarMax.title = "最大化";
      }
    } catch (e) {
      console.error('更新最大化图标失败:', e);
    }
  };

  updateMaximizeIcon();
  // DOM resize 在系统级窗口操作（Win+↑、拖拽贴边、Aero Snap）下不一定触发，
  // 补听 Tauri 原生 resize 事件确保最大化图标与真实窗口状态同步。
  window.addEventListener('resize', updateMaximizeIcon);
  appWindow.onResized(() => updateMaximizeIcon());

  if (titlebarMin) titlebarMin.addEventListener('click', () => appWindow.minimize());
  if (titlebarMax) {
    titlebarMax.addEventListener('click', async () => {
      if (await appWindow.isMaximized()) {
        await appWindow.unmaximize();
      } else {
        await appWindow.maximize();
      }
      setTimeout(updateMaximizeIcon, 60);
    });
  }
  if (titlebarClose) titlebarClose.addEventListener('click', () => appWindow.close());

  const appSettingsCancel = document.getElementById('btn-settings-cancel');
  if (appSettingsCancel) {
    appSettingsCancel.addEventListener('click', () => {
      const modal = document.getElementById('settings-modal');
      if (modal) modal.style.display = 'none';
    });
  }

  // 1b. 绑定全局设置按钮和弹窗逻辑 (同步立即绑定)
  const btnGlobalSettings = document.getElementById('btn-global-settings');
  const btnGlobalCancel = document.getElementById('btn-global-cancel');

  if (btnGlobalSettings) {
    btnGlobalSettings.addEventListener('click', () => {
      switchGlobalTab('general');
      renderCustomCategoriesWall();
      updateDefaultCategoryDropdown();
      toggleView(true);
    });
  }

  if (btnGlobalCancel) {
    btnGlobalCancel.addEventListener('click', () => {
      toggleView(false);
    });
  }

  // 绑定插件详情子视图原位返回按钮
  const btnPluginDetailBack = document.getElementById('btn-plugin-detail-back');
  if (btnPluginDetailBack) {
    btnPluginDetailBack.addEventListener('click', () => {
      const listView = document.getElementById('plugins-list-view');
      const detailView = document.getElementById('plugin-detail-view');
      if (listView) listView.style.display = 'block';
      if (detailView) detailView.style.display = 'none';
      currentEditingPlugin = null;
    });
  }

  // 同步绑定系统控制按钮（彻底解决点击无反应问题）
  const btnOpenPluginsFolder = document.getElementById('btn-open-plugins-folder');
  if (btnOpenPluginsFolder) {
    btnOpenPluginsFolder.addEventListener('click', async () => {
      try {
        await api.openPluginsFolder();
      } catch (e) {
        alert(`打开插件文件夹失败: ${e}`);
      }
    });
  }

  const btnSelectGlobalBackupDir = document.getElementById('btn-select-global-backup-dir');
  if (btnSelectGlobalBackupDir) {
    btnSelectGlobalBackupDir.addEventListener('click', async () => {
      try {
        const folder = await api.pickFolder();
        if (folder) {
          const globalBackupDirInput = document.getElementById('global-backup-dir');
          if (globalBackupDirInput) {
            globalBackupDirInput.value = folder;
          }
        }
      } catch (e) {
        alert(`选择文件夹失败: ${e}`);
      }
    });
  }

  // 使用事件委托 (Event Delegation) 代理设置侧边栏所有按钮点击，彻底保障 100% 秒级响应
  const settingsNav = document.getElementById('sidebar-settings-nav');
  if (settingsNav) {
    settingsNav.addEventListener('click', (e) => {
      const btn = e.target.closest('.settings-tab-btn');
      if (!btn) return;
      const tabName = btn.dataset.tab;
      if (!tabName) return;
      settingsNav.querySelectorAll('.settings-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      switchGlobalTab(tabName);
    });
  }
}

async function init() {
  setupEventListenersSynchronously();
  toggleView(false);
  let apps = [];
  let running = [];
  const btnGlobalSettings = document.getElementById('btn-global-settings');
  const btnGlobalCancel = document.getElementById('btn-global-cancel');
  const btnGlobalSave = document.getElementById('btn-global-save');
  
  if (btnGlobalSettings) {
    btnGlobalSettings.addEventListener('click', async () => {
      const globalBackupDirInput = document.getElementById('global-backup-dir');
      const globalBackupEnabledInput = document.getElementById('global-backup-enabled');
      const globalAlwaysOnTopInput = document.getElementById('global-always-on-top');

      if (window.globalConfig) {
        tempCustomCategories = [...window.globalConfig.custom_categories];
        tempDefaultCategory = window.globalConfig.default_category || '全部';
        if (globalBackupDirInput) {
          globalBackupDirInput.value = window.globalConfig.global_backup_dir || '';
        }
        if (globalBackupEnabledInput) {
          globalBackupEnabledInput.checked = window.globalConfig.global_backup_enabled || false;
        }
      } else {
        tempCustomCategories = [];
        tempDefaultCategory = '全部';
        if (globalBackupDirInput) {
          globalBackupDirInput.value = '';
        }
        if (globalBackupEnabledInput) {
          globalBackupEnabledInput.checked = false;
        }
      }
      switchGlobalTab('general');
      renderCustomCategoriesWall();
      updateDefaultCategoryDropdown();
      
      // 原位无缝切换展示
      const mainNav = document.getElementById('sidebar-main-nav');
      const settingsNav = document.getElementById('sidebar-settings-nav');
      const mainAppsView = document.getElementById('main-apps-view');
      const settingsView = document.getElementById('settings-view');
      if (mainNav) mainNav.style.display = 'none';
      if (settingsNav) settingsNav.style.display = 'flex';
      if (mainAppsView) mainAppsView.style.display = 'none';
      if (settingsView) settingsView.style.display = 'flex';

      // 绑定置顶开关
      if (globalAlwaysOnTopInput) {
        globalAlwaysOnTopInput.addEventListener('change', async () => {
          try {
            await api.setAlwaysOnTop(globalAlwaysOnTopInput.checked);
          } catch(e) {
            console.error("切换窗口置顶失败:", e);
          }
        });
      }

      // 后台拉取最新配置
      try {
        const config = await api.getGlobalConfig();
        window.globalConfig = config;
        tempCustomCategories = [...config.custom_categories];
        tempDefaultCategory = config.default_category || '全部';
        if (globalBackupDirInput) {
          globalBackupDirInput.value = config.global_backup_dir || '';
        }
        if (globalBackupEnabledInput) {
          globalBackupEnabledInput.checked = config.global_backup_enabled || false;
        }
        renderCustomCategoriesWall();
        updateDefaultCategoryDropdown();
      } catch (e) {
        console.error('刷新全局配置失败:', e);
      }
    });
  }

  if (btnGlobalCancel) {
    btnGlobalCancel.addEventListener('click', () => {
      const mainNav = document.getElementById('sidebar-main-nav');
      const settingsNav = document.getElementById('sidebar-settings-nav');
      const mainAppsView = document.getElementById('main-apps-view');
      const settingsView = document.getElementById('settings-view');
      if (mainNav) mainNav.style.display = 'flex';
      if (settingsNav) settingsNav.style.display = 'none';
      if (mainAppsView) mainAppsView.style.display = 'flex';
      if (settingsView) settingsView.style.display = 'none';
      
      // 退出时重置搜索
      const searchInput = document.getElementById('settings-search-input');
      if (searchInput) {
        searchInput.value = '';
        searchInput.dispatchEvent(new Event('input'));
      }
    });
  }

  // 补全绑定设置侧边栏 Tab 按钮的原位高亮与无缝切页
  document.querySelectorAll('.settings-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tabName = btn.dataset.tab;
      if (!tabName) return;
      document.querySelectorAll('.settings-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      switchGlobalTab(tabName);
    });
  });

  if (btnGlobalSave) {
    btnGlobalSave.addEventListener('click', async () => {
      const selectEl = document.getElementById('global-default-category');
      const selectedDefault = selectEl ? selectEl.value : '全部';
      const globalBackupDirInput = document.getElementById('global-backup-dir');
      const selectedGlobalBackupDir = globalBackupDirInput ? globalBackupDirInput.value.trim() : '';
      const globalBackupEnabledInput = document.getElementById('global-backup-enabled');
      const selectedGlobalBackupEnabled = globalBackupEnabledInput ? globalBackupEnabledInput.checked : false;

      try {
        await api.updateGlobalConfig({
          customCategories: tempCustomCategories,
          defaultCategory: selectedDefault,
          globalBackupDir: selectedGlobalBackupDir || null,
          globalBackupEnabled: selectedGlobalBackupEnabled
        });

        window.globalConfig = await api.getGlobalConfig();
        const currentApps = getCachedApps();
        renderGroupBar(currentApps);

        const mainNav = document.getElementById('sidebar-main-nav');
        const settingsNav = document.getElementById('sidebar-settings-nav');
        const mainAppsView = document.getElementById('main-apps-view');
        const settingsView = document.getElementById('settings-view');
        if (mainNav) mainNav.style.display = 'flex';
        if (settingsNav) settingsNav.style.display = 'none';
        if (mainAppsView) mainAppsView.style.display = 'flex';
        if (settingsView) settingsView.style.display = 'none';
        // 退出时重置搜索
        const searchInput = document.getElementById('settings-search-input');
        if (searchInput) {
          searchInput.value = '';
          searchInput.dispatchEvent(new Event('input'));
        }
      } catch (e) {
        alert(`保存全局设置失败: ${e}`);
      }
    });
  }

  // 绑定设置检索过滤逻辑
  const settingsSearchInput = document.getElementById('settings-search-input');
  if (settingsSearchInput) {
    settingsSearchInput.addEventListener('input', (e) => {
      const query = e.target.value.toLowerCase().trim();
      const rows = document.querySelectorAll('#settings-view .settings-row');
      const sectionTitles = document.querySelectorAll('#settings-view .settings-group-section-title');
      
      // 1. 过滤配置行
      rows.forEach(row => {
        const titleEl = row.querySelector('.settings-row-title');
        const descEl = row.querySelector('.settings-row-desc');
        const text = (titleEl ? titleEl.textContent : '') + ' ' + (descEl ? descEl.textContent : '');
        if (text.toLowerCase().includes(query)) {
          row.style.display = 'flex';
        } else {
          row.style.display = 'none';
        }
      });
      
      // 2. 联动过滤卡片组 (若组内无可显示行则整体隐藏)
      document.querySelectorAll('#settings-view .settings-card-group').forEach(group => {
        const hasVisible = Array.from(group.querySelectorAll('.settings-row')).some(row => row.style.display !== 'none');
        if (hasVisible) {
          group.style.display = 'flex';
        } else {
          group.style.display = 'none';
        }
      });
      
      // 3. 联动过滤分类小标题 (若对应组隐藏则标题也隐藏)
      sectionTitles.forEach(title => {
        let sibling = title.nextElementSibling;
        while (sibling && !sibling.classList.contains('settings-card-group')) {
          sibling = sibling.nextElementSibling;
        }
        if (sibling && sibling.classList.contains('settings-card-group')) {
          title.style.display = sibling.style.display;
        }
      });
    });
  }

  // 1c. 绑定添加自定义分类按钮逻辑
  const btnAddCategory = document.getElementById('btn-add-category');
  const inputNewCategory = document.getElementById('input-new-category');
  if (btnAddCategory && inputNewCategory) {
    btnAddCategory.addEventListener('click', () => {
      const newCat = inputNewCategory.value.trim();
      if (!newCat) {
        alert('分类名称不能为空');
        return;
      }
      if (newCat === '全部' || newCat === '未分类') {
        alert('不能添加系统保留的分类名称');
        return;
      }
      if (tempCustomCategories.includes(newCat)) {
        alert('分类已存在');
        return;
      }
      tempCustomCategories.push(newCat);
      inputNewCategory.value = '';
      renderTempCategories();
      updateDefaultCategoryDropdown();
    });
  }

  // 1d. 绑定全局设置内的 Tab 切换
  document.querySelectorAll('.settings-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      switchGlobalTab(btn.dataset.tab);
    });
  });

  // 2. 加载配置并渲染应用列表
  // 2a. 加载全局配置
  try {
    const globalConfig = await api.getGlobalConfig();
    window.globalConfig = globalConfig;
    if (globalConfig && globalConfig.default_category) {
      setFilterGroup(globalConfig.default_category);
    } else {
      setFilterGroup('全部');
    }
  } catch (error) {
    console.error('加载全局配置失败:', error);
    setFilterGroup('全部');
  }

  // 2b. 加载应用列表
  try {
    apps = await api.listApps();
  } catch (error) {
    console.error('加载应用列表失败:', error);
    apps = [];
  }

  // 2c. 获取运行中应用状态
  try {
    running = await api.getRunning();
  } catch (error) {
    console.error('获取运行中应用状态失败:', error);
    running = [];
  }

  // 2d. 渲染应用列表与左侧栏
  try {
    renderAppList(apps, running);
    renderGroupBar(apps);
  } catch (error) {
    console.error('渲染界面失败:', error);
  }

  // 3. 监听 Tauri 的拖拽事件以显示视觉反馈
  await listen('tauri://drag-enter', () => {
    const overlay = document.getElementById('drop-overlay');
    if (overlay) overlay.classList.add('active');
  });

  await listen('tauri://drag-leave', () => {
    const overlay = document.getElementById('drop-overlay');
    if (overlay) overlay.classList.remove('active');
  });

  await listen('tauri://drag-drop', async (event) => {
    const overlay = document.getElementById('drop-overlay');
    if (overlay) overlay.classList.remove('active');

    const paths = event.payload.paths;
    if (paths && paths.length > 0) {
      const isPluginsTabOpen = document.getElementById('tab-content-plugins') &&
                               document.getElementById('tab-content-plugins').style.display === 'flex';
      for (const path of paths) {
        if (path.toLowerCase().endsWith('.zip') && isPluginsTabOpen) {
          try {
            await api.installPluginFromZip(path);
            alert('插件安装成功！');
            loadPluginsData();
          } catch(e) {
            alert(`安装插件失败: ${e}`);
          }
        } else {
          await addAppFromPath(path);
        }
      }
    }
  });

  // 4. 监听截图完成通知，实时增量刷新卡片缩略图
  await listen('thumbnail-updated', (event) => {
    const appId = event.payload;
    if (appId) {
      const imgEl = document.querySelector(`img[data-app-id="${appId}"]`);
      if (imgEl) {
        clearThumbnailCache(appId);
        loadThumbnail(imgEl, appId);
      }
    }
  });

  // 5. 监听共享数据更新通知，实时重新渲染插件槽位
  await listen('shared-data-updated', (event) => {
    if (window.renderDashboardSlots) {
      window.renderDashboardSlots();
    }
  });

  // 6. 初始化默认显示主应用视图，保障卡片展现
  toggleView(false);
}

window.init = init;
if (document.readyState === 'complete' || document.readyState === 'interactive') {
  init();
} else {
  document.addEventListener('DOMContentLoaded', init);
}





