import { useEffect, useState, type FormEvent } from 'react';
import { GlassButton } from '@/components/liquid-glass';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api } from '@/ipc';
import type { AppMeta, BackupEntry } from '@/types';
import { BackupSnapshotList } from './BackupSnapshotList';

export { ConflictDialog, ConfirmDialog, LanShareDialog } from './CommonDialogs';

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
                  <button type="button" disabled={busy} onClick={handlePickCover} className="quiet-btn">
                    选择图片
                  </button>
                  {coverUrl && (
                    <button type="button" disabled={busy} onClick={handleClearCover} className="quiet-btn">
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
                    disabled={busy}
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
