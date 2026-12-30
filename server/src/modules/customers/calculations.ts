import type {
  CreditLimitExceededAction,
  CreditOverdueAction,
  CreditReturnAllocationResultDto,
  CustomerAgingBucketKey,
  CustomerCounterPrefix,
  CustomerCreditEligibilityDto,
  CustomerLedgerDirection,
  CustomerLedgerEntryType,
  CustomerLedgerReconciliationDto,
  CustomerReceivableStatus,
  ExcessReturnSettlement,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { getIndianFinancialYearCode, roundDivHalfUp } from '../pos/gst.js';

export { getIndianFinancialYearCode, roundDivHalfUp };

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const MS_PER_DAY = 86_400_000;

function assertSafeNonNegativeInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError(`${label} must be a non-negative safe integer.`, 400, 'VALIDATION_ERROR');
  }
}

function assertSafePositiveInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError(`${label} must be a positive safe integer.`, 400, 'VALIDATION_ERROR');
  }
}

function assertSafeSignedPaise(value: bigint, label: string): number {
  if (value < MIN_SAFE_BIGINT || value > MAX_SAFE_BIGINT) {
    throw new AppError(`${label} exceeds safe integer range.`, 400, 'VALIDATION_ERROR');
  }
  return Number(value);
}

function assertSafeNonNegativePaise(value: bigint, label: string): number {
  if (value < 0n) {
    throw new AppError(`${label} cannot be negative.`, 400, 'VALIDATION_ERROR');
  }
  if (value > MAX_SAFE_BIGINT) {
    throw new AppError(`${label} exceeds safe integer range.`, 400, 'VALIDATION_ERROR');
  }
  return Number(value);
}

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

// --- 1. Document Numbering & Reference Normalization ---

/**
 * Formats shop-scoped customer/Khata document identifiers.
 * Examples: CUST-00001 (GLOBAL), REC-2627-000001, RCP-2627-000001, ADJ-2627-000001.
 */
export function formatCustomerDocNumber(
  prefix: CustomerCounterPrefix,
  financialYear: string,
  sequence: number,
): string {
  assertSafePositiveInt(sequence, 'Sequence');
  if (prefix === 'CUST') {
    if (financialYear !== 'GLOBAL' && !/^\d{4}$/.test(financialYear)) {
      throw new AppError(
        'Customer code financialYear must be GLOBAL or a 4-digit FY code.',
        400,
        'VALIDATION_ERROR',
      );
    }
    return `CUST-${String(sequence).padStart(5, '0')}`;
  }
  if (!/^\d{4}$/.test(financialYear)) {
    throw new AppError(
      'Financial year must be a 4-digit code (e.g., 2627).',
      400,
      'VALIDATION_ERROR',
    );
  }
  return `${prefix}-${financialYear}-${String(sequence).padStart(6, '0')}`;
}

/**
 * Normalizes payment UTR / cheque / bank references for duplicate detection.
 */
export function normalizeCustomerPaymentRef(ref: string): string {
  return ref.trim().replace(/\s+/g, '').toUpperCase();
}

// --- 2. Opening Balance & Customer Ledger Sign Convention (Decisions #5 & #9) ---

const ALLOWED_LEDGER_ENTRY_TYPES = new Set<string>([
  'OPENING_BALANCE',
  'CREDIT_SALE',
  'CUSTOMER_PAYMENT',
  'CUSTOMER_ADVANCE',
  'SALES_RETURN',
  'PAYMENT_REVERSAL',
  'CREDIT_ADJUSTMENT',
]);

/**
 * Computes signed amount in integer paise under the receivable-centric convention:
 * - DEBIT_RECEIVABLE  -> > 0 (increases customer Baaki / owed to shop)
 * - CREDIT_RECEIVABLE -> < 0 (decreases customer Baaki / Jama / Wapsi / Advance)
 * Zero-delta and allocation entries are strictly rejected (Approved Decision #5).
 */
