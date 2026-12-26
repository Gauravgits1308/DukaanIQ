import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from '../ui/Icon';

export interface EmptyStateProps {
  icon?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-dashed border-outline-variant bg-surface-container-low px-6 py-10 text-center',
        className,
      )}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-container-high text-on-surface-variant">
        <Icon name={icon} size="lg" />
      </span>
      <h3 className="mt-3 text-sm font-semibold text-on-surface">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-xs text-on-surface-variant">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
