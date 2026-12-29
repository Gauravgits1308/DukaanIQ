import type {
  DiscountInput,
  FreightCalculationResultDto,
  GstSlab,
  ProcurementCounterPrefix,
  PurchaseCalculationResultDto,
  PurchaseComputedLineDto,
  PurchaseInvoiceMatchStatus,
  PurchaseInvoicePaymentStatus,
  PurchaseOrderStatus,
  PurchaseReturnStockAction,
  SupplierLedgerDirection,
  SupplierPaymentTerms,
  TaxConfig,
  TaxSummarySlabDto,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import {
  allocateBillDiscountLargestRemainder,
  computeLineGrossMinor,
  getIndianFinancialYearCode,
  resolveDiscountMinor,
  roundDivHalfUp,
} from '../pos/gst.js';

export { allocateBillDiscountLargestRemainder, getIndianFinancialYearCode, roundDivHalfUp };

const HUNDRED_BIGINT = 100n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

function assertSafeNonNegativePaise(value: bigint, label: string): number {
  if (value < 0n) {
    throw new AppError(`${label} cannot be negative.`, 400, 'VALIDATION_ERROR');
  }
  if (value > MAX_SAFE_BIGINT) {
    throw new AppError(`${label} exceeds safe integer range.`, 400, 'VALIDATION_ERROR');
  }
  return Number(value);
}

function assertSafeSignedPaise(value: bigint, label: string): number {
  if (value < MIN_SAFE_BIGINT || value > MAX_SAFE_BIGINT) {
    throw new AppError(`${label} exceeds safe integer range.`, 400, 'VALIDATION_ERROR');
  }
  return Number(value);
}

function assertNonNegativeSafeInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError(`${label} must be a non-negative safe integer.`, 400, 'VALIDATION_ERROR');
  }
}

function assertPositiveSafeInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError(`${label} must be a positive safe integer.`, 400, 'VALIDATION_ERROR');
  }
}

/**
 * Formats an atomic FY-scoped procurement document number.
 * Examples: PO-2627-000001, GRN-2627-000001, PINV-2627-000001, SPAY-2627-000001, PRET-2627-000001.
 */
export function formatProcurementDocNumber(
  prefix: ProcurementCounterPrefix,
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
  assertPositiveSafeInt(sequence, 'Sequence');
  return `${prefix}-${financialYear}-${String(sequence).padStart(6, '0')}`;
}

/**
 * Normalizes external vendor invoice numbers or UTR/payment references for
 * case- and whitespace-insensitive duplicate protection.
 */
