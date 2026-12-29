import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { StatCard } from '../../../components/data/StatCard';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise } from '../../../lib/format';
import { useAuth } from '../../auth/context/authContext';
import { getPurchasesOverviewApi } from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import { usePurchasesBasePath } from '../hooks/usePurchasesBasePath';
import { describePurchaseError } from '../utils/purchasesUtils';

function PurchaseOverviewContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = usePurchasesBasePath();
  const { hasPermission } = useAuth();

  const overviewQuery = useQuery({
    queryKey: ['purchases', 'overview', shopId],
    queryFn: () => getPurchasesOverviewApi(shopId),
    enabled: Boolean(shopId),
  });

  const data = overviewQuery.data;
  const isEmpty =
    data &&
    data.totalPurchasesMinor === 0 &&
    data.recentOrders.length === 0 &&
    data.recentReceipts.length === 0 &&
    data.paymentReminders.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-on-surface">{t('title')}</h1>
          <p className="text-sm text-on-surface-variant">{t('subtitle')}</p>
        </div>
        {hasPermission(shopId, 'purchases.manage') && (
          <div className="flex flex-wrap gap-2">
            <Link to={`${base}/orders/new`}>
              <Button leftIcon="add_shopping_cart" size="sm">
                {t('overview.newPo')}
              </Button>
            </Link>
            {hasPermission(shopId, 'purchases.receive') && (
              <Link to={`${base}/grn/new`}>
                <Button variant="secondary" leftIcon="inventory" size="sm">
                  {t('overview.receiveGoods')}
                </Button>
              </Link>
            )}
          </div>
        )}
      </div>

      <PurchasesSubNav />

      {overviewQuery.isError ? (
        <ErrorState
          title={t('title')}
          description={describePurchaseError(overviewQuery.error, t('common.noData'))}
          onRetry={() => overviewQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              label={t('overview.totalPurchasesFy', { fy: data?.financialYear ?? '—' })}
              value={data ? formatInrFromPaise(data.totalPurchasesMinor, locale) : '—'}
              icon="shopping_cart"
              loading={overviewQuery.isLoading}
            />
            <StatCard
              label={t('overview.outstandingDues')}
              value={data ? formatInrFromPaise(data.outstandingDuesMinor, locale) : '—'}
              deltaTone={data && data.outstandingDuesMinor > 0 ? 'negative' : 'neutral'}
              icon="account_balance_wallet"
              loading={overviewQuery.isLoading}
            />
            <StatCard
              label={t('overview.pendingPos')}
              value={data ? String(data.pendingPoCount) : '—'}
              icon="draft_orders"
              loading={overviewQuery.isLoading}
            />
            <StatCard
              label={t('overview.awaitingDelivery')}
              value={data ? String(data.awaitingDeliveryCount) : '—'}
              icon="local_shipping"
              loading={overviewQuery.isLoading}
            />
            <StatCard
              label={t('overview.overdueInvoices')}
              value={data ? String(data.overdueInvoiceCount) : '—'}
              deltaTone={data && data.overdueInvoiceCount > 0 ? 'negative' : 'positive'}
              icon="warning"
              loading={overviewQuery.isLoading}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t('overview.quickActions')}</CardTitle>
            </CardHeader>
            <div className="flex flex-wrap gap-2">
              {hasPermission(shopId, 'suppliers.manage') && (
                <Link to={`${base}/suppliers`}>
                  <Button variant="secondary" size="sm" leftIcon="person_add">
                    {t('overview.addSupplier')}
                  </Button>
                </Link>
              )}
              {hasPermission(shopId, 'purchases.manage') && (
                <Link to={`${base}/orders/new`}>
                  <Button variant="secondary" size="sm" leftIcon="add_shopping_cart">
                    {t('overview.newPo')}
                  </Button>
                </Link>
              )}
              {hasPermission(shopId, 'purchases.receive') && (
                <Link to={`${base}/grn/new`}>
                  <Button variant="secondary" size="sm" leftIcon="move_to_inbox">
                    {t('overview.receiveGoods')}
                  </Button>
                </Link>
              )}
              {hasPermission(shopId, 'purchases.invoice.manage') && (
                <Link to={`${base}/invoices/new`}>
                  <Button variant="secondary" size="sm" leftIcon="receipt_long">
                    {t('overview.recordInvoice')}
                  </Button>
                </Link>
              )}
              {hasPermission(shopId, 'purchases.payments.record') && (
                <Link to={`${base}/payments`}>
                  <Button variant="accent" size="sm" leftIcon="payments">
                    {t('overview.recordPayment')}
                  </Button>
                </Link>
              )}
            </div>
          </Card>

          {isEmpty ? (
            <EmptyState
              icon="shopping_cart"
              title={t('overview.emptyTitle')}
              description={t('overview.emptyDescription')}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>{t('overview.paymentReminders')}</CardTitle>
                  <CardDescription>
                    <Link to={`${base}/payments`} className="text-primary hover:underline">
                      {t('tabs.payments')}
                    </Link>
                  </CardDescription>
                </CardHeader>
                {!data || data.paymentReminders.length === 0 ? (
                  <p className="text-sm text-on-surface-variant">{t('overview.noReminders')}</p>
                ) : (
                  <div className="divide-y divide-outline-variant/60">
                    {data.paymentReminders.map((rem) => (
                      <div
                        key={rem.invoiceId}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <Link
                            to={`${base}/suppliers/${rem.supplierId}/ledger`}
                            className="truncate font-medium text-on-surface hover:text-primary"
                          >
                            {rem.supplierName}
                          </Link>
                          <p className="font-mono text-xs text-on-surface-variant">
                            {rem.supplierInvoiceNo} · {formatDateIST(rem.dueDate, locale)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge variant={rem.isOverdue ? 'error' : 'warning'}>
                            {rem.isOverdue ? t('overview.overdue') : t('overview.dueSoon')}
                          </Badge>
                          <span className="font-mono text-sm font-semibold text-on-surface">
                            {formatInrFromPaise(rem.outstandingMinor, locale)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('overview.topSuppliers')}</CardTitle>
                </CardHeader>
                {!data || data.topSuppliers.length === 0 ? (
                  <p className="text-sm text-on-surface-variant">{t('overview.noSuppliers')}</p>
                ) : (
                  <div className="divide-y divide-outline-variant/60">
                    {data.topSuppliers.map((sup) => (
                      <div
                        key={sup.supplierId}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <Link
                          to={`${base}/suppliers/${sup.supplierId}/ledger`}
                          className="truncate font-medium text-on-surface hover:text-primary"
                        >
                          {sup.businessName}
                        </Link>
                        <span className="font-mono font-semibold text-on-surface">
                          {formatInrFromPaise(sup.totalPurchasesMinor, locale)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('overview.recentOrders')}</CardTitle>
                </CardHeader>
                {!data || data.recentOrders.length === 0 ? (
                  <p className="text-sm text-on-surface-variant">{t('overview.noOrders')}</p>
                ) : (
                  <div className="divide-y divide-outline-variant/60">
                    {data.recentOrders.map((po) => (
                      <div
                        key={po.id}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <Link
                            to={`${base}/orders/${po.id}`}
                            className="font-mono font-medium text-primary hover:underline"
                          >
                            {po.poNumber}
                          </Link>
                          <p className="truncate text-xs text-on-surface-variant">
                            {po.supplierName} · {formatDateIST(po.orderDate, locale)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge variant={po.status === 'RECEIVED' ? 'success' : 'primary'}>
                            {t(`po.statuses.${po.status}`, { defaultValue: po.status })}
                          </Badge>
                          <span className="font-mono text-sm font-medium text-on-surface">
                            {formatInrFromPaise(po.grandTotalMinor, locale)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('overview.recentReceipts')}</CardTitle>
                </CardHeader>
                {!data || data.recentReceipts.length === 0 ? (
                  <p className="text-sm text-on-surface-variant">{t('overview.noReceipts')}</p>
                ) : (
                  <div className="divide-y divide-outline-variant/60">
                    {data.recentReceipts.map((grn) => (
                      <div
                        key={grn.id}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-medium text-on-surface">
                            {grn.grnNumber}
                          </span>
                          <p className="truncate text-xs text-on-surface-variant">
                            {grn.supplierName} · {formatDateIST(grn.receivedDate, locale)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge variant={grn.deliveryMode === 'FULL' ? 'success' : 'accent'}>
                            {grn.deliveryMode}
                          </Badge>
                          <span className="font-mono text-sm font-medium text-on-surface">
                            {formatInrFromPaise(grn.totalAcceptedValueMinor, locale)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function PurchaseOverviewPage() {
  return (
    <PurchasesAccessGuard permission="purchases.read">
      <PurchaseOverviewContent />
    </PurchasesAccessGuard>
  );
}
