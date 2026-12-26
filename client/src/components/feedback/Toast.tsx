import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { Icon } from '../ui/Icon';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  message: string;
}

const STYLE_MAP: Record<ToastVariant, { classes: string; icon: string }> = {
  info: {
    classes: 'border-primary/30 bg-surface text-on-surface',
    icon: 'info',
  },
  success: {
    classes: 'border-success/35 bg-success-container text-on-success-container',
    icon: 'check_circle',
  },
  warning: {
    classes: 'border-warning/35 bg-warning-container text-on-warning-container',
    icon: 'warning',
  },
  error: {
    classes: 'border-error/35 bg-error-container text-on-error-container',
    icon: 'error',
  },
};

export function Toast({
  variant = 'info',
  message,
  onDismiss,
}: {
  variant?: ToastVariant;
  message: string;
  onDismiss?: () => void;
}) {
  const { t } = useTranslation('common');
  const styles = STYLE_MAP[variant];

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-2.5 rounded-[var(--radius-lg)] border px-4 py-3 text-sm shadow-[var(--shadow-overlay)]',
        styles.classes,
      )}
    >
      <Icon name={styles.icon} size="md" className="shrink-0" />
      <span className="flex-1 text-xs font-medium">{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t('close')}
          className="cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100"
        >
          <Icon name="close" size="sm" />
        </button>
      )}
    </div>
  );
}
