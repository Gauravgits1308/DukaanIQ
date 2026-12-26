import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'elevated' | 'muted' | 'accent';
  padded?: boolean;
  children: ReactNode;
}

export function Card({
  variant = 'elevated',
  padded = true,
  className,
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-lg)] border transition-colors',
        variant === 'elevated' && 'border-outline-variant bg-surface shadow-[var(--shadow-card)]',
        variant === 'muted' && 'border-outline-variant/70 bg-surface-container-low',
        variant === 'accent' && 'border-saffron/45 bg-secondary-container/45',
        padded && 'p-5',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      {children}
    </div>
  );
}

export function CardTitle({ className, children }: { className?: string; children: ReactNode }) {
  return <h3 className={cn('text-base font-semibold text-on-surface', className)}>{children}</h3>;
}

export function CardDescription({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <p className={cn('text-xs text-on-surface-variant', className)}>{children}</p>;
}
