import { api } from '../../ipc.js';
import { escapeHtml } from '../../utils/dom.js';
import { bus } from '../../utils/event-bus.js';
import { createCustomSelectComponent } from '../../components/custom-select.js';
import { getCachedApps, getActiveGroup, setFilterGroup } from '../cards/app-manager.js';
import { loadStorageData } from './storage-manager.js';
import { loadPluginsData, closePluginSettings } from '../plugins/plugin-manager.js';
import { loadLogsData, initLogViewerEvents } from './log-viewer.js';

let globalConfig = null;
let tempCustomCategories = [];
let tempDefaultCategory = '全部';
let defaultCategorySelectComponent = null;

export function getGlobalConfig() {
  return globalConfig;
}

export function setGlobalConfig(cfg) {
  globalConfig = cfg;
}

export function renderGroupBar(apps) {
  const bar = document.getElementById('group-bar');
  if (!bar) return;

  const groupsSet = new Set();
  
  if (globalConfig && globalConfig.custom_categories) {
    globalConfig.custom_categories.forEach(cat => {
      if (cat) groupsSet.add(cat);
    });
  }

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

  const hasUncategorized = Array.isArray(apps) && apps.some(app => !app.tags || !app.tags[0]);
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

export function renderCustomCategoriesWall() {
  const container = document.getElementById('custom-categories-wall');
  if (!container) return;
  container.innerHTML = '';

  const allCategoriesSet = new Set(tempCustomCategories);
  const currentApps = getCachedApps();
  currentApps.forEach(app => {
    if (Array.isArray(app.tags)) {
      app.tags.forEach(t => {
        if (t) allCategoriesSet.add(t);
      });
    }
  });

  const allCategoriesList = Array.from(allCategoriesSet);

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

export async function autoSaveCategories() {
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
    globalConfig = await api.getGlobalConfig();
    renderGroupBar(getCachedApps());
  } catch(e) {
    console.error("自动保存分类失败:", e);
  }
}

export function updateDefaultCategoryDropdown() {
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

export function switchGlobalTab(tabName) {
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
  const logsContent = document.getElementById('tab-content-logs');
  const aboutContent = document.getElementById('tab-content-about');

  const allContents = [generalContent, categoriesContent, backupContent, storageContent, pluginsContent, logsContent, aboutContent];
  allContents.forEach(c => {
    if (c) {
      c.classList.remove('is-flex');
      c.classList.add('tab-content-hidden');
    }
  });

  const activeMap = {
    general: generalContent,
    categories: categoriesContent,
    backup: backupContent,
    storage: storageContent,
    plugins: pluginsContent,
    logs: logsContent,
    about: aboutContent
  };

  const target = activeMap[tabName];
  if (target) {
    target.classList.remove('tab-content-hidden');
    target.classList.add('is-flex');
  }

  if (tabName === 'categories') renderCustomCategoriesWall();
  if (tabName === 'storage') loadStorageData();
  if (tabName === 'plugins') loadPluginsData();
  if (tabName === 'logs') loadLogsData();
}

export function toggleView(isSettings) {
  const mainNav = document.getElementById('sidebar-main-nav');
  const settingsNav = document.getElementById('sidebar-settings-nav');
  const mainAppsView = document.getElementById('main-apps-view');
  const settingsView = document.getElementById('settings-view');

  if (isSettings) {
    if (mainNav) { mainNav.classList.remove('is-flex'); mainNav.classList.add('tab-content-hidden'); }
    if (settingsNav) { settingsNav.classList.remove('tab-content-hidden'); settingsNav.classList.add('is-flex'); }
    if (mainAppsView) { mainAppsView.classList.remove('is-flex'); mainAppsView.classList.add('tab-content-hidden'); }
    if (settingsView) { settingsView.classList.remove('tab-content-hidden'); settingsView.classList.add('is-flex'); }
  } else {
    if (mainNav) { mainNav.classList.remove('tab-content-hidden'); mainNav.classList.add('is-flex'); }
    if (settingsNav) { settingsNav.classList.remove('is-flex'); settingsNav.classList.add('tab-content-hidden'); }
    if (mainAppsView) { mainAppsView.classList.remove('tab-content-hidden'); mainAppsView.classList.add('is-flex'); }
    if (settingsView) { settingsView.classList.remove('is-flex'); settingsView.classList.add('tab-content-hidden'); }
  }
}

export function initSettingsEvents() {
  const btnGlobalSettings = document.getElementById('btn-global-settings');
  const btnGlobalCancel = document.getElementById('btn-global-cancel');
  const btnGlobalSave = document.getElementById('btn-global-save');
  const btnPluginDetailBack = document.getElementById('btn-plugin-detail-back');
  const btnOpenPluginsFolder = document.getElementById('btn-open-plugins-folder');
  const btnSelectGlobalBackupDir = document.getElementById('btn-select-global-backup-dir');
  const settingsNav = document.getElementById('sidebar-settings-nav');
  const settingsSearchInput = document.getElementById('settings-search-input');
  const globalAlwaysOnTopInput = document.getElementById('global-always-on-top');

  if (btnGlobalSettings) {
    btnGlobalSettings.addEventListener('click', async () => {
      const globalBackupDirInput = document.getElementById('global-backup-dir');
      const globalBackupEnabledInput = document.getElementById('global-backup-enabled');

      if (globalConfig) {
        tempCustomCategories = [...globalConfig.custom_categories];
        tempDefaultCategory = globalConfig.default_category || '全部';
        if (globalBackupDirInput) globalBackupDirInput.value = globalConfig.global_backup_dir || '';
        if (globalBackupEnabledInput) globalBackupEnabledInput.checked = globalConfig.global_backup_enabled || false;
      }
      
      switchGlobalTab('general');
      renderCustomCategoriesWall();
      updateDefaultCategoryDropdown();
      toggleView(true);

      try {
        globalConfig = await api.getGlobalConfig();
        tempCustomCategories = [...globalConfig.custom_categories];
        tempDefaultCategory = globalConfig.default_category || '全部';
        if (globalBackupDirInput) globalBackupDirInput.value = globalConfig.global_backup_dir || '';
        if (globalBackupEnabledInput) globalBackupEnabledInput.checked = globalConfig.global_backup_enabled || false;
        renderCustomCategoriesWall();
        updateDefaultCategoryDropdown();
      } catch (e) {
        console.error('刷新全局配置失败:', e);
      }
    });
  }

  if (globalAlwaysOnTopInput) {
    globalAlwaysOnTopInput.addEventListener('change', async () => {
      try {
        await api.setAlwaysOnTop(globalAlwaysOnTopInput.checked);
      } catch(e) {
        console.error("切换窗口置顶失败:", e);
      }
    });
  }

  if (btnGlobalCancel) {
    btnGlobalCancel.addEventListener('click', () => {
      toggleView(false);
      if (settingsSearchInput) {
        settingsSearchInput.value = '';
        settingsSearchInput.dispatchEvent(new Event('input'));
      }
    });
  }

  if (btnPluginDetailBack) {
    btnPluginDetailBack.addEventListener('click', () => {
      closePluginSettings();
    });
  }

  if (btnOpenPluginsFolder) {
    btnOpenPluginsFolder.addEventListener('click', async () => {
      try {
        await api.openPluginsFolder();
      } catch (e) {
        alert(`打开插件文件夹失败: ${e}`);
      }
    });
  }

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

        globalConfig = await api.getGlobalConfig();
        renderGroupBar(getCachedApps());
        toggleView(false);

        if (settingsSearchInput) {
          settingsSearchInput.value = '';
          settingsSearchInput.dispatchEvent(new Event('input'));
        }
      } catch (e) {
        alert(`保存全局设置失败: ${e}`);
      }
    });
  }

  if (settingsSearchInput) {
    settingsSearchInput.addEventListener('input', (e) => {
      const query = e.target.value.toLowerCase().trim();
      const rows = document.querySelectorAll('#settings-view .settings-row');
      const sectionTitles = document.querySelectorAll('#settings-view .settings-group-section-title');
      
      rows.forEach(row => {
        const titleEl = row.querySelector('.settings-row-title');
        const descEl = row.querySelector('.settings-row-desc');
        const text = (titleEl ? titleEl.textContent : '') + ' ' + (descEl ? descEl.textContent : '');
        if (text.toLowerCase().includes(query)) {
          row.classList.remove('is-hidden');
          row.classList.add('is-flex');
        } else {
          row.classList.remove('is-flex');
          row.classList.add('is-hidden');
        }
      });
      
      document.querySelectorAll('#settings-view .settings-card-group').forEach(group => {
        const hasVisible = Array.from(group.querySelectorAll('.settings-row')).some(row => !row.classList.contains('is-hidden'));
        if (hasVisible) {
          group.classList.remove('is-hidden');
          group.classList.add('is-flex');
        } else {
          group.classList.remove('is-flex');
          group.classList.add('is-hidden');
        }
      });
      
      sectionTitles.forEach(title => {
        let sibling = title.nextElementSibling;
        while (sibling && !sibling.classList.contains('settings-card-group')) {
          sibling = sibling.nextElementSibling;
        }
        if (sibling && sibling.classList.contains('settings-card-group')) {
          if (sibling.classList.contains('is-hidden')) {
            title.classList.add('is-hidden');
          } else {
            title.classList.remove('is-hidden');
          }
        }
      });
    });
  }

  initLogViewerEvents();

  const btnAboutViewLogs = document.getElementById('btn-about-view-logs');
  if (btnAboutViewLogs) {
    btnAboutViewLogs.addEventListener('click', () => {
      switchGlobalTab('logs');
    });
  }

  const btnAboutOpenConfig = document.getElementById('btn-about-open-config');
  if (btnAboutOpenConfig) {
    btnAboutOpenConfig.addEventListener('click', async () => {
      try {
        await api.openConfigFolder();
      } catch (e) {
        alert(`打开配置目录失败: ${e}`);
      }
    });
  }
}

bus.on('apps-updated', (apps) => {
  renderGroupBar(apps);
});
