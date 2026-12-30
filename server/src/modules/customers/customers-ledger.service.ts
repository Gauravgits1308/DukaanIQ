import mongoose from 'mongoose';
import type {
  CustomerLedgerDirection,
  CustomerLedgerEntryDto,
  CustomerLedgerEntryType,
  CustomerLedgerViewResponse,
  CustomerStatementViewResponse,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { ShopModel } from '../shops/shop.model.js';
import { CustomerModel } from './customer.model.js';
import { CustomerAdjustmentModel } from './customerAdjustment.model.js';
import {
  CustomerLedgerEntryModel,
  type CustomerLedgerEntryDocument,
} from './customerLedgerEntry.model.js';
import { CustomerPaymentModel } from './customerPayment.model.js';
import { CustomerPaymentReversalEventModel } from './customerPaymentReversalEvent.model.js';
import { CustomerReceivableModel } from './customerReceivable.model.js';
import { loadUserNamesMap } from './customers-payments.service.js';
import { getCustomerById } from './customers.service.js';

const MAX_STATEMENT_ROWS = 10_000;
const ALLOWED_ENTRY_TYPES = new Set<string>([
  'OPENING_BALANCE',
  'CREDIT_SALE',
  'CUSTOMER_PAYMENT',
  'CUSTOMER_ADVANCE',
  'SALES_RETURN',
  'PAYMENT_REVERSAL',
  'CREDIT_ADJUSTMENT',
]);
const ALLOWED_DIRECTIONS = new Set<string>(['DEBIT_RECEIVABLE', 'CREDIT_RECEIVABLE']);

function assertObjectId(id: string, label: string): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`${label} not found in this shop.`, 404, 'NOT_FOUND');
  }
  return new mongoose.Types.ObjectId(id);
}

function toSafeBigInt(value: unknown, label: string): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new AppError(`${label} exceeds safe integer precision.`, 500, 'INTERNAL_SERVER_ERROR');
    }
    return BigInt(value);
  }
  // Handles MongoDB BSON Long / Int64 serialized values without float conversion.
  return BigInt(String(value));
}

function toSafeNumber(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new AppError(`${label} exceeds safe integer range.`, 500, 'INTERNAL_SERVER_ERROR');
  }
  return Number(value);
}

export function isValidIsoDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

/**
 * Formats an IST YYYY-MM-DD calendar date into Indian DD/MM/YYYY without timezone drift.
 */
export function formatIsoDateToIndian(dateOnly: string): string {
  const [y, m, d] = dateOnly.split('-');
  if (!y || !m || !d) return dateOnly;
  return `${d}/${m}/${y}`;
}

/**
 * Formats integer paise into a decimal INR string (e.g., 12345 -> "123.45", -50 -> "-0.50")
 * using exact BigInt arithmetic with zero floating-point conversion.
 */
export function formatPaiseAsDecimalInr(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new AppError(
      'Monetary value must be a safe integer in paise.',
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  const big = BigInt(paise);
  const sign = big < 0n ? '-' : '';
  const abs = big < 0n ? -big : big;
  const rupees = abs / 100n;
  const rem = abs % 100n;
  return `${sign}${rupees.toString()}.${rem.toString().padStart(2, '0')}`;
}

// Neutralizes CSV formula injection for user-controlled text, including leading
// whitespace or ASCII control characters preceding =, +, -, or @.
function isDangerousCsvPrefix(raw: string): boolean {
  if (raw.length === 0) return false;
  if (raw[0] === '\t' || raw[0] === '\r') return true;
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || /\s/.test(raw[i]!)) {
      continue;
    }
    return raw[i] === '=' || raw[i] === '+' || raw[i] === '-' || raw[i] === '@';
  }
  return false;
}

