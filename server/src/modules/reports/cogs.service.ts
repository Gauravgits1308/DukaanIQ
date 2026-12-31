import mongoose from 'mongoose';
import type { CogsSummaryResponse } from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { QUANTITY_SCALE } from '../../shared/quantity.js';
import { roundDivHalfUp } from '../pos/gst.js';
import { ReturnModel } from '../pos/return.model.js';
import { SaleModel } from '../pos/sale.model.js';
import { resolveAccountabilityPeriod } from '../staff/staff-accountability.service.js';

const QTY_SCALE_BIGINT = BigInt(QUANTITY_SCALE);
const BPS_SCALE_BIGINT = 10_000n;
const ZERO_DECIMAL = mongoose.Types.Decimal128.fromString('0');
const SALE_ID_BATCH_SIZE = 500;

// Explicit allowlist of SaleModel statuses representing completed sales at checkout.
// PARTIALLY_RETURNED and RETURNED are derived from originally completed sales after returns.
const COMPLETED_SALE_STATUSES = ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED'] as const;
const COMPLETED_SALE_STATUS_SET = new Set<string>(COMPLETED_SALE_STATUSES);

interface SaleHeaderAggRow {
  _id: null;
  eligibleSaleCount: number;
  voidedSaleCount: number;
  roundOffMinor: unknown;
  grandTotalSalesMinor: unknown;
}

interface SaleLinesAggRow {
  _id: null;
  grossSalesMinor: unknown;
  taxableSalesMinor: unknown;
  totalTaxMinor: unknown;
  knownTaxableSalesMinor: unknown;
  knownSaleCogsMinor: unknown;
  unknownCostSalesMinor: unknown;
  unknownCostTaxableSalesMinor: unknown;
  knownCostLineCount: number;
  unknownCostLineCount: number;
}

interface ReturnProjectionRow {
  _id: mongoose.Types.ObjectId;
  saleId: mongoose.Types.ObjectId;
  createdAt: Date;
  items: Array<{
    saleLineId: mongoose.Types.ObjectId;
    qtyMilli: number;
    refundLineTotalMinor: number;
    refundTaxMinor: number;
    unitCostSnapshotMinor?: number;
  }>;
}

interface SaleReturnLookupRow {
  _id: mongoose.Types.ObjectId;
  status: string;
  items: Array<{
    lineId: mongoose.Types.ObjectId;
    qtyMilli: number;
    unitCostSnapshotMinor?: number;
  }>;
}

/**
 * Signed symmetric half-away-from-zero BigInt division.
 * Zero floating-point operations.
 */
export function roundDivHalfUpSigned(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new AppError('Division denominator must be positive.', 400, 'VALIDATION_ERROR');
  }
  if (numerator >= 0n) {
    return (numerator + denominator / 2n) / denominator;
  }
  return -((-numerator + denominator / 2n) / denominator);
}

/**
 * Computes exact historical COGS for a sale line in integer paise using BigInt.
 */
