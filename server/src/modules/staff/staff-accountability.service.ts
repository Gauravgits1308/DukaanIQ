import mongoose, { type PipelineStage } from 'mongoose';
import {
  MAX_ACCOUNTABILITY_RANGE_DAYS,
  type AccountabilityPeriodDto,
  type CashierAccountabilityRowDto,
  type CashierAccountabilitySummaryResponse,
  type CashierAccountabilityTotalsDto,
  type CashierPaymentBreakdownDto,
  type CashierRefundBreakdownDto,
  type CashierSalesMetricsDto,
  type MemberAccountabilityResponse,
  type MembershipStatus,
  type OperationalActivityItemDto,
  type OperationalActivityType,
  type PaginatedOperationalActivityResponse,
  type ShopRole,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import {
  escapeCsvTextCell,
  formatIsoDateToIndian,
  formatPaiseAsDecimalInr,
  isValidIsoDateOnly,
} from '../customers/customers-ledger.service.js';
import { PaymentModel } from '../pos/payment.model.js';
import { RefundModel } from '../pos/refund.model.js';
import { ReturnModel } from '../pos/return.model.js';
import { SaleModel } from '../pos/sale.model.js';
import { ShopModel } from '../shops/shop.model.js';
import { ShopMembershipModel } from '../shops/shopMembership.model.js';
import { UserModel } from '../users/user.model.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const UNATTRIBUTED_KEY = '__UNATTRIBUTED__';
const SETTLED_PAYMENT_STATUSES = [
  'SUCCEEDED',
  'RECORDED_MANUAL',
  'RECORDED_CREDIT',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;

// Explicit allowlist of SaleModel statuses representing completed sales at checkout.
// PARTIALLY_RETURNED and RETURNED are derived from originally completed sales after returns.
const COMPLETED_SALE_STATUSES = ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED'] as const;
const KNOWN_SALE_STATUSES = [...COMPLETED_SALE_STATUSES, 'VOIDED'] as const;

// Explicit RefundModel settlement classification matching pos.service.ts write semantics.
const PAYOUT_REFUND_METHODS = ['CASH', 'UPI_MANUAL', 'CARD_MANUAL', 'PROVIDER_REFUND'] as const;
const CONFIRMED_PAYOUT_REFUND_STATUSES = ['SUCCEEDED', 'RECORDED_MANUAL'] as const;
const CONFIRMED_NON_CASH_REFUND_STATUSES = ['APPLIED_TO_KHATA'] as const;

interface SalesAggRow {
  _id: string;
  completedSalesCount: number;
  partiallyReturnedSalesCount: number;
  returnedSalesCount: number;
  voidedSalesCount: number;
  otherStatusSalesCount: number;
  splitSalesCount: number;
  grossSalesMinor: number;
  firstSaleAt: Date | null;
  lastSaleAt: Date | null;
}

interface PaymentsAggRow {
  _id: string;
  cashMinor: number;
  upiMinor: number;
  cardMinor: number;
  creditMinor: number;
  pendingMinor: number;
}

interface ReturnsAggRow {
  _id: string;
  returnsCount: number;
  returnsValueMinor: number;
}

interface RefundsAggRow {
  _id: string;
  refundPayoutsMinor: number;
  khataAdjustmentsMinor: number;
  customerAdvancesMinor: number;
  pendingRefundsMinor: number;
}

interface ActivityAggRow {
  id: string;
  type: OperationalActivityType;
  occurredAt: Date;
  referenceNumber: string;
  actorKey: string;
  amountMinor: number;
  method: string | null;
  status: string;
  isCredit: boolean;
  isNonCashAdjustment: boolean;
}

function getTodayIstDateOnly(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function shiftIsoDateOnly(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const utc = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  return utc.toISOString().slice(0, 10);
}

function toBigIntPaise(value: unknown, label: string): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new AppError(`${label} is not a safe integer in paise.`, 500, 'INTERNAL_SERVER_ERROR');
    }
    return BigInt(value);
  }
  const str = String(value);
  if (!/^-?\d+$/.test(str)) {
    throw new AppError(
      `${label} could not be parsed as integer paise.`,
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  return BigInt(str);
}

function toSafeNumber(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < 0n) {
    throw new AppError(
      `${label} exceeds safe non-negative integer range.`,
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  return Number(value);
}

function halfUpDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  return (numerator + denominator / 2n) / denominator;
}

function formatDateTimeIstForCsv(date: Date | null): string {
  if (!date) return '';
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')} IST`;
}

function actorKeyExpr(fieldName: string): Record<string, unknown> {
  return {
    $cond: [
      { $eq: [{ $type: `$${fieldName}` }, 'objectId'] },
      { $toString: `$${fieldName}` },
      UNATTRIBUTED_KEY,
    ],
  };
}

function actorMatchFilter(
  fieldName: string,
  filterActor?: mongoose.Types.ObjectId | 'UNATTRIBUTED',
): Record<string, unknown> {
  if (!filterActor) return {};
  if (filterActor === 'UNATTRIBUTED') {
    return {
      $or: [{ [fieldName]: null }, { [fieldName]: { $exists: false } }],
    };
  }
  return { [fieldName]: filterActor };
}

export interface ResolvedPeriod {
  dto: AccountabilityPeriodDto;
  startInclusive: Date;
  endExclusive: Date;
}

export function resolveAccountabilityPeriod(
  rawFromDate?: string,
  rawToDate?: string,
  now: Date = new Date(),
): ResolvedPeriod {
  const defaultTo = getTodayIstDateOnly(now);
  const defaultFrom = shiftIsoDateOnly(defaultTo, -6);

  const fromDate = rawFromDate && rawFromDate.trim() ? rawFromDate.trim() : defaultFrom;
  const toDate = rawToDate && rawToDate.trim() ? rawToDate.trim() : defaultTo;

  if (!isValidIsoDateOnly(fromDate) || !isValidIsoDateOnly(toDate)) {
    throw new AppError(
      'fromDate and toDate must be valid calendar dates in YYYY-MM-DD format.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const startInclusive = new Date(`${fromDate}T00:00:00.000+05:30`);
  const toDayStart = new Date(`${toDate}T00:00:00.000+05:30`);
  if (startInclusive.getTime() > toDayStart.getTime()) {
    throw new AppError('fromDate cannot be later than toDate.', 400, 'VALIDATION_ERROR');
  }

  const inclusiveDays = Math.round((toDayStart.getTime() - startInclusive.getTime()) / DAY_MS) + 1;
  if (inclusiveDays > MAX_ACCOUNTABILITY_RANGE_DAYS) {
    throw new AppError(
      `Reporting period cannot exceed ${MAX_ACCOUNTABILITY_RANGE_DAYS} days.`,
      400,
      'VALIDATION_ERROR',
    );
  }

  const endExclusive = new Date(toDayStart.getTime() + DAY_MS);

  return {
    dto: {
      fromDate,
      toDate,
      timezone: 'Asia/Kolkata',
      startInclusiveIso: startInclusive.toISOString(),
      endExclusiveIso: endExclusive.toISOString(),
    },
    startInclusive,
    endExclusive,
  };
}

interface MutableBucket {
  completedSalesCount: number;
  partiallyReturnedSalesCount: number;
  returnedSalesCount: number;
  voidedSalesCount: number;
  otherStatusSalesCount: number;
  splitSalesCount: number;
  grossSalesBig: bigint;
  firstSaleAt: Date | null;
  lastSaleAt: Date | null;
  cashBig: bigint;
  upiBig: bigint;
  cardBig: bigint;
  creditBig: bigint;
  pendingBig: bigint;
  returnsCount: number;
  returnsValueBig: bigint;
  refundPayoutsBig: bigint;
  khataAdjustmentsBig: bigint;
  customerAdvancesBig: bigint;
  pendingRefundsBig: bigint;
}

function emptyBucket(): MutableBucket {
  return {
    completedSalesCount: 0,
    partiallyReturnedSalesCount: 0,
    returnedSalesCount: 0,
    voidedSalesCount: 0,
    otherStatusSalesCount: 0,
    splitSalesCount: 0,
    grossSalesBig: 0n,
    firstSaleAt: null,
    lastSaleAt: null,
    cashBig: 0n,
    upiBig: 0n,
    cardBig: 0n,
    creditBig: 0n,
    pendingBig: 0n,
    returnsCount: 0,
    returnsValueBig: 0n,
    refundPayoutsBig: 0n,
    khataAdjustmentsBig: 0n,
    customerAdvancesBig: 0n,
    pendingRefundsBig: 0n,
  };
}

function mergeBucket(target: MutableBucket, source: MutableBucket): void {
  target.completedSalesCount += source.completedSalesCount;
  target.partiallyReturnedSalesCount += source.partiallyReturnedSalesCount;
  target.returnedSalesCount += source.returnedSalesCount;
  target.voidedSalesCount += source.voidedSalesCount;
  target.otherStatusSalesCount += source.otherStatusSalesCount;
  target.splitSalesCount += source.splitSalesCount;
  target.grossSalesBig += source.grossSalesBig;
  if (source.firstSaleAt && (!target.firstSaleAt || source.firstSaleAt < target.firstSaleAt)) {
    target.firstSaleAt = source.firstSaleAt;
  }
  if (source.lastSaleAt && (!target.lastSaleAt || source.lastSaleAt > target.lastSaleAt)) {
    target.lastSaleAt = source.lastSaleAt;
  }
  target.cashBig += source.cashBig;
  target.upiBig += source.upiBig;
  target.cardBig += source.cardBig;
  target.creditBig += source.creditBig;
  target.pendingBig += source.pendingBig;
  target.returnsCount += source.returnsCount;
  target.returnsValueBig += source.returnsValueBig;
  target.refundPayoutsBig += source.refundPayoutsBig;
  target.khataAdjustmentsBig += source.khataAdjustmentsBig;
  target.customerAdvancesBig += source.customerAdvancesBig;
  target.pendingRefundsBig += source.pendingRefundsBig;
}

function finalizeBucket(bucket: MutableBucket): {
  sales: CashierSalesMetricsDto;
  payments: CashierPaymentBreakdownDto;
  returnsAndRefunds: CashierRefundBreakdownDto;
} {
  const collectedBig = bucket.cashBig + bucket.upiBig + bucket.cardBig;
  const recordedTenderBig = collectedBig + bucket.creditBig;
  const refundsBig =
    bucket.refundPayoutsBig + bucket.khataAdjustmentsBig + bucket.customerAdvancesBig;
  const avgBig =
    bucket.completedSalesCount > 0
      ? halfUpDivBigInt(bucket.grossSalesBig, BigInt(bucket.completedSalesCount))
      : null;

  return {
    sales: {
      completedSalesCount: bucket.completedSalesCount,
      partiallyReturnedSalesCount: bucket.partiallyReturnedSalesCount,
      returnedSalesCount: bucket.returnedSalesCount,
      voidedSalesCount: bucket.voidedSalesCount,
      otherStatusSalesCount: bucket.otherStatusSalesCount,
      splitSalesCount: bucket.splitSalesCount,
      grossSalesMinor: toSafeNumber(bucket.grossSalesBig, 'grossSalesMinor'),
      averageTransactionMinor:
        avgBig !== null ? toSafeNumber(avgBig, 'averageTransactionMinor') : null,
      firstSaleAt: bucket.firstSaleAt ? bucket.firstSaleAt.toISOString() : null,
      lastSaleAt: bucket.lastSaleAt ? bucket.lastSaleAt.toISOString() : null,
    },
    payments: {
      collectedMinor: toSafeNumber(collectedBig, 'collectedMinor'),
      cashMinor: toSafeNumber(bucket.cashBig, 'cashMinor'),
      upiMinor: toSafeNumber(bucket.upiBig, 'upiMinor'),
      cardMinor: toSafeNumber(bucket.cardBig, 'cardMinor'),
      creditMinor: toSafeNumber(bucket.creditBig, 'creditMinor'),
      recordedTenderMinor: toSafeNumber(recordedTenderBig, 'recordedTenderMinor'),
      pendingMinor: toSafeNumber(bucket.pendingBig, 'pendingMinor'),
    },
    returnsAndRefunds: {
      returnsCount: bucket.returnsCount,
      returnsValueMinor: toSafeNumber(bucket.returnsValueBig, 'returnsValueMinor'),
      refundsMinor: toSafeNumber(refundsBig, 'refundsMinor'),
      refundPayoutsMinor: toSafeNumber(bucket.refundPayoutsBig, 'refundPayoutsMinor'),
      khataAdjustmentsMinor: toSafeNumber(bucket.khataAdjustmentsBig, 'khataAdjustmentsMinor'),
      customerAdvancesMinor: toSafeNumber(bucket.customerAdvancesBig, 'customerAdvancesMinor'),
      pendingRefundsMinor: toSafeNumber(bucket.pendingRefundsBig, 'pendingRefundsMinor'),
    },
  };
}

async function aggregateBucketsByActor(
  shopObjId: mongoose.Types.ObjectId,
  period: ResolvedPeriod,
  filterActor?: mongoose.Types.ObjectId | 'UNATTRIBUTED',
): Promise<Map<string, MutableBucket>> {
  const { startInclusive, endExclusive } = period;

  const [salesRows, paymentRows, returnRows, refundRows] = await Promise.all([
    SaleModel.aggregate<SalesAggRow>([
      {
        $match: {
          shopId: shopObjId,
          completedAt: { $gte: startInclusive, $lt: endExclusive },
          ...actorMatchFilter('cashierUserId', filterActor),
        },
      },
      {
        $group: {
          _id: actorKeyExpr('cashierUserId'),
          completedSalesCount: {
            $sum: { $cond: [{ $in: ['$status', [...COMPLETED_SALE_STATUSES]] }, 1, 0] },
          },
          partiallyReturnedSalesCount: {
            $sum: { $cond: [{ $eq: ['$status', 'PARTIALLY_RETURNED'] }, 1, 0] },
          },
          returnedSalesCount: {
            $sum: { $cond: [{ $eq: ['$status', 'RETURNED'] }, 1, 0] },
          },
          voidedSalesCount: {
            $sum: { $cond: [{ $eq: ['$status', 'VOIDED'] }, 1, 0] },
          },
          otherStatusSalesCount: {
            $sum: {
              $cond: [{ $not: [{ $in: ['$status', [...KNOWN_SALE_STATUSES]] }] }, 1, 0],
            },
          },
          splitSalesCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ['$status', [...COMPLETED_SALE_STATUSES]] },
                    { $eq: ['$paymentSummary', 'SPLIT'] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          grossSalesMinor: {
            $sum: {
              $cond: [{ $in: ['$status', [...COMPLETED_SALE_STATUSES]] }, '$grandTotalMinor', 0],
            },
          },
          firstSaleAt: {
            $min: {
              $cond: [{ $in: ['$status', [...COMPLETED_SALE_STATUSES]] }, '$completedAt', null],
            },
          },
          lastSaleAt: {
            $max: {
              $cond: [{ $in: ['$status', [...COMPLETED_SALE_STATUSES]] }, '$completedAt', null],
            },
          },
        },
      },
    ]),
    PaymentModel.aggregate<PaymentsAggRow>([
      {
        $match: {
          shopId: shopObjId,
          paidAt: { $gte: startInclusive, $lt: endExclusive },
          status: { $nin: ['FAILED', 'CANCELLED'] },
          ...actorMatchFilter('recordedByUserId', filterActor),
        },
      },
      {
        $group: {
          _id: actorKeyExpr('recordedByUserId'),
          cashMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$method', 'CASH'] },
                    { $in: ['$status', [...SETTLED_PAYMENT_STATUSES]] },
                  ],
                },
                '$amountMinor',
                0,
              ],
            },
          },
          upiMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$method', 'UPI'] },
                    { $in: ['$status', [...SETTLED_PAYMENT_STATUSES]] },
                  ],
                },
                '$amountMinor',
                0,
              ],
            },
          },
          cardMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$method', 'CARD'] },
                    { $in: ['$status', [...SETTLED_PAYMENT_STATUSES]] },
                  ],
                },
                '$amountMinor',
                0,
              ],
            },
          },
          creditMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$method', 'CREDIT'] },
                    { $in: ['$status', [...SETTLED_PAYMENT_STATUSES]] },
                  ],
                },
                '$amountMinor',
                0,
              ],
            },
          },
          pendingMinor: {
            $sum: {
              $cond: [{ $in: ['$status', ['PENDING', 'INITIATED']] }, '$amountMinor', 0],
            },
          },
        },
      },
    ]),
    ReturnModel.aggregate<ReturnsAggRow>([
      {
        $match: {
          shopId: shopObjId,
          createdAt: { $gte: startInclusive, $lt: endExclusive },
          ...actorMatchFilter('processedByUserId', filterActor),
        },
      },
      {
        $group: {
          _id: actorKeyExpr('processedByUserId'),
          returnsCount: { $sum: 1 },
          returnsValueMinor: { $sum: '$totalRefundMinor' },
        },
      },
    ]),
    RefundModel.aggregate<RefundsAggRow>([
      {
        $match: {
          shopId: shopObjId,
          processedAt: { $gte: startInclusive, $lt: endExclusive },
          status: {
            $in: [
              ...CONFIRMED_PAYOUT_REFUND_STATUSES,
              ...CONFIRMED_NON_CASH_REFUND_STATUSES,
              'INITIATED',
            ],
          },
          ...actorMatchFilter('processedByUserId', filterActor),
        },
      },
      {
        $group: {
          _id: actorKeyExpr('processedByUserId'),
          refundPayoutsMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ['$method', [...PAYOUT_REFUND_METHODS]] },
                    { $in: ['$status', [...CONFIRMED_PAYOUT_REFUND_STATUSES]] },
                  ],
                },
                '$amountMinor',
                0,
              ],
            },
          },
          khataAdjustmentsMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$method', 'KHATA_ADJUSTMENT'] },
                    { $in: ['$status', [...CONFIRMED_NON_CASH_REFUND_STATUSES]] },
                  ],
                },
                '$amountMinor',
                0,
              ],
            },
          },
          customerAdvancesMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$method', 'CUSTOMER_ADVANCE'] },
                    { $in: ['$status', [...CONFIRMED_NON_CASH_REFUND_STATUSES]] },
                  ],
                },
                '$amountMinor',
                0,
              ],
            },
          },
          pendingRefundsMinor: {
            $sum: {
              $cond: [{ $eq: ['$status', 'INITIATED'] }, '$amountMinor', 0],
            },
          },
        },
      },
    ]),
  ]);

  const buckets = new Map<string, MutableBucket>();
  const getOrCreate = (key: string): MutableBucket => {
    let b = buckets.get(key);
    if (!b) {
      b = emptyBucket();
      buckets.set(key, b);
    }
    return b;
  };

  for (const row of salesRows) {
    const b = getOrCreate(row._id);
    b.completedSalesCount = row.completedSalesCount;
    b.partiallyReturnedSalesCount = row.partiallyReturnedSalesCount;
    b.returnedSalesCount = row.returnedSalesCount;
    b.voidedSalesCount = row.voidedSalesCount;
    b.otherStatusSalesCount = row.otherStatusSalesCount;
    b.splitSalesCount = row.splitSalesCount;
    b.grossSalesBig = toBigIntPaise(row.grossSalesMinor, 'grossSalesMinor');
    b.firstSaleAt = row.firstSaleAt ? new Date(row.firstSaleAt) : null;
    b.lastSaleAt = row.lastSaleAt ? new Date(row.lastSaleAt) : null;
  }

  for (const row of paymentRows) {
    const b = getOrCreate(row._id);
    b.cashBig = toBigIntPaise(row.cashMinor, 'cashMinor');
    b.upiBig = toBigIntPaise(row.upiMinor, 'upiMinor');
    b.cardBig = toBigIntPaise(row.cardMinor, 'cardMinor');
    b.creditBig = toBigIntPaise(row.creditMinor, 'creditMinor');
    b.pendingBig = toBigIntPaise(row.pendingMinor, 'pendingMinor');
  }

  for (const row of returnRows) {
    const b = getOrCreate(row._id);
    b.returnsCount = row.returnsCount;
    b.returnsValueBig = toBigIntPaise(row.returnsValueMinor, 'returnsValueMinor');
  }

  for (const row of refundRows) {
    const b = getOrCreate(row._id);
    b.refundPayoutsBig = toBigIntPaise(row.refundPayoutsMinor, 'refundPayoutsMinor');
    b.khataAdjustmentsBig = toBigIntPaise(row.khataAdjustmentsMinor, 'khataAdjustmentsMinor');
    b.customerAdvancesBig = toBigIntPaise(row.customerAdvancesMinor, 'customerAdvancesMinor');
    b.pendingRefundsBig = toBigIntPaise(row.pendingRefundsMinor, 'pendingRefundsMinor');
  }

  return buckets;
}

