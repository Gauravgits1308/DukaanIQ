import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DashboardCashierResponse } from '@dukaaniq/contracts';
import { StatCard } from '../../../components/data/StatCard';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';

export interface CashierDashboardProps {
  shopId: string;
  data: DashboardCashierResponse;
}

export function CashierDashboard({ shopId, data }: CashierDashboardProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label={t('bi.cashier.ownBills')}
          value={formatIndianNumber(data.ownSales.completedSalesCount, locale)}
          icon="receipt"
        />
        <StatCard
          label={t('bi.cashier.ownGrossSales')}
          value={formatInrFromPaise(data.ownSales.grossSalesMinor, locale)}
          icon="receipt_long"
        />
        <StatCard
          label={t('bi.cashier.ownCollected')}
          value={formatInrFromPaise(data.ownSales.collectedMinor, locale)}
          icon="payments"
        />
        <StatCard
          label={t('bi.cashier.ownCredit')}
          value={formatInrFromPaise(data.ownSales.creditMinor, locale)}
          icon="account_balance_wallet"
        />
        <StatCard
          label={t('bi.cashier.ownPending')}
          value={formatInrFromPaise(data.ownSales.pendingMinor, locale)}
          icon="schedule"
        />
      </div>

      <Card className="space-y-3">
        <CardHeader>
          <CardTitle>{t('bi.cashier.quickActions')}</CardTitle>
        </CardHeader>
        <div className="flex flex-wrap gap-2">
          <Link to={`/staff/${shopId}/pos`}>
            <Button variant="primary" size="sm" leftIcon="point_of_sale">
              {t('bi.cashier.actionBill')}
            </Button>
          </Link>
          <Link to={`/staff/${shopId}/held-bills`}>
            <Button variant="secondary" size="sm" leftIcon="pause_circle">
              {t('bi.cashier.actionHeldBills')}
            </Button>
          </Link>
          <Link to={`/staff/${shopId}/sales`}>
            <Button variant="secondary" size="sm" leftIcon="receipt_long">
              {t('bi.cashier.actionSales')}
            </Button>
          </Link>
          <Link to={`/staff/${shopId}/inventory`}>
            <Button variant="secondary" size="sm" leftIcon="inventory_2">
              {t('bi.cashier.actionStock')}
            </Button>
          </Link>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <CardHeader>
            <CardTitle>{t('bi.cashier.inventoryTitle')}</CardTitle>
            <CardDescription>{t('bi.cashier.subtitle')}</CardDescription>
          </CardHeader>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
              <p className="text-[11px] text-on-surface-variant">
                {t('bi.cashier.activeProducts')}
              </p>
              <p className="mt-1 text-lg font-bold text-on-surface tabular-nums">
                {formatIndianNumber(data.inventoryStatus.totalActiveProducts, locale)}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
              <p className="text-[11px] text-on-surface-variant">{t('bi.cashier.lowStock')}</p>
              <p className="mt-1 text-lg font-bold text-warning tabular-nums">
                {formatIndianNumber(data.inventoryStatus.lowStockCount, locale)}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
              <p className="text-[11px] text-on-surface-variant">{t('bi.cashier.outOfStock')}</p>
              <p className="mt-1 text-lg font-bold text-error tabular-nums">
                {formatIndianNumber(data.inventoryStatus.outOfStockCount, locale)}
              </p>
            </div>
          </div>
        </Card>

        <Card className="space-y-3">
          <CardHeader>
            <CardTitle>{t('bi.cashier.alertsTitle')}</CardTitle>
          </CardHeader>
          {data.alerts.length === 0 ? (
            <Alert variant="success">{t('bi.cashier.noAlerts')}</Alert>
          ) : (
            <ul className="space-y-2">
              {data.alerts.map((alert) => (
                <li
                  key={alert.code}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-3 py-2 text-xs"
                >
                  <span className="font-medium text-on-surface">
                    {t(`bi.alerts.items.${alert.code}`)}
                  </span>
                  <Badge variant={alert.severity === 'CRITICAL' ? 'error' : 'warning'}>
                    {formatIndianNumber(alert.count, locale)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
