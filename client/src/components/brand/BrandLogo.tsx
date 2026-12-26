import lockupDark from '../../assets/brand/logo-lockup-dark.png';
import lockupLight from '../../assets/brand/logo-lockup-light.png';
import { cn } from '../../lib/cn';
import { useTheme } from '../../theme/themeContext';
import { BrandMark } from './BrandMark';

export type BrandLogoContext =
  'sidebar-expanded' | 'sidebar-collapsed' | 'mobile' | 'auth' | 'receipt';

export interface BrandLogoProps {
  context?: BrandLogoContext;
  className?: string;
  alt?: string;
}

/**
 * Selects the official DukaanIQ logo variant for each UI surface and theme.
 * Never renders the full multi-variant brand sheet.
 */
export function BrandLogo({
  context = 'sidebar-expanded',
  className,
  alt = 'DukaanIQ',
}: BrandLogoProps) {
  const { resolvedTheme } = useTheme();

  if (context === 'sidebar-collapsed') {
    return <BrandMark variant="monogram" size="md" alt={alt} className={className} />;
  }

  if (context === 'mobile') {
    return <BrandMark variant="monogram" size="md" alt={alt} className={className} />;
  }

  if (context === 'receipt') {
    return (
      <img
        src={lockupLight}
        alt={alt}
        className={cn('h-7 w-auto object-contain grayscale contrast-200', className)}
      />
    );
  }

  const src = resolvedTheme === 'dark' ? lockupDark : lockupLight;
  const heightClass = context === 'auth' ? 'h-9 sm:h-10' : 'h-7';

  return (
    <img src={src} alt={alt} className={cn(heightClass, 'w-auto object-contain', className)} />
  );
}
