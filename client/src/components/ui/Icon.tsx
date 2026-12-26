import { cn } from '../../lib/cn';

export type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_MAP: Record<IconSize, number> = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 32,
};

export interface IconProps {
  name: string;
  size?: IconSize | number;
  weight?: 300 | 400 | 500 | 600 | 700;
  filled?: boolean;
  label?: string;
  className?: string;
}

export function Icon({
  name,
  size = 'md',
  weight = 400,
  filled = false,
  label,
  className,
}: IconProps) {
  const px = typeof size === 'number' ? size : SIZE_MAP[size];

  return (
    <span
      className={cn('material-symbols-outlined shrink-0 select-none', className)}
      style={{
        fontSize: px,
        width: px,
        height: px,
        fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' ${weight}, 'GRAD' 0, 'opsz' ${Math.min(48, Math.max(20, px))}`,
      }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {name}
    </span>
  );
}
