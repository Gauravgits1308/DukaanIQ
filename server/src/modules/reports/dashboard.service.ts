import mongoose from 'mongoose';
import {
  dashboardCashierResponseSchema,
  type DashboardAlertItemDto,
  type DashboardCashierResponse,
  type DashboardFullResponse,
  type DashboardPreset,
  type DashboardResponse,
  type MetricComparisonDto,
  type ShopRole,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { getCustomerInsights, getCustomerOverview } from '../customers/customers-aging.service.js';
import { CustomerModel } from '../customers/customer.model.js';
import { getInventoryOverview } from '../inventory/inventory.service.js';
import { InventoryBalanceModel } from '../inventory/inventoryBalance.model.js';
import { ProductModel } from '../inventory/product.model.js';
import { PaymentModel } from '../pos/payment.model.js';
import { ReturnModel } from '../pos/return.model.js';
import { SaleModel } from '../pos/sale.model.js';
import { GoodsReceiptModel } from '../purchases/goodsReceipt.model.js';
import { PurchaseInvoiceModel } from '../purchases/purchaseInvoice.model.js';
import { getPurchasesOverview } from '../purchases/purchases.service.js';
import { roleHasPermission } from '../rbac/permissions.js';
import { ShopModel } from '../shops/shop.model.js';
import {
  getCashierAccountabilitySummary,
  resolveAccountabilityPeriod,
  type ResolvedPeriod,
} from '../staff/staff-accountability.service.js';
import { getCogsSummary, roundDivHalfUpSigned } from './cogs.service.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const BPS_SCALE_BIGINT = 10_000n;
const ZERO_DECIMAL = mongoose.Types.Decimal128.fromString('0');
const COMPLETED_SALE_STATUSES = ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED'] as const;
const SETTLED_PAYMENT_STATUSES = [
  'SUCCEEDED',
  'RECORDED_MANUAL',
  'RECORDED_CREDIT',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;

const VALID_PRESETS = new Set<DashboardPreset>([
  'today',
  'yesterday',
  'last7',
  'last30',
  'thisMonth',
  'previousMonth',
  'custom',
]);

function getTodayIstDateOnly(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function shiftIsoDateOnly(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + deltaDays)).toISOString().slice(0, 10);
}

function daysInUtcMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

function formatDateUtc(year: number, monthIndex0: number, day: number): string {
  return new Date(Date.UTC(year, monthIndex0, day)).toISOString().slice(0, 10);
}

function enumerateDatesInclusive(fromDate: string, toDate: string): string[] {
  const dates: string[] = [];
  let cursor = fromDate;
  while (cursor <= toDate) {
    dates.push(cursor);
    cursor = shiftIsoDateOnly(cursor, 1);
  }
  return dates;
}

function toBigIntInteger(value: unknown, label: string): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new AppError(`${label} is not a safe integer.`, 500, 'INTERNAL_SERVER_ERROR');
    }
    return BigInt(value);
  }
  const str = String(value).trim();
  if (/^-?\d+$/.test(str)) return BigInt(str);
  if (/^-?\d+\.0+$/.test(str)) return BigInt(str.split('.')[0]!);
  throw new AppError(
    `${label} could not be parsed as integer (${str}).`,
    500,
    'INTERNAL_SERVER_ERROR',
  );
}

function toSafeSignedInt(value: bigint, label: string): number {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (value > max || value < -max) {
    throw new AppError(`${label} exceeds safe integer range.`, 500, 'INTERNAL_SERVER_ERROR');
  }
  return Number(value);
}

