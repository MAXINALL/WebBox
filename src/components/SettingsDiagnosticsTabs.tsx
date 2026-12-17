import { useEffect, useState } from 'react';
import { GlassButton } from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api } from '@/ipc';
import type { LogSettings, SettingsTab } from '@/types';
import { ConfirmDialog } from './AppModals';

export function LogsSettingsTab() {
  const [settings, setSettings] = useState<LogSettings>({ enabled: true, level: 'info' });
  const [lines, setLines] = useState<string[]>([]);
  const [clearConfirm, setClearConfirm] = useState(false);

  const loadLogs = async () => {
    try {
      const [cfg, logLines] = await Promise.all([api.getLogSettings(), api.getLogs(150)]);
      setSettings(cfg);
      setLines(logLines);
    } catch (err) {
      setLines([`读取日志失败: ${err}`]);
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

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
    <div className="flex max-w-3xl flex-col gap-4 pr-3">
      <div>
        <div className="hairline-row flex items-center justify-between gap-4 py-4">
          <span className="text-[14px] font-medium">启用运行日志</span>
          <Switch
            label=""
            checked={settings.enabled}
            onChange={(next) => void updateLogCfg(next, settings.level)}
            size="md"
          />
        </div>
        <div className="hairline-row flex items-center justify-between gap-4 py-4">
          <span className="text-[14px] font-medium">日志级别</span>
          <GlassSelect
            label=""
            className="w-40 gap-0 [&_label]:hidden"
            value={settings.level}
            onValueChange={(next) => {
              if (next) void updateLogCfg(settings.enabled, next);
            }}
            options={[
              { value: 'debug', label: '调试' },
              { value: 'info', label: '常规' },
              { value: 'warn', label: '警告' },
              { value: 'error', label: '错误' },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-[var(--ink-secondary)]">最近 150 条</span>
        <div className="flex items-center gap-2">
          <GlassButton size="sm" onClick={() => void loadLogs()}>
            刷新
          </GlassButton>
          <GlassButton
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lines.join('\n'));
                toast.success('已复制日志');
              } catch {
                toast.error('复制失败');
              }
            }}
          >
            复制
          </GlassButton>
          <GlassButton size="sm" onClick={() => void api.openLogsFolder()}>
            打开目录
          </GlassButton>
          <GlassButton size="sm" onClick={() => setClearConfirm(true)}>
            清空
          </GlassButton>
        </div>
      </div>

      <pre className="log-box h-64 overflow-y-auto rounded-[12px] p-4">
        {lines.length > 0 ? lines.join('\n') : '暂无日志'}
      </pre>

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

export function AboutSettingsTab({ onOpenLogs }: { onOpenLogs: (tab: SettingsTab) => void }) {
  return (
    <div className="max-w-2xl pr-3">
      <div className="hairline-row flex items-center justify-between py-4">
        <span className="text-[14px] font-medium">网页盒子</span>
        <span className="font-mono text-[13px] text-[var(--ink-secondary)]">v1.0.3</span>
      </div>
      <div className="hairline-row flex items-center justify-between py-4">
        <span className="text-[14px] font-medium">配置与本地数据目录</span>
        <GlassButton size="sm" onClick={() => void api.openConfigFolder()}>
          打开配置目录
        </GlassButton>
      </div>
      <div className="hairline-row flex items-center justify-between py-4">
        <span className="text-[14px] font-medium">运行日志诊断</span>
        <GlassButton size="sm" onClick={() => onOpenLogs('logs')}>
          查看日志
        </GlassButton>
      </div>
    </div>
  );
}
