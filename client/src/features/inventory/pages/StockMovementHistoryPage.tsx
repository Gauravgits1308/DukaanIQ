import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { StockMovementDto } from '@dukaaniq/contracts';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { FilterBar } from '../../../components/data/FilterBar';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Badge } from '../../../components/ui/Badge';
import { Card } from '../../../components/ui/Card';
import { Pagination } from '../../../components/ui/Pagination';
import type { Locale } from '../../../config/env';
import { formatDateTimeIST, formatIndianNumber } from '../../../lib/format';
import { listMovementsApi } from '../api/inventoryApi';
import { InventorySubNav } from '../components/InventorySubNav';

export function StockMovementHistoryPage() {
  const { t, i18n } = useTranslation('inventory');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();

  const [movementType, setMovementType] = useState('ALL');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['inventory', shopId, 'movements', { movementType, page }],
    queryFn: () =>
      listMovementsApi(shopId, {
        movementType: movementType === 'ALL' ? undefined : movementType,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId),
  });

  const columns: DataTableColumn<StockMovementDto>[] = useMemo(
    () => [
      {
        key: 'date',
        header: t('labels.date'),
        render: (row) => (
          <span className="text-xs tabular-nums text-on-surface-variant">
            {formatDateTimeIST(row.createdAt, locale)}
          </span>
        ),
      },
      {
        key: 'product',
        header: t('labels.productName'),
        render: (row) => (
          <div>
            <p className="font-medium text-on-surface">{row.productName}</p>
            <p className="font-mono text-[11px] text-on-surface-variant">{row.productSku}</p>
          </div>
        ),
      },
      {
        key: 'type',
        header: t('labels.movementType'),
        render: (row) => (
          <Badge variant={row.movementType === 'OPENING_BALANCE' ? 'primary' : 'outline'}>
            {t(`movementTypes.${row.movementType}`)}
          </Badge>
        ),
      },
      {
        key: 'delta',
        header: t('labels.delta'),
        align: 'right',
        render: (row) => (
          <Badge variant={row.quantityDelta >= 0 ? 'success' : 'error'}>
            {row.quantityDelta >= 0 ? '+' : ''}
            {formatIndianNumber(row.quantityDelta, locale)} {row.unitCode}
          </Badge>
        ),
      },
      {
        key: 'balance',
        header: t('labels.resultingStock'),
        align: 'right',
        render: (row) => (
          <span className="text-xs tabular-nums">
            {formatIndianNumber(row.previousBalance, locale)} →{' '}
            <strong>{formatIndianNumber(row.resultingBalance, locale)}</strong>
          </span>
        ),
      },
      {
        key: 'actor',
        header: t('labels.recordedBy'),
        render: (row) => (
          <div className="text-xs">
            <p className="text-on-surface">{row.createdByName}</p>
            {row.notes && <p className="text-on-surface-variant">{row.notes}</p>}
          </div>
        ),
      },
    ],
    [locale, t],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
          {t('movementsTitle')}
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant">{t('movementsSubtitle')}</p>
      </div>

      <InventorySubNav />

      <Card className="space-y-4">
        <FilterBar
          value={movementType}
          onChange={(val) => {
            setMovementType(val);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: t('filters.all') },
            { value: 'OPENING_BALANCE', label: t('movementTypes.OPENING_BALANCE') },
            { value: 'STOCK_ADJUSTMENT', label: t('movementTypes.STOCK_ADJUSTMENT') },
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
              emptyTitle={t('empty.movements')}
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
