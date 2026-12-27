import type {
  BillCalculationResultDto,
  ComputedLineDto,
  DiscountInput,
  GstSlab,
  InvoiceDocumentType,
  TaxConfig,
  TaxSummarySlabDto,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { QUANTITY_SCALE } from '../../shared/quantity.js';

const QTY_SCALE_BIGINT = BigInt(QUANTITY_SCALE);
const BPS_SCALE_BIGINT = 10_000n;
const HUNDRED_BIGINT = 100n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function assertSafePaise(value: bigint, label: string): number {
  if (value < 0n) {
    throw new AppError(`${label} cannot be negative.`, 400, 'VALIDATION_ERROR');
  }
  if (value > MAX_SAFE_BIGINT) {
    throw new AppError(`${label} exceeds safe integer range.`, 400, 'VALIDATION_ERROR');
  }
  return Number(value);
}

/**
 * Exact integer half-up division for non-negative numerator and positive denominator.
 * Zero floating-point operations.
 */
export function roundDivHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new AppError('Division denominator must be positive.', 400, 'VALIDATION_ERROR');
  }
  if (numerator < 0n) {
    throw new AppError('Numerator must be non-negative.', 400, 'VALIDATION_ERROR');
  }
  return (numerator + denominator / 2n) / denominator;
}

/**
 * Computes line gross amount in integer paise from unit price (paise) and qty (milli-units).
 */
export function computeLineGrossMinor(unitPriceMinor: number, qtyMilli: number): number {
  if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0) {
    throw new AppError(
      'Unit price must be a non-negative integer in paise.',
      400,
      'VALIDATION_ERROR',
    );
  }
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli <= 0) {
    throw new AppError(
      'Quantity must be a positive integer in milli-units.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return assertSafePaise(
    roundDivHalfUp(BigInt(unitPriceMinor) * BigInt(qtyMilli), QTY_SCALE_BIGINT),
    'Line gross amount',
  );
}

/**
 * Resolves a flat (paise) or percentage (basis points) discount against a base amount in paise.
 */
