import { useEffect, useState } from 'react';
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassTabs,
} from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api } from '@/ipc';
import type { LogSettings, SettingsTab } from '@/types';
import { ConfirmDialog } from './AppModals';
import { BrandMark } from './Icons';

const LOG_LEVEL_OPTIONS = [
  { value: 'debug', label: '调试' },
  { value: 'info', label: '常规' },
  { value: 'warn', label: '警告' },
  { value: 'error', label: '错误' },
] as const;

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
    <div className="flex max-w-3xl flex-col gap-4 pr-2">
      <div className="settings-surface overflow-hidden rounded-[18px]">
        <div className="settings-row flex items-center justify-between gap-4 px-5 py-4">
          <span className="text-[14px] font-medium">运行日志</span>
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
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">最近 150 条</span>
        <GlassButtonGroup
          size="sm"
          material="tinted"
          aria-label="日志操作"
          className="bg-[var(--glass-elevated-bg)] text-[var(--ink-primary)]"
        >
          <GlassButtonGroupItem onClick={() => void loadLogs()}>刷新</GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem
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
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem onClick={() => void api.openLogsFolder()}>
            打开目录
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem onClick={() => setClearConfirm(true)}>清空</GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>

      <pre className="log-box h-60 overflow-y-auto rounded-[16px] p-4">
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
    <div className="max-w-2xl pr-2">
      <div className="settings-surface overflow-hidden rounded-[18px]">
        <div className="settings-row flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-2.5">
            <BrandMark className="size-5 shrink-0 text-[var(--brand-mark)]" />
            <span className="text-[14px] font-medium">网页盒子</span>
          </div>
          <span className="font-mono text-[13px] text-[var(--ink-secondary)]">v1.0.3</span>
        </div>
        <div className="settings-row flex items-center justify-between px-5 py-3.5">
          <span className="text-[14px] font-medium">配置目录</span>
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-[var(--glass-control-bg)] text-[var(--ink-primary)]"
            onClick={() => void api.openConfigFolder()}
          >
            打开
          </GlassButton>
        </div>
        <div className="settings-row flex items-center justify-between px-5 py-3.5">
          <span className="text-[14px] font-medium">运行日志</span>
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-[var(--glass-control-bg)] text-[var(--ink-primary)]"
            onClick={() => onOpenLogs('logs')}
          >
            查看
          </GlassButton>
        </div>
      </div>
    </div>
  );
}
