import { useEffect, useRef, useState } from 'react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import type { AppMeta } from '@/types';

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
  pendingKey,
  pendingName,
  onResolve,
}: {
  pendingKey?: number | null;
  pendingName: string | null;
  onResolve: (action: 'overwrite' | 'rename' | 'cancel') => void;
}) {
  const didActRef = useRef(false);

  useEffect(() => {
    didActRef.current = false;
  }, [pendingKey, pendingName]);

  const act = (action: 'overwrite' | 'rename' | 'cancel') => {
    if (didActRef.current) return;
    didActRef.current = true;
    onResolve(action);
  };

  return (
    <GlassDialog
      alert
      open={Boolean(pendingName)}
      onOpenChange={(open) => {
        if (!open) act('cancel');
      }}
    >
      <GlassDialogContent>
        <GlassDialogTitle>已存在同名应用</GlassDialogTitle>
        <GlassDialogDescription>
          {pendingName ? `列表中已有「${pendingName}」，请选择处理方式。` : ''}
        </GlassDialogDescription>
        <GlassDialogFooter stack>
          <GlassDialogClose variant="solid" onClick={() => act('overwrite')}>
            覆盖原应用
          </GlassDialogClose>
          <GlassDialogClose onClick={() => act('rename')}>保留两者并重命名</GlassDialogClose>
          <GlassDialogClose onClick={() => act('cancel')}>取消</GlassDialogClose>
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
  const didActRef = useRef(false);

  useEffect(() => {
    if (open) didActRef.current = false;
  }, [open, title]);

  const handleConfirm = () => {
    if (didActRef.current) return;
    didActRef.current = true;
    onConfirm();
  };

  const handleCancel = () => {
    if (didActRef.current) return;
    didActRef.current = true;
    onCancel();
  };

  return (
    <GlassDialog
      alert
      open={open}
      onOpenChange={(next) => {
        if (!next) handleCancel();
      }}
    >
      <GlassDialogContent>
        <GlassDialogTitle>{title}</GlassDialogTitle>
        <GlassDialogDescription>{description}</GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose onClick={handleCancel}>取消</GlassDialogClose>
          <GlassDialogClose
            variant={destructive ? 'destructive' : 'solid'}
            onClick={handleConfirm}
          >
            {confirmLabel}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
