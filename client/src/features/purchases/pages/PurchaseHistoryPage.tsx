import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise } from '../../../lib/format';
import {
  exportSupplierDuesCsvApi,
  getPurchasesHistoryApi,
  listSuppliersApi,
} from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import { describePurchaseError } from '../utils/purchasesUtils';

function PurchaseHistoryContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const [supplierId, setSupplierId] = useState('');
  const [page, setPage] = useState(1);

  const suppliersQuery = useQuery({
    queryKey: ['purchases', 'suppliers', shopId, 'history'],
    queryFn: () => listSuppliersApi(shopId, { includeArchived: true, limit: 100 }),
    enabled: Boolean(shopId),
  });

  const historyQuery = useQuery({
    queryKey: ['purchases', 'history', shopId, supplierId, page],
    queryFn: () =>
      getPurchasesHistoryApi(shopId, {
        supplierId: supplierId || undefined,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId),
  });

  async function handleExport() {
    const csv = await exportSupplierDuesCsvApi(shopId);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'supplier-dues.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const data = historyQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-on-surface">{t('history.title')}</h1>
          <p className="text-sm text-on-surface-variant">{t('history.subtitle')}</p>
        </div>
        <Button variant="secondary" size="sm" leftIcon="download" onClick={handleExport}>
          {t('payment.exportDues')}
        </Button>
      </div>

      <PurchasesSubNav />

      <Card className="max-w-sm">
        <Select
          label={t('history.filterSupplier')}
          value={supplierId}
          onChange={(e) => {
            setSupplierId(e.target.value);
            setPage(1);
          }}
          options={[
            { value: '', label: t('common.all') },
            ...(suppliersQuery.data?.items ?? []).map((s) => ({
              value: s.id,
              label: s.isArchived
                ? `${s.businessName} (${t('supplier.statuses.ARCHIVED')})`
                : s.businessName,
            })),
          ]}
        />
      </Card>

      {historyQuery.isLoading ? (
        <LoadingState label={t('common.loading')} />
      ) : historyQuery.isError ? (
        <ErrorState
          title={t('history.title')}
          description={describePurchaseError(historyQuery.error, t('common.noData'))}
          onRetry={() => historyQuery.refetch()}
        />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon="history"
          title={t('history.noHistory')}
          description={t('history.subtitle')}
        />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="min-w-full divide-y divide-outline-variant text-sm">
            <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
              <tr>
                <th className="px-4 py-3">{t('history.type')}</th>
                <th className="px-4 py-3">{t('history.reference')}</th>
                <th className="px-4 py-3">{t('common.date')}</th>
                <th className="px-4 py-3">{t('common.status')}</th>
                <th className="px-4 py-3 text-right">{t('common.amount')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {data.items.map((item) => (
                <tr key={`${item.type}-${item.id}`}>
                  <td className="px-4 py-3">
                    <Badge variant="outline">{t(`history.types.${item.type}`)}</Badge>
                  </td>
                  <td className="px-4 py-3 font-mono font-medium">{item.ref}</td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {formatDateIST(item.date, locale)}
                  </td>
                  <td className="px-4 py-3 text-xs">{item.status}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">
                    {formatInrFromPaise(item.amountMinor, locale)}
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

export function PurchaseHistoryPage() {
  return (
    <PurchasesAccessGuard permission="purchases.read">
      <PurchaseHistoryContent />
    </PurchasesAccessGuard>
  );
}
