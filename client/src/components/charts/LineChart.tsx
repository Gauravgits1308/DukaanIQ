import {
  CartesianGrid,
  Line,
  LineChart as RechartsLineChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BaseChart, type BaseChartProps } from './BaseChart';

export interface LineChartSeries {
  dataKey: string;
  name: string;
  color?: string;
  dashed?: boolean;
}

export interface LineChartProps<T extends object> extends Omit<
  BaseChartProps,
  'children' | 'empty'
> {
  data: T[];
  xKey: string;
  series: LineChartSeries[];
  valueFormatter?: (value: number) => string;
}

export function LineChart<T extends object>({
  data,
  xKey,
  series,
  valueFormatter,
  ...baseProps
}: LineChartProps<T>) {
  return (
    <BaseChart empty={data.length === 0} {...baseProps}>
      <RechartsLineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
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
          <Line
            key={s.dataKey}
            type="monotone"
            dataKey={s.dataKey}
            name={s.name}
            stroke={s.color ?? (idx === 0 ? 'var(--color-primary)' : 'var(--brand-saffron)')}
            strokeWidth={2}
            strokeDasharray={s.dashed ? '5 4' : undefined}
            dot={{ r: 3 }}
            activeDot={{ r: 5 }}
          />
        ))}
      </RechartsLineChart>
    </BaseChart>
  );
}
