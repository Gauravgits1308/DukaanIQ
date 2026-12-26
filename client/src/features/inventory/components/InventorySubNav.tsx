import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { cn } from '../../../lib/cn';
import { useInventoryBasePath } from '../hooks/useInventoryBasePath';

export function InventorySubNav() {
  const { t } = useTranslation('inventory');
  const base = useInventoryBasePath();

  const items = [
    { to: base, label: t('tabs.overview'), end: true },
    { to: `${base}/products`, label: t('tabs.catalogue') },
    { to: `${base}/low-stock`, label: t('tabs.lowStock') },
    { to: `${base}/adjustments`, label: t('tabs.adjustments') },
    { to: `${base}/movements`, label: t('tabs.movements') },
    { to: `${base}/categories`, label: t('tabs.categories') },
  ];

  return (
    <nav aria-label={t('title')} className="flex items-center gap-2 overflow-x-auto pb-1">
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
