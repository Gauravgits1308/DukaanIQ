import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { CustomerInsightSeverity, CustomerInsightType } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { formatPaiseToRupees } from '../../../lib/money';
import { getCustomerInsightsApi } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

function severityVariant(severity: CustomerInsightSeverity): 'error' | 'warning' | 'outline' {
  if (severity === 'CRITICAL') return 'error';
  if (severity === 'WARNING') return 'warning';
  return 'outline';
}

export function CustomerInsightsPage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = useCustomersBasePath();
  const { hasPermission } = useAuth();
  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');
  const canExport = hasPermission(shopId, 'customers.statements.export');

  const [asOfDate, setAsOfDate] = useState('');
  const [severity, setSeverity] = useState<CustomerInsightSeverity | 'ALL'>('ALL');
  const [type, setType] = useState<CustomerInsightType | 'ALL'>('ALL');

  const query = useQuery({
    queryKey: ['customers', shopId, 'insights', { asOfDate, severity, type }],
    queryFn: () =>
      getCustomerInsightsApi(shopId, {
        asOfDate: asOfDate || undefined,
        severity,
        type,
        limit: 50,
      }),
    enabled: Boolean(shopId && canReadLedger),
  });

  return (
    <CustomersAccessGuard permission="customers.ledger.read">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('insights.title')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('insights.subtitle')}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            leftIcon="refresh"
            loading={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t('actions.refresh')}
          </Button>
        </div>

        <CustomersSubNav />

        <Alert variant="info">{t('insights.readOnlyNotice')}</Alert>

        <Card className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Select
            label={t('insights.severityLabel')}
            value={severity}
            onChange={(e) => setSeverity(e.target.value as CustomerInsightSeverity | 'ALL')}
            options={[
              { value: 'ALL', label: t('insights.allSeverities') },
              { value: 'CRITICAL', label: t('insights.severities.CRITICAL') },
              { value: 'WARNING', label: t('insights.severities.WARNING') },
              { value: 'INFO', label: t('insights.severities.INFO') },
            ]}
          />
          <Select
            label={t('insights.typeLabel')}
            value={type}
            onChange={(e) => setType(e.target.value as CustomerInsightType | 'ALL')}
            options={[
              { value: 'ALL', label: t('insights.allTypes') },
              {
                value: 'SIGNIFICANT_OVERDUE_BALANCE',
                label: t('insights.types.SIGNIFICANT_OVERDUE_BALANCE'),
              },
              { value: 'CREDIT_LIMIT_EXCEEDED', label: t('insights.types.CREDIT_LIMIT_EXCEEDED') },
              {
                value: 'CREDIT_LIMIT_APPROACHING',
                label: t('insights.types.CREDIT_LIMIT_APPROACHING'),
              },
              {
                value: 'HIGH_OUTSTANDING_EXPOSURE',
                label: t('insights.types.HIGH_OUTSTANDING_EXPOSURE'),
              },
              {
                value: 'MULTIPLE_OVERDUE_RECEIVABLES',
                label: t('insights.types.MULTIPLE_OVERDUE_RECEIVABLES'),
              },
              {
                value: 'UNALLOCATED_ADVANCE_AVAILABLE',
                label: t('insights.types.UNALLOCATED_ADVANCE_AVAILABLE'),
              },
              {
                value: 'HIGH_OVERDUE_PROPORTION',
                label: t('insights.types.HIGH_OVERDUE_PROPORTION'),
              },
            ]}
          />
          <Input
            label={t('overviewDashboard.asOfDateLabel')}
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
          />
        </Card>

        {query.isLoading ? (
          <LoadingState />
        ) : query.isError ? (
          <ErrorState
            description={
              query.error instanceof Error ? query.error.message : t('errors.loadFailed')
            }
            onRetry={() => void query.refetch()}
          />
        ) : !query.data || query.data.items.length === 0 ? (
          <EmptyState
            icon="lightbulb"
            title={t('insights.emptyTitle')}
            description={t('insights.emptyDescription')}
          />
        ) : (
          <div className="space-y-3">
            {query.data.items.map((item, idx) => (
              <Card key={`${item.customerId}-${item.type}-${idx}`} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={severityVariant(item.severity)}>
                        {t(`insights.severities.${item.severity}`)}
                      </Badge>
                      <Badge variant="outline">{t(`insights.types.${item.type}`)}</Badge>
                    </div>
                    <h3 className="text-sm font-semibold text-on-surface">{item.title}</h3>
                    <p className="font-mono text-xs text-on-surface-variant">
                      {item.customerName} ({item.customerCode})
                    </p>
                  </div>
                  <span className="font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatPaiseToRupees(item.amountMinor, locale)}
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant">{item.explanation}</p>
                <p className="text-xs font-medium text-on-surface">
                  {t('insights.suggestedActionLabel')}: {item.suggestedAction}
                </p>
                <div className="flex flex-wrap gap-3 pt-1 text-xs">
                  <Link
                    to={`${base}/${item.customerId}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {t('actions.view')}
                  </Link>
                  <Link
                    to={`${base}/${item.customerId}/ledger`}
                    className="font-medium text-primary hover:underline"
                  >
                    {t('actions.viewLedger')}
                  </Link>
                  {canExport && (
                    <Link
                      to={`${base}/${item.customerId}/statement`}
                      className="font-medium text-primary hover:underline"
                    >
                      {t('statement.openLink')}
                    </Link>
                  )}
                  <Link
                    to={`${base}/reminders`}
                    className="font-medium text-primary hover:underline"
                  >
                    {t('tabs.reminders')}
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </CustomersAccessGuard>
  );
}
