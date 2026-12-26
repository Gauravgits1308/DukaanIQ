import { cn } from '../../lib/cn';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';
import { Skeleton } from '../feedback/Skeleton';

export interface StatCardProps {
  label: string;
  value: string;
  delta?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral';
  icon?: string;
  loading?: boolean;
  className?: string;
}

export function StatCard({
  label,
  value,
  delta,
  deltaTone = 'neutral',
  icon,
  loading = false,
  className,
}: StatCardProps) {
  return (
    <Card className={cn('flex flex-col gap-2', className)}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-on-surface-variant">{label}</span>
        {icon && (
          <span className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-md)] bg-primary-container/70 text-primary">
            <Icon name={icon} size="sm" />
          </span>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-8 w-28" />
      ) : (
        <div className="text-2xl font-bold tracking-tight text-on-surface tabular-nums">
          {value}
        </div>
      )}

      {delta && !loading && (
        <p
          className={cn(
            'text-xs font-medium tabular-nums',
            deltaTone === 'positive' && 'text-success',
            deltaTone === 'negative' && 'text-error',
            deltaTone === 'neutral' && 'text-on-surface-variant',
          )}
        >
          {delta}
        </p>
      )}
    </Card>
  );
}
