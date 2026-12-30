import crypto from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import {
  DEFAULT_SHOP_CREDIT_POLICY,
  type BillCalculationResultDto,
  type CheckoutPreviewRequest,
  type CheckoutRequest,
  type CheckoutResponse,
  type CreateHeldBillRequest,
  type CreateRefundRequest,
  type CreateReturnRequest,
  type GstSlab,
  type HeldBillDto,
  type InvoiceDto,
  type PaginatedPaymentsResponse,
  type PaginatedReturnsResponse,
  type PaginatedSalesResponse,
  type PaymentDto,
  type PaymentLedgerSummaryDto,
  type PaymentMethod,
  type PaymentSummaryMode,
  type PosProductDto,
  type RefundDto,
  type ReturnDto,
  type SaleDto,
  type SalePaymentStatus,
  type SaleStatus,
  type ShopCreditPolicyDto,
  type ShopRole,
  type TaxConfig,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { assertUnitQuantityAllowed, fromMilliUnits, toMilliUnits } from '../../shared/quantity.js';
import {
  calculateCreditReturnAllocation,
  computeProportionalReturnMinor,
  deriveCustomerDueDate,
} from '../customers/calculations.js';
import { CustomerModel } from '../customers/customer.model.js';
import { CustomerLedgerEntryModel } from '../customers/customerLedgerEntry.model.js';
import { CustomerReceivableModel } from '../customers/customerReceivable.model.js';
import {
  escapeCsvTextCell,
  formatPaiseAsDecimalInr,
} from '../customers/customers-ledger.service.js';
import { createReturnAdvancePaymentInSession } from '../customers/customers-payments.service.js';
import {
  createReceivableWithLedgerInSession,
  evaluateCustomerCreditInSession,
  todayIstDateOnly,
} from '../customers/customers-receivables.service.js';
import { lockCustomerInSession } from '../customers/integrity.js';
import { ShopCreditPolicyModel } from '../customers/shopCreditPolicy.model.js';
import { InventoryBalanceModel } from '../inventory/inventoryBalance.model.js';
import { CategoryModel } from '../inventory/category.model.js';
import {
  applyStockMovementInSession,
  runInStrictTransaction,
} from '../inventory/inventory.service.js';
import { ProductModel } from '../inventory/product.model.js';
import { UnitModel } from '../inventory/unit.model.js';
import { roleHasPermission } from '../rbac/permissions.js';
import { ShopModel } from '../shops/shop.model.js';
import { UserModel } from '../users/user.model.js';
import { calculatePosBill, formatInvoiceNumber, getIndianFinancialYearCode } from './gst.js';
import { HeldBillModel, type HeldBillDocument } from './heldBill.model.js';
import { InvoiceModel, type InvoiceDocument } from './invoice.model.js';
import { InvoiceCounterModel } from './invoiceCounter.model.js';
import { PaymentModel, type PaymentDocument } from './payment.model.js';
import { RefundModel, type RefundDocument } from './refund.model.js';
import { ReturnModel, type ReturnDocument } from './return.model.js';
import { SaleModel, type SaleDocument } from './sale.model.js';

function isObjectId(id: string): boolean {
  return mongoose.Types.ObjectId.isValid(id);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function canonicalHash(payload: unknown): string {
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

function toSafeNumberFromBigInt(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new AppError(`${label} exceeds safe integer range.`, 500, 'INTERNAL_SERVER_ERROR');
  }
  return Number(value);
}

function mapMongoDuplicateError(error: unknown): AppError | null {
  const err = error as { code?: number; keyPattern?: Record<string, unknown> };
  if (err?.code !== 11000) return null;
  if (err.keyPattern?.reference) {
    return new AppError(
      'This payment reference (UTR / auth code) has already been recorded in your shop.',
      409,
      'DUPLICATE_PAYMENT_REFERENCE',
    );
  }
  if (err.keyPattern?.idempotencyKey) {
    return new AppError(
      'Duplicate request detected for this idempotency key.',
      409,
      'IDEMPOTENCY_KEY_REUSED',
    );
  }
  return null;
}

async function nextSequence(
  shopId: string,
  financialYear: string,
  prefix: 'INV' | 'BOS' | 'SAL' | 'RET',
  session: ClientSession,
): Promise<number> {
  const doc = await InvoiceCounterModel.findOneAndUpdate(
    { shopId: new mongoose.Types.ObjectId(shopId), financialYear, prefix },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  );
  if (!doc) {
    throw new Error(`Failed to increment ${prefix} sequence counter.`);
  }
  return doc.seq;
}

function toInvoiceDto(doc: InvoiceDocument): InvoiceDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    saleId: doc.saleId.toString(),
    invoiceNumber: doc.invoiceNumber,
    financialYear: doc.financialYear,
    documentType: doc.documentType,
    status: doc.status,
    shopSnapshot: {
      name: doc.shopSnapshot.name,
      address: doc.shopSnapshot.address,
      city: doc.shopSnapshot.city,
      state: doc.shopSnapshot.state,
      pincode: doc.shopSnapshot.pincode,
      phone: doc.shopSnapshot.phone,
      gstin: doc.shopSnapshot.gstin ?? null,
      taxConfig: doc.shopSnapshot.taxConfig,
    },
    customerSnapshot: {
      name: doc.customerSnapshot.name,
      phone: doc.customerSnapshot.phone ?? null,
      state: doc.customerSnapshot.state ?? null,
      gstin: doc.customerSnapshot.gstin ?? null,
    },
    taxSummaryBySlab: (doc.taxSummaryBySlab ?? []).map((s) => ({
      gstPercent: s.gstPercent as GstSlab,
      taxableMinor: s.taxableMinor,
      cgstMinor: s.cgstMinor,
      sgstMinor: s.sgstMinor,
      igstMinor: s.igstMinor,
      totalTaxMinor: s.totalTaxMinor,
    })),
    issuedAt: doc.issuedAt.toISOString(),
  };
}

function toPaymentDto(
  doc: PaymentDocument,
  actorName: string,
  refundedOverrideMinor?: number,
): PaymentDto {
  const refundedAmountMinor = refundedOverrideMinor ?? doc.refundedAmountMinor ?? 0;
  let status = doc.status;
  if (refundedAmountMinor > 0) {
    status = refundedAmountMinor >= doc.amountMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  }
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    saleId: doc.saleId.toString(),
    invoiceNumber: doc.invoiceNumber,
    method: doc.method,
    verificationSource: doc.verificationSource,
    status,
    amountMinor: doc.amountMinor,
    tenderedMinor: doc.tenderedMinor ?? null,
    changeDueMinor: doc.changeDueMinor ?? 0,
    refundedAmountMinor,
    reference: doc.reference ?? null,
    recordedByName: actorName,
    paidAt: doc.paidAt.toISOString(),
  };
}

function toSaleDto(
  doc: SaleDocument,
  cashierName: string,
  returnedQtyByLine: Map<string, number>,
  totalRefundedMinor: number,
  includeCostSnapshot = false,
): SaleDto {
  const items = doc.items.map((line) => {
    const returnedMilli =
      returnedQtyByLine.get(line.lineId.toString()) ?? line.returnedQtyMilli ?? 0;
    return {
      lineId: line.lineId.toString(),
      productId: line.productId.toString(),
      variantId: line.variantId ? line.variantId.toString() : null,
      name: line.name,
      sku: line.sku,
      hsnCode: line.hsnCode ?? null,
      unitCode: line.unitCode,
      quantity: fromMilliUnits(line.qtyMilli),
      returnedQuantity: fromMilliUnits(returnedMilli),
      unitPriceMinor: line.unitPriceMinor,
      ...(includeCostSnapshot && typeof line.unitCostSnapshotMinor === 'number'
        ? { unitCostSnapshotMinor: line.unitCostSnapshotMinor }
        : {}),
      mrpMinor: line.mrpMinor,
      gstPercent: line.gstPercent as GstSlab,
      taxInclusive: line.taxInclusive,
      lineGrossMinor: line.lineGrossMinor,
      lineDiscountMinor: line.lineDiscountMinor,
      allocatedBillDiscountMinor: line.allocatedBillDiscountMinor,
      taxableMinor: line.taxableMinor,
      cgstMinor: line.cgstMinor,
      sgstMinor: line.sgstMinor,
      igstMinor: line.igstMinor,
      lineTotalMinor: line.lineTotalMinor,
    };
  });

  // Derive return status without mutating completed Sale documents in MongoDB.
  let derivedStatus: SaleStatus = doc.status;
  if (doc.status !== 'VOIDED' && returnedQtyByLine.size > 0) {
    const allReturned = doc.items.every((line) => {
      const r = returnedQtyByLine.get(line.lineId.toString()) ?? 0;
      return r >= line.qtyMilli;
    });
    derivedStatus = allReturned ? 'RETURNED' : 'PARTIALLY_RETURNED';
  }

  let derivedPaymentStatus: SalePaymentStatus = doc.paymentStatus;
  if (totalRefundedMinor > 0) {
    derivedPaymentStatus =
      totalRefundedMinor >= doc.grandTotalMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  }

  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    saleNumber: doc.saleNumber,
    invoiceId: doc.invoiceId.toString(),
    invoiceNumber: doc.invoiceNumber,
    cashierUserId: doc.cashierUserId.toString(),
    cashierName,
    customerSnapshot: {
      name: doc.customerSnapshot.name,
      phone: doc.customerSnapshot.phone ?? null,
      state: doc.customerSnapshot.state ?? null,
      gstin: doc.customerSnapshot.gstin ?? null,
    },
    gstMode: doc.gstMode,
    taxConfigSnapshot: doc.taxConfigSnapshot,
    placeOfSupplyState: doc.placeOfSupplyState,
    items,
    subtotalMinor: doc.subtotalMinor,
    totalDiscountMinor: doc.totalDiscountMinor,
    totalTaxableMinor: doc.totalTaxableMinor,
    totalCgstMinor: doc.totalCgstMinor,
    totalSgstMinor: doc.totalSgstMinor,
    totalIgstMinor: doc.totalIgstMinor,
    totalTaxMinor: doc.totalTaxMinor,
    roundOffMinor: doc.roundOffMinor,
    grandTotalMinor: doc.grandTotalMinor,
    paymentSummary: doc.paymentSummary,
    paymentStatus: derivedPaymentStatus,
    status: derivedStatus,
    notes: doc.notes ?? null,
    voidReason: doc.voidReason ?? null,
    completedAt: doc.completedAt.toISOString(),
  };
}

function toReturnDto(
  doc: ReturnDocument,
  processedByName: string,
  includeCostSnapshot = false,
): ReturnDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    saleId: doc.saleId.toString(),
    invoiceId: doc.invoiceId.toString(),
    returnNumber: doc.returnNumber,
    items: doc.items.map((item) => ({
      saleLineId: item.saleLineId.toString(),
      productId: item.productId.toString(),
      variantId: item.variantId ? item.variantId.toString() : null,
      quantity: fromMilliUnits(item.qtyMilli),
      refundLineTotalMinor: item.refundLineTotalMinor,
      refundTaxMinor: item.refundTaxMinor,
      ...(includeCostSnapshot && typeof item.unitCostSnapshotMinor === 'number'
        ? { unitCostSnapshotMinor: item.unitCostSnapshotMinor }
        : {}),
      restockable: item.restockable,
      condition: item.condition,
    })),
    reasonCode: doc.reasonCode,
    notes: doc.notes ?? null,
    totalRefundMinor: doc.totalRefundMinor,
    totalTaxReversalMinor: doc.totalTaxReversalMinor,
    processedByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

