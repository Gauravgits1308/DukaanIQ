import { useTranslation } from 'react-i18next';
import type { Locale } from '../../../config/env';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatPaiseToRupees } from '../../../lib/money';

export interface CreditEligibilityCardProps {
  creditEnabled: boolean;
  creditLimitMinor: number | null;
  creditPeriodDays: number | null;
  grossOutstandingMinor: number;
  unallocatedAdvanceMinor: number;
  availableCreditMinor: number;
  isOverdue: boolean;
  overdueAmountMinor?: number;
  overdueCount?: number;
  title?: string;
}

export function CreditEligibilityCard({
  creditEnabled,
  creditLimitMinor,
  creditPeriodDays,
  grossOutstandingMinor,
  unallocatedAdvanceMinor,
  availableCreditMinor,
  isOverdue,
  overdueAmountMinor,
  overdueCount,
  title,
}: CreditEligibilityCardProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <Card className="space-y-4">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{title ?? t('credit.summaryTitle')}</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={creditEnabled ? 'success' : 'outline'}>
            {creditEnabled ? t('credit.enabled') : t('credit.disabled')}
          </Badge>
          {isOverdue && <Badge variant="error">{t('status.overdue')}</Badge>}
        </div>
      </CardHeader>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-xs font-medium text-on-surface-variant">
            {t('fields.grossOutstanding')}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-on-surface">
            {formatPaiseToRupees(grossOutstandingMinor, locale)}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-xs font-medium text-on-surface-variant">
            {t('fields.unallocatedAdvance')}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-primary">
            {formatPaiseToRupees(unallocatedAdvanceMinor, locale)}
          </p>
          <p className="mt-0.5 text-[11px] text-on-surface-variant">
            {t('credit.advanceSeparateHint')}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-xs font-medium text-on-surface-variant">{t('fields.creditLimit')}</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-on-surface">
            {creditLimitMinor === null
              ? t('credit.limitNotConfigured')
              : formatPaiseToRupees(creditLimitMinor, locale)}
          </p>
          {creditLimitMinor === null && (
            <p className="mt-0.5 text-[11px] text-warning">{t('credit.nullLimitHint')}</p>
          )}
        </div>

        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <p className="text-xs font-medium text-on-surface-variant">
            {t('fields.availableCredit')}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-on-surface">
            {formatPaiseToRupees(availableCreditMinor, locale)}
          </p>
          <p className="mt-0.5 text-[11px] text-on-surface-variant">
            {creditPeriodDays !== null
              ? t('credit.periodDays', { days: creditPeriodDays })
              : t('credit.periodUsesShopDefault')}
          </p>
        </div>
      </div>

      {isOverdue && (overdueAmountMinor !== undefined || overdueCount !== undefined) && (
        <div className="rounded-[var(--radius-md)] border border-error/30 bg-error-container px-3 py-2 text-xs text-on-error-container">
          {t('credit.overdueBanner', {
            amount: formatPaiseToRupees(overdueAmountMinor ?? 0, locale),
            count: overdueCount ?? 0,
          })}
        </div>
      )}
    </Card>
  );
}
