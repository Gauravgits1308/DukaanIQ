import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { BarChart } from '../../../components/charts/BarChart';
import { StatCard } from '../../../components/data/StatCard';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { useAuth } from '../../auth/context/authContext';
import { formatDateIST, formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { getInventoryOverviewApi } from '../api/inventoryApi';
import { InventorySubNav } from '../components/InventorySubNav';
import { useInventoryBasePath } from '../hooks/useInventoryBasePath';

export function InventoryOverviewPage() {
  const { t, i18n } = useTranslation('inventory');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const basePath = useInventoryBasePath();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'inventory.manage');

  const query = useQuery({
    queryKey: ['inventory', shopId, 'overview'],
    queryFn: () => getInventoryOverviewApi(shopId),
    enabled: Boolean(shopId),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            {t('overviewTitle')}
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">{t('overviewSubtitle')}</p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Link to={`${basePath}/products/new`}>
              <Button variant="primary" size="sm" leftIcon="add">
                {t('actions.addProduct')}
              </Button>
            </Link>
            <Link to={`${basePath}/adjustments`}>
              <Button variant="secondary" size="sm" leftIcon="tune">
                {t('tabs.adjustments')}
              </Button>
            </Link>
          </div>
        )}
      </div>

      <InventorySubNav />

      {query.isLoading && <LoadingState variant="skeleton" rows={5} />}

      {query.isError && (
        <ErrorState
          description={query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
          onRetry={() => void query.refetch()}
        />
      )}

      {query.data && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              label={t('kpi.totalProducts')}
              value={formatIndianNumber(query.data.totalProducts, locale)}
              icon="inventory_2"
            />
            <StatCard
              label={t('kpi.totalUnits')}
              value={formatIndianNumber(query.data.totalStockUnits, locale)}
              icon="layers"
            />
            <StatCard
              label={t('kpi.inventoryValue')}
              value={formatInrFromPaise(query.data.totalCostValueMinor, locale)}
              delta={`${t('kpi.retailValue')}: ${formatInrFromPaise(query.data.totalRetailValueMinor, locale)}`}
              icon="currency_rupee"
            />
            <StatCard
              label={t('kpi.lowStock')}
              value={formatIndianNumber(query.data.lowStockCount, locale)}
              deltaTone={query.data.lowStockCount > 0 ? 'negative' : 'positive'}
              icon="warning"
            />
            <StatCard
              label={t('kpi.outOfStock')}
              value={formatIndianNumber(query.data.outOfStockCount, locale)}
              deltaTone={query.data.outOfStockCount > 0 ? 'negative' : 'positive'}
              icon="remove_shopping_cart"
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <BarChart
                title={t('overview.categoryDistribution')}
                data={query.data.categoryDistribution.map((c) => ({
                  name: c.categoryName,
                  value: Math.round(c.inventoryValueMinor / 100),
                }))}
                xKey="name"
                series={[{ dataKey: 'value', name: t('kpi.inventoryValue') }]}
                valueFormatter={(v) => `₹${v.toLocaleString(locale === 'hi' ? 'hi-IN' : 'en-IN')}`}
                emptyTitle={t('empty.categories')}
              />
            </div>

            <Card className="flex flex-col gap-4 lg:col-span-5">
              <CardHeader>
                <CardTitle>{t('overview.lowStockSummary')}</CardTitle>
                <Link
                  to={`${basePath}/low-stock`}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {t('actions.viewAll')}
                </Link>
              </CardHeader>
              {query.data.lowStockItems.length === 0 ? (
                <EmptyState icon="check_circle" title={t('empty.lowStock')} />
              ) : (
                <ul className="space-y-2.5">
                  {query.data.lowStockItems.slice(0, 5).map((item) => (
                    <li
                      key={item.productId}
                      className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <Link
                          to={`${basePath}/products/${item.productId}`}
                          className="block truncate font-semibold text-on-surface hover:text-primary"
                        >
                          {item.name}
                        </Link>
                        <p className="text-on-surface-variant tabular-nums">
                          {formatIndianNumber(item.currentStock, locale)} {item.unitCode} •{' '}
                          {t('labels.minStock')}:{' '}
                          {formatIndianNumber(item.minStockThreshold, locale)}
                        </p>
                      </div>
                      <Badge variant={item.status === 'OUT_OF_STOCK' ? 'error' : 'warning'}>
                        {item.status === 'OUT_OF_STOCK'
                          ? t('status.outOfStock')
                          : t('status.lowStock')}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="space-y-4">
            <CardHeader>
              <CardTitle>{t('overview.recentMovements')}</CardTitle>
              <Link
                to={`${basePath}/movements`}
                className="text-xs font-medium text-primary hover:underline"
              >
                {t('actions.viewAll')}
              </Link>
            </CardHeader>
            {query.data.recentMovements.length === 0 ? (
              <EmptyState icon="history" title={t('empty.movements')} />
            ) : (
              <div className="divide-y divide-outline-variant/60">
                {query.data.recentMovements.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-on-surface">{m.productName}</p>
                      <p className="text-on-surface-variant">
                        {t(`movementTypes.${m.movementType}`)} • {m.createdByName} •{' '}
                        {formatDateIST(m.createdAt, locale)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <Badge variant={m.quantityDelta >= 0 ? 'success' : 'error'}>
                        {m.quantityDelta >= 0 ? '+' : ''}
                        {formatIndianNumber(m.quantityDelta, locale)} {m.unitCode}
                      </Badge>
                      <span className="font-medium text-on-surface">
                        {formatIndianNumber(m.resultingBalance, locale)} {m.unitCode}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
