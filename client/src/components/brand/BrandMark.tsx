import appIcon from '../../assets/brand/logo-app-icon.png';
import monogramDark from '../../assets/brand/logo-monogram-dark.png';
import monogramLight from '../../assets/brand/logo-monogram-light.png';
import { cn } from '../../lib/cn';
import { useTheme } from '../../theme/themeContext';

export type BrandMarkVariant = 'monogram' | 'app-icon' | 'receipt';

export interface BrandMarkProps {
  variant?: BrandMarkVariant;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  alt?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'h-6 w-auto',
  md: 'h-8 w-auto',
  lg: 'h-10 w-auto',
  xl: 'h-12 w-auto',
};

export function BrandMark({
  variant = 'monogram',
  size = 'md',
  alt = 'DukaanIQ',
  className,
}: BrandMarkProps) {
  const { resolvedTheme } = useTheme();

  if (variant === 'app-icon') {
    return (
      <img
        src={appIcon}
        alt={alt}
        className={cn(SIZE_CLASSES[size], 'aspect-square object-contain', className)}
      />
    );
  }

  if (variant === 'receipt') {
    return (
      <img
        src={monogramLight}
        alt={alt}
        className={cn(SIZE_CLASSES[size], 'object-contain grayscale contrast-200', className)}
      />
    );
  }

  const src = resolvedTheme === 'dark' ? monogramDark : monogramLight;
  return (
    <img src={src} alt={alt} className={cn(SIZE_CLASSES[size], 'object-contain', className)} />
  );
}