export function computeSaleLineCogsMinor(qtyMilli: number, unitCostSnapshotMinor: number): bigint {
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli <= 0) {
    throw new AppError(
      'Sale line qtyMilli must be a positive safe integer.',
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  if (!Number.isSafeInteger(unitCostSnapshotMinor) || unitCostSnapshotMinor < 0) {
    throw new AppError(
      'Sale line unitCostSnapshotMinor must be a non-negative safe integer.',
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  return roundDivHalfUp(BigInt(qtyMilli) * BigInt(unitCostSnapshotMinor), QTY_SCALE_BIGINT);
}

/**
 * Computes telescoping returned COGS for a single return step given prior cumulative
 * returned quantity on the same sale line.
 *
 * Invariant: Summing across any sequence of partial returns totaling originalQtyMilli
 * equals computeSaleLineCogsMinor(originalQtyMilli, unitCostSnapshotMinor) strictly
 * down to the exact last paisa.
 */
export function computeTelescopingReturnCogsMinor(input: {
  prevReturnedQtyMilli: bigint;
  returnQtyMilli: bigint;
  unitCostSnapshotMinor: bigint;
}): bigint {
  if (
    input.prevReturnedQtyMilli < 0n ||
    input.returnQtyMilli <= 0n ||
    input.unitCostSnapshotMinor < 0n
  ) {
    throw new AppError(
      'Invalid inputs for returned COGS calculation.',
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  const nextQtyMilli = input.prevReturnedQtyMilli + input.returnQtyMilli;
  const cogsAtNext = roundDivHalfUp(nextQtyMilli * input.unitCostSnapshotMinor, QTY_SCALE_BIGINT);
  const cogsAtPrev = roundDivHalfUp(
    input.prevReturnedQtyMilli * input.unitCostSnapshotMinor,
    QTY_SCALE_BIGINT,
  );
  return cogsAtNext - cogsAtPrev;
}

function isValidCostSnapshot(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function toBigIntInteger(value: unknown, label: string): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new AppError(`${label} is not a safe integer in paise.`, 500, 'INTERNAL_SERVER_ERROR');
    }
    return BigInt(value);
  }
  const str = String(value).trim();
  if (/^-?\d+$/.test(str)) {
    return BigInt(str);
  }
  // Decimal128 may serialize exact integers with trailing decimal zeros (e.g. "123.0")
  if (/^-?\d+\.0+$/.test(str)) {
    return BigInt(str.split('.')[0]!);
  }
  throw new AppError(
    `${label} could not be parsed as exact integer paise (${str}).`,
    500,
    'INTERNAL_SERVER_ERROR',
  );
}

function toSafeSignedNumber(value: bigint, label: string): number {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (value > max || value < -max) {
    throw new AppError(`${label} exceeds safe integer range.`, 500, 'INTERNAL_SERVER_ERROR');
  }
  return Number(value);
}

function toSafeNonNegativeNumber(value: bigint, label: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError(
      `${label} exceeds safe non-negative integer range.`,
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  return Number(value);
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Computes shop-scoped Historical COGS & Gross Profit report for an IST date range.
 *
 * - Read-only reporting over SaleModel and ReturnModel ONLY (never Payment/Refund/Product).
 * - Preserves integer paise via Decimal128 in MongoDB aggregations + BigInt in Node.js.
 * - Never fabricates missing historical unit costs or treats them as zero.
 * - Excludes VOIDED and unknown-status sales and their linked returns.
 */
export async function getCogsSummary(
  shopId: string,
  options: { fromDate?: string; toDate?: string } = {},
  now: Date = new Date(),
): Promise<CogsSummaryResponse> {
  if (!mongoose.Types.ObjectId.isValid(shopId)) {
    throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
  }
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const period = resolveAccountabilityPeriod(options.fromDate, options.toDate, now);
  const { startInclusive, endExclusive } = period;

  // MongoDB expression checking strict non-negative safe integer cost snapshot
  const isKnownCostExpr = {
    $and: [
      { $isNumber: '$items.unitCostSnapshotMinor' },
      { $gte: ['$items.unitCostSnapshotMinor', 0] },
      { $lte: ['$items.unitCostSnapshotMinor', Number.MAX_SAFE_INTEGER] },
      { $eq: [{ $trunc: ['$items.unitCostSnapshotMinor', 0] }, '$items.unitCostSnapshotMinor'] },
    ],
  };

  // Exact Decimal128 half-up division: trunc((qtyMilli * unitCostSnapshotMinor + 500) / 1000, 0)
  const lineCogsDecimalExpr = {
    $trunc: [
      {
        $divide: [
          {
            $add: [
              {
                $multiply: [
                  { $toDecimal: '$items.qtyMilli' },
                  { $toDecimal: '$items.unitCostSnapshotMinor' },
                ],
              },
              mongoose.Types.Decimal128.fromString('500'),
            ],
          },
          mongoose.Types.Decimal128.fromString(String(QUANTITY_SCALE)),
        ],
      },
      0,
    ],
  };

  const [headerRows, lineRows, touchedSaleIdsRaw] = await Promise.all([
    SaleModel.aggregate<SaleHeaderAggRow>([
      {
        $match: {
          shopId: shopObjId,
          completedAt: { $gte: startInclusive, $lt: endExclusive },
        },
      },
      {
        $project: {
          _id: 0,
          status: 1,
          roundOffMinor: 1,
          grandTotalMinor: 1,
        },
      },
      {
        $group: {
          _id: null,
          eligibleSaleCount: {
            $sum: { $cond: [{ $in: ['$status', COMPLETED_SALE_STATUSES] }, 1, 0] },
          },
          voidedSaleCount: {
            $sum: { $cond: [{ $eq: ['$status', 'VOIDED'] }, 1, 0] },
          },
          roundOffMinor: {
            $sum: {
              $cond: [
                { $in: ['$status', COMPLETED_SALE_STATUSES] },
                { $toDecimal: '$roundOffMinor' },
                ZERO_DECIMAL,
              ],
            },
          },
          grandTotalSalesMinor: {
            $sum: {
              $cond: [
                { $in: ['$status', COMPLETED_SALE_STATUSES] },
                { $toDecimal: '$grandTotalMinor' },
                ZERO_DECIMAL,
              ],
            },
          },
        },
      },
    ]),
    SaleModel.aggregate<SaleLinesAggRow>([
      {
        $match: {
          shopId: shopObjId,
          status: { $in: COMPLETED_SALE_STATUSES },
          completedAt: { $gte: startInclusive, $lt: endExclusive },
        },
      },
      {
        $project: {
          _id: 0,
          'items.qtyMilli': 1,
          'items.taxableMinor': 1,
          'items.cgstMinor': 1,
          'items.sgstMinor': 1,
          'items.igstMinor': 1,
          'items.lineTotalMinor': 1,
          'items.unitCostSnapshotMinor': 1,
        },
      },
      { $unwind: '$items' },
      {
        $project: {
          isKnownCost: isKnownCostExpr,
          lineTotalDec: { $toDecimal: '$items.lineTotalMinor' },
          taxableDec: { $toDecimal: '$items.taxableMinor' },
          taxDec: {
            $add: [
              { $toDecimal: '$items.cgstMinor' },
              { $toDecimal: '$items.sgstMinor' },
              { $toDecimal: '$items.igstMinor' },
            ],
          },
          lineCogsDec: {
            $cond: [isKnownCostExpr, lineCogsDecimalExpr, ZERO_DECIMAL],
          },
        },
      },
      {
        $group: {
          _id: null,
          grossSalesMinor: { $sum: '$lineTotalDec' },
          taxableSalesMinor: { $sum: '$taxableDec' },
          totalTaxMinor: { $sum: '$taxDec' },
          knownTaxableSalesMinor: {
            $sum: { $cond: ['$isKnownCost', '$taxableDec', ZERO_DECIMAL] },
          },
          knownSaleCogsMinor: {
            $sum: { $cond: ['$isKnownCost', '$lineCogsDec', ZERO_DECIMAL] },
          },
          unknownCostSalesMinor: {
            $sum: { $cond: ['$isKnownCost', ZERO_DECIMAL, '$lineTotalDec'] },
          },
          unknownCostTaxableSalesMinor: {
            $sum: { $cond: ['$isKnownCost', ZERO_DECIMAL, '$taxableDec'] },
          },
          knownCostLineCount: {
            $sum: { $cond: ['$isKnownCost', 1, 0] },
          },
          unknownCostLineCount: {
            $sum: { $cond: ['$isKnownCost', 0, 1] },
          },
        },
      },
    ]),
    ReturnModel.distinct('saleId', {
      shopId: shopObjId,
      createdAt: { $gte: startInclusive, $lt: endExclusive },
    }),
  ]);

  const header = headerRows[0];
  const lines = lineRows[0];

  const eligibleSaleCount = header?.eligibleSaleCount ?? 0;
  const voidedSaleCount = header?.voidedSaleCount ?? 0;
  const roundOffBig = toBigIntInteger(header?.roundOffMinor, 'roundOffMinor');
  const grandTotalSalesBig = toBigIntInteger(header?.grandTotalSalesMinor, 'grandTotalSalesMinor');

  const grossSalesBig = toBigIntInteger(lines?.grossSalesMinor, 'grossSalesMinor');
  const taxableSalesBig = toBigIntInteger(lines?.taxableSalesMinor, 'taxableSalesMinor');
  const totalTaxBig = toBigIntInteger(lines?.totalTaxMinor, 'totalTaxMinor');
  const knownTaxableSalesBig = toBigIntInteger(
    lines?.knownTaxableSalesMinor,
    'knownTaxableSalesMinor',
  );
  const knownSaleCogsBig = toBigIntInteger(lines?.knownSaleCogsMinor, 'knownSaleCogsMinor');
  const unknownCostSalesBig = toBigIntInteger(
    lines?.unknownCostSalesMinor,
    'unknownCostSalesMinor',
  );
  const unknownCostTaxableSalesBig = toBigIntInteger(
    lines?.unknownCostTaxableSalesMinor,
    'unknownCostTaxableSalesMinor',
  );
  const knownCostLineCount = lines?.knownCostLineCount ?? 0;
  const unknownCostLineCount = lines?.unknownCostLineCount ?? 0;

  // Return processing with exact telescoping COGS conservation across partial returns
  let eligibleReturnCount = 0;
  let returnedSalesBig = 0n;
  let returnedTaxBig = 0n;
  let returnedTaxableBig = 0n;
  let knownReturnedTaxableBig = 0n;
  let knownReturnedCogsBig = 0n;
  let unknownCostReturnedSalesBig = 0n;
  let unknownCostReturnedTaxableBig = 0n;
  let knownCostReturnLineCount = 0;
  let unknownCostReturnLineCount = 0;

  const touchedSaleIds = touchedSaleIdsRaw.filter(
    (id): id is mongoose.Types.ObjectId => id instanceof mongoose.Types.ObjectId,
  );

  for (const batchIds of chunkArray(touchedSaleIds, SALE_ID_BATCH_SIZE)) {
    const [salesDocs, returnsDocs] = await Promise.all([
      SaleModel.find({
        shopId: shopObjId,
        _id: { $in: batchIds },
      })
        .select('_id status items.lineId items.qtyMilli items.unitCostSnapshotMinor')
        .lean<SaleReturnLookupRow[]>(),
      ReturnModel.find({
        shopId: shopObjId,
        saleId: { $in: batchIds },
        createdAt: { $lt: endExclusive },
      })
        .select(
          '_id saleId createdAt items.saleLineId items.qtyMilli items.refundLineTotalMinor items.refundTaxMinor items.unitCostSnapshotMinor',
        )
        .sort({ createdAt: 1, _id: 1 })
        .lean<ReturnProjectionRow[]>(),
    ]);

    const saleMap = new Map<
      string,
      {
        status: string;
        lineMap: Map<string, { qtyMilli: number; unitCostSnapshotMinor?: number }>;
      }
    >();
    for (const s of salesDocs) {
      const lineMap = new Map<string, { qtyMilli: number; unitCostSnapshotMinor?: number }>();
      for (const l of s.items) {
        lineMap.set(l.lineId.toString(), {
          qtyMilli: l.qtyMilli,
          unitCostSnapshotMinor: l.unitCostSnapshotMinor,
        });
      }
      saleMap.set(s._id.toString(), { status: s.status, lineMap });
    }

    const cumReturnedQtyByLine = new Map<string, bigint>();

    for (const ret of returnsDocs) {
      const parentSale = saleMap.get(ret.saleId.toString());
      if (!parentSale || !COMPLETED_SALE_STATUS_SET.has(parentSale.status)) {
        continue;
      }

      const inPeriod =
        ret.createdAt.getTime() >= startInclusive.getTime() &&
        ret.createdAt.getTime() < endExclusive.getTime();
      if (inPeriod) {
        eligibleReturnCount += 1;
      }

      for (const item of ret.items) {
        const lineKey = `${ret.saleId.toString()}:${item.saleLineId.toString()}`;
        const prevQty = cumReturnedQtyByLine.get(lineKey) ?? 0n;
        const retQty = toBigIntInteger(item.qtyMilli, 'returnLine.qtyMilli');
        cumReturnedQtyByLine.set(lineKey, prevQty + retQty);

        if (!inPeriod) {
          continue;
        }

        const refundLineTotal = toBigIntInteger(
          item.refundLineTotalMinor,
          'returnLine.refundLineTotalMinor',
        );
        const refundTax = toBigIntInteger(item.refundTaxMinor, 'returnLine.refundTaxMinor');
        const returnedLineTaxable = refundLineTotal - refundTax;

        returnedSalesBig += refundLineTotal;
        returnedTaxBig += refundTax;
        returnedTaxableBig += returnedLineTaxable;

        // Authoritative historical cost snapshot comes strictly from the original SaleLine
        const originalSaleLine = parentSale.lineMap.get(item.saleLineId.toString());
        if (originalSaleLine && isValidCostSnapshot(originalSaleLine.unitCostSnapshotMinor)) {
          const lineReturnedCogs = computeTelescopingReturnCogsMinor({
            prevReturnedQtyMilli: prevQty,
            returnQtyMilli: retQty,
            unitCostSnapshotMinor: BigInt(originalSaleLine.unitCostSnapshotMinor),
          });
          knownReturnedCogsBig += lineReturnedCogs;
          knownReturnedTaxableBig += returnedLineTaxable;
          knownCostReturnLineCount += 1;
        } else {
          unknownCostReturnedSalesBig += refundLineTotal;
          unknownCostReturnedTaxableBig += returnedLineTaxable;
          unknownCostReturnLineCount += 1;
        }
      }
    }
  }

  const netSalesBig = grossSalesBig - returnedSalesBig;
  const netTaxBig = totalTaxBig - returnedTaxBig;
  const netTaxableRevenueBig = taxableSalesBig - returnedTaxableBig;
  const knownNetTaxableRevenueBig = knownTaxableSalesBig - knownReturnedTaxableBig;
  const netKnownCogsBig = knownSaleCogsBig - knownReturnedCogsBig;
  const knownGrossProfitBig = knownNetTaxableRevenueBig - netKnownCogsBig;

  const totalEligibleSaleLineCount = knownCostLineCount + unknownCostLineCount;
  const costCoverageBps =
    totalEligibleSaleLineCount === 0
      ? null
      : Number(
          roundDivHalfUp(
            BigInt(knownCostLineCount) * BPS_SCALE_BIGINT,
            BigInt(totalEligibleSaleLineCount),
          ),
        );
  const costCoveragePercent = costCoverageBps === null ? null : costCoverageBps / 100;

  const revenueCostCoveragePercent =
    taxableSalesBig === 0n
      ? null
      : Number(roundDivHalfUp(knownTaxableSalesBig * BPS_SCALE_BIGINT, taxableSalesBig)) / 100;

  const hasKnownActivity = knownCostLineCount > 0 || knownCostReturnLineCount > 0;
  const knownGrossMarginBps =
    !hasKnownActivity || knownNetTaxableRevenueBig <= 0n
      ? null
      : toSafeSignedNumber(
          roundDivHalfUpSigned(knownGrossProfitBig * BPS_SCALE_BIGINT, knownNetTaxableRevenueBig),
          'knownGrossMarginBps',
        );
  const knownGrossMarginPercent = knownGrossMarginBps === null ? null : knownGrossMarginBps / 100;

  const hasUnknownCosts = unknownCostLineCount > 0 || unknownCostReturnLineCount > 0;

  return {
    shopId,
    period: period.dto,
    costBasis: 'SALE_TIME_PURCHASE_PRICE_SNAPSHOT',
    revenueBasis: 'TAX_EXCLUSIVE',
    hasUnknownCosts,
    eligibleSaleCount,
    voidedSaleCount,
    eligibleReturnCount,
    revenue: {
      grossSalesMinor: toSafeNonNegativeNumber(grossSalesBig, 'grossSalesMinor'),
      returnedSalesMinor: toSafeNonNegativeNumber(returnedSalesBig, 'returnedSalesMinor'),
      netSalesMinor: toSafeSignedNumber(netSalesBig, 'netSalesMinor'),
      taxableSalesMinor: toSafeNonNegativeNumber(taxableSalesBig, 'taxableSalesMinor'),
      returnedTaxableMinor: toSafeSignedNumber(returnedTaxableBig, 'returnedTaxableMinor'),
      netTaxableRevenueMinor: toSafeSignedNumber(netTaxableRevenueBig, 'netTaxableRevenueMinor'),
      totalTaxMinor: toSafeNonNegativeNumber(totalTaxBig, 'totalTaxMinor'),
      returnedTaxMinor: toSafeNonNegativeNumber(returnedTaxBig, 'returnedTaxMinor'),
      netTaxMinor: toSafeSignedNumber(netTaxBig, 'netTaxMinor'),
      roundOffMinor: toSafeSignedNumber(roundOffBig, 'roundOffMinor'),
      grandTotalSalesMinor: toSafeNonNegativeNumber(grandTotalSalesBig, 'grandTotalSalesMinor'),
      knownTaxableSalesMinor: toSafeNonNegativeNumber(
        knownTaxableSalesBig,
        'knownTaxableSalesMinor',
      ),
      knownReturnedTaxableMinor: toSafeSignedNumber(
        knownReturnedTaxableBig,
        'knownReturnedTaxableMinor',
      ),
      knownNetTaxableRevenueMinor: toSafeSignedNumber(
        knownNetTaxableRevenueBig,
        'knownNetTaxableRevenueMinor',
      ),
    },
    costs: {
      knownSaleCogsMinor: toSafeNonNegativeNumber(knownSaleCogsBig, 'knownSaleCogsMinor'),
      knownReturnedCogsMinor: toSafeNonNegativeNumber(
        knownReturnedCogsBig,
        'knownReturnedCogsMinor',
      ),
      netKnownCogsMinor: toSafeSignedNumber(netKnownCogsBig, 'netKnownCogsMinor'),
      unknownCostSalesMinor: toSafeNonNegativeNumber(unknownCostSalesBig, 'unknownCostSalesMinor'),
      unknownCostTaxableSalesMinor: toSafeNonNegativeNumber(
        unknownCostTaxableSalesBig,
        'unknownCostTaxableSalesMinor',
      ),
      unknownCostReturnedSalesMinor: toSafeNonNegativeNumber(
        unknownCostReturnedSalesBig,
        'unknownCostReturnedSalesMinor',
      ),
      unknownCostReturnedTaxableMinor: toSafeSignedNumber(
        unknownCostReturnedTaxableBig,
        'unknownCostReturnedTaxableMinor',
      ),
      knownCostLineCount,
      unknownCostLineCount,
      knownCostReturnLineCount,
      unknownCostReturnLineCount,
      totalEligibleSaleLineCount,
      costCoverageBps,
      costCoveragePercent,
      revenueCostCoveragePercent,
    },
    profit: {
      knownGrossProfitMinor: toSafeSignedNumber(knownGrossProfitBig, 'knownGrossProfitMinor'),
      knownGrossMarginBps,
      knownGrossMarginPercent,
    },
  };
}
