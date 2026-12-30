import { useTranslation } from 'react-i18next';
import { NavLink, useParams } from 'react-router';
import { cn } from '../../../lib/cn';
import { useAuth } from '../../auth/context/authContext';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

export function CustomersSubNav() {
  const { t } = useTranslation('customers');
  const { shopId } = useParams<{ shopId: string }>();
  const { hasPermission } = useAuth();
  const base = useCustomersBasePath();

  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');

  const items = [
    { to: base, label: t('tabs.directory'), end: true, show: true },
    {
      to: `${base}/khata-overview`,
      label: t('tabs.khataOverview'),
      show: canReadLedger,
    },
    {
      to: `${base}/aging`,
      label: t('tabs.aging'),
      show: canReadLedger,
    },
    {
      to: `${base}/insights`,
      label: t('tabs.insights'),
      show: canReadLedger,
    },
    {
      to: `${base}/reminders`,
      label: t('tabs.reminders'),
      show: canReadLedger,
    },
    {
      to: `${base}/collect`,
      label: t('tabs.collectPayment'),
      show: hasPermission(shopId, 'customers.payments.collect'),
    },
    {
      to: `${base}/record-credit`,
      label: t('tabs.recordUdhaar'),
      show: hasPermission(shopId, 'customers.udhaar.manual'),
    },
    {
      to: `${base}/opening-jama`,
      label: t('tabs.openingJama'),
      show: hasPermission(shopId, 'customers.opening_advance.create'),
    },
    {
      to: `${base}/new`,
      label: t('tabs.addCustomer'),
      show: hasPermission(shopId, 'customers.manage'),
    },
    { to: `${base}/policy`, label: t('tabs.policy'), show: true },
  ].filter((item) => item.show);

  return (
    <nav
      aria-label={t('title')}
      className="flex items-center gap-2 overflow-x-auto pb-1.5 [scrollbar-width:none] print:hidden [&::-webkit-scrollbar]:hidden"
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
