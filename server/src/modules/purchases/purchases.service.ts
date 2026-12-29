import mongoose from 'mongoose';
import type {
  CancelPurchaseOrderRequest,
  ClosePurchaseOrderRequest,
  CreateGoodsReceiptRequest,
  CreatePurchaseOrderRequest,
  CreateSupplierRequest,
  GoodsReceiptDto,
  GstSlab,
  PaginatedGoodsReceiptsResponse,
  PaginatedPurchaseOrdersResponse,
  PaginatedSuppliersResponse,
  PurchaseCalculationResultDto,
  PurchaseOrderDto,
  PurchaseOrderPreviewRequest,
  SupplierDto,
  UpdatePurchaseOrderRequest,
  UpdateSupplierRequest,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { assertUnitQuantityAllowed, toMilliUnits } from '../../shared/quantity.js';
import {
  applyStockMovementInSession,
  runInStrictTransaction,
} from '../inventory/inventory.service.js';
import { ProductModel } from '../inventory/product.model.js';
import { UnitModel } from '../inventory/unit.model.js';
import {
  calculatePurchaseDocument,
  computeGoodsReceiptLineQuantities,
  derivePurchaseOrderStatusFromReceipts,
  getIndianFinancialYearCode,
} from './calculations.js';
import { GoodsReceiptModel } from './goodsReceipt.model.js';
import { findDuplicateSupplierPhoneMatches, type DuplicatePhoneWarning } from './integrity.js';
import { PurchaseInvoiceModel } from './purchaseInvoice.model.js';
import { PurchaseOrderModel } from './purchaseOrder.model.js';
import {
  assertObjectId,
  buildSupplierSnapshot,
  computeSupplierBalancesMap,
  hashRequestPayload,
  isDuplicateKeyError,
  loadProductsWithUnits,
  loadShopOrThrow,
  loadSupplierOrThrow,
  loadUserNamesMap,
  nextProcurementNumber,
  todayIstDateOnly,
  toGoodsReceiptDto,
  toPurchaseOrderDto,
  toSupplierDto,
} from './purchases.helpers.js';
import { PurchaseReturnModel } from './purchaseReturn.model.js';
import { SupplierModel } from './supplier.model.js';
import { SupplierLedgerEntryModel } from './supplierLedgerEntry.model.js';
import { SupplierPaymentModel } from './supplierPayment.model.js';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function clampPagination(
  page?: number,
  limit?: number,
): { page: number; limit: number; skip: number } {
  const safePage = Number.isFinite(page) && (page ?? 1) >= 1 ? Math.floor(page!) : 1;
  const safeLimit =
    Number.isFinite(limit) && (limit ?? 20) >= 1 ? Math.min(100, Math.floor(limit!)) : 20;
  return { page: safePage, limit: safeLimit, skip: (safePage - 1) * safeLimit };
}

// =============================================================================
// A. SUPPLIER MANAGEMENT
// =============================================================================

export async function createSupplier(
  shopId: string,
  actorUserId: string,
  input: CreateSupplierRequest,
): Promise<{ supplier: SupplierDto; warnings: DuplicatePhoneWarning[] }> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');

  try {
    return await runInStrictTransaction(async (session) => {
      const warnings = await findDuplicateSupplierPhoneMatches({
        shopId: shopObjId,
        phone: input.phone,
        session,
      });

      const [supplierDoc] = await SupplierModel.create(
        [
          {
            shopId: shopObjId,
            businessName: input.businessName,
            contactPerson: input.contactPerson,
            phone: input.phone,
            alternatePhone: input.alternatePhone ?? null,
            email: input.email ?? null,
            gstin: input.gstin ?? null,
            address: input.address ?? null,
            city: input.city ?? null,
            state: input.state,
            pincode: input.pincode ?? null,
            paymentTerms: input.paymentTerms,
            creditPeriodDays: input.creditPeriodDays,
            creditLimitMinor: input.creditLimitMinor ?? null,
            openingBalanceMinor: input.openingBalanceMinor,
            bankAccountNumber: input.bankAccountNumber ?? null,
            bankIfsc: input.bankIfsc ?? null,
            bankName: input.bankName ?? null,
            status: input.status,
            isArchived: false,
            notes: input.notes ?? null,
            createdBy: actorObjId,
          },
        ],
        { session },
      );

      if (input.openingBalanceMinor !== 0) {
        const direction = input.openingBalanceMinor > 0 ? 'CREDIT_PAYABLE' : 'DEBIT_PAYABLE';
        await SupplierLedgerEntryModel.create(
          [
            {
              shopId: shopObjId,
              supplierId: supplierDoc!._id,
              entryType: 'OPENING_BALANCE',
              direction,
              signedAmountMinor: input.openingBalanceMinor,
              currency: 'INR',
              entryDate: todayIstDateOnly(),
              sourceDocType: 'SUPPLIER',
              sourceDocId: supplierDoc!._id,
              sourceDocRef: `OPEN-${supplierDoc!._id.toString().slice(-6).toUpperCase()}`,
              notes: 'Supplier opening balance at onboarding.',
              createdBy: actorObjId,
            },
          ],
          { session },
        );
      }

      const balances = await computeSupplierBalancesMap(shopObjId, [supplierDoc!._id], session);
      return {
        supplier: toSupplierDto(supplierDoc!, balances.get(supplierDoc!._id.toString())),
        warnings,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(
        'An active supplier with this GSTIN already exists in this shop.',
        409,
        'DUPLICATE_GSTIN',
      );
    }
    throw error;
  }
}

export async function listSuppliers(
  shopId: string,
  query: {
    search?: string;
    status?: string;
    includeArchived?: boolean;
    sort?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedSuppliersResponse> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { page, limit, skip } = clampPagination(query.page, query.limit);

  const filter: Record<string, unknown> = { shopId: shopObjId };
  if (query.status === 'ARCHIVED') {
    filter.isArchived = true;
  } else if (query.status === 'ACTIVE' || query.status === 'ON_HOLD') {
    filter.status = query.status;
    filter.isArchived = false;
  } else if (!query.includeArchived) {
    filter.isArchived = false;
  }

  if (query.search?.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ businessName: rx }, { contactPerson: rx }, { phone: rx }, { gstin: rx }];
  }

  const sortSpec: Record<string, 1 | -1> =
    query.sort === 'newest' ? { createdAt: -1 } : { businessName: 1 };

  const [docs, total] = await Promise.all([
    SupplierModel.find(filter).sort(sortSpec).skip(skip).limit(limit).lean(),
    SupplierModel.countDocuments(filter),
  ]);

  const balancesMap = await computeSupplierBalancesMap(
    shopObjId,
    docs.map((d) => d._id),
  );

  const items = docs.map((d) => toSupplierDto(d, balancesMap.get(d._id.toString())));
  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getSupplierById(shopId: string, supplierId: string): Promise<SupplierDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const doc = await loadSupplierOrThrow(shopObjId, supplierId);
  const balances = await computeSupplierBalancesMap(shopObjId, [doc._id]);
  return toSupplierDto(doc, balances.get(doc._id.toString()));
}

export async function updateSupplier(
  shopId: string,
  supplierId: string,
  actorUserId: string,
  input: UpdateSupplierRequest,
): Promise<{ supplier: SupplierDto; warnings: DuplicatePhoneWarning[] }> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');
  const existing = await loadSupplierOrThrow(shopObjId, supplierId);

  if (existing.isArchived) {
    throw new AppError('Archived suppliers cannot be edited.', 409, 'SUPPLIER_ARCHIVED');
  }

  const updateSet: Record<string, unknown> = { updatedBy: actorObjId };
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) {
      updateSet[key] = value;
    }
  }

  const warnings = input.phone
    ? await findDuplicateSupplierPhoneMatches({
        shopId: shopObjId,
        phone: input.phone,
        excludeSupplierId: existing._id,
      })
    : [];

  try {
    const updated = await SupplierModel.findOneAndUpdate(
      { _id: existing._id, shopId: shopObjId },
      { $set: updateSet },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    if (!updated) {
      throw new AppError('Supplier not found in this shop.', 404, 'NOT_FOUND');
    }

    const balances = await computeSupplierBalancesMap(shopObjId, [updated._id]);
    return {
      supplier: toSupplierDto(updated, balances.get(updated._id.toString())),
      warnings,
    };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(
        'Another supplier with this GSTIN already exists in this shop.',
        409,
        'DUPLICATE_GSTIN',
      );
    }
    throw error;
  }
}

