import { useTranslation } from 'react-i18next';
import type { DashboardSalesOverviewDto, MetricComparisonDto } from '@dukaaniq/contracts';
import { StatCard } from '../../../components/data/StatCard';
import type { Locale } from '../../../config/env';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import {
  formatDateOnlyIST,
  formatNullableInr,
  formatNullablePercent,
  getDeltaTone,
} from '../utils/dashboardFormatters';

export interface SalesOverviewProps {
  sales: DashboardSalesOverviewDto;
}

export function SalesOverview({ sales }: SalesOverviewProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const formatComparison = (
    comp: MetricComparisonDto,
    formatter: (v: number) => string,
  ): { delta: string; tone: 'positive' | 'negative' | 'neutral' } => {
    if (comp.percentDiff === null) {
      return {
        delta: `${formatter(comp.previous)} · ${t('bi.comparison.unavailable')}`,
        tone: 'neutral',
      };
    }
    const sign = comp.percentDiff > 0 ? '+' : '';
    return {
      delta: t('bi.comparison.diffLabel', {
        prev: formatter(comp.previous),
        diff: `${sign}${formatNullablePercent(comp.percentDiff, locale)}`,
      }),
      tone: getDeltaTone(comp.absoluteDiff),
    };
  };

  const grossCmp = formatComparison(sales.previousPeriodComparison.grossSalesMinor, (v) =>
    formatInrFromPaise(v, locale),
  );
  const netCmp = formatComparison(sales.previousPeriodComparison.netSalesMinor, (v) =>
    formatInrFromPaise(v, locale),
  );
  const countCmp = formatComparison(sales.previousPeriodComparison.completedSalesCount, (v) =>
    formatIndianNumber(v, locale),
  );
  const collectedCmp = formatComparison(sales.previousPeriodComparison.collectedMinor, (v) =>
    formatInrFromPaise(v, locale),
  );
  const creditCmp = formatComparison(sales.previousPeriodComparison.creditMinor, (v) =>
    formatInrFromPaise(v, locale),
  );

  return (
    <section className="space-y-3" aria-labelledby="dashboard-sales-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="dashboard-sales-heading" className="text-base font-semibold text-on-surface">
            {t('bi.sales.title')}
          </h2>
          <p className="text-xs text-on-surface-variant">{t('bi.sales.subtitle')}</p>
        </div>
        <span className="text-xs text-on-surface-variant">
          {t('bi.comparison.vsPrevious', {
            from: formatDateOnlyIST(sales.previousPeriod.fromDate, locale),
            to: formatDateOnlyIST(sales.previousPeriod.toDate, locale),
          })}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('bi.sales.grossSales')}
          value={formatInrFromPaise(sales.grossSalesMinor, locale)}
          delta={grossCmp.delta}
          deltaTone={grossCmp.tone}
          icon="receipt_long"
        />
        <StatCard
          label={t('bi.sales.netSales')}
          value={formatInrFromPaise(sales.netSalesMinor, locale)}
          delta={netCmp.delta}
          deltaTone={netCmp.tone}
          icon="trending_up"
        />
        <StatCard
          label={t('bi.sales.collected')}
          value={formatInrFromPaise(sales.collectedMinor, locale)}
          delta={collectedCmp.delta}
          deltaTone={collectedCmp.tone}
          icon="payments"
        />
        <StatCard
          label={t('bi.sales.credit')}
          value={formatInrFromPaise(sales.creditMinor, locale)}
          delta={creditCmp.delta}
          deltaTone="neutral"
          icon="account_balance_wallet"
        />
        <StatCard
          label={t('bi.sales.returnedSales')}
          value={formatInrFromPaise(sales.returnedSalesMinor, locale)}
          icon="assignment_return"
        />
        <StatCard
          label={t('bi.sales.completedSales')}
          value={formatIndianNumber(sales.completedSalesCount, locale)}
          delta={countCmp.delta}
          deltaTone={countCmp.tone}
          icon="receipt"
        />
        <StatCard
          label={t('bi.sales.avgTransaction')}
          value={formatNullableInr(sales.averageTransactionMinor, locale)}
          icon="analytics"
        />
        <StatCard
          label={t('bi.sales.pending')}
          value={formatInrFromPaise(sales.pendingMinor, locale)}
          icon="schedule"
        />
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-on-surface-variant">
        <span>
          {t('bi.sales.refundBreakdown', {
            payouts: formatInrFromPaise(sales.refundPayoutsMinor, locale),
            khata: formatInrFromPaise(sales.khataAdjustmentsMinor, locale),
            adv: formatInrFromPaise(sales.customerAdvancesMinor, locale),
          })}
        </span>
        {sales.voidedSalesCount > 0 && (
          <span>{t('bi.sales.voidedNote', { count: sales.voidedSalesCount })}</span>
        )}
      </div>
    </section>
  );
}
