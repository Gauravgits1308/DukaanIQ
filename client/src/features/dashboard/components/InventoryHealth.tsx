import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DashboardInventoryHealthDto } from '@dukaaniq/contracts';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';

export interface InventoryHealthProps {
  shopId: string;
  inventory: DashboardInventoryHealthDto;
}

export function InventoryHealth({ shopId, inventory }: InventoryHealthProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <Card className="flex h-full flex-col gap-4">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>{t('bi.inventory.title')}</CardTitle>
          <CardDescription>{t('bi.inventory.subtitle')}</CardDescription>
        </div>
        <Link
          to={`/app/${shopId}/inventory/low-stock`}
          className="text-xs font-medium text-primary hover:underline"
        >
          {t('bi.inventory.viewLowStock')}
        </Link>
      </CardHeader>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.inventory.activeProducts')}
          </p>
          <p className="mt-1 text-lg font-bold text-on-surface tabular-nums">
            {formatIndianNumber(inventory.totalActiveProducts, locale)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.inventory.lowStock')}
          </p>
          <p className="mt-1 text-lg font-bold text-warning tabular-nums">
            {formatIndianNumber(inventory.lowStockCount, locale)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {t('bi.inventory.outOfStock')}
          </p>
          <p className="mt-1 text-lg font-bold text-error tabular-nums">
            {formatIndianNumber(inventory.outOfStockCount, locale)}
          </p>
        </div>
      </div>

      <div className="space-y-1.5 rounded-[var(--radius-md)] border border-outline-variant bg-primary-container/25 p-3">
        <p className="text-xs font-medium text-on-surface-variant">{inventory.valuationLabel}</p>
        <p className="font-mono text-xl font-bold text-on-surface tabular-nums">
          {formatInrFromPaise(inventory.totalCostValueMinor, locale)}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
          <span>
            {t('bi.inventory.retailValue')}:{' '}
            <strong className="font-mono text-on-surface tabular-nums">
              {formatInrFromPaise(inventory.totalRetailValueMinor, locale)}
            </strong>
          </span>
        </div>
        <p className="text-[11px] text-on-surface-variant">{t('bi.inventory.valuationNote')}</p>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-on-surface">{t('bi.inventory.lowStockPreview')}</p>
        {inventory.lowStockPreview.length === 0 ? (
          <p className="text-xs text-on-surface-variant">{t('bi.inventory.noLowStock')}</p>
        ) : (
          <ul className="divide-y divide-outline-variant/60 text-xs">
            {inventory.lowStockPreview.slice(0, 5).map((item) => (
              <li key={item.productId} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <Link
                    to={`/app/${shopId}/inventory/products/${item.productId}`}
                    className="block truncate font-medium text-on-surface hover:text-primary hover:underline"
                  >
                    {item.name}
                  </Link>
                  <p className="font-mono text-[11px] text-on-surface-variant">
                    {item.sku} · {formatIndianNumber(item.currentStock, locale)} /{' '}
                    {formatIndianNumber(item.minStockThreshold, locale)}
                  </p>
                </div>
                <Badge variant={item.status === 'OUT_OF_STOCK' ? 'error' : 'warning'}>
                  {item.status === 'OUT_OF_STOCK'
                    ? t('bi.inventory.statusOut')
                    : t('bi.inventory.statusLow')}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