export async function archiveSupplier(
  shopId: string,
  supplierId: string,
  actorUserId: string,
): Promise<SupplierDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');
  const existing = await loadSupplierOrThrow(shopObjId, supplierId);

  const updated = await SupplierModel.findOneAndUpdate(
    { _id: existing._id, shopId: shopObjId },
    { $set: { isArchived: true, status: 'ARCHIVED', updatedBy: actorObjId } },
    { returnDocument: 'after', runValidators: true },
  ).lean();

  if (!updated) {
    throw new AppError('Supplier not found in this shop.', 404, 'NOT_FOUND');
  }

  const balances = await computeSupplierBalancesMap(shopObjId, [updated._id]);
  return toSupplierDto(updated, balances.get(updated._id.toString()));
}

// =============================================================================
// B. PURCHASE ORDERS
// =============================================================================

async function computePoLinesAndTotals(
  shopObjId: mongoose.Types.ObjectId,
  input: Pick<
    PurchaseOrderPreviewRequest,
    | 'supplierId'
    | 'items'
    | 'billDiscount'
    | 'freightChargeMinor'
    | 'freightGstPercent'
    | 'freightTaxInclusive'
    | 'otherChargeMinor'
    | 'enableRoundOff'
  >,
  session?: mongoose.ClientSession,
) {
  const shop = await loadShopOrThrow(shopObjId, session);
  const supplier = await loadSupplierOrThrow(shopObjId, input.supplierId, {
    requireActive: true,
    session,
  });
  const productMap = await loadProductsWithUnits(
    shopObjId,
    input.items.map((i) => i.productId),
    { requireActive: true, session },
  );

  // Validate unit fractional constraints
  const unitIds = [...new Set([...productMap.values()].map((p) => p.product.unitId.toString()))];
  const units = await UnitModel.find(
    { _id: { $in: unitIds.map((id) => new mongoose.Types.ObjectId(id)) }, shopId: shopObjId },
    { _id: 1, allowFractional: 1 },
    session ? { session } : undefined,
  ).lean();
  const fractionalMap = new Map(units.map((u) => [u._id.toString(), u.allowFractional]));

  const calcItems = input.items.map((line) => {
    const entry = productMap.get(line.productId)!;
    const allowFractional = fractionalMap.get(entry.product.unitId.toString()) ?? false;
    const qtyMilli = toMilliUnits(line.quantity);
    assertUnitQuantityAllowed(qtyMilli, allowFractional);
    if (line.variantId) {
      const hasVar = (entry.product.variants ?? []).some(
        (v) => v._id.toString() === line.variantId,
      );
      if (!hasVar) {
        throw new AppError('Variant not found on this product.', 404, 'NOT_FOUND');
      }
    }
    return {
      productId: line.productId,
      variantId: line.variantId ?? null,
      qtyMilli,
      unitCostMinor: line.unitCostMinor,
      gstPercent: line.gstPercent,
      taxInclusive: line.taxInclusive,
      lineDiscount: line.lineDiscount,
    };
  });

  const calculation = calculatePurchaseDocument({
    shopTaxConfig: shop.taxConfig,
    shopState: shop.state,
    supplierState: supplier.state,
    supplierGstin: supplier.gstin ?? null,
    items: calcItems,
    billDiscount: input.billDiscount,
    freightChargeMinor: input.freightChargeMinor,
    freightGstPercent: input.freightGstPercent,
    freightTaxInclusive: input.freightTaxInclusive,
    otherChargeMinor: input.otherChargeMinor,
    enableRoundOff: input.enableRoundOff,
  });

  const embeddedLines = calculation.lines.map((cl, idx) => {
    const raw = input.items[idx]!;
    const entry = productMap.get(cl.productId)!;
    return {
      lineIndex: idx,
      productId: entry.product._id,
      variantId: cl.variantId ? new mongoose.Types.ObjectId(cl.variantId) : null,
      productName: entry.product.name,
      sku: entry.product.sku,
      unitCode: entry.unitCode,
      hsnCode: raw.hsnCode ?? entry.product.hsnCode ?? null,
      orderedQtyMilli: cl.qtyMilli,
      receivedAcceptedQtyMilli: 0,
      receivedDamagedQtyMilli: 0,
      unitCostMinor: cl.unitCostMinor,
      gstPercent: cl.gstPercent,
      taxInclusive: cl.taxInclusive,
      lineGrossMinor: cl.lineGrossMinor,
      lineDiscountMinor: cl.lineDiscountMinor,
      allocatedBillDiscountMinor: cl.allocatedBillDiscountMinor,
      totalLineDiscountMinor: cl.totalLineDiscountMinor,
      lineNetMinor: cl.lineNetMinor,
      taxableMinor: cl.taxableMinor,
      cgstMinor: cl.cgstMinor,
      sgstMinor: cl.sgstMinor,
      igstMinor: cl.igstMinor,
      taxMinor: cl.taxMinor,
      lineTotalMinor: cl.lineTotalMinor,
    };
  });

  return { supplier, calculation, embeddedLines };
}

