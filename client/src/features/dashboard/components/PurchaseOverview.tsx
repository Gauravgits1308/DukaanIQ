import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DashboardPurchasesOverviewDto } from '@dukaaniq/contracts';
import { BarChart } from '../../../components/charts/BarChart';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { formatShortChartDate } from '../utils/dashboardFormatters';

export interface PurchaseOverviewProps {
  shopId: string;
  purchases: DashboardPurchasesOverviewDto;
}

export function PurchaseOverview({ shopId, purchases }: PurchaseOverviewProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const chartData = useMemo(
    () =>
      purchases.dailyTrend.map((pt) => ({
        dateLabel: formatShortChartDate(pt.date),
        purchasesPaise: pt.totalPurchasesMinor,
      })),
    [purchases.dailyTrend],
  );

  return (
    <Card className="flex h-full flex-col gap-4">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>{t('bi.purchases.title')}</CardTitle>
          <CardDescription>{t('bi.purchases.subtitle')}</CardDescription>
        </div>
        <Link
          to={`/app/${shopId}/purchases`}
          className="text-xs font-medium text-primary hover:underline"
        >
          {t('bi.purchases.openPurchases')}
        </Link>
      </CardHeader>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.purchases.periodTotal')}
          </p>
          <p className="mt-1 font-mono text-lg font-bold text-on-surface tabular-nums">
            {formatInrFromPaise(purchases.periodPurchasesMinor, locale)}
          </p>
          <p className="text-[11px] text-on-surface-variant">
            {t('bi.purchases.periodInvoices', { count: purchases.periodInvoiceCount })}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.purchases.outstandingDues')}
          </p>
          <p className="mt-1 font-mono text-lg font-bold text-on-surface tabular-nums">
            {formatInrFromPaise(purchases.outstandingDuesMinor, locale)}
          </p>
          <p className="text-[11px] text-on-surface-variant">
            {t('bi.purchases.fyTotal', { fy: purchases.financialYear })}:{' '}
            {formatInrFromPaise(purchases.fyTotalPurchasesMinor, locale)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Badge variant={purchases.overdueInvoiceCount > 0 ? 'warning' : 'default'}>
          {t('bi.purchases.overdueInvoices')}:{' '}
          {formatIndianNumber(purchases.overdueInvoiceCount, locale)}
        </Badge>
        <Badge variant="default">
          {t('bi.purchases.pendingPos')}: {formatIndianNumber(purchases.pendingPoCount, locale)}
        </Badge>
        <Badge variant="default">
          {t('bi.purchases.awaitingDelivery')}:{' '}
          {formatIndianNumber(purchases.awaitingDeliveryCount, locale)}
        </Badge>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-on-surface">{t('bi.purchases.trendTitle')}</p>
        {chartData.length === 0 ? (
          <p className="text-xs text-on-surface-variant">{t('bi.purchases.trendEmpty')}</p>
        ) : (
          <BarChart
            data={chartData}
            xKey="dateLabel"
            height={170}
            series={[
              {
                dataKey: 'purchasesPaise',
                name: t('bi.purchases.periodTotal'),
                color: 'var(--color-primary)',
              },
            ]}
            valueFormatter={(val) => formatInrFromPaise(Math.round(val), locale)}
          />
        )}
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-on-surface">{t('bi.purchases.topSuppliers')}</p>
        {purchases.topSuppliers.length === 0 ? (
          <p className="text-xs text-on-surface-variant">{t('bi.purchases.noSuppliers')}</p>
        ) : (
          <ul className="divide-y divide-outline-variant/60 text-xs">
            {purchases.topSuppliers.slice(0, 5).map((sup) => (
              <li key={sup.supplierId} className="flex items-center justify-between gap-2 py-1.5">
                <Link
                  to={`/app/${shopId}/purchases/suppliers/${sup.supplierId}/ledger`}
                  className="truncate font-medium text-on-surface hover:text-primary hover:underline"
                >
                  {sup.businessName}
                </Link>
                <span className="font-mono text-on-surface-variant tabular-nums">
                  {formatInrFromPaise(sup.totalPurchasesMinor, locale)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
