import { listen } from '@tauri-apps/api/event';
import { api } from './ipc.js';
import { bus } from './utils/event-bus.js';
import { initTitlebar } from './features/window/titlebar.js';
import { renderAppList, addAppFromPath, setFilterGroup } from './features/cards/app-manager.js';
import { renderGroupBar, initSettingsEvents, toggleView, setGlobalConfig } from './features/settings/global-settings.js';
import { requestDashboardRefresh, renderDashboardSlots } from './features/dashboard/dashboard-slots.js';
import { loadPluginsData } from './features/plugins/plugin-manager.js';
import { initLogger } from './utils/logger.js';

// ── GPU 护栏：页面不可见时暂停一切 CSS 动画 ──
document.addEventListener('visibilitychange', () => {
  document.body.classList.toggle('webbox-anims-paused', document.hidden);
});

async function init() {
  await initLogger();
  initTitlebar();
  initSettingsEvents();
  toggleView(false);

  // 1. 加载全局配置
  let globalConfig = null;
  try {
    globalConfig = await api.getGlobalConfig();
    setGlobalConfig(globalConfig);
    if (globalConfig && globalConfig.default_category) {
      setFilterGroup(globalConfig.default_category);
    } else {
      setFilterGroup('全部');
    }
  } catch (error) {
    console.error('加载全局配置失败:', error);
    setFilterGroup('全部');
  }

  // 2. 加载应用列表与运行状态
  let apps = [];
  let running = [];
  try {
    apps = await api.listApps();
  } catch (error) {
    console.error('加载应用列表失败:', error);
  }
  try {
    running = await api.getRunning();
  } catch (error) {
    console.error('获取运行中应用状态失败:', error);
  }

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
