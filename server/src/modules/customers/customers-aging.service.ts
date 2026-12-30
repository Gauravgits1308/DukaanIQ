import mongoose from 'mongoose';
import {
  DEFAULT_SHOP_CREDIT_POLICY,
  type CustomerAgingBucketTotalsDto,
  type CustomerAgingReportResponse,
  type CustomerAgingReportRowDto,
  type CustomerInsightItemDto,
  type CustomerInsightSeverity,
  type CustomerInsightsResponse,
  type CustomerInsightType,
  type CustomerOverviewReportResponse,
  type CustomerStatus,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { CustomerModel } from './customer.model.js';
import { CustomerPaymentModel } from './customerPayment.model.js';
import { CustomerReceivableModel } from './customerReceivable.model.js';
import { isValidIsoDateOnly } from './customers-ledger.service.js';
import { todayIstDateOnly } from './customers-receivables.service.js';
import { ShopCreditPolicyModel } from './shopCreditPolicy.model.js';

const MS_PER_DAY = 86_400_000;

/**
 * Documented deterministic rule thresholds for customer business insights.
 * These are transparent accounting rules — NOT ML predictions or risk scores.
 */
export const CUSTOMER_INSIGHT_THRESHOLDS = {
  SIGNIFICANT_OVERDUE_DAYS_WARNING: 31,
  SIGNIFICANT_OVERDUE_DAYS_CRITICAL: 61,
  /** 80% utilization (8,000 bps). */
  CREDIT_LIMIT_APPROACHING_BPS: 8_000,
  /** ₹5,000 (500,000 paise) gross outstanding exposure. */
  HIGH_OUTSTANDING_MINOR: 500_000,
  MULTIPLE_OVERDUE_COUNT: 2,
  /** 60% overdue share of gross outstanding (6,000 bps). */
  HIGH_OVERDUE_RATIO_BPS: 6_000,
} as const;

const INSIGHT_SEVERITY_RANK: Record<CustomerInsightSeverity, number> = {
  CRITICAL: 0,
  WARNING: 1,
  INFO: 2,
};

const ALLOWED_INSIGHT_TYPES = new Set<string>([
  'SIGNIFICANT_OVERDUE_BALANCE',
  'CREDIT_LIMIT_EXCEEDED',
  'CREDIT_LIMIT_APPROACHING',
  'HIGH_OUTSTANDING_EXPOSURE',
  'MULTIPLE_OVERDUE_RECEIVABLES',
  'UNALLOCATED_ADVANCE_AVAILABLE',
  'HIGH_OVERDUE_PROPORTION',
]);

const ALLOWED_SEVERITIES = new Set<string>(['INFO', 'WARNING', 'CRITICAL']);

function assertObjectId(id: string, label: string): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`${label} not found in this shop.`, 404, 'NOT_FOUND');
  }
  return new mongoose.Types.ObjectId(id);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strictly read-only policy lookup for reporting endpoints.
 * Returns the persisted policy fields when present, or the canonical
 * DEFAULT_SHOP_CREDIT_POLICY values in memory without writing to MongoDB.
 */
async function readShopCreditPolicyOrDefaults(shopObjId: mongoose.Types.ObjectId) {
  const existing = await ShopCreditPolicyModel.findOne(
    { shopId: shopObjId },
    {
      _id: 0,
      defaultCreditLimitMinor: 1,
      overdueGraceDays: 1,
      overdueAction: 1,
    },
  ).lean();
  if (!existing) {
    return DEFAULT_SHOP_CREDIT_POLICY;
  }
  return {
    defaultCreditLimitMinor: existing.defaultCreditLimitMinor ?? null,
    overdueGraceDays: existing.overdueGraceDays,
    overdueAction: existing.overdueAction,
  };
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
  return BigInt(String(value));
}

function toSafeNumber(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new AppError(`${label} exceeds safe integer range.`, 500, 'INTERNAL_SERVER_ERROR');
  }
  return Number(value);
}

