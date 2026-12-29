import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { StatCard } from '../../../components/data/StatCard';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise } from '../../../lib/format';
import { getSupplierApi, getSupplierLedgerApi } from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import { usePurchasesBasePath } from '../hooks/usePurchasesBasePath';
import { describePurchaseError } from '../utils/purchasesUtils';

function SupplierLedgerContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '', supplierId = '' } = useParams<{ shopId: string; supplierId: string }>();
  const base = usePurchasesBasePath();
  const [page, setPage] = useState(1);

  const supplierQuery = useQuery({
    queryKey: ['purchases', 'supplier', shopId, supplierId],
    queryFn: () => getSupplierApi(shopId, supplierId),
    enabled: Boolean(shopId && supplierId),
  });

  const ledgerQuery = useQuery({
    queryKey: ['purchases', 'supplierLedger', shopId, supplierId, page],
    queryFn: () => getSupplierLedgerApi(shopId, supplierId, { page, limit: 25 }),
    enabled: Boolean(shopId && supplierId),
  });

  const supplier = supplierQuery.data;
  const ledger = ledgerQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link to={`${base}/suppliers`} className="text-xs text-primary hover:underline">
            ← {t('supplier.directoryTitle')}
          </Link>
          <h1 className="text-xl font-semibold text-on-surface">
            {supplier?.businessName ?? t('supplier.ledgerTitle')}
          </h1>
          <p className="text-sm text-on-surface-variant">
            {supplier ? `${supplier.contactPerson} · ${supplier.phone}` : t('supplier.ledgerTitle')}
          </p>
        </div>
        <Link to={`${base}/payments?supplierId=${encodeURIComponent(supplierId)}`}>
          <Button size="sm" leftIcon="payments">
            {t('overview.recordPayment')}
          </Button>
        </Link>
      </div>

      <PurchasesSubNav />

      {supplierQuery.isError || ledgerQuery.isError ? (
        <ErrorState
          title={t('supplier.ledgerTitle')}
          description={describePurchaseError(
            supplierQuery.error ?? ledgerQuery.error,
            t('common.noData'),
          )}
          onRetry={() => {
            supplierQuery.refetch();
            ledgerQuery.refetch();
          }}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label={t('supplier.outstanding')}
              value={ledger ? formatInrFromPaise(ledger.outstandingMinor, locale) : '—'}
              icon="account_balance_wallet"
              loading={ledgerQuery.isLoading}
            />
            <StatCard
              label={t('supplier.advance')}
              value={ledger ? formatInrFromPaise(ledger.unallocatedAdvanceMinor, locale) : '—'}
              icon="savings"
              loading={ledgerQuery.isLoading}
            />
            <StatCard
              label={t('supplier.totalPurchases')}
              value={supplier ? formatInrFromPaise(supplier.totalPurchasesMinor, locale) : '—'}
              icon="shopping_cart"
              loading={supplierQuery.isLoading}
            />
          </div>

          {ledgerQuery.isLoading ? (
            <LoadingState label={t('common.loading')} />
          ) : !ledger || ledger.items.length === 0 ? (
            <EmptyState
              icon="receipt_long"
              title={t('supplier.noLedgerEntries')}
              description={t('supplier.ledgerTitle')}
            />
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="min-w-full divide-y divide-outline-variant text-sm">
                <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
                  <tr>
                    <th className="px-4 py-3">{t('common.date')}</th>
                    <th className="px-4 py-3">{t('supplier.entryType')}</th>
                    <th className="px-4 py-3">{t('supplier.sourceRef')}</th>
                    <th className="px-4 py-3">{t('supplier.direction')}</th>
                    <th className="px-4 py-3 text-right">{t('supplier.signedAmount')}</th>
                    <th className="px-4 py-3 text-right">{t('supplier.runningBalance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/60">
                  {ledger.items.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-4 py-3 font-mono text-xs">
                        {formatDateIST(entry.entryDate, locale)}
                      </td>
                      <td className="px-4 py-3 font-medium">{entry.entryType}</td>
                      <td className="px-4 py-3 font-mono text-xs">{entry.sourceDocRef}</td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={entry.direction === 'CREDIT_PAYABLE' ? 'warning' : 'success'}
                        >
                          {entry.direction}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        {formatInrFromPaise(entry.signedAmountMinor, locale)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">
                        {formatInrFromPaise(entry.runningBalanceMinor, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex items-center justify-between border-t border-outline-variant px-4 py-3 text-xs text-on-surface-variant">
                <span>
                  {t('common.pageInfo', { page: ledger.page, totalPages: ledger.totalPages })}
                </span>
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
                    disabled={page >= ledger.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    {t('common.next')}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

export function SupplierLedgerPage() {
  return (
    <PurchasesAccessGuard permission="purchases.ledger.read">
      <SupplierLedgerContent />
    </PurchasesAccessGuard>
  );
}