export async function previewPurchaseOrder(
  shopId: string,
  input: PurchaseOrderPreviewRequest,
): Promise<PurchaseCalculationResultDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { calculation } = await computePoLinesAndTotals(shopObjId, input);
  return calculation;
}

export async function createPurchaseOrder(
  shopId: string,
  actorUserId: string,
  input: CreatePurchaseOrderRequest,
): Promise<{ purchaseOrder: PurchaseOrderDto; replayed: boolean }> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');
  const requestHash = hashRequestPayload({
    supplierId: input.supplierId,
    items: input.items,
    status: input.status,
    billDiscount: input.billDiscount ?? null,
    freightChargeMinor: input.freightChargeMinor,
    freightGstPercent: input.freightGstPercent,
    freightTaxInclusive: input.freightTaxInclusive,
    otherChargeMinor: input.otherChargeMinor,
    enableRoundOff: input.enableRoundOff,
  });

  return runInStrictTransaction(async (session) => {
    const existing = await PurchaseOrderModel.findOne(
      { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
      null,
      { session },
    ).lean();
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new AppError(
          'This idempotency key was already used for a different purchase order.',
          409,
          'IDEMPOTENCY_KEY_REUSED',
        );
      }
      const names = await loadUserNamesMap([existing.createdBy]);
      return {
        purchaseOrder: toPurchaseOrderDto(
          existing,
          names.get(existing.createdBy.toString()) ?? 'User',
        ),
        replayed: true,
      };
    }

    const { supplier, calculation, embeddedLines } = await computePoLinesAndTotals(
      shopObjId,
      input,
      session,
    );

    const financialYear = getIndianFinancialYearCode(new Date());
    const poNumber = await nextProcurementNumber(shopObjId, financialYear, 'PO', session);
    const isConfirmed = input.status === 'CONFIRMED';

    const [poDoc] = await PurchaseOrderModel.create(
      [
        {
          shopId: shopObjId,
          poNumber,
          financialYear,
          supplierId: supplier._id,
          supplierSnapshot: buildSupplierSnapshot(supplier),
          status: input.status,
          isInterState: calculation.isInterState,
          orderDate: input.orderDate ?? todayIstDateOnly(),
          expectedDeliveryDate: input.expectedDeliveryDate ?? null,
          deliveryAddress: input.deliveryAddress ?? null,
          freightChargeMinor: calculation.freight.freightChargeMinor,
          freightGstPercent: calculation.freight.freightGstPercent,
          freightTaxInclusive: calculation.freight.freightTaxInclusive,
          otherChargeMinor: calculation.otherChargeMinor,
          items: embeddedLines,
          subtotalMinor: calculation.subtotalMinor,
          totalLineDiscountMinor: calculation.totalLineDiscountMinor,
          billDiscountMinor: calculation.billDiscountMinor,
          totalDiscountMinor: calculation.totalDiscountMinor,
          totalTaxableMinor: calculation.totalTaxableMinor,
          totalCgstMinor: calculation.totalCgstMinor,
          totalSgstMinor: calculation.totalSgstMinor,
          totalIgstMinor: calculation.totalIgstMinor,
          totalTaxMinor: calculation.totalTaxMinor,
          roundOffMinor: calculation.roundOffMinor,
          grandTotalMinor: calculation.grandTotalMinor,
          notes: input.notes ?? null,
          idempotencyKey: input.idempotencyKey,
          requestHash,
          createdBy: actorObjId,
          confirmedBy: isConfirmed ? actorObjId : null,
          confirmedAt: isConfirmed ? new Date() : null,
        },
      ],
      { session },
    );

    const names = await loadUserNamesMap([actorObjId]);
    return {
      purchaseOrder: toPurchaseOrderDto(poDoc!, names.get(actorObjId.toString()) ?? 'User'),
      replayed: false,
    };
  });
}

