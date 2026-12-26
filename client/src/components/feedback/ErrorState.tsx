import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';

export interface ErrorStateProps {
  title?: string;
  description?: string;
  requestId?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({ title, description, requestId, onRetry, className }: ErrorStateProps) {
  const { t } = useTranslation('common');

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-error/30 bg-error-container/50 px-6 py-8 text-center',
        className,
      )}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-error-container text-on-error-container">
        <Icon name="error" size="lg" />
      </span>
      <h3 className="mt-3 text-sm font-semibold text-on-error-container">
        {title ?? t('somethingWentWrong')}
      </h3>
      {description && (
        <p className="mt-1 max-w-sm text-xs text-on-error-container/85">{description}</p>
      )}
      {requestId && (
        <p className="mt-2 font-mono text-[11px] text-on-error-container/75">{requestId}</p>
      )}
      {onRetry && (
        <Button variant="secondary" size="sm" leftIcon="refresh" className="mt-4" onClick={onRetry}>
          {t('retry')}
        </Button>
      )}
    </div>
  );
}