async function resolveActorMetadata(
  shopObjId: mongoose.Types.ObjectId,
  actorKeys: string[],
): Promise<{
  userMap: Map<string, { name: string }>;
  membershipMap: Map<string, { membershipId: string; role: ShopRole; status: MembershipStatus }>;
}> {
  const validObjectIds = actorKeys
    .filter((k) => k !== UNATTRIBUTED_KEY && mongoose.Types.ObjectId.isValid(k))
    .map((k) => new mongoose.Types.ObjectId(k));

  if (validObjectIds.length === 0) {
    return { userMap: new Map(), membershipMap: new Map() };
  }

  const [users, memberships] = await Promise.all([
    UserModel.find({ _id: { $in: validObjectIds } }, { name: 1 }).lean(),
    ShopMembershipModel.find(
      { shopId: shopObjId, userId: { $in: validObjectIds } },
      { _id: 1, userId: 1, role: 1, status: 1 },
    ).lean(),
  ]);

  return {
    userMap: new Map(users.map((u) => [u._id.toString(), { name: u.name }])),
    membershipMap: new Map(
      memberships.map((m) => [
        m.userId.toString(),
        {
          membershipId: m._id.toString(),
          role: m.role as ShopRole,
          status: m.status as MembershipStatus,
        },
      ]),
    ),
  };
}

