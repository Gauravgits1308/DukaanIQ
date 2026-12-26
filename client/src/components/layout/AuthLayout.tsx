import { Link, Outlet } from 'react-router';
import { BrandLogo } from '../brand/BrandLogo';
import { AuthBackdrop } from './AuthBackdrop';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeSwitcher } from './ThemeSwitcher';

export function AuthLayout() {
  return (
    <div className="relative flex min-h-screen flex-col bg-background text-on-background">
      <AuthBackdrop />

      <header className="sticky top-0 z-20 w-full shrink-0 border-b border-outline-variant bg-surface/90 px-4 py-2.5 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <Link
            to="/welcome"
            className="inline-flex items-center rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <BrandLogo context="auth" className="h-7 sm:h-8" />
          </Link>
          <div className="flex items-center gap-2 sm:gap-2.5">
            <LanguageSwitcher />
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
