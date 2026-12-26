import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { ADMIN_NAV_ITEMS } from '../../config/navigation';
import { cn } from '../../lib/cn';
import { BrandLogo } from '../brand/BrandLogo';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Icon } from '../ui/Icon';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeSwitcher } from './ThemeSwitcher';

export function AdminShell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const renderLinks = (onNavigate?: () => void) => (
    <nav aria-label={t('admin:title')} className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
      {ADMIN_NAV_ITEMS.map((item) => (
        <NavLink
          key={item.id}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-sm font-medium transition-colors duration-[120ms]',
              isActive
                ? 'bg-primary text-on-primary shadow-[var(--shadow-card)]'
                : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
            )
          }
        >
          <Icon name={item.icon} size="md" />
          <span className="truncate">{t(item.labelKey)}</span>
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background text-on-background">
      <aside className="no-print sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col border-r border-outline-variant bg-surface md:flex">
        <div className="flex h-16 shrink-0 items-center border-b border-outline-variant px-4">
          <Link to="/admin" className="inline-flex items-center">
            <BrandLogo context="sidebar-expanded" />
          </Link>
        </div>
        <div className="mx-3 mt-3 rounded-[var(--radius-lg)] border border-saffron/45 bg-secondary-container/45 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <Icon name="admin_panel_settings" size="sm" className="text-on-secondary-container" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-on-surface">{t('admin:title')}</p>
              <p className="truncate text-[11px] text-on-surface-variant">{t('admin:badge')}</p>
            </div>
          </div>
        </div>
        {renderLinks()}
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="absolute inset-0 bg-charcoal/50"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[248px] flex-col border-r border-outline-variant bg-surface shadow-[var(--shadow-overlay)]">
            <div className="flex h-16 items-center justify-between border-b border-outline-variant px-4">
              <BrandLogo context="sidebar-expanded" />
              <Button
                variant="ghost"
                size="icon"
                leftIcon="close"
                aria-label={t('common:close')}
                onClick={() => setDrawerOpen(false)}
              />
            </div>
            {renderLinks(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-outline-variant bg-surface/95 px-4 backdrop-blur md:px-6">
          <div className="flex items-center gap-2.5">
            <Button
              variant="ghost"
              size="icon"
              leftIcon="menu"
              aria-label={t('common:more')}
              onClick={() => setDrawerOpen(true)}
              className="md:hidden"
            />
            <span className="text-sm font-semibold text-on-surface">{t('admin:title')}</span>
            <Badge variant="accent" dot className="hidden sm:inline-flex">
              {t('admin:badge')}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeSwitcher className="hidden sm:inline-flex" />
            <Dropdown
              trigger={
                <Button variant="secondary" size="sm" rightIcon="expand_more">
                  {t('common:navigation.switchPanel')}
                </Button>
              }
              items={[
                {
                  id: 'owner',
                  label: t('common:navigation.ownerPreview'),
                  icon: 'storefront',
                  onSelect: () => navigate('/app/demo/dashboard'),
                },
                {
                  id: 'staff',
                  label: t('common:navigation.staffPreview'),
                  icon: 'badge',
                  onSelect: () => navigate('/staff/demo/dashboard'),
                },
                {
                  id: 'auth',
                  label: t('common:navigation.authPreview'),
                  icon: 'login',
                  onSelect: () => navigate('/welcome'),
                },
              ]}
            />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 md:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
