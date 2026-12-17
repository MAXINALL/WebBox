import { useEffect, useState, type FormEvent } from 'react';
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api, formatBytes } from '@/ipc';
import type { AppMeta, BackupEntry } from '@/types';
import { CheckGlyph } from './Icons';

export function AppSettingsDialog({
  app,
  coverUrl,
  onClose,
  onSaved,
  onCoverChanged,
}: {
  app: AppMeta | null;
  coverUrl?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onCoverChanged: (id: string, nextCover: string | null) => void;
}) {
  const [name, setName] = useState('');
  const [group, setGroup] = useState('');
  const [entry, setEntry] = useState('index.html');
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [selectedBackup, setSelectedBackup] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!app) return;
    setName(app.name || '');
    setGroup(app.tags?.[0] || '');
    setEntry(app.entry || 'index.html');
    setRestoreOpen(false);
    setBackups([]);
    setSelectedBackup(null);
  }, [app]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!app) return;
    const cleanName = name.trim();
    if (!cleanName) return;
    setBusy(true);
    try {
      const tags = group.trim() ? [group.trim()] : [];
      await api.updateApp(app.id, {
        name: cleanName,
        tags,
        entry: entry.trim() || 'index.html',
      });
      await onSaved();
      toast.success('已保存应用设置');
      onClose();
    } catch (err) {
      toast.error(`保存失败: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePickCover = async () => {
    if (!app) return;
    try {
      const uri = await api.pickAppCover(app.id);
      if (uri) {
        onCoverChanged(app.id, uri);
        toast.success('已更新封面');
      }
    } catch (err) {
      toast.error(`设置封面失败: ${err}`);
    }
  };

  const handleClearCover = async () => {
    if (!app) return;
    try {
      await api.clearAppCover(app.id);
      onCoverChanged(app.id, null);
      toast.success('已移除自定义封面');
    } catch (err) {
      toast.error(`移除封面失败: ${err}`);
    }
  };

  const handleBackupNow = async () => {
    if (!app) return;
    setBusy(true);
    try {
      await api.backupApp(app.id);
      toast.success('已完成数据备份');
    } catch (err) {
      toast.error(`备份失败: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenRestore = async () => {
    if (!app) return;
    try {
      const list = await api.listAppBackups(app.id);
      if (list.length === 0) {
        toast.warning('暂无可用历史备份');
        return;
      }
      setBackups(list);
      setSelectedBackup(list[0].folder_name);
      setRestoreOpen(true);
    } catch (err) {
      toast.error(`获取备份列表失败: ${err}`);
    }
  };

  const handleConfirmRestore = async () => {
    if (!app || !selectedBackup) return;
    setBusy(true);
    try {
      await api.restoreBackup(app.id, selectedBackup);
      setRestoreOpen(false);
      toast.success('已还原所选备份');
    } catch (err) {
      toast.error(`还原失败: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (!app) return;
    try {
      const folder = await api.pickFolder();
      if (!folder) return;
      await api.exportApp(app.id, folder);
      toast.success('已导出到所选目录');
    } catch (err) {
      toast.error(`导出失败: ${err}`);
    }
  };

  const handleShortcut = async () => {
    if (!app) return;
    try {
      await api.createDesktopShortcut(app.id);
      toast.success('已在桌面创建快捷方式');
    } catch (err) {
      toast.error(`创建快捷方式失败: ${err}`);
    }
  };

  return (
    <GlassDialog
      open={Boolean(app)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <GlassDialogContent className="w-[min(32rem,calc(100%-2rem))]">
        <GlassDialogTitle>{app ? `设置 · ${app.name}` : '应用设置'}</GlassDialogTitle>
        <form onSubmit={handleSave} className="mt-0.5 flex min-h-0 flex-col gap-3">
          <div
            className={`flex min-h-0 flex-col gap-3 px-0.5 pb-1 ${
              restoreOpen ? 'max-h-[65vh] overflow-x-hidden overflow-y-auto' : ''
            }`}
          >
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
              <span>名称</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="native-field"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                <span>分类标签</span>
                <input
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  placeholder="例如：刷题"
                  className="native-field"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                <span>入口文件</span>
                <input
                  value={entry}
                  onChange={(e) => setEntry(e.target.value)}
                  placeholder="index.html"
                  className="native-field"
                />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">封面图</span>
              <div className="field-surface flex items-center justify-between gap-3 rounded-[12px] p-2.5">
                {coverUrl ? (
                  <img src={coverUrl} alt="封面预览" className="h-10 w-16 rounded-[7px] object-cover" />
                ) : (
                  <span className="pl-1 text-xs text-[var(--ink-muted)]">未设置封面</span>
                )}
                <div className="flex items-center gap-2">
                  <GlassButton
                    type="button"
                    size="sm"
                    material="tinted"
                    className="bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                    onClick={handlePickCover}
                  >
                    选择图片
                  </GlassButton>
                  {coverUrl && (
                    <GlassButton
                      type="button"
                      size="sm"
                      material="tinted"
                      className="bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                      onClick={handleClearCover}
                    >
                      清除
                    </GlassButton>
                  )}
                </div>
              </div>
            </div>

            <div className="flex pt-1">
              <GlassButtonGroup
                size="sm"
                material="tinted"
                aria-label="应用维护操作"
                disabled={busy}
                className="bg-[var(--glass-control-bg)] text-[var(--ink-primary)]"
              >
                <GlassButtonGroupItem onClick={handleBackupNow}>立即备份</GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
                <GlassButtonGroupItem onClick={handleOpenRestore}>还原备份</GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
                <GlassButtonGroupItem onClick={handleExport}>导出</GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
                <GlassButtonGroupItem onClick={handleShortcut}>桌面快捷方式</GlassButtonGroupItem>
              </GlassButtonGroup>
            </div>

            {restoreOpen && backups.length > 0 && (
              <div className="field-surface flex flex-col gap-2.5 rounded-[14px] p-3">
                <span className="text-xs font-medium text-[var(--ink-secondary)]">选择历史备份</span>
                <div className="flex max-h-36 flex-col gap-1 overflow-y-auto">
                  {backups.map((b) => {
                    const isSelected = selectedBackup === b.folder_name;
                    return (
                      <button
                        key={b.folder_name}
                        type="button"
                        onClick={() => setSelectedBackup(b.folder_name)}
                        className={`snapshot-option flex h-9 shrink-0 cursor-pointer items-center justify-between rounded-[10px] px-3 text-[12.5px] font-medium ${
                          isSelected ? 'is-selected font-semibold' : ''
                        }`}
                      >
                        <span className="tabular-nums">
                          {b.formatted_time} · {formatBytes(b.size)}
                        </span>
                        {isSelected && <CheckGlyph className="size-3.5 opacity-80" />}
                      </button>
                    );
                  })}
                </div>
                <div className="flex justify-end gap-2">
                  <GlassButton
                    type="button"
                    size="sm"
                    material="tinted"
                    className="bg-[var(--surface-elevated)] text-[var(--ink-primary)]"
                    onClick={() => setRestoreOpen(false)}
                  >
                    收起
                  </GlassButton>
                  <GlassButton
                    type="button"
                    size="sm"
                    material="tinted"
                    className="bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    disabled={busy}
                    onClick={handleConfirmRestore}
                  >
                    确认还原
                  </GlassButton>
                </div>
              </div>
            )}
          </div>

          <GlassDialogFooter>
            <GlassDialogClose>取消</GlassDialogClose>
            <GlassButton
              type="submit"
              size="lg"
              material="tinted"
              disabled={busy}
              className="bg-[var(--accent-bg)] text-[var(--accent-fg)]"
            >
              保存
            </GlassButton>
          </GlassDialogFooter>
        </form>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function LanShareDialog({
  app,
  lanUrl,
  onClose,
  onStopShare,
}: {
  app: AppMeta | null;
  lanUrl: string;
  onClose: () => void;
  onStopShare: (app: AppMeta) => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [app?.id, lanUrl]);

  return (
    <GlassDialog
      open={Boolean(app)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <GlassDialogContent>
        <GlassDialogTitle>{app ? `局域网访问 · ${app.name}` : '局域网共享'}</GlassDialogTitle>
        <GlassDialogDescription>同一局域网设备可通过下方地址直接访问。</GlassDialogDescription>
        <div className="flex items-center gap-2">
          <input readOnly value={lanUrl} className="native-field font-mono text-xs" />
          <GlassButton
            type="button"
            size="sm"
            material="tinted"
            className="bg-[var(--glass-control-bg)] text-[var(--ink-primary)]"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lanUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                toast.error('复制地址失败');
              }
            }}
          >
            {copied ? '已复制' : '复制'}
          </GlassButton>
        </div>
        <GlassDialogFooter>
          <GlassDialogClose>关闭</GlassDialogClose>
          <GlassDialogClose
            variant="destructive"
            onClick={() => {
              if (app) void onStopShare(app);
            }}
          >
            停止共享
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function ConflictDialog({
  pendingName,
  onResolve,
}: {
  pendingName: string | null;
  onResolve: (action: 'overwrite' | 'rename' | 'cancel') => void;
}) {
  return (
    <GlassDialog
      alert
      open={Boolean(pendingName)}
      onOpenChange={(open) => {
        if (!open) onResolve('cancel');
      }}
    >
      <GlassDialogContent>
        <GlassDialogTitle>已存在同名应用</GlassDialogTitle>
        <GlassDialogDescription>
          {pendingName ? `列表中已有「${pendingName}」，请选择处理方式。` : ''}
        </GlassDialogDescription>
        <GlassDialogFooter stack>
          <GlassDialogClose variant="solid" onClick={() => onResolve('overwrite')}>
            覆盖原应用
          </GlassDialogClose>
          <GlassDialogClose onClick={() => onResolve('rename')}>保留两者并重命名</GlassDialogClose>
          <GlassDialogClose onClick={() => onResolve('cancel')}>取消</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确定',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <GlassDialog
      alert
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <GlassDialogContent>
        <GlassDialogTitle>{title}</GlassDialogTitle>
        <GlassDialogDescription>{description}</GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose onClick={onCancel}>取消</GlassDialogClose>
          <GlassDialogClose
            variant={destructive ? 'destructive' : 'solid'}
            onClick={onConfirm}
          >
            {confirmLabel}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
