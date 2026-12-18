import { useEffect, useRef, useState, type FormEvent } from 'react';
import { GlassButton } from '@/components/liquid-glass';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api } from '@/ipc';
import type { AppMeta, BackupEntry } from '@/types';
import { BackupSnapshotList } from './BackupSnapshotList';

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
    if (!app || busy) return;
    const cleanName = name.trim();
    if (!cleanName) return;
    setBusy(true);
    try {
      const primary = group.trim();
      const rest = (app.tags || []).slice(1).filter((t) => t && t !== primary);
      const tags = primary ? [primary, ...rest] : rest;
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
    if (!app || busy) return;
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
    if (!app || busy) return;
    try {
      await api.clearAppCover(app.id);
      onCoverChanged(app.id, null);
      toast.success('已移除自定义封面');
    } catch (err) {
      toast.error(`移除封面失败: ${err}`);
    }
  };

  const handleBackupNow = async () => {
    if (!app || busy) return;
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
    if (!app || busy) return;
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
    if (!app || !selectedBackup || busy) return;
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
    if (!app || busy) return;
    setBusy(true);
    try {
      const folder = await api.pickFolder();
      if (!folder) return;
      await api.exportApp(app.id, folder);
      toast.success('已导出到所选目录');
    } catch (err) {
      toast.error(`导出失败: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const handleShortcut = async () => {
    if (!app || busy) return;
    setBusy(true);
    try {
      await api.createDesktopShortcut(app.id);
      toast.success('已在桌面创建快捷方式');
    } catch (err) {
      toast.error(`创建快捷方式失败: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassDialog
      open={Boolean(app)}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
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
                  placeholder="输入分类标签"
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
                  <span className="pl-1 text-xs text-[var(--text-muted)]">未设置封面</span>
                )}
                <div className="flex items-center gap-2">
                  <button type="button" onClick={handlePickCover} className="quiet-btn">
                    选择图片
                  </button>
                  {coverUrl && (
                    <button type="button" onClick={handleClearCover} className="quiet-btn">
                      清除
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex pt-1">
              <div className="quiet-group">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleBackupNow}
                  className="quiet-group-item"
                >
                  立即备份
                </button>
                <span className="quiet-group-divider" />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleOpenRestore}
                  className="quiet-group-item"
                >
                  还原备份
                </button>
                <span className="quiet-group-divider" />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleExport}
                  className="quiet-group-item"
                >
                  导出
                </button>
                <span className="quiet-group-divider" />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleShortcut}
                  className="quiet-group-item"
                >
                  桌面快捷方式
                </button>
              </div>
            </div>

            {restoreOpen && backups.length > 0 && (
              <div className="field-surface inline-reveal flex flex-col gap-2.5 rounded-[14px] p-3">
                <span className="text-xs font-medium text-[var(--ink-secondary)]">选择历史备份</span>
                <BackupSnapshotList
                  backups={backups}
                  selected={selectedBackup}
                  onSelect={setSelectedBackup}
                  maxHeightClass="max-h-36"
                  compact
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRestoreOpen(false)}
                    className="quiet-btn"
                  >
                    收起
                  </button>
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
            <GlassDialogClose disabled={busy}>取消</GlassDialogClose>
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
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopied(false);
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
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
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lanUrl);
                setCopied(true);
                if (copyTimerRef.current !== null) {
                  window.clearTimeout(copyTimerRef.current);
                }
                copyTimerRef.current = window.setTimeout(() => {
                  copyTimerRef.current = null;
                  setCopied(false);
                }, 1500);
              } catch {
                toast.error('复制地址失败');
              }
            }}
            className="quiet-btn shrink-0"
          >
            {copied ? '已复制' : '复制'}
          </button>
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
