import { api } from '../../ipc.js';
import { createCustomSelectComponent } from '../../components/custom-select.js';
import { updateLoggerConfig, showToast } from '../../utils/logger.js';

let logLevelSelectComponent = null;
let currentLogLevel = 'info';
let isLoggingEnabled = true;

const LOG_LEVEL_OPTIONS = [
  { label: 'Debug (全部详细调试)', value: 'debug' },
  { label: 'Info (普通业务运行)', value: 'info' },
  { label: 'Warn (仅警告与异常)', value: 'warn' },
  { label: 'Error (仅严重错误)', value: 'error' },
];

export async function loadLogsData() {
  const toggleEl = document.getElementById('log-enabled-toggle');
  const viewerEl = document.getElementById('log-viewer-box');
  const selectMount = document.getElementById('container-log-level-select');

  if (!viewerEl) return;

  try {
    const settings = await api.getLogSettings();
    isLoggingEnabled = settings.enabled;
    currentLogLevel = settings.level || 'info';

    if (toggleEl) {
      toggleEl.checked = isLoggingEnabled;
    }

    if (selectMount) {
      if (!logLevelSelectComponent) {
        selectMount.innerHTML = '';
        logLevelSelectComponent = createCustomSelectComponent({
          options: LOG_LEVEL_OPTIONS,
          value: currentLogLevel,
          onChange: async (newLevel) => {
            currentLogLevel = newLevel;
            await saveLogSettings();
          }
        });
        selectMount.appendChild(logLevelSelectComponent.element);
      } else {
        logLevelSelectComponent.setValue(currentLogLevel);
      }
    }

    await refreshLogContent();
  } catch (e) {
    viewerEl.textContent = `加载日志配置失败: ${e}`;
  }
}

export async function refreshLogContent() {
  const viewerEl = document.getElementById('log-viewer-box');
  if (!viewerEl) return;

  try {
    const lines = await api.getLogs(150);
    if (lines.length === 0) {
      viewerEl.textContent = '【暂无日志记录】';
    } else {
      viewerEl.textContent = lines.join('\n');
      viewerEl.scrollTop = viewerEl.scrollHeight;
    }
  } catch (e) {
    viewerEl.textContent = `读取日志内容失败: ${e}`;
  }
}

async function saveLogSettings() {
  try {
    const updated = await api.updateLogSettings(isLoggingEnabled, currentLogLevel);
    updateLoggerConfig(updated.enabled, updated.level);
    showToast('日志配置已保存');
  } catch (e) {
    alert(`保存日志设置失败: ${e}`);
  }
}

export function initLogViewerEvents() {
  const toggleEl = document.getElementById('log-enabled-toggle');
  const btnOpenFolder = document.getElementById('btn-open-logs-folder');
  const btnClearLogs = document.getElementById('btn-clear-logs');
  const btnRefreshLogs = document.getElementById('btn-refresh-logs');
  const btnCopyLogs = document.getElementById('btn-copy-logs');

  if (toggleEl) {
    toggleEl.addEventListener('change', async (e) => {
      isLoggingEnabled = e.target.checked;
      await saveLogSettings();
    });
  }

  if (btnOpenFolder) {
    btnOpenFolder.addEventListener('click', async () => {
      try {
        await api.openLogsFolder();
      } catch (e) {
        alert(`打开日志目录失败: ${e}`);
      }
    });
  }

  if (btnClearLogs) {
    btnClearLogs.addEventListener('click', async () => {
      if (confirm('确定要清空所有已保存的系统日志吗？')) {
        try {
          await api.clearLogs();
          await refreshLogContent();
          showToast('日志已清空');
        } catch (e) {
          alert(`清空日志失败: ${e}`);
        }
      }
    });
  }

  if (btnRefreshLogs) {
    btnRefreshLogs.addEventListener('click', async () => {
      await refreshLogContent();
      showToast('日志已刷新');
    });
  }

  if (btnCopyLogs) {
    btnCopyLogs.addEventListener('click', async () => {
      const viewerEl = document.getElementById('log-viewer-box');
      if (viewerEl && viewerEl.textContent) {
        try {
          await navigator.clipboard.writeText(viewerEl.textContent);
          showToast('日志已复制到剪贴板');
        } catch (e) {
          alert('复制失败');
        }
      }
    });
  }
}
