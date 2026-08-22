/**
 * 应用图标映射与莫兰迪色彩渐变背景生成器
 */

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

export function getAppGradient(appName) {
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