function toRefundDto(doc: RefundDocument, processedByName: string): RefundDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    saleId: doc.saleId.toString(),
    returnId: doc.returnId.toString(),
    paymentId: doc.paymentId ? doc.paymentId.toString() : null,
    refundReference: doc.refundReference,
    method: doc.method,
    status: doc.status,
    amountMinor: doc.amountMinor,
    externalRef: doc.externalRef ?? null,
    processedByName,
    processedAt: doc.processedAt.toISOString(),
  };
}

function toHeldBillDto(doc: HeldBillDocument, createdByName: string): HeldBillDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    label: doc.label ?? null,
    customerSnapshot: {
      name: doc.customerSnapshot.name,
      phone: doc.customerSnapshot.phone ?? null,
      state: doc.customerSnapshot.state ?? null,
      gstin: doc.customerSnapshot.gstin ?? null,
    },
    itemCount: doc.items.length,
    status: doc.status,
    createdByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

// --- 1. Product Search & Barcode Lookup ---

export async function listPosProducts(
  shopId: string,
  options: { search?: string; categoryId?: string; limit?: number },
): Promise<PosProductDto[]> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const filter: Record<string, unknown> = {
    shopId: new mongoose.Types.ObjectId(shopId),
    isArchived: false,
    isActive: true,
  };
  if (options.categoryId && isObjectId(options.categoryId)) {
    filter.categoryId = new mongoose.Types.ObjectId(options.categoryId);
  }
  if (options.search?.trim()) {
    const escaped = escapeRegex(options.search.trim());
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { sku: { $regex: escaped, $options: 'i' } },
      { barcode: { $regex: escaped, $options: 'i' } },
      { brand: { $regex: escaped, $options: 'i' } },
    ];
  }

  const [products, categories, units] = await Promise.all([
    ProductModel.find(filter).sort({ name: 1 }).limit(limit).lean(),
    CategoryModel.find({ shopId }).lean(),
    UnitModel.find({ shopId }).lean(),
  ]);

  const productIds = products.map((p) => p._id);
  const balances = await InventoryBalanceModel.find({
    shopId,
    productId: { $in: productIds },
    variantId: null,
  }).lean();

  const catMap = new Map(categories.map((c) => [c._id.toString(), c.name]));
  const unitMap = new Map(
    units.map((u) => [u._id.toString(), { code: u.code, allowFractional: u.allowFractional }]),
  );
  const balMap = new Map(balances.map((b) => [b.productId.toString(), b.quantityMilli]));

  return products.map((p) => {
    const unit = unitMap.get(p.unitId.toString()) ?? { code: 'pc', allowFractional: false };
    return {
      id: p._id.toString(),
      shopId: p.shopId.toString(),
      name: p.name,
      brand: p.brand ?? null,
      sku: p.sku,
      barcode: p.barcode ?? null,
      hsnCode: p.hsnCode ?? null,
      categoryId: p.categoryId.toString(),
      categoryName: catMap.get(p.categoryId.toString()) ?? 'Uncategorized',
      unitCode: unit.code,
      allowFractional: unit.allowFractional,
      mrpMinor: p.mrpMinor,
      sellingPriceMinor: p.sellingPriceMinor,
      gstPercent: p.gstPercent as GstSlab,
      taxInclusive: p.taxInclusive,
      currentStock: fromMilliUnits(balMap.get(p._id.toString()) ?? 0),
      isActive: p.isActive,
    };
  });
}

export async function findPosProductByBarcode(
  shopId: string,
  barcode: string,
): Promise<PosProductDto> {
  const trimmed = barcode.trim();
  if (!trimmed) {
    throw new AppError('Barcode is required.', 400, 'VALIDATION_ERROR');
  }
  const product = await ProductModel.findOne({
    shopId: new mongoose.Types.ObjectId(shopId),
    barcode: trimmed,
    isArchived: false,
    isActive: true,
  }).lean();
  if (!product) {
    throw new AppError('No active product found for this barcode.', 404, 'BARCODE_NOT_FOUND');
  }

  const [category, unit, balance] = await Promise.all([
    CategoryModel.findOne({ _id: product.categoryId, shopId }).lean(),
    UnitModel.findOne({ _id: product.unitId, shopId }).lean(),
    InventoryBalanceModel.findOne({ shopId, productId: product._id, variantId: null }).lean(),
  ]);

  return {
    id: product._id.toString(),
    shopId: product.shopId.toString(),
    name: product.name,
    brand: product.brand ?? null,
    sku: product.sku,
    barcode: product.barcode ?? null,
    hsnCode: product.hsnCode ?? null,
    categoryId: product.categoryId.toString(),
    categoryName: category?.name ?? 'Uncategorized',
    unitCode: unit?.code ?? 'pc',
    allowFractional: unit?.allowFractional ?? false,
    mrpMinor: product.mrpMinor,
    sellingPriceMinor: product.sellingPriceMinor,
    gstPercent: product.gstPercent as GstSlab,
    taxInclusive: product.taxInclusive,
    currentStock: fromMilliUnits(balance?.quantityMilli ?? 0),
    isActive: product.isActive,
  };
}

// --- 2. Checkout Preview (Dry-Run Server Calculation) ---

export async function previewCheckout(
  shopId: string,
  actorRole: ShopRole,
  input: CheckoutPreviewRequest,
): Promise<BillCalculationResultDto> {
  const shop = await ShopModel.findById(shopId).lean();
  if (!shop) {
    throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
  }

  const uniqueProductIds = [...new Set(input.items.map((i) => i.productId))];
  for (const id of uniqueProductIds) {
    if (!isObjectId(id)) {
      throw new AppError('Invalid product ID.', 400, 'VALIDATION_ERROR');
    }
  }

  const [products, units] = await Promise.all([
    ProductModel.find({
      shopId,
      _id: { $in: uniqueProductIds },
      isArchived: false,
      isActive: true,
    }).lean(),
    UnitModel.find({ shopId }).lean(),
  ]);

  const prodMap = new Map(products.map((p) => [p._id.toString(), p]));
  const unitMap = new Map(units.map((u) => [u._id.toString(), u]));

  const calcItems = input.items.map((item) => {
    const product = prodMap.get(item.productId);
    if (!product) {
      throw new AppError(
        `Product ${item.productId} is unavailable or inactive.`,
        409,
        'PRODUCT_UNAVAILABLE',
      );
    }
    const qtyMilli = toMilliUnits(item.quantity);
    const unit = unitMap.get(product.unitId.toString());
    assertUnitQuantityAllowed(qtyMilli, unit?.allowFractional ?? false);

    return {
      productId: product._id.toString(),
      variantId: null,
      unitPriceMinor: product.sellingPriceMinor,
      qtyMilli,
      gstPercent: product.gstPercent as GstSlab,
      taxInclusive: input.gstMode ? input.gstMode === 'INCLUSIVE' : product.taxInclusive,
      lineDiscount: item.lineDiscount,
    };
  });

  const bill = calculatePosBill({
    shopTaxConfig: shop.taxConfig as TaxConfig,
    shopState: shop.state,
    customerState: input.customer?.state ?? null,
    items: calcItems,
    billDiscount: input.billDiscount,
    enableRoundOff: input.enableRoundOff ?? false,
  });

  if (bill.totalDiscountMinor > 0 && !roleHasPermission(actorRole, 'pos.discount.apply')) {
    throw new AppError(
      'You do not have permission to apply discounts.',
      403,
      'DISCOUNT_NOT_ALLOWED',
    );
  }

  return bill;
}

// --- 3. Atomic Checkout & Sale Creation ---

async function hydrateCheckoutResponse(
  shopId: string,
  sale: SaleDocument,
  actorRole: ShopRole,
): Promise<CheckoutResponse> {
  const [invoice, payments, actor] = await Promise.all([
    InvoiceModel.findOne({ _id: sale.invoiceId, shopId }).lean(),
    PaymentModel.find({ shopId, saleId: sale._id }).sort({ paidAt: 1 }).lean(),
    UserModel.findById(sale.cashierUserId).lean(),
  ]);
  if (!invoice) {
    throw new AppError('Invoice not found for completed sale.', 500, 'INTERNAL_SERVER_ERROR');
  }
  const actorName = actor?.name ?? 'User';
  return {
    sale: toSaleDto(sale, actorName, new Map(), 0, roleHasPermission(actorRole, 'reports.read')),
    invoice: toInvoiceDto(invoice as InvoiceDocument),
    payments: payments.map((p) => toPaymentDto(p as PaymentDocument, actorName)),
  };
}

