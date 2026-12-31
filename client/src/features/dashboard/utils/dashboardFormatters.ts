import { MAX_REPORTS_RANGE_DAYS } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise, formatPercent } from '../../../lib/format';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getTodayIstDateOnly(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function shiftIstDateOnly(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + deltaDays)).toISOString().slice(0, 10);
}

export function isValidCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

export type CustomRangeValidationError = 'missing' | 'invalid' | 'order' | 'maxRange' | null;

export function validateCustomDateRange(
  fromDate: string,
  toDate: string,
): CustomRangeValidationError {
  const from = fromDate.trim();
  const to = toDate.trim();
  if (!from || !to) return 'missing';
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to)) return 'invalid';
  const start = new Date(`${from}T00:00:00.000+05:30`).getTime();
  const end = new Date(`${to}T00:00:00.000+05:30`).getTime();
  if (start > end) return 'order';
  const inclusiveDays = Math.round((end - start) / DAY_MS) + 1;
  if (inclusiveDays > MAX_REPORTS_RANGE_DAYS) return 'maxRange';
  return null;
}

/**
 * Formats an integer-paise amount for INR display, returning a neutral dash when null.
 */
export function formatNullableInr(amountMinor: number | null, locale: Locale): string {
  if (amountMinor === null) return '—';
  return formatInrFromPaise(amountMinor, locale);
}

/**
 * Formats a percentage value (0..100 scale, 2 dp), returning a neutral dash when null.
 */
export function formatNullablePercent(value: number | null, locale: Locale): string {
  if (value === null) return '—';
  return formatPercent(value, locale, { maximumFractionDigits: 2 });
}

/**
 * Formats a signed YYYY-MM-DD business date (IST) as short DD/MM label for chart axes.
 */
export function formatShortChartDate(isoDateOnly: string): string {
  if (!ISO_DATE_RE.test(isoDateOnly)) return isoDateOnly;
  const [, month, day] = isoDateOnly.split('-');
  return `${day}/${month}`;
}

/**
 * Formats a YYYY-MM-DD date string strictly as DD/MM/YYYY.
 */
export function formatDateOnlyIST(isoDateOnly: string, locale: Locale): string {
  if (!isValidCalendarDate(isoDateOnly)) return '—';
  return formatDateIST(`${isoDateOnly}T12:00:00.000+05:30`, locale);
}

export function getDeltaTone(
  diff: number,
  options?: { invert?: boolean },
): 'positive' | 'negative' | 'neutral' {
  if (diff === 0) return 'neutral';
  const isUp = diff > 0;
  if (options?.invert) return isUp ? 'negative' : 'positive';
  return isUp ? 'positive' : 'negative';
}
