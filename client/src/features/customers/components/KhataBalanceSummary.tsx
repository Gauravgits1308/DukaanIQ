import { useTranslation } from 'react-i18next';
import type { CustomerLedgerSummaryDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Badge } from '../../../components/ui/Badge';
import { Card } from '../../../components/ui/Card';
import { formatPaiseToRupees } from '../../../lib/money';
import { CreditEligibilityCard, type CreditEligibilityCardProps } from './CreditEligibilityCard';

export interface KhataBalanceSummaryProps extends CreditEligibilityCardProps {
  ledgerSummary?: CustomerLedgerSummaryDto;
}

export function KhataBalanceSummary({ ledgerSummary, ...creditProps }: KhataBalanceSummaryProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <div className="space-y-4">
      <CreditEligibilityCard {...creditProps} />

      {ledgerSummary && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-on-surface">
              {t('ledgerView.periodSummary')}
            </h3>
            <Badge variant={ledgerSummary.reconciliation.reconciled ? 'success' : 'error'}>
              {ledgerSummary.reconciliation.reconciled
                ? t('ledgerView.reconciled')
                : t('ledgerView.discrepancy')}
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
              <p className="text-xs text-on-surface-variant">{t('ledgerView.openingBalance')}</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                {formatPaiseToRupees(ledgerSummary.openingBalanceMinor, locale)}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
              <p className="text-xs text-on-surface-variant">{t('ledgerView.totalDebitBaaki')}</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-error">
                +{formatPaiseToRupees(ledgerSummary.periodDebitMinor, locale)}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
              <p className="text-xs text-on-surface-variant">{t('ledgerView.totalCreditJama')}</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-primary">
                -{formatPaiseToRupees(ledgerSummary.periodCreditMinor, locale)}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
              <p className="text-xs text-on-surface-variant">{t('ledgerView.closingBalance')}</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                {formatPaiseToRupees(ledgerSummary.closingBalanceMinor, locale)}
              </p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
