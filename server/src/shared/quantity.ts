import { AppError } from './errors/AppError.js';

/**
 * Quantities are stored as integer milli-units (1.000 = 1000) to avoid IEEE 754
 * floating-point drift on fractional Indian kirana units (e.g., 0.250 kg, 1.500 L).
 */
export const QUANTITY_SCALE = 1000;

export function toMilliUnits(quantity: number): number {
  if (!Number.isFinite(quantity)) {
    throw new AppError('Quantity must be a finite number.', 400, 'VALIDATION_ERROR');
  }
  const scaled = quantity * QUANTITY_SCALE;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6) {
    throw new AppError('Quantity supports at most 3 decimal places.', 400, 'VALIDATION_ERROR');
  }
  if (!Number.isSafeInteger(rounded)) {
    throw new AppError('Quantity is out of supported range.', 400, 'VALIDATION_ERROR');
  }
  return rounded;
}

export function fromMilliUnits(milli: number): number {
  return Math.round(milli) / QUANTITY_SCALE;
}

export function assertUnitQuantityAllowed(milli: number, allowFractional: boolean): void {
  if (!allowFractional && milli % QUANTITY_SCALE !== 0) {
    throw new AppError(
      'This unit requires whole-number quantities (decimals not allowed).',
      400,
      'VALIDATION_ERROR',
    );
  }
}
