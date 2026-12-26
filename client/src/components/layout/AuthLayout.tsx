import { useTranslation } from 'react-i18next';
import { Link, Outlet } from 'react-router';
import { BrandLogo } from '../brand/BrandLogo';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeSwitcher } from './ThemeSwitcher';

export function AuthLayout() {
  const { t } = useTranslation('common');

  return (
    <div className="flex min-h-screen flex-col bg-background text-on-background">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-outline-variant bg-surface/95 px-4 backdrop-blur sm:px-6">
        <Link to="/welcome" className="inline-flex items-center">
          <BrandLogo context="auth" className="h-8" />
        </Link>
        <div className="flex items-center gap-2.5">
          <LanguageSwitcher />
          <ThemeSwitcher />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-lg">
          <Outlet />
        </div>
      </main>

      <footer className="border-t border-outline-variant px-4 py-4 text-center text-xs text-on-surface-variant">
        {t('brandName')} • {t('tagline')}
      </footer>
    </div>
  );
}