export function normalizeExternalRef(ref: string): string {
  return ref.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Intra-state (CGST + SGST) vs inter-state (IGST) based on shop and supplier states.
 */
export function isInterStatePurchase(shopState: string, supplierState: string): boolean {
  return shopState.trim().toLowerCase() !== supplierState.trim().toLowerCase();
}

/**
 * Splits a non-negative integer tax amount in paise into CGST/SGST (intra-state, odd paisa -> SGST)
 * or IGST (inter-state). Guarantees cgst + sgst + igst === tax strictly.
 */
function splitTaxBigInt(
  taxBig: bigint,
  isInterState: boolean,
): { cgst: bigint; sgst: bigint; igst: bigint } {
  if (taxBig === 0n) return { cgst: 0n, sgst: 0n, igst: 0n };
  if (isInterState) return { cgst: 0n, sgst: 0n, igst: taxBig };
  const cgst = taxBig / 2n;
  const sgst = taxBig - cgst;
  return { cgst, sgst, igst: 0n };
}

/**
 * Pure GST calculation for freight / transport charges (Approved Decision #5: default 0%).
 */
export function calculateFreightTax(input: {
  freightChargeMinor: number;
  freightGstPercent?: GstSlab;
  freightTaxInclusive?: boolean;
  isInterState: boolean;
}): FreightCalculationResultDto {
  assertNonNegativeSafeInt(input.freightChargeMinor, 'Freight charge');
  const gstPercent: GstSlab = input.freightGstPercent ?? 0;
  const taxInclusive = input.freightTaxInclusive ?? false;
  const chargeBig = BigInt(input.freightChargeMinor);
  const gstBig = BigInt(gstPercent);

  let taxableBig: bigint;
  let taxBig: bigint;
  let totalBig: bigint;

  if (chargeBig === 0n || gstBig === 0n) {
    taxableBig = chargeBig;
    taxBig = 0n;
    totalBig = chargeBig;
  } else if (taxInclusive) {
    taxableBig = roundDivHalfUp(chargeBig * HUNDRED_BIGINT, HUNDRED_BIGINT + gstBig);
    taxBig = chargeBig - taxableBig;
    totalBig = chargeBig;
  } else {
    taxableBig = chargeBig;
    taxBig = roundDivHalfUp(chargeBig * gstBig, HUNDRED_BIGINT);
    totalBig = taxableBig + taxBig;
  }

  const split = splitTaxBigInt(taxBig, input.isInterState);

  return {
    freightChargeMinor: input.freightChargeMinor,
    freightGstPercent: gstPercent,
    freightTaxInclusive: taxInclusive,
    taxableMinor: assertSafeNonNegativePaise(taxableBig, 'Freight taxable'),
    cgstMinor: assertSafeNonNegativePaise(split.cgst, 'Freight CGST'),
    sgstMinor: assertSafeNonNegativePaise(split.sgst, 'Freight SGST'),
    igstMinor: assertSafeNonNegativePaise(split.igst, 'Freight IGST'),
    taxMinor: assertSafeNonNegativePaise(taxBig, 'Freight tax'),
    totalMinor: assertSafeNonNegativePaise(totalBig, 'Freight total'),
  };
}

export interface PurchaseLineCalculationInput {
  productId: string;
  variantId?: string | null;
  qtyMilli: number;
  unitCostMinor: number;
  gstPercent: GstSlab;
  taxInclusive: boolean;
  lineDiscount?: DiscountInput;
}

export interface PurchaseDocumentCalculationInput {
  shopTaxConfig: TaxConfig;
  shopState: string;
  supplierState: string;
  supplierGstin?: string | null;
  items: readonly PurchaseLineCalculationInput[];
  billDiscount?: DiscountInput;
  freightChargeMinor?: number;
  freightGstPercent?: GstSlab;
  freightTaxInclusive?: boolean;
  otherChargeMinor?: number;
  /** Opt-in nearest-rupee round-off; disabled by default. */
  enableRoundOff?: boolean;
}

/**
 * Pure server-authoritative purchase document GST & totals engine in integer paise.
 *
 * Important purchase-specific rule:
 * Unlike POS sales, a NON_GST / GST_COMPOSITION shop can still receive a GST-charged invoice
 * from a GST_REGULAR supplier for cost tracking. Therefore line GST% is always applied as
 * specified on the supplier's bill, while `isItcEligibleHint` stays informational only.
 */
export function calculatePurchaseDocument(
  input: PurchaseDocumentCalculationInput,
): PurchaseCalculationResultDto {
  if (input.items.length === 0) {
    throw new AppError(
      'Purchase document must contain at least one line item.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const otherChargeMinor = input.otherChargeMinor ?? 0;
  assertNonNegativeSafeInt(otherChargeMinor, 'Other charges');

  const isInterState = isInterStatePurchase(input.shopState, input.supplierState);
  const isItcEligibleHint =
    input.shopTaxConfig === 'GST_REGULAR' && Boolean(input.supplierGstin?.trim());

  // Pass 1: Gross amounts & line-level discounts
  const pass1 = input.items.map((item, lineIndex) => {
    const lineGrossMinor = computeLineGrossMinor(item.unitCostMinor, item.qtyMilli);
    const lineDiscountMinor = resolveDiscountMinor(lineGrossMinor, item.lineDiscount);
    const afterLineDiscountMinor = lineGrossMinor - lineDiscountMinor;
    return { item, lineIndex, lineGrossMinor, lineDiscountMinor, afterLineDiscountMinor };
  });

  const eligibleSubtotalMinor = assertSafeNonNegativePaise(
    pass1.reduce((acc, p) => acc + BigInt(p.afterLineDiscountMinor), 0n),
    'Eligible subtotal',
  );

  // Pass 2: Deterministic largest-remainder bill discount allocation before tax
  const billDiscountMinor = resolveDiscountMinor(eligibleSubtotalMinor, input.billDiscount);
  const billAllocations = allocateBillDiscountLargestRemainder(
    pass1.map((p) => p.afterLineDiscountMinor),
    billDiscountMinor,
  );

  // Pass 3: GST inclusive extraction / exclusive addition & exact CGST/SGST/IGST split
  const slabMap = new Map<
    GstSlab,
    { taxable: bigint; cgst: bigint; sgst: bigint; igst: bigint; totalTax: bigint }
  >();

  let subtotal = 0n;
  let totalLineDiscount = 0n;
  let totalTaxable = 0n;
  let totalCgst = 0n;
  let totalSgst = 0n;
  let totalIgst = 0n;
  let totalTax = 0n;
  let linesGrandTotal = 0n;

  const lines: PurchaseComputedLineDto[] = pass1.map((p, idx) => {
    const allocatedBillDiscountMinor = billAllocations[idx]!;
    const totalLineDiscountMinor = p.lineDiscountMinor + allocatedBillDiscountMinor;
    const lineNetMinor = p.afterLineDiscountMinor - allocatedBillDiscountMinor;

    const netBig = BigInt(lineNetMinor);
    const gstBig = BigInt(p.item.gstPercent);

    let taxableBig: bigint;
    let taxBig: bigint;
    let lineTotalBig: bigint;

    if (gstBig === 0n) {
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

    const split = splitTaxBigInt(taxBig, isInterState);

    subtotal += BigInt(p.lineGrossMinor);
    totalLineDiscount += BigInt(p.lineDiscountMinor);
    totalTaxable += taxableBig;
    totalCgst += split.cgst;
    totalSgst += split.sgst;
    totalIgst += split.igst;
    totalTax += taxBig;
    linesGrandTotal += lineTotalBig;

    const slab = slabMap.get(p.item.gstPercent) ?? {
      taxable: 0n,
      cgst: 0n,
      sgst: 0n,
      igst: 0n,
      totalTax: 0n,
    };
    slab.taxable += taxableBig;
    slab.cgst += split.cgst;
    slab.sgst += split.sgst;
    slab.igst += split.igst;
    slab.totalTax += taxBig;
    slabMap.set(p.item.gstPercent, slab);

    return {
      lineIndex: p.lineIndex,
      productId: p.item.productId,
      variantId: p.item.variantId ?? null,
      qtyMilli: p.item.qtyMilli,
      unitCostMinor: p.item.unitCostMinor,
      gstPercent: p.item.gstPercent,
      taxInclusive: p.item.taxInclusive,
      lineGrossMinor: p.lineGrossMinor,
      lineDiscountMinor: p.lineDiscountMinor,
      allocatedBillDiscountMinor,
      totalLineDiscountMinor,
      lineNetMinor,
      taxableMinor: assertSafeNonNegativePaise(taxableBig, 'Line taxable amount'),
      cgstMinor: assertSafeNonNegativePaise(split.cgst, 'Line CGST'),
      sgstMinor: assertSafeNonNegativePaise(split.sgst, 'Line SGST'),
      igstMinor: assertSafeNonNegativePaise(split.igst, 'Line IGST'),
      taxMinor: assertSafeNonNegativePaise(taxBig, 'Line tax'),
      lineTotalMinor: assertSafeNonNegativePaise(lineTotalBig, 'Line total'),
    };
  });

  // Pass 4: Freight GST (Decision #5: configurable %, default 0%)
  const freight = calculateFreightTax({
    freightChargeMinor: input.freightChargeMinor ?? 0,
    freightGstPercent: input.freightGstPercent ?? 0,
    freightTaxInclusive: input.freightTaxInclusive ?? false,
    isInterState,
  });

  if (freight.freightChargeMinor > 0) {
    totalTaxable += BigInt(freight.taxableMinor);
    totalCgst += BigInt(freight.cgstMinor);
    totalSgst += BigInt(freight.sgstMinor);
    totalIgst += BigInt(freight.igstMinor);
    totalTax += BigInt(freight.taxMinor);

    const slab = slabMap.get(freight.freightGstPercent) ?? {
      taxable: 0n,
      cgst: 0n,
      sgst: 0n,
      igst: 0n,
      totalTax: 0n,
    };
    slab.taxable += BigInt(freight.taxableMinor);
    slab.cgst += BigInt(freight.cgstMinor);
    slab.sgst += BigInt(freight.sgstMinor);
    slab.igst += BigInt(freight.igstMinor);
    slab.totalTax += BigInt(freight.taxMinor);
    slabMap.set(freight.freightGstPercent, slab);
  }

  const preRoundTotalBig = linesGrandTotal + BigInt(freight.totalMinor) + BigInt(otherChargeMinor);

  // Pass 5: Opt-in nearest-rupee round-off (half-up at 50 paise -> +50, 49 paise -> -49)
  let roundOffMinor = 0;
  let grandTotalBig = preRoundTotalBig;
  if (input.enableRoundOff) {
    const remainder = preRoundTotalBig % HUNDRED_BIGINT;
    if (remainder >= 50n) {
      roundOffMinor = Number(HUNDRED_BIGINT - remainder);
      grandTotalBig = preRoundTotalBig + BigInt(roundOffMinor);
    } else if (remainder > 0n) {
      roundOffMinor = -Number(remainder);
      grandTotalBig = preRoundTotalBig - remainder;
    }
  }

  const taxSummaryBySlab: TaxSummarySlabDto[] = [...slabMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([gstPercent, totals]) => ({
      gstPercent,
      taxableMinor: assertSafeNonNegativePaise(totals.taxable, 'Slab taxable'),
      cgstMinor: assertSafeNonNegativePaise(totals.cgst, 'Slab CGST'),
      sgstMinor: assertSafeNonNegativePaise(totals.sgst, 'Slab SGST'),
      igstMinor: assertSafeNonNegativePaise(totals.igst, 'Slab IGST'),
      totalTaxMinor: assertSafeNonNegativePaise(totals.totalTax, 'Slab tax'),
    }));

  return {
    isInterState,
    isItcEligibleHint,
    lines,
    taxSummaryBySlab,
    subtotalMinor: assertSafeNonNegativePaise(subtotal, 'Subtotal'),
    totalLineDiscountMinor: assertSafeNonNegativePaise(totalLineDiscount, 'Total line discount'),
    billDiscountMinor,
    totalDiscountMinor: assertSafeNonNegativePaise(
      totalLineDiscount + BigInt(billDiscountMinor),
      'Total discount',
    ),
    freight,
    otherChargeMinor,
    totalTaxableMinor: assertSafeNonNegativePaise(totalTaxable, 'Total taxable'),
    totalCgstMinor: assertSafeNonNegativePaise(totalCgst, 'Total CGST'),
    totalSgstMinor: assertSafeNonNegativePaise(totalSgst, 'Total SGST'),
    totalIgstMinor: assertSafeNonNegativePaise(totalIgst, 'Total IGST'),
    totalTaxMinor: assertSafeNonNegativePaise(totalTax, 'Total tax'),
    preRoundTotalMinor: assertSafeNonNegativePaise(preRoundTotalBig, 'Pre-round total'),
    roundOffMinor,
    grandTotalMinor: assertSafeNonNegativePaise(grandTotalBig, 'Grand total'),
  };
}

// --- Goods Receipt (GRN) Quantity Reconciliation Helpers ---

export interface GrnLineQuantityInput {
  /** Null for direct GRN without PO (Approved Decision #3). */
  orderedQtyMilli: number | null;
  alreadyAcceptedQtyMilli?: number;
  receivedQtyMilli: number;
  acceptedQtyMilli: number;
  damagedRejectedQtyMilli: number;
  /** Approved Decision #4: excess rejected by default unless overridden. */
  allowExcessOverride?: boolean;
  excessOverrideReason?: string | null;
}

export interface GrnLineQuantityResult {
  receivedQtyMilli: number;
  acceptedQtyMilli: number;
  damagedRejectedQtyMilli: number;
  /** Quantity added to sellable InventoryBalance (always === acceptedQtyMilli). */
  sellableStockAddMilli: number;
  /** Remaining PO quantity still unreceived after this GRN (0 for direct GRN). */
  missingQtyMilli: number;
  /** Amount by which accepted qty exceeds remaining PO ordered qty (0 when within PO). */
  excessQtyMilli: number;
  remainingOrderedAfterMilli: number;
}

export function computeGoodsReceiptLineQuantities(
  input: GrnLineQuantityInput,
): GrnLineQuantityResult {
  assertPositiveSafeInt(input.receivedQtyMilli, 'Received quantity');
  assertNonNegativeSafeInt(input.acceptedQtyMilli, 'Accepted quantity');
  assertNonNegativeSafeInt(input.damagedRejectedQtyMilli, 'Damaged/rejected quantity');

  if (input.acceptedQtyMilli + input.damagedRejectedQtyMilli !== input.receivedQtyMilli) {
    throw new AppError(
      'Accepted quantity plus damaged/rejected quantity must equal received quantity.',
      400,
      'GRN_QTY_MISMATCH',
    );
  }

  // Direct GRN without PO (Decision #3)
  if (input.orderedQtyMilli === null) {
    return {
      receivedQtyMilli: input.receivedQtyMilli,
      acceptedQtyMilli: input.acceptedQtyMilli,
      damagedRejectedQtyMilli: input.damagedRejectedQtyMilli,
      sellableStockAddMilli: input.acceptedQtyMilli,
      missingQtyMilli: 0,
      excessQtyMilli: 0,
      remainingOrderedAfterMilli: 0,
    };
  }

  assertPositiveSafeInt(input.orderedQtyMilli, 'Ordered quantity');
  const alreadyAccepted = input.alreadyAcceptedQtyMilli ?? 0;
  assertNonNegativeSafeInt(alreadyAccepted, 'Already accepted quantity');

  const remainingBefore = Math.max(0, input.orderedQtyMilli - alreadyAccepted);
  const excessQtyMilli = Math.max(0, input.acceptedQtyMilli - remainingBefore);

  if (excessQtyMilli > 0) {
    if (!input.allowExcessOverride || !input.excessOverrideReason?.trim()) {
      throw new AppError(
        'Accepted quantity exceeds remaining purchase order quantity. Explicit override with reason is required.',
        400,
        'EXCESS_QTY_NOT_ALLOWED',
      );
    }
  }

  const remainingOrderedAfterMilli = Math.max(0, remainingBefore - input.acceptedQtyMilli);
  const missingQtyMilli = Math.max(0, remainingBefore - input.receivedQtyMilli);

  return {
    receivedQtyMilli: input.receivedQtyMilli,
    acceptedQtyMilli: input.acceptedQtyMilli,
    damagedRejectedQtyMilli: input.damagedRejectedQtyMilli,
    sellableStockAddMilli: input.acceptedQtyMilli,
    missingQtyMilli,
    excessQtyMilli,
    remainingOrderedAfterMilli,
  };
}

/**
 * Derives updated PO status from cumulative accepted quantities across all PO lines.
 */
export function derivePurchaseOrderStatusFromReceipts(
  lines: ReadonlyArray<{ orderedQtyMilli: number; receivedAcceptedQtyMilli: number }>,
): Extract<PurchaseOrderStatus, 'CONFIRMED' | 'PARTIALLY_RECEIVED' | 'RECEIVED'> {
  if (lines.length === 0) {
    throw new AppError('Purchase order must have at least one line.', 400, 'VALIDATION_ERROR');
  }
  let anyAccepted = false;
  let allComplete = true;
  for (const line of lines) {
    assertPositiveSafeInt(line.orderedQtyMilli, 'Ordered quantity');
    assertNonNegativeSafeInt(line.receivedAcceptedQtyMilli, 'Received accepted quantity');
    if (line.receivedAcceptedQtyMilli > 0) anyAccepted = true;
    if (line.receivedAcceptedQtyMilli < line.orderedQtyMilli) allComplete = false;
  }
  if (allComplete) return 'RECEIVED';
  if (anyAccepted) return 'PARTIALLY_RECEIVED';
  return 'CONFIRMED';
}

// --- 3-Way Match Helper ---

export interface ThreeWayMatchLineInput {
  productId: string;
  variantId?: string | null;
  poOrderedQtyMilli: number;
  poUnitCostMinor: number;
  grnAcceptedQtyMilli: number;
  invoicedQtyMilli: number;
  invoicedUnitCostMinor: number;
}

export interface ThreeWayMatchResult {
  matchStatus: Extract<
    PurchaseInvoiceMatchStatus,
    'MATCHED' | 'MISMATCH_QTY' | 'MISMATCH_PRICE' | 'DIRECT_BILL'
  >;
  mismatches: string[];
}

export function evaluateThreeWayMatch(input: {
  hasPoOrGrn: boolean;
  lines: readonly ThreeWayMatchLineInput[];
  /** Per-unit cost variance tolerance in paise (default 0 = strict). */
  unitCostToleranceMinor?: number;
}): ThreeWayMatchResult {
  if (!input.hasPoOrGrn) {
    return { matchStatus: 'DIRECT_BILL', mismatches: [] };
  }

  const tolerance = input.unitCostToleranceMinor ?? 0;
  assertNonNegativeSafeInt(tolerance, 'Unit cost tolerance');

  const qtyMismatches: string[] = [];
  const priceMismatches: string[] = [];

  for (const line of input.lines) {
    assertNonNegativeSafeInt(line.poOrderedQtyMilli, 'PO ordered quantity');
    assertNonNegativeSafeInt(line.poUnitCostMinor, 'PO unit cost');
    assertNonNegativeSafeInt(line.grnAcceptedQtyMilli, 'GRN accepted quantity');
    assertPositiveSafeInt(line.invoicedQtyMilli, 'Invoiced quantity');
    assertNonNegativeSafeInt(line.invoicedUnitCostMinor, 'Invoiced unit cost');

    if (line.invoicedQtyMilli > line.grnAcceptedQtyMilli) {
      qtyMismatches.push(
        `Product ${line.productId}: invoiced qty (${line.invoicedQtyMilli}) exceeds accepted GRN qty (${line.grnAcceptedQtyMilli}).`,
      );
    }

    const priceDiff = Math.abs(line.invoicedUnitCostMinor - line.poUnitCostMinor);
    if (priceDiff > tolerance) {
      priceMismatches.push(
        `Product ${line.productId}: invoiced rate (${line.invoicedUnitCostMinor}) differs from PO rate (${line.poUnitCostMinor}) by ${priceDiff} paise.`,
      );
    }
  }

  if (qtyMismatches.length > 0) {
    return { matchStatus: 'MISMATCH_QTY', mismatches: [...qtyMismatches, ...priceMismatches] };
  }
  if (priceMismatches.length > 0) {
    return { matchStatus: 'MISMATCH_PRICE', mismatches: priceMismatches };
  }
  return { matchStatus: 'MATCHED', mismatches: [] };
}

// --- Supplier Payment Allocation & Ledger Outstanding Helpers ---

export interface OpenInvoiceForAllocation {
  invoiceId: string;
  grandTotalMinor: number;
  paidMinor: number;
  creditedMinor: number;
}

export interface PaymentAllocationCalculationInput {
  paymentAmountMinor: number;
  invoices: readonly OpenInvoiceForAllocation[];
  allocations: ReadonlyArray<{ invoiceId: string; amountMinor: number }>;
}

export interface ComputedInvoiceAllocationResult {
  invoiceId: string;
  allocatedMinor: number;
  newPaidMinor: number;
  newOutstandingMinor: number;
  newPaymentStatus: PurchaseInvoicePaymentStatus;
}

export interface PaymentAllocationCalculationResult {
  allocatedTotalMinor: number;
  unallocatedAdvanceMinor: number;
  updatedInvoices: ComputedInvoiceAllocationResult[];
}

export function allocateSupplierPayment(
  input: PaymentAllocationCalculationInput,
): PaymentAllocationCalculationResult {
  assertPositiveSafeInt(input.paymentAmountMinor, 'Payment amount');

  const invoiceMap = new Map<string, OpenInvoiceForAllocation>();
  for (const inv of input.invoices) {
    assertNonNegativeSafeInt(inv.grandTotalMinor, 'Invoice total');
    assertNonNegativeSafeInt(inv.paidMinor, 'Invoice paid');
    assertNonNegativeSafeInt(inv.creditedMinor, 'Invoice credited');
    invoiceMap.set(inv.invoiceId, inv);
  }

  const seen = new Set<string>();
  let totalAllocatedBig = 0n;
  const updatedInvoices: ComputedInvoiceAllocationResult[] = [];

  for (const alloc of input.allocations) {
    assertPositiveSafeInt(alloc.amountMinor, 'Allocation amount');
    if (seen.has(alloc.invoiceId)) {
      throw new AppError('Duplicate invoice allocation entry.', 400, 'VALIDATION_ERROR');
    }
    seen.add(alloc.invoiceId);

    const inv = invoiceMap.get(alloc.invoiceId);
    if (!inv) {
      throw new AppError(`Invoice ${alloc.invoiceId} not found for allocation.`, 404, 'NOT_FOUND');
    }

    const currentOutstanding =
      BigInt(inv.grandTotalMinor) - BigInt(inv.paidMinor) - BigInt(inv.creditedMinor);
    if (currentOutstanding < 0n) {
      throw new AppError(
        'Invoice outstanding balance cannot be negative.',
        400,
        'VALIDATION_ERROR',
      );
    }

    const allocBig = BigInt(alloc.amountMinor);
    if (allocBig > currentOutstanding) {
      throw new AppError(
        `Allocation exceeds outstanding balance for invoice ${alloc.invoiceId}.`,
        400,
        'OVERPAYMENT_NOT_ALLOWED',
      );
    }

    totalAllocatedBig += allocBig;
    const newPaidBig = BigInt(inv.paidMinor) + allocBig;
    const newOutstandingBig = currentOutstanding - allocBig;
    const newPaymentStatus: PurchaseInvoicePaymentStatus =
      newOutstandingBig === 0n ? 'PAID' : newPaidBig > 0n ? 'PARTIAL' : 'UNPAID';

    updatedInvoices.push({
      invoiceId: alloc.invoiceId,
      allocatedMinor: alloc.amountMinor,
      newPaidMinor: assertSafeNonNegativePaise(newPaidBig, 'New paid amount'),
      newOutstandingMinor: assertSafeNonNegativePaise(newOutstandingBig, 'New outstanding amount'),
      newPaymentStatus,
    });
  }

  const paymentBig = BigInt(input.paymentAmountMinor);
  if (totalAllocatedBig > paymentBig) {
    throw new AppError(
      'Total allocated amount cannot exceed payment amount.',
      400,
      'ALLOCATION_SUM_EXCEEDED',
    );
  }

  return {
    allocatedTotalMinor: assertSafeNonNegativePaise(totalAllocatedBig, 'Allocated total'),
    unallocatedAdvanceMinor: assertSafeNonNegativePaise(
      paymentBig - totalAllocatedBig,
      'Unallocated advance',
    ),
    updatedInvoices,
  };
}

export interface LedgerEntryAmountInput {
  direction: SupplierLedgerDirection;
  signedAmountMinor: number;
}

export interface SupplierOutstandingSummary {
  /** Signed balance: > 0 shop owes supplier, < 0 advance credit with supplier, 0 settled. */
  outstandingMinor: number;
  totalCreditPayableMinor: number;
  totalDebitPayableMinor: number;
  position: 'PAYABLE' | 'ADVANCE' | 'SETTLED';
}

/**
 * Exact BigInt aggregation of immutable supplier ledger entries.
 * Sign convention: CREDIT_PAYABLE >= 0, DEBIT_PAYABLE <= 0.
 */
export function calculateSupplierOutstandingFromLedger(
  entries: readonly LedgerEntryAmountInput[],
): SupplierOutstandingSummary {
  let creditSum = 0n;
  let debitSumAbs = 0n;
  let net = 0n;

  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.signedAmountMinor)) {
      throw new AppError('Ledger amount must be a safe integer in paise.', 400, 'VALIDATION_ERROR');
    }
    const amt = BigInt(entry.signedAmountMinor);
    if (entry.direction === 'CREDIT_PAYABLE' && amt < 0n) {
      throw new AppError(
        'CREDIT_PAYABLE entry cannot have a negative signed amount.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (entry.direction === 'DEBIT_PAYABLE' && amt > 0n) {
      throw new AppError(
        'DEBIT_PAYABLE entry cannot have a positive signed amount.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (amt >= 0n) {
      creditSum += amt;
    } else {
      debitSumAbs += -amt;
    }
    net += amt;
  }

  return {
    outstandingMinor: assertSafeSignedPaise(net, 'Supplier outstanding'),
    totalCreditPayableMinor: assertSafeNonNegativePaise(creditSum, 'Total credit payable'),
    totalDebitPayableMinor: assertSafeNonNegativePaise(debitSumAbs, 'Total debit payable'),
    position: net > 0n ? 'PAYABLE' : net < 0n ? 'ADVANCE' : 'SETTLED',
  };
}

/**
 * Verifies the supplier ledger reconciliation invariant:
 *   SUM(ledger.signedAmountMinor) === SUM(openInvoices.outstandingMinor) - unallocatedAdvanceMinor
 */
export function reconcileSupplierPayable(input: {
  ledgerEntries: readonly LedgerEntryAmountInput[];
  openInvoiceOutstandingsMinor: readonly number[];
  unallocatedAdvanceMinor: number;
}): {
  reconciled: boolean;
  ledgerOutstandingMinor: number;
  subledgerOutstandingMinor: number;
  discrepancyMinor: number;
} {
  assertNonNegativeSafeInt(input.unallocatedAdvanceMinor, 'Unallocated advance');
  const ledger = calculateSupplierOutstandingFromLedger(input.ledgerEntries);

  let invoiceSum = 0n;
  for (const due of input.openInvoiceOutstandingsMinor) {
    assertNonNegativeSafeInt(due, 'Open invoice outstanding');
    invoiceSum += BigInt(due);
  }
  const subledgerNet = invoiceSum - BigInt(input.unallocatedAdvanceMinor);
  const discrepancy = BigInt(ledger.outstandingMinor) - subledgerNet;

  return {
    reconciled: discrepancy === 0n,
    ledgerOutstandingMinor: ledger.outstandingMinor,
    subledgerOutstandingMinor: assertSafeSignedPaise(subledgerNet, 'Subledger outstanding'),
    discrepancyMinor: assertSafeSignedPaise(discrepancy, 'Reconciliation discrepancy'),
  };
}

// --- Purchase Return & Credit/Debit Note Calculation Helpers ---

export interface PurchaseReturnLineCalcInput {
  grnLineIndex: number;
  productId: string;
  variantId?: string | null;
  stockAction: PurchaseReturnStockAction;
  /** Original accepted (if RESTOCK_DEDUCT) or damaged (if REJECTED_AT_DOCK) quantity in milli-units. */
  originalQtyMilli: number;
  alreadyReturnedQtyMilli: number;
  returnQtyMilli: number;
  /** Original net line taxable & tax components in integer paise (after original discounts). */
  originalTaxableMinor: number;
  originalCgstMinor: number;
  originalSgstMinor: number;
  originalIgstMinor: number;
  originalLineTotalMinor: number;
  alreadyReturnedTaxableMinor?: number;
  alreadyReturnedCgstMinor?: number;
  alreadyReturnedSgstMinor?: number;
  alreadyReturnedIgstMinor?: number;
  alreadyReturnedTotalMinor?: number;
}

export interface PurchaseReturnLineCalcResult {
  grnLineIndex: number;
  productId: string;
  variantId: string | null;
  stockAction: PurchaseReturnStockAction;
  returnQtyMilli: number;
  /** Quantity deducted from sellable InventoryBalance (0 when REJECTED_AT_DOCK). */
  sellableStockDeductMilli: number;
  taxableMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  taxMinor: number;
  lineTotalMinor: number;
}

function proportionalOrFinalRemainder(
  originalMinor: number,
  alreadyReturnedMinor: number,
  originalQtyMilli: number,
  returnQtyMilli: number,
  isFinalReturnUnit: boolean,
): number {
  const remaining = BigInt(originalMinor) - BigInt(alreadyReturnedMinor);
  if (remaining < 0n) {
    throw new AppError('Returned amount exceeds original billed amount.', 400, 'VALIDATION_ERROR');
  }
  if (isFinalReturnUnit) {
    return assertSafeNonNegativePaise(remaining, 'Final return amount');
  }
  const prorated = roundDivHalfUp(
    BigInt(originalMinor) * BigInt(returnQtyMilli),
    BigInt(originalQtyMilli),
  );
  const clamped = prorated > remaining ? remaining : prorated;
  return assertSafeNonNegativePaise(clamped, 'Prorated return amount');
}

/**
 * Computes exact proportional tax and total reversal for a purchase return line.
 * When returning the final remaining quantity on a line, absorbs any 1-paisa rounding
 * remainder so cumulative returns sum strictly to the original billed value.
 */
export function calculatePurchaseReturnLine(
  input: PurchaseReturnLineCalcInput,
): PurchaseReturnLineCalcResult {
  assertPositiveSafeInt(input.originalQtyMilli, 'Original quantity');
  assertNonNegativeSafeInt(input.alreadyReturnedQtyMilli, 'Already returned quantity');
  assertPositiveSafeInt(input.returnQtyMilli, 'Return quantity');

  const remainingQtyMilli = input.originalQtyMilli - input.alreadyReturnedQtyMilli;
  if (input.returnQtyMilli > remainingQtyMilli) {
    throw new AppError(
      'Return quantity exceeds remaining returnable quantity on this GRN line.',
      400,
      'RETURN_QTY_EXCEEDED',
    );
  }

  assertNonNegativeSafeInt(input.originalTaxableMinor, 'Original taxable');
  assertNonNegativeSafeInt(input.originalCgstMinor, 'Original CGST');
  assertNonNegativeSafeInt(input.originalSgstMinor, 'Original SGST');
  assertNonNegativeSafeInt(input.originalIgstMinor, 'Original IGST');
  assertNonNegativeSafeInt(input.originalLineTotalMinor, 'Original line total');

  const isFinal = input.returnQtyMilli === remainingQtyMilli;
  const taxableMinor = proportionalOrFinalRemainder(
    input.originalTaxableMinor,
    input.alreadyReturnedTaxableMinor ?? 0,
    input.originalQtyMilli,
    input.returnQtyMilli,
    isFinal,
  );
  const cgstMinor = proportionalOrFinalRemainder(
    input.originalCgstMinor,
    input.alreadyReturnedCgstMinor ?? 0,
    input.originalQtyMilli,
    input.returnQtyMilli,
    isFinal,
  );
  const sgstMinor = proportionalOrFinalRemainder(
    input.originalSgstMinor,
    input.alreadyReturnedSgstMinor ?? 0,
    input.originalQtyMilli,
    input.returnQtyMilli,
    isFinal,
  );
  const igstMinor = proportionalOrFinalRemainder(
    input.originalIgstMinor,
    input.alreadyReturnedIgstMinor ?? 0,
    input.originalQtyMilli,
    input.returnQtyMilli,
    isFinal,
  );

  const taxBig = BigInt(cgstMinor) + BigInt(sgstMinor) + BigInt(igstMinor);
  const lineTotalBig = BigInt(taxableMinor) + taxBig;
  const maxRemainingTotal =
    BigInt(input.originalLineTotalMinor) - BigInt(input.alreadyReturnedTotalMinor ?? 0);

  if (lineTotalBig > maxRemainingTotal) {
    throw new AppError(
      'Calculated return line total exceeds remaining returnable line value.',
      400,
      'VALIDATION_ERROR',
    );
  }

  return {
    grnLineIndex: input.grnLineIndex,
    productId: input.productId,
    variantId: input.variantId ?? null,
    stockAction: input.stockAction,
    returnQtyMilli: input.returnQtyMilli,
    sellableStockDeductMilli: input.stockAction === 'RESTOCK_DEDUCT' ? input.returnQtyMilli : 0,
    taxableMinor,
    cgstMinor,
    sgstMinor,
    igstMinor,
    taxMinor: assertSafeNonNegativePaise(taxBig, 'Return line tax'),
    lineTotalMinor: assertSafeNonNegativePaise(lineTotalBig, 'Return line total'),
  };
}

export function calculatePurchaseReturnDocument(input: {
  lines: readonly PurchaseReturnLineCalcInput[];
  enableRoundOff?: boolean;
}): {
  lines: PurchaseReturnLineCalcResult[];
  totalTaxableMinor: number;
  totalCgstMinor: number;
  totalSgstMinor: number;
  totalIgstMinor: number;
  totalTaxMinor: number;
  totalSellableStockDeductMilli: number;
  preRoundTotalMinor: number;
  roundOffMinor: number;
  grandTotalMinor: number;
} {
  if (input.lines.length === 0) {
    throw new AppError('Purchase return must contain at least one line.', 400, 'VALIDATION_ERROR');
  }

  const lines = input.lines.map(calculatePurchaseReturnLine);
  let taxable = 0n;
  let cgst = 0n;
  let sgst = 0n;
  let igst = 0n;
  let tax = 0n;
  let total = 0n;
  let stockDeduct = 0n;

  for (const line of lines) {
    taxable += BigInt(line.taxableMinor);
    cgst += BigInt(line.cgstMinor);
    sgst += BigInt(line.sgstMinor);
    igst += BigInt(line.igstMinor);
    tax += BigInt(line.taxMinor);
    total += BigInt(line.lineTotalMinor);
    stockDeduct += BigInt(line.sellableStockDeductMilli);
  }

  let roundOffMinor = 0;
  let grandTotalBig = total;
  if (input.enableRoundOff) {
    const remainder = total % HUNDRED_BIGINT;
    if (remainder >= 50n) {
      roundOffMinor = Number(HUNDRED_BIGINT - remainder);
      grandTotalBig = total + BigInt(roundOffMinor);
    } else if (remainder > 0n) {
      roundOffMinor = -Number(remainder);
      grandTotalBig = total - remainder;
    }
  }

  return {
    lines,
    totalTaxableMinor: assertSafeNonNegativePaise(taxable, 'Return total taxable'),
    totalCgstMinor: assertSafeNonNegativePaise(cgst, 'Return total CGST'),
    totalSgstMinor: assertSafeNonNegativePaise(sgst, 'Return total SGST'),
    totalIgstMinor: assertSafeNonNegativePaise(igst, 'Return total IGST'),
    totalTaxMinor: assertSafeNonNegativePaise(tax, 'Return total tax'),
    totalSellableStockDeductMilli: assertSafeNonNegativePaise(
      stockDeduct,
      'Return sellable stock deduction',
    ),
    preRoundTotalMinor: assertSafeNonNegativePaise(total, 'Return pre-round total'),
    roundOffMinor,
    grandTotalMinor: assertSafeNonNegativePaise(grandTotalBig, 'Return grand total'),
  };
}

// --- Approved Supplier Dues Aging Helpers (Anchored on dueDate + separate invoiceAge) ---

const MS_PER_DAY = 86_400_000;

function parseIsoDateOnlyUtc(dateStr: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new AppError('Date must use YYYY-MM-DD format.', 400, 'VALIDATION_ERROR');
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m! - 1 || dt.getUTCDate() !== d) {
    throw new AppError('Invalid calendar date.', 400, 'VALIDATION_ERROR');
  }
  return dt;
}

function formatUtcDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Derives dueDate when absent on a supplier invoice using configured payment terms:
 * - CREDIT: invoiceDate + creditPeriodDays
 * - COD / ADVANCE: invoiceDate (0 days)
 */
export function deriveInvoiceDueDate(input: {
  invoiceDate: string;
  dueDate?: string | null;
  paymentTerms: SupplierPaymentTerms;
  creditPeriodDays: number;
}): string {
  const invUtc = parseIsoDateOnlyUtc(input.invoiceDate);
  if (input.dueDate) {
    const dueUtc = parseIsoDateOnlyUtc(input.dueDate);
    if (dueUtc.getTime() < invUtc.getTime()) {
      throw new AppError('Due date cannot be earlier than invoice date.', 400, 'VALIDATION_ERROR');
    }
    return input.dueDate;
  }

  assertNonNegativeSafeInt(input.creditPeriodDays, 'Credit period days');
  const daysToAdd = input.paymentTerms === 'CREDIT' ? input.creditPeriodDays : 0;
  return formatUtcDateOnly(new Date(invUtc.getTime() + daysToAdd * MS_PER_DAY));
}

export type AgingBucketKey = '0_30' | '31_60' | '61_90' | '90_PLUS';

export interface InvoiceAgingMetrics {
  effectiveDueDate: string;
  /** Days past dueDate (0 when not yet overdue). Primary aging anchor. */
  daysPastDue: number;
  /** Separate age metric: calendar days elapsed since invoiceDate (min 0). */
  invoiceAgeDays: number;
  dueStatus: 'NOT_DUE' | 'DUE_SOON' | 'OVERDUE';
  agingBucket: AgingBucketKey;
}

export function calculateInvoiceAgingMetrics(input: {
  invoiceDate: string;
  dueDate?: string | null;
  paymentTerms: SupplierPaymentTerms;
  creditPeriodDays: number;
  asOfDate: string;
  /** Window before dueDate classified as DUE_SOON (default 7 days). */
  dueSoonWindowDays?: number;
}): InvoiceAgingMetrics {
  const dueSoonWindow = input.dueSoonWindowDays ?? 7;
  assertNonNegativeSafeInt(dueSoonWindow, 'Due-soon window days');

  const effectiveDueDate = deriveInvoiceDueDate({
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate,
    paymentTerms: input.paymentTerms,
    creditPeriodDays: input.creditPeriodDays,
  });

  const asOfUtc = parseIsoDateOnlyUtc(input.asOfDate).getTime();
  const invUtc = parseIsoDateOnlyUtc(input.invoiceDate).getTime();
  const dueUtc = parseIsoDateOnlyUtc(effectiveDueDate).getTime();

  const invoiceAgeDays = Math.max(0, Math.floor((asOfUtc - invUtc) / MS_PER_DAY));
  const rawDiffFromDue = Math.floor((asOfUtc - dueUtc) / MS_PER_DAY);
  const daysPastDue = Math.max(0, rawDiffFromDue);

  let dueStatus: 'NOT_DUE' | 'DUE_SOON' | 'OVERDUE';
  if (rawDiffFromDue > 0) {
    dueStatus = 'OVERDUE';
  } else if (-rawDiffFromDue <= dueSoonWindow) {
    dueStatus = 'DUE_SOON';
  } else {
    dueStatus = 'NOT_DUE';
  }

  let agingBucket: AgingBucketKey;
  if (daysPastDue <= 30) {
    agingBucket = '0_30';
  } else if (daysPastDue <= 60) {
    agingBucket = '31_60';
  } else if (daysPastDue <= 90) {
    agingBucket = '61_90';
  } else {
    agingBucket = '90_PLUS';
  }

  return {
    effectiveDueDate,
    daysPastDue,
    invoiceAgeDays,
    dueStatus,
    agingBucket,
  };
}
