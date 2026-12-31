import { useTranslation } from 'react-i18next';
import { NavLink, useParams } from 'react-router';
import { cn } from '../../../lib/cn';

const TABS = [
  { id: 'general', path: '', labelKey: 'tabs.general', end: true },
  { id: 'profile', path: '/profile', labelKey: 'tabs.profile', end: false },
  { id: 'regional', path: '/regional', labelKey: 'tabs.regional', end: false },
  { id: 'billing', path: '/billing', labelKey: 'tabs.billing', end: false },
  { id: 'inventory', path: '/inventory', labelKey: 'tabs.inventory', end: false },
] as const;

export function SettingsSubNav() {
  const { t } = useTranslation('settings');
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = `/app/${shopId}/settings`;

  return (
    <nav
      aria-label={t('title')}
      className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {TABS.map((tab) => (
        <NavLink
          key={tab.id}
          to={`${base}${tab.path}`}
          end={tab.end}
          className={({ isActive }) =>
            cn(
              'shrink-0 whitespace-nowrap rounded-[var(--radius-full)] px-3.5 py-1.5 text-xs font-medium transition-colors',
              isActive
                ? 'bg-primary text-on-primary'
                : 'border border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
            )
          }
        >
          {t(tab.labelKey)}
        </NavLink>
      ))}
    </nav>
  );
}
