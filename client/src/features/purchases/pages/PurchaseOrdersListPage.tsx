import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise } from '../../../lib/format';
import { useAuth } from '../../auth/context/authContext';
import { listPurchaseOrdersApi } from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import { usePurchasesBasePath } from '../hooks/usePurchasesBasePath';
import { describePurchaseError } from '../utils/purchasesUtils';

function statusBadgeVariant(status: string) {
  if (status === 'RECEIVED') return 'success';
  if (status === 'CANCELLED') return 'error';
  if (status === 'PARTIALLY_RECEIVED') return 'accent';
  if (status === 'CONFIRMED') return 'primary';
  return 'default';
}

function PurchaseOrdersListContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = usePurchasesBasePath();
  const { hasPermission } = useAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const poQuery = useQuery({
    queryKey: ['purchases', 'orders', shopId, search, status, page],
    queryFn: () =>
      listPurchaseOrdersApi(shopId, {
        search: search.trim() || undefined,
        status: status || undefined,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId),
  });

  const data = poQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-on-surface">{t('po.listTitle')}</h1>
          <p className="text-sm text-on-surface-variant">{t('po.poBanner')}</p>
        </div>
        {hasPermission(shopId, 'purchases.manage') && (
          <Link to={`${base}/orders/new`}>
            <Button size="sm" leftIcon="add_shopping_cart">
              {t('overview.newPo')}
            </Button>
          </Link>
        )}
      </div>

      <PurchasesSubNav />

      <Card className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <Input
            label={t('common.search')}
            leadingIcon="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Select
          label={t('common.status')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          options={[
            { value: '', label: t('common.all') },
            { value: 'DRAFT', label: t('po.statuses.DRAFT') },
            { value: 'CONFIRMED', label: t('po.statuses.CONFIRMED') },
            { value: 'PARTIALLY_RECEIVED', label: t('po.statuses.PARTIALLY_RECEIVED') },
            { value: 'RECEIVED', label: t('po.statuses.RECEIVED') },
            { value: 'CLOSED', label: t('po.statuses.CLOSED') },
            { value: 'CANCELLED', label: t('po.statuses.CANCELLED') },
          ]}
        />
      </Card>

      {poQuery.isLoading ? (
        <LoadingState label={t('common.loading')} />
      ) : poQuery.isError ? (
        <ErrorState
          title={t('po.listTitle')}
          description={describePurchaseError(poQuery.error, t('common.noData'))}
          onRetry={() => poQuery.refetch()}
        />
      ) : !data || data.items.length === 0 ? (
        <EmptyState icon="receipt_long" title={t('po.noOrders')} description={t('po.poBanner')} />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="min-w-full divide-y divide-outline-variant text-sm">
            <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
              <tr>
                <th className="px-4 py-3">PO #</th>
                <th className="px-4 py-3">{t('common.supplier')}</th>
                <th className="px-4 py-3">{t('po.orderDate')}</th>
                <th className="px-4 py-3">{t('common.status')}</th>
                <th className="px-4 py-3 text-right">{t('po.grandTotal')}</th>
                <th className="px-4 py-3 text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {data.items.map((po) => (
                <tr key={po.id} className="hover:bg-surface-container-low/50">
                  <td className="px-4 py-3 font-mono font-medium">
                    <Link to={`${base}/orders/${po.id}`} className="text-primary hover:underline">
                      {po.poNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{po.supplierSnapshot.businessName}</td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {formatDateIST(po.orderDate, locale)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={statusBadgeVariant(po.status)}>
                      {t(`po.statuses.${po.status}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">
                    {formatInrFromPaise(po.grandTotalMinor, locale)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link to={`${base}/orders/${po.id}`}>
                      <Button variant="ghost" size="sm">
                        {t('common.view')}
                      </Button>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t border-outline-variant px-4 py-3 text-xs text-on-surface-variant">
            <span>{t('common.pageInfo', { page: data.page, totalPages: data.totalPages })}</span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                {t('common.previous')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                {t('common.next')}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

export function PurchaseOrdersListPage() {
  return (
    <PurchasesAccessGuard permission="purchases.read">
      <PurchaseOrdersListContent />
    </PurchasesAccessGuard>
  );
}
