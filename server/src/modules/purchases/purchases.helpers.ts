import crypto from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import type {
  GoodsReceiptDto,
  GstSlab,
  ProcurementCounterPrefix,
  PurchaseInvoiceDto,
  PurchaseOrderDto,
  PurchaseReturnDto,
  SupplierDto,
  SupplierPaymentDto,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { ProductModel, type ProductDocument } from '../inventory/product.model.js';
import { UnitModel } from '../inventory/unit.model.js';
import { ShopModel, type ShopDocument } from '../shops/shop.model.js';
import { UserModel } from '../users/user.model.js';
import { formatProcurementDocNumber } from './calculations.js';
import type { GoodsReceiptDocument } from './goodsReceipt.model.js';
import { ProcurementCounterModel } from './procurementCounter.model.js';
import type { PurchaseInvoiceDocument } from './purchaseInvoice.model.js';
import type { PurchaseOrderDocument } from './purchaseOrder.model.js';
import type { PurchaseReturnDocument } from './purchaseReturn.model.js';
import { SupplierModel, type SupplierDocument } from './supplier.model.js';
import { SupplierLedgerEntryModel } from './supplierLedgerEntry.model.js';
import { SupplierPaymentModel, type SupplierPaymentDocument } from './supplierPayment.model.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function isObjectId(id: string): boolean {
  return mongoose.Types.ObjectId.isValid(id);
}

export function assertObjectId(id: string, label = 'ID'): mongoose.Types.ObjectId {
  if (!isObjectId(id)) {
    throw new AppError(`Invalid ${label}.`, 400, 'VALIDATION_ERROR');
  }
  return new mongoose.Types.ObjectId(id);
}

export function todayIstDateOnly(): string {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function hashRequestPayload(payload: unknown): string {
  const stable = JSON.stringify(payload, (_key, value: unknown) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(value as Record<string, unknown>).sort()) {
        sorted[k] = (value as Record<string, unknown>)[k];
      }
      return sorted;
    }
    return value;
  });
  return crypto.createHash('sha256').update(stable).digest('hex');
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: number; keyPattern?: Record<string, unknown> };
  return candidate.code === 11000;
}

export function maskBankAccount(accountNumber: string | null | undefined): string | null {
  if (!accountNumber) return null;
  if (accountNumber.length <= 4) return accountNumber;
  return `${'X'.repeat(accountNumber.length - 4)}${accountNumber.slice(-4)}`;
}

export async function nextProcurementNumber(
  shopId: mongoose.Types.ObjectId,
  financialYear: string,
  prefix: ProcurementCounterPrefix,
  session: ClientSession,
): Promise<string> {
  const counter = await ProcurementCounterModel.findOneAndUpdate(
    { shopId, financialYear, prefix },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  );
  if (!counter) {
    throw new AppError(
      'Failed to allocate procurement document number.',
      500,
      'INTERNAL_SERVER_ERROR',
    );
  }
  return formatProcurementDocNumber(prefix, financialYear, counter.seq);
}

export async function loadShopOrThrow(
  shopId: mongoose.Types.ObjectId,
  session?: ClientSession,
): Promise<ShopDocument> {
  const shop = await ShopModel.findById(shopId, null, session ? { session } : undefined).lean();
  if (!shop) {
    throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
  }
  return shop as ShopDocument;
}

export async function loadSupplierOrThrow(
  shopId: mongoose.Types.ObjectId,
  supplierId: string,
  options: { requireActive?: boolean; session?: ClientSession } = {},
): Promise<SupplierDocument> {
  const supObjId = assertObjectId(supplierId, 'supplierId');
  const supplier = await SupplierModel.findOne(
    { _id: supObjId, shopId },
    null,
    options.session ? { session: options.session } : undefined,
  ).lean();

  if (!supplier) {
    throw new AppError('Supplier not found in this shop.', 404, 'NOT_FOUND');
  }
  if (options.requireActive && (supplier.isArchived || supplier.status === 'ARCHIVED')) {
    throw new AppError(
      'This supplier is archived and cannot be used for new transactions.',
      409,
      'SUPPLIER_ARCHIVED',
    );
  }
  return supplier as SupplierDocument;
}

export async function loadProductsWithUnits(
  shopId: mongoose.Types.ObjectId,
  productIds: readonly string[],
  options: { requireActive?: boolean; session?: ClientSession } = {},
): Promise<
  Map<
    string,
    {
      product: ProductDocument;
      unitCode: string;
    }
  >
