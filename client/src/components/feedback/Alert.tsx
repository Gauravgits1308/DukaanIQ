import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from '../ui/Icon';

export type AlertVariant = 'info' | 'success' | 'warning' | 'error';

export interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

const STYLE_MAP: Record<AlertVariant, { container: string; icon: string }> = {
  info: {
    container: 'border-primary/25 bg-primary-container/60 text-on-primary-container',
    icon: 'info',
  },
  success: {
    container: 'border-success/25 bg-success-container text-on-success-container',
    icon: 'check_circle',
  },
  warning: {
    container: 'border-warning/30 bg-warning-container text-on-warning-container',
    icon: 'warning',
  },
  error: {
    container: 'border-error/30 bg-error-container text-on-error-container',
    icon: 'error',
  },
};

export function Alert({ variant = 'info', title, children, action, className }: AlertProps) {
  const styles = STYLE_MAP[variant];

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-start gap-3 rounded-[var(--radius-lg)] border px-4 py-3 text-sm',
        styles.container,
        className,
      )}
    >
      <Icon name={styles.icon} size="md" className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className={cn(title && 'mt-0.5', 'text-xs leading-relaxed opacity-95')}>
          {children}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
