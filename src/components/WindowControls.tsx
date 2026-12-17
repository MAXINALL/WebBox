import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauriRuntime } from '@/ipc';
import { CloseGlyph, MaximizeGlyph, MinimizeGlyph } from './Icons';

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    const syncMax = async () => {
      try {
        setMaximized(await win.isMaximized());
      } catch {
        // ignore outside Tauri
      }
    };
    syncMax();
    const unlistenPromise = win.onResized(() => syncMax());
    return () => {
      unlistenPromise.then((u) => u()).catch(() => {});
    };
  }, []);

  if (!isTauriRuntime()) return null;

  const win = getCurrentWindow();

  return (
    <div className="flex items-center gap-0.5 pl-2">
      <button
        type="button"
        aria-label="最小化"
        onClick={() => win.minimize()}
        className="win-ctrl-btn"
      >
        <MinimizeGlyph />
      </button>
      <button
        type="button"
        aria-label={maximized ? '还原' : '最大化'}
        onClick={async () => {
          if (await win.isMaximized()) {
            await win.unmaximize();
          } else {
            await win.maximize();
          }
          setTimeout(async () => {
            try {
              setMaximized(await win.isMaximized());
            } catch {
              // ignore
            }
          }, 60);
        }}
        className="win-ctrl-btn"
      >
        <MaximizeGlyph maximized={maximized} />
      </button>
      <button
        type="button"
        aria-label="关闭"
        onClick={() => win.close()}
        className="win-ctrl-btn is-close"
      >
        <CloseGlyph />
      </button>
    </div>
  );
}
