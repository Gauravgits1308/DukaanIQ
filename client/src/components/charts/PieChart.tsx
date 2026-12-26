import { Cell, Pie, PieChart as RechartsPieChart, Tooltip } from 'recharts';
import { BaseChart, type BaseChartProps } from './BaseChart';

export interface PieDatum {
  name: string;
  value: number;
  color?: string;
}

const DEFAULT_COLORS = [
  'var(--color-primary)',
  'var(--brand-saffron)',
  'var(--color-success)',
  'var(--color-outline)',
];

export interface PieChartProps extends Omit<BaseChartProps, 'children' | 'empty'> {
  data: PieDatum[];
  valueFormatter?: (value: number) => string;
}

export function PieChart({ data, valueFormatter, ...baseProps }: PieChartProps) {
  return (
    <BaseChart
      empty={data.length === 0}
      footer={
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {data.map((item, idx) => (
            <span key={item.name} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor: item.color ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length],
                }}
              />
              <span className="text-on-surface-variant">{item.name}</span>
              <span className="font-medium text-on-surface tabular-nums">
                {valueFormatter ? valueFormatter(item.value) : item.value}
              </span>
            </span>
          ))}
        </div>
      }
      {...baseProps}
    >
      <RechartsPieChart>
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
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius="52%"
          outerRadius="80%"
          paddingAngle={2}
        >
          {data.map((entry, idx) => (
            <Cell
              key={entry.name}
              fill={entry.color ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]}
            />
          ))}
        </Pie>
      </RechartsPieChart>
    </BaseChart>
  );
}
