import { GlassButtonGroup, GlassButtonGroupItem } from '@/components/liquid-glass';
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuTrigger,
} from '@/components/liquid-glass/glass-dropdown-menu';
import { CheckGlyph, ChevronDownGlyph } from './Icons';

export interface CompactSelectOption {
  value: string;
  label: string;
}

export function CompactSelect({
  ariaLabel,
  value,
  options,
  onValueChange,
  surfaceClass = 'bg-[var(--glass-elevated-bg)] text-[var(--ink-primary)]',
}: {
  ariaLabel: string;
  value: string;
  options: CompactSelectOption[];
  onValueChange: (next: string) => void;
  surfaceClass?: string;
}) {
  const current = options.find((o) => o.value === value) || options[0];

  return (
    <GlassDropdownMenu over="edge">
      <GlassButtonGroup
        size="sm"
        material="tinted"
        aria-label={ariaLabel}
        className={surfaceClass}
      >
        <GlassDropdownMenuTrigger asChild>
          <GlassButtonGroupItem className="gap-1.5 px-3 font-medium">
            <span className="max-w-36 truncate">{current?.label || value}</span>
            <ChevronDownGlyph className="size-3.5 opacity-60" />
          </GlassButtonGroupItem>
        </GlassDropdownMenuTrigger>
      </GlassButtonGroup>
      <GlassDropdownMenuContent align="end" className="min-w-36 rounded-2xl p-1 text-[13px]">
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <GlassDropdownMenuItem
              key={opt.value}
              onSelect={() => onValueChange(opt.value)}
              className="h-8 justify-between gap-3 rounded-xl px-3 text-[13px]"
            >
              <span>{opt.label}</span>
              {selected && <CheckGlyph className="size-3.5 opacity-80" />}
            </GlassDropdownMenuItem>
          );
        })}
      </GlassDropdownMenuContent>
    </GlassDropdownMenu>
  );
}
