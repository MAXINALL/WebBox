import { useEffect, useState } from 'react';
import { GlassButton } from '@/components/liquid-glass';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api, formatBytes } from '@/ipc';
import type { AppMeta, BackupEntry, RunningInfo, StorageSizes } from '@/types';
import { ConfirmDialog } from './AppModals';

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

  return (
    <div className="flex max-w-2xl flex-col gap-5 pr-3">
      <div className="grid grid-cols-3 gap-3">
        <div className="app-card-surface rounded-[12px] p-3.5">
          <div className="text-[12px] text-[var(--ink-secondary)]">应用本体</div>
          <div className="mt-1 text-[16px] font-semibold tabular-nums">{formatBytes(totalApp)}</div>
        </div>
        <div className="app-card-surface rounded-[12px] p-3.5">
          <div className="text-[12px] text-[var(--ink-secondary)]">浏览器缓存</div>
          <div className="mt-1 text-[16px] font-semibold tabular-nums">{formatBytes(totalCache)}</div>
        </div>
        <div className="app-card-surface rounded-[12px] p-3.5">
          <div className="text-[12px] text-[var(--ink-secondary)]">历史备份</div>
          <div className="mt-1 text-[16px] font-semibold tabular-nums">{formatBytes(totalBackup)}</div>
        </div>
      </div>

      <div>
        {loading ? (
          <div className="py-6 text-[13px] text-[var(--ink-secondary)]">正在统计...</div>
        ) : rows.length === 0 ? (
          <div className="py-6 text-[13px] text-[var(--ink-secondary)]">暂无应用</div>
        ) : (
          rows.map(({ app, sizes }) => {
            const isRunning = runningMap.has(app.id);
            const hasBackup = sizes.backup_size !== null && sizes.backup_size > 0;
            const backupStr = sizes.backup_size !== null ? formatBytes(sizes.backup_size) : '未配置';
            return (
              <div
                key={app.id}
                className="hairline-row flex flex-wrap items-center justify-between gap-3 py-3.5"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-[14px] font-medium">{app.name}</span>
                  <span className="text-[12px] text-[var(--ink-secondary)] tabular-nums">
                    应用 {formatBytes(sizes.app_size)} · 缓存 {formatBytes(sizes.cache_size)} · 备份 {backupStr}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <GlassButton
                    size="sm"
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
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    disabled={!hasBackup}
                    onClick={async () => {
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
                    }}
                  >
                    恢复
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    disabled={!hasBackup}
                    onClick={() =>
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
                  >
                    删备份
                  </GlassButton>
                </div>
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
            <GlassSelect
              label=""
              className="w-full gap-0 [&_label]:hidden"
              value={restoreModal.selected}
              onValueChange={(val) =>
                setRestoreModal((prev) => (prev ? { ...prev, selected: val } : null))
              }
              options={restoreModal.backups.map((b) => ({
                value: b.folder_name,
                label: `${b.formatted_time} (${formatBytes(b.size)})`,
              }))}
            />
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
