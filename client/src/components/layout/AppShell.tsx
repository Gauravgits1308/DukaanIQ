import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router';
import type { NavItemConfig } from '../../config/navigation';
import { useAuth } from '../../features/auth/context/authContext';
import { cn } from '../../lib/cn';
import { BrandLogo } from '../brand/BrandLogo';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeSwitcher } from './ThemeSwitcher';

const SIDEBAR_STORAGE_KEY = 'dukaaniq-sidebar-collapsed';

function getInitialCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export interface AppShellProps {
  panel: 'owner' | 'staff';
  navItems: NavItemConfig[];
}

export function AppShell({ panel, navItems }: AppShellProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { shopId } = useParams<{ shopId: string }>();
  const { user, memberships, getMembershipForShop, hasPermission, logout } = useAuth();
  const [collapsed, setCollapsed] = useState<boolean>(getInitialCollapsed);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const activeShopId = shopId ?? 'demo';
  const visibleNavItems = navItems.filter(
    (item) => !item.permission || hasPermission(activeShopId, item.permission),
  );
  const activeMembership = getMembershipForShop(shopId);
  const activeShopName = activeMembership?.shop.name ?? t('common:navigation.shopNameSample');
  const activeShopLocation = activeMembership
    ? `${activeMembership.shop.city}, ${activeMembership.shop.state}`
    : t('common:navigation.shopLocationSample');
  const displayUserName = user?.name ?? (panel === 'owner' ? 'Shop Owner' : 'Staff User');
  const displayRole =
    activeMembership?.role ??
    (panel === 'owner' ? t('common:navigation.ownerPanel') : t('common:navigation.staffPanel'));

  const resolveItemPath = (templatePath: string) =>
    templatePath
      .replace('/app/demo/', `/app/${activeShopId}/`)
      .replace('/staff/demo/', `/staff/${activeShopId}/`);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage access errors.
      }
      return next;
    });
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/auth/login', { replace: true });
  };

  const panelLabel =
    panel === 'owner' ? t('common:navigation.ownerPanel') : t('common:navigation.staffPanel');
  const mobilePrimaryItems = visibleNavItems.slice(0, 4);
  const posPath = panel === 'owner' ? `/app/${activeShopId}/pos` : `/staff/${activeShopId}/pos`;

  const renderSidebarLinks = (isCollapsed: boolean, onNavigate?: () => void) => (
    <nav aria-label={panelLabel} className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
      {visibleNavItems.map((item) => {
        const label = t(item.labelKey);
        const targetTo = resolveItemPath(item.to);
        const link = (
          <NavLink
            key={item.id}
            to={targetTo}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-sm font-medium transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                isCollapsed && 'justify-center px-0',
                isActive
                  ? 'bg-primary text-on-primary shadow-[var(--shadow-card)]'
                  : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
              )
            }
          >
            <Icon name={item.icon} size="md" />
            {!isCollapsed && (
              <>
                <span className="truncate">{label}</span>
                {item.badgeKey && (
                  <span className="ml-auto rounded-[var(--radius-sm)] bg-secondary-container px-1.5 py-0.5 text-[10px] font-semibold text-on-secondary-container">
                    {t(item.badgeKey)}
                  </span>
                )}
              </>
            )}
          </NavLink>
        );

        return isCollapsed ? (
          <Tooltip
            key={item.id}
            content={label}
            position="right"
            className="flex w-full justify-center"
          >
            {link}
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background text-on-background">
      {/* Desktop Sticky Sidebar (248px expanded / 72px collapsed) */}
      <aside
        className={cn(
          'no-print sticky top-0 hidden h-screen shrink-0 flex-col border-r border-outline-variant bg-surface transition-[width] duration-[200ms] lg:flex',
          collapsed ? 'w-[72px]' : 'w-[248px]',
        )}
      >
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-outline-variant px-4',
            collapsed ? 'justify-center px-2' : 'justify-between',
          )}
        >
          <Link to={resolveItemPath(navItems[0]?.to ?? '/')} className="inline-flex items-center">
            <BrandLogo context={collapsed ? 'sidebar-collapsed' : 'sidebar-expanded'} />
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={t('common:collapseSidebar')}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
            >
              <Icon name="dock_to_right" size="sm" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="flex justify-center border-b border-outline-variant py-2">
            <Tooltip content={t('common:expandSidebar')} position="right">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label={t('common:expandSidebar')}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <Icon name="dock_to_left" size="sm" />
              </button>
            </Tooltip>
          </div>
        )}

        {!collapsed && (
          <div className="mx-3 mt-3">
            {memberships.length > 1 ? (
              <Dropdown
                align="left"
                className="w-full"
                trigger={
                  <div className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-outline-variant bg-surface-container-low px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary-container text-primary">
                        <Icon name="storefront" size="sm" />
                      </span>
                      <div className="min-w-0 text-left">
                        <p className="truncate text-xs font-semibold text-on-surface">
                          {activeShopName}
                        </p>
                        <p className="truncate text-[11px] text-on-surface-variant">
                          {activeShopLocation}
                        </p>
                      </div>
                    </div>
                    <Icon
                      name="unfold_more"
                      size="sm"
                      className="shrink-0 text-on-surface-variant"
                    />
                  </div>
                }
                items={[
                  ...memberships.map((m) => ({
                    id: m.shopId,
                    label: `${m.shop.name} (${m.shop.city})`,
                    icon: 'storefront',
                    onSelect: () => navigate(`/app/${m.shopId}/dashboard`),
                  })),
                  {
                    id: 'add-shop',
                    label: t('auth:addAnotherShop'),
                    icon: 'add_business',
                    onSelect: () => navigate('/onboarding/shop'),
                  },
                ]}
              />
            ) : (
              <div className="rounded-[var(--radius-lg)] border border-outline-variant bg-surface-container-low px-3 py-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary-container text-primary">
                    <Icon name="storefront" size="sm" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-on-surface">
                      {activeShopName}
                    </p>
                    <p className="truncate text-[11px] text-on-surface-variant">
                      {activeShopLocation}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {renderSidebarLinks(collapsed)}

        <div className="border-t border-outline-variant p-3">
          <div className={cn('flex items-center gap-2.5', collapsed && 'justify-center')}>
            <Avatar name={displayUserName} size="sm" />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-on-surface">{displayUserName}</p>
                <p className="truncate text-[11px] text-on-surface-variant">{displayRole}</p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile & Portrait Tablet Drawer ("More" sheet) */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="absolute inset-0 bg-charcoal/50"
            aria-hidden="true"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[248px] flex-col border-r border-outline-variant bg-surface shadow-[var(--shadow-overlay)]">
            <div className="flex h-16 items-center justify-between border-b border-outline-variant px-4">
              <BrandLogo context="sidebar-expanded" />
              <Button
                variant="ghost"
                size="icon"
                leftIcon="close"
                aria-label={t('common:close')}
                onClick={() => setMobileDrawerOpen(false)}
              />
            </div>
            {renderSidebarLinks(false, () => setMobileDrawerOpen(false))}
            <div className="border-t border-outline-variant p-3">
              <ThemeSwitcher className="w-full justify-center" />
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-outline-variant bg-surface/95 px-3 backdrop-blur sm:gap-3 sm:px-4 lg:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
            <div className="shrink-0 lg:hidden">
              <Button
                variant="ghost"
                size="icon"
                leftIcon="menu"
                aria-label={t('common:more')}
                onClick={() => setMobileDrawerOpen(true)}
              />
            </div>
            <Link to={resolveItemPath(navItems[0]?.to ?? '/')} className="shrink-0 lg:hidden">
              <BrandLogo context="mobile" />
            </Link>
            <div className="hidden min-w-0 flex-1 flex-col lg:flex">
              <span className="truncate whitespace-nowrap text-xs text-on-surface-variant">
                {t('common:brandName')} / {activeShopName}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="hidden shrink-0 sm:inline-flex">
              <Button
                variant="primary"
                size="sm"
                leftIcon="point_of_sale"
                onClick={() => navigate(posPath)}
                className="whitespace-nowrap"
              >
                {t('dashboard:quickBill')}
              </Button>
            </div>

            <LanguageSwitcher className="shrink-0" />
            <div className="hidden shrink-0 sm:inline-flex">
              <ThemeSwitcher />
            </div>

            <Button
              variant="ghost"
              size="icon"
              leftIcon="notifications"
              aria-label={t('common:notifications')}
              className="shrink-0"
            />

            <Dropdown
              trigger={
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low p-1 sm:gap-2 sm:pr-2.5">
                  <Avatar name={displayUserName} size="sm" />
                  <span className="hidden sm:inline-flex">
                    <Icon name="expand_more" size="sm" className="text-on-surface-variant" />
                  </span>
                </span>
              }
              items={[
                {
                  id: 'add-shop',
                  label: t('auth:addAnotherShop'),
                  icon: 'add_business',
                  onSelect: () => navigate('/onboarding/shop'),
                },
                {
                  id: 'staff',
                  label: t('common:navigation.staffPreview'),
                  icon: 'badge',
                  onSelect: () => navigate(`/staff/${activeShopId}/dashboard`),
                },
                ...(import.meta.env.DEV
                  ? [
                      {
                        id: 'admin',
                        label: t('common:navigation.adminPreview'),
                        icon: 'admin_panel_settings',
                        onSelect: () => navigate('/admin'),
                      },
                    ]
                  : []),
                ...(user
                  ? [
                      {
                        id: 'signout',
                        label: t('common:navigation.signOut'),
                        icon: 'logout',
                        danger: true,
                        onSelect: () => void handleSignOut(),
                      },
                    ]
                  : [
                      {
                        id: 'signin',
                        label: t('auth:signIn'),
                        icon: 'login',
                        onSelect: () => navigate('/auth/login'),
                      },
                    ]),
              ]}
            />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-24 pt-6 md:px-6 lg:pb-8">
          <Outlet />
        </main>

        {/* Mobile & Portrait Tablet Bottom Navigation (4 primary actions + More sheet; clears content via pb-24) */}
        <nav
          aria-label={panelLabel}
          className="no-print fixed bottom-0 left-0 right-0 z-30 grid h-16 grid-cols-5 border-t border-outline-variant bg-surface/98 backdrop-blur lg:hidden"
        >
          {mobilePrimaryItems.map((item) => (
            <NavLink
              key={item.id}
              to={resolveItemPath(item.to)}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
                  isActive ? 'text-primary' : 'text-on-surface-variant',
                )
              }
            >
              <Icon name={item.icon} size="md" />
              <span className="max-w-full truncate px-1">{t(item.labelKey)}</span>
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="flex min-h-[44px] cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-on-surface-variant"
          >
            <Icon name="more_horiz" size="md" />
            <span>{t('common:more')}</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
