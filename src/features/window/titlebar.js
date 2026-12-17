import { getCurrentWindow } from '@tauri-apps/api/window';

export function initTitlebar() {
  if (!window.__TAURI_INTERNALS__) return;
  const appWindow = getCurrentWindow();
  const titlebarMin = document.getElementById('titlebar-minimize');
  const titlebarMax = document.getElementById('titlebar-maximize');
  const titlebarClose = document.getElementById('titlebar-close');

  const updateMaximizeIcon = async () => {
    if (!titlebarMax) return;
    try {
      const isMax = await appWindow.isMaximized();
      if (isMax) {
        titlebarMax.innerHTML = `
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3.5 1.5h7v7h-7z"/>
            <path d="M1.5 3.5v7h7"/>
          </svg>
        `;
        titlebarMax.title = "还原";
      } else {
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
}
