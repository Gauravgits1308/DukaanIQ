import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface FilterChipOption<T extends string = string> {
  value: T;
  label: string;
}

export interface FilterBarProps<T extends string = string> {
  options: FilterChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  rightSlot?: ReactNode;
  className?: string;
}

export function FilterBar<T extends string = string>({
  options,
  value,
  onChange,
  rightSlot,
  className,
}: FilterBarProps<T>) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3', className)}>
      <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={cn(
                'shrink-0 cursor-pointer rounded-[var(--radius-full)] border px-3 py-1.5 text-xs font-medium transition-colors duration-[120ms] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                active
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {rightSlot && <div className="flex items-center gap-2">{rightSlot}</div>}
    </div>
  );
}