function buildRow(
  actorKey: string,
  bucket: MutableBucket,
  userMap: Map<string, { name: string }>,
  membershipMap: Map<string, { membershipId: string; role: ShopRole; status: MembershipStatus }>,
): CashierAccountabilityRowDto {
  const isUnattributed = actorKey === UNATTRIBUTED_KEY;
  const user = isUnattributed ? undefined : userMap.get(actorKey);
  const membership = isUnattributed ? undefined : membershipMap.get(actorKey);
  const metrics = finalizeBucket(bucket);

  return {
    userId: isUnattributed ? null : actorKey,
    membershipId: membership?.membershipId ?? null,
    displayName: isUnattributed ? 'Unattributed' : (user?.name ?? 'Unknown User'),
    role: membership?.role ?? null,
    membershipStatus: membership?.status ?? null,
    isUnattributed,
    ...metrics,
  };
}

// --- 1. Team Cashier Accountability Summary ---

export async function getCashierAccountabilitySummary(
  shopId: string,
  options: { fromDate?: string; toDate?: string } = {},
): Promise<CashierAccountabilitySummaryResponse> {
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const period = resolveAccountabilityPeriod(options.fromDate, options.toDate);
  const buckets = await aggregateBucketsByActor(shopObjId, period);

  const actorKeys = [...buckets.keys()];
  const { userMap, membershipMap } = await resolveActorMetadata(shopObjId, actorKeys);

  const totalBucket = emptyBucket();
  const rows: CashierAccountabilityRowDto[] = [];

  for (const [key, bucket] of buckets.entries()) {
    mergeBucket(totalBucket, bucket);
    rows.push(buildRow(key, bucket, userMap, membershipMap));
  }

  // Deterministic, factual sort order (never ranked by sales volume or arbitrary scores).
  rows.sort((a, b) => {
    if (a.isUnattributed !== b.isUnattributed) return a.isUnattributed ? 1 : -1;
    const nameCmp = a.displayName.localeCompare(b.displayName, 'en-IN', { sensitivity: 'base' });
    if (nameCmp !== 0) return nameCmp;
    return (a.userId ?? '').localeCompare(b.userId ?? '');
  });

  const totals: CashierAccountabilityTotalsDto = finalizeBucket(totalBucket);

  return {
    period: period.dto,
    totals,
    cashiers: rows,
    hasUnattributedActivity: buckets.has(UNATTRIBUTED_KEY),
    attributionNote: {
      salesField: 'Sale.cashierUserId',
      paymentsField: 'Payment.recordedByUserId',
      returnsField: 'Return.processedByUserId',
      refundsField: 'Refund.processedByUserId',
    },
    generatedAt: new Date().toISOString(),
  };
}