function toSafeNonNegativeInt(value: bigint, label: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError(
      `${label} exceeds safe non-negative integer range.`,
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  return Number(value);
}

export function buildMetricComparison(current: bigint, previous: bigint): MetricComparisonDto {
  const diff = current - previous;
  let percentDiff: number | null = null;
  if (previous !== 0n) {
    const absPrev = previous < 0n ? -previous : previous;
    const bps = roundDivHalfUpSigned(diff * BPS_SCALE_BIGINT, absPrev);
    percentDiff = toSafeSignedInt(bps, 'comparison.percentDiffBps') / 100;
  }
  return {
    current: toSafeSignedInt(current, 'comparison.current'),
    previous: toSafeSignedInt(previous, 'comparison.previous'),
    absoluteDiff: toSafeSignedInt(diff, 'comparison.absoluteDiff'),
    percentDiff,
  };
}

export interface ResolvedDashboardPeriods {
  preset: DashboardPreset;
  current: ResolvedPeriod;
  previous: ResolvedPeriod;
}

/**
 * Resolves current and previous comparison periods strictly in Asia/Kolkata.
 *
 * - today -> yesterday
 * - yesterday -> day before yesterday
 * - last7 -> preceding 7 days
 * - last30 -> preceding 30 days
 * - thisMonth -> same elapsed days of previous calendar month (capped to prev month length)
 * - previousMonth -> full calendar month preceding previousMonth
 * - custom -> immediately preceding equal-length window
 */
export function resolveDashboardPeriods(
  options: { preset?: string; fromDate?: string; toDate?: string } = {},
  now: Date = new Date(),
): ResolvedDashboardPeriods {
  const todayIst = getTodayIstDateOnly(now);
  const hasExplicitDates = Boolean(options.fromDate?.trim() || options.toDate?.trim());

  let preset: DashboardPreset;
  if (options.preset && options.preset.trim()) {
    const candidate = options.preset.trim() as DashboardPreset;
    if (!VALID_PRESETS.has(candidate)) {
      throw new AppError(`Invalid dashboard preset "${candidate}".`, 400, 'VALIDATION_ERROR');
    }
    preset = candidate;
  } else {
    preset = hasExplicitDates ? 'custom' : 'last7';
  }

  let fromDate: string;
  let toDate: string;
  let prevFromDate: string;
  let prevToDate: string;

  if (preset === 'today') {
    fromDate = todayIst;
    toDate = todayIst;
    prevFromDate = shiftIsoDateOnly(todayIst, -1);
    prevToDate = prevFromDate;
  } else if (preset === 'yesterday') {
    fromDate = shiftIsoDateOnly(todayIst, -1);
    toDate = fromDate;
    prevFromDate = shiftIsoDateOnly(fromDate, -1);
    prevToDate = prevFromDate;
  } else if (preset === 'last7') {
    toDate = todayIst;
    fromDate = shiftIsoDateOnly(todayIst, -6);
    prevToDate = shiftIsoDateOnly(fromDate, -1);
    prevFromDate = shiftIsoDateOnly(prevToDate, -6);
  } else if (preset === 'last30') {
    toDate = todayIst;
    fromDate = shiftIsoDateOnly(todayIst, -29);
    prevToDate = shiftIsoDateOnly(fromDate, -1);
    prevFromDate = shiftIsoDateOnly(prevToDate, -29);
  } else if (preset === 'thisMonth') {
    const [y, m, d] = todayIst.split('-').map(Number);
    fromDate = formatDateUtc(y!, m! - 1, 1);
    toDate = todayIst;
    const prevMonthYear = m! === 1 ? y! - 1 : y!;
    const prevMonthIdx = m! === 1 ? 11 : m! - 2;
    const prevMonthDays = daysInUtcMonth(prevMonthYear, prevMonthIdx);
    prevFromDate = formatDateUtc(prevMonthYear, prevMonthIdx, 1);
    prevToDate = formatDateUtc(prevMonthYear, prevMonthIdx, Math.min(d!, prevMonthDays));
  } else if (preset === 'previousMonth') {
    const [y, m] = todayIst.split('-').map(Number);
    const pmYear = m! === 1 ? y! - 1 : y!;
    const pmIdx = m! === 1 ? 11 : m! - 2;
    fromDate = formatDateUtc(pmYear, pmIdx, 1);
    toDate = formatDateUtc(pmYear, pmIdx, daysInUtcMonth(pmYear, pmIdx));
    const ppmYear = pmIdx === 0 ? pmYear - 1 : pmYear;
    const ppmIdx = pmIdx === 0 ? 11 : pmIdx - 1;
    prevFromDate = formatDateUtc(ppmYear, ppmIdx, 1);
    prevToDate = formatDateUtc(ppmYear, ppmIdx, daysInUtcMonth(ppmYear, ppmIdx));
  } else {
    const currentValidated = resolveAccountabilityPeriod(options.fromDate, options.toDate, now);
    fromDate = currentValidated.dto.fromDate;
    toDate = currentValidated.dto.toDate;
    const spanDays = Math.round(
      (currentValidated.endExclusive.getTime() - currentValidated.startInclusive.getTime()) /
        DAY_MS,
    );
    prevToDate = shiftIsoDateOnly(fromDate, -1);
    prevFromDate = shiftIsoDateOnly(prevToDate, -(spanDays - 1));
  }

  return {
    preset,
    current: resolveAccountabilityPeriod(fromDate, toDate, now),
    previous: resolveAccountabilityPeriod(prevFromDate, prevToDate, now),
  };
}

async function aggregateDailySalesTrend(
  shopObjId: mongoose.Types.ObjectId,
  period: ResolvedPeriod,
) {
  const [salesRows, returnRows] = await Promise.all([
    SaleModel.aggregate<{
      _id: string;
      grossSalesMinor: unknown;
      completedSalesCount: number;
    }>([
      {
        $match: {
          shopId: shopObjId,
          status: { $in: COMPLETED_SALE_STATUSES },
          completedAt: { $gte: period.startInclusive, $lt: period.endExclusive },
        },
      },
      { $unwind: '$items' },
      {
        $group: {
          _id: {
            day: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: '$completedAt',
                timezone: 'Asia/Kolkata',
              },
            },
            saleId: '$_id',
          },
          lineSum: { $sum: { $toDecimal: '$items.lineTotalMinor' } },
        },
      },
      {
        $group: {
          _id: '$_id.day',
          grossSalesMinor: { $sum: '$lineSum' },
          completedSalesCount: { $sum: 1 },
        },
      },
    ]),
    ReturnModel.aggregate<{ _id: string; returnedSalesMinor: unknown }>([
      {
        $match: {
          shopId: shopObjId,
          createdAt: { $gte: period.startInclusive, $lt: period.endExclusive },
        },
      },
      {
        $lookup: {
          from: 'sales',
          let: { sid: '$saleId' },
          pipeline: [
            {
              $match: {
                $expr: { $and: [{ $eq: ['$_id', '$$sid'] }, { $eq: ['$shopId', shopObjId] }] },
              },
            },
            { $project: { _id: 0, status: 1 } },
          ],
          as: 'parentSale',
        },
      },
      { $unwind: '$parentSale' },
      { $match: { 'parentSale.status': { $in: COMPLETED_SALE_STATUSES } } },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt',
              timezone: 'Asia/Kolkata',
            },
          },
          returnedSalesMinor: { $sum: { $toDecimal: '$totalRefundMinor' } },
        },
      },
    ]),
  ]);

  const saleMap = new Map(salesRows.map((r) => [r._id, r]));
  const retMap = new Map(returnRows.map((r) => [r._id, r]));

  return enumerateDatesInclusive(period.dto.fromDate, period.dto.toDate).map((date) => {
    const s = saleMap.get(date);
    const r = retMap.get(date);
    const grossBig = toBigIntInteger(s?.grossSalesMinor, 'daily.grossSalesMinor');
    const retBig = toBigIntInteger(r?.returnedSalesMinor, 'daily.returnedSalesMinor');
    return {
      date,
      grossSalesMinor: toSafeNonNegativeInt(grossBig, 'daily.grossSalesMinor'),
      returnedSalesMinor: toSafeNonNegativeInt(retBig, 'daily.returnedSalesMinor'),
      netSalesMinor: toSafeSignedInt(grossBig - retBig, 'daily.netSalesMinor'),
      completedSalesCount: s?.completedSalesCount ?? 0,
    };
  });
}

