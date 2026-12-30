import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { SafeStaffMembershipSummaryDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatDateTimeIST, formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { useAuth } from '../../auth/context/authContext';
import { getStaffMemberAccountabilityApi, staffQueryKeys } from '../api/staffApi';
import {
  getPresetDateRange,
  validateAccountabilityRange,
  type AccountabilityPreset,
  type DateRangeValue,
} from '../utils/datePresets';
import { DateRangePresetBar } from './DateRangePresetBar';

interface MemberOperationalReportCardProps {
  shopId: string;
  member: SafeStaffMembershipSummaryDto;
}

export function MemberOperationalReportCard({ shopId, member }: MemberOperationalReportCardProps) {
  const { t, i18n } = useTranslation('staff');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { hasPermission } = useAuth();
  const canReadReports = hasPermission(shopId, 'reports.read');

  const isCashier = member.role === 'CASHIER';
  const [expanded, setExpanded] = useState(isCashier);
  const [preset, setPreset] = useState<AccountabilityPreset>('last7');
  const [range, setRange] = useState<DateRangeValue>(() => getPresetDateRange('last7'));
  const [page, setPage] = useState(1);

  const rangeValid = validateAccountabilityRange(range) === null;

  const query = useQuery({
    queryKey: staffQueryKeys.memberAccountability(shopId, member.membershipId, {
      fromDate: range.fromDate,
      toDate: range.toDate,
      page,
      limit: 10,
    }),
    queryFn: () =>
      getStaffMemberAccountabilityApi(shopId, member.membershipId, {
        fromDate: range.fromDate,
        toDate: range.toDate,
        page,
        limit: 10,
      }),
    enabled: Boolean(shopId && member.membershipId) && canReadReports && expanded && rangeValid,
  });

  if (!canReadReports) {
    return null;
  }

  return (
    <Card className="space-y-4">
      <CardHeader>
        <div>
          <CardTitle>
            {isCashier
              ? t('accountability.memberTitleCashier')
              : t('accountability.memberTitleNonCashier')}
          </CardTitle>
          <CardDescription>
            {isCashier
              ? t('accountability.memberSubtitleCashier')
              : t('accountability.memberSubtitleNonCashier')}
          </CardDescription>
        </div>
        {!isCashier && (
          <Button variant="secondary" size="sm" onClick={() => setExpanded((prev) => !prev)}>
            {expanded
              ? t('accountability.hideMemberActivity')
              : t('accountability.showMemberActivity')}
          </Button>
        )}
      </CardHeader>

      {!isCashier && !expanded && (
        <Alert variant="info">{t('accountability.nonCashierNotice')}</Alert>
      )}

      {expanded && (
        <div className="space-y-4">
          <DateRangePresetBar
            preset={preset}
            range={range}
            onPresetChange={(nextPreset, nextRange) => {
              setPreset(nextPreset);
              setRange(nextRange);
              setPage(1);
            }}
            onCustomChange={(nextRange) => {
              setRange(nextRange);
              setPage(1);
            }}
          />

          {query.isLoading ? (
            <LoadingState variant="skeleton" rows={3} />
          ) : query.isError || !query.data ? (
            <ErrorState
              description={t('accountability.loadFailed')}
              onRetry={() => void query.refetch()}
            />
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <dt className="text-[11px] text-on-surface-variant">
                    {t('accountability.metrics.completedSales')}
                  </dt>
                  <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatIndianNumber(query.data.summary.sales.completedSalesCount, locale)}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <dt className="text-[11px] text-on-surface-variant">
                    {t('accountability.metrics.totalCollected')}
                  </dt>
                  <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatInrFromPaise(query.data.summary.payments.collectedMinor, locale)}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <dt className="text-[11px] text-on-surface-variant">
                    {t('accountability.metrics.creditGenerated')}
                  </dt>
                  <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatInrFromPaise(query.data.summary.payments.creditMinor, locale)}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <dt className="text-[11px] text-on-surface-variant">
                    {t('accountability.refunds.payouts')}
                  </dt>
                  <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatInrFromPaise(
                      query.data.summary.returnsAndRefunds.refundPayoutsMinor,
                      locale,
                    )}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <dt className="text-[11px] text-on-surface-variant">
                    {t('accountability.refunds.khataAdjustments')}
                  </dt>
                  <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatInrFromPaise(
                      query.data.summary.returnsAndRefunds.khataAdjustmentsMinor,
                      locale,
                    )}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <dt className="text-[11px] text-on-surface-variant">
                    {t('accountability.refunds.customerAdvances')}
                  </dt>
                  <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatInrFromPaise(
                      query.data.summary.returnsAndRefunds.customerAdvancesMinor,
                      locale,
                    )}
                  </dd>
                </div>
                {query.data.summary.returnsAndRefunds.pendingRefundsMinor > 0 && (
                  <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                    <dt className="text-[11px] text-on-surface-variant">
                      {t('accountability.refunds.pendingRefunds')}
                    </dt>
                    <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-warning">
                      {formatInrFromPaise(
                        query.data.summary.returnsAndRefunds.pendingRefundsMinor,
                        locale,
                      )}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="grid grid-cols-1 gap-3 border-t border-outline-variant pt-3 text-xs sm:grid-cols-4">
                <div>
                  <span className="text-on-surface-variant">
                    {t('accountability.methods.CASH')}:{' '}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-on-surface">
                    {formatInrFromPaise(query.data.summary.payments.cashMinor, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant">
                    {t('accountability.methods.UPI')}:{' '}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-on-surface">
                    {formatInrFromPaise(query.data.summary.payments.upiMinor, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant">
                    {t('accountability.methods.CARD')}:{' '}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-on-surface">
                    {formatInrFromPaise(query.data.summary.payments.cardMinor, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant">
                    {t('accountability.metrics.avgTransaction')}:{' '}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-on-surface">
                    {query.data.summary.sales.averageTransactionMinor !== null
                      ? formatInrFromPaise(query.data.summary.sales.averageTransactionMinor, locale)
                      : '—'}
                  </span>
                </div>
              </div>

              <div className="border-t border-outline-variant pt-3">
                <h3 className="mb-2 text-sm font-semibold text-on-surface">
                  {t('accountability.recentActivityTitle')}
                </h3>
                {query.data.activity.items.length === 0 ? (
                  <EmptyState icon="history" title={t('accountability.activityEmptyTitle')} />
                ) : (
                  <>
                    <ul className="divide-y divide-outline-variant">
                      {query.data.activity.items.map((item) => (
                        <li
                          key={`${item.type}-${item.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                        >
                          <div className="space-y-0.5">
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
                              {formatDateTimeIST(item.occurredAt, locale)}
                            </p>
                          </div>
                          <span className="font-mono tabular-nums font-medium text-on-surface">
                            {formatInrFromPaise(item.amountMinor, locale)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {query.data.activity.totalPages > 1 && (
                      <div className="mt-3 flex items-center justify-between text-xs">
                        <span className="text-on-surface-variant">
                          {t('accountability.paginationLabel', {
                            page: query.data.activity.page,
                            totalPages: query.data.activity.totalPages,
                          })}
                        </span>
                        <div className="flex gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                          >
                            {t('accountability.prevPage')}
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={page >= query.data.activity.totalPages}
                            onClick={() => setPage((p) => p + 1)}
                          >
                            {t('accountability.nextPage')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