export function resolveAsOfDate(input?: string): string {
  if (input === undefined || input === '') return todayIstDateOnly();
  if (!isValidIsoDateOnly(input)) {
    throw new AppError(
      'asOfDate must be a valid YYYY-MM-DD calendar date.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return input;
}

export function shiftIsoDateOnlyUtc(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenIsoDates(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const fMs = Date.UTC(fy!, fm! - 1, fd!);
  const tMs = Date.UTC(ty!, tm! - 1, td!);
  return Math.max(0, Math.floor((tMs - fMs) / MS_PER_DAY));
}

interface AgingCutoffs {
  asOfDate: string;
  /** dueDate >= asOfDate -> NOT_DUE */
  dayMinus1: string;
  dayMinus30: string;
  dayMinus31: string;
  dayMinus60: string;
  dayMinus61: string;
  dayMinus90: string;
  dayMinus91: string;
}

/**
 * Exact inclusive IST calendar-date boundaries anchored strictly on dueDate:
 * - NOT_DUE: dueDate >= asOfDate (0 days past due)
 * - 1–30:    asOfDate - 30 <= dueDate <= asOfDate - 1
 * - 31–60:   asOfDate - 60 <= dueDate <= asOfDate - 31
 * - 61–90:   asOfDate - 90 <= dueDate <= asOfDate - 61
 * - 90+:     dueDate <= asOfDate - 91
 */
function buildAgingCutoffs(asOfDate: string): AgingCutoffs {
  return {
    asOfDate,
    dayMinus1: shiftIsoDateOnlyUtc(asOfDate, -1),
    dayMinus30: shiftIsoDateOnlyUtc(asOfDate, -30),
    dayMinus31: shiftIsoDateOnlyUtc(asOfDate, -31),
    dayMinus60: shiftIsoDateOnlyUtc(asOfDate, -60),
    dayMinus61: shiftIsoDateOnlyUtc(asOfDate, -61),
    dayMinus90: shiftIsoDateOnlyUtc(asOfDate, -90),
    dayMinus91: shiftIsoDateOnlyUtc(asOfDate, -91),
  };
}

function buildBucketAccumulatorStages(c: AgingCutoffs) {
  return {
    notDueMinor: {
      $sum: {
        $cond: [{ $gte: ['$dueDate', c.asOfDate] }, { $toLong: '$outstandingMinor' }, 0],
      },
    },
    notDueCount: {
      $sum: { $cond: [{ $gte: ['$dueDate', c.asOfDate] }, 1, 0] },
    },
    days1To30Minor: {
      $sum: {
        $cond: [
          {
            $and: [{ $lte: ['$dueDate', c.dayMinus1] }, { $gte: ['$dueDate', c.dayMinus30] }],
          },
          { $toLong: '$outstandingMinor' },
          0,
        ],
      },
    },
    days1To30Count: {
      $sum: {
        $cond: [
          {
            $and: [{ $lte: ['$dueDate', c.dayMinus1] }, { $gte: ['$dueDate', c.dayMinus30] }],
          },
          1,
          0,
        ],
      },
    },
    days31To60Minor: {
      $sum: {
        $cond: [
          {
            $and: [{ $lte: ['$dueDate', c.dayMinus31] }, { $gte: ['$dueDate', c.dayMinus60] }],
          },
          { $toLong: '$outstandingMinor' },
          0,
        ],
      },
    },
    days31To60Count: {
      $sum: {
        $cond: [
          {
            $and: [{ $lte: ['$dueDate', c.dayMinus31] }, { $gte: ['$dueDate', c.dayMinus60] }],
          },
          1,
          0,
        ],
      },
    },
    days61To90Minor: {
      $sum: {
        $cond: [
          {
            $and: [{ $lte: ['$dueDate', c.dayMinus61] }, { $gte: ['$dueDate', c.dayMinus90] }],
          },
          { $toLong: '$outstandingMinor' },
          0,
        ],
      },
    },
    days61To90Count: {
      $sum: {
        $cond: [
          {
            $and: [{ $lte: ['$dueDate', c.dayMinus61] }, { $gte: ['$dueDate', c.dayMinus90] }],
          },
          1,
          0,
        ],
      },
    },
    days90PlusMinor: {
      $sum: {
        $cond: [{ $lte: ['$dueDate', c.dayMinus91] }, { $toLong: '$outstandingMinor' }, 0],
      },
    },
    days90PlusCount: {
      $sum: { $cond: [{ $lte: ['$dueDate', c.dayMinus91] }, 1, 0] },
    },
  };
}

interface RawBucketDoc {
  notDueMinor?: unknown;
  notDueCount?: number;
  days1To30Minor?: unknown;
  days1To30Count?: number;
  days31To60Minor?: unknown;
  days31To60Count?: number;
  days61To90Minor?: unknown;
  days61To90Count?: number;
  days90PlusMinor?: unknown;
  days90PlusCount?: number;
}

function toBucketTotalsDto(raw?: RawBucketDoc): CustomerAgingBucketTotalsDto {
  return {
    notDueMinor: toSafeNumber(toSafeBigInt(raw?.notDueMinor, 'notDueMinor'), 'notDueMinor'),
    notDueCount: raw?.notDueCount ?? 0,
    days1To30Minor: toSafeNumber(
      toSafeBigInt(raw?.days1To30Minor, 'days1To30Minor'),
      'days1To30Minor',
    ),
    days1To30Count: raw?.days1To30Count ?? 0,
    days31To60Minor: toSafeNumber(
      toSafeBigInt(raw?.days31To60Minor, 'days31To60Minor'),
      'days31To60Minor',
    ),
    days31To60Count: raw?.days31To60Count ?? 0,
    days61To90Minor: toSafeNumber(
      toSafeBigInt(raw?.days61To90Minor, 'days61To90Minor'),
      'days61To90Minor',
    ),
    days61To90Count: raw?.days61To90Count ?? 0,
    days90PlusMinor: toSafeNumber(
      toSafeBigInt(raw?.days90PlusMinor, 'days90PlusMinor'),
      'days90PlusMinor',
    ),
    days90PlusCount: raw?.days90PlusCount ?? 0,
  };
}

// --- 1. Customer Receivable Aging Report ---

export interface CustomerAgingQueryOptions {
  asOfDate?: string;
  search?: string;
  overdueOnly?: boolean;
  bucket?: string;
  page?: number;
  limit?: number;
}

/**
 * Read-only shop-scoped receivable aging report anchored strictly on `dueDate`.
 *
 * Uses MongoDB aggregation with $toLong exact Int64 math and bounded pagination.
 * Unallocated advances are fetched separately per page and NEVER reduce gross exposure.
 * Read-consistency note: parallel primary reads do not share a snapshot transaction.
 */
export async function getCustomerAgingReport(
  shopId: string,
  options: CustomerAgingQueryOptions,
): Promise<CustomerAgingReportResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const asOfDate = resolveAsOfDate(options.asOfDate);
  const cutoffs = buildAgingCutoffs(asOfDate);
  const bucketStages = buildBucketAccumulatorStages(cutoffs);

  const page =
    Number.isFinite(options.page) && (options.page ?? 1) >= 1 ? Math.floor(options.page!) : 1;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 20) >= 1
      ? Math.min(100, Math.floor(options.limit!))
      : 20;
  const skip = (page - 1) * limit;

  const allowedBuckets = new Set(['NOT_DUE', '1_30', '31_60', '61_90', '90_PLUS']);
  if (
    options.bucket !== undefined &&
    options.bucket !== '' &&
    !allowedBuckets.has(options.bucket)
  ) {
    throw new AppError(
      `Invalid aging bucket "${options.bucket}". Use NOT_DUE, 1_30, 31_60, 61_90, or 90_PLUS.`,
      400,
      'VALIDATION_ERROR',
    );
  }

  // Filter strictly on shopId + OPEN/PARTIALLY_PAID + outstandingMinor > 0.
  const baseRecMatch = {
    shopId: shopObjId,
    status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
    outstandingMinor: { $gt: 0 },
  };

  // Shop-wide bucket totals (independent of search/pagination).
  const shopTotalsAgg = CustomerReceivableModel.aggregate<
    RawBucketDoc & {
      totalGrossOutstandingMinor: unknown;
      totalOpenReceivablesCount: number;
    }
  >([
    { $match: baseRecMatch },
    {
      $group: {
        _id: null,
        totalGrossOutstandingMinor: { $sum: { $toLong: '$outstandingMinor' } },
        totalOpenReceivablesCount: { $sum: 1 },
        ...bucketStages,
      },
    },
  ]);

  // Build customer-level grouped aging pipeline with optional search/overdue/bucket filters.
  const postGroupMatch: Record<string, unknown> = {};
  if (options.overdueOnly) {
    postGroupMatch.overdueReceivablesCount = { $gt: 0 };
  }
  if (options.bucket === 'NOT_DUE') postGroupMatch.notDueCount = { $gt: 0 };
  if (options.bucket === '1_30') postGroupMatch.days1To30Count = { $gt: 0 };
  if (options.bucket === '31_60') postGroupMatch.days31To60Count = { $gt: 0 };
  if (options.bucket === '61_90') postGroupMatch.days61To90Count = { $gt: 0 };
  if (options.bucket === '90_PLUS') postGroupMatch.days90PlusCount = { $gt: 0 };

  const searchStages: mongoose.PipelineStage[] = [];
  if (options.search?.trim()) {
    const rx = new RegExp(escapeRegex(options.search.trim()), 'i');
    searchStages.push({
      $match: {
        $or: [{ 'customer.name': rx }, { 'customer.customerCode': rx }, { 'customer.phone': rx }],
      },
    });
  }

  interface GroupedAgingCustomerDoc extends RawBucketDoc {
    _id: mongoose.Types.ObjectId;
    totalOutstandingMinor: unknown;
    overdueOutstandingMinor: unknown;
    oldestDueDate: string;
    oldestOverdueDueDate: string | null;
    openReceivablesCount: number;
    overdueReceivablesCount: number;
    customer: {
      customerCode: string;
      name: string;
      phone: string;
      status: CustomerStatus;
    };
  }

  const groupedPipeline: mongoose.PipelineStage[] = [
    { $match: baseRecMatch },
    {
      $group: {
        _id: '$customerId',
        totalOutstandingMinor: { $sum: { $toLong: '$outstandingMinor' } },
        overdueOutstandingMinor: {
          $sum: {
            $cond: [{ $lt: ['$dueDate', cutoffs.asOfDate] }, { $toLong: '$outstandingMinor' }, 0],
          },
        },
        oldestDueDate: { $min: '$dueDate' },
        oldestOverdueDueDate: {
          $min: {
            $cond: [{ $lt: ['$dueDate', cutoffs.asOfDate] }, '$dueDate', null],
          },
        },
        openReceivablesCount: { $sum: 1 },
        overdueReceivablesCount: {
          $sum: { $cond: [{ $lt: ['$dueDate', cutoffs.asOfDate] }, 1, 0] },
        },
        ...bucketStages,
      },
    },
    ...(Object.keys(postGroupMatch).length > 0 ? [{ $match: postGroupMatch }] : []),
    {
      $lookup: {
        from: 'customers',
        let: { cid: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [{ $eq: ['$_id', '$$cid'] }, { $eq: ['$shopId', shopObjId] }],
              },
            },
          },
          { $project: { _id: 0, customerCode: 1, name: 1, phone: 1, status: 1 } },
        ],
        as: 'customer',
      },
    },
    { $unwind: '$customer' },
    ...searchStages,
    { $sort: { oldestDueDate: 1, totalOutstandingMinor: -1, _id: 1 } },
    {
      $facet: {
        meta: [{ $count: 'total' }],
        rows: [{ $skip: skip }, { $limit: limit }],
      },
    },
  ];

  const [shopTotalsResult, facetResult] = await Promise.all([
    shopTotalsAgg,
    CustomerReceivableModel.aggregate<{
      meta: Array<{ total: number }>;
      rows: GroupedAgingCustomerDoc[];
    }>(groupedPipeline),
  ]);

  const rawTotals = shopTotalsResult[0];
  const totals = toBucketTotalsDto(rawTotals);
  const totalGrossBig = toSafeBigInt(
    rawTotals?.totalGrossOutstandingMinor,
    'totalGrossOutstandingMinor',
  );
  const totalOverdueBig =
    BigInt(totals.days1To30Minor) +
    BigInt(totals.days31To60Minor) +
    BigInt(totals.days61To90Minor) +
    BigInt(totals.days90PlusMinor);

  const total = facetResult[0]?.meta[0]?.total ?? 0;
  const pageRows = facetResult[0]?.rows ?? [];

  // Batch fetch unallocated advances ONLY for customers on the current page (zero N+1).
  const pageCustomerIds = pageRows.map((r) => r._id);
  const advanceAgg =
    pageCustomerIds.length > 0
      ? await CustomerPaymentModel.aggregate<{
        _id: mongoose.Types.ObjectId;
        unallocatedAdvanceMinor: unknown;
      }>([
        {
          $match: {
            shopId: shopObjId,
            customerId: { $in: pageCustomerIds },
            status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
            unallocatedAdvanceMinor: { $gt: 0 },
          },
        },
        {
          $group: {
            _id: '$customerId',
            unallocatedAdvanceMinor: { $sum: { $toLong: '$unallocatedAdvanceMinor' } },
          },
        },
      ])
      : [];
  const advanceMap = new Map(
    advanceAgg.map((a) => [
      a._id.toString(),
      toSafeNumber(
        toSafeBigInt(a.unallocatedAdvanceMinor, 'unallocatedAdvanceMinor'),
        'unallocatedAdvanceMinor',
      ),
    ]),
  );

  const items: CustomerAgingReportRowDto[] = pageRows.map((row) => ({
    customerId: row._id.toString(),
    customerCode: row.customer.customerCode,
    customerName: row.customer.name,
    phone: row.customer.phone,
    status: row.customer.status,
    totalOutstandingMinor: toSafeNumber(
      toSafeBigInt(row.totalOutstandingMinor, 'totalOutstandingMinor'),
      'totalOutstandingMinor',
    ),
    overdueOutstandingMinor: toSafeNumber(
      toSafeBigInt(row.overdueOutstandingMinor, 'overdueOutstandingMinor'),
      'overdueOutstandingMinor',
    ),
    unallocatedAdvanceMinor: advanceMap.get(row._id.toString()) ?? 0,
    buckets: toBucketTotalsDto(row),
    oldestDueDate: row.oldestDueDate,
    oldestOverdueDueDate: row.oldestOverdueDueDate ?? null,
    maxDaysPastDue: row.oldestOverdueDueDate
      ? daysBetweenIsoDates(row.oldestOverdueDueDate, asOfDate)
      : 0,
    openReceivablesCount: row.openReceivablesCount,
    overdueReceivablesCount: row.overdueReceivablesCount,
  }));

  return {
    asOfDate,
    totals,
    totalGrossOutstandingMinor: toSafeNumber(totalGrossBig, 'totalGrossOutstandingMinor'),
    totalOverdueMinor: toSafeNumber(totalOverdueBig, 'totalOverdueMinor'),
    totalNotDueMinor: totals.notDueMinor,
    totalOpenReceivablesCount: rawTotals?.totalOpenReceivablesCount ?? 0,
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// --- 2. Shop-Level Customer Financial Overview KPIs ---

/**
 * Read-only shop-level customer financial overview.
 *
 * Uses MongoDB aggregations with $toLong exact Int64 arithmetic and never loads all
 * customers into Node memory. Unallocated advances are strictly separate from gross
 * credit exposure and are never treated as collection revenue.
 */
export async function getCustomerOverview(
  shopId: string,
  _actorUserId: string,
  options: { asOfDate?: string } = {},
): Promise<CustomerOverviewReportResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const asOfDate = resolveAsOfDate(options.asOfDate);
  const cutoffs = buildAgingCutoffs(asOfDate);
  const bucketStages = buildBucketAccumulatorStages(cutoffs);

  const policy = await readShopCreditPolicyOrDefaults(shopObjId);
  const graceCutoff = shiftIsoDateOnlyUtc(asOfDate, -policy.overdueGraceDays);

  const baseRecMatch = {
    shopId: shopObjId,
    status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
    outstandingMinor: { $gt: 0 },
  };

  const [customerCountsAgg, recTotalsAgg, perCustomerRecAgg, advanceTotalsAgg] = await Promise.all([
    CustomerModel.aggregate<{
      _id: CustomerStatus;
      count: number;
      creditEnabledCount: number;
    }>([
      { $match: { shopId: shopObjId } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          creditEnabledCount: { $sum: { $cond: ['$creditEnabled', 1, 0] } },
        },
      },
    ]),
    CustomerReceivableModel.aggregate<
      RawBucketDoc & {
        totalGrossOutstandingMinor: unknown;
        totalOpenReceivablesCount: number;
      }
    >([
      { $match: baseRecMatch },
      {
        $group: {
          _id: null,
          totalGrossOutstandingMinor: { $sum: { $toLong: '$outstandingMinor' } },
          totalOpenReceivablesCount: { $sum: 1 },
          ...bucketStages,
        },
      },
    ]),
    CustomerReceivableModel.aggregate<{
      _id: null;
      customersWithDuesCount: number;
      customersWithOverdueCount: number;
      customersExceedingCreditLimitCount: number;
      customersBlockedDueToOverdueCount: number;
    }>([
      { $match: baseRecMatch },
      {
        $group: {
          _id: '$customerId',
          grossOutstandingMinor: { $sum: { $toLong: '$outstandingMinor' } },
          hasOverdue: {
            $max: { $cond: [{ $lt: ['$dueDate', cutoffs.asOfDate] }, 1, 0] },
          },
          hasOverduePastGrace: {
            $max: { $cond: [{ $lt: ['$dueDate', graceCutoff] }, 1, 0] },
          },
        },
      },
      {
        $lookup: {
          from: 'customers',
          let: { cid: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [{ $eq: ['$_id', '$$cid'] }, { $eq: ['$shopId', shopObjId] }],
                },
              },
            },
            { $project: { _id: 0, status: 1, creditEnabled: 1, creditLimitMinor: 1 } },
          ],
          as: 'customer',
        },
      },
      { $unwind: '$customer' },
      {
        $project: {
          hasOverdue: 1,
          exceedsLimit: {
            $cond: [
              {
                $and: [
                  { $ne: ['$customer.status', 'ARCHIVED'] },
                  { $eq: ['$customer.creditEnabled', true] },
                  {
                    $let: {
                      vars: {
                        effLimit: {
                          $ifNull: ['$customer.creditLimitMinor', policy.defaultCreditLimitMinor],
                        },
                      },
                      in: {
                        $cond: [
                          { $ne: ['$$effLimit', null] },
                          { $gt: ['$grossOutstandingMinor', { $toLong: '$$effLimit' }] },
                          false,
                        ],
                      },
                    },
                  },
                ],
              },
              1,
              0,
            ],
          },
          blockedByOverdue: {
            $cond: [
              {
                $and: [
                  { $eq: [policy.overdueAction, 'BLOCK'] },
                  { $ne: ['$customer.status', 'ARCHIVED'] },
                  { $eq: ['$customer.creditEnabled', true] },
                  { $eq: ['$hasOverduePastGrace', 1] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          customersWithDuesCount: { $sum: 1 },
          customersWithOverdueCount: { $sum: '$hasOverdue' },
          customersExceedingCreditLimitCount: { $sum: '$exceedsLimit' },
          customersBlockedDueToOverdueCount: { $sum: '$blockedByOverdue' },
        },
      },
    ]),
    CustomerPaymentModel.aggregate<{
      _id: null;
      totalUnallocatedAdvanceMinor: unknown;
      customersWithAdvancesCount: number;
    }>([
      {
        $match: {
          shopId: shopObjId,
          status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
          unallocatedAdvanceMinor: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: '$customerId',
          customerAdv: { $sum: { $toLong: '$unallocatedAdvanceMinor' } },
        },
      },
      {
        $group: {
          _id: null,
          totalUnallocatedAdvanceMinor: { $sum: '$customerAdv' },
          customersWithAdvancesCount: { $sum: 1 },
        },
      },
    ]),
  ]);

  let totalCustomers = 0;
  let activeCustomers = 0;
  let onHoldCustomers = 0;
  let archivedCustomers = 0;
  let creditEnabledCustomersCount = 0;
  for (const row of customerCountsAgg) {
    totalCustomers += row.count;
    creditEnabledCustomersCount += row.creditEnabledCount;
    if (row._id === 'ACTIVE') activeCustomers += row.count;
    if (row._id === 'ON_HOLD') onHoldCustomers += row.count;
    if (row._id === 'ARCHIVED') archivedCustomers += row.count;
  }

  const rawTotals = recTotalsAgg[0];
  const buckets = toBucketTotalsDto(rawTotals);
  const totalGrossBig = toSafeBigInt(
    rawTotals?.totalGrossOutstandingMinor,
    'totalGrossOutstandingMinor',
  );
  const totalOverdueBig =
    BigInt(buckets.days1To30Minor) +
    BigInt(buckets.days31To60Minor) +
    BigInt(buckets.days61To90Minor) +
    BigInt(buckets.days90PlusMinor);

  const perCust = perCustomerRecAgg[0];
  const advRow = advanceTotalsAgg[0];

  return {
    asOfDate,
    totalCustomers,
    activeCustomers,
    onHoldCustomers,
    archivedCustomers,
    customersWithDuesCount: perCust?.customersWithDuesCount ?? 0,
    customersWithOverdueCount: perCust?.customersWithOverdueCount ?? 0,
    totalGrossOutstandingMinor: toSafeNumber(totalGrossBig, 'totalGrossOutstandingMinor'),
    totalOverdueMinor: toSafeNumber(totalOverdueBig, 'totalOverdueMinor'),
    totalNotDueMinor: buckets.notDueMinor,
    totalOpenReceivablesCount: rawTotals?.totalOpenReceivablesCount ?? 0,
    buckets,
    totalUnallocatedAdvanceMinor: toSafeNumber(
      toSafeBigInt(advRow?.totalUnallocatedAdvanceMinor, 'totalUnallocatedAdvanceMinor'),
      'totalUnallocatedAdvanceMinor',
    ),
    customersWithAdvancesCount: advRow?.customersWithAdvancesCount ?? 0,
    creditEnabledCustomersCount,
    customersExceedingCreditLimitCount: perCust?.customersExceedingCreditLimitCount ?? 0,
    customersBlockedDueToOverdueCount: perCust?.customersBlockedDueToOverdueCount ?? 0,
  };
}

// --- 3. Deterministic Rule-Based Customer Business Insights (Non-ML) ---

export interface CustomerInsightsQueryOptions {
  asOfDate?: string;
  severity?: string;
  type?: string;
  limit?: number;
}

/**
 * Generates deterministic, explainable, read-only business insights from persisted
 * receivables, advances, and credit settings. Never modifies records, blocks credit,
 * or sends reminders.
 */
export async function getCustomerInsights(
  shopId: string,
  _actorUserId: string,
  options: CustomerInsightsQueryOptions = {},
): Promise<CustomerInsightsResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const asOfDate = resolveAsOfDate(options.asOfDate);

  if (options.severity && !ALLOWED_SEVERITIES.has(options.severity)) {
    throw new AppError(`Invalid insight severity "${options.severity}".`, 400, 'VALIDATION_ERROR');
  }
  if (options.type && !ALLOWED_INSIGHT_TYPES.has(options.type)) {
    throw new AppError(`Invalid insight type "${options.type}".`, 400, 'VALIDATION_ERROR');
  }

  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 50) >= 1
      ? Math.min(100, Math.floor(options.limit!))
      : 50;

  const policy = await readShopCreditPolicyOrDefaults(shopObjId);

  const [customerRecRows, customerAdvRows] = await Promise.all([
    CustomerReceivableModel.aggregate<{
      _id: mongoose.Types.ObjectId;
      grossOutstandingMinor: unknown;
      overdueOutstandingMinor: unknown;
      overdueReceivablesCount: number;
      oldestOverdueDueDate: string | null;
      customer: {
        customerCode: string;
        name: string;
        status: CustomerStatus;
        creditEnabled: boolean;
        creditLimitMinor: number | null;
      };
    }>([
      {
        $match: {
          shopId: shopObjId,
          status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
          outstandingMinor: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: '$customerId',
          grossOutstandingMinor: { $sum: { $toLong: '$outstandingMinor' } },
          overdueOutstandingMinor: {
            $sum: {
              $cond: [{ $lt: ['$dueDate', asOfDate] }, { $toLong: '$outstandingMinor' }, 0],
            },
          },
          overdueReceivablesCount: {
            $sum: { $cond: [{ $lt: ['$dueDate', asOfDate] }, 1, 0] },
          },
          oldestOverdueDueDate: {
            $min: {
              $cond: [{ $lt: ['$dueDate', asOfDate] }, '$dueDate', null],
            },
          },
        },
      },
      {
        $lookup: {
          from: 'customers',
          let: { cid: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$_id', '$$cid'] },
                    { $eq: ['$shopId', shopObjId] },
                    { $ne: ['$status', 'ARCHIVED'] },
                  ],
                },
              },
            },
            {
              $project: {
                _id: 0,
                customerCode: 1,
                name: 1,
                status: 1,
                creditEnabled: 1,
                creditLimitMinor: 1,
              },
            },
          ],
          as: 'customer',
        },
      },
      { $unwind: '$customer' },
    ]),
    CustomerPaymentModel.aggregate<{
      _id: mongoose.Types.ObjectId;
      unallocatedAdvanceMinor: unknown;
    }>([
      {
        $match: {
          shopId: shopObjId,
          status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
          unallocatedAdvanceMinor: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: '$customerId',
          unallocatedAdvanceMinor: { $sum: { $toLong: '$unallocatedAdvanceMinor' } },
        },
      },
    ]),
  ]);

  const advanceMap = new Map(
    customerAdvRows.map((a) => [
      a._id.toString(),
      toSafeNumber(
        toSafeBigInt(a.unallocatedAdvanceMinor, 'unallocatedAdvanceMinor'),
        'unallocatedAdvanceMinor',
      ),
    ]),
  );

  const insights: CustomerInsightItemDto[] = [];
  const seenKeys = new Set<string>();
  const pushUnique = (item: CustomerInsightItemDto) => {
    const key = `${item.type}:${item.customerId}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    insights.push(item);
  };

  for (const row of customerRecRows) {
    const customerId = row._id.toString();
    const gross = toSafeNumber(
      toSafeBigInt(row.grossOutstandingMinor, 'grossOutstandingMinor'),
      'grossOutstandingMinor',
    );
    const overdue = toSafeNumber(
      toSafeBigInt(row.overdueOutstandingMinor, 'overdueOutstandingMinor'),
      'overdueOutstandingMinor',
    );
    const maxDaysPastDue = row.oldestOverdueDueDate
      ? daysBetweenIsoDates(row.oldestOverdueDueDate, asOfDate)
      : 0;
    const unallocatedAdvance = advanceMap.get(customerId) ?? 0;
    const effectiveLimit = row.customer.creditLimitMinor ?? policy.defaultCreditLimitMinor;

    // 1. Significant overdue balance (WARNING >= 31d, CRITICAL >= 61d)
    if (maxDaysPastDue >= CUSTOMER_INSIGHT_THRESHOLDS.SIGNIFICANT_OVERDUE_DAYS_WARNING) {
      const isCritical =
        maxDaysPastDue >= CUSTOMER_INSIGHT_THRESHOLDS.SIGNIFICANT_OVERDUE_DAYS_CRITICAL;
      pushUnique({
        type: 'SIGNIFICANT_OVERDUE_BALANCE',
        severity: isCritical ? 'CRITICAL' : 'WARNING',
        customerId,
        customerCode: row.customer.customerCode,
        customerName: row.customer.name,
        title: isCritical ? 'Severely overdue receivable' : 'Significantly overdue receivable',
        explanation: `Oldest unpaid receivable is ${maxDaysPastDue} days past its due date (${row.oldestOverdueDueDate}).`,
        amountMinor: overdue,
        metrics: {
          maxDaysPastDue,
          oldestOverdueDueDate: row.oldestOverdueDueDate,
          overdueOutstandingMinor: overdue,
        },
        suggestedAction: 'Follow up with the customer and record collection upon receipt.',
      });
    }

    // 2. Credit limit exceeded OR approaching (mutually exclusive)
    if (row.customer.creditEnabled && effectiveLimit !== null && effectiveLimit > 0) {
      const grossBig = BigInt(gross);
      const limitBig = BigInt(effectiveLimit);
      const utilizationBps = Number((grossBig * 10_000n) / limitBig);

      if (grossBig > limitBig) {
        pushUnique({
          type: 'CREDIT_LIMIT_EXCEEDED',
          severity: 'CRITICAL',
          customerId,
          customerCode: row.customer.customerCode,
          customerName: row.customer.name,
          title: 'Credit limit exceeded',
          explanation: `Gross outstanding balance exceeds configured credit limit (${utilizationBps / 100}% utilized).`,
          amountMinor: gross - effectiveLimit,
          metrics: {
            grossOutstandingMinor: gross,
            effectiveCreditLimitMinor: effectiveLimit,
            utilizationBps,
          },
          suggestedAction: 'Collect dues before extending further credit or review credit limit.',
        });
      } else if (
        grossBig * 10_000n >=
        limitBig * BigInt(CUSTOMER_INSIGHT_THRESHOLDS.CREDIT_LIMIT_APPROACHING_BPS)
      ) {
        pushUnique({
          type: 'CREDIT_LIMIT_APPROACHING',
          severity: 'WARNING',
          customerId,
          customerCode: row.customer.customerCode,
          customerName: row.customer.name,
          title: 'Approaching credit limit',
          explanation: `Customer has utilized ${utilizationBps / 100}% of their configured credit limit.`,
          amountMinor: gross,
          metrics: {
            grossOutstandingMinor: gross,
            effectiveCreditLimitMinor: effectiveLimit,
            utilizationBps,
          },
          suggestedAction: 'Monitor upcoming bills and consider requesting partial settlement.',
        });
      }
    }

    // 3. High gross outstanding exposure
    if (gross >= CUSTOMER_INSIGHT_THRESHOLDS.HIGH_OUTSTANDING_MINOR) {
      pushUnique({
        type: 'HIGH_OUTSTANDING_EXPOSURE',
        severity: 'WARNING',
        customerId,
        customerCode: row.customer.customerCode,
        customerName: row.customer.name,
        title: 'High outstanding exposure',
        explanation: `Gross open receivables meet or exceed the shop review threshold of ${CUSTOMER_INSIGHT_THRESHOLDS.HIGH_OUTSTANDING_MINOR} paise.`,
        amountMinor: gross,
        metrics: {
          grossOutstandingMinor: gross,
          thresholdMinor: CUSTOMER_INSIGHT_THRESHOLDS.HIGH_OUTSTANDING_MINOR,
        },
        suggestedAction: 'Review account terms and confirm repayment schedule.',
      });
    }

    // 4. Multiple overdue receivables
    if (row.overdueReceivablesCount >= CUSTOMER_INSIGHT_THRESHOLDS.MULTIPLE_OVERDUE_COUNT) {
      pushUnique({
        type: 'MULTIPLE_OVERDUE_RECEIVABLES',
        severity: 'WARNING',
        customerId,
        customerCode: row.customer.customerCode,
        customerName: row.customer.name,
        title: 'Multiple overdue receivables',
        explanation: `Customer has ${row.overdueReceivablesCount} separate overdue open receivables.`,
        amountMinor: overdue,
        metrics: {
          overdueReceivablesCount: row.overdueReceivablesCount,
          overdueOutstandingMinor: overdue,
        },
        suggestedAction: 'Consolidate follow-up across all overdue bills using FIFO settlement.',
      });
    }

    // 5. Unallocated advance available while customer also holds open receivables
    if (unallocatedAdvance > 0 && gross > 0) {
      pushUnique({
        type: 'UNALLOCATED_ADVANCE_AVAILABLE',
        severity: 'INFO',
        customerId,
        customerCode: row.customer.customerCode,
        customerName: row.customer.name,
        title: 'Unallocated advance can offset dues',
        explanation: `Customer holds an unallocated advance alongside open receivables. Allocating it will reduce gross exposure.`,
        amountMinor: Math.min(unallocatedAdvance, gross),
        metrics: {
          unallocatedAdvanceMinor: unallocatedAdvance,
          grossOutstandingMinor: gross,
        },
        suggestedAction: 'Allocate the existing advance against open receivables if appropriate.',
      });
    }

    // 6. High overdue proportion relative to gross outstanding
    if (
      gross > 0 &&
      overdue > 0 &&
      BigInt(overdue) * 10_000n >=
      BigInt(gross) * BigInt(CUSTOMER_INSIGHT_THRESHOLDS.HIGH_OVERDUE_RATIO_BPS)
    ) {
      const overdueRatioBps = Number((BigInt(overdue) * 10_000n) / BigInt(gross));
      pushUnique({
        type: 'HIGH_OVERDUE_PROPORTION',
        severity: 'WARNING',
        customerId,
        customerCode: row.customer.customerCode,
        customerName: row.customer.name,
        title: 'High proportion of overdue dues',
        explanation: `${overdueRatioBps / 100}% of this customer's open receivable balance is past due.`,
        amountMinor: overdue,
        metrics: {
          overdueOutstandingMinor: overdue,
          grossOutstandingMinor: gross,
          overdueRatioBps,
        },
        suggestedAction: 'Prioritize collection of overdue balances before issuing new credit.',
      });
    }
  }

  const filtered = insights.filter((item) => {
    if (options.severity && item.severity !== options.severity) return false;
    if (options.type && item.type !== (options.type as CustomerInsightType)) return false;
    return true;
  });

  filtered.sort((a, b) => {
    const rankDiff = INSIGHT_SEVERITY_RANK[a.severity] - INSIGHT_SEVERITY_RANK[b.severity];
    if (rankDiff !== 0) return rankDiff;
    if (b.amountMinor !== a.amountMinor) return b.amountMinor - a.amountMinor;
    if (a.customerId !== b.customerId) return a.customerId.localeCompare(b.customerId);
    return a.type.localeCompare(b.type);
  });

  return {
    asOfDate,
    thresholds: {
      significantOverdueDaysWarning: CUSTOMER_INSIGHT_THRESHOLDS.SIGNIFICANT_OVERDUE_DAYS_WARNING,
      significantOverdueDaysCritical: CUSTOMER_INSIGHT_THRESHOLDS.SIGNIFICANT_OVERDUE_DAYS_CRITICAL,
      creditLimitApproachingBps: CUSTOMER_INSIGHT_THRESHOLDS.CREDIT_LIMIT_APPROACHING_BPS,
      highOutstandingMinor: CUSTOMER_INSIGHT_THRESHOLDS.HIGH_OUTSTANDING_MINOR,
      multipleOverdueCount: CUSTOMER_INSIGHT_THRESHOLDS.MULTIPLE_OVERDUE_COUNT,
      highOverdueRatioBps: CUSTOMER_INSIGHT_THRESHOLDS.HIGH_OVERDUE_RATIO_BPS,
    },
    total: filtered.length,
    items: filtered.slice(0, limit),
  };
}
