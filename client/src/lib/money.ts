import type { Locale } from '../config/env';

const RUPEE_INPUT_REGEX = /^\d+(?:\.\d{1,2})?$/;
const MAX_SAFE_PAISE_BIG = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Parses a user-entered INR decimal string into non-negative integer paise
 * using pure string + BigInt arithmetic (zero floating-point math).
 *
 * Rejects malformed strings, negative numbers, >2 decimal places, and overflow.
 */
export function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned || !RUPEE_INPUT_REGEX.test(cleaned)) {
    return null;
  }
  const [rupeePart = '0', fracPart = ''] = cleaned.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const paiseBig = BigInt(rupeePart) * 100n + BigInt(paddedFrac);
  if (paiseBig < 0n || paiseBig > MAX_SAFE_PAISE_BIG) {
    return null;
  }
  return Number(paiseBig);
}

/**
 * Formats integer paise into an exact Indian-grouped INR currency string
 * using pure BigInt arithmetic (zero floating-point conversion).
 *
 * Example: 12345678 -> "₹1,23,456.78", 1 -> "₹0.01", 0 -> "₹0.00"
 */
export function formatPaiseToRupees(
  amountPaise: number,
  _locale: Locale = 'en',
  options?: { includeSymbol?: boolean },
): string {
  if (!Number.isSafeInteger(amountPaise)) {
    throw new RangeError('Amount must be a safe integer in paise.');
  }
  const big = BigInt(amountPaise);
  const isNegative = big < 0n;
  const abs = isNegative ? -big : big;
  const rupees = (abs / 100n).toString();
  const paise = (abs % 100n).toString().padStart(2, '0');

  let grouped = rupees;
  if (rupees.length > 3) {
    const lastThree = rupees.slice(-3);
    const rest = rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${rest},${lastThree}`;
  }

  const symbol = options?.includeSymbol === false ? '' : '₹';
  return `${isNegative ? '-' : ''}${symbol}${grouped}.${paise}`;
}

/**
 * Formats integer paise into a plain ungrouped decimal string for form inputs
 * (e.g. 150050 -> "1500.50", 0 -> "0.00").
 */
export function formatPaiseForInput(amountPaise: number): string {
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 0) {
    return '';
  }
  const big = BigInt(amountPaise);
  const rupees = (big / 100n).toString();
  const paise = (big % 100n).toString().padStart(2, '0');
  return `${rupees}.${paise}`;
}

/**
 * Triggers a client-side UTF-8 CSV download from server-returned CSV text.
 */
export function downloadCsvText(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
