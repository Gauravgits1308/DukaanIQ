import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DashboardAlertItemDto, DashboardExpiryHintsDto } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { formatDateOnlyIST } from '../utils/dashboardFormatters';

export interface BusinessAlertsProps {
  shopId: string;
  alerts: DashboardAlertItemDto[];
  expiryHints: DashboardExpiryHintsDto;
}

const ALERT_ROUTE_MAP: Partial<Record<DashboardAlertItemDto['code'], (shopId: string) => string>> =
  {
    OUT_OF_STOCK: (shopId) => `/app/${shopId}/inventory/low-stock`,
    LOW_STOCK: (shopId) => `/app/${shopId}/inventory/low-stock`,
    GRN_EXPIRY_HINT: (shopId) => `/app/${shopId}/purchases/history`,
    OVERDUE_RECEIVABLES: (shopId) => `/app/${shopId}/customers/aging`,
    OVERDUE_SUPPLIER_INVOICES: (shopId) => `/app/${shopId}/purchases`,
  };

export function BusinessAlerts({ shopId, alerts, expiryHints }: BusinessAlertsProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <Card className="flex h-full flex-col gap-4">
      <CardHeader>
        <CardTitle>{t('bi.alerts.title')}</CardTitle>
        <CardDescription>{t('bi.alerts.subtitle')}</CardDescription>
      </CardHeader>

      {alerts.length === 0 ? (
        <Alert variant="success">{t('bi.alerts.empty')}</Alert>
      ) : (
        <ul className="space-y-2">
          {alerts.map((alert) => {
            const hrefBuilder = ALERT_ROUTE_MAP[alert.code];
            return (
              <li
                key={alert.code}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      alert.severity === 'CRITICAL'
                        ? 'error'
                        : alert.severity === 'WARNING'
                          ? 'warning'
                          : 'default'
                    }
                  >
                    {formatIndianNumber(alert.count, locale)}
                  </Badge>
                  <div>
                    <p className="font-medium text-on-surface">
                      {t(`bi.alerts.items.${alert.code}`)}
                    </p>
                    {alert.amountMinor !== undefined && (
                      <p className="font-mono text-[11px] text-on-surface-variant tabular-nums">
                        {formatInrFromPaise(alert.amountMinor, locale)}
                      </p>
                    )}
                  </div>
                </div>
                {hrefBuilder && (
                  <Link
                    to={hrefBuilder(shopId)}
                    className="font-medium text-primary hover:underline"
                  >
                    {t('bi.alerts.viewDetails')}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="space-y-2 rounded-[var(--radius-md)] border border-outline-variant p-3">
        <p className="text-xs font-semibold text-on-surface">{expiryHints.label}</p>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant={expiryHints.expiredHintCount > 0 ? 'error' : 'default'}>
            {t('bi.expiry.expiredCount', { count: expiryHints.expiredHintCount })}
          </Badge>
          <Badge variant={expiryHints.expiringSoonHintCount > 0 ? 'warning' : 'default'}>
            {t('bi.expiry.soonCount', {
              count: expiryHints.expiringSoonHintCount,
              days: expiryHints.leadDays,
            })}
          </Badge>
        </div>

        {expiryHints.hints.length === 0 ? (
          <p className="text-xs text-on-surface-variant">{t('bi.expiry.empty')}</p>
        ) : (
          <ul className="divide-y divide-outline-variant/60 text-xs">
            {expiryHints.hints.slice(0, 5).map((hint, idx) => (
              <li
                key={`${hint.grnId}-${hint.productId}-${idx}`}
                className="flex items-center justify-between gap-2 py-1.5"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-on-surface">{hint.productName}</p>
                  <p className="font-mono text-[11px] text-on-surface-variant">
                    {hint.grnNumber}
                    {hint.batchNo ? ` · ${t('bi.expiry.batch', { batch: hint.batchNo })}` : ''}
                  </p>
                </div>
                <Badge variant={hint.isExpired ? 'error' : 'warning'}>
                  {t('bi.expiry.expiry', {
                    date: formatDateOnlyIST(hint.expiryDate, locale),
                  })}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-on-surface-variant">{t('bi.expiry.disclaimer')}</p>
      </div>
    </Card>
  );
}