// --- 2. Paginated POS Operational Activity Timeline (DB-side $unionWith) ---

function saleActivityPipeline(
  shopObjId: mongoose.Types.ObjectId,
  period: ResolvedPeriod,
  filterActor?: mongoose.Types.ObjectId | 'UNATTRIBUTED',
): PipelineStage[] {
  return [
    {
      $match: {
        shopId: shopObjId,
        completedAt: { $gte: period.startInclusive, $lt: period.endExclusive },
        ...actorMatchFilter('cashierUserId', filterActor),
      },
    },
    {
      $project: {
        _id: 0,
        id: { $toString: '$_id' },
        type: { $literal: 'SALE' },
        occurredAt: '$completedAt',
        referenceNumber: '$invoiceNumber',
        actorKey: actorKeyExpr('cashierUserId'),
        amountMinor: '$grandTotalMinor',
        method: '$paymentSummary',
        status: '$status',
        isCredit: { $eq: ['$paymentSummary', 'CREDIT'] },
        isNonCashAdjustment: { $literal: false },
      },
    },
  ];
}

function paymentActivityPipeline(
  shopObjId: mongoose.Types.ObjectId,
  period: ResolvedPeriod,
  filterActor?: mongoose.Types.ObjectId | 'UNATTRIBUTED',
): PipelineStage[] {
  return [
    {
      $match: {
        shopId: shopObjId,
        paidAt: { $gte: period.startInclusive, $lt: period.endExclusive },
        ...actorMatchFilter('recordedByUserId', filterActor),
      },
    },
    {
      $project: {
        _id: 0,
        id: { $toString: '$_id' },
        type: { $literal: 'PAYMENT' },
        occurredAt: '$paidAt',
        referenceNumber: '$invoiceNumber',
        actorKey: actorKeyExpr('recordedByUserId'),
        amountMinor: '$amountMinor',
        method: '$method',
        status: '$status',
        isCredit: { $eq: ['$method', 'CREDIT'] },
        isNonCashAdjustment: { $eq: ['$method', 'CREDIT'] },
      },
    },
  ];
}

