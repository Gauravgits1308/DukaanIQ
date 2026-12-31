import { useTranslation } from 'react-i18next';
import type { DashboardProfitabilityDto } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { formatNullablePercent } from '../utils/dashboardFormatters';

export interface ProfitabilityCardProps {
  profitability: DashboardProfitabilityDto;
}

export function ProfitabilityCard({ profitability }: ProfitabilityCardProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const rows = [
    {
      label: t('bi.profitability.netTaxableRevenue'),
      value: formatInrFromPaise(profitability.netTaxableRevenueMinor, locale),
    },
    {
      label: t('bi.profitability.knownNetRevenue'),
      value: formatInrFromPaise(profitability.knownNetTaxableRevenueMinor, locale),
    },
    {
      label: t('bi.profitability.netKnownCogs'),
      value: formatInrFromPaise(profitability.netKnownCogsMinor, locale),
    },
    {
      label: t('bi.profitability.knownGrossProfit'),
      value: formatInrFromPaise(profitability.knownGrossProfitMinor, locale),
      emphasize: true,
    },
  ];

  return (
    <Card className="flex h-full flex-col gap-4">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>{t('bi.profitability.title')}</CardTitle>
          <CardDescription>{t('bi.profitability.subtitle')}</CardDescription>
        </div>
        <Badge
          variant={
            profitability.costCoveragePercent === null
              ? 'default'
              : profitability.hasUnknownCosts
                ? 'warning'
                : 'success'
          }
        >
          {t('bi.profitability.costCoverage')}:{' '}
          {formatNullablePercent(profitability.costCoveragePercent, locale)}
        </Badge>
      </CardHeader>

      {profitability.hasUnknownCosts && (
        <Alert variant="warning" title={t('bi.profitability.incompleteBannerTitle')}>
          <p className="text-xs">{t('bi.profitability.incompleteBannerBody')}</p>
          <p className="mt-1 text-xs font-medium tabular-nums">
            {t('bi.profitability.unknownLines', {
              count: profitability.unknownCostLineCount,
            })}{' '}
            ({formatInrFromPaise(profitability.unknownCostSalesMinor, locale)})
          </p>
        </Alert>
      )}

      <div className="divide-y divide-outline-variant/60 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-2 py-2">
            <span className="text-on-surface-variant">{row.label}</span>
            <span
              className={
                row.emphasize
                  ? 'font-mono text-base font-bold text-primary tabular-nums'
                  : 'font-mono font-medium text-on-surface tabular-nums'
              }
            >
              {row.value}
            </span>
          </div>
        ))}
        <div className="flex items-center justify-between gap-2 py-2">
          <span className="text-on-surface-variant">{t('bi.profitability.knownGrossMargin')}</span>
          <span className="font-mono font-semibold text-on-surface tabular-nums">
            {profitability.knownGrossMarginPercent === null
              ? t('bi.profitability.unavailableMargin')
              : formatNullablePercent(profitability.knownGrossMarginPercent, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 py-2 text-xs">
          <span className="text-on-surface-variant">{t('bi.profitability.costCoverage')}</span>
          <span className="tabular-nums text-on-surface-variant">
            {formatNullablePercent(profitability.costCoveragePercent, locale)} (
            {formatIndianNumber(
              profitability.totalEligibleSaleLineCount - profitability.unknownCostLineCount,
              locale,
            )}
            /{formatIndianNumber(profitability.totalEligibleSaleLineCount, locale)})
          </span>
        </div>
      </div>

      <p className="mt-auto text-[11px] text-on-surface-variant">
        {t('bi.profitability.costBasisNote')}
      </p>
    </Card>
  );
}
