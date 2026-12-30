import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import type { CustomerDto } from '@dukaaniq/contracts';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { SearchBar } from '../../../components/data/SearchBar';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Pagination } from '../../../components/ui/Pagination';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { formatPaiseToRupees } from '../../../lib/money';
import { listCustomersApi } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

function statusBadgeVariant(status: CustomerDto['status']): 'success' | 'warning' | 'outline' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'ON_HOLD') return 'warning';
  return 'outline';
}

export function CustomersListPage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = useCustomersBasePath();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'customers.manage');

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [segment, setSegment] = useState('ALL');
  const [sort, setSort] = useState<'name' | 'createdAt' | 'highestBalance'>('name');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [hasDues, setHasDues] = useState(false);
  const [overdue, setOverdue] = useState(false);
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: [
      'customers',
      shopId,
      'list',
      { search, status, segment, sort, includeArchived, hasDues, overdue, page },
    ],
    queryFn: () =>
      listCustomersApi(shopId, {
        search,
        status,
        segment,
        sort,
        includeArchived,
        hasDues,
        overdue,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId),
  });

  const hasActiveFilters =
    Boolean(search.trim()) ||
    status !== 'ALL' ||
    segment !== 'ALL' ||
    includeArchived ||
    hasDues ||
    overdue;

  const clearFilters = () => {
    setSearch('');
    setStatus('ALL');
    setSegment('ALL');
    setSort('name');
    setIncludeArchived(false);
    setHasDues(false);
    setOverdue(false);
    setPage(1);
  };

  const columns: DataTableColumn<CustomerDto>[] = useMemo(
    () => [
      {
        key: 'name',
        header: t('fields.customer'),
        render: (row) => (
          <div className="min-w-[160px]">
            <Link
              to={`${base}/${row.id}`}
              className="font-semibold text-on-surface hover:text-primary"
            >
              {row.name}
            </Link>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
              <span className="font-mono">{row.customerCode}</span>
              <span>•</span>
              <span className="tabular-nums">{row.phone}</span>
            </div>
          </div>
        ),
      },
      {
        key: 'status',
        header: t('fields.status'),
        render: (row) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={statusBadgeVariant(row.status)}>{t(`status.${row.status}`)}</Badge>
            {row.isOverdue && <Badge variant="error">{t('status.overdue')}</Badge>}
          </div>
        ),
      },
      {
        key: 'credit',
        header: t('fields.creditStatus'),
        render: (row) => (
          <div className="space-y-0.5 text-xs">
            <Badge variant={row.creditEnabled ? 'success' : 'outline'}>
              {row.creditEnabled ? t('credit.enabled') : t('credit.disabled')}
            </Badge>
            <div className="font-mono text-on-surface-variant tabular-nums">
              {row.creditLimitMinor === null
                ? t('credit.limitNotConfigured')
                : formatPaiseToRupees(row.creditLimitMinor, locale)}
            </div>
          </div>
        ),
      },
      {
        key: 'outstanding',
        header: t('fields.grossOutstanding'),
        align: 'right',
        render: (row) => (
          <div className="text-right font-mono tabular-nums">
            <div className="font-semibold text-on-surface">
              {formatPaiseToRupees(row.grossOutstandingMinor, locale)}
            </div>
            <div className="text-[11px] text-on-surface-variant">
              {t('fields.availableShort')}: {formatPaiseToRupees(row.availableCreditMinor, locale)}
            </div>
          </div>
        ),
      },
      {
        key: 'actions',
        header: t('fields.actions'),
        align: 'right',
        render: (row) => (
          <div className="flex justify-end gap-2">
            <Link
              to={`${base}/${row.id}`}
              className="text-xs font-medium text-primary hover:underline"
            >
              {t('actions.view')}
            </Link>
            {canManage && row.status !== 'ARCHIVED' && (
              <Link
                to={`${base}/${row.id}/edit`}
                className="text-xs font-medium text-on-surface-variant hover:text-on-surface hover:underline"
              >
                {t('actions.edit')}
              </Link>
            )}
          </div>
        ),
      },
    ],
    [base, canManage, locale, t],
  );

  return (
    <CustomersAccessGuard permission="customers.read">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">{t('title')}</h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('directorySubtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon="refresh"
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {t('actions.refresh')}
            </Button>
            {canManage && (
              <Link to={`${base}/new`}>
                <Button variant="primary" size="sm" leftIcon="person_add">
                  {t('actions.addCustomer')}
                </Button>
              </Link>
            )}
          </div>
        </div>

        <CustomersSubNav />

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
              label={t('fields.status')}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: t('filters.allStatuses') },
                { value: 'ACTIVE', label: t('status.ACTIVE') },
                { value: 'ON_HOLD', label: t('status.ON_HOLD') },
                { value: 'ARCHIVED', label: t('status.ARCHIVED') },
              ]}
            />
            <Select
              label={t('fields.segment')}
              value={segment}
              onChange={(e) => {
                setSegment(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: t('filters.allSegments') },
                { value: 'REGULAR', label: t('segments.REGULAR') },
                { value: 'WHOLESALE', label: t('segments.WHOLESALE') },
                { value: 'PREMIUM', label: t('segments.PREMIUM') },
                { value: 'VIP', label: t('segments.VIP') },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <Checkbox
                label={t('filters.hasDues')}
                checked={hasDues}
                onChange={(e) => {
                  setHasDues(e.target.checked);
                  setPage(1);
                }}
              />
              <Checkbox
                label={t('filters.overdueOnly')}
                checked={overdue}
                onChange={(e) => {
                  setOverdue(e.target.checked);
                  setPage(1);
                }}
              />
              <Checkbox
                label={t('filters.includeArchived')}
                checked={includeArchived}
                onChange={(e) => {
                  setIncludeArchived(e.target.checked);
                  setPage(1);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                label={t('filters.sortBy')}
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as 'name' | 'createdAt' | 'highestBalance');
                  setPage(1);
                }}
                options={[
                  { value: 'name', label: t('sort.name') },
                  { value: 'highestBalance', label: t('sort.highestBalance') },
                  { value: 'createdAt', label: t('sort.createdAt') },
                ]}
              />
              {hasActiveFilters && (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  {t('actions.clearFilters')}
                </Button>
              )}
            </div>
          </div>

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
                rows={query.data?.items ?? []}
                rowKey={(r) => r.id}
                loading={query.isLoading}
                emptyTitle={hasActiveFilters ? t('empty.filtered') : t('empty.directory')}
                emptyDescription={
                  hasActiveFilters ? t('empty.filteredHint') : t('empty.directoryHint')
                }
              />
              {query.data && (
                <Pagination
                  page={query.data.page}
                  totalPages={query.data.totalPages}
                  onPageChange={setPage}
                />
              )}
            </>
          )}
        </Card>
      </div>
    </CustomersAccessGuard>
  );
}