async function aggregatePeriodPurchases(
  shopObjId: mongoose.Types.ObjectId,
  period: ResolvedPeriod,
) {
  const rows = await PurchaseInvoiceModel.aggregate<{
    _id: string;
    totalPurchasesMinor: unknown;
    invoiceCount: number;
  }>([
    {
      $match: {
        shopId: shopObjId,
        status: 'POSTED',
        invoiceDate: { $gte: period.dto.fromDate, $lte: period.dto.toDate },
      },
    },
    {
      $group: {
        _id: '$invoiceDate',
        totalPurchasesMinor: { $sum: { $toDecimal: '$grandTotalMinor' } },
        invoiceCount: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  let totalBig = 0n;
  let totalCount = 0;
  const dailyTrend = rows.map((row) => {
    const amt = toBigIntInteger(row.totalPurchasesMinor, 'purchases.dailyTotal');
    totalBig += amt;
    totalCount += row.invoiceCount;
    return {
      date: row._id,
      totalPurchasesMinor: toSafeNonNegativeInt(amt, 'purchases.dailyTotal'),
      invoiceCount: row.invoiceCount,
    };
  });

  return {
    periodPurchasesMinor: toSafeNonNegativeInt(totalBig, 'purchases.periodPurchasesMinor'),
    periodInvoiceCount: totalCount,
    dailyTrend,
  };
}

async function aggregateGrnExpiryHints(
  shopObjId: mongoose.Types.ObjectId,
  todayIst: string,
  leadDays: number,
) {
  const soonCutoff = shiftIsoDateOnly(todayIst, leadDays);
  const rows = await GoodsReceiptModel.aggregate<{
    grnId: mongoose.Types.ObjectId;
    grnNumber: string;
    receivedDate: string;
    productId: mongoose.Types.ObjectId;
    productName: string;
    sku: string;
    batchNo: string | null;
    expiryDate: string;
    acceptedQtyMilli: number;
  }>([
    {
      $match: {
        shopId: shopObjId,
        'items.expiryDate': { $type: 'string', $lte: soonCutoff },
      },
    },
    { $unwind: '$items' },
    {
      $match: {
        'items.expiryDate': { $type: 'string', $lte: soonCutoff },
      },
    },
    {
      $project: {
        _id: 0,
        grnId: '$_id',
        grnNumber: 1,
        receivedDate: 1,
        productId: '$items.productId',
        productName: '$items.productName',
        sku: '$items.sku',
        batchNo: '$items.batchNo',
        expiryDate: '$items.expiryDate',
        acceptedQtyMilli: '$items.acceptedQtyMilli',
      },
    },
    { $sort: { expiryDate: 1, grnNumber: 1 } },
  ]);

  let expiredHintCount = 0;
  let expiringSoonHintCount = 0;
  for (const row of rows) {
    if (row.expiryDate < todayIst) {
      expiredHintCount += 1;
    } else {
      expiringSoonHintCount += 1;
    }
  }

  return {
    label: 'Recorded GRN expiry hints (not verified shelf-stock expiry)' as const,
    leadDays,
    expiredHintCount,
    expiringSoonHintCount,
    hints: rows.slice(0, 10).map((r) => ({
      grnId: r.grnId.toString(),
      grnNumber: r.grnNumber,
      productId: r.productId.toString(),
      productName: r.productName,
      sku: r.sku,
      batchNo: r.batchNo ?? null,
      expiryDate: r.expiryDate,
      receivedDate: r.receivedDate,
      acceptedQtyMilli: r.acceptedQtyMilli,
      isExpired: r.expiryDate < todayIst,
    })),
  };
}

async function buildCashierLimitedDashboard(
  shopId: string,
  shopObjId: mongoose.Types.ObjectId,
  actorUserId: string,
  periods: ResolvedDashboardPeriods,
): Promise<DashboardCashierResponse> {
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);

  const [ownSalesRows, ownPayRows, products, balances] = await Promise.all([
    SaleModel.aggregate<{
      _id: null;
      completedSalesCount: number;
      grossSalesMinor: unknown;
    }>([
      {
        $match: {
          shopId: shopObjId,
          cashierUserId: actorObjId,
          status: { $in: COMPLETED_SALE_STATUSES },
          completedAt: { $gte: periods.current.startInclusive, $lt: periods.current.endExclusive },
        },
      },
      {
        $group: {
          _id: null,
          completedSalesCount: { $sum: 1 },
          grossSalesMinor: { $sum: { $toDecimal: '$grandTotalMinor' } },
        },
      },
    ]),
    PaymentModel.aggregate<{
      _id: null;
      collectedMinor: unknown;
      creditMinor: unknown;
      pendingMinor: unknown;
    }>([
      {
        $match: {
          shopId: shopObjId,
          recordedByUserId: actorObjId,
          paidAt: { $gte: periods.current.startInclusive, $lt: periods.current.endExclusive },
          status: { $nin: ['FAILED', 'CANCELLED'] },
        },
      },
      {
        $group: {
          _id: null,
          collectedMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ['$status', SETTLED_PAYMENT_STATUSES] },
                    { $in: ['$method', ['CASH', 'UPI', 'CARD']] },
                  ],
                },
                { $toDecimal: '$amountMinor' },
                ZERO_DECIMAL,
              ],
            },
          },
          creditMinor: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ['$status', SETTLED_PAYMENT_STATUSES] },
                    { $eq: ['$method', 'CREDIT'] },
                  ],
                },
                { $toDecimal: '$amountMinor' },
                ZERO_DECIMAL,
              ],
            },
          },
          pendingMinor: {
            $sum: {
              $cond: [
                { $in: ['$status', ['PENDING', 'INITIATED']] },
                { $toDecimal: '$amountMinor' },
                ZERO_DECIMAL,
              ],
            },
          },
        },
      },
    ]),
    ProductModel.find({ shopId: shopObjId, isArchived: false, isActive: true })
      .select('_id minStockThresholdMilli')
      .lean(),
    InventoryBalanceModel.find({ shopId: shopObjId, variantId: null })
      .select('productId quantityMilli')
      .lean(),
  ]);

  const balMap = new Map(balances.map((b) => [b.productId.toString(), b.quantityMilli]));
  let lowStockCount = 0;
  let outOfStockCount = 0;
  for (const p of products) {
    const qty = balMap.get(p._id.toString()) ?? 0;
    if (qty === 0) outOfStockCount += 1;
    else if (p.minStockThresholdMilli > 0 && qty <= p.minStockThresholdMilli) lowStockCount += 1;
  }

  const alerts: DashboardCashierResponse['alerts'] = [];
  if (outOfStockCount > 0) {
    alerts.push({
      code: 'OUT_OF_STOCK',
      severity: 'CRITICAL',
      title: 'Out-of-stock active products',
      count: outOfStockCount,
    });
  }
  if (lowStockCount > 0) {
    alerts.push({
      code: 'LOW_STOCK',
      severity: 'WARNING',
      title: 'Low-stock active products',
      count: lowStockCount,
    });
  }

  const ownSales = ownSalesRows[0];
  const ownPay = ownPayRows[0];

  // Enforce strict runtime Zod validation so no unexpected/sensitive field can ever leak to Cashiers.
  return dashboardCashierResponseSchema.parse({
    shopId,
    accessTier: 'CASHIER_LIMITED',
    preset: periods.preset,
    period: periods.current.dto,
    generatedAt: new Date().toISOString(),
    ownSales: {
      completedSalesCount: ownSales?.completedSalesCount ?? 0,
      grossSalesMinor: toSafeNonNegativeInt(
        toBigIntInteger(ownSales?.grossSalesMinor, 'ownSales.grossSalesMinor'),
        'ownSales.grossSalesMinor',
      ),
      collectedMinor: toSafeNonNegativeInt(
        toBigIntInteger(ownPay?.collectedMinor, 'ownSales.collectedMinor'),
        'ownSales.collectedMinor',
      ),
      creditMinor: toSafeNonNegativeInt(
        toBigIntInteger(ownPay?.creditMinor, 'ownSales.creditMinor'),
        'ownSales.creditMinor',
      ),
      pendingMinor: toSafeNonNegativeInt(
        toBigIntInteger(ownPay?.pendingMinor, 'ownSales.pendingMinor'),
        'ownSales.pendingMinor',
      ),
    },
    inventoryStatus: {
      totalActiveProducts: products.length,
      lowStockCount,
      outOfStockCount,
    },
    alerts,
  });
}

