import { api } from '../../ipc.js';
import { escapeHtml } from '../../utils/dom.js';
import { bus } from '../../utils/event-bus.js';

let appPreviewSettings = null;
let dashRefreshTimer = null;
let dashRefreshPendingWhileHidden = false;
let _dashRendering = false;
let _dashRerunQueued = false;

export function requestDashboardRefresh() {
  if (document.hidden) {
    dashRefreshPendingWhileHidden = true;
    return;
  }
  if (dashRefreshTimer) clearTimeout(dashRefreshTimer);
  dashRefreshTimer = setTimeout(() => {
    dashRefreshTimer = null;
    renderDashboardSlots();
  }, 300);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && dashRefreshPendingWhileHidden) {
    dashRefreshPendingWhileHidden = false;
    requestDashboardRefresh();
  }
});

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
      renderDashboardSlots();
    }
  } catch (e) {
    console.error("保存卡片展示偏好配置失败:", e);
  }
}

export async function renderDashboardSlots() {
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
  
  let disabledList = [];
  try {
    const s = await window.WebBox.fs.read('_disabled_plugins.json') || '[]';
    disabledList = JSON.parse(s);
  } catch (err) {}

  let recommendations = [];
  let badges = [];
  let sidebarItems = [];
  const pluginIconMap = new Map();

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

  recommendations.forEach(card => {
    if (card.appName && card.icon) {
      pluginIconMap.set(card.appName, card.icon);
    }
  });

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

  const cardIconSlots = (window.WebBox?.dashboard?.slots?.['card-icons'] || []).filter(slot => !disabledList.includes(slot.pluginName));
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

  if (focusSection && focusNav) {
    focusNav.innerHTML = '';
    if (recommendations && recommendations.length > 0) {
      const uncompletedCards = recommendations.filter(card => !card.completed);
      if (uncompletedCards.length === 0) {
        focusNav.innerHTML = `<div class="sidebar-empty-hint">今日待办全完成</div>`;
      } else {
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
      focusNav.innerHTML = `<div class="sidebar-empty-hint">暂无聚焦</div>`;
    }
    focusSection.classList.remove('is-hidden');
    focusSection.classList.add('is-flex');
  }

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
    pluginsSection.classList.remove('is-hidden');
    pluginsSection.classList.add('is-flex');
  }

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

  const previewSlots = (window.WebBox?.dashboard?.slots?.['card-preview'] || []).filter(slot => !disabledList.includes(slot.pluginName));
  
  for (const cardEl of document.querySelectorAll('.app-card')) {
    const appName = cardEl.getAttribute('data-app-name');
    const appId = cardEl.getAttribute('data-app-id');
    const thumbnailEl = cardEl.querySelector('.card-thumbnail');
    const glassIconEl = cardEl.querySelector('.card-glass-icon');
    if (!thumbnailEl) continue;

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

    let currentMode = appPreviewSettings[appId];
    if (!currentMode) {
      currentMode = appWidgets.length > 0 ? appWidgets[0].id : 'icon';
    }

    const submenuEl = cardEl.querySelector('.show-as-submenu');
    if (submenuEl) {
      submenuEl.innerHTML = '';
      
      const iconItem = document.createElement('div');
      iconItem.className = 'submenu-item' + (currentMode === 'icon' ? ' active' : '');
      iconItem.setAttribute('tabindex', '0');
      iconItem.textContent = '图标';
      iconItem.addEventListener('click', async (e) => {
        e.stopPropagation();
        await saveAppPreviewSettings(appId, 'icon');
      });
      submenuEl.appendChild(iconItem);

      appWidgets.forEach(widget => {
        const item = document.createElement('div');
        item.className = 'submenu-item' + (currentMode === widget.id ? ' active' : '');
        item.setAttribute('tabindex', '0');
        item.textContent = widget.name;
        item.addEventListener('click', async (e) => {
          e.stopPropagation();
          await saveAppPreviewSettings(appId, widget.id);
        });
        submenuEl.appendChild(item);
      });
    }

    const oldWidget = thumbnailEl.querySelector('.card-widget-container');
    if (oldWidget) oldWidget.remove();

    let widgetRendered = false;

    if (currentMode !== 'icon') {
      const targetWidget = appWidgets.find(w => w.id === currentMode);
      if (targetWidget && typeof targetWidget.render === 'function') {
        try {
          const previewObj = await targetWidget.render(appName);
          if (previewObj && previewObj.type === 'html' && previewObj.html) {
            if (glassIconEl) {
              glassIconEl.classList.remove('is-flex');
              glassIconEl.classList.add('is-hidden');
            }

            const widgetContainer = document.createElement('div');
            widgetContainer.className = 'card-widget-container';
            widgetContainer.innerHTML = previewObj.html;

            thumbnailEl.appendChild(widgetContainer);
            widgetRendered = true;
          }
        } catch (e) {
          console.error(`渲染 ${appName} 的插件小组件失败:`, e);
        }
      }
    }

    if (!widgetRendered && glassIconEl) {
      glassIconEl.classList.remove('is-hidden');
      glassIconEl.classList.add('is-flex');
    }
  }

  document.querySelectorAll('.sidebar-plugin-item').forEach(item => item.remove());
  const sidebarNav = document.querySelector('.group-tabs-list');
  if (sidebarNav) {
    for (const item of sidebarItems) {
      const itemEl = document.createElement('div');
      itemEl.className = 'sidebar-plugin-item';
      itemEl.innerHTML = `
        <span class="icon">${item.icon || '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'}</span>
        <span>${escapeHtml(item.label)}</span>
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

bus.on('request-dashboard-render', () => {
  renderDashboardSlots();
});
