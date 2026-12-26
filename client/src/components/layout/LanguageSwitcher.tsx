import { useTranslation } from 'react-i18next';
import { setAppLocale } from '../../i18n';
import { cn } from '../../lib/cn';

export function LanguageSwitcher({ className }: { className?: string }) {
  const { t, i18n } = useTranslation('common');
  const active = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <div
      role="group"
      aria-label={t('language')}
      className={cn(
        'inline-flex items-center rounded-[var(--radius-full)] border border-outline-variant bg-surface-container p-0.5 text-xs',
        className,
      )}
    >
      {(['en', 'hi'] as const).map((locale) => (
        <button
          key={locale}
          type="button"
          aria-pressed={active === locale}
          onClick={() => void setAppLocale(locale)}
          className={cn(
            'cursor-pointer rounded-[var(--radius-full)] px-2.5 py-1 font-medium transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary',
            active === locale
              ? 'bg-primary text-on-primary shadow-[var(--shadow-card)]'
              : 'text-on-surface-variant hover:text-on-surface',
          )}
        >
          {locale === 'en' ? t('english') : t('hindi')}
        </button>
      ))}
    </div>
  );
}
