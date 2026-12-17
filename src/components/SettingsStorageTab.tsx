import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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
import { CheckGlyph, DotsGlyph } from './Icons';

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

  const loadStorage = async () => {
    setLoading(true);
    try {
      const results = await Promise.all(
        apps.map(async (app) => {
          try {
            const sizes = await api.getAppStorageSizes(app.id);
            return { app, sizes };
          } catch {
            return { app, sizes: { app_size: 0, cache_size: 0, backup_size: null } };
          }
        }),
      );
      setRows(results);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStorage();
  }, [apps]);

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

  const segApp = totalBytes > 0 ? Math.round((totalApp / totalBytes) * 1000) : 0;
  const segCache = totalBytes > 0 ? Math.round((totalCache / totalBytes) * 1000) : 0;
  const segBackup = totalBytes > 0 ? Math.max(0, 1000 - segApp - segCache) : 0;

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
                            await api.clearAppCache(app.id);
                            toast.success('缓存已清除');
                            await loadStorage();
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
                    await api.clearAppBackup(target.id);
                    toast.success('已删除备份');
                    await loadStorage();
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
          if (!open) setRestoreModal(null);
        }}
      >
        <GlassDialogContent>
          <GlassDialogTitle>恢复历史备份</GlassDialogTitle>
          <GlassDialogDescription>
            {restoreModal ? `选择「${restoreModal.app.name}」要还原的快照版本` : ''}
          </GlassDialogDescription>
          {restoreModal && (
            <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
              {restoreModal.backups.map((b) => {
                const isSelected = restoreModal.selected === b.folder_name;
                return (
                  <button
                    key={b.folder_name}
                    type="button"
                    onClick={() =>
                      setRestoreModal((prev) =>
                        prev ? { ...prev, selected: b.folder_name } : null,
                      )
                    }
                    className={`snapshot-option flex h-9.5 w-full shrink-0 cursor-pointer items-center justify-between rounded-[11px] px-3 text-[13px] font-medium ${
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
          )}
          <GlassDialogFooter>
            <GlassDialogClose>取消</GlassDialogClose>
            <GlassDialogClose
              variant="solid"
              onClick={async () => {
                if (!restoreModal?.selected) return;
                try {
                  await api.restoreBackup(restoreModal.app.id, restoreModal.selected);
                  setRestoreModal(null);
                  toast.success('备份已还原');
                  await loadStorage();
                } catch (err) {
                  toast.error(`还原失败: ${err}`);
                }
              }}
            >
              还原
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