function returnActivityPipeline(
  shopObjId: mongoose.Types.ObjectId,
  period: ResolvedPeriod,
  filterActor?: mongoose.Types.ObjectId | 'UNATTRIBUTED',
): PipelineStage[] {
  return [
    {
      $match: {
        shopId: shopObjId,
        createdAt: { $gte: period.startInclusive, $lt: period.endExclusive },
        ...actorMatchFilter('processedByUserId', filterActor),
      },
    },
    {
      $project: {
        _id: 0,
        id: { $toString: '$_id' },
        type: { $literal: 'RETURN' },
        occurredAt: '$createdAt',
        referenceNumber: '$returnNumber',
        actorKey: actorKeyExpr('processedByUserId'),
        amountMinor: '$totalRefundMinor',
        method: { $literal: null },
        status: '$reasonCode',
        isCredit: { $literal: false },
        isNonCashAdjustment: { $literal: false },
      },
    },
  ];
}

function refundActivityPipeline(
  shopObjId: mongoose.Types.ObjectId,
  period: ResolvedPeriod,
  filterActor?: mongoose.Types.ObjectId | 'UNATTRIBUTED',
): PipelineStage[] {
  return [
    {
      $match: {
        shopId: shopObjId,
        processedAt: { $gte: period.startInclusive, $lt: period.endExclusive },
        ...actorMatchFilter('processedByUserId', filterActor),
      },
    },
    {
      $project: {
        _id: 0,
        id: { $toString: '$_id' },
        type: { $literal: 'REFUND' },
        occurredAt: '$processedAt',
        referenceNumber: '$refundReference',
        actorKey: actorKeyExpr('processedByUserId'),
        amountMinor: '$amountMinor',
        method: '$method',
        status: '$status',
        isCredit: { $literal: false },
        isNonCashAdjustment: {
          $in: ['$method', ['KHATA_ADJUSTMENT', 'CUSTOMER_ADVANCE']],
        },
      },
    },
  ];
}

