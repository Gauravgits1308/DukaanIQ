import type { Request, Response } from 'express';
import {
  requiredIdempotencyKeySchema,
  type AllocateAdvancePaymentRequest,
  type ApproveInvoiceVarianceRequest,
  type AttachSupplierCreditNoteRequest,
  type CancelPurchaseOrderRequest,
  type ClosePurchaseOrderRequest,
  type CreateGoodsReceiptRequest,
  type CreatePurchaseInvoiceRequest,
  type CreatePurchaseOrderRequest,
  type CreatePurchaseReturnRequest,
  type CreateSupplierPaymentRequest,
  type CreateSupplierRequest,
  type PurchaseOrderPreviewRequest,
  type ReverseSupplierPaymentRequest,
  type UpdatePurchaseOrderRequest,
  type UpdateSupplierRequest,
  type VoidPurchaseInvoiceRequest,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import {
  allocateAdvancePayment,
  approveInvoiceVariance,
  attachSupplierCreditNote,
  createPurchaseInvoice,
  createPurchaseReturn,
  createSupplierPayment,
  exportSupplierDuesCsv,
  getPurchaseInvoiceById,
  getPurchaseReturnById,
  getSupplierDues,
  getSupplierLedger,
  getSupplierPaymentById,
  listPurchaseInvoices,
  listPurchaseReturns,
  listSupplierPayments,
  previewPurchaseInvoice,
  reverseSupplierPayment,
  voidPurchaseInvoice,
} from './purchases-finance.service.js';
import {
  archiveSupplier,
  cancelPurchaseOrder,
  closePurchaseOrder,
  confirmPurchaseOrder,
  createGoodsReceipt,
  createPurchaseOrder,
  createSupplier,
  getGoodsReceiptById,
  getPurchaseOrderById,
  getPurchasesHistory,
  getPurchasesOverview,
  getSupplierById,
  listGoodsReceipts,
  listPurchaseOrders,
  listSuppliers,
  previewPurchaseOrder,
  updatePurchaseOrder,
  updateSupplier,
} from './purchases.service.js';

function requireTenantShopId(req: Request): string {
  if (!req.tenant) {
    throw new AppError('Tenant membership required.', 403, 'MEMBERSHIP_REQUIRED');
  }
  return req.tenant.shopId;
}

function requireUserId(req: Request): string {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }
  return req.auth.userId;
}

function resolveRequiredIdempotencyKey(req: Request, bodyKey: string): string {
  const headerVal = req.header('Idempotency-Key')?.trim();
  const candidate = headerVal || bodyKey?.trim();
  const parsed = requiredIdempotencyKeySchema.safeParse(candidate);
  if (!parsed.success) {
    throw new AppError(
      parsed.error.issues[0]?.message ?? 'Valid Idempotency-Key is required.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return parsed.data;
}

// --- Suppliers ---

export async function listSuppliersHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await listSuppliers(shopId, {
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    includeArchived: req.query.includeArchived === 'true',
    sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createSupplierHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const result = await createSupplier(shopId, userId, req.body as CreateSupplierRequest);
  res.status(201).json(result);
}

export async function getSupplierHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const supplier = await getSupplierById(shopId, String(req.params.supplierId));
  res.status(200).json({ supplier });
}

export async function updateSupplierHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const result = await updateSupplier(
    shopId,
    String(req.params.supplierId),
    userId,
    req.body as UpdateSupplierRequest,
  );
  res.status(200).json(result);
}

export async function archiveSupplierHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const supplier = await archiveSupplier(shopId, String(req.params.supplierId), userId);
  res.status(200).json({ supplier });
}

export async function getSupplierLedgerHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await getSupplierLedger(shopId, String(req.params.supplierId), {
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

// --- Overview & History ---

export async function getPurchasesOverviewHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const overview = await getPurchasesOverview(shopId);
  res.status(200).json(overview);
}

export async function getPurchasesHistoryHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await getPurchasesHistory(shopId, {
    supplierId: typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

// --- Purchase Orders ---

export async function previewPurchaseOrderHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const calculation = await previewPurchaseOrder(shopId, req.body as PurchaseOrderPreviewRequest);
  res.status(200).json({ calculation });
}

export async function listPurchaseOrdersHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await listPurchaseOrders(shopId, {
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    supplierId: typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createPurchaseOrderHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as CreatePurchaseOrderRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const { purchaseOrder, replayed } = await createPurchaseOrder(shopId, userId, {
    ...body,
    idempotencyKey,
  });
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json({ purchaseOrder });
}

export async function getPurchaseOrderHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await getPurchaseOrderById(shopId, String(req.params.poId));
  res.status(200).json(result);
}

export async function updatePurchaseOrderHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const purchaseOrder = await updatePurchaseOrder(
    shopId,
    String(req.params.poId),
    req.body as UpdatePurchaseOrderRequest,
  );
  res.status(200).json({ purchaseOrder });
}

export async function confirmPurchaseOrderHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const purchaseOrder = await confirmPurchaseOrder(shopId, String(req.params.poId), userId);
  res.status(200).json({ purchaseOrder });
}