export function resolveDiscountMinor(baseMinor: number, discount?: DiscountInput): number {
  if (!discount) return 0;
  if (!Number.isSafeInteger(baseMinor) || baseMinor < 0) {
    throw new AppError(
      'Discount base must be a non-negative integer in paise.',
      400,
      'VALIDATION_ERROR',
    );
  }

  if (discount.type === 'FLAT') {
    if (!Number.isSafeInteger(discount.amountMinor) || discount.amountMinor < 0) {
      throw new AppError(
        'Flat discount must be a non-negative integer in paise.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (discount.amountMinor > baseMinor) {
      throw new AppError('Discount cannot exceed line or bill amount.', 400, 'VALIDATION_ERROR');
    }
    return discount.amountMinor;
  }

  if (
    !Number.isSafeInteger(discount.basisPoints) ||
    discount.basisPoints < 0 ||
    discount.basisPoints > 10_000
  ) {
    throw new AppError(
      'Discount percentage must be between 0 and 10000 bps.',
      400,
      'VALIDATION_ERROR',
    );
  }

  return assertSafePaise(
    roundDivHalfUp(BigInt(baseMinor) * BigInt(discount.basisPoints), BPS_SCALE_BIGINT),
    'Discount amount',
  );
}

/**
 * Deterministically allocates a bill-level discount (in paise) across line bases
 * using the largest-remainder (Hamilton) method in exact integer arithmetic.
 *
 * Tie-breaking: higher exact remainder first; if equal, lower original line index first.
 * Invariant: sum(result) === billDiscountMinor strictly.
 */
export function allocateBillDiscountLargestRemainder(
  lineBasesMinor: readonly number[],
  billDiscountMinor: number,
): number[] {
  if (!Number.isSafeInteger(billDiscountMinor) || billDiscountMinor < 0) {
    throw new AppError(
      'Bill discount must be a non-negative integer in paise.',
      400,
      'VALIDATION_ERROR',
    );
  }
  if (billDiscountMinor === 0 || lineBasesMinor.length === 0) {
    if (billDiscountMinor > 0 && lineBasesMinor.length === 0) {
      throw new AppError('Cannot allocate discount with no line items.', 400, 'VALIDATION_ERROR');
    }
    return lineBasesMinor.map(() => 0);
  }

  const totalBase = lineBasesMinor.reduce((acc, v) => {
    if (!Number.isSafeInteger(v) || v < 0) {
      throw new AppError(
        'Line base must be a non-negative integer in paise.',
        400,
        'VALIDATION_ERROR',
      );
    }
    return acc + BigInt(v);
  }, 0n);

  const targetDiscount = BigInt(billDiscountMinor);
  if (targetDiscount > totalBase) {
    throw new AppError(
      'Bill discount cannot exceed subtotal after line discounts.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const entries = lineBasesMinor.map((base, index) => {
    const numerator = BigInt(base) * targetDiscount;
    const quotient = numerator / totalBase;
    const remainder = numerator % totalBase;
    return { index, share: quotient, remainder };
  });

  let allocated = entries.reduce((acc, e) => acc + e.share, 0n);
  let leftover = targetDiscount - allocated;

  const ranked = [...entries].sort((a, b) => {
    if (a.remainder !== b.remainder) {
      return a.remainder > b.remainder ? -1 : 1;
    }
    return a.index - b.index;
  });

  for (let i = 0; leftover > 0n && i < ranked.length; i += 1) {
    const entry = ranked[i]!;
    entry.share += 1n;
    allocated += 1n;
    leftover -= 1n;
  }

  return entries.map((e) => assertSafePaise(e.share, 'Allocated bill discount'));
}

export interface BillLineCalculationInput {
  productId: string;
  variantId?: string | null;
  unitPriceMinor: number;
  qtyMilli: number;
  gstPercent: GstSlab;
  taxInclusive: boolean;
  lineDiscount?: DiscountInput;
}

export interface BillCalculationInput {
  shopTaxConfig: TaxConfig;
  shopState: string;
  customerState?: string | null;
  items: readonly BillLineCalculationInput[];
  billDiscount?: DiscountInput;
  /** Opt-in nearest-rupee rounding; disabled by default (Decision #5). */
  enableRoundOff?: boolean;
}

/**
 * Pure server-authoritative GST & bill calculation engine in integer paise.
 * Supports NON_GST, GST_COMPOSITION, and GST_REGULAR (inclusive & exclusive,
 * intra-state CGST+SGST with exact odd-paisa split, and inter-state IGST).
 */
export function calculatePosBill(input: BillCalculationInput): BillCalculationResultDto {
  if (input.items.length === 0) {
    throw new AppError('Bill must contain at least one line item.', 400, 'VALIDATION_ERROR');
  }

  const isRegularGst = input.shopTaxConfig === 'GST_REGULAR';
  const documentType: InvoiceDocumentType = isRegularGst ? 'TAX_INVOICE' : 'BILL_OF_SUPPLY';
  const isInterState =
    isRegularGst &&
    Boolean(input.customerState?.trim()) &&
    input.customerState!.trim().toLowerCase() !== input.shopState.trim().toLowerCase();

  // Pass 1: Gross amounts & line-level discounts
  const pass1 = input.items.map((item) => {
    const lineGrossMinor = computeLineGrossMinor(item.unitPriceMinor, item.qtyMilli);
    const lineDiscountMinor = resolveDiscountMinor(lineGrossMinor, item.lineDiscount);
    const afterLineDiscountMinor = lineGrossMinor - lineDiscountMinor;
    return { item, lineGrossMinor, lineDiscountMinor, afterLineDiscountMinor };
  });

  const eligibleSubtotalMinor = assertSafePaise(
    pass1.reduce((acc, p) => acc + BigInt(p.afterLineDiscountMinor), 0n),
    'Eligible subtotal',
  );

  // Pass 2: Bill-level discount allocated before tax via deterministic largest-remainder
  const billDiscountMinor = resolveDiscountMinor(eligibleSubtotalMinor, input.billDiscount);
  const billAllocations = allocateBillDiscountLargestRemainder(
    pass1.map((p) => p.afterLineDiscountMinor),
    billDiscountMinor,
  );

  // Pass 3: GST extraction / addition & exact odd-paisa CGST/SGST splitting
  const slabMap = new Map<
    GstSlab,
    {
      taxable: bigint;
      cgst: bigint;
      sgst: bigint;
      igst: bigint;
      totalTax: bigint;
    }
  >();

  let subtotal = 0n;
  let totalLineDiscount = 0n;
  let totalTaxable = 0n;
  let totalCgst = 0n;
  let totalSgst = 0n;
  let totalIgst = 0n;
  let totalTax = 0n;
  let preRoundTotal = 0n;

  const lines: ComputedLineDto[] = pass1.map((p, idx) => {
    const allocatedBillDiscountMinor = billAllocations[idx]!;
    const totalLineDiscountMinor = p.lineDiscountMinor + allocatedBillDiscountMinor;
    const lineNetMinor = p.afterLineDiscountMinor - allocatedBillDiscountMinor;

    const effectiveGstPercent: GstSlab = isRegularGst ? p.item.gstPercent : 0;
    const gstBig = BigInt(effectiveGstPercent);
    const netBig = BigInt(lineNetMinor);

    let taxableBig: bigint;
    let taxBig: bigint;
    let lineTotalBig: bigint;

    if (!isRegularGst || gstBig === 0n) {
      taxableBig = netBig;
      taxBig = 0n;
      lineTotalBig = netBig;
    } else if (p.item.taxInclusive) {
      taxableBig = roundDivHalfUp(netBig * HUNDRED_BIGINT, HUNDRED_BIGINT + gstBig);
      taxBig = netBig - taxableBig;
      lineTotalBig = netBig;
    } else {
      taxableBig = netBig;
      taxBig = roundDivHalfUp(netBig * gstBig, HUNDRED_BIGINT);
      lineTotalBig = taxableBig + taxBig;
    }

    let cgstBig = 0n;
    let sgstBig = 0n;
    let igstBig = 0n;

    if (taxBig > 0n) {
      if (isInterState) {
        igstBig = taxBig;
      } else {
        // Odd paisa goes to SGST so cgst + sgst === tax strictly.
        cgstBig = taxBig / 2n;
        sgstBig = taxBig - cgstBig;
      }
    }

    subtotal += BigInt(p.lineGrossMinor);
    totalLineDiscount += BigInt(p.lineDiscountMinor);
    totalTaxable += taxableBig;
    totalCgst += cgstBig;
    totalSgst += sgstBig;
    totalIgst += igstBig;
    totalTax += taxBig;
    preRoundTotal += lineTotalBig;

    if (isRegularGst) {
      const existing = slabMap.get(effectiveGstPercent) ?? {
        taxable: 0n,
        cgst: 0n,
        sgst: 0n,
        igst: 0n,
        totalTax: 0n,
      };
      existing.taxable += taxableBig;
      existing.cgst += cgstBig;
      existing.sgst += sgstBig;
      existing.igst += igstBig;
      existing.totalTax += taxBig;
      slabMap.set(effectiveGstPercent, existing);
    }

    return {
      productId: p.item.productId,
      variantId: p.item.variantId ?? null,
      qtyMilli: p.item.qtyMilli,
      unitPriceMinor: p.item.unitPriceMinor,
      gstPercent: effectiveGstPercent,
      taxInclusive: p.item.taxInclusive,
      lineGrossMinor: p.lineGrossMinor,
      lineDiscountMinor: p.lineDiscountMinor,
      allocatedBillDiscountMinor,
      totalLineDiscountMinor,
      lineNetMinor,
      taxableMinor: assertSafePaise(taxableBig, 'Line taxable amount'),
      cgstMinor: assertSafePaise(cgstBig, 'Line CGST'),
      sgstMinor: assertSafePaise(sgstBig, 'Line SGST'),
      igstMinor: assertSafePaise(igstBig, 'Line IGST'),
      taxMinor: assertSafePaise(taxBig, 'Line tax'),
      lineTotalMinor: assertSafePaise(lineTotalBig, 'Line total'),
    };
  });

  // Pass 4: Opt-in nearest-rupee round-off (half-up at 50 paise -> +50, 49 paise -> -49)
  let roundOffMinor = 0;
  let grandTotalBig = preRoundTotal;
  if (input.enableRoundOff) {
    const remainder = preRoundTotal % HUNDRED_BIGINT;
    if (remainder >= 50n) {
      roundOffMinor = Number(HUNDRED_BIGINT - remainder);
      grandTotalBig = preRoundTotal + BigInt(roundOffMinor);
    } else if (remainder > 0n) {
      roundOffMinor = -Number(remainder);
      grandTotalBig = preRoundTotal - remainder;
    }
  }

  const taxSummaryBySlab: TaxSummarySlabDto[] = [...slabMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([gstPercent, totals]) => ({
      gstPercent,
      taxableMinor: assertSafePaise(totals.taxable, 'Slab taxable'),
      cgstMinor: assertSafePaise(totals.cgst, 'Slab CGST'),
      sgstMinor: assertSafePaise(totals.sgst, 'Slab SGST'),
      igstMinor: assertSafePaise(totals.igst, 'Slab IGST'),
      totalTaxMinor: assertSafePaise(totals.totalTax, 'Slab tax'),
    }));

  return {
    documentType,
    taxConfig: input.shopTaxConfig,
    isInterState,
    lines,
    taxSummaryBySlab,
    subtotalMinor: assertSafePaise(subtotal, 'Subtotal'),
    totalLineDiscountMinor: assertSafePaise(totalLineDiscount, 'Total line discount'),
    billDiscountMinor,
    totalDiscountMinor: assertSafePaise(
      totalLineDiscount + BigInt(billDiscountMinor),
      'Total discount',
    ),
    totalTaxableMinor: assertSafePaise(totalTaxable, 'Total taxable'),
    totalCgstMinor: assertSafePaise(totalCgst, 'Total CGST'),
    totalSgstMinor: assertSafePaise(totalSgst, 'Total SGST'),
    totalIgstMinor: assertSafePaise(totalIgst, 'Total IGST'),
    totalTaxMinor: assertSafePaise(totalTax, 'Total tax'),
    preRoundTotalMinor: assertSafePaise(preRoundTotal, 'Pre-round total'),
    roundOffMinor,
    grandTotalMinor: assertSafePaise(grandTotalBig, 'Grand total'),
  };
}

/**
 * Returns the 4-digit Indian financial year code (Apr 1 – Mar 31 in Asia/Kolkata IST).
 * Example: 2026-04-01 IST -> "2627"; 2026-03-31 IST -> "2526".
 */
export function getIndianFinancialYearCode(date: Date): string {
  const istDate = new Date(date.getTime() + IST_OFFSET_MS);
  const year = istDate.getUTCFullYear();
  const monthZeroIndexed = istDate.getUTCMonth(); // 0 = Jan, 3 = Apr
  const startYear = monthZeroIndexed >= 3 ? year : year - 1;
  const startYY = String(startYear % 100).padStart(2, '0');
  const endYY = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYY}${endYY}`;
}

/**
 * Formats a sequential document number: e.g., INV-2627-000001.
 */
export function formatInvoiceNumber(
  prefix: 'INV' | 'BOS' | 'SAL' | 'RET',
  financialYear: string,
  sequence: number,
): string {
  if (!/^\d{4}$/.test(financialYear)) {
    throw new AppError(
      'Financial year must be a 4-digit code (e.g., 2627).',
      400,
      'VALIDATION_ERROR',
    );
  }
  if (!Number.isSafeInteger(sequence) || sequence < 1) {
    throw new AppError('Sequence must be a positive integer.', 400, 'VALIDATION_ERROR');
  }
  return `${prefix}-${financialYear}-${String(sequence).padStart(6, '0')}`;
}
