import crypto from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import type {
  BillCalculationResultDto,
  CheckoutPreviewRequest,
  CheckoutRequest,
  CheckoutResponse,
  CreateHeldBillRequest,
  CreateRefundRequest,
  CreateReturnRequest,
  GstSlab,
  HeldBillDto,
  InvoiceDto,
  PaginatedPaymentsResponse,
  PaginatedReturnsResponse,
  PaginatedSalesResponse,
  PaymentDto,
  PaymentLedgerSummaryDto,
  PaymentMethod,
  PaymentSummaryMode,
  PosProductDto,
  RefundDto,
  ReturnDto,
  SaleDto,
  SalePaymentStatus,
  SaleStatus,
  ShopRole,
  TaxConfig,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { assertUnitQuantityAllowed, fromMilliUnits, toMilliUnits } from '../../shared/quantity.js';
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
import {
  calculatePosBill,
  formatInvoiceNumber,
  getIndianFinancialYearCode,
  roundDivHalfUp,
} from './gst.js';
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

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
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

function toReturnDto(doc: ReturnDocument, processedByName: string): ReturnDto {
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
    sale: toSaleDto(sale, actorName, new Map(), 0),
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
  // Explicitly reject Credit / Udhaar until Customers & Khata module exists.
  if (input.tenders.some((t) => t.method === 'CREDIT')) {
    throw new AppError(
      'Credit / Udhaar payments are not enabled until Customers & Khata is implemented.',
      400,
      'VALIDATION_ERROR',
    );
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
    customer: input.customer ?? null,
    enableRoundOff: input.enableRoundOff ?? false,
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

  let txResult: { sale: SaleDocument; replayed: boolean };

  try {
    txResult = await runInStrictTransaction(async (session) => {
      // 1. Idempotency check inside the transaction
      const existingSale = await SaleModel.findOne(
        { shopId: new mongoose.Types.ObjectId(shopId), idempotencyKey: effectiveIdempotencyKey },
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
        ShopModel.findById(shopId, null, { session }).lean(),
        ProductModel.find(
          { shopId, _id: { $in: uniqueProductIds }, isArchived: false, isActive: true },
          null,
          { session },
        ).lean(),
        UnitModel.find({ shopId }, null, { session }).lean(),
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

      // 6. Atomic Indian FY Invoice & Sale sequence numbers (rolls back on any abort!)
      const now = new Date();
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

      const hasManualRefTender = input.tenders.some(
        (t) => t.method === 'UPI' || t.method === 'CARD',
      );
      const paymentStatus: SalePaymentStatus = hasManualRefTender ? 'PAID_MANUAL_REF' : 'PAID';
      const paymentSummary: PaymentSummaryMode =
        input.tenders.length > 1
          ? 'SPLIT'
          : (input.tenders[0]!.method as Exclude<PaymentMethod, 'CREDIT'>);

      const customerSnapshot = {
        name: input.customer?.name?.trim() || 'Walk-in Customer',
        phone: input.customer?.phone ?? null,
        state: input.customer?.state ?? null,
        gstin: input.customer?.gstin ?? null,
      };

      // 7. Create immutable Sale document
      const [createdSale] = await SaleModel.create(
        [
          {
            _id: saleObjectId,
            shopId: new mongoose.Types.ObjectId(shopId),
            saleNumber,
            invoiceId: invoiceObjectId,
            invoiceNumber,
            cashierUserId: new mongoose.Types.ObjectId(actorUserId),
            customerId:
              input.customer?.id && isObjectId(input.customer.id)
                ? new mongoose.Types.ObjectId(input.customer.id)
                : null,
            customerSnapshot,
            gstMode: input.gstMode ?? 'INCLUSIVE',
            taxConfigSnapshot: shop.taxConfig,
            placeOfSupplyState: input.customer?.state ?? shop.state,
            items: bill.lines.map((line, idx) => {
              const source = calcItems[idx]!;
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

      // 8. Create Payment records (manual UPI/Card NEVER marked SUCCEEDED)
      await PaymentModel.create(
        input.tenders.map((t) => {
          const isCash = t.method === 'CASH';
          const tenderedMinor = isCash ? (t.tenderedMinor ?? t.amountMinor) : null;
          const changeDueMinor = isCash ? (tenderedMinor ?? t.amountMinor) - t.amountMinor : 0;
          return {
            shopId: new mongoose.Types.ObjectId(shopId),
            saleId: saleObjectId,
            invoiceNumber,
            method: t.method,
            verificationSource: isCash ? 'CASH_COUNTER' : 'MANUAL_ENTRY',
            status: isCash ? 'SUCCEEDED' : 'RECORDED_MANUAL',
            amountMinor: t.amountMinor,
            tenderedMinor,
            changeDueMinor,
            refundedAmountMinor: 0,
            reference: isCash ? null : (t.reference ?? null),
            providerName: null,
            providerPaymentId: null,
            recordedByUserId: new mongoose.Types.ObjectId(actorUserId),
            paidAt: now,
          };
        }),
        { session, ordered: true },
      );

      // 9. Deduct inventory via existing Phase 16 ledger helper (sorted by productId to avoid deadlocks)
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

      // 10. Create immutable Invoice snapshot
      await InvoiceModel.create(
        [
          {
            _id: invoiceObjectId,
            shopId: new mongoose.Types.ObjectId(shopId),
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

      return { sale: createdSale.toObject() as SaleDocument, replayed: false };
    });
  } catch (error) {
    // Handle concurrent duplicate idempotency key race cleanly
    if ((error as { code?: number })?.code === 11000) {
      const prior = await SaleModel.findOne({
        shopId: new mongoose.Types.ObjectId(shopId),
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
    result: await hydrateCheckoutResponse(shopId, txResult.sale),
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

  return {
    items: sales.map((s) =>
      toSaleDto(
        s as SaleDocument,
        cashierMap.get(s.cashierUserId.toString()) ?? 'User',
        agg.returnedBySale.get(s._id.toString()) ?? new Map(),
        agg.refundedBySale.get(s._id.toString()) ?? 0,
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

  return {
    sale: toSaleDto(
      sale as SaleDocument,
      userMap.get(sale.cashierUserId.toString()) ?? 'User',
      agg.returnedBySale.get(sale._id.toString()) ?? new Map(),
      agg.refundedBySale.get(sale._id.toString()) ?? 0,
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
      toReturnDto(r as ReturnDocument, userMap.get(r.processedByUserId.toString()) ?? 'User'),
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
  input: CreateReturnRequest,
): Promise<{
  returnRecord: ReturnDto;
  refundRecord: RefundDto | null;
  replayed: boolean;
}> {
  if (!isObjectId(saleId)) {
    throw new AppError('Sale not found.', 404, 'NOT_FOUND');
  }
  const effectiveKey = input.idempotencyKey?.trim() || crypto.randomUUID();

  let txResult: {
    retDoc: ReturnDocument;
    refDoc: RefundDocument | null;
    replayed: boolean;
  };

  try {
    txResult = await runInStrictTransaction(async (session) => {
      const priorReturn = await ReturnModel.findOne(
        { shopId: new mongoose.Types.ObjectId(shopId), idempotencyKey: effectiveKey },
        null,
        { session },
      ).lean();
      if (priorReturn) {
        if (priorReturn.saleId.toString() !== saleId) {
          throw new AppError(
            'This idempotency key was already used for a different sale return.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const linkedRefund = await RefundModel.findOne(
          { shopId, returnId: priorReturn._id },
          null,
          { session },
        ).lean();
        return {
          retDoc: priorReturn as ReturnDocument,
          refDoc: (linkedRefund as RefundDocument) ?? null,
          replayed: true,
        };
      }

      const sale = await SaleModel.findOne({ _id: saleId, shopId }, null, { session }).lean();
      if (!sale) {
        throw new AppError('Sale not found.', 404, 'NOT_FOUND');
      }
      if (sale.status === 'VOIDED') {
        throw new AppError('Voided sales cannot be returned.', 409, 'SALE_NOT_RETURNABLE');
      }

      const existingReturns = await ReturnModel.find({ shopId, saleId }, null, { session }).lean();
      const alreadyReturned = new Map<string, number>();
      for (const r of existingReturns) {
        for (const item of r.items) {
          const key = item.saleLineId.toString();
          alreadyReturned.set(key, (alreadyReturned.get(key) ?? 0) + item.qtyMilli);
        }
      }

      const saleLineMap = new Map(sale.items.map((l) => [l.lineId.toString(), l]));
      let totalRefundMinor = 0;
      let totalTaxReversalMinor = 0;

      // Aggregate requested qty per line to prevent split-duplicate over-return inside one request.
      const requestedPerLine = new Map<string, number>();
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
        const prevQty =
          (alreadyReturned.get(reqItem.saleLineId) ?? 0) +
          (requestedPerLine.get(reqItem.saleLineId) ?? 0);
        if (prevQty + qtyMilli > saleLine.qtyMilli) {
          throw new AppError(
            `Return quantity exceeds remaining returnable quantity for ${saleLine.name}.`,
            409,
            'RETURN_QTY_EXCEEDED',
          );
        }
        requestedPerLine.set(
          reqItem.saleLineId,
          (requestedPerLine.get(reqItem.saleLineId) ?? 0) + qtyMilli,
        );

        const refundLineTotalMinor = Number(
          roundDivHalfUp(
            BigInt(saleLine.lineTotalMinor) * BigInt(qtyMilli),
            BigInt(saleLine.qtyMilli),
          ),
        );
        const lineTaxMinor = saleLine.cgstMinor + saleLine.sgstMinor + saleLine.igstMinor;
        const refundTaxMinor = Number(
          roundDivHalfUp(BigInt(lineTaxMinor) * BigInt(qtyMilli), BigInt(saleLine.qtyMilli)),
        );
        totalRefundMinor += refundLineTotalMinor;
        totalTaxReversalMinor += refundTaxMinor;

        return {
          saleLineId: saleLine.lineId,
          productId: saleLine.productId,
          variantId: saleLine.variantId ?? null,
          qtyMilli,
          refundLineTotalMinor,
          refundTaxMinor,
          restockable: reqItem.restockable,
          condition: reqItem.condition,
        };
      });

      const now = new Date();
      const fy = getIndianFinancialYearCode(now);
      const retSeq = await nextSequence(shopId, fy, 'RET', session);
      const returnNumber = formatInvoiceNumber('RET', fy, retSeq);

      const [createdReturn] = await ReturnModel.create(
        [
          {
            shopId: new mongoose.Types.ObjectId(shopId),
            saleId: sale._id,
            invoiceId: sale.invoiceId,
            returnNumber,
            processedByUserId: new mongoose.Types.ObjectId(actorUserId),
            items: returnItems,
            reasonCode: input.reasonCode,
            notes: input.notes ?? null,
            totalRefundMinor,
            totalTaxReversalMinor,
            idempotencyKey: effectiveKey,
          },
        ],
        { session },
      );

      if (!createdReturn) {
        throw new Error('Failed to create return record.');
      }

      // Restock ONLY eligible sellable items; damaged goods NEVER increase sellable stock.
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

      // Optional inline refund payout inside the same transaction
      let createdRefund: RefundDocument | null = null;
      if (input.refundMethod && totalRefundMinor > 0) {
        const priorRefunds = await RefundModel.find(
          { shopId, saleId: sale._id, status: { $ne: 'FAILED' } },
          null,
          { session },
        ).lean();
        const priorRefundSum = priorRefunds.reduce((acc, r) => acc + r.amountMinor, 0);
        if (priorRefundSum + totalRefundMinor > sale.grandTotalMinor) {
          throw new AppError(
            'Total refunds cannot exceed the original sale grand total.',
            409,
            'REFUND_EXCEEDS_PAID',
          );
        }
        const [refDoc] = await RefundModel.create(
          [
            {
              shopId: new mongoose.Types.ObjectId(shopId),
              saleId: sale._id,
              returnId: createdReturn._id,
              paymentId: null,
              refundReference: `REF-${returnNumber}`,
              method: input.refundMethod,
              status: input.refundMethod === 'CASH' ? 'SUCCEEDED' : 'RECORDED_MANUAL',
              amountMinor: totalRefundMinor,
              externalRef: input.refundReference ?? null,
              processedByUserId: new mongoose.Types.ObjectId(actorUserId),
              idempotencyKey: `${effectiveKey}:refund`,
              processedAt: now,
            },
          ],
          { session },
        );
        createdRefund = refDoc ? (refDoc.toObject() as RefundDocument) : null;
      }

      return {
        retDoc: createdReturn.toObject() as ReturnDocument,
        refDoc: createdRefund,
        replayed: false,
      };
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      const prior = await ReturnModel.findOne({ shopId, idempotencyKey: effectiveKey }).lean();
      if (prior && prior.saleId.toString() === saleId) {
        const ref = await RefundModel.findOne({ shopId, returnId: prior._id }).lean();
        txResult = {
          retDoc: prior as ReturnDocument,
          refDoc: (ref as RefundDocument) ?? null,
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
  return {
    replayed: txResult.replayed,
    returnRecord: toReturnDto(txResult.retDoc, actorName),
    refundRecord: txResult.refDoc ? toRefundDto(txResult.refDoc, actorName) : null,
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
  const effectiveKey = input.idempotencyKey?.trim() || crypto.randomUUID();

  let txResult: { doc: RefundDocument; replayed: boolean };
  try {
    txResult = await runInStrictTransaction(async (session) => {
      const prior = await RefundModel.findOne({ shopId, idempotencyKey: effectiveKey }, null, {
        session,
      }).lean();
      if (prior) {
        if (prior.returnId.toString() !== returnId) {
          throw new AppError(
            'This idempotency key was already used for a different refund.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return { doc: prior as RefundDocument, replayed: true };
      }

      const ret = await ReturnModel.findOne({ _id: returnId, shopId }, null, { session }).lean();
      if (!ret) {
        throw new AppError('Return not found.', 404, 'NOT_FOUND');
      }
      const sale = await SaleModel.findOne({ _id: ret.saleId, shopId }, null, { session }).lean();
      if (!sale) {
        throw new AppError('Original sale not found.', 404, 'NOT_FOUND');
      }

      const [retRefunds, saleRefunds] = await Promise.all([
        RefundModel.find({ shopId, returnId: ret._id, status: { $ne: 'FAILED' } }, null, {
          session,
        }).lean(),
        RefundModel.find({ shopId, saleId: sale._id, status: { $ne: 'FAILED' } }, null, {
          session,
        }).lean(),
      ]);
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

      const refNum = `REF-${ret.returnNumber}-${retRefunds.length + 1}`;
      const [created] = await RefundModel.create(
        [
          {
            shopId: new mongoose.Types.ObjectId(shopId),
            saleId: sale._id,
            returnId: ret._id,
            paymentId:
              input.paymentId && isObjectId(input.paymentId)
                ? new mongoose.Types.ObjectId(input.paymentId)
                : null,
            refundReference: refNum,
            method: input.method,
            status: input.method === 'CASH' ? 'SUCCEEDED' : 'RECORDED_MANUAL',
            amountMinor: input.amountMinor,
            externalRef: input.externalRef ?? null,
            processedByUserId: new mongoose.Types.ObjectId(actorUserId),
            idempotencyKey: effectiveKey,
            processedAt: new Date(),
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
      const prior = await RefundModel.findOne({ shopId, idempotencyKey: effectiveKey }).lean();
      if (prior && prior.returnId.toString() === returnId) {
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
  options: { saleId?: string; page?: number; limit?: number },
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

  return {
    items: returns.map((r) =>
      toReturnDto(r as ReturnDocument, actorMap.get(r.processedByUserId.toString()) ?? 'User'),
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
    RefundModel.find({ shopId, status: { $ne: 'FAILED' } }).lean(),
  ]);

  const summary: PaymentLedgerSummaryDto = {
    totalSalesMinor: 0,
    cashMinor: 0,
    upiMinor: 0,
    cardMinor: 0,
    creditMinor: 0,
    refundsMinor: allRefunds.reduce((acc, r) => acc + r.amountMinor, 0),
    pendingMinor: 0,
  };

  for (const p of allShopPayments) {
    if (p.status === 'PENDING' || p.status === 'INITIATED') {
      summary.pendingMinor += p.amountMinor;
      continue;
    }
    if (p.status === 'FAILED' || p.status === 'CANCELLED') continue;
    summary.totalSalesMinor += p.amountMinor;
    if (p.method === 'CASH') summary.cashMinor += p.amountMinor;
    if (p.method === 'UPI') summary.upiMinor += p.amountMinor;
    if (p.method === 'CARD') summary.cardMinor += p.amountMinor;
    if (p.method === 'CREDIT') summary.creditMinor += p.amountMinor;
  }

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
      p.paidAt.toISOString(),
      p.invoiceNumber,
      p.method,
      p.verificationSource,
      p.status,
      (p.amountMinor / 100).toFixed(2),
      p.reference ?? '',
      actorMap.get(p.recordedByUserId.toString()) ?? 'User',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [header, ...rows].join('\n');
}