export async function listPurchaseOrders(
  shopId: string,
  query: {
    search?: string;
    status?: string;
    supplierId?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedPurchaseOrdersResponse> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { page, limit, skip } = clampPagination(query.page, query.limit);

  const filter: Record<string, unknown> = { shopId: shopObjId };
  if (query.status) filter.status = query.status;
  if (query.supplierId) filter.supplierId = assertObjectId(query.supplierId, 'supplierId');
  if (query.search?.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ poNumber: rx }, { 'supplierSnapshot.businessName': rx }];
  }

  const [docs, total] = await Promise.all([
    PurchaseOrderModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    PurchaseOrderModel.countDocuments(filter),
  ]);
  const names = await loadUserNamesMap(docs.map((d) => d.createdBy));
  return {
    items: docs.map((d) => toPurchaseOrderDto(d, names.get(d.createdBy.toString()) ?? 'User')),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getPurchaseOrderById(
  shopId: string,
  poId: string,
): Promise<{
  purchaseOrder: PurchaseOrderDto;
  grnCount: number;
  invoiceCount: number;
}> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const poObjId = assertObjectId(poId, 'poId');
  const po = await PurchaseOrderModel.findOne({ _id: poObjId, shopId: shopObjId }).lean();
  if (!po) {
    throw new AppError('Purchase order not found in this shop.', 404, 'NOT_FOUND');
  }
  const [names, grnCount, invoiceCount] = await Promise.all([
    loadUserNamesMap([po.createdBy]),
    GoodsReceiptModel.countDocuments({ shopId: shopObjId, poId: poObjId }),
    PurchaseInvoiceModel.countDocuments({ shopId: shopObjId, poId: poObjId }),
  ]);
  return {
    purchaseOrder: toPurchaseOrderDto(po, names.get(po.createdBy.toString()) ?? 'User'),
    grnCount,
    invoiceCount,
  };
}

export async function updatePurchaseOrder(
  shopId: string,
  poId: string,
  input: UpdatePurchaseOrderRequest,
): Promise<PurchaseOrderDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const poObjId = assertObjectId(poId, 'poId');

  return runInStrictTransaction(async (session) => {
    const po = await PurchaseOrderModel.findOne({ _id: poObjId, shopId: shopObjId }, null, {
      session,
    });
    if (!po) {
      throw new AppError('Purchase order not found in this shop.', 404, 'NOT_FOUND');
    }
    if (po.status !== 'DRAFT') {
      throw new AppError('Only DRAFT purchase orders can be edited.', 409, 'INVALID_PO_STATUS');
    }

    const supplierId = input.supplierId ?? po.supplierId.toString();
    const rawItems =
      input.items ??
      po.items.map((item) => ({
        productId: item.productId.toString(),
        variantId: item.variantId ? item.variantId.toString() : null,
        quantity: item.orderedQtyMilli / 1000,
        unitCostMinor: item.unitCostMinor,
        gstPercent: item.gstPercent as GstSlab,
        taxInclusive: item.taxInclusive,
        lineDiscount:
          item.lineDiscountMinor > 0
            ? ({ type: 'FLAT', amountMinor: item.lineDiscountMinor } as const)
            : undefined,
        hsnCode: item.hsnCode ?? undefined,
      }));

    const { supplier, calculation, embeddedLines } = await computePoLinesAndTotals(
      shopObjId,
      {
        supplierId,
        items: rawItems,
        billDiscount:
          input.billDiscount === null
            ? undefined
            : (input.billDiscount ??
              (po.billDiscountMinor > 0
                ? { type: 'FLAT', amountMinor: po.billDiscountMinor }
                : undefined)),
        freightChargeMinor: input.freightChargeMinor ?? po.freightChargeMinor,
        freightGstPercent: (input.freightGstPercent ?? po.freightGstPercent) as GstSlab,
        freightTaxInclusive: input.freightTaxInclusive ?? po.freightTaxInclusive,
        otherChargeMinor: input.otherChargeMinor ?? po.otherChargeMinor,
        enableRoundOff: input.enableRoundOff ?? false,
      },
      session,
    );

    po.supplierId = supplier._id;
    po.supplierSnapshot = buildSupplierSnapshot(supplier);
    po.isInterState = calculation.isInterState;
    po.freightChargeMinor = calculation.freight.freightChargeMinor;
    po.freightGstPercent = calculation.freight.freightGstPercent;
    po.freightTaxInclusive = calculation.freight.freightTaxInclusive;
    po.otherChargeMinor = calculation.otherChargeMinor;
    po.items = embeddedLines as unknown as typeof po.items;
    po.subtotalMinor = calculation.subtotalMinor;
    po.totalLineDiscountMinor = calculation.totalLineDiscountMinor;
    po.billDiscountMinor = calculation.billDiscountMinor;
    po.totalDiscountMinor = calculation.totalDiscountMinor;
    po.totalTaxableMinor = calculation.totalTaxableMinor;
    po.totalCgstMinor = calculation.totalCgstMinor;
    po.totalSgstMinor = calculation.totalSgstMinor;
    po.totalIgstMinor = calculation.totalIgstMinor;
    po.totalTaxMinor = calculation.totalTaxMinor;
    po.roundOffMinor = calculation.roundOffMinor;
    po.grandTotalMinor = calculation.grandTotalMinor;
    if (input.expectedDeliveryDate !== undefined) {
      po.expectedDeliveryDate = input.expectedDeliveryDate;
    }
    if (input.deliveryAddress !== undefined) po.deliveryAddress = input.deliveryAddress;
    if (input.notes !== undefined) po.notes = input.notes;

    await po.save({ session });
    const names = await loadUserNamesMap([po.createdBy]);
    return toPurchaseOrderDto(po, names.get(po.createdBy.toString()) ?? 'User');
  });
}

