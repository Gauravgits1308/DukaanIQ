import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface TooltipProps {
  content: string;
  position?: 'top' | 'right' | 'bottom';
  children: ReactNode;
  className?: string;
}

export function Tooltip({ content, position = 'top', children, className }: TooltipProps) {
  return (
    <span className={cn('group relative inline-flex', className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute z-50 hidden whitespace-nowrap rounded-[var(--radius-sm)] bg-on-surface px-2.5 py-1 text-xs font-medium text-surface shadow-[var(--shadow-overlay)] group-hover:block group-focus-within:block',
          position === 'top' && 'bottom-full left-1/2 mb-2 -translate-x-1/2',
          position === 'bottom' && 'top-full left-1/2 mt-2 -translate-x-1/2',
          position === 'right' && 'left-full top-1/2 ml-2 -translate-y-1/2',
        )}
      >
        {content}
      </span>
    </span>
  );
}
