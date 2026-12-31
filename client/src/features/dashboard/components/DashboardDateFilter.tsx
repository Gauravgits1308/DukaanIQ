import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DashboardPreset } from '@dukaaniq/contracts';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { cn } from '../../../lib/cn';
import type { DashboardFilterParams } from '../api/dashboardApi';
import {
  getTodayIstDateOnly,
  shiftIstDateOnly,
  validateCustomDateRange,
} from '../utils/dashboardFormatters';

const PRESETS: DashboardPreset[] = [
  'today',
  'yesterday',
  'last7',
  'last30',
  'thisMonth',
  'previousMonth',
  'custom',
];

export interface DashboardDateFilterProps {
  value: DashboardFilterParams;
  onChange: (next: DashboardFilterParams) => void;
}

export function DashboardDateFilter({ value, onChange }: DashboardDateFilterProps) {
  const { t } = useTranslation('dashboard');
  const today = getTodayIstDateOnly();
  const [draftFrom, setDraftFrom] = useState(value.fromDate ?? shiftIstDateOnly(today, -6));
  const [draftTo, setDraftTo] = useState(value.toDate ?? today);
  const [customMode, setCustomMode] = useState(value.preset === 'custom');
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const handlePresetClick = (preset: DashboardPreset) => {
    setErrorKey(null);
    if (preset === 'custom') {
      setCustomMode(true);
      return;
    }
    setCustomMode(false);
    onChange({ preset });
  };

  const handleApplyCustom = () => {
    const err = validateCustomDateRange(draftFrom, draftTo);
    if (err === 'missing') {
      setErrorKey('bi.customDate.errorMissing');
      return;
    }
    if (err === 'invalid') {
      setErrorKey('bi.customDate.errorInvalid');
      return;
    }
    if (err === 'order') {
      setErrorKey('bi.customDate.errorOrder');
      return;
    }
    if (err === 'maxRange') {
      setErrorKey('bi.customDate.errorMaxRange');
      return;
    }
    setErrorKey(null);
    onChange({ preset: 'custom', fromDate: draftFrom.trim(), toDate: draftTo.trim() });
  };

  const activePreset = customMode ? 'custom' : value.preset;

  return (
    <div className="space-y-3 rounded-[var(--radius-lg)] border border-outline-variant bg-surface p-3 shadow-[var(--shadow-card)]">
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label={t('bi.periodLabel')}
      >
        {PRESETS.map((preset) => {
          const isActive = activePreset === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => handlePresetClick(preset)}
              aria-pressed={isActive}
              className={cn(
                'cursor-pointer rounded-[var(--radius-full)] px-3 py-1.5 text-xs font-medium transition-colors',
                isActive
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface',
              )}
            >
              {t(`bi.presets.${preset}`)}
            </button>
          );
        })}
      </div>

      {customMode && (
        <div className="flex flex-col gap-3 border-t border-outline-variant pt-3 sm:flex-row sm:items-end">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              type="date"
              label={t('bi.customDate.from')}
              value={draftFrom}
              max={today}
              onChange={(e) => {
                setDraftFrom(e.target.value);
                if (errorKey) setErrorKey(null);
              }}
            />
            <Input
              type="date"
              label={t('bi.customDate.to')}
              value={draftTo}
              max={today}
              onChange={(e) => {
                setDraftTo(e.target.value);
                if (errorKey) setErrorKey(null);
              }}
            />
          </div>
          <Button variant="primary" size="sm" onClick={handleApplyCustom}>
            {t('bi.customDate.apply')}
          </Button>
        </div>
      )}

      {errorKey && (
        <p role="alert" className="text-xs font-medium text-error">
          {t(errorKey)}
        </p>
      )}
    </div>
  );
}