export function computeCustomerLedgerSignedAmount(input: {
  entryType: CustomerLedgerEntryType | string;
  direction: CustomerLedgerDirection | string;
  magnitudeMinor: number;
}): number {
  if (!ALLOWED_LEDGER_ENTRY_TYPES.has(input.entryType)) {
    throw new AppError(
      `Unsupported customer ledger entry type "${input.entryType}". Allocations must be recorded in CustomerAllocationEvent only.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  if (input.direction !== 'DEBIT_RECEIVABLE' && input.direction !== 'CREDIT_RECEIVABLE') {
    throw new AppError(
      `Unsupported ledger direction "${input.direction}". Zero-delta/memo ledger entries are forbidden.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  assertSafePositiveInt(input.magnitudeMinor, 'Ledger entry amount');

  const magBig = BigInt(input.magnitudeMinor);
  const signedBig = input.direction === 'DEBIT_RECEIVABLE' ? magBig : -magBig;
  return assertSafeSignedPaise(signedBig, 'Ledger signed amount');
}

export interface OpeningBalancePostingResult {
  hasOpeningBalance: boolean;
  openingBalanceMinor: number;
  direction: CustomerLedgerDirection | null;
  signedAmountMinor: number;
  createsReceivable: boolean;
  createsOpeningAdvancePayment: boolean;
  /** Always false — opening Jama advances are NEVER counted as cash/UPI collections. */
  countsAsCashCollection: false;
}

/**
 * Validates and classifies positive Baaki (DEBIT_RECEIVABLE) vs. negative Jama
 * (CREDIT_RECEIVABLE) opening balances (Approved Decision #9).
 */
export function computeOpeningBalancePosting(input: {
  openingBalanceMinor: number;
  openingBalanceDirection?: CustomerLedgerDirection | null;
  openingBalanceReason?: string | null;
}): OpeningBalancePostingResult {
  assertSafeNonNegativeInt(input.openingBalanceMinor, 'Opening balance');
  if (input.openingBalanceMinor === 0) {
    if (input.openingBalanceDirection !== null && input.openingBalanceDirection !== undefined) {
      throw new AppError(
        'Opening balance direction must be omitted when opening balance is zero.',
        400,
        'INVALID_OPENING_BALANCE',
      );
    }
    return {
      hasOpeningBalance: false,
      openingBalanceMinor: 0,
      direction: null,
      signedAmountMinor: 0,
      createsReceivable: false,
      createsOpeningAdvancePayment: false,
      countsAsCashCollection: false,
    };
  }

  if (
    input.openingBalanceDirection !== 'DEBIT_RECEIVABLE' &&
    input.openingBalanceDirection !== 'CREDIT_RECEIVABLE'
  ) {
    throw new AppError(
      'Specify DEBIT_RECEIVABLE (Baaki) or CREDIT_RECEIVABLE (Jama) for a non-zero opening balance.',
      400,
      'INVALID_OPENING_BALANCE',
    );
  }
  if (!input.openingBalanceReason || input.openingBalanceReason.trim().length < 3) {
    throw new AppError(
      'A mandatory audit reason is required for a non-zero opening balance.',
      400,
      'INVALID_OPENING_BALANCE',
    );
  }

  const signedAmountMinor = computeCustomerLedgerSignedAmount({
    entryType: 'OPENING_BALANCE',
    direction: input.openingBalanceDirection,
    magnitudeMinor: input.openingBalanceMinor,
  });

  return {
    hasOpeningBalance: true,
    openingBalanceMinor: input.openingBalanceMinor,
    direction: input.openingBalanceDirection,
    signedAmountMinor,
    createsReceivable: input.openingBalanceDirection === 'DEBIT_RECEIVABLE',
    createsOpeningAdvancePayment: input.openingBalanceDirection === 'CREDIT_RECEIVABLE',
    countsAsCashCollection: false,
  };
}

export interface CustomerLedgerEntryCalcInput {
  entryType: CustomerLedgerEntryType | string;
  direction: CustomerLedgerDirection | string;
  signedAmountMinor: number;
}

export interface CustomerLedgerBalanceSummary {
  totalDebitMinor: number;
  totalCreditMinor: number;
  /** Positive = customer owes shop (Baaki); Negative = shop holds advance (Jama). */
  balanceMinor: number;
  runningBalancesMinor: number[];
}

/**
 * Computes totals and chronological running balances from append-only ledger entries.
 * Entries must be supplied in chronological order (oldest -> newest) for runningBalancesMinor.
 */
export function calculateCustomerLedgerBalance(
  entries: readonly CustomerLedgerEntryCalcInput[],
): CustomerLedgerBalanceSummary {
  let totalDebit = 0n;
  let totalCredit = 0n;
  let running = 0n;
  const runningBalancesMinor: number[] = [];

  for (const entry of entries) {
    if (!ALLOWED_LEDGER_ENTRY_TYPES.has(entry.entryType)) {
      throw new AppError(
        `Invalid customer ledger entry type "${entry.entryType}".`,
        400,
        'VALIDATION_ERROR',
      );
    }
    if (!Number.isSafeInteger(entry.signedAmountMinor) || entry.signedAmountMinor === 0) {
      throw new AppError(
        'Customer ledger signedAmountMinor must be a non-zero safe integer in paise.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (entry.direction === 'DEBIT_RECEIVABLE' && entry.signedAmountMinor < 0) {
      throw new AppError(
        'DEBIT_RECEIVABLE entry must have positive signedAmountMinor.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (entry.direction === 'CREDIT_RECEIVABLE' && entry.signedAmountMinor > 0) {
      throw new AppError(
        'CREDIT_RECEIVABLE entry must have negative signedAmountMinor.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (entry.direction !== 'DEBIT_RECEIVABLE' && entry.direction !== 'CREDIT_RECEIVABLE') {
      throw new AppError(
        `Invalid customer ledger direction "${entry.direction}".`,
        400,
        'VALIDATION_ERROR',
      );
    }

    const signedBig = BigInt(entry.signedAmountMinor);
    if (signedBig > 0n) {
      totalDebit += signedBig;
    } else {
      totalCredit += -signedBig;
    }
    running += signedBig;
    runningBalancesMinor.push(assertSafeSignedPaise(running, 'Running Baaki balance'));
  }

  return {
    totalDebitMinor: assertSafeNonNegativePaise(totalDebit, 'Total debit'),
    totalCreditMinor: assertSafeNonNegativePaise(totalCredit, 'Total credit'),
    balanceMinor: assertSafeSignedPaise(running, 'Customer ledger balance'),
    runningBalancesMinor,
  };
}

// --- 3. Receivable & Payment Conservation Invariants ---

export function calculateReceivableOutstanding(input: {
  principalMinor: number;
  paidMinor: number;
  returnedMinor: number;
  adjustedDownMinor: number;
  isWrittenOff?: boolean;
}): {
  outstandingMinor: number;
  settledMinor: number;
  status: CustomerReceivableStatus;
} {
  assertSafePositiveInt(input.principalMinor, 'Principal');
  assertSafeNonNegativeInt(input.paidMinor, 'Paid amount');
  assertSafeNonNegativeInt(input.returnedMinor, 'Returned amount');
  assertSafeNonNegativeInt(input.adjustedDownMinor, 'Adjusted-down amount');

  const principalBig = BigInt(input.principalMinor);
  const settledBig =
    BigInt(input.paidMinor) + BigInt(input.returnedMinor) + BigInt(input.adjustedDownMinor);
  if (settledBig > principalBig) {
    throw new AppError(
      'Sum of paid, returned, and adjusted amounts cannot exceed receivable principal.',
      400,
      'VALIDATION_ERROR',
    );
  }
  const outstandingBig = principalBig - settledBig;
  const outstandingMinor = assertSafeNonNegativePaise(outstandingBig, 'Outstanding receivable');
  const settledMinor = assertSafeNonNegativePaise(settledBig, 'Settled receivable');

  let status: CustomerReceivableStatus;
  if (input.isWrittenOff && outstandingMinor === 0) {
    status = 'WRITTEN_OFF';
  } else if (outstandingMinor === 0) {
    status = 'SETTLED';
  } else if (input.paidMinor > 0 || input.returnedMinor > 0 || input.adjustedDownMinor > 0) {
    status = 'PARTIALLY_PAID';
  } else {
    status = 'OPEN';
  }

  return { outstandingMinor, settledMinor, status };
}

export function assertPaymentConservation(input: {
  amountMinor: number;
  allocatedTotalMinor: number;
  unallocatedAdvanceMinor: number;
  isReversed?: boolean;
}): void {
  assertSafePositiveInt(input.amountMinor, 'Payment amount');
  assertSafeNonNegativeInt(input.allocatedTotalMinor, 'Allocated total');
  assertSafeNonNegativeInt(input.unallocatedAdvanceMinor, 'Unallocated advance');

  if (input.isReversed) {
    if (input.unallocatedAdvanceMinor !== 0) {
      throw new AppError(
        'Reversed payment must have zero unallocatedAdvanceMinor.',
        400,
        'VALIDATION_ERROR',
      );
    }
    return;
  }

  const sumBig = BigInt(input.allocatedTotalMinor) + BigInt(input.unallocatedAdvanceMinor);
  if (sumBig !== BigInt(input.amountMinor)) {
    throw new AppError(
      'Payment conservation violated: allocatedTotalMinor + unallocatedAdvanceMinor must equal amountMinor.',
      400,
      'VALIDATION_ERROR',
    );
  }
}

// --- 4. Credit Period, Due Date & Aging Helpers (Approved Decision #8) ---

export function deriveCustomerDueDate(input: {
  issueDate: string;
  dueDate?: string | null;
  creditPeriodDays: number;
}): string {
  const issueUtc = parseIsoDateOnlyUtc(input.issueDate);
  if (input.dueDate) {
    const dueUtc = parseIsoDateOnlyUtc(input.dueDate);
    if (dueUtc.getTime() < issueUtc.getTime()) {
      throw new AppError('Due date cannot be earlier than issue date.', 400, 'VALIDATION_ERROR');
    }
    return input.dueDate;
  }
  assertSafeNonNegativeInt(input.creditPeriodDays, 'Credit period days');
  return formatUtcDateOnly(new Date(issueUtc.getTime() + input.creditPeriodDays * MS_PER_DAY));
}

export interface CustomerAgingMetrics {
  effectiveDueDate: string;
  /** Days past dueDate (0 when not yet past due). Primary aging anchor. */
  daysPastDue: number;
  /** Separate metric: days elapsed since issueDate (min 0). */
  invoiceAgeDays: number;
  /** Days past dueDate beyond overdueGraceDays (>0 means strictly overdue). */
  daysPastGrace: number;
  isOverdue: boolean;
  dueStatus: 'NOT_DUE' | 'DUE_SOON' | 'OVERDUE';
  agingBucket: CustomerAgingBucketKey;
}

export function calculateCustomerAgingMetrics(input: {
  issueDate: string;
  dueDate?: string | null;
  creditPeriodDays: number;
  asOfDate: string;
  overdueGraceDays?: number;
  dueSoonWindowDays?: number;
}): CustomerAgingMetrics {
  const graceDays = input.overdueGraceDays ?? 0;
  const dueSoonWindow = input.dueSoonWindowDays ?? 7;
  assertSafeNonNegativeInt(graceDays, 'Overdue grace days');
  assertSafeNonNegativeInt(dueSoonWindow, 'Due-soon window days');

  const effectiveDueDate = deriveCustomerDueDate({
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    creditPeriodDays: input.creditPeriodDays,
  });

  const asOfMs = parseIsoDateOnlyUtc(input.asOfDate).getTime();
  const issueMs = parseIsoDateOnlyUtc(input.issueDate).getTime();
  const dueMs = parseIsoDateOnlyUtc(effectiveDueDate).getTime();

  const invoiceAgeDays = Math.max(0, Math.floor((asOfMs - issueMs) / MS_PER_DAY));
  const rawDiffFromDue = Math.floor((asOfMs - dueMs) / MS_PER_DAY);
  const daysPastDue = Math.max(0, rawDiffFromDue);
  const daysPastGrace = Math.max(0, rawDiffFromDue - graceDays);
  const isOverdue = rawDiffFromDue > graceDays;

  let dueStatus: 'NOT_DUE' | 'DUE_SOON' | 'OVERDUE';
  if (isOverdue) {
    dueStatus = 'OVERDUE';
  } else if (rawDiffFromDue <= 0 && -rawDiffFromDue <= dueSoonWindow) {
    dueStatus = 'DUE_SOON';
  } else if (rawDiffFromDue > 0) {
    // Within grace period: still past dueDate, treat as DUE_SOON until grace expires.
    dueStatus = 'DUE_SOON';
  } else {
    dueStatus = 'NOT_DUE';
  }

  let agingBucket: CustomerAgingBucketKey;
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
    daysPastGrace,
    isOverdue,
    dueStatus,
    agingBucket,
  };
}

// --- 5. Gross Credit Exposure, Null-Limit Semantics & Eligibility (Decisions #2, #3, #6) ---

export function calculateGrossCreditExposure(input: {
  openReceivablesOutstandingMinor: readonly number[];
  unallocatedAdvancesMinor: readonly number[];
  effectiveCreditLimitMinor: number | null;
}): {
  grossOutstandingMinor: number;
  unallocatedAdvanceMinor: number;
  netBalanceMinor: number;
  availableCreditMinor: number;
} {
  let grossBig = 0n;
  for (const val of input.openReceivablesOutstandingMinor) {
    assertSafeNonNegativeInt(val, 'Open receivable outstanding');
    grossBig += BigInt(val);
  }
  let advBig = 0n;
  for (const val of input.unallocatedAdvancesMinor) {
    assertSafeNonNegativeInt(val, 'Unallocated advance');
    advBig += BigInt(val);
  }
  if (input.effectiveCreditLimitMinor !== null) {
    assertSafeNonNegativeInt(input.effectiveCreditLimitMinor, 'Effective credit limit');
  }

  const netBig = grossBig - advBig;
  // Approved Decisions #2 & #3:
  // - null limit means NOT CONFIGURED (availableCreditMinor = 0, NEVER unlimited)
  // - unallocated advances do NOT reduce grossOutstandingMinor
  let availableBig = 0n;
  if (input.effectiveCreditLimitMinor !== null && input.effectiveCreditLimitMinor > 0) {
    const limitBig = BigInt(input.effectiveCreditLimitMinor);
    availableBig = limitBig > grossBig ? limitBig - grossBig : 0n;
  }

  return {
    grossOutstandingMinor: assertSafeNonNegativePaise(grossBig, 'Gross outstanding'),
    unallocatedAdvanceMinor: assertSafeNonNegativePaise(advBig, 'Unallocated advance'),
    netBalanceMinor: assertSafeSignedPaise(netBig, 'Net customer balance'),
    availableCreditMinor: assertSafeNonNegativePaise(availableBig, 'Available credit'),
  };
}

export interface CreditEligibilityEvaluation {
  eligibility: CustomerCreditEligibilityDto;
  allowedWithoutOverride: boolean;
  requiresOverride: boolean;
  blockCode:
    | null
    | 'CREDIT_DISABLED'
    | 'CREDIT_LIMIT_NOT_CONFIGURED'
    | 'CREDIT_LIMIT_EXCEEDED'
    | 'CUSTOMER_OVERDUE_BLOCKED';
  blockMessage: string | null;
  warnings: string[];
}

export function evaluateCreditEligibility(input: {
  creditEnabled: boolean;
  customerCreditLimitMinor: number | null;
  shopDefaultCreditLimitMinor: number | null;
  customerCreditPeriodDays: number | null;
  shopDefaultCreditPeriodDays: number;
  overdueGraceDays: number;
  overdueAction: CreditOverdueAction;
  limitExceededAction: CreditLimitExceededAction;
  asOfDate: string;
  openReceivables: readonly {
    issueDate: string;
    dueDate: string;
    outstandingMinor: number;
  }[];
  unallocatedAdvancesMinor: readonly number[];
  requestedCreditMinor: number;
}): CreditEligibilityEvaluation {
  assertSafeNonNegativeInt(input.requestedCreditMinor, 'Requested credit amount');
  const effectiveCreditLimitMinor =
    input.customerCreditLimitMinor ?? input.shopDefaultCreditLimitMinor;
  const effectiveCreditPeriodDays =
    input.customerCreditPeriodDays ?? input.shopDefaultCreditPeriodDays;

  const exposure = calculateGrossCreditExposure({
    openReceivablesOutstandingMinor: input.openReceivables.map((r) => r.outstandingMinor),
    unallocatedAdvancesMinor: input.unallocatedAdvancesMinor,
    effectiveCreditLimitMinor,
  });

  let overdueCount = 0;
  let overdueAmountBig = 0n;
  for (const rec of input.openReceivables) {
    if (rec.outstandingMinor <= 0) continue;
    const aging = calculateCustomerAgingMetrics({
      issueDate: rec.issueDate,
      dueDate: rec.dueDate,
      creditPeriodDays: effectiveCreditPeriodDays,
      asOfDate: input.asOfDate,
      overdueGraceDays: input.overdueGraceDays,
    });
    if (aging.isOverdue) {
      overdueCount += 1;
      overdueAmountBig += BigInt(rec.outstandingMinor);
    }
  }
  const overdueAmountMinor = assertSafeNonNegativePaise(overdueAmountBig, 'Overdue amount');
  const isOverdue = overdueCount > 0;
  const warnings: string[] = [];

  let blockCode: CreditEligibilityEvaluation['blockCode'] = null;
  let blockMessage: string | null = null;
  let requiresOverride = false;

  if (!input.creditEnabled) {
    blockCode = 'CREDIT_DISABLED';
    blockMessage = 'Khata credit is disabled for this customer.';
  } else if (isOverdue && input.overdueAction === 'BLOCK') {
    blockCode = 'CUSTOMER_OVERDUE_BLOCKED';
    blockMessage = 'Customer has overdue Khata receivables.';
    requiresOverride = true;
  } else {
    if (isOverdue && input.overdueAction === 'WARN') {
      warnings.push('Customer has overdue Khata receivables.');
    }
    if (effectiveCreditLimitMinor === null) {
      blockCode = 'CREDIT_LIMIT_NOT_CONFIGURED';
      blockMessage =
        'No credit limit is configured for this customer. Configure a limit before extending credit.';
      requiresOverride = input.limitExceededAction === 'REQUIRE_OVERRIDE';
    } else {
      const projected = BigInt(exposure.grossOutstandingMinor) + BigInt(input.requestedCreditMinor);
      if (effectiveCreditLimitMinor === 0 || projected > BigInt(effectiveCreditLimitMinor)) {
        blockCode = 'CREDIT_LIMIT_EXCEEDED';
        blockMessage =
          effectiveCreditLimitMinor === 0
            ? 'Customer credit limit is ₹0. Override or increase limit before extending credit.'
            : 'Requested credit exceeds customer available credit limit.';
        requiresOverride = input.limitExceededAction === 'REQUIRE_OVERRIDE';
      }
    }
  }

  const allowedWithoutOverride = blockCode === null;
  const eligibility: CustomerCreditEligibilityDto = {
    creditEnabled: input.creditEnabled,
    effectiveCreditLimitMinor,
    effectiveCreditPeriodDays,
    grossOutstandingMinor: exposure.grossOutstandingMinor,
    unallocatedAdvanceMinor: exposure.unallocatedAdvanceMinor,
    netBalanceMinor: exposure.netBalanceMinor,
    availableCreditMinor: exposure.availableCreditMinor,
    isOverdue,
    overdueCount,
    overdueAmountMinor,
    canExtendCreditWithoutOverride:
      input.creditEnabled &&
      !(isOverdue && input.overdueAction === 'BLOCK') &&
      effectiveCreditLimitMinor !== null &&
      exposure.availableCreditMinor > 0,
  };

  return {
    eligibility,
    allowedWithoutOverride,
    requiresOverride,
    blockCode,
    blockMessage,
    warnings,
  };
}

/**
 * Approved Decision #6: block archival when either gross outstanding receivable
 * or unallocated advance is non-zero.
 */
export function assertCustomerArchivable(input: {
  grossOutstandingMinor: number;
  unallocatedAdvanceMinor: number;
}): void {
  assertSafeNonNegativeInt(input.grossOutstandingMinor, 'Gross outstanding');
  assertSafeNonNegativeInt(input.unallocatedAdvanceMinor, 'Unallocated advance');
  if (input.grossOutstandingMinor > 0 || input.unallocatedAdvanceMinor > 0) {
    throw new AppError(
      'Cannot archive customer with non-zero outstanding receivable or unallocated advance.',
      409,
      'CUSTOMER_HAS_OPEN_BALANCE',
    );
  }
}

// --- 6. Payment & Advance Allocation Helpers ---

export interface OpenReceivableForAllocation {
  receivableId: string;
  receivableNumber: string;
  issueDate: string;
  dueDate: string;
  outstandingMinor: number;
}

export interface ComputedReceivableAllocation {
  receivableId: string;
  receivableNumber: string;
  allocatedMinor: number;
  previousOutstandingMinor: number;
  remainingOutstandingMinor: number;
}

export interface PaymentAllocationResult {
  paymentAmountMinor: number;
  allocatedTotalMinor: number;
  unallocatedAdvanceMinor: number;
  allocations: ComputedReceivableAllocation[];
}

/**
 * Allocates a customer payment across open receivables using either explicit
 * allocations or oldest-due FIFO order. Any remainder becomes unallocatedAdvanceMinor.
 */
export function allocateCustomerPayment(input: {
  paymentAmountMinor: number;
  openReceivables: readonly OpenReceivableForAllocation[];
  allocations?: readonly { receivableId: string; amountMinor: number }[];
  autoAllocateFifo?: boolean;
}): PaymentAllocationResult {
  assertSafePositiveInt(input.paymentAmountMinor, 'Payment amount');
  const explicit = input.allocations ?? [];
  const autoFifo = input.autoAllocateFifo ?? false;

  if (autoFifo && explicit.length > 0) {
    throw new AppError(
      'Choose either auto-FIFO allocation or explicit receivable allocations, not both.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const recMap = new Map<string, OpenReceivableForAllocation>();
  for (const r of input.openReceivables) {
    assertSafeNonNegativeInt(r.outstandingMinor, 'Receivable outstanding');
    recMap.set(r.receivableId, r);
  }

  const allocatedByRec = new Map<string, number>();

  if (autoFifo) {
    const sorted = [...input.openReceivables]
      .filter((r) => r.outstandingMinor > 0)
      .sort((a, b) => {
        if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.issueDate !== b.issueDate) return a.issueDate.localeCompare(b.issueDate);
        return a.receivableId.localeCompare(b.receivableId);
      });

    let remaining = BigInt(input.paymentAmountMinor);
    for (const rec of sorted) {
      if (remaining <= 0n) break;
      const take =
        remaining < BigInt(rec.outstandingMinor) ? remaining : BigInt(rec.outstandingMinor);
      allocatedByRec.set(rec.receivableId, Number(take));
      remaining -= take;
    }
  } else {
    let allocSumBig = 0n;
    for (const item of explicit) {
      assertSafePositiveInt(item.amountMinor, 'Allocation amount');
      const rec = recMap.get(item.receivableId);
      if (!rec) {
        throw new AppError(
          `Receivable ${item.receivableId} not found among open receivables.`,
          404,
          'NOT_FOUND',
        );
      }
      const nextForRec =
        BigInt(allocatedByRec.get(item.receivableId) ?? 0) + BigInt(item.amountMinor);
      if (nextForRec > BigInt(rec.outstandingMinor)) {
        throw new AppError(
          `Allocation for receivable ${rec.receivableNumber} exceeds its outstanding balance.`,
          400,
          'OVERPAYMENT_NOT_ALLOWED',
        );
      }
      allocatedByRec.set(item.receivableId, Number(nextForRec));
      allocSumBig += BigInt(item.amountMinor);
    }
    if (allocSumBig > BigInt(input.paymentAmountMinor)) {
      throw new AppError(
        'Total allocated amount exceeds payment amount.',
        400,
        'ALLOCATION_SUM_EXCEEDED',
      );
    }
  }

  const allocations: ComputedReceivableAllocation[] = [];
  let allocatedTotalBig = 0n;
  for (const [receivableId, allocatedMinor] of allocatedByRec.entries()) {
    const rec = recMap.get(receivableId)!;
    allocations.push({
      receivableId,
      receivableNumber: rec.receivableNumber,
      allocatedMinor,
      previousOutstandingMinor: rec.outstandingMinor,
      remainingOutstandingMinor: rec.outstandingMinor - allocatedMinor,
    });
    allocatedTotalBig += BigInt(allocatedMinor);
  }

  const unallocatedBig = BigInt(input.paymentAmountMinor) - allocatedTotalBig;

  return {
    paymentAmountMinor: input.paymentAmountMinor,
    allocatedTotalMinor: assertSafeNonNegativePaise(allocatedTotalBig, 'Allocated total'),
    unallocatedAdvanceMinor: assertSafeNonNegativePaise(unallocatedBig, 'Unallocated advance'),
    allocations,
  };
}

/**
 * Allocates from an existing payment's unallocated advance pool.
 * Supports explicit receivable allocations or FIFO (oldest dueDate, then issueDate).
 * Strictly requires non-zero allocation and <= unallocatedAdvanceMinor.
 */
export function allocateCustomerAdvance(input: {
  unallocatedAdvanceMinor: number;
  previousAllocatedTotalMinor: number;
  openReceivables: readonly OpenReceivableForAllocation[];
  allocations?: readonly { receivableId: string; amountMinor: number }[];
  autoAllocateFifo?: boolean;
}): {
  allocatedNowMinor: number;
  resultingAllocatedTotalMinor: number;
  resultingUnallocatedAdvanceMinor: number;
  allocations: ComputedReceivableAllocation[];
} {
  assertSafeNonNegativeInt(input.unallocatedAdvanceMinor, 'Unallocated advance');
  assertSafeNonNegativeInt(input.previousAllocatedTotalMinor, 'Previous allocated total');
  const explicit = input.allocations ?? [];
  const autoFifo = input.autoAllocateFifo ?? false;

  if (autoFifo && explicit.length > 0) {
    throw new AppError(
      'Choose either auto-FIFO allocation or explicit receivable allocations, not both.',
      400,
      'VALIDATION_ERROR',
    );
  }
  if (!autoFifo && explicit.length === 0) {
    throw new AppError('At least one receivable allocation is required.', 400, 'VALIDATION_ERROR');
  }
  if (input.unallocatedAdvanceMinor === 0) {
    throw new AppError(
      'This payment has no unallocated advance remaining.',
      409,
      'INSUFFICIENT_ADVANCE',
    );
  }

  const result = allocateCustomerPayment({
    paymentAmountMinor: input.unallocatedAdvanceMinor,
    openReceivables: input.openReceivables,
    allocations: explicit,
    autoAllocateFifo: autoFifo,
  });

  if (result.allocatedTotalMinor === 0) {
    throw new AppError(
      'No open receivables are available to allocate this advance.',
      409,
      'CONFLICT',
    );
  }

  return {
    allocatedNowMinor: result.allocatedTotalMinor,
    resultingAllocatedTotalMinor: assertSafeNonNegativePaise(
      BigInt(input.previousAllocatedTotalMinor) + BigInt(result.allocatedTotalMinor),
      'Resulting allocated total',
    ),
    resultingUnallocatedAdvanceMinor: result.unallocatedAdvanceMinor,
    allocations: result.allocations,
  };
}

// --- 7. Universal Ledger-to-Subledger Reconciliation ---

export function reconcileCustomerKhata(input: {
  ledgerEntries: readonly CustomerLedgerEntryCalcInput[];
  openReceivablesOutstandingMinor: readonly number[];
  unallocatedAdvancesMinor: readonly number[];
}): CustomerLedgerReconciliationDto {
  const ledger = calculateCustomerLedgerBalance(input.ledgerEntries);
  const exposure = calculateGrossCreditExposure({
    openReceivablesOutstandingMinor: input.openReceivablesOutstandingMinor,
    unallocatedAdvancesMinor: input.unallocatedAdvancesMinor,
    effectiveCreditLimitMinor: null,
  });

  const subledgerBig =
    BigInt(exposure.grossOutstandingMinor) - BigInt(exposure.unallocatedAdvanceMinor);
  const discrepancyBig = BigInt(ledger.balanceMinor) - subledgerBig;

  return {
    reconciled: discrepancyBig === 0n,
    ledgerBalanceMinor: ledger.balanceMinor,
    grossOutstandingMinor: exposure.grossOutstandingMinor,
    unallocatedAdvanceMinor: exposure.unallocatedAdvanceMinor,
    subledgerBalanceMinor: assertSafeSignedPaise(subledgerBig, 'Subledger balance'),
    discrepancyMinor: assertSafeSignedPaise(discrepancyBig, 'Reconciliation discrepancy'),
  };
}

// --- 8. Return Allocation Priority & Exact Last-Paisa Conservation (Decision #4 & Safeguard #1) ---

/**
 * Computes exact proportional return amount for one return line, absorbing any
 * rounding remainder on the final returned unit so cumulative returns equal
 * originalMinor strictly down to the last paisa.
 */
export function computeProportionalReturnMinor(input: {
  originalMinor: number;
  alreadyReturnedMinor: number;
  originalQtyMilli: number;
  alreadyReturnedQtyMilli: number;
  returnQtyMilli: number;
}): number {
  assertSafeNonNegativeInt(input.originalMinor, 'Original line amount');
  assertSafeNonNegativeInt(input.alreadyReturnedMinor, 'Already returned line amount');
  assertSafePositiveInt(input.originalQtyMilli, 'Original quantity');
  assertSafeNonNegativeInt(input.alreadyReturnedQtyMilli, 'Already returned quantity');
  assertSafePositiveInt(input.returnQtyMilli, 'Return quantity');

  const remainingQty = input.originalQtyMilli - input.alreadyReturnedQtyMilli;
  if (input.returnQtyMilli > remainingQty) {
    throw new AppError(
      'Return quantity exceeds remaining returnable quantity.',
      400,
      'RETURN_QTY_EXCEEDED',
    );
  }
  const remainingMinor = BigInt(input.originalMinor) - BigInt(input.alreadyReturnedMinor);
  if (remainingMinor < 0n) {
    throw new AppError('Already returned amount exceeds original amount.', 400, 'VALIDATION_ERROR');
  }
  if (input.returnQtyMilli === remainingQty) {
    return assertSafeNonNegativePaise(remainingMinor, 'Final return amount');
  }
  const prorated = roundDivHalfUp(
    BigInt(input.originalMinor) * BigInt(input.returnQtyMilli),
    BigInt(input.originalQtyMilli),
  );
  const clamped = prorated > remainingMinor ? remainingMinor : prorated;
  return assertSafeNonNegativePaise(clamped, 'Prorated return amount');
}

/**
 * Deterministically allocates a return total across multiple target buckets/tenders
 * proportional to weights using exact BigInt largest-remainder (Hamilton) math.
 * Invariant: sum(result) === targetReturnMinor strictly.
 */
export function allocateProportionalReturnShares(
  weightsMinor: readonly number[],
  targetReturnMinor: number,
): number[] {
  assertSafeNonNegativeInt(targetReturnMinor, 'Target return amount');
  if (targetReturnMinor === 0 || weightsMinor.length === 0) {
    if (targetReturnMinor > 0 && weightsMinor.length === 0) {
      throw new AppError(
        'Cannot allocate return total with no target buckets.',
        400,
        'VALIDATION_ERROR',
      );
    }
    return weightsMinor.map(() => 0);
  }

  let totalWeight = 0n;
  for (const w of weightsMinor) {
    assertSafeNonNegativeInt(w, 'Weight');
    totalWeight += BigInt(w);
  }
  const targetBig = BigInt(targetReturnMinor);
  if (targetBig > totalWeight) {
    throw new AppError(
      'Return allocation target exceeds total eligible bucket value.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const entries = weightsMinor.map((w, index) => {
    const num = BigInt(w) * targetBig;
    return { index, share: num / totalWeight, remainder: num % totalWeight };
  });
  let allocated = entries.reduce((acc, e) => acc + e.share, 0n);
  let leftover = targetBig - allocated;

  const ranked = [...entries].sort((a, b) => {
    if (a.remainder !== b.remainder) {
      return a.remainder > b.remainder ? -1 : 1;
    }
    return a.index - b.index;
  });

  for (let i = 0; leftover > 0n && i < ranked.length; i += 1) {
    ranked[i]!.share += 1n;
    allocated += 1n;
    leftover -= 1n;
  }

  return entries.map((e) => assertSafeNonNegativePaise(e.share, 'Return share'));
}

/**
 * Approved Decision #4 & Safeguard #1:
 * 1. Reduce unpaid CustomerReceivable first (KHATA_ADJUSTMENT).
 * 2. Remaining eligible amount is bounded by net collected non-credit amounts
 *    minus prior non-Khata refunds/advances.
 * 3. Remaining amount settles explicitly via ORIGINAL_METHOD payout OR CUSTOMER_ADVANCE.
 */
export function calculateCreditReturnAllocation(input: {
  totalReturnMinor: number;
  receivableOutstandingMinor: number;
  /** Net non-credit cash/UPI/card paid at checkout + collections allocated to this sale's receivable. */
  totalCollectedPaidMinor: number;
  /** Sum of prior non-Khata refunds (CASH/UPI_MANUAL/CARD_MANUAL/CUSTOMER_ADVANCE) on this sale. */
  priorNonKhataRefundedMinor: number;
  excessSettlement?: ExcessReturnSettlement | null;
}): CreditReturnAllocationResultDto {
  assertSafeNonNegativeInt(input.totalReturnMinor, 'Total return amount');
  assertSafeNonNegativeInt(input.receivableOutstandingMinor, 'Receivable outstanding');
  assertSafeNonNegativeInt(input.totalCollectedPaidMinor, 'Total collected paid');
  assertSafeNonNegativeInt(input.priorNonKhataRefundedMinor, 'Prior non-Khata refunded');

  if (input.priorNonKhataRefundedMinor > input.totalCollectedPaidMinor) {
    throw new AppError(
      'Prior non-Khata refunds cannot exceed total collected paid amount.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const returnBig = BigInt(input.totalReturnMinor);
  const outstandingBig = BigInt(input.receivableOutstandingMinor);

  const khataBig = returnBig < outstandingBig ? returnBig : outstandingBig;
  const remainingBig = returnBig - khataBig;
  const maxEligibleCashOrAdvanceBig =
    BigInt(input.totalCollectedPaidMinor) - BigInt(input.priorNonKhataRefundedMinor);

  if (remainingBig > maxEligibleCashOrAdvanceBig) {
    throw new AppError(
      'Remaining return value exceeds refundable non-credit collected amount.',
      409,
      'REFUND_EXCEEDS_PAID',
    );
  }

  let settlementMode: ExcessReturnSettlement | null = null;
  let originalRefundPayoutBig = 0n;
  let customerAdvanceCreatedBig = 0n;

  if (remainingBig > 0n) {
    settlementMode = input.excessSettlement ?? 'ORIGINAL_METHOD';
    if (settlementMode === 'CUSTOMER_ADVANCE') {
      customerAdvanceCreatedBig = remainingBig;
    } else {
      originalRefundPayoutBig = remainingBig;
    }
  }

  return {
    totalReturnMinor: input.totalReturnMinor,
    khataAdjustmentMinor: assertSafeNonNegativePaise(khataBig, 'Khata adjustment'),
    remainingEligibleMinor: assertSafeNonNegativePaise(remainingBig, 'Remaining eligible'),
    originalRefundPayoutMinor: assertSafeNonNegativePaise(
      originalRefundPayoutBig,
      'Original refund payout',
    ),
    customerAdvanceCreatedMinor: assertSafeNonNegativePaise(
      customerAdvanceCreatedBig,
      'Customer advance created',
    ),
    resultingReceivableOutstandingMinor: assertSafeNonNegativePaise(
      outstandingBig - khataBig,
      'Resulting receivable outstanding',
    ),
    settlementMode,
  };
}
