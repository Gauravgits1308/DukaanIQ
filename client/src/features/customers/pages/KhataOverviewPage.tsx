import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import { StatCard } from '../../../components/data/StatCard';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { useAuth } from '../../auth/context/authContext';
import { formatPaiseToRupees } from '../../../lib/money';
import { getCustomerOverviewReportApi } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { ReceivableAgingChart } from '../components/ReceivableAgingChart';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

export function KhataOverviewPage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = useCustomersBasePath();
  const { hasPermission } = useAuth();

  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');
  const canCollect = hasPermission(shopId, 'customers.payments.collect');
  const canManualUdhaar = hasPermission(shopId, 'customers.udhaar.manual');

  const [asOfDate, setAsOfDate] = useState('');

  const query = useQuery({
    queryKey: ['customers', shopId, 'overview-report', { asOfDate }],
    queryFn: () => getCustomerOverviewReportApi(shopId, { asOfDate: asOfDate || undefined }),
    enabled: Boolean(shopId && canReadLedger),
  });

  const data = query.data;

  return (
    <CustomersAccessGuard permission="customers.ledger.read">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('overviewDashboard.title')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              {t('overviewDashboard.subtitle')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCollect && (
              <Link to={`${base}/collect`}>
                <Button variant="primary" size="sm" leftIcon="payments">
                  {t('actions.collectPayment')}
                </Button>
              </Link>
            )}
            {canManualUdhaar && (
              <Link to={`${base}/record-credit`}>
                <Button variant="secondary" size="sm" leftIcon="receipt_long">
                  {t('actions.recordUdhaar')}
                </Button>
              </Link>
            )}
            <Button
              variant="secondary"
              size="sm"
              leftIcon="refresh"
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {t('actions.refresh')}
            </Button>
          </div>
        </div>

        <CustomersSubNav />

        <Card className="flex flex-wrap items-end gap-3">
          <div className="w-56">
            <Input
              label={t('overviewDashboard.asOfDateLabel')}
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
            />
          </div>
          {asOfDate && (
            <Button variant="ghost" size="sm" onClick={() => setAsOfDate('')}>
              {t('actions.clearFilters')}
            </Button>
          )}
          <p className="text-xs text-on-surface-variant">{t('overviewDashboard.readOnlyNote')}</p>
        </Card>

        {query.isLoading ? (
          <LoadingState />
        ) : query.isError || !data ? (
          <ErrorState
            description={
              query.error instanceof Error ? query.error.message : t('errors.loadFailed')
            }
            onRetry={() => void query.refetch()}
          />
        ) : (
          <div className="space-y-5">
            <Alert variant="info">{t('overviewDashboard.advanceSeparationNotice')}</Alert>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label={t('overviewDashboard.grossOutstanding')}
                value={formatPaiseToRupees(data.totalGrossOutstandingMinor, locale)}
                icon="account_balance_wallet"
                delta={t('overviewDashboard.customersWithDuesHelper', {
                  count: data.customersWithDuesCount,
                })}
              />
              <StatCard
                label={t('overviewDashboard.overdueReceivables')}
                value={formatPaiseToRupees(data.totalOverdueMinor, locale)}
                icon="warning"
                delta={t('overviewDashboard.overdueAccountsHelper', {
                  count: data.customersWithOverdueCount,
                })}
                deltaTone={data.customersWithOverdueCount > 0 ? 'negative' : 'neutral'}
              />
              <StatCard
                label={t('overviewDashboard.unallocatedAdvances')}
                value={formatPaiseToRupees(data.totalUnallocatedAdvanceMinor, locale)}
                icon="savings"
                delta={t('overviewDashboard.advanceAccountsHelper', {
                  count: data.customersWithAdvancesCount,
                })}
                deltaTone="positive"
              />
              <StatCard
                label={t('overviewDashboard.notDueReceivables')}
                value={formatPaiseToRupees(data.totalNotDueMinor, locale)}
                icon="schedule"
                delta={t('overviewDashboard.openBillsHelper', {
                  count: data.totalOpenReceivablesCount,
                })}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label={t('overviewDashboard.totalCustomers')}
                value={String(data.totalCustomers)}
                icon="groups"
                delta={t('overviewDashboard.customerBreakdownHelper', {
                  active: data.activeCustomers,
                  onHold: data.onHoldCustomers,
                  archived: data.archivedCustomers,
                })}
              />
              <StatCard
                label={t('overviewDashboard.creditEnabledCustomers')}
                value={String(data.creditEnabledCustomersCount)}
                icon="credit_score"
              />
              <StatCard
                label={t('overviewDashboard.exceedingLimitCustomers')}
                value={String(data.customersExceedingCreditLimitCount)}
                icon="gpp_maybe"
              />
              <StatCard
                label={t('overviewDashboard.blockedOverdueCustomers')}
                value={String(data.customersBlockedDueToOverdueCount)}
                icon="block"
              />
            </div>

            <ReceivableAgingChart buckets={data.buckets} />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card className="space-y-2">
                <CardHeader>
                  <CardTitle>{t('tabs.aging')}</CardTitle>
                </CardHeader>
                <p className="text-xs text-on-surface-variant">
                  {t('overviewDashboard.agingCardDesc')}
                </p>
                <Link
                  to={`${base}/aging`}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {t('overviewDashboard.openAging')}
                </Link>
              </Card>
              <Card className="space-y-2">
                <CardHeader>
                  <CardTitle>{t('tabs.insights')}</CardTitle>
                </CardHeader>
                <p className="text-xs text-on-surface-variant">
                  {t('overviewDashboard.insightsCardDesc')}
                </p>
                <Link
                  to={`${base}/insights`}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {t('overviewDashboard.openInsights')}
                </Link>
              </Card>
              <Card className="space-y-2">
                <CardHeader>
                  <CardTitle>{t('tabs.reminders')}</CardTitle>
                </CardHeader>
                <p className="text-xs text-on-surface-variant">
                  {t('overviewDashboard.remindersCardDesc')}
                </p>
                <Link
                  to={`${base}/reminders`}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {t('overviewDashboard.openReminders')}
                </Link>
              </Card>
            </div>
          </div>
        )}
      </div>
    </CustomersAccessGuard>
  );
}
