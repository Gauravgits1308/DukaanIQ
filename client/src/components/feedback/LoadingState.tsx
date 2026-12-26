import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { Icon } from '../ui/Icon';
import { Skeleton } from './Skeleton';

export interface LoadingStateProps {
  label?: string;
  variant?: 'spinner' | 'skeleton';
  rows?: number;
  className?: string;
}

export function LoadingState({
  label,
  variant = 'spinner',
  rows = 3,
  className,
}: LoadingStateProps) {
  const { t } = useTranslation('common');

  if (variant === 'skeleton') {
    return (
      <div role="status" aria-label={label ?? t('loading')} className={cn('space-y-3', className)}>
        {Array.from({ length: rows }).map((_, index) => (
          <Skeleton key={index} className="h-10 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div
      role="status"
      className={cn(
        'flex items-center justify-center gap-2.5 py-8 text-sm text-on-surface-variant',
        className,
      )}
    >
      <Icon name="progress_activity" size="md" className="animate-spin text-primary" />
      <span>{label ?? t('loading')}</span>
    </div>
  );
}
