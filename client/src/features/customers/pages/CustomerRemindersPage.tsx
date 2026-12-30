import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { CustomerReminderCategory, EligibleReminderCustomerDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { SearchBar } from '../../../components/data/SearchBar';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Pagination } from '../../../components/ui/Pagination';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { formatDateIST } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';
import { listCustomerRemindersApi, listEligibleRemindersApi } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { ReminderHistoryList } from '../components/ReminderHistoryList';
import { WhatsAppDraftModal } from '../components/WhatsAppDraftModal';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

export function CustomerRemindersPage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = useCustomersBasePath();
  const { hasPermission } = useAuth();
  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');

  const [category, setCategory] = useState<CustomerReminderCategory>('OVERDUE_PAYMENT');
  const [asOfDate, setAsOfDate] = useState('');
  const [upcomingWindowDays, setUpcomingWindowDays] = useState('3');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [draftTarget, setDraftTarget] = useState<EligibleReminderCustomerDto | null>(null);
  const [historyCustomerId, setHistoryCustomerId] = useState<string>('');
  const [historyPage, setHistoryPage] = useState(1);
  const [toast, setToast] = useState<string | null>(null);

  const windowNum = Math.min(30, Math.max(0, Number(upcomingWindowDays) || 3));

  const eligibleQuery = useQuery({
    queryKey: [
      'customers',
      shopId,
      'reminders',
      'eligible',
      { category, asOfDate, upcomingWindowDays: windowNum, search, page },
    ],
    queryFn: () =>
      listEligibleRemindersApi(shopId, {
        category,
        asOfDate: asOfDate || undefined,
        upcomingWindowDays: windowNum,
        search,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId && canReadLedger),
  });

  const historyQuery = useQuery({
    queryKey: ['customers', shopId, 'reminders', historyCustomerId, { page: historyPage }],
    queryFn: () =>
      listCustomerRemindersApi(shopId, historyCustomerId, { page: historyPage, limit: 10 }),
    enabled: Boolean(shopId && canReadLedger && historyCustomerId),
  });

  const data = eligibleQuery.data;

  return (
    <CustomersAccessGuard permission="customers.ledger.read">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('remindersView.title')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('remindersView.subtitle')}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            leftIcon="refresh"
            loading={eligibleQuery.isFetching}
            onClick={() => void eligibleQuery.refetch()}
          >
            {t('actions.refresh')}
          </Button>
        </div>

        <CustomersSubNav />

        <Alert variant="warning">{t('remindersView.manualOnlyNotice')}</Alert>

        <Card className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="md:col-span-2">
            <SearchBar
              value={search}
              placeholder={t('placeholders.search')}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
            />
          </div>
          <Select
            label={t('remindersView.categoryLabel')}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as CustomerReminderCategory);
              setPage(1);
            }}
            options={[
              { value: 'OVERDUE_PAYMENT', label: t('remindersView.categories.OVERDUE_PAYMENT') },
              { value: 'UPCOMING_DUE', label: t('remindersView.categories.UPCOMING_DUE') },
            ]}
          />
          <Input
            label={t('overviewDashboard.asOfDateLabel')}
            type="date"
            value={asOfDate}
            onChange={(e) => {
              setAsOfDate(e.target.value);
              setPage(1);
            }}
          />
          {category === 'UPCOMING_DUE' && (
            <Input
              label={t('remindersView.upcomingWindowLabel')}
              type="number"
              min={0}
              max={30}
              value={upcomingWindowDays}
              onChange={(e) => {
                setUpcomingWindowDays(e.target.value);
                setPage(1);
              }}
            />
          )}
        </Card>

        {eligibleQuery.isLoading ? (
          <LoadingState />
        ) : eligibleQuery.isError ? (
          <ErrorState
            description={
              eligibleQuery.error instanceof Error
                ? eligibleQuery.error.message
                : t('errors.loadFailed')
            }
            onRetry={() => void eligibleQuery.refetch()}
          />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon="notifications_none"
            title={t('remindersView.emptyTitle')}
            description={t('remindersView.emptyDescription')}
          />
        ) : (
          <div className="space-y-3">
            {data.items.map((item) => (
              <Card key={item.customerId} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`${base}/${item.customerId}`}
                        className="font-semibold text-on-surface hover:text-primary"
                      >
                        {item.customerName}
                      </Link>
                      <Badge variant={item.maxDaysPastDue > 0 ? 'error' : 'warning'}>
                        {item.maxDaysPastDue > 0
                          ? t('aging.daysOverdue', { days: item.maxDaysPastDue })
                          : t('remindersView.categories.UPCOMING_DUE')}
                      </Badge>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-on-surface-variant">
                      {item.customerCode} • {item.phone} •{' '}
                      {formatDateIST(`${item.earliestDueDate}T00:00:00+05:30`, locale)}
                    </p>
                    <p className="mt-1 text-xs text-on-surface-variant">{item.explanation}</p>
                  </div>

                  <div className="text-right font-mono tabular-nums">
                    <p className="text-base font-semibold text-error">
                      {formatPaiseToRupees(item.eligibleOutstandingMinor, locale)}
                    </p>
                    <p className="text-[11px] text-primary">
                      {t('fields.unallocatedAdvance')}:{' '}
                      {formatPaiseToRupees(item.unallocatedAdvanceMinor, locale)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setHistoryCustomerId(item.customerId);
                      setHistoryPage(1);
                    }}
                  >
                    {t('remindersView.viewHistoryAction')}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon="chat"
                    onClick={() => setDraftTarget(item)}
                  >
                    {t('remindersView.prepareDraftAction')}
                  </Button>
                </div>
              </Card>
            ))}

            {data.totalPages > 1 && (
              <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
            )}
          </div>
        )}

        {historyCustomerId && (
          <ReminderHistoryList
            items={historyQuery.data?.items ?? []}
            isLoading={historyQuery.isLoading}
            isError={historyQuery.isError}
            errorMessage={
              historyQuery.error instanceof Error
                ? historyQuery.error.message
                : t('errors.loadFailed')
            }
            onRetry={() => void historyQuery.refetch()}
            page={historyQuery.data?.page ?? historyPage}
            totalPages={historyQuery.data?.totalPages ?? 1}
            onPageChange={setHistoryPage}
          />
        )}

        <WhatsAppDraftModal
          open={Boolean(draftTarget)}
          onClose={() => setDraftTarget(null)}
          shopId={shopId}
          customer={draftTarget}
          category={category}
          asOfDate={asOfDate || undefined}
          upcomingWindowDays={windowNum}
          onUpdated={(msg) => setToast(msg)}
        />

        {toast && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
            <Toast variant="success" message={toast} onDismiss={() => setToast(null)} />
          </div>
        )}
      </div>
    </CustomersAccessGuard>
  );
}
