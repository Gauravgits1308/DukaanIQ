import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { StatCard } from '../../../components/data/StatCard';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { useAuth } from '../../auth/context/authContext';
import { formatDateTimeIST, formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { getProductApi, listMovementsApi } from '../api/inventoryApi';
import { InventorySubNav } from '../components/InventorySubNav';
import { useInventoryBasePath } from '../hooks/useInventoryBasePath';

export function ProductDetailsPage() {
  const { t, i18n } = useTranslation('inventory');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '', productId = '' } = useParams<{ shopId: string; productId: string }>();
  const basePath = useInventoryBasePath();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'inventory.manage');

  const productQuery = useQuery({
    queryKey: ['inventory', shopId, 'product', productId],
    queryFn: () => getProductApi(shopId, productId),
    enabled: Boolean(shopId && productId),
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory', shopId, 'movements', { productId }],
    queryFn: () => listMovementsApi(shopId, { productId, page: 1, limit: 15 }),
    enabled: Boolean(shopId && productId),
  });

  const product = productQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            {product?.name ?? t('productDetailsTitle')}
          </h1>
          {product && (
            <p className="mt-1 font-mono text-xs text-on-surface-variant">
              {product.sku}
              {product.barcode ? ` • ${product.barcode}` : ''}
            </p>
          )}
        </div>
        {product && canManage && !product.isArchived && (
          <div className="flex flex-wrap gap-2">
            <Link to={`${basePath}/adjustments?productId=${product.id}`}>
              <Button variant="primary" size="sm" leftIcon="tune">
                {t('tabs.adjustments')}
              </Button>
            </Link>
            <Link to={`${basePath}/products/${product.id}/edit`}>
              <Button variant="secondary" size="sm" leftIcon="edit">
                {t('actions.edit')}
              </Button>
            </Link>
          </div>
        )}
      </div>

      <InventorySubNav />

      {productQuery.isLoading && <LoadingState variant="skeleton" rows={5} />}
      {productQuery.isError && (
        <ErrorState
          description={
            productQuery.error instanceof Error
              ? productQuery.error.message
              : t('errors.loadFailed')
          }
          onRetry={() => void productQuery.refetch()}
        />
      )}

      {product && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={t('labels.stock')}
              value={`${formatIndianNumber(product.currentStock, locale)} ${product.unitCode}`}
              delta={`${t('labels.minStock')}: ${formatIndianNumber(product.minStockThreshold, locale)}`}
              icon="inventory_2"
            />
            <StatCard
              label={t('labels.sellingPrice')}
              value={formatInrFromPaise(product.sellingPriceMinor, locale)}
              delta={`${t('labels.mrp')}: ${formatInrFromPaise(product.mrpMinor, locale)}`}
              icon="currency_rupee"
            />
            <StatCard
              label={t('labels.purchasePrice')}
              value={formatInrFromPaise(product.purchasePriceMinor, locale)}
              delta={`GST ${product.gstPercent}%`}
              icon="receipt_long"
            />
            <StatCard
              label={t('labels.category')}
              value={product.categoryName}
              delta={product.shelfLocation ?? product.brand ?? undefined}
              icon="category"
            />
          </div>

          <Card className="space-y-4">
            <CardHeader>
              <CardTitle>{t('overview.recentMovements')}</CardTitle>
              <Badge variant="outline">{movementsQuery.data?.total ?? 0}</Badge>
            </CardHeader>
            {movementsQuery.isLoading ? (
              <LoadingState variant="skeleton" rows={3} />
            ) : (movementsQuery.data?.items ?? []).length === 0 ? (
              <EmptyState icon="history" title={t('empty.movements')} />
            ) : (
              <div className="divide-y divide-outline-variant/60">
                {(movementsQuery.data?.items ?? []).map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-on-surface">
                        {t(`movementTypes.${m.movementType}`)}
                        {m.reasonCode ? ` • ${t(`reasons.${m.reasonCode}`)}` : ''}
                      </p>
                      <p className="text-on-surface-variant">
                        {m.createdByName} • {formatDateTimeIST(m.createdAt, locale)}
                        {m.notes ? ` • ${m.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-on-surface-variant">
                        {formatIndianNumber(m.previousBalance, locale)} →{' '}
                        {formatIndianNumber(m.resultingBalance, locale)} {m.unitCode}
                      </span>
                      <Badge variant={m.quantityDelta >= 0 ? 'success' : 'error'}>
                        {m.quantityDelta >= 0 ? '+' : ''}
                        {formatIndianNumber(m.quantityDelta, locale)}
                      </Badge>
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
