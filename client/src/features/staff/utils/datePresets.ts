import { MAX_ACCOUNTABILITY_RANGE_DAYS } from '@dukaaniq/contracts';

export type AccountabilityPreset = 'today' | 'yesterday' | 'last7' | 'last30' | 'custom';

export interface DateRangeValue {
  fromDate: string;
  toDate: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function getTodayIstDateOnly(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function shiftIstDateOnly(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + deltaDays)).toISOString().slice(0, 10);
}

export function getPresetDateRange(
  preset: Exclude<AccountabilityPreset, 'custom'>,
  now: Date = new Date(),
): DateRangeValue {
  const today = getTodayIstDateOnly(now);
  if (preset === 'today') return { fromDate: today, toDate: today };
  if (preset === 'yesterday') {
    const y = shiftIstDateOnly(today, -1);
    return { fromDate: y, toDate: y };
  }
  if (preset === 'last30') {
    return { fromDate: shiftIstDateOnly(today, -29), toDate: today };
  }
  return { fromDate: shiftIstDateOnly(today, -6), toDate: today };
}

function isValidIsoDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

export type DateRangeValidationError = 'invalidFormat' | 'fromAfterTo' | 'exceedsMaxRange' | null;

export function validateAccountabilityRange(range: DateRangeValue): DateRangeValidationError {
  if (!isValidIsoDateOnly(range.fromDate) || !isValidIsoDateOnly(range.toDate)) {
    return 'invalidFormat';
  }
  const fromUtc = new Date(`${range.fromDate}T00:00:00.000+05:30`).getTime();
  const toUtc = new Date(`${range.toDate}T00:00:00.000+05:30`).getTime();
  if (fromUtc > toUtc) return 'fromAfterTo';
  const days = Math.round((toUtc - fromUtc) / DAY_MS) + 1;
  if (days > MAX_ACCOUNTABILITY_RANGE_DAYS) return 'exceedsMaxRange';
  return null;
}
