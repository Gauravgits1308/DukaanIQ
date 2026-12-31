import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { ZodError } from 'zod';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Button } from '../../../components/ui/Button';
import { ApiClientError } from '../../../lib/apiClient';
import { useAuth } from '../../auth/context/authContext';
import type { DashboardFilterParams } from '../api/dashboardApi';
import { BusinessAlerts } from '../components/BusinessAlerts';
import { CustomerOverview } from '../components/CustomerOverview';
import { DashboardDateFilter } from '../components/DashboardDateFilter';
import { DashboardHeader } from '../components/DashboardHeader';
import { DashboardSkeleton } from '../components/DashboardSkeleton';
import { InventoryHealth } from '../components/InventoryHealth';
import { ProfitabilityCard } from '../components/ProfitabilityCard';
import { PurchaseOverview } from '../components/PurchaseOverview';
import { SalesOverview } from '../components/SalesOverview';
import { SalesTrendChart } from '../components/SalesTrendChart';
import { StaffOverview } from '../components/StaffOverview';
import { useDashboardQuery } from '../hooks/useDashboard';

function resolveErrorMessage(error: unknown, t: (key: string) => string): string {
  if (error instanceof ZodError) return t('bi.errors.malformed');
  if (error instanceof ApiClientError) {
    if (error.status === 401) return t('bi.errors.unauthorized');
    if (error.status === 403) return t('bi.errors.forbidden');
    return error.message || t('bi.errors.generic');
  }
  if (error instanceof Error && error.message) return error.message;
  return t('bi.errors.generic');
}

export function OwnerDashboardPage() {
  const { t } = useTranslation('dashboard');
  const { shopId = '' } = useParams<{ shopId: string }>();
  const { getMembershipForShop } = useAuth();
  const membership = getMembershipForShop(shopId);
  const [filter, setFilter] = useState<DashboardFilterParams>({ preset: 'last7' });

  const query = useDashboardQuery(shopId, filter);
  const hasShopMismatch = Boolean(query.data && query.data.shopId !== shopId);
  const data = query.data && !hasShopMismatch ? query.data : undefined;

  const isAuthError =
    query.error instanceof ApiClientError &&
    (query.error.status === 401 || query.error.status === 403);

  const isShopCompletelyEmpty =
    data?.accessTier === 'FULL' &&
    data.sales.completedSalesCount === 0 &&
    data.sales.grossSalesMinor === 0 &&
    data.sales.returnedSalesMinor === 0 &&
    data.purchases.periodInvoiceCount === 0 &&
    data.inventory.totalActiveProducts === 0 &&
    data.customers.totalCustomers === 0;

  return (
    <div className="space-y-6">
      <DashboardHeader
        shopName={membership?.shop.name ?? t('title')}
        shopId={shopId}
        fromDate={data?.period.fromDate}
        toDate={data?.period.toDate}
        dataUpdatedAt={query.dataUpdatedAt}
        isFetching={query.isFetching}
        onRefresh={() => void query.refetch()}
        quickBillPath={`/app/${shopId}/pos`}
      />

      <DashboardDateFilter value={filter} onChange={setFilter} />

      {query.isLoading && !data && <DashboardSkeleton />}

      {query.isError && !data && (
        <ErrorState
          title={t('bi.errors.title')}
          description={resolveErrorMessage(query.error, t)}
          onRetry={isAuthError ? undefined : () => void query.refetch()}
        />
      )}

      {hasShopMismatch && (
        <ErrorState title={t('bi.errors.title')} description={t('bi.errors.malformed')} />
      )}

      {data && data.accessTier !== 'FULL' && (
        <ErrorState title={t('bi.errors.title')} description={t('bi.errors.forbidden')} />
      )}

      {data && data.accessTier === 'FULL' && isShopCompletelyEmpty && (
        <EmptyState
          icon="storefront"
          title={t('bi.emptyShop.title')}
          description={t('bi.emptyShop.description')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to={`/app/${shopId}/inventory/products/new`}>
                <Button variant="secondary" size="sm" leftIcon="add_box">
                  {t('bi.emptyShop.actionProducts')}
                </Button>
              </Link>
              <Link to={`/app/${shopId}/purchases/orders/new`}>
                <Button variant="secondary" size="sm" leftIcon="local_shipping">
                  {t('bi.emptyShop.actionPurchases')}
                </Button>
              </Link>
              <Link to={`/app/${shopId}/pos`}>
                <Button variant="primary" size="sm" leftIcon="point_of_sale">
                  {t('bi.emptyShop.actionBill')}
                </Button>
              </Link>
            </div>
          }
        />
      )}

      {data && data.accessTier === 'FULL' && !isShopCompletelyEmpty && (
        <div className="space-y-6">
          <SalesOverview sales={data.sales} />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <SalesTrendChart data={data.sales.dailyTrend} />
            </div>
            <ProfitabilityCard profitability={data.profitability} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <InventoryHealth shopId={shopId} inventory={data.inventory} />
            <BusinessAlerts shopId={shopId} alerts={data.alerts} expiryHints={data.expiryHints} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <PurchaseOverview shopId={shopId} purchases={data.purchases} />
            <CustomerOverview shopId={shopId} customers={data.customers} />
          </div>

          <StaffOverview shopId={shopId} staff={data.staff} />
        </div>
      )}
    </div>
  );
}
