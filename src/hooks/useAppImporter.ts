import { useCallback, useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api, isTauriRuntime } from '@/ipc';
import type { AppMeta, SettingsTab } from '@/types';

export function useAppImporter({
  appsRef,
  viewModeRef,
  activeSettingsTabRef,
  refreshData,
  setCovers,
}: {
  appsRef: React.RefObject<AppMeta[]>;
  viewModeRef: React.RefObject<'apps' | 'settings'>;
  activeSettingsTabRef: React.RefObject<SettingsTab>;
  refreshData: () => Promise<void>;
  setCovers: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}) {
  const [dragHover, setDragHover] = useState(false);
  const [conflictState, setConflictState] = useState<{
    name: string;
    resolve: (action: 'overwrite' | 'rename' | 'cancel') => void;
  } | null>(null);

  const askConflict = useCallback(
    (name: string): Promise<'overwrite' | 'rename' | 'cancel'> =>
      new Promise((resolve) => {
        setConflictState({
          name,
          resolve: (action) => {
            setConflictState(null);
            resolve(action);
          },
        });
      }),
    [],
  );

  const addAppFromPath = useCallback(
    async (path: string) => {
      try {
        const parts = path.split(/[/\\]/).filter(Boolean);
        const baseName = (parts.pop() || '网页应用').replace(/\.html?$/i, '');
        const existing = appsRef.current.find(
          (a) => a.name.toLowerCase() === baseName.toLowerCase(),
        );

        if (existing) {
          const action = await askConflict(baseName);
          if (action === 'cancel') return;
          if (action === 'overwrite') {
            const entry = await api.detectEntry(path);
            const running = await api.getRunning();
            const wasRunning = running.some((r) => r.id === existing.id);
            if (wasRunning) {
              try {
                const win = await WebviewWindow.getByLabel(`app_win_${existing.id}`);
                if (win) await win.close();
              } catch {
                // ignore
              }
              await api.stopApp(existing.id).catch(() => {});
            }
            await api.updateApp(existing.id, { path, entry });
            if (wasRunning) {
              const res = await api.startApp(existing.id);
              await api.openAppWindow(existing.id, res.url, existing.name);
            }
            await refreshData();
            toast.success(`已覆盖更新「${existing.name}」`);
            return;
          }
          let newName = `${baseName}_新导入`;
          let counter = 1;
          while (appsRef.current.some((a) => a.name.toLowerCase() === newName.toLowerCase())) {
            newName = `${baseName}_新导入_${counter}`;
            counter += 1;
          }
          const entry = await api.detectEntry(path);
          await api.addApp(newName, path, entry);
          await refreshData();
          toast.success(`已添加「${newName}」`);
          return;
        }

        const entry = await api.detectEntry(path);
        await api.addApp(baseName, path, entry);
        await refreshData();
        toast.success(`已添加「${baseName}」`);
      } catch (err) {
        toast.error(`导入失败: ${err}`);
      }
    },
    [appsRef, askConflict, refreshData],
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const unlisteners: Array<Promise<() => void>> = [];
    unlisteners.push(listen('tauri://drag-enter', () => setDragHover(true)));
    unlisteners.push(listen('tauri://drag-leave', () => setDragHover(false)));
    unlisteners.push(
      listen<{ paths?: string[] }>('tauri://drag-drop', async (event) => {
        setDragHover(false);
        const paths = event.payload?.paths || [];
        const onPlugins =
          viewModeRef.current === 'settings' && activeSettingsTabRef.current === 'plugins';
        for (const p of paths) {
          if (p.toLowerCase().endsWith('.zip') && onPlugins) {
            try {
              await api.installPluginFromZip(p);
              toast.success('插件已安装');
            } catch (err) {
              toast.error(`安装插件失败: ${err}`);
            }
          } else {
            await addAppFromPath(p);
          }
        }
      }),
    );
    unlisteners.push(
      listen<string>('thumbnail-updated', async (event) => {
        if (!event.payload) return;
        const uri = await api.getAppCover(event.payload).catch(() => null);
        setCovers((prev) => {
          const next = { ...prev };
          if (uri) next[event.payload] = uri;
          else delete next[event.payload];
          return next;
        });
      }),
    );
    return () => {
      unlisteners.forEach((p) => {
        p.then((u) => u()).catch(() => {});
      });
    };
  }, [activeSettingsTabRef, addAppFromPath, setCovers, viewModeRef]);

  return {
    dragHover,
    conflictState,
    addAppFromPath,
  };
}
