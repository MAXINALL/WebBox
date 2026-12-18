import { formatBytes } from '@/ipc';
import type { BackupEntry } from '@/types';
import { CheckGlyph } from './Icons';

export function BackupSnapshotList({
  backups,
  selected,
  onSelect,
  maxHeightClass = 'max-h-56',
  compact = false,
}: {
  backups: BackupEntry[];
  selected: string | null;
  onSelect: (folderName: string) => void;
  maxHeightClass?: string;
  compact?: boolean;
}) {
  return (
    <div className={`flex flex-col ${compact ? 'gap-1' : 'gap-1.5'} ${maxHeightClass} overflow-y-auto`}>
      {backups.map((b) => {
        const isSelected = selected === b.folder_name;
        return (
          <button
            key={b.folder_name}
            type="button"
            onClick={() => onSelect(b.folder_name)}
            className={`snapshot-option flex w-full shrink-0 cursor-pointer items-center justify-between px-3 font-medium ${
              compact ? 'h-9 rounded-[10px] text-[12.5px]' : 'h-9.5 rounded-[11px] text-[13px]'
            } ${isSelected ? 'is-selected font-semibold' : ''}`}
          >
            <span className="tabular-nums">
              {b.formatted_time} · {formatBytes(b.size)}
            </span>
            {isSelected && <CheckGlyph className="size-3.5 opacity-80" />}
          </button>
        );
      })}
    </div>
  );
}
