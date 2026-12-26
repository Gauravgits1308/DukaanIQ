import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: string;
  rightIcon?: string;
  children?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-on-primary hover:opacity-92 border border-transparent shadow-[var(--shadow-card)]',
  secondary:
    'bg-surface text-on-surface border border-outline-variant hover:bg-surface-container-low',
  ghost:
    'bg-transparent text-on-surface-variant border border-transparent hover:bg-surface-container',
  danger: 'bg-error text-on-error border border-transparent hover:opacity-92',
  accent:
    'bg-secondary-container text-on-secondary-container border border-transparent hover:opacity-90',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
  icon: 'h-9 w-9 p-0 justify-center',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  leftIcon,
  rightIcon,
  disabled,
  className,
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex cursor-pointer items-center justify-center rounded-[var(--radius-md)] font-medium transition-[opacity,background-color,border-color] duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-55',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    >
      {loading ? (
        <Icon name="progress_activity" size="sm" className="animate-spin" />
      ) : (
        leftIcon && <Icon name={leftIcon} size={size === 'sm' ? 'sm' : 'md'} />
      )}
      {children}
      {!loading && rightIcon && <Icon name={rightIcon} size={size === 'sm' ? 'sm' : 'md'} />}
    </button>
  );
}