export async function checkoutSale(
  shopId: string,
  actorUserId: string,
  actorRole: ShopRole,
  input: CheckoutRequest,
): Promise<{ result: CheckoutResponse; replayed: boolean }> {
  const creditTenders = input.tenders.filter((t) => t.method === 'CREDIT');
  const hasCreditTender = creditTenders.length > 0;
  if (creditTenders.length > 1) {
    throw new AppError(
      'At most one CREDIT tender is allowed per checkout.',
      400,
      'VALIDATION_ERROR',
    );
  }
  const creditTender = creditTenders[0] ?? null;

  if (hasCreditTender) {
    if (!roleHasPermission(actorRole, 'customers.credit.sell')) {
      throw new AppError(
        'You do not have permission to process credit sales.',
        403,
        'INSUFFICIENT_PERMISSION',
      );
    }
    if (!input.customer?.id) {
      throw new AppError(
        'A valid customer is required for CREDIT / Udhaar sales.',
        400,
        'CUSTOMER_REQUIRED_FOR_CREDIT',
      );
    }
  }

  const suppliedCustomerId = input.customer?.id?.trim() || null;
  if (suppliedCustomerId && !isObjectId(suppliedCustomerId)) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const effectiveIdempotencyKey = input.idempotencyKey?.trim() || crypto.randomUUID();
  const requestHash = canonicalHash({
    items: input.items.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
      lineDiscount: i.lineDiscount ?? null,
    })),
    billDiscount: input.billDiscount ?? null,
    gstMode: input.gstMode ?? null,
    customer: input.customer
      ? {
          id: suppliedCustomerId,
          name: input.customer.name ?? null,
          phone: input.customer.phone ?? null,
          state: input.customer.state ?? null,
          gstin: input.customer.gstin ?? null,
        }
      : null,
    enableRoundOff: input.enableRoundOff ?? false,
    creditOverrideReason: input.creditOverrideReason ?? null,
    tenders: input.tenders.map((t) => ({
      method: t.method,
      amountMinor: t.amountMinor,
      reference: t.reference ?? null,
    })),
  });

  const uniqueProductIds = [...new Set(input.items.map((i) => i.productId))];
  for (const id of uniqueProductIds) {
    if (!isObjectId(id)) {
      throw new AppError('Invalid product ID.', 400, 'VALIDATION_ERROR');
    }
  }

  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const customerObjId = suppliedCustomerId ? new mongoose.Types.ObjectId(suppliedCustomerId) : null;
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);

  let txResult: { sale: SaleDocument; replayed: boolean };

  try {
    txResult = await runInStrictTransaction(async (session) => {
      // 1. Idempotency check inside the transaction
      const existingSale = await SaleModel.findOne(
        { shopId: shopObjId, idempotencyKey: effectiveIdempotencyKey },
        null,
        { session },
      ).lean();

      if (existingSale) {
        if (existingSale.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different checkout payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return { sale: existingSale as SaleDocument, replayed: true };
      }

      // 2. Load shop, products & units inside the transaction
      const [shop, products, units] = await Promise.all([
        ShopModel.findById(shopObjId, null, { session }).lean(),
        ProductModel.find(
          { shopId: shopObjId, _id: { $in: uniqueProductIds }, isArchived: false, isActive: true },
          null,
          { session },
        ).lean(),
        UnitModel.find({ shopId: shopObjId }, null, { session }).lean(),
      ]);

      if (!shop) {
        throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
      }

      const prodMap = new Map(products.map((p) => [p._id.toString(), p]));
      const unitMap = new Map(units.map((u) => [u._id.toString(), u]));

      // 3. Validate product availability, unit precision & optional strict price guard
      const calcItems = input.items.map((line) => {
        const product = prodMap.get(line.productId);
        if (!product) {
          throw new AppError(
            `Product ${line.productId} is unavailable or inactive.`,
            409,
            'PRODUCT_UNAVAILABLE',
          );
        }
        if (
          input.strictPriceCheck &&
          line.expectedUnitPriceMinor !== undefined &&
          line.expectedUnitPriceMinor !== product.sellingPriceMinor
        ) {
          throw new AppError(
            `Price changed for ${product.name}. Expected ${line.expectedUnitPriceMinor}, current ${product.sellingPriceMinor}.`,
            409,
            'PRICE_CHANGED',
            [
              {
                productId: product._id.toString(),
                expectedUnitPriceMinor: line.expectedUnitPriceMinor,
                currentUnitPriceMinor: product.sellingPriceMinor,
              },
            ],
          );
        }

        const qtyMilli = toMilliUnits(line.quantity);
        const unit = unitMap.get(product.unitId.toString());
        assertUnitQuantityAllowed(qtyMilli, unit?.allowFractional ?? false);

        return {
          product,
          unitCode: unit?.code ?? 'pc',
          qtyMilli,
          taxInclusive: input.gstMode ? input.gstMode === 'INCLUSIVE' : product.taxInclusive,
          lineDiscount: line.lineDiscount,
        };
      });

      // 4. Server-authoritative GST & total calculation (zero client trust)
      const bill = calculatePosBill({
        shopTaxConfig: shop.taxConfig as TaxConfig,
        shopState: shop.state,
        customerState: input.customer?.state ?? null,
        items: calcItems.map((c) => ({
          productId: c.product._id.toString(),
          variantId: null,
          unitPriceMinor: c.product.sellingPriceMinor,
          qtyMilli: c.qtyMilli,
          gstPercent: c.product.gstPercent as GstSlab,
          taxInclusive: c.taxInclusive,
          lineDiscount: c.lineDiscount,
        })),
        billDiscount: input.billDiscount,
        enableRoundOff: input.enableRoundOff ?? false,
      });

      if (bill.totalDiscountMinor > 0 && !roleHasPermission(actorRole, 'pos.discount.apply')) {
        throw new AppError(
          'You do not have permission to apply discounts.',
          403,
          'DISCOUNT_NOT_ALLOWED',
        );
      }

      // 5. Validate payment tenders strictly sum to grandTotalMinor
      const tenderSumMinor = input.tenders.reduce((acc, t) => acc + t.amountMinor, 0);
      if (tenderSumMinor > bill.grandTotalMinor) {
        throw new AppError(
          `Payment total (${tenderSumMinor}) exceeds payable amount (${bill.grandTotalMinor}).`,
          400,
          'OVERPAYMENT_NOT_ALLOWED',
        );
      }
      if (tenderSumMinor !== bill.grandTotalMinor) {
        throw new AppError(
          `Payment total (${tenderSumMinor}) must match payable amount (${bill.grandTotalMinor}).`,
          400,
          'PAYMENT_MISMATCH',
        );
      }

      const now = new Date();
      const issueDate = todayIstDateOnly(now);

      // 6. Read ShopCreditPolicy (never lazily create inside transaction) & validate/lock customer
      //    Customer write lock MUST be acquired BEFORE inventory write locks.
      let linkedCustomer: {
        _id: mongoose.Types.ObjectId;
        name: string;
        phone: string;
        address?: { state?: string | null } | null;
        gstin?: string | null;
      } | null = null;
      let effectiveCreditPeriodDays = 0;

      if (creditTender && customerObjId) {
        const existingPolicy = await ShopCreditPolicyModel.findOne({ shopId: shopObjId }, null, {
          session,
        }).lean();
        const policy: ShopCreditPolicyDto = existingPolicy
          ? {
              shopId: existingPolicy.shopId.toString(),
              creditEnabledByDefault: existingPolicy.creditEnabledByDefault,
              defaultCreditLimitMinor: existingPolicy.defaultCreditLimitMinor ?? null,
              defaultCreditPeriodDays: existingPolicy.defaultCreditPeriodDays,
              overdueGraceDays: existingPolicy.overdueGraceDays,
              overdueAction: existingPolicy.overdueAction,
              limitExceededAction: existingPolicy.limitExceededAction,
              allowStandaloneManualUdhaar: existingPolicy.allowStandaloneManualUdhaar,
              updatedAt: existingPolicy.updatedAt.toISOString(),
            }
          : {
              shopId,
              ...DEFAULT_SHOP_CREDIT_POLICY,
              updatedAt: now.toISOString(),
            };

        const lockedCustomer = await lockCustomerInSession({
          shopId: shopObjId,
          customerId: customerObjId,
          session,
        });

        // Strict credit evaluation — overrides remain BLOCKED even if creditOverrideReason is supplied.
        const creditEval = await evaluateCustomerCreditInSession({
          shopId: shopObjId,
          customer: lockedCustomer,
          policy,
          requestedCreditMinor: creditTender.amountMinor,
          asOfDate: issueDate,
          session,
        });

        linkedCustomer = lockedCustomer;
        effectiveCreditPeriodDays = creditEval.eligibility.effectiveCreditPeriodDays;
      } else if (customerObjId) {
        // Non-credit checkout with customerId: strictly verify shop ownership (non-leaking 404).
        const ownedCustomer = await CustomerModel.findOne(
          { _id: customerObjId, shopId: shopObjId },
          { name: 1, phone: 1, address: 1, gstin: 1 },
          { session },
        ).lean();
        if (!ownedCustomer) {
          throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
        }
        linkedCustomer = ownedCustomer;
      }

      // 7. Allocate sequence numbers & deduct inventory via Phase 16 ledger helper (sorted by productId)
      const fy = getIndianFinancialYearCode(now);
      const docPrefix = bill.documentType === 'TAX_INVOICE' ? 'INV' : 'BOS';
      const [invSeq, saleSeq] = await Promise.all([
        nextSequence(shopId, fy, docPrefix, session),
        nextSequence(shopId, fy, 'SAL', session),
      ]);
      const invoiceNumber = formatInvoiceNumber(docPrefix, fy, invSeq);
      const saleNumber = formatInvoiceNumber('SAL', fy, saleSeq);

      const saleObjectId = new mongoose.Types.ObjectId();
      const invoiceObjectId = new mongoose.Types.ObjectId();

      const stockTargets = bill.lines
        .map((line, idx) => ({
          productId: line.productId,
          qtyMilli: line.qtyMilli,
          lineIndex: idx,
        }))
        .sort((a, b) => a.productId.localeCompare(b.productId));

      for (const target of stockTargets) {
        await applyStockMovementInSession({
          shopId,
          productId: target.productId,
          variantId: null,
          movementType: 'SALE',
          reasonCode: null,
          mode: 'REMOVE',
          quantityMilli: target.qtyMilli,
          actorUserId,
          referenceId: invoiceNumber,
          idempotencyKey: `${effectiveIdempotencyKey}:line:${target.lineIndex}`,
          notes: `POS sale ${invoiceNumber}`,
          session,
        });
      }

      let paymentStatus: SalePaymentStatus;
      let paymentSummary: PaymentSummaryMode;
      if (hasCreditTender) {
        if (input.tenders.length === 1) {
          paymentSummary = 'CREDIT';
          paymentStatus = 'PENDING';
        } else {
          paymentSummary = 'SPLIT';
          paymentStatus = 'PARTIAL';
        }
      } else {
        const hasManualRefTender = input.tenders.some(
          (t) => t.method === 'UPI' || t.method === 'CARD',
        );
        paymentStatus = hasManualRefTender ? 'PAID_MANUAL_REF' : 'PAID';
        paymentSummary =
          input.tenders.length > 1
            ? 'SPLIT'
            : (input.tenders[0]!.method as Exclude<PaymentMethod, 'CREDIT'>);
      }

      const customerSnapshot = linkedCustomer
        ? {
            name: linkedCustomer.name,
            phone: input.customer?.phone ?? linkedCustomer.phone ?? null,
            state: input.customer?.state ?? linkedCustomer.address?.state ?? null,
            gstin: input.customer?.gstin ?? linkedCustomer.gstin ?? null,
          }
        : {
            name: input.customer?.name?.trim() || 'Walk-in Customer',
            phone: input.customer?.phone ?? null,
            state: input.customer?.state ?? null,
            gstin: input.customer?.gstin ?? null,
          };

      // 8. Create immutable Sale document
      const [createdSale] = await SaleModel.create(
        [
          {
            _id: saleObjectId,
            shopId: shopObjId,
            saleNumber,
            invoiceId: invoiceObjectId,
            invoiceNumber,
            cashierUserId: actorObjId,
            customerId: linkedCustomer ? linkedCustomer._id : null,
            customerSnapshot,
            gstMode: input.gstMode ?? 'INCLUSIVE',
            taxConfigSnapshot: shop.taxConfig,
            placeOfSupplyState: customerSnapshot.state ?? shop.state,
            items: bill.lines.map((line, idx) => {
              const source = calcItems[idx]!;
              const unitCostSnapshotMinor = source.product.purchasePriceMinor;
              if (
                typeof unitCostSnapshotMinor !== 'number' ||
                !Number.isSafeInteger(unitCostSnapshotMinor) ||
                unitCostSnapshotMinor < 0
              ) {
                throw new AppError(
                  `Invalid purchase cost configured for product ${source.product.sku}.`,
                  409,
                  'CONFLICT',
                );
              }
              return {
                lineId: new mongoose.Types.ObjectId(),
                productId: source.product._id,
                variantId: null,
                name: source.product.name,
                sku: source.product.sku,
                hsnCode: source.product.hsnCode ?? null,
                unitCode: source.unitCode,
                qtyMilli: line.qtyMilli,
                returnedQtyMilli: 0,
                unitPriceMinor: line.unitPriceMinor,
                unitCostSnapshotMinor,
                mrpMinor: source.product.mrpMinor,
                gstPercent: line.gstPercent,
                taxInclusive: line.taxInclusive,
                lineGrossMinor: line.lineGrossMinor,
                lineDiscountMinor: line.lineDiscountMinor,
                allocatedBillDiscountMinor: line.allocatedBillDiscountMinor,
                taxableMinor: line.taxableMinor,
                cgstMinor: line.cgstMinor,
                sgstMinor: line.sgstMinor,
                igstMinor: line.igstMinor,
                lineTotalMinor: line.lineTotalMinor,
              };
            }),
            subtotalMinor: bill.subtotalMinor,
            totalDiscountMinor: bill.totalDiscountMinor,
            totalTaxableMinor: bill.totalTaxableMinor,
            totalCgstMinor: bill.totalCgstMinor,
            totalSgstMinor: bill.totalSgstMinor,
            totalIgstMinor: bill.totalIgstMinor,
            totalTaxMinor: bill.totalTaxMinor,
            roundOffMinor: bill.roundOffMinor,
            grandTotalMinor: bill.grandTotalMinor,
            paymentSummary,
            paymentStatus,
            status: 'COMPLETED',
            idempotencyKey: effectiveIdempotencyKey,
            requestHash,
            notes: input.notes ?? null,
            voidReason: null,
            completedAt: now,
          },
        ],
        { session },
      );

      if (!createdSale) {
        throw new Error('Failed to create sale record.');
      }

      // 9. Create Payment records (manual UPI/Card -> RECORDED_MANUAL; CREDIT -> CREDIT_ACCOUNT / RECORDED_CREDIT)
      await PaymentModel.create(
        input.tenders.map((t) => {
          if (t.method === 'CASH') {
            const tenderedMinor = t.tenderedMinor ?? t.amountMinor;
            const changeDueMinor = tenderedMinor - t.amountMinor;
            return {
              shopId: shopObjId,
              saleId: saleObjectId,
              invoiceNumber,
              method: 'CASH',
              verificationSource: 'CASH_COUNTER',
              status: 'SUCCEEDED',
              amountMinor: t.amountMinor,
              tenderedMinor,
              changeDueMinor,
              refundedAmountMinor: 0,
              reference: null,
              providerName: null,
              providerPaymentId: null,
              recordedByUserId: actorObjId,
              paidAt: now,
            };
          }
          if (t.method === 'CREDIT') {
            return {
              shopId: shopObjId,
              saleId: saleObjectId,
              invoiceNumber,
              method: 'CREDIT',
              verificationSource: 'CREDIT_ACCOUNT',
              status: 'RECORDED_CREDIT',
              amountMinor: t.amountMinor,
              tenderedMinor: null,
              changeDueMinor: 0,
              refundedAmountMinor: 0,
              reference: null,
              providerName: null,
              providerPaymentId: null,
              recordedByUserId: actorObjId,
              paidAt: now,
            };
          }
          return {
            shopId: shopObjId,
            saleId: saleObjectId,
            invoiceNumber,
            method: t.method,
            verificationSource: 'MANUAL_ENTRY',
            status: 'RECORDED_MANUAL',
            amountMinor: t.amountMinor,
            tenderedMinor: null,
            changeDueMinor: 0,
            refundedAmountMinor: 0,
            reference: t.reference ?? null,
            providerName: null,
            providerPaymentId: null,
            recordedByUserId: actorObjId,
            paidAt: now,
          };
        }),
        { session, ordered: true },
      );

      // 10. Create immutable Invoice snapshot
      await InvoiceModel.create(
        [
          {
            _id: invoiceObjectId,
            shopId: shopObjId,
            saleId: saleObjectId,
            invoiceNumber,
            financialYear: fy,
            documentType: bill.documentType,
            status: 'ISSUED',
            shopSnapshot: {
              name: shop.name,
              address: shop.address,
              city: shop.city,
              state: shop.state,
              pincode: shop.pincode,
              phone: shop.contactPhone,
              gstin: shop.gstin ?? null,
              taxConfig: shop.taxConfig,
            },
            customerSnapshot,
            taxSummaryBySlab: bill.taxSummaryBySlab,
            issuedAt: now,
          },
        ],
        { session },
      );

      // 11. Create CustomerReceivable & CREDIT_SALE CustomerLedgerEntry for credit portion ONLY
      if (creditTender && linkedCustomer) {
        const dueDate = deriveCustomerDueDate({
          issueDate,
          creditPeriodDays: effectiveCreditPeriodDays,
        });
        await createReceivableWithLedgerInSession({
          shopId: shopObjId,
          customerId: linkedCustomer._id,
          sourceType: 'SALE',
          sourceDocId: saleObjectId,
          invoiceNumber,
          issueDate,
          dueDate,
          principalMinor: creditTender.amountMinor,
          reason: null,
          notes: input.notes ?? `POS credit sale ${invoiceNumber}`,
          idempotencyKey: `${effectiveIdempotencyKey}:receivable`,
          requestHash,
          actorUserId: actorObjId,
          session,
        });
      }

      return { sale: createdSale.toObject() as SaleDocument, replayed: false };
    });
  } catch (error) {
    // Handle concurrent duplicate idempotency key race strictly outside the aborted transaction
    if ((error as { code?: number })?.code === 11000) {
      const prior = await SaleModel.findOne({
        shopId: shopObjId,
        idempotencyKey: effectiveIdempotencyKey,
      }).lean();
      if (prior) {
        if (prior.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different checkout payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        txResult = { sale: prior as SaleDocument, replayed: true };
      } else {
        const mapped = mapMongoDuplicateError(error);
        if (mapped) throw mapped;
        throw error;
      }
    } else {
      throw error;
    }
  }

  return {
    result: await hydrateCheckoutResponse(shopId, txResult.sale, actorRole),
    replayed: txResult.replayed,
  };
}

// --- 4. Held Bills ---

export async function createHeldBill(
  shopId: string,
  actorUserId: string,
  input: CreateHeldBillRequest,
): Promise<HeldBillDto> {
  const uniqueIds = [...new Set(input.items.map((i) => i.productId))];
  for (const id of uniqueIds) {
    if (!isObjectId(id)) {
      throw new AppError('Invalid product ID.', 400, 'VALIDATION_ERROR');
    }
  }
  const products = await ProductModel.find({
    shopId,
    _id: { $in: uniqueIds },
    isArchived: false,
    isActive: true,
  }).lean();
  const prodMap = new Map(products.map((p) => [p._id.toString(), p]));

  const lines = input.items.map((item) => {
    const product = prodMap.get(item.productId);
    if (!product) {
      throw new AppError(
        `Product ${item.productId} is unavailable or inactive.`,
        409,
        'PRODUCT_UNAVAILABLE',
      );
    }
    return {
      productId: product._id,
      variantId: null,
      nameSnapshot: product.name,
      skuSnapshot: product.sku,
      unitPriceSnapshotMinor: product.sellingPriceMinor,
      qtyMilli: toMilliUnits(item.quantity),
      lineDiscount: item.lineDiscount
        ? {
            type: item.lineDiscount.type,
            amountMinor: item.lineDiscount.type === 'FLAT' ? item.lineDiscount.amountMinor : null,
            basisPoints:
              item.lineDiscount.type === 'PERCENT' ? item.lineDiscount.basisPoints : null,
          }
        : null,
    };
  });

  const created = await HeldBillModel.create({
    shopId: new mongoose.Types.ObjectId(shopId),
    createdByUserId: new mongoose.Types.ObjectId(actorUserId),
    label: input.label ?? null,
    customerSnapshot: {
      name: input.customer?.name?.trim() || 'Walk-in Customer',
      phone: input.customer?.phone ?? null,
      state: input.customer?.state ?? null,
      gstin: input.customer?.gstin ?? null,
    },
    items: lines,
    billDiscount: input.billDiscount
      ? {
          type: input.billDiscount.type,
          amountMinor: input.billDiscount.type === 'FLAT' ? input.billDiscount.amountMinor : null,
          basisPoints:
            input.billDiscount.type === 'PERCENT' ? input.billDiscount.basisPoints : null,
        }
      : null,
    gstMode: input.gstMode ?? null,
    notes: input.notes ?? null,
    status: 'ACTIVE',
  });

  const actor = await UserModel.findById(actorUserId).lean();
  return toHeldBillDto(created.toObject() as HeldBillDocument, actor?.name ?? 'User');
}

export async function listHeldBills(
  shopId: string,
  actorUserId: string,
  actorRole: ShopRole,
): Promise<HeldBillDto[]> {
  const filter: Record<string, unknown> = {
    shopId: new mongoose.Types.ObjectId(shopId),
    status: 'ACTIVE',
    expiresAt: { $gt: new Date() },
  };
  if (actorRole === 'CASHIER') {
    filter.createdByUserId = new mongoose.Types.ObjectId(actorUserId);
  }
  const bills = await HeldBillModel.find(filter).sort({ createdAt: -1 }).lean();
  const actorIds = [...new Set(bills.map((b) => b.createdByUserId.toString()))];
  const actors = await UserModel.find({ _id: { $in: actorIds } }).lean();
  const actorMap = new Map(actors.map((a) => [a._id.toString(), a.name]));

  return bills.map((b) =>
    toHeldBillDto(b as HeldBillDocument, actorMap.get(b.createdByUserId.toString()) ?? 'User'),
  );
}

export async function resumeHeldBill(
  shopId: string,
  heldBillId: string,
  actorUserId: string,
  actorRole: ShopRole,
) {
  if (!isObjectId(heldBillId)) {
    throw new AppError('Held bill not found.', 404, 'NOT_FOUND');
  }
  const held = await HeldBillModel.findOne({ _id: heldBillId, shopId }).lean();
  if (!held) {
    throw new AppError('Held bill not found.', 404, 'NOT_FOUND');
  }
  if (actorRole === 'CASHIER' && held.createdByUserId.toString() !== actorUserId) {
    throw new AppError('You can only resume your own held bills.', 403, 'INSUFFICIENT_PERMISSION');
  }
  if (held.status !== 'ACTIVE') {
    throw new AppError('This held bill is no longer active.', 409, 'CONFLICT');
  }
  // Reject expired held bills even before MongoDB TTL sweep runs.
  if (held.expiresAt.getTime() <= Date.now()) {
    throw new AppError('This held bill has expired.', 410, 'CONFLICT');
  }

  const claimed = await HeldBillModel.findOneAndUpdate(
    { _id: heldBillId, shopId, status: 'ACTIVE', expiresAt: { $gt: new Date() } },
    { $set: { status: 'RESUMED' } },
    { returnDocument: 'after' },
  ).lean();
  if (!claimed) {
    throw new AppError(
      'Held bill could not be resumed (already used or expired).',
      409,
      'CONFLICT',
    );
  }

  const productIds = claimed.items.map((i) => i.productId);
  const [products, balances] = await Promise.all([
    ProductModel.find({ shopId, _id: { $in: productIds } }).lean(),
    InventoryBalanceModel.find({ shopId, productId: { $in: productIds }, variantId: null }).lean(),
  ]);
  const prodMap = new Map(products.map((p) => [p._id.toString(), p]));
  const balMap = new Map(balances.map((b) => [b.productId.toString(), b.quantityMilli]));

  return {
    id: claimed._id.toString(),
    label: claimed.label ?? null,
    customerSnapshot: claimed.customerSnapshot,
    gstMode: claimed.gstMode ?? null,
    notes: claimed.notes ?? null,
    billDiscount: claimed.billDiscount ?? null,
    items: claimed.items.map((item) => {
      const live = prodMap.get(item.productId.toString());
      const liveStockMilli = balMap.get(item.productId.toString()) ?? 0;
      const available = Boolean(live && !live.isArchived && live.isActive);
      const priceChanged = available && live!.sellingPriceMinor !== item.unitPriceSnapshotMinor;
      return {
        productId: item.productId.toString(),
        name: live?.name ?? item.nameSnapshot,
        sku: live?.sku ?? item.skuSnapshot,
        quantity: fromMilliUnits(item.qtyMilli),
        unitPriceSnapshotMinor: item.unitPriceSnapshotMinor,
        currentUnitPriceMinor: live?.sellingPriceMinor ?? item.unitPriceSnapshotMinor,
        priceChanged,
        available,
        currentStock: fromMilliUnits(liveStockMilli),
        lineDiscount: item.lineDiscount ?? null,
      };
    }),
  };
}

export async function cancelHeldBill(shopId: string, heldBillId: string): Promise<void> {
  if (!isObjectId(heldBillId)) {
    throw new AppError('Held bill not found.', 404, 'NOT_FOUND');
  }
  const updated = await HeldBillModel.findOneAndUpdate(
    { _id: heldBillId, shopId, status: 'ACTIVE' },
    { $set: { status: 'CANCELLED' } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) {
    throw new AppError('Active held bill not found.', 404, 'NOT_FOUND');
  }
}

// --- 5. Sales, Details & Receipts (Cashier own-sale visibility enforced!) ---

async function aggregateReturnsAndRefunds(shopId: string, saleIds: mongoose.Types.ObjectId[]) {
  const [returns, refunds] = await Promise.all([
    ReturnModel.find({ shopId, saleId: { $in: saleIds } }).lean(),
    RefundModel.find({ shopId, saleId: { $in: saleIds } }).lean(),
  ]);

  const returnedBySale = new Map<string, Map<string, number>>();
  for (const r of returns) {
    const saleKey = r.saleId.toString();
    const lineMap = returnedBySale.get(saleKey) ?? new Map<string, number>();
    for (const item of r.items) {
      const lKey = item.saleLineId.toString();
      lineMap.set(lKey, (lineMap.get(lKey) ?? 0) + item.qtyMilli);
    }
    returnedBySale.set(saleKey, lineMap);
  }

  const refundedBySale = new Map<string, number>();
  for (const ref of refunds) {
    if (ref.status === 'FAILED') continue;
    const saleKey = ref.saleId.toString();
    refundedBySale.set(saleKey, (refundedBySale.get(saleKey) ?? 0) + ref.amountMinor);
  }

  return { returnedBySale, refundedBySale, returns, refunds };
}

export async function listSales(
  shopId: string,
  actorUserId: string,
  actorRole: ShopRole,
  options: {
    search?: string;
    status?: string;
    paymentMethod?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedSalesResponse> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { shopId: new mongoose.Types.ObjectId(shopId) };
  // Approved Decision #7: Cashiers see only their own sales.
  if (actorRole === 'CASHIER') {
    filter.cashierUserId = new mongoose.Types.ObjectId(actorUserId);
  }
  if (options.paymentMethod) {
    filter.paymentSummary = options.paymentMethod;
  }
  if (options.status) {
    filter.status = options.status;
  }
  if (options.search?.trim()) {
    const escaped = escapeRegex(options.search.trim());
    filter.$or = [
      { invoiceNumber: { $regex: escaped, $options: 'i' } },
      { saleNumber: { $regex: escaped, $options: 'i' } },
      { 'customerSnapshot.name': { $regex: escaped, $options: 'i' } },
      { 'customerSnapshot.phone': { $regex: escaped, $options: 'i' } },
    ];
  }

  const [total, sales] = await Promise.all([
    SaleModel.countDocuments(filter),
    SaleModel.find(filter).sort({ completedAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const saleIds = sales.map((s) => s._id);
  const cashierIds = [...new Set(sales.map((s) => s.cashierUserId.toString()))];
  const [cashiers, agg] = await Promise.all([
    UserModel.find({ _id: { $in: cashierIds } }).lean(),
    aggregateReturnsAndRefunds(shopId, saleIds),
  ]);
  const cashierMap = new Map(cashiers.map((c) => [c._id.toString(), c.name]));

  const includeCostSnapshot = roleHasPermission(actorRole, 'reports.read');

  return {
    items: sales.map((s) =>
      toSaleDto(
        s as SaleDocument,
        cashierMap.get(s.cashierUserId.toString()) ?? 'User',
        agg.returnedBySale.get(s._id.toString()) ?? new Map(),
        agg.refundedBySale.get(s._id.toString()) ?? 0,
        includeCostSnapshot,
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getSaleDetails(
  shopId: string,
  saleId: string,
  actorUserId: string,
  actorRole: ShopRole,
) {
  if (!isObjectId(saleId)) {
    throw new AppError('Sale not found.', 404, 'NOT_FOUND');
  }
  const sale = await SaleModel.findOne({ _id: saleId, shopId }).lean();
  if (!sale) {
    throw new AppError('Sale not found.', 404, 'NOT_FOUND');
  }
  // Enforce Cashier own-sale visibility on individual endpoints too!
  if (actorRole === 'CASHIER' && sale.cashierUserId.toString() !== actorUserId) {
    throw new AppError(
      'You do not have permission to view this sale.',
      403,
      'INSUFFICIENT_PERMISSION',
    );
  }

  const [invoice, payments, agg] = await Promise.all([
    InvoiceModel.findOne({ _id: sale.invoiceId, shopId }).lean(),
    PaymentModel.find({ shopId, saleId: sale._id }).sort({ paidAt: 1 }).lean(),
    aggregateReturnsAndRefunds(shopId, [sale._id]),
  ]);

  const userIds = [
    ...new Set([
      sale.cashierUserId.toString(),
      ...payments.map((p) => p.recordedByUserId.toString()),
      ...agg.returns.map((r) => r.processedByUserId.toString()),
      ...agg.refunds.map((r) => r.processedByUserId.toString()),
    ]),
  ];
  const users = await UserModel.find({ _id: { $in: userIds } }).lean();
  const userMap = new Map(users.map((u) => [u._id.toString(), u.name]));

  const refundedByPayment = new Map<string, number>();
  for (const ref of agg.refunds) {
    if (ref.status === 'FAILED' || !ref.paymentId) continue;
    const key = ref.paymentId.toString();
    refundedByPayment.set(key, (refundedByPayment.get(key) ?? 0) + ref.amountMinor);
  }

  const includeCostSnapshot = roleHasPermission(actorRole, 'reports.read');

  return {
    sale: toSaleDto(
      sale as SaleDocument,
      userMap.get(sale.cashierUserId.toString()) ?? 'User',
      agg.returnedBySale.get(sale._id.toString()) ?? new Map(),
      agg.refundedBySale.get(sale._id.toString()) ?? 0,
      includeCostSnapshot,
    ),
    invoice: invoice ? toInvoiceDto(invoice as InvoiceDocument) : null,
    payments: payments.map((p) =>
      toPaymentDto(
        p as PaymentDocument,
        userMap.get(p.recordedByUserId.toString()) ?? 'User',
        refundedByPayment.get(p._id.toString()) ?? 0,
      ),
    ),
    returns: agg.returns.map((r) =>
      toReturnDto(
        r as ReturnDocument,
        userMap.get(r.processedByUserId.toString()) ?? 'User',
        includeCostSnapshot,
      ),
    ),
    refunds: agg.refunds.map((r) =>
      toRefundDto(r as RefundDocument, userMap.get(r.processedByUserId.toString()) ?? 'User'),
    ),
  };
}

export async function getReceiptData(
  shopId: string,
  saleId: string,
  actorUserId: string,
  actorRole: ShopRole,
) {
  const details = await getSaleDetails(shopId, saleId, actorUserId, actorRole);
  if (!details.invoice) {
    throw new AppError('Invoice not found for this sale.', 404, 'NOT_FOUND');
  }
  return {
    invoice: details.invoice,
    sale: details.sale,
    payments: details.payments,
  };
}

// --- 6. Returns & Refunds (Zero Mutation of Original Completed Sale!) ---

export async function createReturn(
  shopId: string,
  saleId: string,
  actorUserId: string,
  actorRole: ShopRole,
  input: CreateReturnRequest,
): Promise<{
  returnRecord: ReturnDto;
  refundRecord: RefundDto | null;
  refunds: RefundDto[];
  replayed: boolean;
}> {
  if (!isObjectId(saleId)) {
    throw new AppError('Sale not found.', 404, 'NOT_FOUND');
  }
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const saleObjId = new mongoose.Types.ObjectId(saleId);
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);
  const effectiveKey = input.idempotencyKey?.trim() || crypto.randomUUID();
  const returnRequestHash = canonicalHash({
    saleId,
    items: input.items.map((i) => ({
      saleLineId: i.saleLineId,
      quantity: i.quantity,
      restockable: i.restockable,
      condition: i.condition,
    })),
    reasonCode: input.reasonCode,
    notes: input.notes ?? null,
    refundMethod: input.refundMethod ?? null,
    refundReference: input.refundReference ?? null,
    excessRefundSettlement: input.excessRefundSettlement ?? null,
  });

  const pickPrimaryRefund = (list: RefundDocument[]): RefundDocument | null => {
    if (list.length === 0) return null;
    return list.find((r) => r.method !== 'KHATA_ADJUSTMENT') ?? list[0] ?? null;
  };

  let txResult: {
    retDoc: ReturnDocument;
    refDocs: RefundDocument[];
    replayed: boolean;
  };

  try {
    txResult = await runInStrictTransaction(async (session) => {
      // 1. Idempotency check & requestHash validation inside transaction
      const priorReturn = await ReturnModel.findOne(
        { shopId: shopObjId, idempotencyKey: effectiveKey },
        null,
        { session },
      ).lean();
      if (priorReturn) {
        if (
          priorReturn.saleId.toString() !== saleId ||
          (priorReturn.requestHash && priorReturn.requestHash !== returnRequestHash)
        ) {
          throw new AppError(
            'This idempotency key was already used for a different sale return.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const linkedRefunds = await RefundModel.find(
          { shopId: shopObjId, returnId: priorReturn._id },
          null,
          {
            session,
          },
        )
          .sort({ processedAt: 1, _id: 1 })
          .lean();
        return {
          retDoc: priorReturn as ReturnDocument,
          refDocs: linkedRefunds as RefundDocument[],
          replayed: true,
        };
      }

      // 2. Load & validate Sale belonging to shopId
      const sale = await SaleModel.findOne({ _id: saleObjId, shopId: shopObjId }, null, {
        session,
      }).lean();
      if (!sale) {
        throw new AppError('Sale not found.', 404, 'NOT_FOUND');
      }
      if (sale.status === 'VOIDED') {
        throw new AppError('Voided sales cannot be returned.', 409, 'SALE_NOT_RETURNABLE');
      }

      // 3. Acquire Customer lock BEFORE re-reading receivable/returns/refunds or locking inventory
      const saleCustomerId = sale.customerId ?? null;
      if (saleCustomerId) {
        await lockCustomerInSession({
          shopId: shopObjId,
          customerId: saleCustomerId,
          session,
        });
      }

      // 4. Re-read linked receivable, prior returns, payments, and prior refunds inside session
      const [existingReturns, linkedReceivable, salePayments, priorRefunds] = await Promise.all([
        ReturnModel.find({ shopId: shopObjId, saleId: saleObjId }, null, { session }).lean(),
        saleCustomerId
          ? CustomerReceivableModel.findOne(
              { shopId: shopObjId, sourceType: 'SALE', sourceDocId: saleObjId },
              null,
              { session },
            ).exec()
          : Promise.resolve(null),
        PaymentModel.find({ shopId: shopObjId, saleId: saleObjId }, null, { session }).lean(),
        RefundModel.find(
          { shopId: shopObjId, saleId: saleObjId, status: { $ne: 'FAILED' } },
          null,
          { session },
        ).lean(),
      ]);

      if (
        linkedReceivable &&
        (!saleCustomerId || linkedReceivable.customerId.toString() !== saleCustomerId.toString())
      ) {
        throw new AppError('Linked receivable does not match the sale customer.', 404, 'NOT_FOUND');
      }

      // Aggregate prior returned qty, line total, and tax per line for exact last-paisa conservation
      const alreadyReturnedQty = new Map<string, number>();
      const alreadyReturnedMinor = new Map<string, number>();
      const alreadyReturnedTax = new Map<string, number>();
      for (const r of existingReturns) {
        for (const item of r.items) {
          const key = item.saleLineId.toString();
          alreadyReturnedQty.set(key, (alreadyReturnedQty.get(key) ?? 0) + item.qtyMilli);
          alreadyReturnedMinor.set(
            key,
            (alreadyReturnedMinor.get(key) ?? 0) + item.refundLineTotalMinor,
          );
          alreadyReturnedTax.set(key, (alreadyReturnedTax.get(key) ?? 0) + item.refundTaxMinor);
        }
      }

      const saleLineMap = new Map(sale.items.map((l) => [l.lineId.toString(), l]));
      let totalRefundMinor = 0;
      let totalTaxReversalMinor = 0;

      // Track cumulative qty/minor/tax within this request too (prevents split-line drift/over-return).
      const returnItems = input.items.map((reqItem) => {
        if (reqItem.condition === 'DAMAGED' && reqItem.restockable) {
          throw new AppError(
            'Damaged items cannot be restocked into sellable inventory.',
            400,
            'VALIDATION_ERROR',
          );
        }
        const saleLine = saleLineMap.get(reqItem.saleLineId);
        if (!saleLine) {
          throw new AppError(
            `Sale line ${reqItem.saleLineId} not found on this sale.`,
            404,
            'NOT_FOUND',
          );
        }
        const qtyMilli = toMilliUnits(reqItem.quantity);
        const prevQty = alreadyReturnedQty.get(reqItem.saleLineId) ?? 0;
        if (prevQty + qtyMilli > saleLine.qtyMilli) {
          throw new AppError(
            `Return quantity exceeds remaining returnable quantity for ${saleLine.name}.`,
            409,
            'RETURN_QTY_EXCEEDED',
          );
        }

        const prevMinor = alreadyReturnedMinor.get(reqItem.saleLineId) ?? 0;
        const prevTax = alreadyReturnedTax.get(reqItem.saleLineId) ?? 0;
        const lineTaxMinor = saleLine.cgstMinor + saleLine.sgstMinor + saleLine.igstMinor;

        const refundLineTotalMinor = computeProportionalReturnMinor({
          originalMinor: saleLine.lineTotalMinor,
          alreadyReturnedMinor: prevMinor,
          originalQtyMilli: saleLine.qtyMilli,
          alreadyReturnedQtyMilli: prevQty,
          returnQtyMilli: qtyMilli,
        });
        const refundTaxMinor = computeProportionalReturnMinor({
          originalMinor: lineTaxMinor,
          alreadyReturnedMinor: prevTax,
          originalQtyMilli: saleLine.qtyMilli,
          alreadyReturnedQtyMilli: prevQty,
          returnQtyMilli: qtyMilli,
        });

        alreadyReturnedQty.set(reqItem.saleLineId, prevQty + qtyMilli);
        alreadyReturnedMinor.set(reqItem.saleLineId, prevMinor + refundLineTotalMinor);
        alreadyReturnedTax.set(reqItem.saleLineId, prevTax + refundTaxMinor);

        totalRefundMinor += refundLineTotalMinor;
        totalTaxReversalMinor += refundTaxMinor;

        return {
          saleLineId: saleLine.lineId,
          productId: saleLine.productId,
          variantId: saleLine.variantId ?? null,
          qtyMilli,
          refundLineTotalMinor,
          refundTaxMinor,
          ...(typeof saleLine.unitCostSnapshotMinor === 'number'
            ? { unitCostSnapshotMinor: saleLine.unitCostSnapshotMinor }
            : {}),
          restockable: reqItem.restockable,
          condition: reqItem.condition,
        };
      });

      // 5. Compute & validate refund / Khata allocation BEFORE writing Return or stock movements
      let khataAdjustmentMinor = 0;
      let excessPayoutMinor = 0;
      let excessPayoutMethod: Exclude<CreateReturnRequest['refundMethod'], undefined> | null = null;
      let excessAdvanceMinor = 0;

      if (linkedReceivable && totalRefundMinor > 0) {
        const checkoutCollectedMinor = salePayments
          .filter(
            (p) =>
              p.method !== 'CREDIT' &&
              p.status !== 'FAILED' &&
              p.status !== 'CANCELLED' &&
              p.status !== 'INITIATED' &&
              p.status !== 'PENDING',
          )
          .reduce((acc, p) => acc + p.amountMinor, 0);
        const totalCollectedPaidMinor = checkoutCollectedMinor + linkedReceivable.paidMinor;
        const priorNonKhataRefundedMinor = priorRefunds
          .filter((r) => r.method !== 'KHATA_ADJUSTMENT')
          .reduce((acc, r) => acc + r.amountMinor, 0);

        const wantsAdvance =
          input.excessRefundSettlement === 'CUSTOMER_ADVANCE' ||
          input.refundMethod === 'CUSTOMER_ADVANCE';
        const wantsCashOrManualPayout =
          input.refundMethod !== undefined &&
          input.refundMethod !== 'KHATA_ADJUSTMENT' &&
          input.refundMethod !== 'CUSTOMER_ADVANCE';

        const alloc = calculateCreditReturnAllocation({
          totalReturnMinor: totalRefundMinor,
          receivableOutstandingMinor: linkedReceivable.outstandingMinor,
          totalCollectedPaidMinor,
          priorNonKhataRefundedMinor,
          excessSettlement: wantsAdvance ? 'CUSTOMER_ADVANCE' : 'ORIGINAL_METHOD',
        });

        khataAdjustmentMinor = alloc.khataAdjustmentMinor;

        if (wantsCashOrManualPayout) {
          if (alloc.remainingEligibleMinor <= 0) {
            throw new AppError(
              'Outstanding Khata receivable must be reduced first; no cash or manual refund is eligible for this return.',
              409,
              'REFUND_EXCEEDS_PAID',
            );
          }
          if (!roleHasPermission(actorRole, 'pos.refunds.process')) {
            throw new AppError(
              'You do not have permission to process refunds.',
              403,
              'INSUFFICIENT_PERMISSION',
            );
          }
          excessPayoutMinor = alloc.originalRefundPayoutMinor;
          excessPayoutMethod = input.refundMethod!;
        } else if (wantsAdvance) {
          if (alloc.remainingEligibleMinor <= 0) {
            throw new AppError(
              'No excess amount remains after reducing the outstanding Khata receivable; no customer advance can be created.',
              409,
              'REFUND_EXCEEDS_PAID',
            );
          }
          if (!roleHasPermission(actorRole, 'pos.refunds.process')) {
            throw new AppError(
              'You do not have permission to create customer advances.',
              403,
              'INSUFFICIENT_PERMISSION',
            );
          }
          excessAdvanceMinor = alloc.customerAdvanceCreatedMinor;
        }
      } else if (!linkedReceivable && input.refundMethod && totalRefundMinor > 0) {
        if (input.refundMethod === 'KHATA_ADJUSTMENT') {
          throw new AppError(
            'KHATA_ADJUSTMENT is only allowed for returns against credit-funded sales.',
            400,
            'VALIDATION_ERROR',
          );
        }
        if (!roleHasPermission(actorRole, 'pos.refunds.process')) {
          throw new AppError(
            'You do not have permission to process refunds or create customer advances.',
            403,
            'INSUFFICIENT_PERMISSION',
          );
        }
        if (input.refundMethod === 'CUSTOMER_ADVANCE') {
          if (!saleCustomerId) {
            throw new AppError(
              'A linked customer is required to convert a refund into customer advance.',
              400,
              'CUSTOMER_REQUIRED_FOR_CREDIT',
            );
          }
          const priorRefundSum = priorRefunds.reduce((acc, r) => acc + r.amountMinor, 0);
          if (priorRefundSum + totalRefundMinor > sale.grandTotalMinor) {
            throw new AppError(
              'Total refunds cannot exceed the original sale grand total.',
              409,
              'REFUND_EXCEEDS_PAID',
            );
          }
          excessAdvanceMinor = totalRefundMinor;
        } else {
          const priorRefundSum = priorRefunds.reduce((acc, r) => acc + r.amountMinor, 0);
          if (priorRefundSum + totalRefundMinor > sale.grandTotalMinor) {
            throw new AppError(
              'Total refunds cannot exceed the original sale grand total.',
              409,
              'REFUND_EXCEEDS_PAID',
            );
          }
          excessPayoutMinor = totalRefundMinor;
          excessPayoutMethod = input.refundMethod;
        }
      }

      // 6. Increment RET counter & persist immutable Return
      const now = new Date();
      const issueDate = todayIstDateOnly(now);
      const fy = getIndianFinancialYearCode(now);
      const retSeq = await nextSequence(shopId, fy, 'RET', session);
      const returnNumber = formatInvoiceNumber('RET', fy, retSeq);

      const [createdReturn] = await ReturnModel.create(
        [
          {
            shopId: shopObjId,
            saleId: sale._id,
            invoiceId: sale.invoiceId,
            returnNumber,
            processedByUserId: actorObjId,
            items: returnItems,
            reasonCode: input.reasonCode,
            notes: input.notes ?? null,
            totalRefundMinor,
            totalTaxReversalMinor,
            idempotencyKey: effectiveKey,
            requestHash: returnRequestHash,
          },
        ],
        { session },
      );

      if (!createdReturn) {
        throw new Error('Failed to create return record.');
      }

      // 7. Restock ONLY eligible sellable items (sorted deterministically by productId ASC)
      const restockItems = returnItems
        .map((item, idx) => ({ item, idx }))
        .filter((x) => x.item.restockable && x.item.condition === 'SELLABLE')
        .sort((a, b) => a.item.productId.toString().localeCompare(b.item.productId.toString()));

      for (const target of restockItems) {
        await applyStockMovementInSession({
          shopId,
          productId: target.item.productId.toString(),
          variantId: target.item.variantId ? target.item.variantId.toString() : null,
          movementType: 'CUSTOMER_RETURN',
          reasonCode: null,
          mode: 'ADD',
          quantityMilli: target.item.qtyMilli,
          actorUserId,
          referenceId: returnNumber,
          idempotencyKey: `${effectiveKey}:restock:${target.idx}`,
          notes: `Restock from return ${returnNumber}`,
          session,
        });
      }

      // 8. Apply Priority 1 Khata adjustment + Priority 2 excess payout/advance
      const createdRefunds: RefundDocument[] = [];

      if (khataAdjustmentMinor > 0 && linkedReceivable && saleCustomerId) {
        linkedReceivable.returnedMinor += khataAdjustmentMinor;
        linkedReceivable.outstandingMinor -= khataAdjustmentMinor;
        const settled =
          linkedReceivable.paidMinor +
          linkedReceivable.returnedMinor +
          linkedReceivable.adjustedDownMinor;
        linkedReceivable.status =
          linkedReceivable.outstandingMinor === 0
            ? 'SETTLED'
            : settled > 0
              ? 'PARTIALLY_PAID'
              : 'OPEN';
        await linkedReceivable.save({ session });

        await CustomerLedgerEntryModel.create(
          [
            {
              shopId: shopObjId,
              customerId: saleCustomerId,
              entryType: 'SALES_RETURN',
              direction: 'CREDIT_RECEIVABLE',
              signedAmountMinor: -khataAdjustmentMinor,
              currency: 'INR',
              entryDate: issueDate,
              sourceDocType: 'RETURN',
              sourceDocId: createdReturn._id,
              sourceDocRef: returnNumber,
              notes: input.notes ?? `Sales return adjustment ${returnNumber}`,
              createdBy: actorObjId,
            },
          ],
          { session },
        );

        const [khataRefDoc] = await RefundModel.create(
          [
            {
              shopId: shopObjId,
              saleId: sale._id,
              returnId: createdReturn._id,
              paymentId: null,
              refundReference: `REF-${returnNumber}-KHATA`,
              method: 'KHATA_ADJUSTMENT',
              status: 'APPLIED_TO_KHATA',
              amountMinor: khataAdjustmentMinor,
              externalRef: null,
              processedByUserId: actorObjId,
              idempotencyKey: `${effectiveKey}:khata`,
              processedAt: now,
            },
          ],
          { session },
        );
        if (khataRefDoc) {
          createdRefunds.push(khataRefDoc.toObject() as RefundDocument);
        }
      }

      if (excessAdvanceMinor > 0 && saleCustomerId) {
        await createReturnAdvancePaymentInSession({
          shopId: shopObjId,
          customerId: saleCustomerId,
          amountMinor: excessAdvanceMinor,
          paymentDate: issueDate,
          returnNumber,
          notes: input.notes ?? null,
          idempotencyKey: `${effectiveKey}:ret-advance`,
          requestHash: returnRequestHash,
          actorUserId: actorObjId,
          session,
        });

        const [advRefDoc] = await RefundModel.create(
          [
            {
              shopId: shopObjId,
              saleId: sale._id,
              returnId: createdReturn._id,
              paymentId: null,
              refundReference: `REF-${returnNumber}-ADV`,
              method: 'CUSTOMER_ADVANCE',
              status: 'APPLIED_TO_KHATA',
              amountMinor: excessAdvanceMinor,
              externalRef: null,
              processedByUserId: actorObjId,
              idempotencyKey: `${effectiveKey}:advance`,
              processedAt: now,
            },
          ],
          { session },
        );
        if (advRefDoc) {
          createdRefunds.push(advRefDoc.toObject() as RefundDocument);
        }
      } else if (excessPayoutMinor > 0 && excessPayoutMethod) {
        const [refDoc] = await RefundModel.create(
          [
            {
              shopId: shopObjId,
              saleId: sale._id,
              returnId: createdReturn._id,
              paymentId: null,
              refundReference: `REF-${returnNumber}`,
              method: excessPayoutMethod,
              status: excessPayoutMethod === 'CASH' ? 'SUCCEEDED' : 'RECORDED_MANUAL',
              amountMinor: excessPayoutMinor,
              externalRef: input.refundReference ?? null,
              processedByUserId: actorObjId,
              idempotencyKey: `${effectiveKey}:refund`,
              processedAt: now,
            },
          ],
          { session },
        );
        if (refDoc) {
          createdRefunds.push(refDoc.toObject() as RefundDocument);
        }
      }

      return {
        retDoc: createdReturn.toObject() as ReturnDocument,
        refDocs: createdRefunds,
        replayed: false,
      };
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      const prior = await ReturnModel.findOne({
        shopId: shopObjId,
        idempotencyKey: effectiveKey,
      }).lean();
      if (prior) {
        if (
          prior.saleId.toString() !== saleId ||
          (prior.requestHash && prior.requestHash !== returnRequestHash)
        ) {
          throw new AppError(
            'This idempotency key was already used for a different sale return.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const refs = await RefundModel.find({ shopId: shopObjId, returnId: prior._id })
          .sort({ processedAt: 1, _id: 1 })
          .lean();
        txResult = {
          retDoc: prior as ReturnDocument,
          refDocs: refs as RefundDocument[],
          replayed: true,
        };
      } else {
        throw error;
      }
    } else {
      throw error;
    }
  }

  const actor = await UserModel.findById(actorUserId).lean();
  const actorName = actor?.name ?? 'User';
  const refundDtos = txResult.refDocs.map((d) => toRefundDto(d, actorName));
  const primary = pickPrimaryRefund(txResult.refDocs);
  const includeCostSnapshot = roleHasPermission(actorRole, 'reports.read');
  return {
    replayed: txResult.replayed,
    returnRecord: toReturnDto(txResult.retDoc, actorName, includeCostSnapshot),
    refundRecord: primary ? toRefundDto(primary, actorName) : null,
    refunds: refundDtos,
  };
}

export async function createRefund(
  shopId: string,
  returnId: string,
  actorUserId: string,
  input: CreateRefundRequest,
): Promise<{ refund: RefundDto; replayed: boolean }> {
  if (!isObjectId(returnId)) {
    throw new AppError('Return not found.', 404, 'NOT_FOUND');
  }
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const returnObjId = new mongoose.Types.ObjectId(returnId);
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);
  const effectiveKey = input.idempotencyKey?.trim() || crypto.randomUUID();
  const expectedRef = input.externalRef ?? null;

  const assertRefundReplayMatch = (prior: RefundDocument) => {
    if (
      prior.returnId.toString() !== returnId ||
      prior.method !== input.method ||
      prior.amountMinor !== input.amountMinor ||
      (prior.externalRef ?? null) !== expectedRef
    ) {
      throw new AppError(
        'This idempotency key was already used for a different refund payload.',
        409,
        'IDEMPOTENCY_KEY_REUSED',
      );
    }
  };

  let txResult: { doc: RefundDocument; replayed: boolean };
  try {
    txResult = await runInStrictTransaction(async (session) => {
      const prior = await RefundModel.findOne(
        { shopId: shopObjId, idempotencyKey: effectiveKey },
        null,
        { session },
      ).lean();
      if (prior) {
        assertRefundReplayMatch(prior as RefundDocument);
        return { doc: prior as RefundDocument, replayed: true };
      }

      const ret = await ReturnModel.findOne({ _id: returnObjId, shopId: shopObjId }, null, {
        session,
      }).lean();
      if (!ret) {
        throw new AppError('Return not found.', 404, 'NOT_FOUND');
      }
      const sale = await SaleModel.findOne({ _id: ret.saleId, shopId: shopObjId }, null, {
        session,
      }).lean();
      if (!sale) {
        throw new AppError('Original sale not found.', 404, 'NOT_FOUND');
      }

      // Lock customer BEFORE re-reading receivable/payments/refunds when customer-linked
      const saleCustomerId = sale.customerId ?? null;
      if (saleCustomerId) {
        await lockCustomerInSession({
          shopId: shopObjId,
          customerId: saleCustomerId,
          session,
        });
      }

      const [retRefunds, saleRefunds, linkedReceivable, salePayments] = await Promise.all([
        RefundModel.find(
          { shopId: shopObjId, returnId: ret._id, status: { $ne: 'FAILED' } },
          null,
          { session },
        ).lean(),
        RefundModel.find({ shopId: shopObjId, saleId: sale._id, status: { $ne: 'FAILED' } }, null, {
          session,
        }).lean(),
        saleCustomerId
          ? CustomerReceivableModel.findOne(
              { shopId: shopObjId, sourceType: 'SALE', sourceDocId: sale._id },
              null,
              { session },
            ).exec()
          : Promise.resolve(null),
        PaymentModel.find({ shopId: shopObjId, saleId: sale._id }, null, { session }).lean(),
      ]);

      if (
        linkedReceivable &&
        (!saleCustomerId || linkedReceivable.customerId.toString() !== saleCustomerId.toString())
      ) {
        throw new AppError('Linked receivable does not match the sale customer.', 404, 'NOT_FOUND');
      }

      const retRefundedSum = retRefunds.reduce((a, r) => a + r.amountMinor, 0);
      const saleRefundedSum = saleRefunds.reduce((a, r) => a + r.amountMinor, 0);

      if (
        retRefundedSum + input.amountMinor > ret.totalRefundMinor ||
        saleRefundedSum + input.amountMinor > sale.grandTotalMinor
      ) {
        throw new AppError(
          'Refund amount exceeds remaining refundable amount.',
          409,
          'REFUND_EXCEEDS_PAID',
        );
      }

      const now = new Date();
      const issueDate = todayIstDateOnly(now);

      if (input.method === 'KHATA_ADJUSTMENT') {
        if (!linkedReceivable || !saleCustomerId) {
          throw new AppError(
            'KHATA_ADJUSTMENT is only allowed for returns against credit-funded sales.',
            400,
            'VALIDATION_ERROR',
          );
        }
        if (input.amountMinor > linkedReceivable.outstandingMinor) {
          throw new AppError(
            'Khata adjustment exceeds the remaining outstanding receivable amount.',
            409,
            'REFUND_EXCEEDS_PAID',
          );
        }

        linkedReceivable.returnedMinor += input.amountMinor;
        linkedReceivable.outstandingMinor -= input.amountMinor;
        const settled =
          linkedReceivable.paidMinor +
          linkedReceivable.returnedMinor +
          linkedReceivable.adjustedDownMinor;
        linkedReceivable.status =
          linkedReceivable.outstandingMinor === 0
            ? 'SETTLED'
            : settled > 0
              ? 'PARTIALLY_PAID'
              : 'OPEN';
        await linkedReceivable.save({ session });

        await CustomerLedgerEntryModel.create(
          [
            {
              shopId: shopObjId,
              customerId: saleCustomerId,
              entryType: 'SALES_RETURN',
              direction: 'CREDIT_RECEIVABLE',
              signedAmountMinor: -input.amountMinor,
              currency: 'INR',
              entryDate: issueDate,
              sourceDocType: 'RETURN',
              sourceDocId: ret._id,
              sourceDocRef: ret.returnNumber,
              notes: `Standalone Khata return adjustment ${ret.returnNumber}`,
              createdBy: actorObjId,
            },
          ],
          { session },
        );
      } else {
        // Standalone non-Khata refund or CUSTOMER_ADVANCE: cannot bypass Priority 1 Khata reduction!
        if (linkedReceivable) {
          if (linkedReceivable.outstandingMinor > 0) {
            throw new AppError(
              'Outstanding Khata receivable must be reduced before issuing a non-Khata refund or customer advance.',
              409,
              'REFUND_EXCEEDS_PAID',
            );
          }

          const checkoutCollectedMinor = salePayments
            .filter(
              (p) =>
                p.method !== 'CREDIT' &&
                p.status !== 'FAILED' &&
                p.status !== 'CANCELLED' &&
                p.status !== 'INITIATED' &&
                p.status !== 'PENDING',
            )
            .reduce((acc, p) => acc + p.amountMinor, 0);
          const totalCollectedPaidMinor = checkoutCollectedMinor + linkedReceivable.paidMinor;
          const priorNonKhataRefundedMinor = saleRefunds
            .filter((r) => r.method !== 'KHATA_ADJUSTMENT')
            .reduce((acc, r) => acc + r.amountMinor, 0);

          if (priorNonKhataRefundedMinor + input.amountMinor > totalCollectedPaidMinor) {
            throw new AppError(
              'Refund exceeds genuinely collected non-credit payment amount.',
              409,
              'REFUND_EXCEEDS_PAID',
            );
          }
        }

        if (input.method === 'CUSTOMER_ADVANCE') {
          if (!saleCustomerId) {
            throw new AppError(
              'A linked customer is required to convert a refund into customer advance.',
              400,
              'CUSTOMER_REQUIRED_FOR_CREDIT',
            );
          }
          await createReturnAdvancePaymentInSession({
            shopId: shopObjId,
            customerId: saleCustomerId,
            amountMinor: input.amountMinor,
            paymentDate: issueDate,
            returnNumber: ret.returnNumber,
            notes: input.externalRef ?? null,
            idempotencyKey: `${effectiveKey}:ret-advance`,
            requestHash: canonicalHash({
              returnId,
              method: input.method,
              amountMinor: input.amountMinor,
              externalRef: expectedRef,
            }),
            actorUserId: actorObjId,
            session,
          });
        }
      }

      const refStatus =
        input.method === 'KHATA_ADJUSTMENT' || input.method === 'CUSTOMER_ADVANCE'
          ? 'APPLIED_TO_KHATA'
          : input.method === 'CASH'
            ? 'SUCCEEDED'
            : 'RECORDED_MANUAL';

      const refNum = `REF-${ret.returnNumber}-${retRefunds.length + 1}`;
      const [created] = await RefundModel.create(
        [
          {
            shopId: shopObjId,
            saleId: sale._id,
            returnId: ret._id,
            paymentId:
              input.paymentId && isObjectId(input.paymentId)
                ? new mongoose.Types.ObjectId(input.paymentId)
                : null,
            refundReference: refNum,
            method: input.method,
            status: refStatus,
            amountMinor: input.amountMinor,
            externalRef: expectedRef,
            processedByUserId: actorObjId,
            idempotencyKey: effectiveKey,
            processedAt: now,
          },
        ],
        { session },
      );

      if (!created) {
        throw new Error('Failed to create refund record.');
      }
      return { doc: created.toObject() as RefundDocument, replayed: false };
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      const prior = await RefundModel.findOne({
        shopId: shopObjId,
        idempotencyKey: effectiveKey,
      }).lean();
      if (prior) {
        assertRefundReplayMatch(prior as RefundDocument);
        txResult = { doc: prior as RefundDocument, replayed: true };
      } else {
        throw error;
      }
    } else {
      throw error;
    }
  }

  const actor = await UserModel.findById(actorUserId).lean();
  return {
    replayed: txResult.replayed,
    refund: toRefundDto(txResult.doc, actor?.name ?? 'User'),
  };
}

export async function listReturns(
  shopId: string,
  options: { saleId?: string; page?: number; limit?: number; actorRole?: ShopRole },
): Promise<PaginatedReturnsResponse> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { shopId: new mongoose.Types.ObjectId(shopId) };
  if (options.saleId && isObjectId(options.saleId)) {
    filter.saleId = new mongoose.Types.ObjectId(options.saleId);
  }

  const [total, returns] = await Promise.all([
    ReturnModel.countDocuments(filter),
    ReturnModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);
  const actorIds = [...new Set(returns.map((r) => r.processedByUserId.toString()))];
  const actors = await UserModel.find({ _id: { $in: actorIds } }).lean();
  const actorMap = new Map(actors.map((a) => [a._id.toString(), a.name]));
  const includeCostSnapshot = options.actorRole
    ? roleHasPermission(options.actorRole, 'reports.read')
    : false;

  return {
    items: returns.map((r) =>
      toReturnDto(
        r as ReturnDocument,
        actorMap.get(r.processedByUserId.toString()) ?? 'User',
        includeCostSnapshot,
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// --- 7. Payments Ledger & Safe CSV Export ---

export async function listPayments(
  shopId: string,
  actorUserId: string,
  actorRole: ShopRole,
  options: { method?: string; status?: string; page?: number; limit?: number },
): Promise<PaginatedPaymentsResponse> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { shopId: new mongoose.Types.ObjectId(shopId) };
  if (actorRole === 'CASHIER') {
    filter.recordedByUserId = new mongoose.Types.ObjectId(actorUserId);
  }
  if (options.method) filter.method = options.method;
  if (options.status) filter.status = options.status;

  const [total, payments, allShopPayments, allRefunds] = await Promise.all([
    PaymentModel.countDocuments(filter),
    PaymentModel.find(filter).sort({ paidAt: -1 }).skip(skip).limit(limit).lean(),
    PaymentModel.find(
      actorRole === 'CASHIER' ? { shopId, recordedByUserId: actorUserId } : { shopId },
    ).lean(),
    RefundModel.find(
      actorRole === 'CASHIER'
        ? {
            shopId,
            processedByUserId: actorUserId,
            status: { $in: ['SUCCEEDED', 'RECORDED_MANUAL', 'APPLIED_TO_KHATA'] },
          }
        : {
            shopId,
            status: { $in: ['SUCCEEDED', 'RECORDED_MANUAL', 'APPLIED_TO_KHATA'] },
          },
    ).lean(),
  ]);

  let cashBig = 0n;
  let upiBig = 0n;
  let cardBig = 0n;
  let creditBig = 0n;
  let pendingBig = 0n;

  for (const p of allShopPayments) {
    if (p.status === 'PENDING' || p.status === 'INITIATED') {
      pendingBig += BigInt(p.amountMinor);
      continue;
    }
    if (
      p.status !== 'SUCCEEDED' &&
      p.status !== 'RECORDED_MANUAL' &&
      p.status !== 'RECORDED_CREDIT' &&
      p.status !== 'PARTIALLY_REFUNDED' &&
      p.status !== 'REFUNDED'
    ) {
      continue;
    }
    const amt = BigInt(p.amountMinor);
    if (p.method === 'CASH') cashBig += amt;
    if (p.method === 'UPI') upiBig += amt;
    if (p.method === 'CARD') cardBig += amt;
    if (p.method === 'CREDIT') creditBig += amt;
  }

  let refundPayoutsBig = 0n;
  let khataAdjustmentsBig = 0n;
  let customerAdvancesBig = 0n;
  for (const r of allRefunds) {
    const amt = BigInt(r.amountMinor);
    if (r.method === 'KHATA_ADJUSTMENT') {
      if (r.status === 'APPLIED_TO_KHATA') {
        khataAdjustmentsBig += amt;
      }
    } else if (r.method === 'CUSTOMER_ADVANCE') {
      if (r.status === 'APPLIED_TO_KHATA') {
        customerAdvancesBig += amt;
      }
    } else if (
      (r.method === 'CASH' ||
        r.method === 'UPI_MANUAL' ||
        r.method === 'CARD_MANUAL' ||
        r.method === 'PROVIDER_REFUND') &&
      (r.status === 'SUCCEEDED' || r.status === 'RECORDED_MANUAL')
    ) {
      refundPayoutsBig += amt;
    }
  }

  const collectedBig = cashBig + upiBig + cardBig;
  const totalSalesBig = collectedBig + creditBig;
  const refundsBig = refundPayoutsBig + khataAdjustmentsBig + customerAdvancesBig;

  const summary: PaymentLedgerSummaryDto = {
    totalSalesMinor: toSafeNumberFromBigInt(totalSalesBig, 'totalSalesMinor'),
    collectedMinor: toSafeNumberFromBigInt(collectedBig, 'collectedMinor'),
    cashMinor: toSafeNumberFromBigInt(cashBig, 'cashMinor'),
    upiMinor: toSafeNumberFromBigInt(upiBig, 'upiMinor'),
    cardMinor: toSafeNumberFromBigInt(cardBig, 'cardMinor'),
    creditMinor: toSafeNumberFromBigInt(creditBig, 'creditMinor'),
    refundsMinor: toSafeNumberFromBigInt(refundsBig, 'refundsMinor'),
    refundPayoutsMinor: toSafeNumberFromBigInt(refundPayoutsBig, 'refundPayoutsMinor'),
    khataAdjustmentsMinor: toSafeNumberFromBigInt(khataAdjustmentsBig, 'khataAdjustmentsMinor'),
    customerAdvancesMinor: toSafeNumberFromBigInt(customerAdvancesBig, 'customerAdvancesMinor'),
    pendingMinor: toSafeNumberFromBigInt(pendingBig, 'pendingMinor'),
  };

  const actorIds = [...new Set(payments.map((p) => p.recordedByUserId.toString()))];
  const actors = await UserModel.find({ _id: { $in: actorIds } }).lean();
  const actorMap = new Map(actors.map((a) => [a._id.toString(), a.name]));

  return {
    items: payments.map((p) =>
      toPaymentDto(p as PaymentDocument, actorMap.get(p.recordedByUserId.toString()) ?? 'User'),
    ),
    summary,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function exportPaymentsCsv(shopId: string): Promise<string> {
  const payments = await PaymentModel.find({ shopId }).sort({ paidAt: -1 }).limit(5000).lean();
  const actorIds = [...new Set(payments.map((p) => p.recordedByUserId.toString()))];
  const actors = await UserModel.find({ _id: { $in: actorIds } }).lean();
  const actorMap = new Map(actors.map((a) => [a._id.toString(), a.name]));

  const header = [
    'Paid At (ISO)',
    'Invoice Number',
    'Method',
    'Verification Source',
    'Status',
    'Amount (INR)',
    'Reference',
    'Recorded By',
  ].join(',');

  const rows = payments.map((p) =>
    [
      escapeCsvTextCell(p.paidAt.toISOString()),
      escapeCsvTextCell(p.invoiceNumber),
      escapeCsvTextCell(p.method),
      escapeCsvTextCell(p.verificationSource),
      escapeCsvTextCell(p.status),
      formatPaiseAsDecimalInr(p.amountMinor),
      escapeCsvTextCell(p.reference ?? ''),
      escapeCsvTextCell(actorMap.get(p.recordedByUserId.toString()) ?? 'User'),
    ].join(','),
  );

  return [header, ...rows].join('\n');
}
