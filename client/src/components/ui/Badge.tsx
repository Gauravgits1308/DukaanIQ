import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type BadgeVariant =
  'default' | 'primary' | 'accent' | 'success' | 'warning' | 'error' | 'outline';

export interface BadgeProps {
  variant?: BadgeVariant;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: 'bg-surface-container-high text-on-surface-variant',
  primary: 'bg-primary-container text-on-primary-container',
  accent: 'bg-secondary-container text-on-secondary-container',
  success: 'bg-success-container text-on-success-container',
  warning: 'bg-warning-container text-on-warning-container',
  error: 'bg-error-container text-on-error-container',
  outline: 'border border-outline-variant text-on-surface-variant bg-transparent',
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
  default: 'bg-outline',
  primary: 'bg-primary',
  accent: 'bg-saffron',
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
  outline: 'bg-outline',
};

export function Badge({ variant = 'default', dot = false, children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[var(--radius-full)] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full', DOT_CLASSES[variant])} />}
      {children}
    </span>
  );
}
