import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leadingIcon?: string;
  trailingIcon?: string;
  prefixText?: string;
  monospace?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    label,
    hint,
    error,
    leadingIcon,
    trailingIcon,
    prefixText,
    monospace = false,
    id,
    className,
    ...rest
  },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helperId = `${inputId}-helper`;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-on-surface-variant">
          {label}
        </label>
      )}
      <div
        className={cn(
          'flex h-10 items-center rounded-[var(--radius-md)] border bg-surface px-3 transition-colors duration-[120ms] focus-within:ring-2 focus-within:ring-primary/25',
          error
            ? 'border-error focus-within:border-error'
            : 'border-outline-variant focus-within:border-primary',
        )}
      >
        {leadingIcon && (
          <Icon name={leadingIcon} size="sm" className="mr-2 text-on-surface-variant" />
        )}
        {prefixText && (
          <span className="mr-2 select-none text-sm font-medium text-on-surface-variant">
            {prefixText}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || hint ? helperId : undefined}
          className={cn(
            'h-full w-full bg-transparent text-sm text-on-surface placeholder:text-outline focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
            monospace && 'font-mono tabular-nums',
            className,
          )}
          {...rest}
        />
        {trailingIcon && (
          <Icon name={trailingIcon} size="sm" className="ml-2 text-on-surface-variant" />
        )}
      </div>
      {(error || hint) && (
        <p
          id={helperId}
          className={cn('text-xs', error ? 'text-error' : 'text-on-surface-variant')}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
});
