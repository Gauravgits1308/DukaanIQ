import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { ProductDto } from '@dukaaniq/contracts';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { FilterBar } from '../../../components/data/FilterBar';
import { SearchBar } from '../../../components/data/SearchBar';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Modal } from '../../../components/ui/Modal';
import { Pagination } from '../../../components/ui/Pagination';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { useAuth } from '../../auth/context/authContext';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { archiveProductApi, listCategoriesApi, listProductsApi } from '../api/inventoryApi';
import { InventorySubNav } from '../components/InventorySubNav';
import { useInventoryBasePath } from '../hooks/useInventoryBasePath';

export function ProductCataloguePage() {
  const { t, i18n } = useTranslation('inventory');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const basePath = useInventoryBasePath();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'inventory.manage');
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'archived' | 'all'>('active');
  const [page, setPage] = useState(1);
  const [archiveTarget, setArchiveTarget] = useState<ProductDto | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['inventory', shopId, 'categories'],
    queryFn: () => listCategoriesApi(shopId),
    enabled: Boolean(shopId),
  });

  const productsQuery = useQuery({
    queryKey: ['inventory', shopId, 'products', { search, categoryId, status, page }],
    queryFn: () =>
      listProductsApi(shopId, {
        search: search.trim() || undefined,
        categoryId: categoryId || undefined,
        status,
        page,
        limit: 15,
      }),
    enabled: Boolean(shopId),
  });

  const archiveMutation = useMutation({
    mutationFn: (productId: string) => archiveProductApi(shopId, productId),
    onSuccess: () => {
      setArchiveTarget(null);
      setToastMsg(t('messages.productArchived'));
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId] });
    },
  });

  const columns: DataTableColumn<ProductDto>[] = useMemo(
    () => [
      {
        key: 'name',
        header: t('labels.productName'),
        render: (row) => (
          <div>
            <Link
              to={`${basePath}/products/${row.id}`}
              className="font-semibold text-on-surface hover:text-primary"
            >
              {row.name}
            </Link>
            {row.brand && <p className="text-xs text-on-surface-variant">{row.brand}</p>}
          </div>
        ),
      },
      {
        key: 'sku',
        header: t('labels.skuBarcode'),
        render: (row) => (
          <div className="font-mono text-xs">
            <p className="text-on-surface">{row.sku}</p>
            {row.barcode && <p className="text-on-surface-variant">{row.barcode}</p>}
          </div>
        ),
      },
      {
        key: 'category',
        header: t('labels.category'),
        render: (row) => <span className="text-xs">{row.categoryName}</span>,
      },
      {
        key: 'price',
        header: t('labels.sellingPrice'),
        align: 'right',
        render: (row) => (
          <span className="font-medium tabular-nums">
            {formatInrFromPaise(row.sellingPriceMinor, locale)}
          </span>
        ),
      },
      {
        key: 'stock',
        header: t('labels.stock'),
        align: 'right',
        render: (row) => (
          <span className="font-semibold tabular-nums">
            {formatIndianNumber(row.currentStock, locale)} {row.unitCode}
          </span>
        ),
      },
      {
        key: 'status',
        header: t('labels.status'),
        align: 'center',
        render: (row) => {
          if (row.isArchived) return <Badge variant="default">{t('status.archived')}</Badge>;
          if (row.currentStock === 0)
            return <Badge variant="error">{t('status.outOfStock')}</Badge>;
          if (row.minStockThreshold > 0 && row.currentStock <= row.minStockThreshold) {
            return <Badge variant="warning">{t('status.lowStock')}</Badge>;
          }
          return <Badge variant="success">{t('status.inStock')}</Badge>;
        },
      },
      {
        key: 'actions',
        header: t('labels.actions'),
        align: 'right',
        render: (row) => (
          <div className="inline-flex items-center gap-1">
            <Link to={`${basePath}/products/${row.id}`}>
              <Button
                variant="ghost"
                size="icon"
                leftIcon="visibility"
                aria-label={t('actions.view')}
              />
            </Link>
            {canManage && !row.isArchived && (
              <>
                <Link to={`${basePath}/products/${row.id}/edit`}>
                  <Button
                    variant="ghost"
                    size="icon"
                    leftIcon="edit"
                    aria-label={t('actions.edit')}
                  />
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  leftIcon="archive"
                  aria-label={t('actions.archive')}
                  onClick={() => setArchiveTarget(row)}
                />
              </>
            )}
          </div>
        ),
      },
    ],
    [basePath, canManage, locale, t],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            {t('catalogueTitle')}
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">{t('catalogueSubtitle')}</p>
        </div>
        {canManage && (
          <Link to={`${basePath}/products/new`}>
            <Button variant="primary" size="sm" leftIcon="add">
              {t('actions.addProduct')}
            </Button>
          </Link>
        )}
      </div>

      <InventorySubNav />

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <SearchBar
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            placeholder={t('placeholders.searchProducts')}
            className="min-w-60 flex-1"
          />
          <Select
            aria-label={t('labels.category')}
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: t('filters.allCategories') },
              ...(categoriesQuery.data ?? []).map((c) => ({ value: c.id, label: c.name })),
            ]}
            className="w-48"
          />
        </div>

        <FilterBar
          value={status}
          onChange={(val) => {
            setStatus(val);
            setPage(1);
          }}
          options={[
            { value: 'active', label: t('filters.active') },
            { value: 'inactive', label: t('filters.inactive') },
            { value: 'archived', label: t('filters.archived') },
            { value: 'all', label: t('filters.all') },
          ]}
        />

        {productsQuery.isError ? (
          <ErrorState
            description={
              productsQuery.error instanceof Error
                ? productsQuery.error.message
                : t('errors.loadFailed')
            }
            onRetry={() => void productsQuery.refetch()}
          />
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={productsQuery.data?.items ?? []}
              rowKey={(r) => r.id}
              loading={productsQuery.isLoading}
              emptyTitle={t('empty.products')}
              emptyDescription={t('empty.productsDesc')}
            />
            {productsQuery.data && (
              <Pagination
                page={productsQuery.data.page}
                totalPages={productsQuery.data.totalPages}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </Card>

      <Modal
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        title={t('confirm.archiveProductTitle')}
        description={t('confirm.archiveProductDesc', { name: archiveTarget?.name ?? '' })}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setArchiveTarget(null)}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={archiveMutation.isPending}
              onClick={() => archiveTarget && archiveMutation.mutate(archiveTarget.id)}
            >
              {t('actions.archive')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          {t('confirm.archiveProductDesc', { name: archiveTarget?.name ?? '' })}
        </p>
      </Modal>

      {toastMsg && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
          <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
        </div>
      )}
    </div>
  );
}
