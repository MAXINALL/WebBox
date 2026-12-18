import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlassButton } from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { useAnimatedMenu } from '@/hooks/useAnimatedMenu';
import { api, formatBytes } from '@/ipc';
import type { AppConfig, AppMeta, BackupEntry, RunningInfo, StorageSizes } from '@/types';
import { ConfirmDialog } from './AppModals';
import { BackupSnapshotList } from './BackupSnapshotList';
import { DotsGlyph } from './Icons';

interface BackupMenuState {
  app: AppMeta;
  x: number;
  y: number;
}

export function StorageSettingsTab({
  config,
  apps,
  runningMap,
  onConfigUpdated,
}: {
  config: AppConfig;
  apps: AppMeta[];
  runningMap: Map<string, RunningInfo>;
  onConfigUpdated: () => Promise<void>;
}) {
  const [rows, setRows] = useState<Array<{ app: AppMeta; sizes: StorageSizes }>>([]);
  const [loading, setLoading] = useState(true);
  const [backupMenu, setBackupMenu] = useState<BackupMenuState | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [restoreModal, setRestoreModal] = useState<{
    app: AppMeta;
    backups: BackupEntry[];
    selected: string | null;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const loadSeqRef = useRef(0);

  const {
    menuRef,
    rendered: renderedMenu,
    closing: menuClosing,
  } = useAnimatedMenu(backupMenu, (menu, el) => {
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const x = Math.max(pad, Math.min(menu.x - rect.width, window.innerWidth - rect.width - pad));
    const flipUp = window.innerHeight - menu.y - pad < rect.height && menu.y > rect.height + pad;
    const rawY = flipUp ? menu.y - rect.height - 6 : menu.y;
    const y = Math.max(pad, Math.min(rawY, window.innerHeight - rect.height - pad));
    return { x, y, origin: flipUp ? 'bottom-right' : 'top-right' };
  });

  const enabled = Boolean(config.global_backup_enabled);
  const backupDir = config.global_backup_dir || '';

  const loadStorage = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    let failedCount = 0;
    try {
      const results = await Promise.all(
        apps.map(async (app) => {
          try {
            const sizes = await api.getAppStorageSizes(app.id);
            return { app, sizes };
          } catch {
            failedCount += 1;
            return { app, sizes: { app_size: 0, cache_size: 0, backup_size: null } };
          }
        }),
      );
      if (seq !== loadSeqRef.current) return;
      setRows(results);
      if (failedCount > 0) {
        toast.error(`有 ${failedCount} 个应用的存储占用统计失败`);
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [apps]);

  useEffect(() => {
    void loadStorage();
    return () => {
      loadSeqRef.current += 1;
    };
  }, [loadStorage]);

  useEffect(() => {
    const close = () => setBackupMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const totalApp = rows.reduce((sum, r) => sum + (r.sizes.app_size || 0), 0);
  const totalCache = rows.reduce((sum, r) => sum + (r.sizes.cache_size || 0), 0);
  const totalBackup = rows.reduce((sum, r) => sum + (r.sizes.backup_size || 0), 0);
  const totalBytes = totalApp + totalCache + totalBackup;

  let segApp = 0;
  let segCache = 0;
  let segBackup = 0;
  if (totalBytes > 0) {
    segApp = totalApp > 0 ? Math.max(1, Math.round((totalApp / totalBytes) * 1000)) : 0;
    segCache = totalCache > 0 ? Math.max(1, Math.round((totalCache / totalBytes) * 1000)) : 0;
    segBackup = totalBackup > 0 ? Math.max(1, Math.round((totalBackup / totalBytes) * 1000)) : 0;
    let sum = segApp + segCache + segBackup;
    if (sum > 1000) {
      const trimSegs: Array<[number, () => number, (v: number) => void]> = [
        [totalApp, () => segApp, (v) => { segApp = v; }],
        [totalCache, () => segCache, (v) => { segCache = v; }],
        [totalBackup, () => segBackup, (v) => { segBackup = v; }],
      ];
      trimSegs.sort((a, b) => b[1]() - a[1]());
      for (const [bytes, get, set] of trimSegs) {
        if (sum <= 1000) break;
        const minKeep = bytes > 0 ? 1 : 0;
        const take = Math.min(sum - 1000, Math.max(0, get() - minKeep));
        set(get() - take);
        sum -= take;
      }
    } else if (sum < 1000) {
      const rem = 1000 - sum;
      if (totalBackup > 0 && totalCache === 0) segBackup += rem;
      else if (totalCache > 0) segCache += rem;
      else segApp += rem;
    }
  }

  const handleRestoreBackup = async () => {
    if (!restoreModal?.selected || restoring) return;
    setRestoring(true);
    try {
      await api.restoreBackup(restoreModal.app.id, restoreModal.selected);
      setRestoreModal(null);
      toast.success('备份已还原');
      await loadStorage();
    } catch (err) {
      toast.error(`还原失败: ${err}`);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="flex max-w-2xl flex-col gap-5 pr-2">
      <section className="flex flex-col">
        <h2 className="settings-section-title px-1 pb-2">自动备份</h2>
        <div className="settings-surface overflow-hidden rounded-[18px]">
          <div className="settings-row flex items-center justify-between gap-4 px-5 py-3.5">
            <span className="text-[14px] font-medium">关闭应用时自动备份</span>
            <Switch
              label=""
              checked={enabled}
              onChange={async (next) => {
                try {
                  await api.updateGlobalConfig({ globalBackupEnabled: next });
                  await onConfigUpdated();
                  toast.success(next ? '已开启自动备份' : '已关闭自动备份');
                } catch (err) {
                  toast.error(`设置失败: ${err}`);
                }
              }}
              size="sm"
            />
          </div>

          <div className="settings-row flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[14px] font-medium">默认备份目录</span>
              <span className="truncate font-mono text-[12px] text-[var(--ink-secondary)]">
                {backupDir || '未选择备份目录'}
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  const folder = await api.pickFolder();
                  if (!folder) return;
                  await api.updateGlobalConfig({ globalBackupDir: folder });
                  await onConfigUpdated();
                  toast.success('备份目录已保存');
                } catch (err) {
                  toast.error(`选择文件夹失败: ${err}`);
                }
              }}
              className="quiet-btn"
            >
              选择目录
            </button>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="settings-section-title px-1">存储占用</h2>
        <div className="settings-surface rounded-[18px] p-5">
          <div className="grid grid-cols-3 gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
                <span className="size-2 rounded-full bg-[var(--bar-app)]" />
                <span>应用本体</span>
              </div>
              <div className="text-[17px] font-semibold tracking-tight tabular-nums">
                {formatBytes(totalApp)}
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
                <span className="size-2 rounded-full bg-[var(--bar-cache)]" />
                <span>浏览器缓存</span>
              </div>
              <div className="text-[17px] font-semibold tracking-tight tabular-nums">
                {formatBytes(totalCache)}
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
                <span className="size-2 rounded-full bg-[var(--bar-backup)]" />
                <span>历史备份</span>
              </div>
              <div className="text-[17px] font-semibold tracking-tight tabular-nums">
                {formatBytes(totalBackup)}
              </div>
            </div>
          </div>

          <svg
            viewBox="0 0 1000 6"
            preserveAspectRatio="none"
            className="mt-4 h-1.5 w-full overflow-hidden rounded-full"
            aria-hidden
          >
            <rect x="0" y="0" width="1000" height="6" className="seg-track" />
            {segApp > 0 && <rect x="0" y="0" width={segApp} height="6" className="seg-app" />}
            {segCache > 0 && (
              <rect x={segApp} y="0" width={segCache} height="6" className="seg-cache" />
            )}
            {segBackup > 0 && (
              <rect
                x={segApp + segCache}
                y="0"
                width={segBackup}
                height="6"
                className="seg-backup"
              />
            )}
          </svg>
        </div>

        <div className="settings-surface overflow-hidden rounded-[18px]">
          {loading ? (
            <div className="px-5 py-6 text-[13px] text-[var(--ink-secondary)]">正在统计...</div>
          ) : rows.length === 0 ? (
            <div className="px-5 py-6 text-[13px] text-[var(--ink-secondary)]">暂无应用</div>
          ) : (
            rows.map(({ app, sizes }) => {
              const isRunning = runningMap.has(app.id);
              const hasBackup = sizes.backup_size !== null && sizes.backup_size > 0;
              const backupStr =
                sizes.backup_size !== null ? formatBytes(sizes.backup_size) : '未配置';
              return (
                <div
                  key={app.id}
                  className="settings-row flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[14px] font-medium">{app.name}</span>
                    <span className="text-[12px] text-[var(--ink-secondary)] tabular-nums">
                      应用 {formatBytes(sizes.app_size)} · 缓存 {formatBytes(sizes.cache_size)} · 备份{' '}
                      {backupStr}
                    </span>
                  </div>

                  <div className="quiet-group">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() =>
                        setConfirmState({
                          title: '清除缓存',
                          description: `确定清除「${app.name}」的本地浏览器缓存？`,
                          confirmLabel: '清除',
                          onConfirm: async () => {
                            try {
                              await api.clearAppCache(app.id);
                              toast.success('缓存已清除');
                              await loadStorage();
                            } catch (err) {
                              toast.error(`清除缓存失败: ${err}`);
                            }
                          },
                        })
                      }
                      className="quiet-group-item"
                    >
                      清缓存
                    </button>
                    <span className="quiet-group-divider" />
                    <button
                      type="button"
                      disabled={!hasBackup}
                      aria-label={`${app.name} 备份操作`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        setBackupMenu({ app, x: rect.right, y: rect.bottom + 6 });
                      }}
                      className="quiet-group-item px-2.5"
                    >
                      <DotsGlyph className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {renderedMenu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-closing={menuClosing ? 'true' : undefined}
            onClick={(e) => e.stopPropagation()}
            className="glass-context-menu min-w-[140px]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = renderedMenu.app;
                setBackupMenu(null);
                void (async () => {
                  try {
                    const list = await api.listAppBackups(target.id);
                    if (list.length === 0) {
                      toast.warning('暂无可用备份');
                      return;
                    }
                    setRestoreModal({
                      app: target,
                      backups: list,
                      selected: list[0].folder_name,
                    });
                  } catch (err) {
                    toast.error(`读取备份失败: ${err}`);
                  }
                })();
              }}
              className="ctx-item"
            >
              恢复备份
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = renderedMenu.app;
                setBackupMenu(null);
                setConfirmState({
                  title: '删除备份',
                  description: `确定清除「${target.name}」的全部历史备份？`,
                  confirmLabel: '删除',
                  onConfirm: async () => {
                    try {
                      await api.clearAppBackup(target.id);
                      toast.success('已删除备份');
                      await loadStorage();
                    } catch (err) {
                      toast.error(`删除备份失败: ${err}`);
                    }
                  },
                });
              }}
              className="ctx-item is-danger"
            >
              删除备份
            </button>
          </div>,
          document.body,
        )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || '确定'}
        destructive
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          const action = confirmState?.onConfirm;
          setConfirmState(null);
          if (action) void action();
        }}
      />

      <GlassDialog
        open={Boolean(restoreModal)}
        onOpenChange={(open) => {
          if (!open && !restoring) setRestoreModal(null);
        }}
      >
        <GlassDialogContent>
          <GlassDialogTitle>恢复历史备份</GlassDialogTitle>
          <GlassDialogDescription>
            {restoreModal ? `选择「${restoreModal.app.name}」要还原的快照版本` : ''}
          </GlassDialogDescription>
          {restoreModal && (
            <BackupSnapshotList
              backups={restoreModal.backups}
              selected={restoreModal.selected}
              onSelect={(folderName) =>
                setRestoreModal((prev) => (prev ? { ...prev, selected: folderName } : null))
              }
            />
          )}
          <GlassDialogFooter>
            <GlassDialogClose disabled={restoring}>取消</GlassDialogClose>
            <GlassButton
              type="button"
              size="lg"
              material="tinted"
              disabled={restoring || !restoreModal?.selected}
              className="bg-[var(--accent-bg)] text-[var(--accent-fg)]"
              onClick={() => void handleRestoreBackup()}
            >
              {restoring ? '还原中...' : '还原'}
            </GlassButton>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
