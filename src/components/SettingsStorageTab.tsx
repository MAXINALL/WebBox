import { useEffect, useState } from 'react';
import {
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
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuTrigger,
} from '@/components/liquid-glass/glass-dropdown-menu';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api, formatBytes } from '@/ipc';
import type { AppMeta, BackupEntry, RunningInfo, StorageSizes } from '@/types';
import { ConfirmDialog } from './AppModals';
import { CheckGlyph, DotsGlyph } from './Icons';

export function StorageSettingsTab({
  apps,
  runningMap,
}: {
  apps: AppMeta[];
  runningMap: Map<string, RunningInfo>;
}) {
  const [rows, setRows] = useState<Array<{ app: AppMeta; sizes: StorageSizes }>>([]);
  const [loading, setLoading] = useState(true);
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

  const totalApp = rows.reduce((sum, r) => sum + (r.sizes.app_size || 0), 0);
  const totalCache = rows.reduce((sum, r) => sum + (r.sizes.cache_size || 0), 0);
  const totalBackup = rows.reduce((sum, r) => sum + (r.sizes.backup_size || 0), 0);
  const totalBytes = totalApp + totalCache + totalBackup;

  const segApp = totalBytes > 0 ? Math.round((totalApp / totalBytes) * 1000) : 0;
  const segCache = totalBytes > 0 ? Math.round((totalCache / totalBytes) * 1000) : 0;
  const segBackup = totalBytes > 0 ? Math.max(0, 1000 - segApp - segCache) : 0;

  return (
    <div className="flex max-w-2xl flex-col gap-4 pr-2">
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
            const backupStr = sizes.backup_size !== null ? formatBytes(sizes.backup_size) : '未配置';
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

                <GlassDropdownMenu over="edge">
                  <GlassButtonGroup
                    size="sm"
                    material="tinted"
                    aria-label={`${app.name} 存储操作`}
                    className="bg-[var(--glass-control-bg)] text-[var(--ink-primary)]"
                  >
                    <GlassButtonGroupItem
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
                    >
                      清缓存
                    </GlassButtonGroupItem>
                    <GlassButtonGroupSeparator />
                    <GlassDropdownMenuTrigger asChild disabled={!hasBackup}>
                      <GlassButtonGroupItem
                        disabled={!hasBackup}
                        aria-label={`${app.name} 备份操作`}
                      >
                        <DotsGlyph className="size-3.5" />
                      </GlassButtonGroupItem>
                    </GlassDropdownMenuTrigger>
                  </GlassButtonGroup>

                  <GlassDropdownMenuContent align="end" className="min-w-32 rounded-2xl p-1 text-[13px]">
                    <GlassDropdownMenuItem
                      onSelect={() => {
                        void (async () => {
                          try {
                            const list = await api.listAppBackups(app.id);
                            if (list.length === 0) {
                              toast.warning('暂无可用备份');
                              return;
                            }
                            setRestoreModal({
                              app,
                              backups: list,
                              selected: list[0].folder_name,
                            });
                          } catch (err) {
                            toast.error(`读取备份失败: ${err}`);
                          }
                        })();
                      }}
                      className="h-8 rounded-xl px-3 text-[13px]"
                    >
                      恢复备份
                    </GlassDropdownMenuItem>
                    <GlassDropdownMenuItem
                      destructive
                      onSelect={() =>
                        setConfirmState({
                          title: '删除备份',
                          description: `确定清除「${app.name}」的全部历史备份？`,
                          confirmLabel: '删除',
                          onConfirm: async () => {
                            await api.clearAppBackup(app.id);
                            toast.success('已删除备份');
                            await loadStorage();
                          },
                        })
                      }
                      className="h-8 rounded-xl px-3 text-[13px]"
                    >
                      删除备份
                    </GlassDropdownMenuItem>
                  </GlassDropdownMenuContent>
                </GlassDropdownMenu>
              </div>
            );
          })
        )}
      </div>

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
