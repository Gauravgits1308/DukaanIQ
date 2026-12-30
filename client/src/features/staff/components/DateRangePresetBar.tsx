import { useTranslation } from 'react-i18next';
import { MAX_ACCOUNTABILITY_RANGE_DAYS } from '@dukaaniq/contracts';
import { cn } from '../../../lib/cn';
import { Alert } from '../../../components/feedback/Alert';
import {
  getPresetDateRange,
  validateAccountabilityRange,
  type AccountabilityPreset,
  type DateRangeValue,
} from '../utils/datePresets';

interface DateRangePresetBarProps {
  preset: AccountabilityPreset;
  range: DateRangeValue;
  onPresetChange: (preset: AccountabilityPreset, nextRange: DateRangeValue) => void;
  onCustomChange: (nextRange: DateRangeValue) => void;
}

const PRESETS: AccountabilityPreset[] = ['today', 'yesterday', 'last7', 'last30', 'custom'];

export function DateRangePresetBar({
  preset,
  range,
  onPresetChange,
  onCustomChange,
}: DateRangePresetBarProps) {
  const { t } = useTranslation('staff');
  const validationError = validateAccountabilityRange(range);

  return (
    <div className="space-y-2.5">
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label={t('accountability.periodLabel')}
      >
        {PRESETS.map((item) => {
          const active = preset === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => {
                if (item === 'custom') {
                  onPresetChange('custom', range);
                } else {
                  onPresetChange(item, getPresetDateRange(item));
                }
              }}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer',
                active
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface',
              )}
            >
              {t(`accountability.presets.${item}`)}
            </button>
          );
        })}
        <span className="ml-auto text-[11px] font-medium text-on-surface-variant">
          {t('accountability.timezoneBadge')}
        </span>
      </div>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-variant">
            {t('accountability.fromDate')}
            <input
              type="date"
              value={range.fromDate}
              onChange={(e) => onCustomChange({ ...range, fromDate: e.target.value })}
              className="rounded-[var(--radius-sm)] border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-variant">
            {t('accountability.toDate')}
            <input
              type="date"
              value={range.toDate}
              onChange={(e) => onCustomChange({ ...range, toDate: e.target.value })}
              className="rounded-[var(--radius-sm)] border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface"
            />
          </label>
        </div>
      )}

      {validationError && (
        <Alert variant="warning">
          {t(`accountability.validation.${validationError}`, {
            maxDays: MAX_ACCOUNTABILITY_RANGE_DAYS,
          })}
        </Alert>
      )}
    </div>
  );
}
