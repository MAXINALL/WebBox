import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api, isTauriRuntime } from '@/ipc';
import type { AppMeta, SettingsTab } from '@/types';

type ConflictAction = 'overwrite' | 'rename' | 'cancel';

interface ConflictItem {
  id: number;
  name: string;
  resolve: (action: ConflictAction) => void;
}

const REJECTED_NON_WEBPAGE_EXTS = new Set([
  '.zip',
  '.rar',
  '.7z',
  '.tar',
  '.gz',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.pdf',
  '.txt',
  '.md',
  '.json',
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.ps1',
  '.mp3',
  '.mp4',
  '.wav',
  '.flac',
]);

function getLowerExtension(filePath: string): string {
  const clean = filePath.split(/[/\\]/).pop() || '';
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return clean.slice(dotIdx).toLowerCase();
}

export function useAppImporter({
  appsRef,
  viewModeRef,
  activeSettingsTabRef,
  refreshData,
  setCovers,
  onPluginInstalled,
}: {
  appsRef: React.RefObject<AppMeta[]>;
  viewModeRef: React.RefObject<'apps' | 'settings'>;
  activeSettingsTabRef: React.RefObject<SettingsTab>;
  refreshData: () => Promise<void>;
  setCovers: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onPluginInstalled?: () => void;
}) {
  const [dragHover, setDragHover] = useState(false);
  const [conflictQueue, setConflictQueue] = useState<ConflictItem[]>([]);
  const conflictSeqRef = useRef(0);

  const askConflict = useCallback(
    (name: string): Promise<ConflictAction> =>
      new Promise((resolve) => {
        let settled = false;
        const item: ConflictItem = {
          id: ++conflictSeqRef.current,
          name,
          resolve: (action) => {
            if (settled) return;
            settled = true;
            setConflictQueue((q) => q.filter((x) => x !== item));
            resolve(action);
          },
        };
        setConflictQueue((prev) => [...prev, item]);
      }),
    [],
  );

  const refreshDataRef = useRef(refreshData);
  refreshDataRef.current = refreshData;

  const addAppFromPath = useCallback(
    async (path: string, batchKnownNames?: Set<string>) => {
      try {
        const ext = getLowerExtension(path);
        if (ext && REJECTED_NON_WEBPAGE_EXTS.has(ext)) {
          toast.warning('请拖入网页文件夹或 .html 文件；安装插件请先进入「设置 -> 插件」');
          return;
        }

        const parts = path.split(/[/\\]/).filter(Boolean);
        const baseName = (parts.pop() || '网页应用').replace(/\.html?$/i, '');
        const knownNames =
          batchKnownNames || new Set(appsRef.current.map((a) => a.name.toLowerCase()));
        const existing = appsRef.current.find(
          (a) => a.name.toLowerCase() === baseName.toLowerCase(),
        );

        if (existing || knownNames.has(baseName.toLowerCase())) {
          const action = await askConflict(baseName);
          if (action === 'cancel') return;
          if (action === 'overwrite' && existing) {
            const entry = await api.detectEntry(path);
            const running = await api.getRunning();
            const wasRunning = running.some((r) => r.id === existing.id);
            await api.updateApp(existing.id, { path, entry });
            if (wasRunning) {
              const res = await api.startApp(existing.id);
              await api.openAppWindow(existing.id, res.url, existing.name);
            }
            await refreshDataRef.current();
            toast.success(`已覆盖更新「${existing.name}」`);
            return;
          }
          let newName = `${baseName}_新导入`;
          let counter = 1;
          while (knownNames.has(newName.toLowerCase())) {
            newName = `${baseName}_新导入_${counter}`;
            counter += 1;
          }
          const entry = await api.detectEntry(path);
          await api.addApp(newName, path, entry);
          knownNames.add(newName.toLowerCase());
          await refreshDataRef.current();
          toast.success(`已添加「${newName}」`);
          return;
        }

        const entry = await api.detectEntry(path);
        await api.addApp(baseName, path, entry);
        knownNames.add(baseName.toLowerCase());
        await refreshDataRef.current();
        toast.success(`已添加「${baseName}」`);
      } catch (err) {
        toast.error(`导入失败: ${err}`);
      }
    },
    [appsRef, askConflict],
  );

  const onPluginInstalledRef = useRef(onPluginInstalled);
  onPluginInstalledRef.current = onPluginInstalled;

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
        const batchKnownNames = new Set(appsRef.current.map((a) => a.name.toLowerCase()));
        for (const p of paths) {
          if (onPlugins) {
            if (!p.toLowerCase().endsWith('.zip')) {
              toast.warning('当前在插件页，请拖入 .zip 格式插件包');
              continue;
            }
            try {
              await api.installPluginFromZip(p);
              onPluginInstalledRef.current?.();
              toast.success('插件已安装');
            } catch (err) {
              toast.error(`安装插件失败: ${err}`);
            }
          } else {
            await addAppFromPath(p, batchKnownNames);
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
  }, [activeSettingsTabRef, addAppFromPath, appsRef, setCovers, viewModeRef]);

  return {
    dragHover,
    conflictState: conflictQueue[0] || null,
    addAppFromPath,
  };
}