> {
  const uniqueIds = [...new Set(productIds)];
  const objIds = uniqueIds.map((id) => assertObjectId(id, 'productId'));

  const products = await ProductModel.find(
    { _id: { $in: objIds }, shopId },
    null,
    options.session ? { session: options.session } : undefined,
  ).lean();

  if (products.length !== objIds.length) {
    throw new AppError('One or more products do not belong to this shop.', 404, 'NOT_FOUND');
  }

  const unitIds = [...new Set(products.map((p) => p.unitId.toString()))].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const units = await UnitModel.find(
    { _id: { $in: unitIds }, shopId },
    { _id: 1, code: 1 },
    options.session ? { session: options.session } : undefined,
  ).lean();
  const unitMap = new Map(units.map((u) => [u._id.toString(), u.code]));

  const result = new Map<string, { product: ProductDocument; unitCode: string }>();
  for (const product of products) {
    if (options.requireActive && (!product.isActive || product.isArchived)) {
      throw new AppError(
        `Product "${product.name}" is inactive or archived.`,
        409,
        'PRODUCT_UNAVAILABLE',
      );
    }
    result.set(product._id.toString(), {
      product: product as ProductDocument,
      unitCode: unitMap.get(product.unitId.toString()) ?? 'unit',
    });
  }
  return result;
}

export async function loadUserNamesMap(
  userIds: readonly (mongoose.Types.ObjectId | string)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(userIds.map((id) => id.toString()))].filter(isObjectId);
  if (unique.length === 0) return new Map();
  const users = await UserModel.find(
    { _id: { $in: unique.map((id) => new mongoose.Types.ObjectId(id)) } },
    { _id: 1, name: 1 },
  ).lean();
  return new Map(users.map((u) => [u._id.toString(), u.name]));
}

export interface ComputedSupplierBalances {
  outstandingMinor: number;
  totalPurchasesMinor: number;
  unallocatedAdvanceMinor: number;
}

/**
 * Computes supplier balances strictly from append-only SupplierLedgerEntryModel
 * and unallocated advances on active SupplierPaymentModel docs.
 * Zero mutable cached balance is ever stored on SupplierModel.
 */
export async function computeSupplierBalancesMap(
  shopId: mongoose.Types.ObjectId,
  supplierIds?: readonly mongoose.Types.ObjectId[],
  session?: ClientSession,
): Promise<Map<string, ComputedSupplierBalances>> {
  const match: Record<string, unknown> = { shopId };
  if (supplierIds && supplierIds.length > 0) {
    match.supplierId = { $in: supplierIds };
  }

  const ledgerAgg = await SupplierLedgerEntryModel.aggregate<{
    _id: mongoose.Types.ObjectId;
    outstandingMinor: number;
    totalPurchasesMinor: number;
  }>(
    [
      { $match: match },
      {
        $group: {
          _id: '$supplierId',
          outstandingMinor: { $sum: '$signedAmountMinor' },
          totalPurchasesMinor: {
            $sum: {
              $cond: [{ $eq: ['$entryType', 'PURCHASE_INVOICE'] }, '$signedAmountMinor', 0],
            },
          },
        },
      },
    ],
    session ? { session } : undefined,
  );

  const advanceAgg = await SupplierPaymentModel.aggregate<{
    _id: mongoose.Types.ObjectId;
    unallocatedAdvanceMinor: number;
  }>(
    [
      {
        $match: {
          ...match,
          status: { $nin: ['BOUNCED', 'REVERSED'] },
          unallocatedAdvanceMinor: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: '$supplierId',
          unallocatedAdvanceMinor: { $sum: '$unallocatedAdvanceMinor' },
        },
      },
    ],
    session ? { session } : undefined,
  );

  const map = new Map<string, ComputedSupplierBalances>();
  for (const row of ledgerAgg) {
    map.set(row._id.toString(), {
      outstandingMinor: row.outstandingMinor ?? 0,
      totalPurchasesMinor: row.totalPurchasesMinor ?? 0,
      unallocatedAdvanceMinor: 0,
    });
  }
  for (const row of advanceAgg) {
    const key = row._id.toString();
    const existing = map.get(key) ?? {
      outstandingMinor: 0,
      totalPurchasesMinor: 0,
      unallocatedAdvanceMinor: 0,
    };
    existing.unallocatedAdvanceMinor = row.unallocatedAdvanceMinor ?? 0;
    map.set(key, existing);
  }
  return map;
}

export function buildSupplierSnapshot(supplier: SupplierDocument) {
  return {
    supplierId: supplier._id,
    businessName: supplier.businessName,
    gstin: supplier.gstin ?? null,
    state: supplier.state,
    phone: supplier.phone,
  };
}