export function escapeCsvTextCell(value: string | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = isDangerousCsvPrefix(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

function escapeCsvNumberCell(value: number): string {
  if (!Number.isSafeInteger(value)) {
    throw new AppError('CSV numeric value must be a safe integer.', 500, 'INTERNAL_SERVER_ERROR');
  }
  return String(value);
}

export interface LedgerQueryOptions {
  fromDate?: string;
  toDate?: string;
  entryType?: string;
  direction?: string;
  page?: number;
  limit?: number;
}

interface ParsedLedgerQuery {
  fromDate: string | null;
  toDate: string | null;
  entryType: CustomerLedgerEntryType | null;
  direction: CustomerLedgerDirection | null;
  page: number;
  limit: number;
}

function parseLedgerQueryOptions(
  options: LedgerQueryOptions,
  defaultLimit: number,
  maxLimit: number,
): ParsedLedgerQuery {
  let fromDate: string | null = null;
  let toDate: string | null = null;

  if (options.fromDate !== undefined && options.fromDate !== '') {
    if (!isValidIsoDateOnly(options.fromDate)) {
      throw new AppError(
        'fromDate must be a valid YYYY-MM-DD calendar date.',
        400,
        'VALIDATION_ERROR',
      );
    }
    fromDate = options.fromDate;
  }
  if (options.toDate !== undefined && options.toDate !== '') {
    if (!isValidIsoDateOnly(options.toDate)) {
      throw new AppError(
        'toDate must be a valid YYYY-MM-DD calendar date.',
        400,
        'VALIDATION_ERROR',
      );
    }
    toDate = options.toDate;
  }
  if (fromDate && toDate && fromDate > toDate) {
    throw new AppError('fromDate cannot be later than toDate.', 400, 'VALIDATION_ERROR');
  }

  let entryType: CustomerLedgerEntryType | null = null;
  if (options.entryType !== undefined && options.entryType !== '') {
    if (!ALLOWED_ENTRY_TYPES.has(options.entryType)) {
      throw new AppError(
        `Invalid ledger entryType "${options.entryType}".`,
        400,
        'VALIDATION_ERROR',
      );
    }
    entryType = options.entryType as CustomerLedgerEntryType;
  }

  let direction: CustomerLedgerDirection | null = null;
  if (options.direction !== undefined && options.direction !== '') {
    if (!ALLOWED_DIRECTIONS.has(options.direction)) {
      throw new AppError(
        `Invalid ledger direction "${options.direction}".`,
        400,
        'VALIDATION_ERROR',
      );
    }
    direction = options.direction as CustomerLedgerDirection;
  }

  const page =
    Number.isFinite(options.page) && (options.page ?? 1) >= 1 ? Math.floor(options.page!) : 1;
  const rawLimit =
    Number.isFinite(options.limit) && (options.limit ?? defaultLimit) >= 1
      ? Math.floor(options.limit!)
      : defaultLimit;
  const limit = Math.min(maxLimit, rawLimit);

  return { fromDate, toDate, entryType, direction, page, limit };
}

interface AggregatedLedgerWindowRow extends CustomerLedgerEntryDocument {
  runningBalanceLong: unknown;
}

interface EnrichedLedgerReferences {
  receiptByPaymentId: Map<string, string>;
  reversalByPaymentId: Map<string, string>;
  adjustmentById: Map<string, string>;
  receivableById: Map<string, string>;
  receivableBySourceKey: Map<string, string>;
}

/**
 * Batch-enriches ledger rows strictly scoped to (shopId, customerId) with zero N+1 queries.
 * Missing optional references remain null rather than being fabricated.
 */
async function batchEnrichLedgerReferences(
  shopObjId: mongoose.Types.ObjectId,
  customerObjId: mongoose.Types.ObjectId,
  rows: readonly AggregatedLedgerWindowRow[],
): Promise<EnrichedLedgerReferences> {
  const paymentIds = new Set<string>();
  const reversalPaymentIds = new Set<string>();
  const adjustmentIds = new Set<string>();
  const directReceivableIds = new Set<string>();
  const saleSourceIds = new Set<string>();
  let needsOpeningReceivable = false;

  for (const row of rows) {
    const srcId = row.sourceDocId.toString();
    if (row.sourceDocType === 'CUSTOMER_PAYMENT') {
      paymentIds.add(srcId);
      if (row.entryType === 'PAYMENT_REVERSAL') {
        reversalPaymentIds.add(srcId);
      }
    } else if (row.sourceDocType === 'CUSTOMER_ADJUSTMENT') {
      adjustmentIds.add(srcId);
    } else if (row.sourceDocType === 'CUSTOMER_RECEIVABLE') {
      directReceivableIds.add(srcId);
    } else if (row.sourceDocType === 'SALE') {
      saleSourceIds.add(srcId);
    } else if (row.sourceDocType === 'CUSTOMER' && row.entryType === 'OPENING_BALANCE') {
      needsOpeningReceivable = true;
    }
  }

  const receivableOrClauses: Record<string, unknown>[] = [];
  if (directReceivableIds.size > 0) {
    receivableOrClauses.push({
      _id: { $in: [...directReceivableIds].map((id) => new mongoose.Types.ObjectId(id)) },
    });
  }
  if (saleSourceIds.size > 0) {
    receivableOrClauses.push({
      sourceType: 'SALE',
      sourceDocId: { $in: [...saleSourceIds].map((id) => new mongoose.Types.ObjectId(id)) },
    });
  }
  if (adjustmentIds.size > 0) {
    receivableOrClauses.push({
      sourceType: 'CREDIT_ADJUSTMENT',
      sourceDocId: { $in: [...adjustmentIds].map((id) => new mongoose.Types.ObjectId(id)) },
    });
  }
  if (needsOpeningReceivable) {
    receivableOrClauses.push({
      sourceType: 'OPENING_BALANCE',
      sourceDocId: customerObjId,
    });
  }

  const [payments, reversals, adjustments, receivables] = await Promise.all([
    paymentIds.size > 0
      ? CustomerPaymentModel.find(
          {
            shopId: shopObjId,
            customerId: customerObjId,
            _id: { $in: [...paymentIds].map((id) => new mongoose.Types.ObjectId(id)) },
          },
          { _id: 1, receiptNumber: 1 },
        ).lean()
      : Promise.resolve([]),
    reversalPaymentIds.size > 0
      ? CustomerPaymentReversalEventModel.find(
          {
            shopId: shopObjId,
            customerId: customerObjId,
            paymentId: {
              $in: [...reversalPaymentIds].map((id) => new mongoose.Types.ObjectId(id)),
            },
          },
          { paymentId: 1, reversalNumber: 1 },
        ).lean()
      : Promise.resolve([]),
    adjustmentIds.size > 0
      ? CustomerAdjustmentModel.find(
          {
            shopId: shopObjId,
            customerId: customerObjId,
            _id: { $in: [...adjustmentIds].map((id) => new mongoose.Types.ObjectId(id)) },
          },
          { _id: 1, adjustmentNumber: 1 },
        ).lean()
      : Promise.resolve([]),
    receivableOrClauses.length > 0
      ? CustomerReceivableModel.find(
          {
            shopId: shopObjId,
            customerId: customerObjId,
            $or: receivableOrClauses,
          },
          { _id: 1, receivableNumber: 1, sourceType: 1, sourceDocId: 1 },
        ).lean()
      : Promise.resolve([]),
  ]);

  const receiptByPaymentId = new Map(payments.map((p) => [p._id.toString(), p.receiptNumber]));
  const reversalByPaymentId = new Map(
    reversals.map((r) => [r.paymentId.toString(), r.reversalNumber]),
  );
  const adjustmentById = new Map(adjustments.map((a) => [a._id.toString(), a.adjustmentNumber]));
  const receivableById = new Map(receivables.map((r) => [r._id.toString(), r.receivableNumber]));
  const receivableBySourceKey = new Map<string, string>();
  for (const r of receivables) {
    if (r.sourceDocId) {
      receivableBySourceKey.set(`${r.sourceType}:${r.sourceDocId.toString()}`, r.receivableNumber);
    }
  }

  return {
    receiptByPaymentId,
    reversalByPaymentId,
    adjustmentById,
    receivableById,
    receivableBySourceKey,
  };
}

/**
 * Shared read-only ledger projection engine used by BOTH the paginated ledger endpoint
 * and statement/CSV endpoints (zero duplicate accounting calculations).
 *
 * Read-consistency note:
 * Uses parallel primary replica-set reads without starting write locks or mutating records.
 * Under concurrent writes, individual queries may observe slightly different points in time.
 * Running balances are computed server-side via MongoDB $setWindowFields using exact 64-bit
 * integer $toLong math over canonical ordering (entryDate ASC, createdAt ASC, _id ASC).
 */
async function buildCustomerLedgerProjection(
  shopId: string,
  customerId: string,
  actorUserId: string,
  parsed: ParsedLedgerQuery,
): Promise<{
  customer: Awaited<ReturnType<typeof getCustomerById>>['customer'];
  entries: CustomerLedgerEntryDto[];
  summary: CustomerLedgerViewResponse['summary'];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');

  const exists = await CustomerModel.exists({ _id: customerObjId, shopId: shopObjId });
  if (!exists) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const periodMatch: Record<string, unknown> = {
    shopId: shopObjId,
    customerId: customerObjId,
  };
  if (parsed.fromDate || parsed.toDate) {
    const range: Record<string, string> = {};
    if (parsed.fromDate) range.$gte = parsed.fromDate;
    if (parsed.toDate) range.$lte = parsed.toDate;
    periodMatch.entryDate = range;
  }
  if (parsed.entryType) {
    periodMatch.entryType = parsed.entryType;
  }
  if (parsed.direction) {
    periodMatch.direction = parsed.direction;
  }

  const skip = (parsed.page - 1) * parsed.limit;

  // Bounded window-function aggregation computes true exact Int64 running balance
  // BEFORE applying date/type/direction filters and pagination.
  const [
    customerResult,
    openingAgg,
    periodAgg,
    fullLedgerBalanceAgg,
    openRecAgg,
    activeAdvAgg,
    windowRows,
  ] = await Promise.all([
    getCustomerById(shopId, actorUserId, customerId),
    parsed.fromDate
      ? CustomerLedgerEntryModel.aggregate<{ _id: null; openingSum: unknown }>([
          {
            $match: {
              shopId: shopObjId,
              customerId: customerObjId,
              entryDate: { $lt: parsed.fromDate },
            },
          },
          {
            $group: {
              _id: null,
              openingSum: { $sum: { $toLong: '$signedAmountMinor' } },
            },
          },
        ])
      : Promise.resolve([]),
    CustomerLedgerEntryModel.aggregate<{
      _id: null;
      totalCount: number;
      periodDebit: unknown;
      periodCredit: unknown;
      periodNet: unknown;
    }>([
      { $match: periodMatch },
      {
        $group: {
          _id: null,
          totalCount: { $sum: 1 },
          periodDebit: {
            $sum: {
              $cond: [{ $gt: ['$signedAmountMinor', 0] }, { $toLong: '$signedAmountMinor' }, 0],
            },
          },
          periodCredit: {
            $sum: {
              $cond: [
                { $lt: ['$signedAmountMinor', 0] },
                { $toLong: { $abs: '$signedAmountMinor' } },
                0,
              ],
            },
          },
          periodNet: { $sum: { $toLong: '$signedAmountMinor' } },
        },
      },
    ]),
    CustomerLedgerEntryModel.aggregate<{ _id: null; totalSigned: unknown }>([
      { $match: { shopId: shopObjId, customerId: customerObjId } },
      { $group: { _id: null, totalSigned: { $sum: { $toLong: '$signedAmountMinor' } } } },
    ]),
    CustomerReceivableModel.aggregate<{ _id: null; grossOutstanding: unknown }>([
      {
        $match: {
          shopId: shopObjId,
          customerId: customerObjId,
          status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
          outstandingMinor: { $gt: 0 },
        },
      },
      { $group: { _id: null, grossOutstanding: { $sum: { $toLong: '$outstandingMinor' } } } },
    ]),
    CustomerPaymentModel.aggregate<{ _id: null; unallocatedAdvance: unknown }>([
      {
        $match: {
          shopId: shopObjId,
          customerId: customerObjId,
          status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
          unallocatedAdvanceMinor: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: null,
          unallocatedAdvance: { $sum: { $toLong: '$unallocatedAdvanceMinor' } },
        },
      },
    ]),
    CustomerLedgerEntryModel.aggregate<AggregatedLedgerWindowRow>([
      { $match: { shopId: shopObjId, customerId: customerObjId } },
      { $sort: { entryDate: 1, createdAt: 1, _id: 1 } },
      {
        $setWindowFields: {
          sortBy: { entryDate: 1, createdAt: 1, _id: 1 },
          output: {
            runningBalanceLong: {
              $sum: { $toLong: '$signedAmountMinor' },
              window: { documents: ['unbounded', 'current'] },
            },
          },
        },
      },
      { $match: periodMatch },
      { $skip: skip },
      { $limit: parsed.limit },
    ]),
  ]);

  const openingBig = openingAgg[0] ? toSafeBigInt(openingAgg[0].openingSum, 'Opening balance') : 0n;
  const periodDebitBig = periodAgg[0] ? toSafeBigInt(periodAgg[0].periodDebit, 'Period debit') : 0n;
  const periodCreditBig = periodAgg[0]
    ? toSafeBigInt(periodAgg[0].periodCredit, 'Period credit')
    : 0n;
  const periodNetBig = periodAgg[0] ? toSafeBigInt(periodAgg[0].periodNet, 'Period net') : 0n;
  const closingBig = openingBig + periodNetBig;
  const totalTransactionCount = periodAgg[0]?.totalCount ?? 0;

  const fullLedgerBig = fullLedgerBalanceAgg[0]
    ? toSafeBigInt(fullLedgerBalanceAgg[0].totalSigned, 'Full ledger balance')
    : 0n;
  const grossOutstandingBig = openRecAgg[0]
    ? toSafeBigInt(openRecAgg[0].grossOutstanding, 'Gross outstanding')
    : 0n;
  const unallocatedAdvanceBig = activeAdvAgg[0]
    ? toSafeBigInt(activeAdvAgg[0].unallocatedAdvance, 'Unallocated advance')
    : 0n;
  const subledgerBig = grossOutstandingBig - unallocatedAdvanceBig;
  const discrepancyBig = fullLedgerBig - subledgerBig;

  const [userMap, refs] = await Promise.all([
    loadUserNamesMap(windowRows.map((r) => r.createdBy)),
    batchEnrichLedgerReferences(shopObjId, customerObjId, windowRows),
  ]);

  const entries: CustomerLedgerEntryDto[] = windowRows.map((row) => {
    const srcId = row.sourceDocId.toString();
    const debitMinor = row.signedAmountMinor > 0 ? row.signedAmountMinor : 0;
    const creditMinor = row.signedAmountMinor < 0 ? Math.abs(row.signedAmountMinor) : 0;
    const runningBalanceMinor = toSafeNumber(
      toSafeBigInt(row.runningBalanceLong, 'Running balance'),
      'Running balance',
    );

    let receiptNumber: string | null = null;
    let reversalNumber: string | null = null;
    let adjustmentNumber: string | null = null;
    let receivableNumber: string | null = null;

    if (row.sourceDocType === 'CUSTOMER_PAYMENT') {
      receiptNumber = refs.receiptByPaymentId.get(srcId) ?? null;
      if (row.entryType === 'PAYMENT_REVERSAL') {
        reversalNumber = refs.reversalByPaymentId.get(srcId) ?? null;
      }
    } else if (row.sourceDocType === 'CUSTOMER_ADJUSTMENT') {
      adjustmentNumber = refs.adjustmentById.get(srcId) ?? null;
      receivableNumber = refs.receivableBySourceKey.get(`CREDIT_ADJUSTMENT:${srcId}`) ?? null;
    } else if (row.sourceDocType === 'CUSTOMER_RECEIVABLE') {
      receivableNumber = refs.receivableById.get(srcId) ?? null;
    } else if (row.sourceDocType === 'SALE') {
      receivableNumber = refs.receivableBySourceKey.get(`SALE:${srcId}`) ?? null;
    } else if (row.sourceDocType === 'CUSTOMER' && row.entryType === 'OPENING_BALANCE') {
      receivableNumber = refs.receivableBySourceKey.get(`OPENING_BALANCE:${srcId}`) ?? null;
    }

    return {
      id: row._id.toString(),
      shopId: row.shopId.toString(),
      customerId: row.customerId.toString(),
      entryType: row.entryType,
      direction: row.direction,
      signedAmountMinor: row.signedAmountMinor,
      debitMinor,
      creditMinor,
      runningBalanceMinor,
      currency: 'INR',
      entryDate: row.entryDate,
      displayDate: formatIsoDateToIndian(row.entryDate),
      sourceDocType: row.sourceDocType,
      sourceDocId: srcId,
      sourceDocRef: row.sourceDocRef,
      receiptNumber,
      adjustmentNumber,
      reversalNumber,
      receivableNumber,
      notes: row.notes ?? null,
      createdByName: userMap.get(row.createdBy.toString()) ?? 'User',
      createdAt: row.createdAt.toISOString(),
    };
  });

  return {
    customer: customerResult.customer,
    entries,
    summary: {
      fromDate: parsed.fromDate,
      toDate: parsed.toDate,
      openingBalanceMinor: toSafeNumber(openingBig, 'Opening balance'),
      periodDebitMinor: toSafeNumber(periodDebitBig, 'Period debit'),
      periodCreditMinor: toSafeNumber(periodCreditBig, 'Period credit'),
      closingBalanceMinor: toSafeNumber(closingBig, 'Closing balance'),
      totalTransactionCount,
      currentGrossOutstandingMinor: toSafeNumber(grossOutstandingBig, 'Gross outstanding'),
      currentUnallocatedAdvanceMinor: toSafeNumber(unallocatedAdvanceBig, 'Unallocated advance'),
      currentNetBalanceMinor: toSafeNumber(subledgerBig, 'Net balance'),
      reconciliation: {
        reconciled: discrepancyBig === 0n,
        ledgerBalanceMinor: toSafeNumber(fullLedgerBig, 'Ledger balance'),
        grossOutstandingMinor: toSafeNumber(grossOutstandingBig, 'Gross outstanding'),
        unallocatedAdvanceMinor: toSafeNumber(unallocatedAdvanceBig, 'Unallocated advance'),
        subledgerBalanceMinor: toSafeNumber(subledgerBig, 'Subledger balance'),
        discrepancyMinor: toSafeNumber(discrepancyBig, 'Reconciliation discrepancy'),
      },
    },
    page: parsed.page,
    limit: parsed.limit,
    total: totalTransactionCount,
    totalPages: Math.max(1, Math.ceil(totalTransactionCount / parsed.limit)),
  };
}

// --- 1. Paginated Unified Customer Ledger ---

export async function getCustomerLedger(
  shopId: string,
  customerId: string,
  actorUserId: string,
  options: LedgerQueryOptions,
): Promise<CustomerLedgerViewResponse> {
  const parsed = parseLedgerQueryOptions(options, 50, 100);
  return buildCustomerLedgerProjection(shopId, customerId, actorUserId, parsed);
}

// --- 2. Structured Customer Statement (Shares Exact Same Projection) ---

export async function getCustomerStatement(
  shopId: string,
  customerId: string,
  actorUserId: string,
  options: { fromDate?: string; toDate?: string },
): Promise<CustomerStatementViewResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const parsed = parseLedgerQueryOptions(
    { fromDate: options.fromDate, toDate: options.toDate, page: 1, limit: MAX_STATEMENT_ROWS },
    MAX_STATEMENT_ROWS,
    MAX_STATEMENT_ROWS,
  );

  const [shop, projection] = await Promise.all([
    ShopModel.findById(shopObjId, { name: 1, gstin: 1, contactPhone: 1, city: 1, state: 1 }).lean(),
    buildCustomerLedgerProjection(shopId, customerId, actorUserId, parsed),
  ]);

  if (!shop) {
    throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
  }

  return {
    shop: {
      id: shop._id.toString(),
      name: shop.name,
      gstin: shop.gstin ?? null,
      phone: shop.contactPhone,
      city: shop.city,
      state: shop.state,
    },
    customer: projection.customer,
    fromDate: projection.summary.fromDate,
    toDate: projection.summary.toDate,
    openingBalanceMinor: projection.summary.openingBalanceMinor,
    periodDebitMinor: projection.summary.periodDebitMinor,
    periodCreditMinor: projection.summary.periodCreditMinor,
    closingBalanceMinor: projection.summary.closingBalanceMinor,
    totalTransactionCount: projection.summary.totalTransactionCount,
    truncated: projection.summary.totalTransactionCount > MAX_STATEMENT_ROWS,
    entries: projection.entries,
    currentGrossOutstandingMinor: projection.summary.currentGrossOutstandingMinor,
    currentUnallocatedAdvanceMinor: projection.summary.currentUnallocatedAdvanceMinor,
    currentNetBalanceMinor: projection.summary.currentNetBalanceMinor,
    reconciliation: projection.summary.reconciliation,
    generatedAt: new Date().toISOString(),
  };
}

// --- 3. Formula-Safe UTF-8 CSV Export ---

export async function exportCustomerStatementCsv(
  shopId: string,
  customerId: string,
  actorUserId: string,
  options: { fromDate?: string; toDate?: string },
): Promise<{ filename: string; csv: string }> {
  const statement = await getCustomerStatement(shopId, customerId, actorUserId, options);
  const periodLabel =
    statement.fromDate || statement.toDate
      ? `${statement.fromDate ? formatIsoDateToIndian(statement.fromDate) : 'Beginning'} to ${statement.toDate ? formatIsoDateToIndian(statement.toDate) : 'Today'}`
      : 'All Dates';

  const lines: string[] = [];

  // Statement metadata rows (all text cells formula-neutralized).
  lines.push(['Shop Name', statement.shop.name].map(escapeCsvTextCell).join(','));
  lines.push(['Shop GSTIN', statement.shop.gstin ?? ''].map(escapeCsvTextCell).join(','));
  lines.push(['Customer Code', statement.customer.customerCode].map(escapeCsvTextCell).join(','));
  lines.push(['Customer Name', statement.customer.name].map(escapeCsvTextCell).join(','));
  lines.push(['Customer Phone', statement.customer.phone].map(escapeCsvTextCell).join(','));
  lines.push(['Statement Period', periodLabel].map(escapeCsvTextCell).join(','));
  lines.push(['Generated At (UTC ISO)', statement.generatedAt].map(escapeCsvTextCell).join(','));
  lines.push(
    [
      escapeCsvTextCell('Opening Balance (INR / Paise)'),
      formatPaiseAsDecimalInr(statement.openingBalanceMinor),
      escapeCsvNumberCell(statement.openingBalanceMinor),
    ].join(','),
  );
  lines.push(
    [
      escapeCsvTextCell('Closing Balance (INR / Paise)'),
      formatPaiseAsDecimalInr(statement.closingBalanceMinor),
      escapeCsvNumberCell(statement.closingBalanceMinor),
    ].join(','),
  );
  lines.push('');

  // Table header row.
  lines.push(
    [
      'Date (IST)',
      'Entry Type',
      'Direction',
      'Reference',
      'Receipt No',
      'Adjustment No',
      'Reversal No',
      'Receivable No',
      'Narration',
      'Actor',
      'Debit (INR)',
      'Credit (INR)',
      'Signed (Paise)',
      'Debit (Paise)',
      'Credit (Paise)',
      'Running Balance (INR)',
      'Running Balance (Paise)',
    ]
      .map(escapeCsvTextCell)
      .join(','),
  );

  // Opening balance brought-forward row.
  lines.push(
    [
      escapeCsvTextCell(statement.fromDate ? formatIsoDateToIndian(statement.fromDate) : ''),
      escapeCsvTextCell('OPENING_BROUGHT_FORWARD'),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell('Opening Balance Brought Forward'),
      escapeCsvTextCell(''),
      '0.00',
      '0.00',
      escapeCsvNumberCell(statement.openingBalanceMinor),
      '0',
      '0',
      formatPaiseAsDecimalInr(statement.openingBalanceMinor),
      escapeCsvNumberCell(statement.openingBalanceMinor),
    ].join(','),
  );

  // Chronological ledger rows (text escaped; numeric columns kept exact).
  for (const row of statement.entries) {
    const debitMinor = row.debitMinor ?? (row.signedAmountMinor > 0 ? row.signedAmountMinor : 0);
    const creditMinor =
      row.creditMinor ?? (row.signedAmountMinor < 0 ? Math.abs(row.signedAmountMinor) : 0);

    lines.push(
      [
        escapeCsvTextCell(row.displayDate ?? formatIsoDateToIndian(row.entryDate)),
        escapeCsvTextCell(row.entryType),
        escapeCsvTextCell(row.direction),
        escapeCsvTextCell(row.sourceDocRef),
        escapeCsvTextCell(row.receiptNumber ?? ''),
        escapeCsvTextCell(row.adjustmentNumber ?? ''),
        escapeCsvTextCell(row.reversalNumber ?? ''),
        escapeCsvTextCell(row.receivableNumber ?? ''),
        escapeCsvTextCell(row.notes ?? ''),
        escapeCsvTextCell(row.createdByName),
        formatPaiseAsDecimalInr(debitMinor),
        formatPaiseAsDecimalInr(creditMinor),
        escapeCsvNumberCell(row.signedAmountMinor),
        escapeCsvNumberCell(debitMinor),
        escapeCsvNumberCell(creditMinor),
        formatPaiseAsDecimalInr(row.runningBalanceMinor),
        escapeCsvNumberCell(row.runningBalanceMinor),
      ].join(','),
    );
  }

  // Closing balance row.
  lines.push(
    [
      escapeCsvTextCell(statement.toDate ? formatIsoDateToIndian(statement.toDate) : ''),
      escapeCsvTextCell('CLOSING_BALANCE'),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell('Closing Balance'),
      escapeCsvTextCell(''),
      formatPaiseAsDecimalInr(statement.periodDebitMinor),
      formatPaiseAsDecimalInr(statement.periodCreditMinor),
      escapeCsvNumberCell(statement.closingBalanceMinor),
      escapeCsvNumberCell(statement.periodDebitMinor),
      escapeCsvNumberCell(statement.periodCreditMinor),
      formatPaiseAsDecimalInr(statement.closingBalanceMinor),
      escapeCsvNumberCell(statement.closingBalanceMinor),
    ].join(','),
  );

  const safeCode = statement.customer.customerCode.replace(/[^A-Za-z0-9_-]/g, '');
  return {
    filename: `customer-statement-${safeCode || 'khata'}.csv`,
    csv: lines.join('\n'),
  };
}
