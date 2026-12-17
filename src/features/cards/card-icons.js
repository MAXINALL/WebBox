/**
 * 应用线框图标映射
 */

export function getAppIcon(appName) {
  const name = (appName || '').toLowerCase();
  let iconName = 'globe';

  if (name.includes('锻炼') || name.includes('运动') || name.includes('健康') || name.includes('健身') || name.includes('跑步') || name.includes('workout') || name.includes('fit')) {
    iconName = 'activity';
  } else if (name.includes('刷题') || name.includes('题库') || name.includes('客观题') || name.includes('试题') || name.includes('习题') || name.includes('考试') || name.includes('代码') || name.includes('开发') || name.includes('编程') || name.includes('code') || name.includes('quiz')) {
    iconName = 'code';
  } else if (name.includes('账本') || name.includes('记账') || name.includes('财富') || name.includes('钱包') || name.includes('理财') || name.includes('money')) {
    iconName = 'dollar-sign';
  } else if (name.includes('阅读') || name.includes('图书') || name.includes('小说') || name.includes('日记') || name.includes('英语') || name.includes('词') || name.includes('书') || name.includes('book')) {
    iconName = 'book-open';
  } else if (name.includes('设置') || name.includes('系统') || name.includes('配置') || name.includes('settings')) {
    iconName = 'settings';
  } else if (name.includes('工具') || name.includes('计算') || name.includes('转换') || name.includes('tool')) {
    iconName = 'tool';
  } else if (name.includes('专注') || name.includes('番茄') || name.includes('时钟') || name.includes('timer') || name.includes('clock')) {
    iconName = 'clock';
  } else if (name.includes('游戏') || name.includes('娱乐') || name.includes('game') || name.includes('play')) {
    iconName = 'play';
  } else {
    const icons = ['compass', 'hard-drive', 'layers', 'sliders', 'database'];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    iconName = icons[Math.abs(hash) % icons.length];
  }

  if (window.WebBox && typeof window.WebBox.getIcon === 'function') {
    const iconSvg = window.WebBox.getIcon(iconName);
    if (iconSvg) return iconSvg;
  }

  const FALLBACK_SVGS = {
    code: '<polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline>',
    'book-open': '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>',
    clock: '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>',
    activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>',
  };
  const body = FALLBACK_SVGS[iconName] || '<circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>';
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}
