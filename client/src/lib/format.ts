import type { Locale } from '../config/env';

export const INDIA_TIMEZONE = 'Asia/Kolkata';

export type MeasurementUnit =
  'kg' | 'g' | 'litre' | 'ml' | 'piece' | 'dozen' | 'packet' | 'carton' | 'box';

const UNIT_LABELS: Record<Locale, Record<MeasurementUnit, string>> = {
  en: {
    kg: 'kg',
    g: 'g',
    litre: 'L',
    ml: 'ml',
    piece: 'pc',
    dozen: 'doz',
    packet: 'pkt',
    carton: 'ctn',
    box: 'box',
  },
  hi: {
    kg: 'किग्रा',
    g: 'ग्राम',
    litre: 'लीटर',
    ml: 'मि.ली.',
    piece: 'पीस',
    dozen: 'दर्जन',
    packet: 'पैकेट',
    carton: 'कार्टन',
    box: 'बॉक्स',
  },
};

function intlLocale(locale: Locale): string {
  return locale === 'hi' ? 'hi-IN' : 'en-IN';
}

function assertIntegerPaise(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer in paise.`);
  }
}

/**
 * Adds integer minor-unit amounts (paise) safely without floating-point accumulation errors.
 */
export function addPaise(...amounts: number[]): number {
  let total = 0;
  for (const amount of amounts) {
    assertIntegerPaise(amount, 'Amount');
    total += amount;
    assertIntegerPaise(total, 'Sum');
  }
  return total;
}

/**
 * Multiplies an integer unit price (paise) by a finite quantity, rounding once to nearest paise.
 */
export function multiplyPaise(unitPaise: number, quantity: number): number {
  assertIntegerPaise(unitPaise, 'Unit price');
  if (!Number.isFinite(quantity)) {
    throw new RangeError('Quantity must be a finite number.');
  }
  const result = Math.round(unitPaise * quantity);
  assertIntegerPaise(result, 'Line total');
  return result;
}

/**
 * Formats integer minor units (paise) into INR using the Indian numbering system (lakh/crore).
 * Using integer paise avoids floating-point precision bugs in billing and inventory math.
 */
export function formatInrFromPaise(
  amountPaise: number,
  locale: Locale = 'en',
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number },
): string {
  assertIntegerPaise(amountPaise, 'Amount');
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: options?.minimumFractionDigits ?? 2,
    maximumFractionDigits: options?.maximumFractionDigits ?? 2,
  }).format(amountPaise / 100);
}

/**
 * Formats counts/quantities using Indian digit grouping (e.g., 1,23,456).
 */
export function formatIndianNumber(value: number, locale: Locale = 'en'): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(value);
}

/**
 * Formats a date/timestamp strictly as DD/MM/YYYY in the Asia/Kolkata (IST) timezone.
 */
export function formatDateIST(input: Date | string | number, _locale: Locale = 'en'): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: INDIA_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);

  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  return `${day}/${month}/${year}`;
}

/**
 * Formats a date/timestamp in Asia/Kolkata (IST) as "DD/MM/YYYY, HH:MM am/pm IST".
 */
export function formatDateTimeIST(input: Date | string | number, locale: Locale = 'en'): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const time = new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: INDIA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);

  return `${formatDateIST(date, locale)}, ${time} IST`;
}

/**
 * Formats a percentage value (pass `isRatio: true` for 0.186 -> 18.6%).
 */
export function formatPercent(
  value: number,
  locale: Locale = 'en',
  options?: { isRatio?: boolean; maximumFractionDigits?: number; showSign?: boolean },
): string {
  const ratio = options?.isRatio ? value : value / 100;
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'percent',
    maximumFractionDigits: options?.maximumFractionDigits ?? 1,
    signDisplay: options?.showSign ? 'exceptZero' : 'auto',
  }).format(ratio);
}

/**
 * Formats a quantity paired with its localized Indian retail measurement unit.
 */
export function formatQuantity(
  value: number,
  unit: MeasurementUnit,
  locale: Locale = 'en',
): string {
  return `${formatIndianNumber(value, locale)} ${UNIT_LABELS[locale][unit]}`;
}
