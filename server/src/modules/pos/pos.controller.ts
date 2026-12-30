import type { Request, Response } from 'express';
import {
  idempotencyKeySchema,
  type CheckoutPreviewRequest,
  type CheckoutRequest,
  type CreateHeldBillRequest,
  type CreateRefundRequest,
  type CreateReturnRequest,
  type ShopRole,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { roleHasPermission } from '../rbac/permissions.js';
import {
  cancelHeldBill,
  checkoutSale,
  createHeldBill,
  createRefund,
  createReturn,
  exportPaymentsCsv,
  findPosProductByBarcode,
  getReceiptData,
  getSaleDetails,
  listHeldBills,
  listPayments,
  listPosProducts,
  listReturns,
  listSales,
  previewCheckout,
  resumeHeldBill,
} from './pos.service.js';

function requireTenant(req: Request): { shopId: string; role: ShopRole } {
  if (!req.tenant) {
    throw new AppError('Tenant membership required.', 403, 'MEMBERSHIP_REQUIRED');
  }
  return { shopId: req.tenant.shopId, role: req.tenant.role };
}

function requireUserId(req: Request): string {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }
  return req.auth.userId;
}

function extractIdempotencyKey(req: Request, bodyKey?: string): string | undefined {
  const headerVal = req.header('Idempotency-Key');
  const candidate = headerVal?.trim() || bodyKey?.trim() || undefined;
  if (!candidate) return undefined;
  const parsed = idempotencyKeySchema.safeParse(candidate);
  if (!parsed.success) {
    throw new AppError(
      parsed.error.issues[0]?.message ?? 'Invalid Idempotency-Key header.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return parsed.data;
}

export async function listPosProductsHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const items = await listPosProducts(shopId, {
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
    limit: req.query.limit ? Number(req.query.limit) : 50,
  });
  res.status(200).json({ items });
}

export async function barcodeLookupHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const product = await findPosProductByBarcode(shopId, String(req.params.barcode));
  res.status(200).json({ product });
}

export async function checkoutPreviewHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const calculation = await previewCheckout(shopId, role, req.body as CheckoutPreviewRequest);
  res.status(200).json({ calculation });
}

export async function checkoutHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CheckoutRequest;
  const idempotencyKey = extractIdempotencyKey(req, body.idempotencyKey);
  const { result, replayed } = await checkoutSale(shopId, userId, role, {
    ...body,
    idempotencyKey,
  });
  if (replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(replayed ? 200 : 201).json(result);
}

export async function listHeldBillsHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const items = await listHeldBills(shopId, userId, role);
  res.status(200).json({ items });
}

export async function createHeldBillHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const heldBill = await createHeldBill(shopId, userId, req.body as CreateHeldBillRequest);
  res.status(201).json({ heldBill });
}

export async function resumeHeldBillHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const heldBill = await resumeHeldBill(shopId, String(req.params.heldBillId), userId, role);
  res.status(200).json({ heldBill });
}

export async function cancelHeldBillHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  await cancelHeldBill(shopId, String(req.params.heldBillId));
  res.status(200).json({ message: 'Held bill cancelled.' });
}

export async function listSalesHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await listSales(shopId, userId, role, {
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    paymentMethod:
      typeof req.query.paymentMethod === 'string' ? req.query.paymentMethod : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function getSaleDetailsHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await getSaleDetails(shopId, String(req.params.saleId), userId, role);
  res.status(200).json(result);
}

export async function getReceiptHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await getReceiptData(shopId, String(req.params.saleId), userId, role);
  res.status(200).json(result);
}

export async function createReturnHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateReturnRequest;
  const requestsPayoutOrAdvance =
    (body.refundMethod !== undefined && body.refundMethod !== 'KHATA_ADJUSTMENT') ||
    body.excessRefundSettlement === 'CUSTOMER_ADVANCE';
  if (requestsPayoutOrAdvance && !roleHasPermission(role, 'pos.refunds.process')) {
    throw new AppError(
      'You do not have permission to process refunds or create customer advances.',
      403,
      'INSUFFICIENT_PERMISSION',
    );
  }
  const idempotencyKey = extractIdempotencyKey(req, body.idempotencyKey);
  const { returnRecord, refundRecord, refunds, replayed } = await createReturn(
    shopId,
    String(req.params.saleId),
    userId,
    role,
    { ...body, idempotencyKey },
  );
  if (replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(replayed ? 200 : 201).json({ return: returnRecord, refund: refundRecord, refunds });
}

export async function listReturnsHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const result = await listReturns(shopId, {
    saleId: typeof req.query.saleId === 'string' ? req.query.saleId : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
    actorRole: role,
  });
  res.status(200).json(result);
}

export async function createRefundHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateRefundRequest;
  const idempotencyKey = extractIdempotencyKey(req, body.idempotencyKey);
  const { refund, replayed } = await createRefund(shopId, String(req.params.returnId), userId, {
    ...body,
    idempotencyKey,
  });
  if (replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(replayed ? 200 : 201).json({ refund });
}

export async function listPaymentsHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await listPayments(shopId, userId, role, {
    method: typeof req.query.method === 'string' ? req.query.method : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function exportPaymentsCsvHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const csv = await exportPaymentsCsv(shopId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="payments-ledger.csv"');
  res.status(200).send(csv);
}
