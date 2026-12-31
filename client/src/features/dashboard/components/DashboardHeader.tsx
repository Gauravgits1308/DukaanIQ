import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import type { Locale } from '../../../config/env';
import { formatDateTimeIST } from '../../../lib/format';
import { formatDateOnlyIST } from '../utils/dashboardFormatters';

export interface DashboardHeaderProps {
  shopName: string;
  shopId: string;
  fromDate?: string;
  toDate?: string;
  dataUpdatedAt?: number;
  isFetching: boolean;
  onRefresh: () => void;
  showQuickBill?: boolean;
  quickBillPath?: string;
}

export function DashboardHeader({
  shopName,
  shopId,
  fromDate,
  toDate,
  dataUpdatedAt,
  isFetching,
  onRefresh,
  showQuickBill = true,
  quickBillPath,
}: DashboardHeaderProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const billTo = quickBillPath ?? `/app/${shopId}/pos`;

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-on-surface">
            {shopName || t('title')}
          </h1>
          <Badge variant="success">{t('bi.realDataBadge')}</Badge>
        </div>
        <p className="text-sm text-on-surface-variant">
          {t('bi.welcomeHeading')}
          {fromDate && toDate
            ? ` · ${t('bi.periodLabel')}: ${formatDateOnlyIST(fromDate, locale)} – ${formatDateOnlyIST(toDate, locale)}`
            : ''}
        </p>
        {dataUpdatedAt && dataUpdatedAt > 0 && (
          <p className="text-xs text-on-surface-variant">
            {t('bi.lastRefreshed', {
              time: formatDateTimeIST(dataUpdatedAt, locale),
            })}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          leftIcon="refresh"
          loading={isFetching}
          onClick={onRefresh}
        >
          {isFetching ? t('bi.refreshing') : t('bi.refresh')}
        </Button>
        {showQuickBill && (
          <Link to={billTo}>
            <Button variant="primary" size="sm" leftIcon="point_of_sale">
              {t('quickBill')}
            </Button>
          </Link>
        )}
      </div>
    </div>
  );
}
