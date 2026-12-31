import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { ZodError } from 'zod';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { ApiClientError } from '../../../lib/apiClient';
import { useAuth } from '../../auth/context/authContext';
import type { DashboardFilterParams } from '../api/dashboardApi';
import { CashierDashboard } from '../components/CashierDashboard';
import { DashboardDateFilter } from '../components/DashboardDateFilter';
import { DashboardHeader } from '../components/DashboardHeader';
import { DashboardSkeleton } from '../components/DashboardSkeleton';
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

export function CashierDashboardPage() {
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

  return (
    <div className="space-y-6">
      <DashboardHeader
        shopName={membership?.shop.name ?? t('bi.cashier.title')}
        shopId={shopId}
        fromDate={data?.period.fromDate}
        toDate={data?.period.toDate}
        dataUpdatedAt={query.dataUpdatedAt}
        isFetching={query.isFetching}
        onRefresh={() => void query.refetch()}
        showQuickBill={false}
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

      {/* Safety guard: never render FULL Owner/Manager payload inside Cashier UI. */}
      {data && data.accessTier !== 'CASHIER_LIMITED' && (
        <ErrorState title={t('bi.errors.title')} description={t('bi.errors.contractMismatch')} />
      )}

      {data && data.accessTier === 'CASHIER_LIMITED' && (
        <CashierDashboard shopId={shopId} data={data} />
      )}
    </div>
  );
}
