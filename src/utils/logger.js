import { api } from '../ipc.js';

let cachedLevel = 'info';
let isLoggingEnabled = true;

const LEVEL_WEIGHTS = {
  debug: 1,
  info: 2,
  warn: 3,
  error: 4,
};

export async function initLogger() {
  try {
    const settings = await api.getLogSettings();
    isLoggingEnabled = settings.enabled;
    cachedLevel = settings.level || 'info';
  } catch (e) {
    // 降级为默认
  }

  // 1. 捕获全局 JavaScript 运行时未处理异常
  window.addEventListener('error', (event) => {
    const errorMsg = event.message || '未知脚本错误';
    const source = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : 'unknown';
    const stack = event.error ? event.error.stack : null;
    
    log.error(`[UncaughtError] ${errorMsg} at ${source}`, stack);
    showToast(`系统异常: ${errorMsg}`, 'error');
  });

  // 2. 捕获未处理的 Promise 拒绝 (Unhandled Promise Rejection)
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason);
    const stack = reason instanceof Error ? reason.stack : null;

    log.error(`[UnhandledRejection] ${msg}`, stack);
    showToast(`异步操作失败: ${msg}`, 'error');
  });
}

export function updateLoggerConfig(enabled, level) {
  isLoggingEnabled = enabled;
  cachedLevel = level;
}

function shouldLog(level) {
  if (!isLoggingEnabled) return false;
  const currentWeight = LEVEL_WEIGHTS[level] || 2;
  const targetWeight = LEVEL_WEIGHTS[cachedLevel] || 2;
  return currentWeight >= targetWeight;
}

export const log = {
  debug: (message, extra) => {
    console.debug(`[DEBUG]`, message, extra || '');
    if (shouldLog('debug')) {
      api.logClientMessage('debug', String(message), extra ? String(extra) : null).catch(() => {});
    }
  },
  info: (message, extra) => {
    console.info(`[INFO]`, message, extra || '');
    if (shouldLog('info')) {
      api.logClientMessage('info', String(message), extra ? String(extra) : null).catch(() => {});
    }
  },
  warn: (message, extra) => {
    console.warn(`[WARN]`, message, extra || '');
    if (shouldLog('warn')) {
      api.logClientMessage('warn', String(message), extra ? String(extra) : null).catch(() => {});
    }
  },
  error: (message, stack) => {
    console.error(`[ERROR]`, message, stack || '');
    if (shouldLog('error')) {
      api.logClientMessage('error', String(message), stack ? String(stack) : null).catch(() => {});
    }
  }
};

/**
 * 优雅的莫兰迪 Toast 浮层提示，替代阻断式 alert
 */
export function showToast(message, type = 'info') {
  let toastContainer = document.getElementById('webbox-toast-container');
  if (!toastContainer) {
    toastContainer = document.createElement('div');
    toastContainer.id = 'webbox-toast-container';
    toastContainer.className = 'webbox-toast-container';
    document.body.appendChild(toastContainer);
  }

  const toast = document.createElement('div');
  toast.className = `webbox-toast webbox-toast-${type}`;
  toast.textContent = message;

  toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('toast-show');
  }, 10);

  setTimeout(() => {
    toast.classList.remove('toast-show');
    toast.classList.add('toast-closing');
    setTimeout(() => {
      toast.remove();
    }, 180);
  }, 3000);
}
