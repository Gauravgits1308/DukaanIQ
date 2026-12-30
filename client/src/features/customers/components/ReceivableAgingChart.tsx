import { useTranslation } from 'react-i18next';
import type { CustomerAgingBucketTotalsDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { BarChart } from '../../../components/charts/BarChart';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatPaiseToRupees } from '../../../lib/money';

export interface ReceivableAgingChartProps {
  buckets: CustomerAgingBucketTotalsDto;
  title?: string;
}

export function ReceivableAgingChart({ buckets, title }: ReceivableAgingChartProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const chartData = [
    { bucket: t('aging.buckets.NOT_DUE'), amountMinor: buckets.notDueMinor },
    { bucket: t('aging.buckets.1_30'), amountMinor: buckets.days1To30Minor },
    { bucket: t('aging.buckets.31_60'), amountMinor: buckets.days31To60Minor },
    { bucket: t('aging.buckets.61_90'), amountMinor: buckets.days61To90Minor },
    { bucket: t('aging.buckets.90_PLUS'), amountMinor: buckets.days90PlusMinor },
  ];

  return (
    <Card className="space-y-3">
      <CardHeader>
        <CardTitle>{title ?? t('aging.chartTitle')}</CardTitle>
      </CardHeader>
      <BarChart
        data={chartData}
        xKey="bucket"
        series={[{ dataKey: 'amountMinor', name: t('fields.grossOutstanding') }]}
        valueFormatter={(val) => formatPaiseToRupees(Math.trunc(val), locale)}
      />
    </Card>
  );
}