export function toSupplierDto(
  doc: SupplierDocument,
  balances?: ComputedSupplierBalances,
): SupplierDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    businessName: doc.businessName,
    contactPerson: doc.contactPerson,
    phone: doc.phone,
    alternatePhone: doc.alternatePhone ?? null,
    email: doc.email ?? null,
    gstin: doc.gstin ?? null,
    address: doc.address ?? null,
    city: doc.city ?? null,
    state: doc.state,
    pincode: doc.pincode ?? null,
    paymentTerms: doc.paymentTerms,
    creditPeriodDays: doc.creditPeriodDays,
    creditLimitMinor: doc.creditLimitMinor ?? null,
    openingBalanceMinor: doc.openingBalanceMinor,
    bankAccountMasked: maskBankAccount(doc.bankAccountNumber),
    bankIfsc: doc.bankIfsc ?? null,
    bankName: doc.bankName ?? null,
    status: doc.status,
    isArchived: doc.isArchived,
    totalPurchasesMinor: balances?.totalPurchasesMinor ?? 0,
    outstandingMinor: balances?.outstandingMinor ?? 0,
    unallocatedAdvanceMinor: balances?.unallocatedAdvanceMinor ?? 0,
    notes: doc.notes ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toPurchaseOrderDto(
  doc: PurchaseOrderDocument,
  createdByName: string,
): PurchaseOrderDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    poNumber: doc.poNumber,
    financialYear: doc.financialYear,
    supplierId: doc.supplierId.toString(),
    supplierSnapshot: {
      supplierId: doc.supplierSnapshot.supplierId.toString(),
      businessName: doc.supplierSnapshot.businessName,
      gstin: doc.supplierSnapshot.gstin ?? null,
      state: doc.supplierSnapshot.state,
      phone: doc.supplierSnapshot.phone,
    },
    status: doc.status,
    isInterState: doc.isInterState,
    orderDate: doc.orderDate,
    expectedDeliveryDate: doc.expectedDeliveryDate ?? null,
    deliveryAddress: doc.deliveryAddress ?? null,
    freightChargeMinor: doc.freightChargeMinor,
    freightGstPercent: doc.freightGstPercent as GstSlab,
    otherChargeMinor: doc.otherChargeMinor,
    items: doc.items.map((item) => ({
      lineIndex: item.lineIndex,
      productId: item.productId.toString(),
      variantId: item.variantId ? item.variantId.toString() : null,
      qtyMilli: item.orderedQtyMilli,
      unitCostMinor: item.unitCostMinor,
      gstPercent: item.gstPercent as GstSlab,
      taxInclusive: item.taxInclusive,
      lineGrossMinor: item.lineGrossMinor,
      lineDiscountMinor: item.lineDiscountMinor,
      allocatedBillDiscountMinor: item.allocatedBillDiscountMinor,
      totalLineDiscountMinor: item.totalLineDiscountMinor,
      lineNetMinor: item.lineNetMinor,
      taxableMinor: item.taxableMinor,
      cgstMinor: item.cgstMinor,
      sgstMinor: item.sgstMinor,
      igstMinor: item.igstMinor,
      taxMinor: item.taxMinor,
      lineTotalMinor: item.lineTotalMinor,
      productName: item.productName,
      sku: item.sku,
      unitCode: item.unitCode,
      hsnCode: item.hsnCode ?? null,
      receivedAcceptedQtyMilli: item.receivedAcceptedQtyMilli,
      receivedDamagedQtyMilli: item.receivedDamagedQtyMilli,
    })),
    subtotalMinor: doc.subtotalMinor,
    totalDiscountMinor: doc.totalDiscountMinor,
    totalTaxableMinor: doc.totalTaxableMinor,
    totalCgstMinor: doc.totalCgstMinor,
    totalSgstMinor: doc.totalSgstMinor,
    totalIgstMinor: doc.totalIgstMinor,
    totalTaxMinor: doc.totalTaxMinor,
    roundOffMinor: doc.roundOffMinor,
    grandTotalMinor: doc.grandTotalMinor,
    notes: doc.notes ?? null,
    createdByName,
    confirmedAt: doc.confirmedAt ? doc.confirmedAt.toISOString() : null,
    cancelledAt: doc.cancelledAt ? doc.cancelledAt.toISOString() : null,
    cancelReason: doc.cancelReason ?? null,
    closeReason: doc.closeReason ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toGoodsReceiptDto(
  doc: GoodsReceiptDocument,
  receivedByName: string,
): GoodsReceiptDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    grnNumber: doc.grnNumber,
    financialYear: doc.financialYear,
    poId: doc.poId ? doc.poId.toString() : null,
    poNumber: doc.poNumber ?? null,
    supplierId: doc.supplierId.toString(),
    supplierSnapshot: {
      supplierId: doc.supplierSnapshot.supplierId.toString(),
      businessName: doc.supplierSnapshot.businessName,
      gstin: doc.supplierSnapshot.gstin ?? null,
      state: doc.supplierSnapshot.state,
      phone: doc.supplierSnapshot.phone,
    },
    receivedDate: doc.receivedDate,
    deliveryMode: doc.deliveryMode,
    challanNo: doc.challanNo ?? null,
    items: doc.items.map((item) => ({
      lineIndex: item.lineIndex,
      poLineIndex: item.poLineIndex ?? null,
      productId: item.productId.toString(),
      variantId: item.variantId ? item.variantId.toString() : null,
      productName: item.productName,
      sku: item.sku,
      unitCode: item.unitCode,
      hsnCode: item.hsnCode ?? null,
      orderedQtyMilli: item.orderedQtyMilli ?? null,
      receivedQtyMilli: item.receivedQtyMilli,
      acceptedQtyMilli: item.acceptedQtyMilli,
      damagedRejectedQtyMilli: item.damagedRejectedQtyMilli,
      missingQtyMilli: item.missingQtyMilli,
      excessQtyMilli: item.excessQtyMilli,
      unitCostMinor: item.unitCostMinor,
      gstPercent: item.gstPercent as GstSlab,
      taxInclusive: item.taxInclusive,
      batchNo: item.batchNo ?? null,
      mfgDate: item.mfgDate ?? null,
      expiryDate: item.expiryDate ?? null,
      rejectionReason: item.rejectionReason ?? null,
      stockMovementId: item.stockMovementId ? item.stockMovementId.toString() : null,
    })),
    totalAcceptedQtyMilli: doc.totalAcceptedQtyMilli,
    totalDamagedQtyMilli: doc.totalDamagedQtyMilli,
    totalAcceptedValueMinor: doc.totalAcceptedValueMinor,
    notes: doc.notes ?? null,
    receivedByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function toPurchaseInvoiceDto(
  doc: PurchaseInvoiceDocument,
  poNumber: string | null = null,
): PurchaseInvoiceDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    internalRef: doc.internalRef,
    supplierInvoiceNo: doc.supplierInvoiceNo,
    supplierId: doc.supplierId.toString(),
    supplierSnapshot: {
      supplierId: doc.supplierSnapshot.supplierId.toString(),
      businessName: doc.supplierSnapshot.businessName,
      gstin: doc.supplierSnapshot.gstin ?? null,
      state: doc.supplierSnapshot.state,
      phone: doc.supplierSnapshot.phone,
    },
    poId: doc.poId ? doc.poId.toString() : null,
    poNumber,
    grnIds: doc.grnIds.map((id) => id.toString()),
    invoiceDate: doc.invoiceDate,
    dueDate: doc.dueDate,
    isInterState: doc.isInterState,
    isItcEligibleHint: doc.isItcEligibleHint,
    matchStatus: doc.matchStatus,
    matchNotes: doc.matchNotes ?? null,
    status: doc.status,
    paymentStatus: doc.paymentStatus,
    items: doc.items.map((item) => ({
      lineIndex: item.lineIndex,
      productId: item.productId.toString(),
      variantId: item.variantId ? item.variantId.toString() : null,
      qtyMilli: item.qtyMilli,
      unitCostMinor: item.unitCostMinor,
      gstPercent: item.gstPercent as GstSlab,
      taxInclusive: item.taxInclusive,
      lineGrossMinor: item.lineGrossMinor,
      lineDiscountMinor: item.lineDiscountMinor,
      allocatedBillDiscountMinor: item.allocatedBillDiscountMinor,
      totalLineDiscountMinor: item.totalLineDiscountMinor,
      lineNetMinor: item.lineNetMinor,
      taxableMinor: item.taxableMinor,
      cgstMinor: item.cgstMinor,
      sgstMinor: item.sgstMinor,
      igstMinor: item.igstMinor,
      taxMinor: item.taxMinor,
      lineTotalMinor: item.lineTotalMinor,
      productName: item.productName,
      sku: item.sku,
      unitCode: item.unitCode,
      hsnCode: item.hsnCode ?? null,
      grnId: item.grnId ? item.grnId.toString() : null,
      grnLineIndex: item.grnLineIndex ?? null,
    })),
    freightChargeMinor: doc.freightChargeMinor,
    freightGstPercent: doc.freightGstPercent as GstSlab,
    otherChargeMinor: doc.otherChargeMinor,
    subtotalMinor: doc.subtotalMinor,
    totalDiscountMinor: doc.totalDiscountMinor,
    totalTaxableMinor: doc.totalTaxableMinor,
    totalCgstMinor: doc.totalCgstMinor,
    totalSgstMinor: doc.totalSgstMinor,
    totalIgstMinor: doc.totalIgstMinor,
    totalTaxMinor: doc.totalTaxMinor,
    roundOffMinor: doc.roundOffMinor,
    grandTotalMinor: doc.grandTotalMinor,
    paidMinor: doc.paidMinor,
    creditedMinor: doc.creditedMinor,
    outstandingMinor: doc.outstandingMinor,
    notes: doc.notes ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toSupplierPaymentDto(
  doc: SupplierPaymentDocument,
  supplierName: string,
  recordedByName: string,
): SupplierPaymentDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    voucherNumber: doc.voucherNumber,
    supplierId: doc.supplierId.toString(),
    supplierName,
    paymentType: doc.paymentType,
    paymentMethod: doc.paymentMethod,
    verificationSource: doc.verificationSource,
    status: doc.status,
    amountMinor: doc.amountMinor,
    allocatedTotalMinor: doc.allocatedTotalMinor,
    unallocatedAdvanceMinor: doc.unallocatedAdvanceMinor,
    paymentDate: doc.paymentDate,
    referenceNo: doc.referenceNo ?? null,
    allocations: doc.allocations.map((a) => ({
      invoiceId: a.invoiceId.toString(),
      supplierInvoiceNo: a.supplierInvoiceNo,
      allocatedMinor: a.allocatedMinor,
      allocatedAt: a.allocatedAt.toISOString(),
    })),
    notes: doc.notes ?? null,
    recordedByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function toPurchaseReturnDto(
  doc: PurchaseReturnDocument,
  supplierName: string,
  createdByName: string,
): PurchaseReturnDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    returnNumber: doc.returnNumber,
    supplierId: doc.supplierId.toString(),
    supplierName,
    poId: doc.poId ? doc.poId.toString() : null,
    grnId: doc.grnId.toString(),
    invoiceId: doc.invoiceId ? doc.invoiceId.toString() : null,
    returnDate: doc.returnDate,
    reason: doc.reason,
    settlementType: doc.settlementType,
    supplierCreditNoteNo: doc.supplierCreditNoteNo ?? null,
    supplierCreditNoteDate: doc.supplierCreditNoteDate ?? null,
    items: doc.items.map((item) => ({
      grnLineIndex: item.grnLineIndex,
      productId: item.productId.toString(),
      variantId: item.variantId ? item.variantId.toString() : null,
      productName: item.productName,
      sku: item.sku,
      unitCode: item.unitCode,
      hsnCode: item.hsnCode ?? null,
      stockAction: item.stockAction,
      returnQtyMilli: item.returnQtyMilli,
      unitCostMinor: item.unitCostMinor,
      gstPercent: item.gstPercent as GstSlab,
      taxInclusive: item.taxInclusive,
      taxableMinor: item.taxableMinor,
      cgstMinor: item.cgstMinor,
      sgstMinor: item.sgstMinor,
      igstMinor: item.igstMinor,
      taxMinor: item.taxMinor,
      lineTotalMinor: item.lineTotalMinor,
      stockMovementId: item.stockMovementId ? item.stockMovementId.toString() : null,
    })),
    subtotalMinor: doc.subtotalMinor,
    totalTaxableMinor: doc.totalTaxableMinor,
    totalCgstMinor: doc.totalCgstMinor,
    totalSgstMinor: doc.totalSgstMinor,
    totalIgstMinor: doc.totalIgstMinor,
    totalTaxMinor: doc.totalTaxMinor,
    roundOffMinor: doc.roundOffMinor,
    grandTotalMinor: doc.grandTotalMinor,
    notes: doc.notes ?? null,
    createdByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function loadSupplierNamesMap(
  shopId: mongoose.Types.ObjectId,
  supplierIds: readonly (mongoose.Types.ObjectId | string)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(supplierIds.map((id) => id.toString()))].filter(isObjectId);
  if (unique.length === 0) return new Map();
  const docs = await SupplierModel.find(
    { _id: { $in: unique.map((id) => new mongoose.Types.ObjectId(id)) }, shopId },
    { _id: 1, businessName: 1 },
  ).lean();
  return new Map(docs.map((d) => [d._id.toString(), d.businessName]));
}
