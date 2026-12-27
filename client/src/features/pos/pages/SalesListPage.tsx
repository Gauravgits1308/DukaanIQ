import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import type { SaleDto } from '@dukaaniq/contracts';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { FilterBar } from '../../../components/data/FilterBar';
import { SearchBar } from '../../../components/data/SearchBar';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Pagination } from '../../../components/ui/Pagination';
import { useAuth } from '../../auth/context/authContext';
import { formatDateTimeIST, formatInrFromPaise } from '../../../lib/format';
import { listSalesApi } from '../api/posApi';
import { PosSubNav } from '../components/PosSubNav';
import { usePosPanelPrefix } from '../hooks/usePosBasePath';

function paymentStatusBadgeVariant(status: SaleDto['paymentStatus']) {
  if (status === 'PAID') return 'success' as const;
  if (status === 'PAID_MANUAL_REF') return 'warning' as const;
  if (status === 'REFUNDED' || status === 'PARTIALLY_REFUNDED') return 'outline' as const;
  return 'error' as const;
}

export function SalesListPage() {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const prefix = usePosPanelPrefix();
  const { getMembershipForShop, hasPermission } = useAuth();
  const membership = getMembershipForShop(shopId);
  const isCashier = membership?.role === 'CASHIER';
  const canReturn = hasPermission(shopId, 'pos.returns.create');

  const [search, setSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('ALL');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['pos', shopId, 'sales', { search, paymentMethod, page }],
    queryFn: () =>
      listSalesApi(shopId, {
        search: search.trim() || undefined,
        paymentMethod: paymentMethod === 'ALL' ? undefined : paymentMethod,
        page,
        limit: 15,
      }),
    enabled: Boolean(shopId),
  });

  const columns: DataTableColumn<SaleDto>[] = useMemo(
    () => [
      {
        key: 'invoice',
        header: t('labels.invoiceAndTime'),
        render: (row) => (
          <div>
            <Link
              to={`${prefix}/sales/${row.id}`}
              className="font-mono font-semibold text-on-surface hover:text-primary"
            >
              {row.invoiceNumber}
            </Link>
            <p className="text-[11px] text-on-surface-variant">
              {formatDateTimeIST(row.completedAt, locale)}
            </p>
          </div>
        ),
      },
      {
        key: 'customer',
        header: t('labels.customer'),
        render: (row) => <span className="text-xs">{row.customerSnapshot.name}</span>,
      },
      {
        key: 'cashier',
        header: t('labels.cashier'),
        render: (row) => <span className="text-xs text-on-surface-variant">{row.cashierName}</span>,
      },
      {
        key: 'method',
        header: t('labels.method'),
        render: (row) => <Badge variant="outline">{t(`methods.${row.paymentSummary}`)}</Badge>,
      },
      {
        key: 'paymentStatus',
        header: t('labels.paymentStatus'),
        render: (row) => (
          <Badge variant={paymentStatusBadgeVariant(row.paymentStatus)}>
            {t(`paymentStatuses.${row.paymentStatus}`)}
          </Badge>
        ),
      },
      {
        key: 'amount',
        header: t('labels.amount'),
        align: 'right',
        render: (row) => (
          <span className="font-mono font-semibold tabular-nums">
            {formatInrFromPaise(row.grandTotalMinor, locale)}
          </span>
        ),
      },
      {
        key: 'actions',
        header: t('labels.actions'),
        align: 'right',
        render: (row) => (
          <div className="inline-flex items-center gap-1">
            <Link to={`${prefix}/sales/${row.id}`}>
              <Button variant="ghost" size="sm">
                {t('actions.view')}
              </Button>
            </Link>
            <Link to={`${prefix}/sales/${row.id}/receipt`}>
              <Button variant="ghost" size="sm">
                {t('actions.print')}
              </Button>
            </Link>
            {canReturn && row.status !== 'VOIDED' && row.status !== 'RETURNED' && (
              <Link to={`${prefix}/returns?saleId=${row.id}`}>
                <Button variant="ghost" size="sm" className="text-error">
                  {t('actions.return')}
                </Button>
              </Link>
            )}
          </div>
        ),
      },
    ],
    [canReturn, locale, prefix, t],
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
          {t('sales.title')}
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant">{t('sales.subtitle')}</p>
      </div>

      <PosSubNav />

      {isCashier && <Alert variant="info">{t('sales.cashierScopeNotice')}</Alert>}

      <Card className="space-y-4">
        <SearchBar
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder={t('placeholders.searchSales')}
        />

        <FilterBar
          value={paymentMethod}
          onChange={(val) => {
            setPaymentMethod(val);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: t('filters.allMethods') },
            { value: 'CASH', label: t('methods.CASH') },
            { value: 'UPI', label: t('methods.UPI') },
            { value: 'CARD', label: t('methods.CARD') },
            { value: 'SPLIT', label: t('methods.SPLIT') },
          ]}
        />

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
              emptyTitle={t('empty.sales')}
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
  );
}
