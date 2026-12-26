import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { LowStockItemDto } from '@dukaaniq/contracts';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { FilterBar } from '../../../components/data/FilterBar';
import { StatCard } from '../../../components/data/StatCard';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { useAuth } from '../../auth/context/authContext';
import { formatIndianNumber } from '../../../lib/format';
import { listLowStockApi } from '../api/inventoryApi';
import { InventorySubNav } from '../components/InventorySubNav';
import { useInventoryBasePath } from '../hooks/useInventoryBasePath';

export function LowStockPage() {
  const { t, i18n } = useTranslation('inventory');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const basePath = useInventoryBasePath();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'inventory.manage');
  const [filter, setFilter] = useState<'ALL' | 'OUT_OF_STOCK' | 'LOW_STOCK'>('ALL');

  const query = useQuery({
    queryKey: ['inventory', shopId, 'low-stock'],
    queryFn: () => listLowStockApi(shopId),
    enabled: Boolean(shopId),
  });

  const allItems = query.data ?? [];
  const outCount = allItems.filter((i) => i.status === 'OUT_OF_STOCK').length;
  const lowCount = allItems.filter((i) => i.status === 'LOW_STOCK').length;
  const filtered = filter === 'ALL' ? allItems : allItems.filter((i) => i.status === filter);

  const columns: DataTableColumn<LowStockItemDto>[] = useMemo(
    () => [
      {
        key: 'name',
        header: t('labels.productName'),
        render: (row) => (
          <div>
            <Link
              to={`${basePath}/products/${row.productId}`}
              className="font-semibold text-on-surface hover:text-primary"
            >
              {row.name}
            </Link>
            <p className="font-mono text-[11px] text-on-surface-variant">{row.sku}</p>
          </div>
        ),
      },
      {
        key: 'status',
        header: t('labels.status'),
        render: (row) => (
          <Badge variant={row.status === 'OUT_OF_STOCK' ? 'error' : 'warning'}>
            {row.status === 'OUT_OF_STOCK' ? t('status.outOfStock') : t('status.lowStock')}
          </Badge>
        ),
      },
      {
        key: 'balance',
        header: t('labels.currentVsMin'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums">
            <strong className={row.currentStock === 0 ? 'text-error' : 'text-warning'}>
              {formatIndianNumber(row.currentStock, locale)}
            </strong>{' '}
            / {formatIndianNumber(row.minStockThreshold, locale)} {row.unitCode}
          </span>
        ),
      },
      {
        key: 'category',
        header: t('labels.category'),
        render: (row) => <span className="text-xs">{row.categoryName}</span>,
      },
      {
        key: 'actions',
        header: t('labels.actions'),
        align: 'right',
        render: (row) =>
          canManage ? (
            <Link to={`${basePath}/adjustments?productId=${row.productId}`}>
              <Button variant="secondary" size="sm" leftIcon="add">
                {t('actions.adjustStock')}
              </Button>
            </Link>
          ) : null,
      },
    ],
    [basePath, canManage, locale, t],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
          {t('lowStockTitle')}
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant">{t('lowStockSubtitle')}</p>
      </div>

      <InventorySubNav />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          label={t('kpi.outOfStock')}
          value={formatIndianNumber(outCount, locale)}
          deltaTone={outCount > 0 ? 'negative' : 'positive'}
          icon="remove_shopping_cart"
        />
        <StatCard
          label={t('kpi.lowStock')}
          value={formatIndianNumber(lowCount, locale)}
          deltaTone={lowCount > 0 ? 'negative' : 'positive'}
          icon="warning"
        />
      </div>

      <Card className="space-y-4">
        <FilterBar
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'ALL', label: t('filters.all') },
            { value: 'OUT_OF_STOCK', label: t('status.outOfStock') },
            { value: 'LOW_STOCK', label: t('status.lowStock') },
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
          <DataTable
            columns={columns}
            rows={filtered}
            rowKey={(r) => r.productId}
            loading={query.isLoading}
            emptyTitle={t('empty.lowStock')}
          />
        )}
      </Card>
    </div>
  );
}
