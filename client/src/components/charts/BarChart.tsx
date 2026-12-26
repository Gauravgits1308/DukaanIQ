import { Bar, BarChart as RechartsBarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { BaseChart, type BaseChartProps } from './BaseChart';

export interface BarChartSeries {
  dataKey: string;
  name: string;
  color?: string;
}

export interface BarChartProps<T extends object> extends Omit<
  BaseChartProps,
  'children' | 'empty'
> {
  data: T[];
  xKey: string;
  series: BarChartSeries[];
  valueFormatter?: (value: number) => string;
}

export function BarChart<T extends object>({
  data,
  xKey,
  series,
  valueFormatter,
  ...baseProps
}: BarChartProps<T>) {
  return (
    <BaseChart empty={data.length === 0} {...baseProps}>
      <RechartsBarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
        <CartesianGrid
          stroke="var(--color-outline-variant)"
          strokeDasharray="3 3"
          vertical={false}
        />
        <XAxis
          dataKey={xKey}
          tick={{ fill: 'var(--color-on-surface-variant)', fontSize: 12 }}
          axisLine={{ stroke: 'var(--color-outline-variant)' }}
          tickLine={false}
        />
        <YAxis
          tick={{ fill: 'var(--color-on-surface-variant)', fontSize: 12 }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v) => (valueFormatter ? valueFormatter(Number(v)) : String(v))}
        />
        <Tooltip
          cursor={{ fill: 'var(--color-surface-container-low)' }}
          contentStyle={{
            backgroundColor: 'var(--color-surface)',
            borderColor: 'var(--color-outline-variant)',
            borderRadius: 8,
            color: 'var(--color-on-surface)',
            fontSize: 12,
          }}
          formatter={(value) =>
            valueFormatter ? valueFormatter(Number(value ?? 0)) : String(value ?? 0)
          }
        />
        {series.map((s, idx) => (
          <Bar
            key={s.dataKey}
            dataKey={s.dataKey}
            name={s.name}
            fill={s.color ?? (idx === 0 ? 'var(--color-primary)' : 'var(--brand-saffron)')}
            radius={[6, 6, 0, 0]}
          />
        ))}
      </RechartsBarChart>
    </BaseChart>
  );
}
