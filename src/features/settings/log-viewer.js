import { api } from '../../ipc.js';
import { createCustomSelectComponent } from '../../components/custom-select.js';
import { confirmDialog } from '../../utils/dom.js';
import { updateLoggerConfig, showToast } from '../../utils/logger.js';

let logLevelSelectComponent = null;
let currentLogLevel = 'info';
let isLoggingEnabled = true;

const LOG_LEVEL_OPTIONS = [
  { label: '调试', value: 'debug' },
  { label: '常规', value: 'info' },
  { label: '警告', value: 'warn' },
  { label: '错误', value: 'error' },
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
    viewerEl.textContent = `加载日志失败: ${e}`;
  }
}

export async function refreshLogContent() {
  const viewerEl = document.getElementById('log-viewer-box');
  if (!viewerEl) return;

  try {
    const lines = await api.getLogs(150);
    if (lines.length === 0) {
      viewerEl.textContent = '暂无日志';
    } else {
      viewerEl.textContent = lines.join('\n');
      viewerEl.scrollTop = viewerEl.scrollHeight;
    }
  } catch (e) {
    viewerEl.textContent = `读取日志失败: ${e}`;
  }
}

async function saveLogSettings() {
  try {
    const updated = await api.updateLogSettings(isLoggingEnabled, currentLogLevel);
    updateLoggerConfig(updated.enabled, updated.level);
    showToast('已保存');
  } catch (e) {
    showToast(`保存失败: ${e}`, 'error');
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
        showToast(`打开日志目录失败: ${e}`, 'error');
      }
    });
  }

  if (btnClearLogs) {
    btnClearLogs.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '清空日志',
        message: '确定清空所有已保存的日志文件？',
        confirmText: '清空',
        danger: true
      });
      if (!ok) return;
      try {
        await api.clearLogs();
        await refreshLogContent();
        showToast('日志已清空');
      } catch (e) {
        showToast(`清空日志失败: ${e}`, 'error');
      }
    });
  }

  if (btnRefreshLogs) {
    btnRefreshLogs.addEventListener('click', async () => {
      await refreshLogContent();
      showToast('已刷新');
    });
  }

  if (btnCopyLogs) {
    btnCopyLogs.addEventListener('click', async () => {
      const viewerEl = document.getElementById('log-viewer-box');
      if (viewerEl && viewerEl.textContent) {
        try {
          await navigator.clipboard.writeText(viewerEl.textContent);
          showToast('已复制到剪贴板');
        } catch (e) {
          showToast('复制失败', 'error');
        }
      }
    });
  }
}
