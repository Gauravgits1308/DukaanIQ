import type { ReactNode } from 'react';
import { ResponsiveContainer } from 'recharts';
import { cn } from '../../lib/cn';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/Card';
import { EmptyState } from '../feedback/EmptyState';
import { LoadingState } from '../feedback/LoadingState';

export interface BaseChartProps {
  title?: string;
  description?: string;
  badge?: ReactNode;
  height?: number;
  loading?: boolean;
  empty?: boolean;
  emptyTitle?: string;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function BaseChart({
  title,
  description,
  badge,
  height = 260,
  loading = false,
  empty = false,
  emptyTitle,
  footer,
  children,
  className,
}: BaseChartProps) {
  return (
    <Card className={cn('flex flex-col gap-4', className)}>
      {(title || badge) && (
        <CardHeader>
          <div>
            {title && <CardTitle>{title}</CardTitle>}
            {description && <CardDescription className="mt-0.5">{description}</CardDescription>}
          </div>
          {badge}
        </CardHeader>
      )}

      {loading ? (
        <LoadingState variant="skeleton" rows={4} />
      ) : empty ? (
        <EmptyState icon="bar_chart" title={emptyTitle ?? '—'} />
      ) : (
        <div className="w-full min-w-0" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      )}

      {footer && (
        <div className="border-t border-outline-variant/70 pt-3 text-xs text-on-surface-variant">
          {footer}
        </div>
      )}
    </Card>
  );
}