export async function cancelPurchaseOrderHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const purchaseOrder = await cancelPurchaseOrder(
    shopId,
    String(req.params.poId),
    userId,
    req.body as CancelPurchaseOrderRequest,
  );
  res.status(200).json({ purchaseOrder });
}

export async function closePurchaseOrderHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const purchaseOrder = await closePurchaseOrder(
    shopId,
    String(req.params.poId),
    userId,
    req.body as ClosePurchaseOrderRequest,
  );
  res.status(200).json({ purchaseOrder });
}

// --- Goods Receipts (GRN) ---

export async function listGoodsReceiptsHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await listGoodsReceipts(shopId, {
    poId: typeof req.query.poId === 'string' ? req.query.poId : undefined,
    supplierId: typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createGoodsReceiptHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as CreateGoodsReceiptRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const { goodsReceipt, replayed } = await createGoodsReceipt(shopId, userId, {
    ...body,
    idempotencyKey,
  });
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json({ goodsReceipt });
}

export async function getGoodsReceiptHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const goodsReceipt = await getGoodsReceiptById(shopId, String(req.params.grnId));
  res.status(200).json({ goodsReceipt });
}

// --- Purchase Invoices ---

export async function previewPurchaseInvoiceHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await previewPurchaseInvoice(shopId, req.body as CreatePurchaseInvoiceRequest);
  res.status(200).json(result);
}

export async function listPurchaseInvoicesHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await listPurchaseInvoices(shopId, {
    supplierId: typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    paymentStatus:
      typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : undefined,
    matchStatus: typeof req.query.matchStatus === 'string' ? req.query.matchStatus : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createPurchaseInvoiceHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as CreatePurchaseInvoiceRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const { invoice, replayed } = await createPurchaseInvoice(shopId, userId, {
    ...body,
    idempotencyKey,
  });
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json({ invoice });
}

export async function getPurchaseInvoiceHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const invoice = await getPurchaseInvoiceById(shopId, String(req.params.invoiceId));
  res.status(200).json({ invoice });
}

export async function approveInvoiceVarianceHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const invoice = await approveInvoiceVariance(
    shopId,
    String(req.params.invoiceId),
    userId,
    req.body as ApproveInvoiceVarianceRequest,
  );
  res.status(200).json({ invoice });
}

export async function voidPurchaseInvoiceHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as VoidPurchaseInvoiceRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const invoice = await voidPurchaseInvoice(shopId, String(req.params.invoiceId), userId, {
    ...body,
    idempotencyKey,
  });
  res.status(200).json({ invoice });
}

// --- Supplier Payments & Dues ---

export async function listSupplierPaymentsHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await listSupplierPayments(shopId, {
    supplierId: typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined,
    method: typeof req.query.method === 'string' ? req.query.method : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createSupplierPaymentHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as CreateSupplierPaymentRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const { payment, replayed } = await createSupplierPayment(shopId, userId, {
    ...body,
    idempotencyKey,
  });
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json({ payment });
}

export async function getSupplierPaymentHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const payment = await getSupplierPaymentById(shopId, String(req.params.paymentId));
  res.status(200).json({ payment });
}

export async function allocateAdvancePaymentHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as AllocateAdvancePaymentRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const { payment, replayed } = await allocateAdvancePayment(
    shopId,
    String(req.params.paymentId),
    userId,
    {
      ...body,
      idempotencyKey,
    },
  );
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(200).json({ payment });
}

export async function reverseSupplierPaymentHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as ReverseSupplierPaymentRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const payment = await reverseSupplierPayment(shopId, String(req.params.paymentId), userId, {
    ...body,
    idempotencyKey,
  });
  res.status(200).json({ payment });
}

export async function getSupplierDuesHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const asOfDate = typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined;
  const result = await getSupplierDues(shopId, { asOfDate });
  res.status(200).json(result);
}

export async function exportSupplierDuesCsvHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const asOfDate = typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined;
  const csv = await exportSupplierDuesCsv(shopId, asOfDate);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="supplier-dues.csv"');
  res.status(200).send(csv);
}

// --- Purchase Returns ---

export async function listPurchaseReturnsHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await listPurchaseReturns(shopId, {
    supplierId: typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined,
    grnId: typeof req.query.grnId === 'string' ? req.query.grnId : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createPurchaseReturnHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as CreatePurchaseReturnRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const { purchaseReturn, replayed } = await createPurchaseReturn(shopId, userId, {
    ...body,
    idempotencyKey,
  });
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json({ purchaseReturn });
}

export async function getPurchaseReturnHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const purchaseReturn = await getPurchaseReturnById(shopId, String(req.params.returnId));
  res.status(200).json({ purchaseReturn });
}

export async function attachSupplierCreditNoteHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const purchaseReturn = await attachSupplierCreditNote(
    shopId,
    String(req.params.returnId),
    req.body as AttachSupplierCreditNoteRequest,
  );
  res.status(200).json({ purchaseReturn });
}
