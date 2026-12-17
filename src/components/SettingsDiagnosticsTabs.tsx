import { useCallback, useEffect, useState, type MutableRefObject } from 'react';
import { GlassTabs } from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api } from '@/ipc';
import type { LogSettings } from '@/types';
import { ConfirmDialog } from './AppModals';
import { BrandMark } from './Icons';

const LOG_LEVEL_OPTIONS = [
  { value: 'debug', label: '调试' },
  { value: 'info', label: '常规' },
  { value: 'warn', label: '警告' },
  { value: 'error', label: '错误' },
] as const;

export interface DiagnosticsActions {
  refresh: () => void;
  copy: () => void;
  clear: () => void;
}

export function DiagnosticsAboutTab({
  actionsRef,
}: {
  actionsRef: MutableRefObject<DiagnosticsActions | null>;
}) {
  const [settings, setSettings] = useState<LogSettings>({ enabled: true, level: 'info' });
  const [lines, setLines] = useState<string[]>([]);
  const [clearConfirm, setClearConfirm] = useState(false);

  const loadLogs = useCallback(async () => {
    try {
      const [cfg, logLines] = await Promise.all([api.getLogSettings(), api.getLogs(150)]);
      setSettings(cfg);
      setLines(logLines);
    } catch (err) {
      setLines([`读取日志失败: ${err}`]);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    actionsRef.current = {
      refresh: () => void loadLogs(),
      copy: () => {
        void (async () => {
          try {
            await navigator.clipboard.writeText(lines.join('\n'));
            toast.success('已复制日志');
          } catch {
            toast.error('复制失败');
          }
        })();
      },
      clear: () => setClearConfirm(true),
    };
    return () => {
      actionsRef.current = null;
    };
  }, [actionsRef, lines, loadLogs]);

  const updateLogCfg = async (enabled: boolean, level: string) => {
    try {
      const updated = await api.updateLogSettings(enabled, level);
      setSettings(updated);
      toast.success('已更新日志设置');
    } catch (err) {
      toast.error(`保存失败: ${err}`);
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-5 pr-2">
      <section className="flex flex-col gap-3">
        <h2 className="settings-section-title px-1">运行日志</h2>
        <div className="settings-surface overflow-hidden rounded-[18px]">
          <div className="settings-row flex items-center justify-between gap-4 px-5 py-3.5">
            <span className="text-[14px] font-medium">启用运行日志</span>
            <Switch
              label=""
              checked={settings.enabled}
              onChange={(next) => void updateLogCfg(next, settings.level)}
              size="sm"
            />
          </div>
          <div className="settings-row flex items-center justify-between gap-4 px-5 py-3">
            <span className="text-[14px] font-medium">日志级别</span>
            <GlassTabs
              size="sm"
              aria-label="日志级别"
              value={settings.level}
              onValueChange={(next) => void updateLogCfg(settings.enabled, next)}
              highlightClassName="bg-[var(--sidebar-active-bg)]"
              options={LOG_LEVEL_OPTIONS}
            />
          </div>
          <div className="settings-row px-5 py-4">
            <pre className="log-box h-44 overflow-y-auto rounded-[12px] p-3.5">
              {lines.length > 0 ? lines.join('\n') : '暂无日志'}
            </pre>
          </div>
        </div>
      </section>

      <section className="flex flex-col">
        <h2 className="settings-section-title px-1 pb-2">关于</h2>
        <div className="settings-surface overflow-hidden rounded-[18px]">
          <div className="settings-row flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <BrandMark className="size-5 shrink-0 text-[var(--brand-mark)]" />
              <span className="text-[14px] font-medium">网页盒子</span>
              <span className="meta-pill rounded-full px-2 py-0.5 font-mono text-[11px] font-medium">
                v1.0.3
              </span>
            </div>
            <button type="button" onClick={() => void api.openConfigFolder()} className="quiet-btn">
              打开配置目录
            </button>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={clearConfirm}
        title="清空日志"
        description="确定清空全部历史日志文件？"
        confirmLabel="清空"
        destructive
        onCancel={() => setClearConfirm(false)}
        onConfirm={async () => {
          setClearConfirm(false);
          try {
            await api.clearLogs();
            await loadLogs();
            toast.success('日志已清空');
          } catch (err) {
            toast.error(`清空失败: ${err}`);
          }
        }}
      />
    </div>
  );
}