export async function confirmPurchaseOrder(
  shopId: string,
  poId: string,
  actorUserId: string,
): Promise<PurchaseOrderDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const poObjId = assertObjectId(poId, 'poId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');

  return runInStrictTransaction(async (session) => {
    const po = await PurchaseOrderModel.findOne({ _id: poObjId, shopId: shopObjId }, null, {
      session,
    });
    if (!po) {
      throw new AppError('Purchase order not found in this shop.', 404, 'NOT_FOUND');
    }
    if (po.status !== 'DRAFT') {
      throw new AppError(
        `Cannot confirm a purchase order in status ${po.status}.`,
        409,
        'INVALID_PO_STATUS',
      );
    }
    // Re-verify supplier is still active
    await loadSupplierOrThrow(shopObjId, po.supplierId.toString(), {
      requireActive: true,
      session,
    });
    po.status = 'CONFIRMED';
    po.confirmedBy = actorObjId;
    po.confirmedAt = new Date();
    await po.save({ session });
    const names = await loadUserNamesMap([po.createdBy]);
    return toPurchaseOrderDto(po, names.get(po.createdBy.toString()) ?? 'User');
  });
}

export async function cancelPurchaseOrder(
  shopId: string,
  poId: string,
  actorUserId: string,
  input: CancelPurchaseOrderRequest,
): Promise<PurchaseOrderDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const poObjId = assertObjectId(poId, 'poId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');

  return runInStrictTransaction(async (session) => {
    const po = await PurchaseOrderModel.findOne({ _id: poObjId, shopId: shopObjId }, null, {
      session,
    });
    if (!po) {
      throw new AppError('Purchase order not found in this shop.', 404, 'NOT_FOUND');
    }
    if (po.status !== 'DRAFT' && po.status !== 'CONFIRMED') {
      throw new AppError(
        `Cannot cancel a purchase order in status ${po.status}.`,
        409,
        'INVALID_PO_STATUS',
      );
    }
    const grnCount = await GoodsReceiptModel.countDocuments(
      { shopId: shopObjId, poId: poObjId },
      { session },
    );
    if (grnCount > 0) {
      throw new AppError(
        'Cannot cancel a purchase order that already has goods receipts. Short-close it instead.',
        409,
        'INVALID_PO_STATUS',
      );
    }
    po.status = 'CANCELLED';
    po.cancelledBy = actorObjId;
    po.cancelledAt = new Date();
    po.cancelReason = input.reason;
    await po.save({ session });
    const names = await loadUserNamesMap([po.createdBy]);
    return toPurchaseOrderDto(po, names.get(po.createdBy.toString()) ?? 'User');
  });
}

export async function closePurchaseOrder(
  shopId: string,
  poId: string,
  actorUserId: string,
  input: ClosePurchaseOrderRequest,
): Promise<PurchaseOrderDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const poObjId = assertObjectId(poId, 'poId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');

  return runInStrictTransaction(async (session) => {
    const po = await PurchaseOrderModel.findOne({ _id: poObjId, shopId: shopObjId }, null, {
      session,
    });
    if (!po) {
      throw new AppError('Purchase order not found in this shop.', 404, 'NOT_FOUND');
    }
    if (po.status !== 'PARTIALLY_RECEIVED' && po.status !== 'CONFIRMED') {
      throw new AppError(
        `Cannot short-close a purchase order in status ${po.status}.`,
        409,
        'INVALID_PO_STATUS',
      );
    }
    po.status = 'CLOSED';
    po.closedBy = actorObjId;
    po.closedAt = new Date();
    po.closeReason = input.reason;
    await po.save({ session });
    const names = await loadUserNamesMap([po.createdBy]);
    return toPurchaseOrderDto(po, names.get(po.createdBy.toString()) ?? 'User');
  });
}

// =============================================================================
// C. GOODS RECEIPTS (GRN)
// =============================================================================

