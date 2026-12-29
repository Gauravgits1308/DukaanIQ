import mongoose from 'mongoose';
import type {
  AllocateAdvancePaymentRequest,
  ApproveInvoiceVarianceRequest,
  AttachSupplierCreditNoteRequest,
  CreatePurchaseInvoiceRequest,
  CreatePurchaseReturnRequest,
  CreateSupplierPaymentRequest,
  GstSlab,
  PaginatedPurchaseInvoicesResponse,
  PaginatedPurchaseReturnsResponse,
  PaginatedSupplierPaymentsResponse,
  PurchaseInvoiceDto,
  PurchaseReturnDto,
  ReverseSupplierPaymentRequest,
  SupplierDuesResponse,
  SupplierLedgerResponse,
  SupplierPaymentDto,
  VoidPurchaseInvoiceRequest,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { assertUnitQuantityAllowed, toMilliUnits } from '../../shared/quantity.js';
import {
  applyStockMovementInSession,
  runInStrictTransaction,
} from '../inventory/inventory.service.js';
import { UnitModel } from '../inventory/unit.model.js';
import {
  allocateSupplierPayment,
  calculateInvoiceAgingMetrics,
  calculatePurchaseDocument,
  calculatePurchaseReturnDocument,
  deriveInvoiceDueDate,
  evaluateThreeWayMatch,
  getIndianFinancialYearCode,
  normalizeExternalRef,
} from './calculations.js';
import { AdvanceAllocationEventModel } from './advanceAllocationEvent.model.js';
import { GoodsReceiptModel } from './goodsReceipt.model.js';
import { PurchaseInvoiceModel } from './purchaseInvoice.model.js';
import { PurchaseOrderModel } from './purchaseOrder.model.js';
import {
  assertObjectId,
  buildSupplierSnapshot,
  computeSupplierBalancesMap,
  escapeCsvCell,
  hashRequestPayload,
  isDuplicateKeyError,
  loadProductsWithUnits,
  loadShopOrThrow,
  loadSupplierNamesMap,
  loadSupplierOrThrow,
  loadUserNamesMap,
  nextProcurementNumber,
  todayIstDateOnly,
  toPurchaseInvoiceDto,
  toPurchaseReturnDto,
  toSupplierPaymentDto,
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
// D. PURCHASE INVOICES & 3-WAY MATCH
// =============================================================================

async function computeInvoiceWithMatch(
  shopObjId: mongoose.Types.ObjectId,
  input: CreatePurchaseInvoiceRequest,
  session?: mongoose.ClientSession,
) {
  const shop = await loadShopOrThrow(shopObjId, session);
  const supplier = await loadSupplierOrThrow(shopObjId, input.supplierId, {
    requireActive: true,
    session,
  });

  const poDoc = input.poId
    ? await PurchaseOrderModel.findOne(
        { _id: assertObjectId(input.poId, 'poId'), shopId: shopObjId },
        null,
        session ? { session } : undefined,
      ).lean()
    : null;
  if (input.poId && !poDoc) {
    throw new AppError('Purchase order not found in this shop.', 404, 'NOT_FOUND');
  }
  if (poDoc && poDoc.supplierId.toString() !== supplier._id.toString()) {
    throw new AppError(
      'Invoice supplier does not match the linked purchase order supplier.',
      400,
      'INVOICE_GRN_SUPPLIER_MISMATCH',
    );
  }

  const grnIds = [...new Set(input.grnIds ?? [])];
  const grnDocs =
    grnIds.length > 0
      ? await GoodsReceiptModel.find(
          {
            _id: { $in: grnIds.map((id) => assertObjectId(id, 'grnId')) },
            shopId: shopObjId,
          },
          null,
          session ? { session } : undefined,
        ).lean()
      : [];

  if (grnDocs.length !== grnIds.length) {
    throw new AppError('One or more goods receipts were not found in this shop.', 404, 'NOT_FOUND');
  }
  for (const grn of grnDocs) {
    if (grn.supplierId.toString() !== supplier._id.toString()) {
      throw new AppError(
        'Invoice supplier does not match one or more linked goods receipts.',
        400,
        'INVOICE_GRN_SUPPLIER_MISMATCH',
      );
    }
  }
  const grnMap = new Map(grnDocs.map((g) => [g._id.toString(), g]));

  const productMap = await loadProductsWithUnits(
    shopObjId,
    input.items.map((i) => i.productId),
    { session },
  );

  const calcItems = input.items.map((line) => ({
    productId: line.productId,
    variantId: line.variantId ?? null,
    qtyMilli: toMilliUnits(line.quantity),
    unitCostMinor: line.unitCostMinor,
    gstPercent: line.gstPercent,
    taxInclusive: line.taxInclusive,
    lineDiscount: line.lineDiscount,
  }));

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

  // 3-Way Match: PO ordered/rate vs accepted GRN qty vs invoiced qty/rate
  const hasPoOrGrn = Boolean(poDoc) || grnDocs.length > 0;
  const matchLines = input.items.map((line, idx) => {
    const invoicedQtyMilli = calcItems[idx]!.qtyMilli;
    let grnAcceptedQtyMilli = 0;
    if (line.grnId && line.grnLineIndex !== null && line.grnLineIndex !== undefined) {
      const grn = grnMap.get(line.grnId);
      const gLine = grn?.items.find((gi) => gi.lineIndex === line.grnLineIndex);
      if (!gLine || gLine.productId.toString() !== line.productId) {
        throw new AppError(
          `Invoice line ${idx}: linked GRN line not found or product mismatch.`,
          400,
          'VALIDATION_ERROR',
        );
      }
      grnAcceptedQtyMilli = gLine.acceptedQtyMilli;
    } else if (grnDocs.length > 0) {
      grnAcceptedQtyMilli = grnDocs
        .flatMap((g) => g.items)
        .filter(
          (gi) =>
            gi.productId.toString() === line.productId &&
            (gi.variantId ? gi.variantId.toString() : null) === (line.variantId ?? null),
        )
        .reduce((sum, gi) => sum + gi.acceptedQtyMilli, 0);
    }

    const poLine = poDoc?.items.find(
      (pl) =>
        pl.productId.toString() === line.productId &&
        (pl.variantId ? pl.variantId.toString() : null) === (line.variantId ?? null),
    );

    return {
      productId: line.productId,
      variantId: line.variantId ?? null,
      poOrderedQtyMilli: poLine?.orderedQtyMilli ?? 0,
      poUnitCostMinor: poLine?.unitCostMinor ?? line.unitCostMinor,
      grnAcceptedQtyMilli: grnDocs.length > 0 ? grnAcceptedQtyMilli : invoicedQtyMilli,
      invoicedQtyMilli,
      invoicedUnitCostMinor: line.unitCostMinor,
    };
  });

  const threeWayMatch = evaluateThreeWayMatch({
    hasPoOrGrn,
    lines: matchLines,
    unitCostToleranceMinor: 0,
  });

  const dueDate = deriveInvoiceDueDate({
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate ?? null,
    paymentTerms: supplier.paymentTerms,
    creditPeriodDays: supplier.creditPeriodDays,
  });

  const embeddedLines = calculation.lines.map((cl, idx) => {
    const raw = input.items[idx]!;
    const entry = productMap.get(cl.productId)!;
    return {
      lineIndex: idx,
      productId: entry.product._id,
      variantId: cl.variantId ? new mongoose.Types.ObjectId(cl.variantId) : null,
      grnId: raw.grnId ? new mongoose.Types.ObjectId(raw.grnId) : null,
      grnLineIndex: raw.grnLineIndex ?? null,
      productName: entry.product.name,
      sku: entry.product.sku,
      unitCode: entry.unitCode,
      hsnCode: raw.hsnCode ?? entry.product.hsnCode ?? null,
      qtyMilli: cl.qtyMilli,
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

  return { supplier, poDoc, grnDocs, calculation, threeWayMatch, dueDate, embeddedLines };
}

export async function previewPurchaseInvoice(shopId: string, input: CreatePurchaseInvoiceRequest) {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { calculation, threeWayMatch, dueDate } = await computeInvoiceWithMatch(shopObjId, input);
  return { calculation, threeWayMatch, dueDate };
}

export async function createPurchaseInvoice(
  shopId: string,
  actorUserId: string,
  input: CreatePurchaseInvoiceRequest,
): Promise<{ invoice: PurchaseInvoiceDto; replayed: boolean }> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');
  const normalizedInvoiceNo = normalizeExternalRef(input.supplierInvoiceNo);
  const requestHash = hashRequestPayload({
    supplierId: input.supplierId,
    supplierInvoiceNo: normalizedInvoiceNo,
    poId: input.poId ?? null,
    grnIds: [...(input.grnIds ?? [])].sort(),
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate ?? null,
    items: input.items,
    freightChargeMinor: input.freightChargeMinor,
    freightGstPercent: input.freightGstPercent,
    otherChargeMinor: input.otherChargeMinor,
  });

  try {
    return await runInStrictTransaction(async (session) => {
      const existing = await PurchaseInvoiceModel.findOne(
        { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
        null,
        { session },
      ).lean();
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different purchase invoice.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return { invoice: toPurchaseInvoiceDto(existing), replayed: true };
      }

      const { supplier, poDoc, grnDocs, calculation, threeWayMatch, dueDate, embeddedLines } =
        await computeInvoiceWithMatch(shopObjId, input, session);

      const financialYear = getIndianFinancialYearCode(new Date(`${input.invoiceDate}T06:00:00Z`));
      const internalRef = await nextProcurementNumber(shopObjId, financialYear, 'PINV', session);

      const isAutoPost =
        threeWayMatch.matchStatus === 'MATCHED' || threeWayMatch.matchStatus === 'DIRECT_BILL';
      const status = isAutoPost ? 'POSTED' : 'DRAFT_PENDING_REVIEW';

      const [invDoc] = await PurchaseInvoiceModel.create(
        [
          {
            shopId: shopObjId,
            internalRef,
            financialYear,
            supplierInvoiceNo: input.supplierInvoiceNo.trim(),
            normalizedSupplierInvoiceNo: normalizedInvoiceNo,
            supplierId: supplier._id,
            supplierSnapshot: buildSupplierSnapshot(supplier),
            poId: poDoc ? poDoc._id : null,
            grnIds: grnDocs.map((g) => g._id),
            invoiceDate: input.invoiceDate,
            dueDate,
            isInterState: calculation.isInterState,
            isItcEligibleHint: calculation.isItcEligibleHint,
            matchStatus: threeWayMatch.matchStatus,
            matchNotes:
              threeWayMatch.mismatches.length > 0 ? threeWayMatch.mismatches.join(' | ') : null,
            status,
            paymentStatus: 'UNPAID',
            items: embeddedLines,
            freightChargeMinor: calculation.freight.freightChargeMinor,
            freightGstPercent: calculation.freight.freightGstPercent,
            freightTaxInclusive: calculation.freight.freightTaxInclusive,
            otherChargeMinor: calculation.otherChargeMinor,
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
            paidMinor: 0,
            creditedMinor: 0,
            outstandingMinor: calculation.grandTotalMinor,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            enteredBy: actorObjId,
          },
        ],
        { session },
      );

      if (isAutoPost) {
        const [ledgerDoc] = await SupplierLedgerEntryModel.create(
          [
            {
              shopId: shopObjId,
              supplierId: supplier._id,
              entryType: 'PURCHASE_INVOICE',
              direction: 'CREDIT_PAYABLE',
              signedAmountMinor: calculation.grandTotalMinor,
              currency: 'INR',
              entryDate: input.invoiceDate,
              sourceDocType: 'PURCHASE_INVOICE',
              sourceDocId: invDoc!._id,
              sourceDocRef: invDoc!.supplierInvoiceNo,
              notes: `Posted purchase invoice ${invDoc!.internalRef}`,
              createdBy: actorObjId,
            },
          ],
          { session },
        );
        invDoc!.ledgerEntryId = ledgerDoc!._id;
        await invDoc!.save({ session });
      }

      return {
        invoice: toPurchaseInvoiceDto(invDoc!, poDoc?.poNumber ?? null),
        replayed: false,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await PurchaseInvoiceModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (winner.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different purchase invoice.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return { invoice: toPurchaseInvoiceDto(winner), replayed: true };
      }
      throw new AppError(
        'An active invoice with this supplier invoice number already exists for this supplier.',
        409,
        'DUPLICATE_SUPPLIER_INVOICE',
      );
    }
    throw error;
  }
}

export async function approveInvoiceVariance(
  shopId: string,
  invoiceId: string,
  actorUserId: string,
  input: ApproveInvoiceVarianceRequest,
): Promise<PurchaseInvoiceDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const invObjId = assertObjectId(invoiceId, 'invoiceId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');

  return runInStrictTransaction(async (session) => {
    const inv = await PurchaseInvoiceModel.findOne({ _id: invObjId, shopId: shopObjId }, null, {
      session,
    });
    if (!inv) {
      throw new AppError('Purchase invoice not found in this shop.', 404, 'NOT_FOUND');
    }
    if (inv.status !== 'DRAFT_PENDING_REVIEW') {
      throw new AppError('Only invoices pending variance review can be approved.', 409, 'CONFLICT');
    }

    const [ledgerDoc] = await SupplierLedgerEntryModel.create(
      [
        {
          shopId: shopObjId,
          supplierId: inv.supplierId,
          entryType: 'PURCHASE_INVOICE',
          direction: 'CREDIT_PAYABLE',
          signedAmountMinor: inv.grandTotalMinor,
          currency: 'INR',
          entryDate: inv.invoiceDate,
          sourceDocType: 'PURCHASE_INVOICE',
          sourceDocId: inv._id,
          sourceDocRef: inv.supplierInvoiceNo,
          notes: `Variance approved: ${input.reason}`,
          createdBy: actorObjId,
        },
      ],
      { session },
    );

    inv.matchStatus = 'VARIANCE_APPROVED';
    inv.status = 'POSTED';
    inv.varianceApprovedBy = actorObjId;
    inv.varianceApprovedAt = new Date();
    inv.varianceReason = input.reason;
    inv.ledgerEntryId = ledgerDoc!._id;
    await inv.save({ session });

    return toPurchaseInvoiceDto(inv);
  });
}

/**
 * Owner-only invoice voiding. Creates a compensating DEBIT_PAYABLE ledger entry
 * if the invoice had been posted; never deletes the original invoice or ledger entry.
 */
export async function voidPurchaseInvoice(
  shopId: string,
  invoiceId: string,
  actorUserId: string,
  input: VoidPurchaseInvoiceRequest,
): Promise<PurchaseInvoiceDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const invObjId = assertObjectId(invoiceId, 'invoiceId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');

  return runInStrictTransaction(async (session) => {
    const inv = await PurchaseInvoiceModel.findOne({ _id: invObjId, shopId: shopObjId }, null, {
      session,
    });
    if (!inv) {
      throw new AppError('Purchase invoice not found in this shop.', 404, 'NOT_FOUND');
    }
    if (inv.status === 'VOIDED') {
      return toPurchaseInvoiceDto(inv);
    }
    if (inv.paidMinor > 0 || inv.creditedMinor > 0) {
      throw new AppError(
        'Cannot void an invoice that has allocated payments or return credits.',
        409,
        'INVOICE_HAS_ALLOCATIONS',
      );
    }

    const wasPosted = inv.status === 'POSTED';
    inv.status = 'VOIDED';
    inv.voidedBy = actorObjId;
    inv.voidedAt = new Date();
    inv.voidReason = input.reason;
    await inv.save({ session });

    if (wasPosted && inv.grandTotalMinor > 0) {
      await SupplierLedgerEntryModel.create(
        [
          {
            shopId: shopObjId,
            supplierId: inv.supplierId,
            entryType: 'INVOICE_VOID_REVERSAL',
            direction: 'DEBIT_PAYABLE',
            signedAmountMinor: -inv.grandTotalMinor,
            currency: 'INR',
            entryDate: todayIstDateOnly(),
            sourceDocType: 'PURCHASE_INVOICE',
            sourceDocId: inv._id,
            sourceDocRef: inv.supplierInvoiceNo,
            notes: `Invoice voided: ${input.reason}`,
            createdBy: actorObjId,
          },
        ],
        { session },
      );
    }

    return toPurchaseInvoiceDto(inv);
  });
}

export async function listPurchaseInvoices(
  shopId: string,
  query: {
    supplierId?: string;
    status?: string;
    paymentStatus?: string;
    matchStatus?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedPurchaseInvoicesResponse> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { page, limit, skip } = clampPagination(query.page, query.limit);

  const filter: Record<string, unknown> = { shopId: shopObjId };
  if (query.supplierId) filter.supplierId = assertObjectId(query.supplierId, 'supplierId');
  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.matchStatus) filter.matchStatus = query.matchStatus;
  if (query.search?.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [
      { internalRef: rx },
      { supplierInvoiceNo: rx },
      { 'supplierSnapshot.businessName': rx },
    ];
  }

  const [docs, total] = await Promise.all([
    PurchaseInvoiceModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    PurchaseInvoiceModel.countDocuments(filter),
  ]);
  return {
    items: docs.map((d) => toPurchaseInvoiceDto(d)),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getPurchaseInvoiceById(
  shopId: string,
  invoiceId: string,
): Promise<PurchaseInvoiceDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const inv = await PurchaseInvoiceModel.findOne({
    _id: assertObjectId(invoiceId, 'invoiceId'),
    shopId: shopObjId,
  }).lean();
  if (!inv) {
    throw new AppError('Purchase invoice not found in this shop.', 404, 'NOT_FOUND');
  }
  const po = inv.poId
    ? await PurchaseOrderModel.findOne({ _id: inv.poId, shopId: shopObjId }, { poNumber: 1 }).lean()
    : null;
  return toPurchaseInvoiceDto(inv, po?.poNumber ?? null);
}

// =============================================================================
// E. SUPPLIER PAYMENTS, LEDGER, DUES & AGING
// =============================================================================

export async function createSupplierPayment(
  shopId: string,
  actorUserId: string,
  input: CreateSupplierPaymentRequest,
): Promise<{ payment: SupplierPaymentDto; replayed: boolean }> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');
  const normalizedRef = input.referenceNo ? normalizeExternalRef(input.referenceNo) : null;

  const requestHash = hashRequestPayload({
    supplierId: input.supplierId,
    paymentType: input.paymentType,
    paymentMethod: input.paymentMethod,
    amountMinor: input.amountMinor,
    paymentDate: input.paymentDate,
    referenceNo: normalizedRef,
    allocations: [...input.allocations].sort((a, b) => a.invoiceId.localeCompare(b.invoiceId)),
  });

  try {
    return await runInStrictTransaction(async (session) => {
      const existing = await SupplierPaymentModel.findOne(
        { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
        null,
        { session },
      ).lean();
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different supplier payment.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const [supMap, names] = await Promise.all([
          loadSupplierNamesMap(shopObjId, [existing.supplierId]),
          loadUserNamesMap([existing.recordedBy]),
        ]);
        return {
          payment: toSupplierPaymentDto(
            existing,
            supMap.get(existing.supplierId.toString()) ?? 'Supplier',
            names.get(existing.recordedBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }

      const supplier = await loadSupplierOrThrow(shopObjId, input.supplierId, { session });

      // Load and verify all allocated invoices inside the transaction (deterministic sort)
      const sortedAllocInputs = [...input.allocations].sort((a, b) =>
        a.invoiceId.localeCompare(b.invoiceId),
      );
      const invoiceObjIds = sortedAllocInputs.map((a) => assertObjectId(a.invoiceId, 'invoiceId'));
      const invoices =
        invoiceObjIds.length > 0
          ? await PurchaseInvoiceModel.find(
              { _id: { $in: invoiceObjIds }, shopId: shopObjId },
              null,
              { session },
            )
          : [];

      if (invoices.length !== invoiceObjIds.length) {
        throw new AppError('One or more invoices were not found in this shop.', 404, 'NOT_FOUND');
      }
      for (const inv of invoices) {
        if (inv.supplierId.toString() !== supplier._id.toString()) {
          throw new AppError(
            'Cannot allocate payment to an invoice belonging to a different supplier.',
            400,
            'SUPPLIER_MISMATCH',
          );
        }
        if (inv.status !== 'POSTED') {
          throw new AppError(
            `Invoice ${inv.supplierInvoiceNo} is not POSTED and cannot receive payments.`,
            409,
            'INVOICE_NOT_POSTED',
          );
        }
      }

      const allocCalc = allocateSupplierPayment({
        paymentAmountMinor: input.amountMinor,
        invoices: invoices.map((i) => ({
          invoiceId: i._id.toString(),
          grandTotalMinor: i.grandTotalMinor,
          paidMinor: i.paidMinor,
          creditedMinor: i.creditedMinor,
        })),
        allocations: sortedAllocInputs,
      });

      const invMap = new Map(invoices.map((i) => [i._id.toString(), i]));
      const now = new Date();
      const embeddedAllocations = [];
      for (const upd of allocCalc.updatedInvoices) {
        const invDoc = invMap.get(upd.invoiceId)!;
        invDoc.paidMinor = upd.newPaidMinor;
        invDoc.outstandingMinor = upd.newOutstandingMinor;
        invDoc.paymentStatus = upd.newPaymentStatus;
        await invDoc.save({ session });
        embeddedAllocations.push({
          invoiceId: invDoc._id,
          supplierInvoiceNo: invDoc.supplierInvoiceNo,
          allocatedMinor: upd.allocatedMinor,
          allocatedAt: now,
        });
      }

      const financialYear = getIndianFinancialYearCode(new Date(`${input.paymentDate}T06:00:00Z`));
      const voucherNumber = await nextProcurementNumber(shopObjId, financialYear, 'SPAY', session);
      const status = input.paymentMethod === 'CHEQUE' ? 'PENDING_CLEARANCE' : 'RECORDED_MANUAL';

      const [paymentDoc] = await SupplierPaymentModel.create(
        [
          {
            shopId: shopObjId,
            voucherNumber,
            financialYear,
            supplierId: supplier._id,
            paymentType: input.paymentType,
            paymentMethod: input.paymentMethod,
            // Manual payments are never represented as provider-verified.
            verificationSource: 'MANUAL',
            status,
            amountMinor: input.amountMinor,
            allocatedTotalMinor: allocCalc.allocatedTotalMinor,
            unallocatedAdvanceMinor: allocCalc.unallocatedAdvanceMinor,
            paymentDate: input.paymentDate,
            referenceNo: input.referenceNo ?? null,
            normalizedReferenceNo: normalizedRef,
            chequeDate: input.chequeDate ?? null,
            bankName: input.bankName ?? null,
            allocations: embeddedAllocations,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            recordedBy: actorObjId,
          },
        ],
        { session },
      );

      const [ledgerDoc] = await SupplierLedgerEntryModel.create(
        [
          {
            shopId: shopObjId,
            supplierId: supplier._id,
            entryType: 'SUPPLIER_PAYMENT',
            direction: 'DEBIT_PAYABLE',
            signedAmountMinor: -input.amountMinor,
            currency: 'INR',
            entryDate: input.paymentDate,
            sourceDocType: 'SUPPLIER_PAYMENT',
            sourceDocId: paymentDoc!._id,
            sourceDocRef: voucherNumber,
            notes: `Manual ${input.paymentMethod} payment${normalizedRef ? ` (${normalizedRef})` : ''}`,
            createdBy: actorObjId,
          },
        ],
        { session },
      );

      paymentDoc!.ledgerEntryId = ledgerDoc!._id;
      await paymentDoc!.save({ session });

      const names = await loadUserNamesMap([actorObjId]);
      return {
        payment: toSupplierPaymentDto(
          paymentDoc!,
          supplier.businessName,
          names.get(actorObjId.toString()) ?? 'User',
        ),
        replayed: false,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await SupplierPaymentModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (winner.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different supplier payment.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const [supMap, names] = await Promise.all([
          loadSupplierNamesMap(shopObjId, [winner.supplierId]),
          loadUserNamesMap([winner.recordedBy]),
        ]);
        return {
          payment: toSupplierPaymentDto(
            winner,
            supMap.get(winner.supplierId.toString()) ?? 'Supplier',
            names.get(winner.recordedBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }
      throw new AppError(
        'This payment reference / UTR has already been recorded for this payment method.',
        409,
        'DUPLICATE_PAYMENT_REFERENCE',
      );
    }
    throw error;
  }
}

export async function allocateAdvancePayment(
  shopId: string,
  paymentId: string,
  actorUserId: string,
  input: AllocateAdvancePaymentRequest,
): Promise<{ payment: SupplierPaymentDto; replayed: boolean }> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const payObjId = assertObjectId(paymentId, 'paymentId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');

  const sortedAllocs = [...input.allocations].sort((a, b) =>
    a.invoiceId.localeCompare(b.invoiceId),
  );
  const requestHash = hashRequestPayload({
    paymentId: payObjId.toString(),
    allocations: sortedAllocs,
  });

  try {
    return await runInStrictTransaction(async (session) => {
      const existingEvent = await AdvanceAllocationEventModel.findOne(
        {
          shopId: shopObjId,
          paymentId: payObjId,
          idempotencyKey: input.idempotencyKey,
        },
        null,
        { session },
      ).lean();

      if (existingEvent) {
        if (existingEvent.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different allocation request on this payment.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return {
          payment: existingEvent.responseSnapshot as SupplierPaymentDto,
          replayed: true,
        };
      }

      const payment = await SupplierPaymentModel.findOne(
        { _id: payObjId, shopId: shopObjId },
        null,
        {
          session,
        },
      );
      if (!payment) {
        throw new AppError('Supplier payment not found in this shop.', 404, 'NOT_FOUND');
      }
      if (payment.status === 'BOUNCED' || payment.status === 'REVERSED') {
        throw new AppError('Cannot allocate a reversed or bounced payment.', 409, 'CONFLICT');
      }
      if (payment.unallocatedAdvanceMinor <= 0) {
        throw new AppError('This payment has no unallocated advance remaining.', 409, 'CONFLICT');
      }

      const invoices = await PurchaseInvoiceModel.find(
        {
          _id: { $in: sortedAllocs.map((a) => assertObjectId(a.invoiceId, 'invoiceId')) },
          shopId: shopObjId,
        },
        null,
        { session },
      );
      if (invoices.length !== sortedAllocs.length) {
        throw new AppError('One or more invoices were not found in this shop.', 404, 'NOT_FOUND');
      }
      for (const inv of invoices) {
        if (inv.supplierId.toString() !== payment.supplierId.toString()) {
          throw new AppError('Invoice belongs to a different supplier.', 400, 'SUPPLIER_MISMATCH');
        }
        if (inv.status !== 'POSTED') {
          throw new AppError(
            'Only POSTED invoices can receive allocations.',
            409,
            'INVOICE_NOT_POSTED',
          );
        }
      }

      const allocCalc = allocateSupplierPayment({
        paymentAmountMinor: payment.unallocatedAdvanceMinor,
        invoices: invoices.map((i) => ({
          invoiceId: i._id.toString(),
          grandTotalMinor: i.grandTotalMinor,
          paidMinor: i.paidMinor,
          creditedMinor: i.creditedMinor,
        })),
        allocations: sortedAllocs,
      });

      const invMap = new Map(invoices.map((i) => [i._id.toString(), i]));
      const now = new Date();
      const eventAllocations = [];
      for (const upd of allocCalc.updatedInvoices) {
        const invDoc = invMap.get(upd.invoiceId)!;
        invDoc.paidMinor = upd.newPaidMinor;
        invDoc.outstandingMinor = upd.newOutstandingMinor;
        invDoc.paymentStatus = upd.newPaymentStatus;
        await invDoc.save({ session });
        const entry = {
          invoiceId: invDoc._id,
          supplierInvoiceNo: invDoc.supplierInvoiceNo,
          allocatedMinor: upd.allocatedMinor,
          allocatedAt: now,
        };
        payment.allocations.push(entry);
        eventAllocations.push(entry);
      }

      payment.allocatedTotalMinor += allocCalc.allocatedTotalMinor;
      payment.unallocatedAdvanceMinor = allocCalc.unallocatedAdvanceMinor;
      await payment.save({ session });

      const [supMap, names] = await Promise.all([
        loadSupplierNamesMap(shopObjId, [payment.supplierId]),
        loadUserNamesMap([payment.recordedBy]),
      ]);
      const dto = toSupplierPaymentDto(
        payment,
        supMap.get(payment.supplierId.toString()) ?? 'Supplier',
        names.get(payment.recordedBy.toString()) ?? 'User',
      );

      await AdvanceAllocationEventModel.create(
        [
          {
            shopId: shopObjId,
            paymentId: payment._id,
            supplierId: payment.supplierId,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            allocations: eventAllocations,
            allocatedTotalMinor: allocCalc.allocatedTotalMinor,
            resultingAllocatedTotalMinor: payment.allocatedTotalMinor,
            resultingUnallocatedAdvanceMinor: payment.unallocatedAdvanceMinor,
            responseSnapshot: dto,
            allocatedBy: actorObjId,
          },
        ],
        { session },
      );

      return { payment: dto, replayed: false };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await AdvanceAllocationEventModel.findOne({
        shopId: shopObjId,
        paymentId: payObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (winner.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different allocation request on this payment.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return {
          payment: winner.responseSnapshot as SupplierPaymentDto,
          replayed: true,
        };
      }
      throw new AppError(
        'A duplicate advance allocation request conflicted. Please retry with the same key.',
        409,
        'CONFLICT',
      );
    }
    throw error;
  }
}

/**
 * Owner-only payment reversal / cheque bounce.
 * Reopens allocated invoices and appends a compensating CREDIT_PAYABLE ledger entry.
 * Never deletes or alters original payment amount or original ledger entry.
 */
export async function reverseSupplierPayment(
  shopId: string,
  paymentId: string,
  actorUserId: string,
  input: ReverseSupplierPaymentRequest,
): Promise<SupplierPaymentDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const payObjId = assertObjectId(paymentId, 'paymentId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');

  return runInStrictTransaction(async (session) => {
    const payment = await SupplierPaymentModel.findOne({ _id: payObjId, shopId: shopObjId }, null, {
      session,
    });
    if (!payment) {
      throw new AppError('Supplier payment not found in this shop.', 404, 'NOT_FOUND');
    }
    if (payment.status === 'BOUNCED' || payment.status === 'REVERSED') {
      throw new AppError('This payment has already been reversed.', 409, 'CONFLICT');
    }

    // Reopen every allocated invoice strictly inside the same transaction
    const sortedAllocs = [...payment.allocations].sort((a, b) =>
      a.invoiceId.toString().localeCompare(b.invoiceId.toString()),
    );
    for (const alloc of sortedAllocs) {
      const inv = await PurchaseInvoiceModel.findOne(
        { _id: alloc.invoiceId, shopId: shopObjId },
        null,
        { session },
      );
      if (!inv) continue;
      inv.paidMinor = Math.max(0, inv.paidMinor - alloc.allocatedMinor);
      inv.outstandingMinor = inv.grandTotalMinor - inv.paidMinor - inv.creditedMinor;
      inv.paymentStatus =
        inv.outstandingMinor === 0 ? 'PAID' : inv.paidMinor > 0 ? 'PARTIAL' : 'UNPAID';
      await inv.save({ session });
    }

    const [reversalLedger] = await SupplierLedgerEntryModel.create(
      [
        {
          shopId: shopObjId,
          supplierId: payment.supplierId,
          entryType: 'PAYMENT_REVERSAL',
          direction: 'CREDIT_PAYABLE',
          signedAmountMinor: payment.amountMinor,
          currency: 'INR',
          entryDate: todayIstDateOnly(),
          sourceDocType: 'SUPPLIER_PAYMENT',
          sourceDocId: payment._id,
          sourceDocRef: payment.voucherNumber,
          notes: `Payment ${input.status}: ${input.reason}`,
          createdBy: actorObjId,
        },
      ],
      { session },
    );

    payment.status = input.status;
    payment.reversedBy = actorObjId;
    payment.reversedAt = new Date();
    payment.reversalReason = input.reason;
    payment.reversalLedgerEntryId = reversalLedger!._id;
    await payment.save({ session });

    const [supMap, names] = await Promise.all([
      loadSupplierNamesMap(shopObjId, [payment.supplierId]),
      loadUserNamesMap([payment.recordedBy]),
    ]);
    return toSupplierPaymentDto(
      payment,
      supMap.get(payment.supplierId.toString()) ?? 'Supplier',
      names.get(payment.recordedBy.toString()) ?? 'User',
    );
  });
}

export async function listSupplierPayments(
  shopId: string,
  query: {
    supplierId?: string;
    method?: string;
    status?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedSupplierPaymentsResponse> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { page, limit, skip } = clampPagination(query.page, query.limit);

  const filter: Record<string, unknown> = { shopId: shopObjId };
  if (query.supplierId) filter.supplierId = assertObjectId(query.supplierId, 'supplierId');
  if (query.method) filter.paymentMethod = query.method;
  if (query.status) filter.status = query.status;

  const [docs, total] = await Promise.all([
    SupplierPaymentModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    SupplierPaymentModel.countDocuments(filter),
  ]);
  const [supMap, names] = await Promise.all([
    loadSupplierNamesMap(
      shopObjId,
      docs.map((d) => d.supplierId),
    ),
    loadUserNamesMap(docs.map((d) => d.recordedBy)),
  ]);
  return {
    items: docs.map((d) =>
      toSupplierPaymentDto(
        d,
        supMap.get(d.supplierId.toString()) ?? 'Supplier',
        names.get(d.recordedBy.toString()) ?? 'User',
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getSupplierPaymentById(
  shopId: string,
  paymentId: string,
): Promise<SupplierPaymentDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const doc = await SupplierPaymentModel.findOne({
    _id: assertObjectId(paymentId, 'paymentId'),
    shopId: shopObjId,
  }).lean();
  if (!doc) {
    throw new AppError('Supplier payment not found in this shop.', 404, 'NOT_FOUND');
  }
  const [supMap, names] = await Promise.all([
    loadSupplierNamesMap(shopObjId, [doc.supplierId]),
    loadUserNamesMap([doc.recordedBy]),
  ]);
  return toSupplierPaymentDto(
    doc,
    supMap.get(doc.supplierId.toString()) ?? 'Supplier',
    names.get(doc.recordedBy.toString()) ?? 'User',
  );
}

export async function getSupplierLedger(
  shopId: string,
  supplierId: string,
  query: { page?: number; limit?: number },
): Promise<SupplierLedgerResponse> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const supplier = await loadSupplierOrThrow(shopObjId, supplierId);
  const { page, limit, skip } = clampPagination(query.page, query.limit);

  // Read chronologically ascending to compute exact running balance without drift.
  const allEntries = await SupplierLedgerEntryModel.find({
    shopId: shopObjId,
    supplierId: supplier._id,
  })
    .sort({ entryDate: 1, createdAt: 1 })
    .lean();

  let running = 0n;
  const withRunning = allEntries.map((entry) => {
    running += BigInt(entry.signedAmountMinor);
    return {
      id: entry._id.toString(),
      shopId: entry.shopId.toString(),
      supplierId: entry.supplierId.toString(),
      entryType: entry.entryType,
      direction: entry.direction,
      signedAmountMinor: entry.signedAmountMinor,
      runningBalanceMinor: Number(running),
      currency: 'INR' as const,
      entryDate: entry.entryDate,
      sourceDocType: entry.sourceDocType,
      sourceDocId: entry.sourceDocId.toString(),
      sourceDocRef: entry.sourceDocRef,
      notes: entry.notes ?? null,
      createdAt: entry.createdAt.toISOString(),
    };
  });

  const balances = await computeSupplierBalancesMap(shopObjId, [supplier._id]);
  const bal = balances.get(supplier._id.toString());

  // Present newest-first for UI pagination while keeping accurate historical running balance.
  const newestFirst = withRunning.reverse();
  return {
    supplierId: supplier._id.toString(),
    outstandingMinor: bal?.outstandingMinor ?? Number(running),
    unallocatedAdvanceMinor: bal?.unallocatedAdvanceMinor ?? 0,
    items: newestFirst.slice(skip, skip + limit),
    page,
    limit,
    total: newestFirst.length,
    totalPages: Math.max(1, Math.ceil(newestFirst.length / limit)),
  };
}

export async function getSupplierDues(
  shopId: string,
  options: { asOfDate?: string } = {},
): Promise<
  SupplierDuesResponse & {
    invoiceDetails: Array<{
      invoiceId: string;
      supplierId: string;
      supplierInvoiceNo: string;
      invoiceDate: string;
      dueDate: string;
      outstandingMinor: number;
      daysPastDue: number;
      invoiceAgeDays: number;
      dueStatus: 'NOT_DUE' | 'DUE_SOON' | 'OVERDUE';
      agingBucket: '0_30' | '31_60' | '61_90' | '90_PLUS';
    }>;
  }
> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const asOfDate = options.asOfDate ?? todayIstDateOnly();

  const [invoices, suppliers] = await Promise.all([
    PurchaseInvoiceModel.find({
      shopId: shopObjId,
      status: 'POSTED',
      outstandingMinor: { $gt: 0 },
    })
      .sort({ dueDate: 1 })
      .lean(),
    SupplierModel.find(
      { shopId: shopObjId },
      { _id: 1, businessName: 1, phone: 1, paymentTerms: 1, creditPeriodDays: 1 },
    ).lean(),
  ]);

  const supplierMap = new Map(suppliers.map((s) => [s._id.toString(), s]));
  const agingBuckets = {
    days0to30Minor: 0,
    days31to60Minor: 0,
    days61to90Minor: 0,
    days90PlusMinor: 0,
  };
  let totalDueMinor = 0;
  let totalOverdueMinor = 0;

  const bySupplier = new Map<
    string,
    {
      supplierId: string;
      businessName: string;
      phone: string;
      oldestUnpaidInvoiceNo: string | null;
      oldestDueDate: string | null;
      currentDueMinor: number;
      overdueMinor: number;
      totalOutstandingMinor: number;
      hasDueSoon: boolean;
    }
  >();

  const invoiceDetails = invoices.map((inv) => {
    const sup = supplierMap.get(inv.supplierId.toString());
    const aging = calculateInvoiceAgingMetrics({
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      paymentTerms: sup?.paymentTerms ?? 'CREDIT',
      creditPeriodDays: sup?.creditPeriodDays ?? 30,
      asOfDate,
    });

    totalDueMinor += inv.outstandingMinor;
    if (aging.dueStatus === 'OVERDUE') totalOverdueMinor += inv.outstandingMinor;

    if (aging.agingBucket === '0_30') agingBuckets.days0to30Minor += inv.outstandingMinor;
    else if (aging.agingBucket === '31_60') agingBuckets.days31to60Minor += inv.outstandingMinor;
    else if (aging.agingBucket === '61_90') agingBuckets.days61to90Minor += inv.outstandingMinor;
    else agingBuckets.days90PlusMinor += inv.outstandingMinor;

    const supKey = inv.supplierId.toString();
    const row = bySupplier.get(supKey) ?? {
      supplierId: supKey,
      businessName: sup?.businessName ?? inv.supplierSnapshot.businessName,
      phone: sup?.phone ?? inv.supplierSnapshot.phone,
      oldestUnpaidInvoiceNo: inv.supplierInvoiceNo,
      oldestDueDate: aging.effectiveDueDate,
      currentDueMinor: 0,
      overdueMinor: 0,
      totalOutstandingMinor: 0,
      hasDueSoon: false,
    };

    if (aging.dueStatus === 'OVERDUE') {
      row.overdueMinor += inv.outstandingMinor;
    } else {
      row.currentDueMinor += inv.outstandingMinor;
      if (aging.dueStatus === 'DUE_SOON') row.hasDueSoon = true;
    }
    row.totalOutstandingMinor += inv.outstandingMinor;
    if (!row.oldestDueDate || aging.effectiveDueDate < row.oldestDueDate) {
      row.oldestDueDate = aging.effectiveDueDate;
      row.oldestUnpaidInvoiceNo = inv.supplierInvoiceNo;
    }
    bySupplier.set(supKey, row);

    return {
      invoiceId: inv._id.toString(),
      supplierId: supKey,
      supplierInvoiceNo: inv.supplierInvoiceNo,
      invoiceDate: inv.invoiceDate,
      dueDate: aging.effectiveDueDate,
      outstandingMinor: inv.outstandingMinor,
      daysPastDue: aging.daysPastDue,
      invoiceAgeDays: aging.invoiceAgeDays,
      dueStatus: aging.dueStatus,
      agingBucket: aging.agingBucket,
    };
  });

  const items = [...bySupplier.values()].map((r) => ({
    supplierId: r.supplierId,
    businessName: r.businessName,
    phone: r.phone,
    bucket: (r.overdueMinor > 0 ? 'OVERDUE' : r.hasDueSoon ? 'DUE_SOON' : 'NOT_DUE') as
      'NOT_DUE' | 'DUE_SOON' | 'OVERDUE',
    oldestUnpaidInvoiceNo: r.oldestUnpaidInvoiceNo,
    oldestDueDate: r.oldestDueDate,
    currentDueMinor: r.currentDueMinor,
    overdueMinor: r.overdueMinor,
    totalOutstandingMinor: r.totalOutstandingMinor,
  }));

  return { agingBuckets, totalDueMinor, totalOverdueMinor, items, invoiceDetails };
}

export async function exportSupplierDuesCsv(shopId: string, asOfDate?: string): Promise<string> {
  const dues = await getSupplierDues(shopId, { asOfDate });
  const header = [
    'Supplier',
    'Phone',
    'Status',
    'Oldest Unpaid Invoice',
    'Due Date',
    'Current Due (INR)',
    'Overdue (INR)',
    'Total Outstanding (INR)',
  ].join(',');

  const rows = dues.items.map((row) =>
    [
      row.businessName,
      row.phone,
      row.bucket,
      row.oldestUnpaidInvoiceNo ?? '',
      row.oldestDueDate ?? '',
      (row.currentDueMinor / 100).toFixed(2),
      (row.overdueMinor / 100).toFixed(2),
      (row.totalOutstandingMinor / 100).toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [header, ...rows].join('\n');
}

// =============================================================================
// F. PURCHASE RETURNS & DEBIT NOTES / SUPPLIER CREDIT NOTES
// =============================================================================

export async function createPurchaseReturn(
  shopId: string,
  actorUserId: string,
  input: CreatePurchaseReturnRequest,
): Promise<{ purchaseReturn: PurchaseReturnDto; replayed: boolean }> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const actorObjId = assertObjectId(actorUserId, 'actorUserId');
  const requestHash = hashRequestPayload({
    supplierId: input.supplierId,
    grnId: input.grnId,
    invoiceId: input.invoiceId ?? null,
    returnDate: input.returnDate,
    reason: input.reason,
    settlementType: input.settlementType,
    items: [...input.items].sort((a, b) => a.grnLineIndex - b.grnLineIndex),
  });

  try {
    return await runInStrictTransaction(async (session) => {
      const existing = await PurchaseReturnModel.findOne(
        { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
        null,
        { session },
      ).lean();
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different purchase return.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const [supMap, names] = await Promise.all([
          loadSupplierNamesMap(shopObjId, [existing.supplierId]),
          loadUserNamesMap([existing.createdBy]),
        ]);
        return {
          purchaseReturn: toPurchaseReturnDto(
            existing,
            supMap.get(existing.supplierId.toString()) ?? 'Supplier',
            names.get(existing.createdBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }

      const supplier = await loadSupplierOrThrow(shopObjId, input.supplierId, { session });
      const grn = await GoodsReceiptModel.findOne(
        { _id: assertObjectId(input.grnId, 'grnId'), shopId: shopObjId },
        null,
        { session },
      ).lean();
      if (!grn) {
        throw new AppError('Goods receipt not found in this shop.', 404, 'NOT_FOUND');
      }
      if (grn.supplierId.toString() !== supplier._id.toString()) {
        throw new AppError(
          'Return supplier does not match the GRN supplier.',
          400,
          'SUPPLIER_MISMATCH',
        );
      }

      const invDoc = input.invoiceId
        ? await PurchaseInvoiceModel.findOne(
            { _id: assertObjectId(input.invoiceId, 'invoiceId'), shopId: shopObjId },
            null,
            { session },
          )
        : null;
      if (input.invoiceId && !invDoc) {
        throw new AppError('Purchase invoice not found in this shop.', 404, 'NOT_FOUND');
      }
      if (invDoc && invDoc.supplierId.toString() !== supplier._id.toString()) {
        throw new AppError(
          'Return supplier does not match the linked purchase invoice supplier.',
          400,
          'SUPPLIER_MISMATCH',
        );
      }

      // Aggregate prior returns on this GRN strictly inside transaction
      const priorReturns = await PurchaseReturnModel.find(
        { shopId: shopObjId, grnId: grn._id },
        null,
        { session },
      ).lean();

      const priorByLine = new Map<
        string,
        {
          qtyMilli: number;
          taxableMinor: number;
          cgstMinor: number;
          sgstMinor: number;
          igstMinor: number;
          totalMinor: number;
        }
      >();
      for (const ret of priorReturns) {
        for (const rl of ret.items) {
          const key = `${rl.grnLineIndex}:${rl.stockAction}`;
          const prev = priorByLine.get(key) ?? {
            qtyMilli: 0,
            taxableMinor: 0,
            cgstMinor: 0,
            sgstMinor: 0,
            igstMinor: 0,
            totalMinor: 0,
          };
          prev.qtyMilli += rl.returnQtyMilli;
          prev.taxableMinor += rl.taxableMinor;
          prev.cgstMinor += rl.cgstMinor;
          prev.sgstMinor += rl.sgstMinor;
          prev.igstMinor += rl.igstMinor;
          prev.totalMinor += rl.lineTotalMinor;
          priorByLine.set(key, prev);
        }
      }

      const productMap = await loadProductsWithUnits(
        shopObjId,
        input.items.map((i) => i.productId),
        { session },
      );
      const unitIds = [
        ...new Set([...productMap.values()].map((p) => p.product.unitId.toString())),
      ];
      const units = await UnitModel.find(
        { _id: { $in: unitIds.map((id) => new mongoose.Types.ObjectId(id)) }, shopId: shopObjId },
        { _id: 1, allowFractional: 1 },
        { session },
      ).lean();
      const fractionalMap = new Map(units.map((u) => [u._id.toString(), u.allowFractional]));

      const shop = await loadShopOrThrow(shopObjId, session);
      const isInterState = shop.state.trim().toLowerCase() !== supplier.state.trim().toLowerCase();

      const calcInputs = input.items.map((raw) => {
        const gLine = grn.items.find((gl) => gl.lineIndex === raw.grnLineIndex);
        if (!gLine || gLine.productId.toString() !== raw.productId) {
          throw new AppError(
            `GRN line index ${raw.grnLineIndex} not found or product mismatch.`,
            400,
            'VALIDATION_ERROR',
          );
        }
        const entry = productMap.get(raw.productId)!;
        const allowFractional = fractionalMap.get(entry.product.unitId.toString()) ?? false;
        const returnQtyMilli = toMilliUnits(raw.returnQty);
        assertUnitQuantityAllowed(returnQtyMilli, allowFractional);

        const originalQtyMilli =
          raw.stockAction === 'RESTOCK_DEDUCT'
            ? gLine.acceptedQtyMilli
            : gLine.damagedRejectedQtyMilli;
        if (originalQtyMilli <= 0) {
          throw new AppError(
            `GRN line ${raw.grnLineIndex} has zero eligible quantity for ${raw.stockAction}.`,
            400,
            'RETURN_QTY_EXCEEDED',
          );
        }

        // Compute original GRN line taxable/GST totals in integer paise
        const origCalc = calculatePurchaseDocument({
          shopTaxConfig: shop.taxConfig,
          shopState: shop.state,
          supplierState: supplier.state,
          supplierGstin: supplier.gstin ?? null,
          items: [
            {
              productId: gLine.productId.toString(),
              variantId: gLine.variantId ? gLine.variantId.toString() : null,
              qtyMilli: originalQtyMilli,
              unitCostMinor: gLine.unitCostMinor,
              gstPercent: gLine.gstPercent as GstSlab,
              taxInclusive: gLine.taxInclusive,
            },
          ],
        });
        const origLine = origCalc.lines[0]!;
        const prior = priorByLine.get(`${raw.grnLineIndex}:${raw.stockAction}`);

        return {
          raw,
          gLine,
          isInterState,
          calcInput: {
            grnLineIndex: raw.grnLineIndex,
            productId: raw.productId,
            variantId: raw.variantId ?? null,
            stockAction: raw.stockAction,
            originalQtyMilli,
            alreadyReturnedQtyMilli: prior?.qtyMilli ?? 0,
            returnQtyMilli,
            originalTaxableMinor: origLine.taxableMinor,
            originalCgstMinor: origLine.cgstMinor,
            originalSgstMinor: origLine.sgstMinor,
            originalIgstMinor: origLine.igstMinor,
            originalLineTotalMinor: origLine.lineTotalMinor,
            alreadyReturnedTaxableMinor: prior?.taxableMinor ?? 0,
            alreadyReturnedCgstMinor: prior?.cgstMinor ?? 0,
            alreadyReturnedSgstMinor: prior?.sgstMinor ?? 0,
            alreadyReturnedIgstMinor: prior?.igstMinor ?? 0,
            alreadyReturnedTotalMinor: prior?.totalMinor ?? 0,
          },
        };
      });

      const returnCalc = calculatePurchaseReturnDocument({
        lines: calcInputs.map((c) => c.calcInput),
      });

      const financialYear = getIndianFinancialYearCode(new Date(`${input.returnDate}T06:00:00Z`));
      const returnNumber = await nextProcurementNumber(shopObjId, financialYear, 'PRET', session);

      // Apply SUPPLIER_RETURN stock movements ONLY for RESTOCK_DEDUCT lines (deadlock-sorted)
      const stockTargets = returnCalc.lines
        .map((cl, idx) => ({ cl, idx }))
        .filter((x) => x.cl.sellableStockDeductMilli > 0)
        .sort((a, b) => {
          const ka = `${a.cl.productId}:${a.cl.variantId ?? ''}`;
          const kb = `${b.cl.productId}:${b.cl.variantId ?? ''}`;
          return ka.localeCompare(kb);
        });

      const movementByIdx = new Map<number, mongoose.Types.ObjectId>();
      for (const target of stockTargets) {
        const moveRes = await applyStockMovementInSession({
          shopId: shopObjId.toString(),
          productId: target.cl.productId,
          variantId: target.cl.variantId ?? null,
          movementType: 'SUPPLIER_RETURN',
          reasonCode:
            input.reason === 'EXPIRED'
              ? 'EXPIRED'
              : input.reason === 'DAMAGED'
                ? 'DAMAGED'
                : 'OTHER',
          mode: 'REMOVE',
          quantityMilli: target.cl.sellableStockDeductMilli,
          actorUserId: actorObjId.toString(),
          referenceId: returnNumber,
          idempotencyKey: `${input.idempotencyKey}:ret:${target.idx}`,
          notes: `Purchase return against ${grn.grnNumber}`,
          session,
        });
        movementByIdx.set(target.idx, moveRes.movement._id);
      }

      const embeddedItems = returnCalc.lines.map((cl, idx) => {
        const gLine = calcInputs[idx]!.gLine;
        return {
          grnLineIndex: cl.grnLineIndex,
          productId: gLine.productId,
          variantId: gLine.variantId ?? null,
          productName: gLine.productName,
          sku: gLine.sku,
          unitCode: gLine.unitCode,
          hsnCode: gLine.hsnCode ?? null,
          stockAction: cl.stockAction,
          returnQtyMilli: cl.returnQtyMilli,
          unitCostMinor: gLine.unitCostMinor,
          gstPercent: gLine.gstPercent,
          taxInclusive: gLine.taxInclusive,
          taxableMinor: cl.taxableMinor,
          cgstMinor: cl.cgstMinor,
          sgstMinor: cl.sgstMinor,
          igstMinor: cl.igstMinor,
          taxMinor: cl.taxMinor,
          lineTotalMinor: cl.lineTotalMinor,
          stockMovementId: movementByIdx.get(idx) ?? null,
        };
      });

      const [retDoc] = await PurchaseReturnModel.create(
        [
          {
            shopId: shopObjId,
            returnNumber,
            financialYear,
            supplierId: supplier._id,
            poId: grn.poId ?? null,
            grnId: grn._id,
            invoiceId: invDoc ? invDoc._id : null,
            returnDate: input.returnDate,
            reason: input.reason,
            settlementType: input.settlementType,
            supplierCreditNoteNo: input.supplierCreditNoteNo ?? null,
            supplierCreditNoteDate: input.supplierCreditNoteDate ?? null,
            items: embeddedItems,
            subtotalMinor: returnCalc.totalTaxableMinor,
            totalTaxableMinor: returnCalc.totalTaxableMinor,
            totalCgstMinor: returnCalc.totalCgstMinor,
            totalSgstMinor: returnCalc.totalSgstMinor,
            totalIgstMinor: returnCalc.totalIgstMinor,
            totalTaxMinor: returnCalc.totalTaxMinor,
            roundOffMinor: returnCalc.roundOffMinor,
            grandTotalMinor: returnCalc.grandTotalMinor,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            createdBy: actorObjId,
          },
        ],
        { session },
      );

      // Post debit payable ledger entry reducing supplier balance
      const [ledgerDoc] = await SupplierLedgerEntryModel.create(
        [
          {
            shopId: shopObjId,
            supplierId: supplier._id,
            entryType: 'PURCHASE_RETURN',
            direction: 'DEBIT_PAYABLE',
            signedAmountMinor: -returnCalc.grandTotalMinor,
            currency: 'INR',
            entryDate: input.returnDate,
            sourceDocType: 'PURCHASE_RETURN',
            sourceDocId: retDoc!._id,
            sourceDocRef: returnNumber,
            notes: `Purchase return (${input.reason}) against ${grn.grnNumber}`,
            createdBy: actorObjId,
          },
        ],
        { session },
      );

      retDoc!.ledgerEntryId = ledgerDoc!._id;
      await retDoc!.save({ session });

      // Apply return credit to linked posted invoice up to its remaining outstanding balance
      if (invDoc && invDoc.status === 'POSTED' && invDoc.outstandingMinor > 0) {
        const creditApplied = Math.min(invDoc.outstandingMinor, returnCalc.grandTotalMinor);
        invDoc.creditedMinor += creditApplied;
        invDoc.outstandingMinor = invDoc.grandTotalMinor - invDoc.paidMinor - invDoc.creditedMinor;
        invDoc.paymentStatus =
          invDoc.outstandingMinor === 0 ? 'PAID' : invDoc.paidMinor > 0 ? 'PARTIAL' : 'UNPAID';
        await invDoc.save({ session });
      }

      const names = await loadUserNamesMap([actorObjId]);
      return {
        purchaseReturn: toPurchaseReturnDto(
          retDoc!,
          supplier.businessName,
          names.get(actorObjId.toString()) ?? 'User',
        ),
        replayed: false,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await PurchaseReturnModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (winner.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different purchase return.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const [supMap, names] = await Promise.all([
          loadSupplierNamesMap(shopObjId, [winner.supplierId]),
          loadUserNamesMap([winner.createdBy]),
        ]);
        return {
          purchaseReturn: toPurchaseReturnDto(
            winner,
            supMap.get(winner.supplierId.toString()) ?? 'Supplier',
            names.get(winner.createdBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }
      throw new AppError(
        'A duplicate purchase return request conflicted. Please retry with the same key.',
        409,
        'CONFLICT',
      );
    }
    throw error;
  }
}

export async function attachSupplierCreditNote(
  shopId: string,
  returnId: string,
  input: AttachSupplierCreditNoteRequest,
): Promise<PurchaseReturnDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const updated = await PurchaseReturnModel.findOneAndUpdate(
    { _id: assertObjectId(returnId, 'returnId'), shopId: shopObjId },
    {
      $set: {
        supplierCreditNoteNo: input.supplierCreditNoteNo,
        supplierCreditNoteDate: input.supplierCreditNoteDate,
      },
    },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!updated) {
    throw new AppError('Purchase return not found in this shop.', 404, 'NOT_FOUND');
  }
  const [supMap, names] = await Promise.all([
    loadSupplierNamesMap(shopObjId, [updated.supplierId]),
    loadUserNamesMap([updated.createdBy]),
  ]);
  return toPurchaseReturnDto(
    updated,
    supMap.get(updated.supplierId.toString()) ?? 'Supplier',
    names.get(updated.createdBy.toString()) ?? 'User',
  );
}

export async function listPurchaseReturns(
  shopId: string,
  query: {
    supplierId?: string;
    grnId?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedPurchaseReturnsResponse> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const { page, limit, skip } = clampPagination(query.page, query.limit);

  const filter: Record<string, unknown> = { shopId: shopObjId };
  if (query.supplierId) filter.supplierId = assertObjectId(query.supplierId, 'supplierId');
  if (query.grnId) filter.grnId = assertObjectId(query.grnId, 'grnId');

  const [docs, total] = await Promise.all([
    PurchaseReturnModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    PurchaseReturnModel.countDocuments(filter),
  ]);
  const [supMap, names] = await Promise.all([
    loadSupplierNamesMap(
      shopObjId,
      docs.map((d) => d.supplierId),
    ),
    loadUserNamesMap(docs.map((d) => d.createdBy)),
  ]);
  return {
    items: docs.map((d) =>
      toPurchaseReturnDto(
        d,
        supMap.get(d.supplierId.toString()) ?? 'Supplier',
        names.get(d.createdBy.toString()) ?? 'User',
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getPurchaseReturnById(
  shopId: string,
  returnId: string,
): Promise<PurchaseReturnDto> {
  const shopObjId = assertObjectId(shopId, 'shopId');
  const doc = await PurchaseReturnModel.findOne({
    _id: assertObjectId(returnId, 'returnId'),
    shopId: shopObjId,
  }).lean();
  if (!doc) {
    throw new AppError('Purchase return not found in this shop.', 404, 'NOT_FOUND');
  }
  const [supMap, names] = await Promise.all([
    loadSupplierNamesMap(shopObjId, [doc.supplierId]),
    loadUserNamesMap([doc.createdBy]),
  ]);
  return toPurchaseReturnDto(
    doc,
    supMap.get(doc.supplierId.toString()) ?? 'Supplier',
    names.get(doc.createdBy.toString()) ?? 'User',
  );
}