/**
 * Unified shop-scoped Real Business Intelligence Dashboard backend.
 *
 * - Strictly read-only; reuses existing COGS, Inventory, Purchases, Customers/Khata,
 *   and Cashier Accountability services verbatim without duplicating financial math.
 * - Role-aware backend shaping: CASHIER receives only own-sales & non-cost stock alerts
 *   with zero COGS, profit, wholesale cost, purchase, Khata, or staff accountability fields.
 */
export async function getDashboardOverview(
  shopId: string,
  actorUserId: string,
  actorRole: ShopRole,
  options: { preset?: string; fromDate?: string; toDate?: string } = {},
  now: Date = new Date(),
): Promise<DashboardResponse> {
  if (!mongoose.Types.ObjectId.isValid(shopId)) {
    throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
  }
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const periods = resolveDashboardPeriods(options, now);

  if (!roleHasPermission(actorRole, 'reports.read')) {
    return buildCashierLimitedDashboard(shopId, shopObjId, actorUserId, periods);
  }

  const todayIst = getTodayIstDateOnly(now);
  const shopDoc = await ShopModel.findById(shopObjId).select('inventorySettings').lean();
  const leadDays = shopDoc?.inventorySettings?.expiryHintLeadDays ?? 30;

  const [
    cogsCurrent,
    cogsPrevious,
    accCurrent,
    accPrevious,
    dailySalesTrend,
    inventory,
    totalActiveProducts,
    purchasesOverview,
    exactOverdueInvoiceCount,
    periodPurchases,
    customerOverview,
    customerInsights,
    newCustomersInPeriod,
    expiryHints,
  ] = await Promise.all([
    getCogsSummary(
      shopId,
      { fromDate: periods.current.dto.fromDate, toDate: periods.current.dto.toDate },
      now,
    ),
    getCogsSummary(
      shopId,
      { fromDate: periods.previous.dto.fromDate, toDate: periods.previous.dto.toDate },
      now,
    ),
    getCashierAccountabilitySummary(shopId, {
      fromDate: periods.current.dto.fromDate,
      toDate: periods.current.dto.toDate,
    }),
    getCashierAccountabilitySummary(shopId, {
      fromDate: periods.previous.dto.fromDate,
      toDate: periods.previous.dto.toDate,
    }),
    aggregateDailySalesTrend(shopObjId, periods.current),
    getInventoryOverview(shopId),
    // Exact active non-archived count matching CASHIER_LIMITED semantics without altering getInventoryOverview.
    ProductModel.countDocuments({ shopId: shopObjId, isArchived: false, isActive: true }),
    getPurchasesOverview(shopId),
    // Exact DB-level overdue invoice count (never capped by getPurchasesOverview's 10-row openInvoices preview).
    PurchaseInvoiceModel.countDocuments({
      shopId: shopObjId,
      status: 'POSTED',
      outstandingMinor: { $gt: 0 },
      dueDate: { $lt: todayIst },
    }),
    aggregatePeriodPurchases(shopObjId, periods.current),
    getCustomerOverview(shopId, actorUserId, { asOfDate: todayIst }),
    getCustomerInsights(shopId, actorUserId, { asOfDate: todayIst, limit: 10 }),
    CustomerModel.countDocuments({
      shopId: shopObjId,
      createdAt: { $gte: periods.current.startInclusive, $lt: periods.current.endExclusive },
    }),
    aggregateGrnExpiryHints(shopObjId, todayIst, leadDays),
  ]);

  const alerts: DashboardAlertItemDto[] = [];
  if (inventory.outOfStockCount > 0) {
    alerts.push({
      code: 'OUT_OF_STOCK',
      severity: 'CRITICAL',
      title: 'Out-of-stock active products',
      count: inventory.outOfStockCount,
    });
  }
  if (inventory.lowStockCount > 0) {
    alerts.push({
      code: 'LOW_STOCK',
      severity: 'WARNING',
      title: 'Low-stock active products',
      count: inventory.lowStockCount,
    });
  }
  if (expiryHints.expiredHintCount + expiryHints.expiringSoonHintCount > 0) {
    alerts.push({
      code: 'GRN_EXPIRY_HINT',
      severity: expiryHints.expiredHintCount > 0 ? 'CRITICAL' : 'WARNING',
      title: 'Recorded GRN expiry hints',
      count: expiryHints.expiredHintCount + expiryHints.expiringSoonHintCount,
    });
  }
  if (customerOverview.totalOverdueMinor > 0) {
    alerts.push({
      code: 'OVERDUE_RECEIVABLES',
      severity: 'CRITICAL',
      title: 'Overdue customer Khata receivables',
      count: customerOverview.customersWithOverdueCount,
      amountMinor: customerOverview.totalOverdueMinor,
    });
  }
  if (exactOverdueInvoiceCount > 0) {
    alerts.push({
      code: 'OVERDUE_SUPPLIER_INVOICES',
      severity: 'WARNING',
      title: 'Overdue supplier invoices',
      count: exactOverdueInvoiceCount,
    });
  }
  if (cogsCurrent.hasUnknownCosts) {
    alerts.push({
      code: 'UNKNOWN_COGS_COVERAGE',
      severity: 'INFO',
      title: 'Historical sales lines missing cost snapshots',
      count: cogsCurrent.costs.unknownCostLineCount,
      amountMinor: cogsCurrent.costs.unknownCostSalesMinor,
    });
  }

  const response: DashboardFullResponse = {
    shopId,
    accessTier: 'FULL',
    preset: periods.preset,
    period: periods.current.dto,
    generatedAt: now.toISOString(),
    sales: {
      grossSalesMinor: cogsCurrent.revenue.grossSalesMinor,
      returnedSalesMinor: cogsCurrent.revenue.returnedSalesMinor,
      netSalesMinor: cogsCurrent.revenue.netSalesMinor,
      grandTotalSalesMinor: cogsCurrent.revenue.grandTotalSalesMinor,
      roundOffMinor: cogsCurrent.revenue.roundOffMinor,
      completedSalesCount: accCurrent.totals.sales.completedSalesCount,
      voidedSalesCount: accCurrent.totals.sales.voidedSalesCount,
      averageTransactionMinor: accCurrent.totals.sales.averageTransactionMinor,
      collectedMinor: accCurrent.totals.payments.collectedMinor,
      cashMinor: accCurrent.totals.payments.cashMinor,
      upiMinor: accCurrent.totals.payments.upiMinor,
      cardMinor: accCurrent.totals.payments.cardMinor,
      creditMinor: accCurrent.totals.payments.creditMinor,
      pendingMinor: accCurrent.totals.payments.pendingMinor,
      refundPayoutsMinor: accCurrent.totals.returnsAndRefunds.refundPayoutsMinor,
      khataAdjustmentsMinor: accCurrent.totals.returnsAndRefunds.khataAdjustmentsMinor,
      customerAdvancesMinor: accCurrent.totals.returnsAndRefunds.customerAdvancesMinor,
      previousPeriod: periods.previous.dto,
      previousPeriodComparison: {
        grossSalesMinor: buildMetricComparison(
          BigInt(cogsCurrent.revenue.grossSalesMinor),
          BigInt(cogsPrevious.revenue.grossSalesMinor),
        ),
        netSalesMinor: buildMetricComparison(
          BigInt(cogsCurrent.revenue.netSalesMinor),
          BigInt(cogsPrevious.revenue.netSalesMinor),
        ),
        completedSalesCount: buildMetricComparison(
          BigInt(accCurrent.totals.sales.completedSalesCount),
          BigInt(accPrevious.totals.sales.completedSalesCount),
        ),
        collectedMinor: buildMetricComparison(
          BigInt(accCurrent.totals.payments.collectedMinor),
          BigInt(accPrevious.totals.payments.collectedMinor),
        ),
        creditMinor: buildMetricComparison(
          BigInt(accCurrent.totals.payments.creditMinor),
          BigInt(accPrevious.totals.payments.creditMinor),
        ),
      },
      dailyTrend: dailySalesTrend,
    },
    profitability: {
      costBasis: cogsCurrent.costBasis,
      revenueBasis: cogsCurrent.revenueBasis,
      taxableSalesMinor: cogsCurrent.revenue.taxableSalesMinor,
      returnedTaxableMinor: cogsCurrent.revenue.returnedTaxableMinor,
      netTaxableRevenueMinor: cogsCurrent.revenue.netTaxableRevenueMinor,
      knownNetTaxableRevenueMinor: cogsCurrent.revenue.knownNetTaxableRevenueMinor,
      netKnownCogsMinor: cogsCurrent.costs.netKnownCogsMinor,
      knownGrossProfitMinor: cogsCurrent.profit.knownGrossProfitMinor,
      knownGrossMarginBps: cogsCurrent.profit.knownGrossMarginBps,
      knownGrossMarginPercent: cogsCurrent.profit.knownGrossMarginPercent,
      costCoverageBps: cogsCurrent.costs.costCoverageBps,
      costCoveragePercent: cogsCurrent.costs.costCoveragePercent,
      revenueCostCoveragePercent: cogsCurrent.costs.revenueCostCoveragePercent,
      unknownCostSalesMinor: cogsCurrent.costs.unknownCostSalesMinor,
      unknownCostLineCount: cogsCurrent.costs.unknownCostLineCount,
      totalEligibleSaleLineCount: cogsCurrent.costs.totalEligibleSaleLineCount,
      hasUnknownCosts: cogsCurrent.hasUnknownCosts,
    },
    inventory: {
      totalActiveProducts,
      totalStockUnits: inventory.totalStockUnits,
      lowStockCount: inventory.lowStockCount,
      outOfStockCount: inventory.outOfStockCount,
      valuationLabel: 'Current Product Purchase-Price Valuation',
      totalCostValueMinor: inventory.totalCostValueMinor,
      totalRetailValueMinor: inventory.totalRetailValueMinor,
      categoryDistribution: inventory.categoryDistribution,
      lowStockPreview: inventory.lowStockItems.map((i) => ({
        productId: i.productId,
        name: i.name,
        sku: i.sku,
        currentStock: i.currentStock,
        minStockThreshold: i.minStockThreshold,
        status: i.status,
      })),
    },
    expiryHints,
    purchases: {
      financialYear: purchasesOverview.financialYear,
      fyTotalPurchasesMinor: purchasesOverview.totalPurchasesMinor,
      periodPurchasesMinor: periodPurchases.periodPurchasesMinor,
      periodInvoiceCount: periodPurchases.periodInvoiceCount,
      outstandingDuesMinor: purchasesOverview.outstandingDuesMinor,
      pendingPoCount: purchasesOverview.pendingPoCount,
      awaitingDeliveryCount: purchasesOverview.awaitingDeliveryCount,
      overdueInvoiceCount: exactOverdueInvoiceCount,
      topSuppliers: purchasesOverview.topSuppliers,
      dailyTrend: periodPurchases.dailyTrend,
    },
    customers: {
      totalCustomers: customerOverview.totalCustomers,
      activeCustomers: customerOverview.activeCustomers,
      creditEnabledCustomers: customerOverview.creditEnabledCustomersCount,
      newCustomersInPeriod,
      grossOutstandingReceivablesMinor: customerOverview.totalGrossOutstandingMinor,
      overdueReceivablesMinor: customerOverview.totalOverdueMinor,
      customersWithDuesCount: customerOverview.customersWithDuesCount,
      customersWithOverdueCount: customerOverview.customersWithOverdueCount,
      totalUnallocatedAdvanceMinor: customerOverview.totalUnallocatedAdvanceMinor,
      agingBuckets: {
        currentMinor: customerOverview.buckets.notDueMinor,
        days1to30Minor: customerOverview.buckets.days1To30Minor,
        days31to60Minor: customerOverview.buckets.days31To60Minor,
        days61to90Minor: customerOverview.buckets.days61To90Minor,
        days90PlusMinor: customerOverview.buckets.days90PlusMinor,
      },
      insightsPreview: customerInsights.items.slice(0, 5).map((item) => ({
        type: item.type,
        severity: item.severity,
        customerId: item.customerId,
        customerName: item.customerName,
        amountMinor: item.amountMinor,
        summary: item.explanation,
      })),
    },
    staff: {
      hasUnattributedActivity: accCurrent.hasUnattributedActivity,
      activeActorsCount: accCurrent.cashiers.length,
      topActorsPreview: accCurrent.cashiers.slice(0, 5).map((c) => ({
        userId: c.userId,
        displayName: c.displayName,
        role: c.role,
        completedSalesCount: c.sales.completedSalesCount,
        grossSalesMinor: c.sales.grossSalesMinor,
        collectedMinor: c.payments.collectedMinor,
        creditMinor: c.payments.creditMinor,
        isUnattributed: c.isUnattributed,
      })),
    },
    alerts,
  };

  return response;
}
