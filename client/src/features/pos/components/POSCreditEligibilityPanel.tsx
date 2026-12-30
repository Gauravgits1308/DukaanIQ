import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { getCustomerSummaryApi } from '../../customers/api/customersApi';
import { formatPaiseToRupees } from '../../../lib/money';

export interface POSCreditEligibilityPanelProps {
  shopId: string;
  customerId: string;
}

export function POSCreditEligibilityPanel({ shopId, customerId }: POSCreditEligibilityPanelProps) {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const query = useQuery({
    queryKey: ['customers', shopId, 'summary', customerId],
    queryFn: () => getCustomerSummaryApi(shopId, customerId),
    enabled: Boolean(shopId && customerId),
  });

  if (query.isLoading) {
    return <LoadingState />;
  }

  if (query.isError || !query.data) {
    return (
      <Alert variant="error">
        {query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
      </Alert>
    );
  }

  const { status, credit } = query.data;
  const limitNotConfigured = credit.effectiveCreditLimitMinor === null;

  return (
    <div className="space-y-2.5 rounded-[var(--radius-md)] border border-outline-variant bg-surface p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-on-surface">{t('credit.eligibilityTitle')}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={credit.canExtendCreditWithoutOverride ? 'success' : 'error'}>
            {credit.canExtendCreditWithoutOverride ? t('credit.eligible') : t('credit.blocked')}
          </Badge>
          {credit.isOverdue && <Badge variant="error">{t('credit.overdue')}</Badge>}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div>
          <dt className="text-[11px] text-on-surface-variant">{t('credit.grossOutstanding')}</dt>
          <dd className="font-mono font-semibold tabular-nums text-on-surface">
            {formatPaiseToRupees(credit.grossOutstandingMinor, locale)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-on-surface-variant">{t('credit.unallocatedAdvance')}</dt>
          <dd className="font-mono font-semibold tabular-nums text-primary">
            {formatPaiseToRupees(credit.unallocatedAdvanceMinor, locale)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-on-surface-variant">{t('credit.creditLimit')}</dt>
          <dd className="font-mono font-semibold tabular-nums text-on-surface">
            {limitNotConfigured
              ? t('credit.limitNotConfigured')
              : formatPaiseToRupees(credit.effectiveCreditLimitMinor!, locale)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-on-surface-variant">{t('credit.availableCredit')}</dt>
          <dd className="font-mono font-semibold tabular-nums text-on-surface">
            {formatPaiseToRupees(credit.availableCreditMinor, locale)}
          </dd>
        </div>
      </dl>

      {status === 'ARCHIVED' && <Alert variant="error">{t('credit.customerArchived')}</Alert>}
      {status === 'ON_HOLD' && <Alert variant="warning">{t('credit.customerOnHold')}</Alert>}
      {!credit.creditEnabled && <Alert variant="warning">{t('credit.creditDisabled')}</Alert>}
      {limitNotConfigured && <Alert variant="warning">{t('credit.limitNotConfiguredHint')}</Alert>}
      {credit.isOverdue && (
        <Alert variant="warning">
          {t('credit.overdueWarning', {
            amount: formatPaiseToRupees(credit.overdueAmountMinor, locale),
            count: credit.overdueCount,
          })}
        </Alert>
      )}
      <p className="text-[11px] text-on-surface-variant">{t('credit.overridesBlockedNotice')}</p>
    </div>
  );
}
