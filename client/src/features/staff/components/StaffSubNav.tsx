import { useTranslation } from 'react-i18next';
import { NavLink, useParams } from 'react-router';
import { cn } from '../../../lib/cn';

export function StaffSubNav() {
  const { t } = useTranslation('staff');
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = `/app/${shopId}/staff`;

  const items = [
    { to: base, label: t('overview'), end: true },
    { to: `${base}/members`, label: t('members') },
    { to: `${base}/invitations`, label: t('invitations.tabLabel') },
    { to: `${base}/activity`, label: t('activity') },
  ];

  return (
    <nav
      aria-label={t('title')}
      className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] print:hidden [&::-webkit-scrollbar]:hidden"
    >
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            cn(
              'shrink-0 rounded-[var(--radius-full)] border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              isActive
                ? 'border-primary bg-primary text-on-primary shadow-[var(--shadow-card)]'
                : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
            )
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
