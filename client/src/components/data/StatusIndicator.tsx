import { cn } from '../../lib/cn';

export type StatusTone = 'ok' | 'warning' | 'error' | 'inactive' | 'pending';

const TONE_MAP: Record<StatusTone, { dot: string; text: string }> = {
  ok: { dot: 'bg-success', text: 'text-success' },
  warning: { dot: 'bg-warning', text: 'text-warning' },
  error: { dot: 'bg-error', text: 'text-error' },
  pending: { dot: 'bg-saffron', text: 'text-secondary' },
  inactive: { dot: 'bg-outline', text: 'text-on-surface-variant' },
};

export interface StatusIndicatorProps {
  tone: StatusTone;
  label: string;
  pulse?: boolean;
  className?: string;
}

export function StatusIndicator({ tone, label, pulse = false, className }: StatusIndicatorProps) {
  const styles = TONE_MAP[tone];

  return (
    <span
      className={cn('inline-flex items-center gap-1.5 text-xs font-medium', styles.text, className)}
    >
      <span className={cn('h-2 w-2 rounded-full', styles.dot, pulse && 'animate-pulse')} />
      <span>{label}</span>
    </span>
  );
}
