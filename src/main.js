import { listen } from '@tauri-apps/api/event';
import { api } from './ipc.js';
import { initDialogLightDismiss } from './utils/dom.js';
import { initTitlebar } from './features/window/titlebar.js';
import { renderAppList, addAppFromPath, setFilterGroup } from './features/cards/app-manager.js';
import { renderGroupBar, initSettingsEvents, toggleView, setGlobalConfig } from './features/settings/global-settings.js';
import { requestDashboardRefresh, renderDashboardSlots } from './features/dashboard/dashboard-slots.js';
import { loadPluginsData } from './features/plugins/plugin-manager.js';
import { initLogger, showToast } from './utils/logger.js';

// GPU 护栏：页面不可见时暂停全部 CSS 动画
document.addEventListener('visibilitychange', () => {
  document.body.classList.toggle('webbox-anims-paused', document.hidden);
});

async function importFromPicker() {
  try {
    const folder = await api.pickFolder();
    if (folder) {
      await addAppFromPath(folder);
    }
  } catch (error) {
    showToast(`导入失败: ${error}`, 'error');
  }
}

async function init() {
  await initLogger();
  initDialogLightDismiss();
  initTitlebar();
  initSettingsEvents();
  toggleView(false);

  const btnAddApp = document.getElementById('btn-add-app');
  if (btnAddApp) btnAddApp.addEventListener('click', importFromPicker);
  const btnEmptyImport = document.getElementById('btn-empty-import');
  if (btnEmptyImport) btnEmptyImport.addEventListener('click', importFromPicker);

  // 1. 加载全局配置
  try {
    const globalConfig = await api.getGlobalConfig();
    setGlobalConfig(globalConfig);
    setFilterGroup(globalConfig?.default_category || '全部');
  } catch (error) {
    console.error('加载全局配置失败:', error);
    setFilterGroup('全部');
  }

  // 2. 加载应用列表
  let apps = [];
  let running = [];
  try {
    apps = await api.listApps();
  } catch (error) {
    console.error('加载应用列表失败:', error);
  }
  try {
    running = await api.getRunning();
  } catch (error) {}

  renderAppList(apps, running);
  renderGroupBar(apps);

  // 3. 监听全局拖拽事件
  try {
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
        const pluginsTab = document.getElementById('tab-content-plugins');
        const isPluginsTabOpen = pluginsTab && !pluginsTab.classList.contains('tab-content-hidden');
        for (const path of paths) {
          if (path.toLowerCase().endsWith('.zip') && isPluginsTabOpen) {
            try {
              await api.installPluginFromZip(path);
              showToast('插件已安装');
              loadPluginsData();
            } catch (e) {
              showToast(`安装插件失败: ${e}`, 'error');
            }
          } else {
            await addAppFromPath(path);
          }
        }
      }
    });
  } catch (e) {
    console.warn('Tauri 拖拽事件监听初始化失败:', e);
  }

  // 4. 监听 IPC 广播与共享数据变动
  try {
    await listen('webbox://dashboard-updated', () => requestDashboardRefresh());
    await listen('shared-data-updated', () => renderDashboardSlots());
  } catch (e) {}
}

if (document.readyState === 'complete' || document.readyState === 'interactive') {
  init();
} else {
  document.addEventListener('DOMContentLoaded', init);
}
