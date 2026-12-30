import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { CustomerAgingReportRowDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { SearchBar } from '../../../components/data/SearchBar';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Pagination } from '../../../components/ui/Pagination';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { formatDateIST } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';
import { getCustomerAgingReportApi, type CustomerAgingBucketFilter } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { ReceivableAgingChart } from '../components/ReceivableAgingChart';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

export function ReceivableAgingPage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = useCustomersBasePath();
  const { hasPermission } = useAuth();
  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');

  const [asOfDate, setAsOfDate] = useState('');
  const [search, setSearch] = useState('');
  const [bucket, setBucket] = useState<CustomerAgingBucketFilter>('ALL');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['customers', shopId, 'aging', { asOfDate, search, bucket, overdueOnly, page }],
    queryFn: () =>
      getCustomerAgingReportApi(shopId, {
        asOfDate: asOfDate || undefined,
        search,
        bucket,
        overdueOnly,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId && canReadLedger),
  });

  const columns: DataTableColumn<CustomerAgingReportRowDto>[] = useMemo(
    () => [
      {
        key: 'customer',
        header: t('fields.customer'),
        render: (row) => (
          <div className="min-w-[160px]">
            <Link
              to={`${base}/${row.customerId}`}
              className="font-semibold text-on-surface hover:text-primary"
            >
              {row.customerName}
            </Link>
            <p className="mt-0.5 font-mono text-xs text-on-surface-variant">
              {row.customerCode} • {row.phone}
            </p>
          </div>
        ),
      },
      {
        key: 'dueDate',
        header: t('aging.columns.dueDate'),
        render: (row) => (
          <div className="text-xs">
            <p className="font-mono text-on-surface tabular-nums">
              {formatDateIST(`${row.oldestDueDate}T00:00:00+05:30`, locale)}
            </p>
            <p className="mt-0.5">
              {row.maxDaysPastDue > 0 ? (
                <Badge variant="error">
                  {t('aging.daysOverdue', { days: row.maxDaysPastDue })}
                </Badge>
              ) : (
                <Badge variant="success">{t('aging.buckets.NOT_DUE')}</Badge>
              )}
            </p>
          </div>
        ),
      },
      {
        key: 'grossOutstanding',
        header: t('fields.grossOutstanding'),
        align: 'right',
        render: (row) => (
          <div className="text-right font-mono tabular-nums">
            <p className="font-semibold text-on-surface">
              {formatPaiseToRupees(row.totalOutstandingMinor, locale)}
            </p>
            <p className="text-[11px] text-error">
              {t('aging.overdueShort')}: {formatPaiseToRupees(row.overdueOutstandingMinor, locale)}
            </p>
          </div>
        ),
      },
      {
        key: 'advance',
        header: t('fields.unallocatedAdvance'),
        align: 'right',
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-primary">
            {formatPaiseToRupees(row.unallocatedAdvanceMinor, locale)}
          </span>
        ),
      },
      {
        key: 'actions',
        header: t('fields.actions'),
        align: 'right',
        render: (row) => (
          <div className="flex justify-end gap-2 text-xs">
            <Link
              to={`${base}/${row.customerId}/ledger`}
              className="font-medium text-primary hover:underline"
            >
              {t('actions.viewLedger')}
            </Link>
          </div>
        ),
      },
    ],
    [base, locale, t],
  );

  const data = query.data;
  const hasFilters = Boolean(asOfDate || search.trim() || bucket !== 'ALL' || overdueOnly);

  return (
    <CustomersAccessGuard permission="customers.ledger.read">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('aging.title')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('aging.subtitle')}</p>
          </div>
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

        <CustomersSubNav />

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {(
                [
                  ['NOT_DUE', data.totals.notDueMinor, data.totals.notDueCount],
                  ['1_30', data.totals.days1To30Minor, data.totals.days1To30Count],
                  ['31_60', data.totals.days31To60Minor, data.totals.days31To60Count],
                  ['61_90', data.totals.days61To90Minor, data.totals.days61To90Count],
                  ['90_PLUS', data.totals.days90PlusMinor, data.totals.days90PlusCount],
                ] as const
              ).map(([key, amount, count]) => (
                <Card key={key} className="space-y-1 p-4">
                  <p className="text-xs text-on-surface-variant">{t(`aging.buckets.${key}`)}</p>
                  <p className="font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatPaiseToRupees(amount, locale)}
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    {t('aging.billsCount', { count })}
                  </p>
                </Card>
              ))}
            </div>
            <ReceivableAgingChart buckets={data.totals} />
          </>
        )}

        <Card className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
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
              label={t('aging.bucketFilterLabel')}
              value={bucket}
              onChange={(e) => {
                setBucket(e.target.value as CustomerAgingBucketFilter);
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: t('aging.allBuckets') },
                { value: 'NOT_DUE', label: t('aging.buckets.NOT_DUE') },
                { value: '1_30', label: t('aging.buckets.1_30') },
                { value: '31_60', label: t('aging.buckets.31_60') },
                { value: '61_90', label: t('aging.buckets.61_90') },
                { value: '90_PLUS', label: t('aging.buckets.90_PLUS') },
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
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Checkbox
              label={t('filters.overdueOnly')}
              checked={overdueOnly}
              onChange={(e) => {
                setOverdueOnly(e.target.checked);
                setPage(1);
              }}
            />
            {hasFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAsOfDate('');
                  setSearch('');
                  setBucket('ALL');
                  setOverdueOnly(false);
                  setPage(1);
                }}
              >
                {t('actions.clearFilters')}
              </Button>
            )}
          </div>
        </Card>

        {query.isError ? (
          <ErrorState
            description={
              query.error instanceof Error ? query.error.message : t('errors.loadFailed')
            }
            onRetry={() => void query.refetch()}
          />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(r) => r.customerId}
              loading={query.isLoading}
              emptyTitle={t('aging.emptyTitle')}
              emptyDescription={t('aging.emptyDescription')}
            />
            {data && (
              <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
            )}
          </>
        )}
      </div>
    </CustomersAccessGuard>
  );
}
