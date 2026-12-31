import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { DailyTrendPointDto } from '@dukaaniq/contracts';
import { LineChart } from '../../../components/charts/LineChart';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatInrFromPaise } from '../../../lib/format';
import { formatShortChartDate } from '../utils/dashboardFormatters';

export interface SalesTrendChartProps {
  data: DailyTrendPointDto[];
}

export function SalesTrendChart({ data }: SalesTrendChartProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const hasActivity = data.some(
    (d) => d.grossSalesMinor > 0 || d.returnedSalesMinor > 0 || d.completedSalesCount > 0,
  );

  // Keep paise intact until chart tooltip/axis formatter divides cleanly for display only.
  const chartData = useMemo(
    () =>
      data.map((point) => ({
        dateLabel: formatShortChartDate(point.date),
        grossPaise: point.grossSalesMinor,
        netPaise: point.netSalesMinor,
      })),
    [data],
  );

  return (
    <Card className="flex h-full flex-col gap-3">
      <CardHeader>
        <CardTitle>{t('bi.trend.title')}</CardTitle>
        <CardDescription>{t('bi.trend.subtitle')}</CardDescription>
      </CardHeader>

      {!hasActivity ? (
        <EmptyState icon="show_chart" title={t('bi.trend.empty')} className="flex-1 py-8" />
      ) : (
        <LineChart
          data={chartData}
          xKey="dateLabel"
          height={250}
          series={[
            {
              dataKey: 'grossPaise',
              name: t('bi.trend.grossSeries'),
              color: 'var(--color-primary)',
            },
            {
              dataKey: 'netPaise',
              name: t('bi.trend.netSeries'),
              color: 'var(--brand-saffron)',
              dashed: true,
            },
          ]}
          valueFormatter={(val) => formatInrFromPaise(Math.round(val), locale)}
        />
      )}
    </Card>
  );
}
