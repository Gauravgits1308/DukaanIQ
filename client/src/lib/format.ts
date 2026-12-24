import type { Locale } from '../config/env';

function intlLocale(locale: Locale): string {
  return locale === 'hi' ? 'hi-IN' : 'en-IN';
}

/**
 * Formats integer minor units (paise) into INR using the Indian numbering system (lakh/crore).
 * Using integer paise avoids floating-point precision bugs in billing and inventory math.
 */
export function formatInrFromPaise(amountPaise: number, locale: Locale = 'en'): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountPaise / 100);
}

/**
 * Formats counts/quantities using Indian digit grouping (e.g., 1,23,456).
 */
export function formatIndianNumber(value: number, locale: Locale = 'en'): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(value);
}
