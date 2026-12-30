import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { cn } from '../../../lib/cn';
import { usePosPanelPrefix } from '../hooks/usePosBasePath';

export function PosSubNav() {
  const { t } = useTranslation('pos');
  const prefix = usePosPanelPrefix();

  const items = [
    { to: `${prefix}/pos`, label: t('tabs.newBill'), end: true },
    { to: `${prefix}/held-bills`, label: t('tabs.heldBills') },
    { to: `${prefix}/sales`, label: t('tabs.sales'), end: true },
    { to: `${prefix}/returns`, label: t('tabs.returns') },
    { to: `${prefix}/sales/payments`, label: t('tabs.payments') },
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
              'shrink-0 rounded-[var(--radius-full)] border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-[120ms]',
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
