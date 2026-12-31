import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DashboardCustomersOverviewDto } from '@dukaaniq/contracts';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';

export interface CustomerOverviewProps {
  shopId: string;
  customers: DashboardCustomersOverviewDto;
}

export function CustomerOverview({ shopId, customers }: CustomerOverviewProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const agingItems = [
    { label: t('bi.customers.agingCurrent'), value: customers.agingBuckets.currentMinor },
    {
      label: t('bi.customers.aging1to30'),
      value: customers.agingBuckets.days1to30Minor,
    },
    {
      label: t('bi.customers.aging31to60'),
      value: customers.agingBuckets.days31to60Minor,
    },
    {
      label: t('bi.customers.aging61to90'),
      value: customers.agingBuckets.days61to90Minor,
    },
    {
      label: t('bi.customers.aging90Plus'),
      value: customers.agingBuckets.days90PlusMinor,
    },
  ];

  return (
    <Card className="flex h-full flex-col gap-4">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>{t('bi.customers.title')}</CardTitle>
          <CardDescription>{t('bi.customers.subtitle')}</CardDescription>
        </div>
        <Link
          to={`/app/${shopId}/customers/khata-overview`}
          className="text-xs font-medium text-primary hover:underline"
        >
          {t('bi.customers.openKhata')}
        </Link>
      </CardHeader>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.customers.totalCustomers')}
          </p>
          <p className="mt-1 text-lg font-bold text-on-surface tabular-nums">
            {formatIndianNumber(customers.totalCustomers, locale)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.customers.activeCustomers')}
          </p>
          <p className="mt-1 text-lg font-bold text-on-surface tabular-nums">
            {formatIndianNumber(customers.activeCustomers, locale)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.customers.newInPeriod')}
          </p>
          <p className="mt-1 text-lg font-bold text-primary tabular-nums">
            {formatIndianNumber(customers.newCustomersInPeriod, locale)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[var(--radius-md)] border border-outline-variant p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.customers.outstandingBaaki')}
          </p>
          <p className="mt-1 font-mono text-base font-bold text-on-surface tabular-nums">
            {formatInrFromPaise(customers.grossOutstandingReceivablesMinor, locale)}
          </p>
          <p className="text-[11px] text-on-surface-variant">
            {t('bi.customers.customersWithDues', {
              count: customers.customersWithDuesCount,
            })}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-outline-variant p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.customers.overdueBaaki')}
          </p>
          <p className="mt-1 font-mono text-base font-bold text-error tabular-nums">
            {formatInrFromPaise(customers.overdueReceivablesMinor, locale)}
          </p>
          <p className="text-[11px] text-on-surface-variant">
            {t('bi.customers.customersOverdue', {
              count: customers.customersWithOverdueCount,
            })}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-outline-variant p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.customers.unallocatedJama')}
          </p>
          <p className="mt-1 font-mono text-base font-bold text-success tabular-nums">
            {formatInrFromPaise(customers.totalUnallocatedAdvanceMinor, locale)}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-on-surface">{t('bi.customers.agingTitle')}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {agingItems.map((bucket) => (
            <div
              key={bucket.label}
              className="rounded-[var(--radius-md)] bg-surface-container-low p-2 text-center"
            >
              <p className="text-[10px] font-medium text-on-surface-variant">{bucket.label}</p>
              <p className="mt-0.5 font-mono text-xs font-semibold text-on-surface tabular-nums">
                {formatInrFromPaise(bucket.value, locale, {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0,
                })}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-on-surface">{t('bi.customers.insightsTitle')}</p>
        {customers.insightsPreview.length === 0 ? (
          <p className="text-xs text-on-surface-variant">{t('bi.customers.noInsights')}</p>
        ) : (
          <ul className="divide-y divide-outline-variant/60 text-xs">
            {customers.insightsPreview.slice(0, 4).map((ins, idx) => (
              <li
                key={`${ins.customerId}-${ins.type}-${idx}`}
                className="flex items-start justify-between gap-2 py-2"
              >
                <div className="min-w-0">
                  <Link
                    to={`/app/${shopId}/customers/${ins.customerId}`}
                    className="font-medium text-on-surface hover:text-primary hover:underline"
                  >
                    {ins.customerName}
                  </Link>
                  <p className="text-[11px] text-on-surface-variant">{ins.summary}</p>
                </div>
                <Badge
                  variant={
                    ins.severity === 'CRITICAL'
                      ? 'error'
                      : ins.severity === 'WARNING'
                        ? 'warning'
                        : 'default'
                  }
                >
                  {formatInrFromPaise(ins.amountMinor, locale, {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 0,
                  })}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
