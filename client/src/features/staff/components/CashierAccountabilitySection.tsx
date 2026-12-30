import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { CashierAccountabilityRowDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { BarChart } from '../../../components/charts/BarChart';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { StatCard } from '../../../components/data/StatCard';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatDateTimeIST, formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { downloadCsvText } from '../../../lib/money';
import { useAuth } from '../../auth/context/authContext';
import {
  exportCashierAccountabilityCsvApi,
  getCashierAccountabilitySummaryApi,
  getOperationalActivityApi,
  staffQueryKeys,
} from '../api/staffApi';
import {
  getPresetDateRange,
  validateAccountabilityRange,
  type AccountabilityPreset,
  type DateRangeValue,
} from '../utils/datePresets';
import { getRoleBadgeVariant } from '../utils/staffPermissions';
import { DateRangePresetBar } from './DateRangePresetBar';

interface CashierAccountabilitySectionProps {
  shopId: string;
}

export function CashierAccountabilitySection({ shopId }: CashierAccountabilitySectionProps) {
  const { t, i18n } = useTranslation('staff');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { hasPermission } = useAuth();
  const canReadReports = hasPermission(shopId, 'reports.read');
  const base = `/app/${shopId}/staff`;

  const [preset, setPreset] = useState<AccountabilityPreset>('last7');
  const [range, setRange] = useState<DateRangeValue>(() => getPresetDateRange('last7'));
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const rangeValid = validateAccountabilityRange(range) === null;

  const summaryQuery = useQuery({
    queryKey: staffQueryKeys.accountabilitySummary(shopId, range),
    queryFn: () => getCashierAccountabilitySummaryApi(shopId, range),
    enabled: Boolean(shopId) && canReadReports && rangeValid,
  });

  const activityQuery = useQuery({
    queryKey: staffQueryKeys.operationalActivity(shopId, {
      fromDate: range.fromDate,
      toDate: range.toDate,
      page: 1,
      limit: 8,
    }),
    queryFn: () =>
      getOperationalActivityApi(shopId, {
        fromDate: range.fromDate,
        toDate: range.toDate,
        page: 1,
        limit: 8,
      }),
    enabled: Boolean(shopId) && canReadReports && rangeValid,
  });

  if (!canReadReports) {
    return null;
  }

  const handleExport = async () => {
    if (!rangeValid || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const csv = await exportCashierAccountabilityCsvApi(shopId, range);
      downloadCsvText(`cashier-accountability-${range.fromDate}-to-${range.toDate}.csv`, csv);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : t('accountability.exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  const summary = summaryQuery.data;
  const totals = summary?.totals;
  const chartData = summary
    ? [
        {
          label: t('accountability.methods.CASH'),
          collected: totals!.payments.cashMinor,
          credit: 0,
        },
        {
          label: t('accountability.methods.UPI'),
          collected: totals!.payments.upiMinor,
          credit: 0,
        },
        {
          label: t('accountability.methods.CARD'),
          collected: totals!.payments.cardMinor,
          credit: 0,
        },
        {
          label: t('accountability.methods.CREDIT'),
          collected: 0,
          credit: totals!.payments.creditMinor,
        },
      ]
    : [];

  const columns: DataTableColumn<CashierAccountabilityRowDto>[] = [
    {
      key: 'actor',
      header: t('accountability.columns.cashier'),
      render: (row) => (
        <div className="space-y-0.5">
          {row.membershipId && !row.isUnattributed ? (
            <Link
              to={`${base}/${row.membershipId}`}
              className="font-medium text-on-surface hover:text-primary"
            >
              {row.displayName}
            </Link>
          ) : (
            <span className="font-medium text-on-surface">
              {row.isUnattributed ? t('accountability.unattributedLabel') : row.displayName}
            </span>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {row.role && (
              <Badge variant={getRoleBadgeVariant(row.role)} dot>
                {t(`roles.${row.role}`)}
              </Badge>
            )}
            {row.membershipStatus === 'REVOKED' && (
              <Badge variant="default" dot>
                {t('statuses.REVOKED')}
              </Badge>
            )}
            {row.isUnattributed && (
              <Badge variant="warning" dot>
                {t('accountability.unattributedBadge')}
              </Badge>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'sales',
      header: t('accountability.columns.completedSales'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-on-surface">
          {formatIndianNumber(row.sales.completedSalesCount, locale)}
        </span>
      ),
    },
    {
      key: 'collected',
      header: t('accountability.columns.collected'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-medium text-on-surface">
          {formatInrFromPaise(row.payments.collectedMinor, locale)}
        </span>
      ),
    },
    {
      key: 'credit',
      header: t('accountability.columns.credit'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-on-surface-variant">
          {formatInrFromPaise(row.payments.creditMinor, locale)}
        </span>
      ),
    },
    {
      key: 'returns',
      header: t('accountability.columns.returns'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-on-surface-variant">
          {formatIndianNumber(row.returnsAndRefunds.returnsCount, locale)}
        </span>
      ),
    },
  ];

  const hasAnyTransactions =
    summary !== undefined &&
    (summary.totals.sales.completedSalesCount > 0 ||
      summary.totals.sales.voidedSalesCount > 0 ||
      summary.totals.payments.collectedMinor > 0 ||
      summary.totals.payments.creditMinor > 0 ||
      summary.totals.payments.pendingMinor > 0 ||
      summary.totals.returnsAndRefunds.returnsCount > 0 ||
      summary.totals.returnsAndRefunds.refundsMinor > 0);

  return (
    <section className="space-y-4 border-t border-outline-variant pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-on-surface">
            {t('accountability.sectionTitle')}
          </h2>
          <p className="mt-0.5 text-xs text-on-surface-variant">
            {t('accountability.sectionSubtitle')}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          leftIcon="download"
          loading={exporting}
          disabled={!rangeValid}
          onClick={() => void handleExport()}
        >
          {t('accountability.exportCsv')}
        </Button>
      </div>

      <DateRangePresetBar
        preset={preset}
        range={range}
        onPresetChange={(nextPreset, nextRange) => {
          setPreset(nextPreset);
          setRange(nextRange);
        }}
        onCustomChange={setRange}
      />

      {exportError && <Alert variant="error">{exportError}</Alert>}

      {summaryQuery.isError ? (
        <ErrorState
          description={t('accountability.loadFailed')}
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label={t('accountability.metrics.completedSales')}
              value={totals ? formatIndianNumber(totals.sales.completedSalesCount, locale) : '—'}
              icon="receipt_long"
              loading={summaryQuery.isLoading}
              delta={
                totals && totals.sales.splitSalesCount > 0
                  ? t('accountability.metrics.splitSalesDelta', {
                      count: totals.sales.splitSalesCount,
                    })
                  : undefined
              }
            />
            <StatCard
              label={t('accountability.metrics.totalCollected')}
              value={totals ? formatInrFromPaise(totals.payments.collectedMinor, locale) : '—'}
              icon="payments"
              loading={summaryQuery.isLoading}
              delta={t('accountability.metrics.excludesCreditNote')}
            />
            <StatCard
              label={t('accountability.metrics.creditGenerated')}
              value={totals ? formatInrFromPaise(totals.payments.creditMinor, locale) : '—'}
              icon="account_balance_wallet"
              loading={summaryQuery.isLoading}
              delta={
                totals && totals.payments.pendingMinor > 0
                  ? t('accountability.metrics.pendingDelta', {
                      amount: formatInrFromPaise(totals.payments.pendingMinor, locale),
                    })
                  : undefined
              }
            />
            <StatCard
              label={t('accountability.metrics.returnsProcessed')}
              value={
                totals ? formatIndianNumber(totals.returnsAndRefunds.returnsCount, locale) : '—'
              }
              icon="assignment_return"
              loading={summaryQuery.isLoading}
              delta={
                totals
                  ? t('accountability.metrics.payoutDelta', {
                      amount: formatInrFromPaise(
                        totals.returnsAndRefunds.refundPayoutsMinor,
                        locale,
                      ),
                    })
                  : undefined
              }
            />
          </div>

          {summary?.hasUnattributedActivity && (
            <Alert variant="warning" title={t('accountability.unattributedTitle')}>
              {t('accountability.unattributedDescription')}
            </Alert>
          )}

          {summaryQuery.isLoading ? (
            <LoadingState variant="skeleton" rows={4} />
          ) : !hasAnyTransactions ? (
            <Card>
              <EmptyState
                icon="bar_chart"
                title={t('accountability.emptyTitle')}
                description={t('accountability.emptyDescription')}
              />
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
                <Card className="space-y-3 lg:col-span-3">
                  <CardHeader>
                    <div>
                      <CardTitle>{t('accountability.paymentChartTitle')}</CardTitle>
                      <CardDescription>{t('accountability.paymentChartSubtitle')}</CardDescription>
                    </div>
                  </CardHeader>
                  <BarChart
                    data={chartData}
                    xKey="label"
                    height={220}
                    series={[
                      {
                        dataKey: 'collected',
                        name: t('accountability.metrics.totalCollected'),
                        color: 'var(--color-primary)',
                      },
                      {
                        dataKey: 'credit',
                        name: t('accountability.metrics.creditGenerated'),
                        color: 'var(--brand-saffron)',
                      },
                    ]}
                    valueFormatter={(v) => formatInrFromPaise(Math.round(v), locale)}
                  />
                </Card>

                <Card className="space-y-3 lg:col-span-2">
                  <CardHeader>
                    <div>
                      <CardTitle>{t('accountability.refundBreakdownTitle')}</CardTitle>
                      <CardDescription>
                        {t('accountability.refundBreakdownSubtitle')}
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <dl className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-2">
                      <dt className="text-on-surface-variant">
                        {t('accountability.refunds.payouts')}
                      </dt>
                      <dd className="font-mono tabular-nums font-medium text-on-surface">
                        {formatInrFromPaise(totals!.returnsAndRefunds.refundPayoutsMinor, locale)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-2">
                      <dt className="text-on-surface-variant">
                        {t('accountability.refunds.khataAdjustments')}
                      </dt>
                      <dd className="font-mono tabular-nums font-medium text-on-surface">
                        {formatInrFromPaise(
                          totals!.returnsAndRefunds.khataAdjustmentsMinor,
                          locale,
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-2">
                      <dt className="text-on-surface-variant">
                        {t('accountability.refunds.customerAdvances')}
                      </dt>
                      <dd className="font-mono tabular-nums font-medium text-on-surface">
                        {formatInrFromPaise(
                          totals!.returnsAndRefunds.customerAdvancesMinor,
                          locale,
                        )}
                      </dd>
                    </div>
                    {totals!.returnsAndRefunds.pendingRefundsMinor > 0 && (
                      <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-2">
                        <dt className="text-on-surface-variant">
                          {t('accountability.refunds.pendingRefunds')}
                        </dt>
                        <dd className="font-mono tabular-nums font-medium text-warning">
                          {formatInrFromPaise(
                            totals!.returnsAndRefunds.pendingRefundsMinor,
                            locale,
                          )}
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <dt className="text-on-surface-variant">
                        {t('accountability.metrics.grossSales')}
                      </dt>
                      <dd className="font-mono tabular-nums font-semibold text-on-surface">
                        {formatInrFromPaise(totals!.sales.grossSalesMinor, locale)}
                      </dd>
                    </div>
                  </dl>
                </Card>
              </div>

              <Card className="space-y-3">
                <CardHeader>
                  <div>
                    <CardTitle>{t('accountability.comparisonTitle')}</CardTitle>
                    <CardDescription>{t('accountability.comparisonSubtitle')}</CardDescription>
                  </div>
                </CardHeader>
                <DataTable
                  columns={columns}
                  rows={summary!.cashiers}
                  rowKey={(r) => r.userId ?? 'UNATTRIBUTED'}
                  emptyTitle={t('accountability.emptyTitle')}
                  emptyDescription={t('accountability.emptyDescription')}
                />
              </Card>

              <Card className="space-y-3">
                <CardHeader>
                  <div>
                    <CardTitle>{t('accountability.recentActivityTitle')}</CardTitle>
                    <CardDescription>{t('accountability.recentActivitySubtitle')}</CardDescription>
                  </div>
                </CardHeader>
                {activityQuery.isLoading ? (
                  <LoadingState variant="skeleton" rows={3} />
                ) : activityQuery.isError ? (
                  <ErrorState
                    description={t('accountability.loadFailed')}
                    onRetry={() => void activityQuery.refetch()}
                  />
                ) : (activityQuery.data?.items ?? []).length === 0 ? (
                  <EmptyState icon="history" title={t('accountability.activityEmptyTitle')} />
                ) : (
                  <ul className="divide-y divide-outline-variant">
                    {activityQuery.data!.items.map((item) => (
                      <li
                        key={`${item.type}-${item.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={
                                item.isCredit || item.isNonCashAdjustment ? 'warning' : 'default'
                              }
                            >
                              {t(`accountability.activityTypes.${item.type}`)}
                            </Badge>
                            <span className="font-mono font-medium text-on-surface">
                              {item.referenceNumber}
                            </span>
                            {item.method && (
                              <span className="text-on-surface-variant">{item.method}</span>
                            )}
                          </div>
                          <p className="text-on-surface-variant">
                            {item.isUnattributed
                              ? t('accountability.unattributedLabel')
                              : item.actorName}{' '}
                            • {formatDateTimeIST(item.occurredAt, locale)}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-medium text-on-surface">
                          {formatInrFromPaise(item.amountMinor, locale)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          )}
        </>
      )}
    </section>
  );
}
