import { useCallback, useRef } from 'react';
import { ApiClientError } from '../../../lib/apiClient';

/**
 * Generates an idempotency key safe for DukaanIQ's backend header regex.
 */
export function generatePurchaseIdempotencyKey(prefix = 'kh'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Maintains ONE stable idempotency key per logical mutation attempt.
 * The same key is reused across retries (including network timeouts) and
 * only rotated after confirmed completion or explicit reset.
 */
export function useStableIdempotencyKey(prefix: string) {
  const keyRef = useRef<string>(generatePurchaseIdempotencyKey(prefix));

  const getKey = useCallback(() => keyRef.current, []);
  const rotateKey = useCallback(() => {
    keyRef.current = generatePurchaseIdempotencyKey(prefix);
    return keyRef.current;
  }, [prefix]);

  return { getKey, rotateKey };
}

/**
 * Parses a decimal rupee input string (e.g. "218.50") into integer paise (21850)
 * strictly using string manipulation — zero floating-point multiplication.
 */
export function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '');
  if (cleaned === '') return 0;
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  if (!/^\d+(\.\d{0,2})?$/.test(unsigned)) return null;
  const [rupeePart = '0', paisePart = ''] = unsigned.split('.');
  const paisePadded = (paisePart + '00').slice(0, 2);
  const value = Number(rupeePart) * 100 + Number(paisePadded);
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}

export function formatPaiseInputValue(paise: number): string {
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${paise < 0 ? '-' : ''}${rupees}.${rem}`;
}

export function todayIstIsoDate(): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/**
 * Classifies API/network errors into user-safe messages, explicitly warning against
 * assuming a timed-out mutation failed before reconciling server state.
 */
export function describePurchaseError(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401) return error.message || 'Session expired. Please sign in again.';
    if (error.status === 403)
      return error.message || 'You do not have permission for this Kharidari action.';
    if (error.status === 503 && error.code === 'TRANSACTIONS_REQUIRED') {
      return 'Database transactions are required for this operation. Please contact support.';
    }
    return error.message || fallback;
  }
  if (error instanceof TypeError) {
    return 'Network interruption occurred. Do not re-create this record blindly — retry with the same form to safely reconcile server state.';
  }
  if (error instanceof Error) return error.message || fallback;
  return fallback;
}
