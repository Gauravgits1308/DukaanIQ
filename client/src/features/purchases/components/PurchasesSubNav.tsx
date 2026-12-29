import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { cn } from '../../../lib/cn';
import { usePurchasesBasePath } from '../hooks/usePurchasesBasePath';

export function PurchasesSubNav() {
  const { t } = useTranslation('purchases');
  const base = usePurchasesBasePath();

  const items = [
    { to: base, label: t('tabs.overview'), end: true },
    { to: `${base}/suppliers`, label: t('tabs.suppliers') },
    { to: `${base}/orders`, label: t('tabs.orders') },
    { to: `${base}/grn/new`, label: t('tabs.grn') },
    { to: `${base}/invoices/new`, label: t('tabs.invoices') },
    { to: `${base}/payments`, label: t('tabs.payments') },
    { to: `${base}/returns`, label: t('tabs.returns') },
    { to: `${base}/history`, label: t('tabs.history') },
  ];

  return (
    <nav
      aria-label={t('title')}
      className="flex items-center gap-2 overflow-x-auto pb-1.5 print:hidden"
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
