import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { useTheme, type ThemeMode } from '../../theme/themeContext';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';

const OPTIONS: Array<{ value: ThemeMode; icon: string; labelKey: string }> = [
  { value: 'light', icon: 'light_mode', labelKey: 'themeLight' },
  { value: 'dark', icon: 'dark_mode', labelKey: 'themeDark' },
  { value: 'system', icon: 'desktop_windows', labelKey: 'themeSystem' },
];

export function ThemeSwitcher({ className }: { className?: string }) {
  const { t } = useTranslation('common');
  const { mode, setMode } = useTheme();

  return (
    <div
      role="group"
      aria-label={t('theme')}
      className={cn(
        'inline-flex items-center rounded-[var(--radius-full)] border border-outline-variant bg-surface-container p-0.5',
        className,
      )}
    >
      {OPTIONS.map((opt) => {
        const active = mode === opt.value;
        const label = t(opt.labelKey);
        return (
          <Tooltip key={opt.value} content={label} position="bottom">
            <button
              type="button"
              aria-label={label}
              aria-pressed={active}
              onClick={() => setMode(opt.value)}
              className={cn(
                'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary',
                active
                  ? 'bg-primary text-on-primary shadow-[var(--shadow-card)]'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              <Icon name={opt.icon} size="sm" />
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