export async function createGoodsReceipt(
  shopId: string,
  actorUserId: string,
  input: CreateGoodsReceiptRequest,
): Promise<{ goodsReceipt: GoodsReceiptDto; replayed: boolean }> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');
  const requestHash = hashRequestPayload({
    supplierId: input.supplierId,
    poId: input.poId ?? null,
    receivedDate: input.receivedDate,
    items: input.items,
    updateProductPurchasePrice: input.updateProductPurchasePrice,
  });

  try {
    return await runInStrictTransaction(async (session) => {
      const existing = await GoodsReceiptModel.findOne(
        { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
        null,
        { session },
      ).lean();
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different goods receipt.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const names = await loadUserNamesMap([existing.receivedBy]);
        return {
          goodsReceipt: toGoodsReceiptDto(
            existing,
            names.get(existing.receivedBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }

      const supplier = await loadSupplierOrThrow(shopObjId, input.supplierId, {
        requireActive: true,
        session,
      });

      const poDoc = input.poId
        ? await PurchaseOrderModel.findOne(
            { _id: assertObjectId(input.poId, 'poId'), shopId: shopObjId },
            null,
            { session },
          )
        : null;

      if (input.poId && !poDoc) {
        throw new AppError('Purchase order not found in this shop.', 404, 'NOT_FOUND');
      }
      if (poDoc) {
        if (poDoc.supplierId.toString() !== supplier._id.toString()) {
          throw new AppError(
            'GRN supplier does not match the purchase order supplier.',
            400,
            'SUPPLIER_MISMATCH',
          );
        }
        if (poDoc.status !== 'CONFIRMED' && poDoc.status !== 'PARTIALLY_RECEIVED') {
          throw new AppError(
            `Purchase order in status ${poDoc.status} cannot receive goods.`,
            409,
            'PO_NOT_RECEIVABLE',
          );
        }
      }

      const productMap = await loadProductsWithUnits(
        shopObjId,
        input.items.map((i) => i.productId),
        { requireActive: true, session },
      );

      // Reconcile lines & check fractional units + PO lines
      const unitIds = [
        ...new Set([...productMap.values()].map((p) => p.product.unitId.toString())),
      ];
      const units = await UnitModel.find(
        { _id: { $in: unitIds.map((id) => new mongoose.Types.ObjectId(id)) }, shopId: shopObjId },
        { _id: 1, allowFractional: 1 },
        { session },
      ).lean();
      const fractionalMap = new Map(units.map((u) => [u._id.toString(), u.allowFractional]));

      const preparedLines = input.items.map((raw, lineIndex) => {
        const entry = productMap.get(raw.productId)!;
        const allowFractional = fractionalMap.get(entry.product.unitId.toString()) ?? false;
        const receivedQtyMilli = toMilliUnits(raw.receivedQty);
        const acceptedQtyMilli = toMilliUnits(raw.acceptedQty);
        const damagedRejectedQtyMilli = toMilliUnits(raw.damagedRejectedQty);
        assertUnitQuantityAllowed(receivedQtyMilli, allowFractional);
        assertUnitQuantityAllowed(acceptedQtyMilli, allowFractional);
        assertUnitQuantityAllowed(damagedRejectedQtyMilli, allowFractional);

        let poLine = null;
        if (poDoc) {
          if (raw.poLineIndex === undefined || raw.poLineIndex === null) {
            throw new AppError(
              `Line ${lineIndex}: poLineIndex is required for PO-linked goods receipt.`,
              400,
              'VALIDATION_ERROR',
            );
          }
          poLine = poDoc.items.find((l) => l.lineIndex === raw.poLineIndex) ?? null;
          if (!poLine) {
            throw new AppError(`PO line index ${raw.poLineIndex} not found.`, 404, 'NOT_FOUND');
          }
          if (poLine.productId.toString() !== raw.productId) {
            throw new AppError(
              `Line ${lineIndex}: product does not match PO line ${raw.poLineIndex}.`,
              400,
              'VALIDATION_ERROR',
            );
          }
        }

        const reconciled = computeGoodsReceiptLineQuantities({
          orderedQtyMilli: poLine ? poLine.orderedQtyMilli : null,
          alreadyAcceptedQtyMilli: poLine ? poLine.receivedAcceptedQtyMilli : 0,
          receivedQtyMilli,
          acceptedQtyMilli,
          damagedRejectedQtyMilli,
          allowExcessOverride: raw.allowExcessOverride,
          excessOverrideReason: raw.excessOverrideReason,
        });

        return { raw, lineIndex, entry, poLine, reconciled };
      });

      const financialYear = getIndianFinancialYearCode(new Date());
      const grnNumber = await nextProcurementNumber(shopObjId, financialYear, 'GRN', session);

      // Sort by (productId, variantId) to avoid write-conflict deadlocks on concurrent GRNs.
      const sortedForStock = [...preparedLines].sort((a, b) => {
        const ka = `${a.raw.productId}:${a.raw.variantId ?? ''}`;
        const kb = `${b.raw.productId}:${b.raw.variantId ?? ''}`;
        return ka.localeCompare(kb);
      });

      const movementIdByLineIndex = new Map<number, mongoose.Types.ObjectId>();
      for (const item of sortedForStock) {
        if (item.reconciled.sellableStockAddMilli <= 0) continue;
        const moveResult = await applyStockMovementInSession({
          shopId: shopObjId.toString(),
          productId: item.raw.productId,
          variantId: item.raw.variantId ?? null,
          movementType: 'PURCHASE_RECEIPT',
          reasonCode: null,
          mode: 'ADD',
          quantityMilli: item.reconciled.sellableStockAddMilli,
          actorUserId: actorObjId.toString(),
          referenceId: grnNumber,
          idempotencyKey: `${input.idempotencyKey}:grn:${item.lineIndex}`,
          notes: poDoc ? `GRN against ${poDoc.poNumber}` : 'Direct GRN receipt',
          session,
        });
        movementIdByLineIndex.set(item.lineIndex, moveResult.movement._id);
      }

      // Opt-in product current purchasePriceMinor update (Approved Decision #8; default false).
      if (input.updateProductPurchasePrice) {
        for (const item of sortedForStock) {
          if (item.reconciled.acceptedQtyMilli <= 0) continue;
          if (item.raw.variantId) {
            await ProductModel.updateOne(
              {
                _id: item.entry.product._id,
                shopId: shopObjId,
                'variants._id': new mongoose.Types.ObjectId(item.raw.variantId),
              },
              { $set: { 'variants.$.purchasePriceMinor': item.raw.unitCostMinor } },
              { session },
            );
          } else {
            await ProductModel.updateOne(
              { _id: item.entry.product._id, shopId: shopObjId },
              { $set: { purchasePriceMinor: item.raw.unitCostMinor } },
              { session },
            );
          }
        }
      }

      let totalAcceptedQtyMilli = 0n;
      let totalDamagedQtyMilli = 0n;
      let totalAcceptedValueMinor = 0n;

      const grnItems = preparedLines.map((item) => {
        totalAcceptedQtyMilli += BigInt(item.reconciled.acceptedQtyMilli);
        totalDamagedQtyMilli += BigInt(item.reconciled.damagedRejectedQtyMilli);
        const lineVal =
          (BigInt(item.raw.unitCostMinor) * BigInt(item.reconciled.acceptedQtyMilli) + 500n) /
          1000n;
        totalAcceptedValueMinor += lineVal;

        return {
          lineIndex: item.lineIndex,
          poLineIndex: item.poLine ? item.poLine.lineIndex : null,
          productId: item.entry.product._id,
          variantId: item.raw.variantId ? new mongoose.Types.ObjectId(item.raw.variantId) : null,
          productName: item.entry.product.name,
          sku: item.entry.product.sku,
          unitCode: item.entry.unitCode,
          hsnCode: item.raw.hsnCode ?? item.entry.product.hsnCode ?? null,
          orderedQtyMilli: item.poLine ? item.poLine.orderedQtyMilli : null,
          receivedQtyMilli: item.reconciled.receivedQtyMilli,
          acceptedQtyMilli: item.reconciled.acceptedQtyMilli,
          damagedRejectedQtyMilli: item.reconciled.damagedRejectedQtyMilli,
          missingQtyMilli: item.reconciled.missingQtyMilli,
          excessQtyMilli: item.reconciled.excessQtyMilli,
          allowExcessOverride: item.raw.allowExcessOverride,
          excessOverrideReason: item.raw.excessOverrideReason ?? null,
          unitCostMinor: item.raw.unitCostMinor,
          gstPercent: item.raw.gstPercent,
          taxInclusive: item.raw.taxInclusive,
          batchNo: item.raw.batchNo ?? null,
          mfgDate: item.raw.mfgDate ?? null,
          expiryDate: item.raw.expiryDate ?? null,
          rejectionReason: item.raw.rejectionReason ?? null,
          stockMovementId: movementIdByLineIndex.get(item.lineIndex) ?? null,
        };
      });

      let deliveryMode: 'FULL' | 'PARTIAL' | 'DIRECT' = 'DIRECT';
      if (poDoc) {
        for (const item of preparedLines) {
          if (!item.poLine) continue;
          item.poLine.receivedAcceptedQtyMilli += item.reconciled.acceptedQtyMilli;
          item.poLine.receivedDamagedQtyMilli += item.reconciled.damagedRejectedQtyMilli;
        }
        const derivedStatus = derivePurchaseOrderStatusFromReceipts(
          poDoc.items.map((l) => ({
            orderedQtyMilli: l.orderedQtyMilli,
            receivedAcceptedQtyMilli: l.receivedAcceptedQtyMilli,
          })),
        );
        poDoc.status = derivedStatus;
        deliveryMode = derivedStatus === 'RECEIVED' ? 'FULL' : 'PARTIAL';
        await poDoc.save({ session });
      }

      const [grnDoc] = await GoodsReceiptModel.create(
        [
          {
            shopId: shopObjId,
            grnNumber,
            financialYear,
            poId: poDoc ? poDoc._id : null,
            poNumber: poDoc ? poDoc.poNumber : null,
            supplierId: supplier._id,
            supplierSnapshot: buildSupplierSnapshot(supplier),
            receivedDate: input.receivedDate,
            deliveryMode,
            challanNo: input.challanNo ?? null,
            items: grnItems,
            totalAcceptedQtyMilli: Number(totalAcceptedQtyMilli),
            totalDamagedQtyMilli: Number(totalDamagedQtyMilli),
            totalAcceptedValueMinor: Number(totalAcceptedValueMinor),
            updateProductPurchasePrice: input.updateProductPurchasePrice,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            receivedBy: actorObjId,
          },
        ],
        { session },
      );

      const names = await loadUserNamesMap([actorObjId]);
      return {
        goodsReceipt: toGoodsReceiptDto(grnDoc!, names.get(actorObjId.toString()) ?? 'User'),
        replayed: false,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await GoodsReceiptModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (winner.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different goods receipt.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const names = await loadUserNamesMap([winner.receivedBy]);
        return {
          goodsReceipt: toGoodsReceiptDto(
            winner,
            names.get(winner.receivedBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }
      throw new AppError(
        'A duplicate goods receipt request conflicted. Please retry with the same key.',
        409,
        'CONFLICT',
      );
    }
    throw error;
  }
}

export async function listGoodsReceipts(
  shopId: string,
  query: {
    poId?: string;
    supplierId?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedGoodsReceiptsResponse> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { page, limit, skip } = clampPagination(query.page, query.limit);

  const filter: Record<string, unknown> = { shopId: shopObjId };
  if (query.poId) filter.poId = assertObjectId(query.poId, 'poId');
  if (query.supplierId) filter.supplierId = assertObjectId(query.supplierId, 'supplierId');
  if (query.search?.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ grnNumber: rx }, { poNumber: rx }, { challanNo: rx }];
  }

  const [docs, total] = await Promise.all([
    GoodsReceiptModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    GoodsReceiptModel.countDocuments(filter),
  ]);
  const names = await loadUserNamesMap(docs.map((d) => d.receivedBy));
  return {
    items: docs.map((d) => toGoodsReceiptDto(d, names.get(d.receivedBy.toString()) ?? 'User')),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getGoodsReceiptById(shopId: string, grnId: string): Promise<GoodsReceiptDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const grn = await GoodsReceiptModel.findOne({
    _id: assertObjectId(grnId, 'grnId'),
    shopId: shopObjId,
  }).lean();
  if (!grn) {
    throw new AppError('Goods receipt not found in this shop.', 404, 'NOT_FOUND');
  }
  const names = await loadUserNamesMap([grn.receivedBy]);
  return toGoodsReceiptDto(grn, names.get(grn.receivedBy.toString()) ?? 'User');
}

// =============================================================================
// OVERVIEW & HISTORY
// =============================================================================

export async function getPurchasesOverview(shopId: string) {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const currentFy = getIndianFinancialYearCode(new Date());
  const today = todayIstDateOnly();

  const [
    totalPurchasesAgg,
    pendingPoCount,
    awaitingDeliveryCount,
    openInvoices,
    recentPoDocs,
    recentGrnDocs,
    topSuppliersAgg,
  ] = await Promise.all([
    PurchaseInvoiceModel.aggregate<{ totalMinor: number }>([
      { $match: { shopId: shopObjId, status: 'POSTED', financialYear: currentFy } },
      { $group: { _id: null, totalMinor: { $sum: '$grandTotalMinor' } } },
    ]),
    PurchaseOrderModel.countDocuments({ shopId: shopObjId, status: 'DRAFT' }),
    PurchaseOrderModel.countDocuments({
      shopId: shopObjId,
      status: { $in: ['CONFIRMED', 'PARTIALLY_RECEIVED'] },
    }),
    PurchaseInvoiceModel.find(
      { shopId: shopObjId, status: 'POSTED', outstandingMinor: { $gt: 0 } },
      { supplierId: 1, supplierSnapshot: 1, supplierInvoiceNo: 1, dueDate: 1, outstandingMinor: 1 },
    )
      .sort({ dueDate: 1 })
      .limit(10)
      .lean(),
    PurchaseOrderModel.find({ shopId: shopObjId }).sort({ createdAt: -1 }).limit(5).lean(),
    GoodsReceiptModel.find({ shopId: shopObjId }).sort({ createdAt: -1 }).limit(5).lean(),
    PurchaseInvoiceModel.aggregate<{
      _id: mongoose.Types.ObjectId;
      name: string;
      totalMinor: number;
    }>([
      { $match: { shopId: shopObjId, status: 'POSTED', financialYear: currentFy } },
      {
        $group: {
          _id: '$supplierId',
          name: { $first: '$supplierSnapshot.businessName' },
          totalMinor: { $sum: '$grandTotalMinor' },
        },
      },
      { $sort: { totalMinor: -1 } },
      { $limit: 5 },
    ]),
  ]);

  const ledgerNet = await SupplierLedgerEntryModel.aggregate<{ outstandingMinor: number }>([
    { $match: { shopId: shopObjId } },
    { $group: { _id: null, outstandingMinor: { $sum: '$signedAmountMinor' } } },
  ]);

  const overdueInvoices = openInvoices.filter((inv) => inv.dueDate < today);
  return {
    financialYear: currentFy,
    totalPurchasesMinor: totalPurchasesAgg[0]?.totalMinor ?? 0,
    outstandingDuesMinor: ledgerNet[0]?.outstandingMinor ?? 0,
    pendingPoCount,
    awaitingDeliveryCount,
    overdueInvoiceCount: overdueInvoices.length,
    paymentReminders: openInvoices.map((inv) => ({
      invoiceId: inv._id.toString(),
      supplierId: inv.supplierId.toString(),
      supplierName: inv.supplierSnapshot.businessName,
      supplierInvoiceNo: inv.supplierInvoiceNo,
      dueDate: inv.dueDate,
      outstandingMinor: inv.outstandingMinor,
      isOverdue: inv.dueDate < today,
    })),
    topSuppliers: topSuppliersAgg.map((s) => ({
      supplierId: s._id.toString(),
      businessName: s.name,
      totalPurchasesMinor: s.totalMinor,
    })),
    recentOrders: recentPoDocs.map((p) => ({
      id: p._id.toString(),
      poNumber: p.poNumber,
      supplierName: p.supplierSnapshot.businessName,
      status: p.status,
      grandTotalMinor: p.grandTotalMinor,
      orderDate: p.orderDate,
    })),
    recentReceipts: recentGrnDocs.map((g) => ({
      id: g._id.toString(),
      grnNumber: g.grnNumber,
      supplierName: g.supplierSnapshot.businessName,
      deliveryMode: g.deliveryMode,
      receivedDate: g.receivedDate,
      totalAcceptedValueMinor: g.totalAcceptedValueMinor,
    })),
  };
}

export async function getPurchasesHistory(
  shopId: string,
  query: { supplierId?: string; page?: number; limit?: number },
) {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { page, limit, skip } = clampPagination(query.page, query.limit);
  const filter: Record<string, unknown> = { shopId: shopObjId };
  if (query.supplierId) filter.supplierId = assertObjectId(query.supplierId, 'supplierId');

  const [orders, invoices, payments, returns] = await Promise.all([
    PurchaseOrderModel.find(filter).sort({ createdAt: -1 }).limit(100).lean(),
    PurchaseInvoiceModel.find(filter).sort({ createdAt: -1 }).limit(100).lean(),
    SupplierPaymentModel.find(filter).sort({ createdAt: -1 }).limit(100).lean(),
    PurchaseReturnModel.find(filter).sort({ createdAt: -1 }).limit(100).lean(),
  ]);

  const combined = [
    ...orders.map((o) => ({
      type: 'PURCHASE_ORDER' as const,
      id: o._id.toString(),
      ref: o.poNumber,
      supplierId: o.supplierId.toString(),
      supplierName: o.supplierSnapshot.businessName,
      date: o.orderDate,
      amountMinor: o.grandTotalMinor,
      status: o.status,
      createdAt: o.createdAt.toISOString(),
    })),
    ...invoices.map((i) => ({
      type: 'PURCHASE_INVOICE' as const,
      id: i._id.toString(),
      ref: i.supplierInvoiceNo,
      supplierId: i.supplierId.toString(),
      supplierName: i.supplierSnapshot.businessName,
      date: i.invoiceDate,
      amountMinor: i.grandTotalMinor,
      status: i.status,
      createdAt: i.createdAt.toISOString(),
    })),
    ...payments.map((p) => ({
      type: 'SUPPLIER_PAYMENT' as const,
      id: p._id.toString(),
      ref: p.voucherNumber,
      supplierId: p.supplierId.toString(),
      supplierName: '',
      date: p.paymentDate,
      amountMinor: p.amountMinor,
      status: p.status,
      createdAt: p.createdAt.toISOString(),
    })),
    ...returns.map((r) => ({
      type: 'PURCHASE_RETURN' as const,
      id: r._id.toString(),
      ref: r.returnNumber,
      supplierId: r.supplierId.toString(),
      supplierName: '',
      date: r.returnDate,
      amountMinor: r.grandTotalMinor,
      status: r.settlementType,
      createdAt: r.createdAt.toISOString(),
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    items: combined.slice(skip, skip + limit),
    page,
    limit,
    total: combined.length,
    totalPages: Math.max(1, Math.ceil(combined.length / limit)),
  };
}