async function queryOperationalActivityPage(
  shopObjId: mongoose.Types.ObjectId,
  period: ResolvedPeriod,
  options: {
    filterActor?: mongoose.Types.ObjectId | 'UNATTRIBUTED';
    type?: OperationalActivityType;
    page: number;
    limit: number;
  },
): Promise<{
  items: OperationalActivityItemDto[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}> {
  const { page, limit, filterActor, type } = options;
  const skip = (page - 1) * limit;

  const facetStage: PipelineStage = {
    $facet: {
      total: [{ $count: 'count' }],
      items: [{ $sort: { occurredAt: -1, id: -1 } }, { $skip: skip }, { $limit: limit }],
    },
  };

  let rawResult: Array<{ total: Array<{ count: number }>; items: ActivityAggRow[] }>;

  if (type === 'SALE') {
    rawResult = await SaleModel.aggregate([
      ...saleActivityPipeline(shopObjId, period, filterActor),
      facetStage,
    ]);
  } else if (type === 'PAYMENT') {
    rawResult = await PaymentModel.aggregate([
      ...paymentActivityPipeline(shopObjId, period, filterActor),
      facetStage,
    ]);
  } else if (type === 'RETURN') {
    rawResult = await ReturnModel.aggregate([
      ...returnActivityPipeline(shopObjId, period, filterActor),
      facetStage,
    ]);
  } else if (type === 'REFUND') {
    rawResult = await RefundModel.aggregate([
      ...refundActivityPipeline(shopObjId, period, filterActor),
      facetStage,
    ]);
  } else {
    rawResult = await SaleModel.aggregate([
      ...saleActivityPipeline(shopObjId, period, filterActor),
      {
        $unionWith: {
          coll: PaymentModel.collection.name,
          pipeline: paymentActivityPipeline(
            shopObjId,
            period,
            filterActor,
          ) as PipelineStage.FacetPipelineStage[],
        },
      },
      {
        $unionWith: {
          coll: ReturnModel.collection.name,
          pipeline: returnActivityPipeline(
            shopObjId,
            period,
            filterActor,
          ) as PipelineStage.FacetPipelineStage[],
        },
      },
      {
        $unionWith: {
          coll: RefundModel.collection.name,
          pipeline: refundActivityPipeline(
            shopObjId,
            period,
            filterActor,
          ) as PipelineStage.FacetPipelineStage[],
        },
      },
      facetStage,
    ]);
  }

  const total = rawResult[0]?.total[0]?.count ?? 0;
  const rows = rawResult[0]?.items ?? [];

  const actorKeys = [...new Set(rows.map((r) => r.actorKey))];
  const { userMap } = await resolveActorMetadata(shopObjId, actorKeys);

  const items: OperationalActivityItemDto[] = rows.map((row) => {
    const isUnattributed = row.actorKey === UNATTRIBUTED_KEY;
    return {
      id: row.id,
      type: row.type,
      occurredAt: new Date(row.occurredAt).toISOString(),
      referenceNumber: row.referenceNumber,
      actorUserId: isUnattributed ? null : row.actorKey,
      actorName: isUnattributed
        ? 'Unattributed'
        : (userMap.get(row.actorKey)?.name ?? 'Unknown User'),
      isUnattributed,
      amountMinor: toSafeNumber(
        toBigIntPaise(row.amountMinor, 'activityAmountMinor'),
        'activityAmountMinor',
      ),
      method: row.method,
      status: row.status,
      isCredit: Boolean(row.isCredit),
      isNonCashAdjustment: Boolean(row.isNonCashAdjustment),
    };
  });

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function listOperationalActivity(
  shopId: string,
  options: {
    fromDate?: string;
    toDate?: string;
    userId?: string;
    type?: OperationalActivityType;
    page?: number;
    limit?: number;
  } = {},
): Promise<PaginatedOperationalActivityResponse> {
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const period = resolveAccountabilityPeriod(options.fromDate, options.toDate);
  const page = Number.isFinite(options.page) ? Math.max(1, Math.trunc(options.page!)) : 1;
  const limit = Number.isFinite(options.limit)
    ? Math.min(100, Math.max(1, Math.trunc(options.limit!)))
    : 20;

  let filterActor: mongoose.Types.ObjectId | 'UNATTRIBUTED' | undefined;
  if (options.userId) {
    if (options.userId === 'UNATTRIBUTED') {
      filterActor = 'UNATTRIBUTED';
    } else if (mongoose.Types.ObjectId.isValid(options.userId)) {
      filterActor = new mongoose.Types.ObjectId(options.userId);
    } else {
      throw new AppError('Invalid userId filter.', 400, 'VALIDATION_ERROR');
    }
  }

  const pageResult = await queryOperationalActivityPage(shopObjId, period, {
    filterActor,
    type: options.type,
    page,
    limit,
  });

  return {
    period: period.dto,
    ...pageResult,
  };
}

// --- 3. Individual Staff Member Operational Report (Cross-shop protected) ---

export async function getStaffMemberAccountability(
  shopId: string,
  membershipId: string,
  options: {
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<MemberAccountabilityResponse> {
  if (!mongoose.Types.ObjectId.isValid(membershipId)) {
    throw new AppError('Staff member not found.', 404, 'NOT_FOUND');
  }

  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const membership = await ShopMembershipModel.findOne({
    _id: new mongoose.Types.ObjectId(membershipId),
    shopId: shopObjId,
  }).lean();

  if (!membership) {
    throw new AppError('Staff member not found in this shop.', 404, 'NOT_FOUND');
  }

  const period = resolveAccountabilityPeriod(options.fromDate, options.toDate);
  const page = Number.isFinite(options.page) ? Math.max(1, Math.trunc(options.page!)) : 1;
  const limit = Number.isFinite(options.limit)
    ? Math.min(100, Math.max(1, Math.trunc(options.limit!)))
    : 20;

  const actorObjId = new mongoose.Types.ObjectId(membership.userId.toString());
  const actorKey = actorObjId.toString();

  const [user, buckets, activity] = await Promise.all([
    UserModel.findById(actorObjId, { name: 1 }).lean(),
    aggregateBucketsByActor(shopObjId, period, actorObjId),
    queryOperationalActivityPage(shopObjId, period, {
      filterActor: actorObjId,
      page,
      limit,
    }),
  ]);

  const userName = user?.name ?? 'Unknown User';
  const userMap = new Map([[actorKey, { name: userName }]]);
  const membershipMap = new Map([
    [
      actorKey,
      {
        membershipId: membership._id.toString(),
        role: membership.role as ShopRole,
        status: membership.status as MembershipStatus,
      },
    ],
  ]);

  const summary = buildRow(
    actorKey,
    buckets.get(actorKey) ?? emptyBucket(),
    userMap,
    membershipMap,
  );

  return {
    period: period.dto,
    member: {
      membershipId: membership._id.toString(),
      userId: actorKey,
      name: userName,
      role: membership.role as ShopRole,
      status: membership.status as MembershipStatus,
    },
    summary,
    activity,
    generatedAt: new Date().toISOString(),
  };
}

// --- 4. Formula-Safe UTF-8 CSV Export ---

export async function exportCashierAccountabilityCsv(
  shopId: string,
  options: { fromDate?: string; toDate?: string } = {},
): Promise<{ filename: string; csv: string }> {
  const [shop, report] = await Promise.all([
    ShopModel.findById(shopId, { name: 1 }).lean(),
    getCashierAccountabilitySummary(shopId, options),
  ]);

  const lines: string[] = [];
  const periodLabel = `${formatIsoDateToIndian(report.period.fromDate)} to ${formatIsoDateToIndian(report.period.toDate)} (Asia/Kolkata)`;

  lines.push(['Report', 'DukaanIQ Cashier Operational Summary'].map(escapeCsvTextCell).join(','));
  lines.push(['Shop Name', shop?.name ?? 'Shop'].map(escapeCsvTextCell).join(','));
  lines.push(['Period', periodLabel].map(escapeCsvTextCell).join(','));
  lines.push(
    ['Generated At (IST)', formatDateTimeIstForCsv(new Date(report.generatedAt))]
      .map(escapeCsvTextCell)
      .join(','),
  );
  lines.push(
    [
      'Attribution Basis',
      'Sales: Sale.cashierUserId | Payments: Payment.recordedByUserId | Returns: Return.processedByUserId | Refunds: Refund.processedByUserId',
    ]
      .map(escapeCsvTextCell)
      .join(','),
  );
  lines.push('');

  const headers = [
    'Cashier / Actor',
    'Role',
    'Membership Status',
    'Attribution',
    'Completed Sales',
    'Voided Sales',
    'Split Sales',
    'Gross Sales (INR)',
    'Gross Sales (Paise)',
    'Avg Transaction (INR)',
    'Collected Cash+UPI+Card (INR)',
    'Collected Cash+UPI+Card (Paise)',
    'Cash Collected (INR)',
    'UPI Collected (INR)',
    'Card Collected (INR)',
    'Credit Extended / Udhaar (INR)',
    'Pending Payments (INR)',
    'Returns Count',
    'Returns Value (INR)',
    'Refund Payouts (INR)',
    'Pending Refunds (INR)',
    'Khata Adjustments (INR)',
    'Customer Advances Created (INR)',
    'First Sale (IST)',
    'Last Sale (IST)',
  ];
  lines.push(headers.map(escapeCsvTextCell).join(','));

  for (const row of report.cashiers) {
    lines.push(
      [
        escapeCsvTextCell(row.displayName),
        escapeCsvTextCell(row.role ?? ''),
        escapeCsvTextCell(row.membershipStatus ?? ''),
        escapeCsvTextCell(row.isUnattributed ? 'UNATTRIBUTED' : 'ATTRIBUTED'),
        String(row.sales.completedSalesCount),
        String(row.sales.voidedSalesCount),
        String(row.sales.splitSalesCount),
        formatPaiseAsDecimalInr(row.sales.grossSalesMinor),
        String(row.sales.grossSalesMinor),
        row.sales.averageTransactionMinor !== null
          ? formatPaiseAsDecimalInr(row.sales.averageTransactionMinor)
          : '',
        formatPaiseAsDecimalInr(row.payments.collectedMinor),
        String(row.payments.collectedMinor),
        formatPaiseAsDecimalInr(row.payments.cashMinor),
        formatPaiseAsDecimalInr(row.payments.upiMinor),
        formatPaiseAsDecimalInr(row.payments.cardMinor),
        formatPaiseAsDecimalInr(row.payments.creditMinor),
        formatPaiseAsDecimalInr(row.payments.pendingMinor),
        String(row.returnsAndRefunds.returnsCount),
        formatPaiseAsDecimalInr(row.returnsAndRefunds.returnsValueMinor),
        formatPaiseAsDecimalInr(row.returnsAndRefunds.refundPayoutsMinor),
        formatPaiseAsDecimalInr(row.returnsAndRefunds.pendingRefundsMinor),
        formatPaiseAsDecimalInr(row.returnsAndRefunds.khataAdjustmentsMinor),
        formatPaiseAsDecimalInr(row.returnsAndRefunds.customerAdvancesMinor),
        escapeCsvTextCell(
          row.sales.firstSaleAt ? formatDateTimeIstForCsv(new Date(row.sales.firstSaleAt)) : '',
        ),
        escapeCsvTextCell(
          row.sales.lastSaleAt ? formatDateTimeIstForCsv(new Date(row.sales.lastSaleAt)) : '',
        ),
      ].join(','),
    );
  }

  lines.push(
    [
      escapeCsvTextCell('TOTAL'),
      escapeCsvTextCell(''),
      escapeCsvTextCell(''),
      escapeCsvTextCell(report.hasUnattributedActivity ? 'INCLUDES_UNATTRIBUTED' : 'ATTRIBUTED'),
      String(report.totals.sales.completedSalesCount),
      String(report.totals.sales.voidedSalesCount),
      String(report.totals.sales.splitSalesCount),
      formatPaiseAsDecimalInr(report.totals.sales.grossSalesMinor),
      String(report.totals.sales.grossSalesMinor),
      report.totals.sales.averageTransactionMinor !== null
        ? formatPaiseAsDecimalInr(report.totals.sales.averageTransactionMinor)
        : '',
      formatPaiseAsDecimalInr(report.totals.payments.collectedMinor),
      String(report.totals.payments.collectedMinor),
      formatPaiseAsDecimalInr(report.totals.payments.cashMinor),
      formatPaiseAsDecimalInr(report.totals.payments.upiMinor),
      formatPaiseAsDecimalInr(report.totals.payments.cardMinor),
      formatPaiseAsDecimalInr(report.totals.payments.creditMinor),
      formatPaiseAsDecimalInr(report.totals.payments.pendingMinor),
      String(report.totals.returnsAndRefunds.returnsCount),
      formatPaiseAsDecimalInr(report.totals.returnsAndRefunds.returnsValueMinor),
      formatPaiseAsDecimalInr(report.totals.returnsAndRefunds.refundPayoutsMinor),
      formatPaiseAsDecimalInr(report.totals.returnsAndRefunds.pendingRefundsMinor),
      formatPaiseAsDecimalInr(report.totals.returnsAndRefunds.khataAdjustmentsMinor),
      formatPaiseAsDecimalInr(report.totals.returnsAndRefunds.customerAdvancesMinor),
      escapeCsvTextCell(
        report.totals.sales.firstSaleAt
          ? formatDateTimeIstForCsv(new Date(report.totals.sales.firstSaleAt))
          : '',
      ),
      escapeCsvTextCell(
        report.totals.sales.lastSaleAt
          ? formatDateTimeIstForCsv(new Date(report.totals.sales.lastSaleAt))
          : '',
      ),
    ].join(','),
  );

  return {
    filename: `cashier-accountability-${report.period.fromDate}-to-${report.period.toDate}.csv`,
    csv: lines.join('\n'),
  };
}
