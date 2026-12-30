import {
  billCalculationResultSchema,
  checkoutResponseSchema,
  heldBillDtoSchema,
  invoiceDtoSchema,
  paginatedPaymentsResponseSchema,
  paginatedReturnsResponseSchema,
  paginatedSalesResponseSchema,
  paymentDtoSchema,
  posProductDtoSchema,
  refundDtoSchema,
  returnDtoSchema,
  saleDtoSchema,
  type BillCalculationResultDto,
  type CheckoutPreviewRequest,
  type CheckoutRequest,
  type CheckoutResponse,
  type CreateHeldBillRequest,
  type CreateRefundRequest,
  type CreateReturnRequest,
  type HeldBillDto,
  type InvoiceDto,
  type PaginatedPaymentsResponse,
  type PaginatedReturnsResponse,
  type PaginatedSalesResponse,
  type PaymentDto,
  type PosProductDto,
  type RefundDto,
  type ReturnDto,
  type SaleDto,
} from '@dukaaniq/contracts';
import { z } from 'zod';
import { apiRequest, apiRequestText } from '../../../lib/apiClient';

function posBase(shopId: string): string {
  return `/api/v1/shops/${encodeURIComponent(shopId)}/pos`;
}

export function generateIdempotencyKey(prefix = 'pos'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

// --- Products & Barcode ---

export async function listPosProductsApi(
  shopId: string,
  params?: { search?: string; categoryId?: string; limit?: number },
): Promise<PosProductDto[]> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.categoryId) qs.set('categoryId', params.categoryId);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<{ items: unknown[] }>(`${posBase(shopId)}/products${suffix}`);
  return z.array(posProductDtoSchema).parse(raw.items);
}

export async function findPosProductByBarcodeApi(
  shopId: string,
  barcode: string,
): Promise<PosProductDto> {
  const raw = await apiRequest<{ product: unknown }>(
    `${posBase(shopId)}/products/barcode/${encodeURIComponent(barcode.trim())}`,
  );
  return posProductDtoSchema.parse(raw.product);
}

// --- Checkout Preview & Atomic Checkout ---

export async function previewCheckoutApi(
  shopId: string,
  payload: CheckoutPreviewRequest,
): Promise<BillCalculationResultDto> {
  const raw = await apiRequest<{ calculation: unknown }>(`${posBase(shopId)}/checkout/preview`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return billCalculationResultSchema.parse(raw.calculation);
}

export async function checkoutSaleApi(
  shopId: string,
  payload: CheckoutRequest,
  idempotencyKey: string,
): Promise<{ data: CheckoutResponse; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<unknown>(`${posBase(shopId)}/checkout`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  return { data: checkoutResponseSchema.parse(raw), replayed };
}

// --- Held Bills ---

export interface ResumedHeldBill {
  id: string;
  label: string | null;
  customerSnapshot: {
    name: string;
    phone: string | null;
    state: string | null;
    gstin: string | null;
  };
  gstMode: 'INCLUSIVE' | 'EXCLUSIVE' | null;
  notes: string | null;
  billDiscount: {
    type: 'FLAT' | 'PERCENT';
    amountMinor: number | null;
    basisPoints: number | null;
  } | null;
  items: Array<{
    productId: string;
    name: string;
    sku: string;
    quantity: number;
    unitPriceSnapshotMinor: number;
    currentUnitPriceMinor: number;
    priceChanged: boolean;
    available: boolean;
    currentStock: number;
    lineDiscount: {
      type: 'FLAT' | 'PERCENT';
      amountMinor: number | null;
      basisPoints: number | null;
    } | null;
  }>;
}

export async function listHeldBillsApi(shopId: string): Promise<HeldBillDto[]> {
  const raw = await apiRequest<{ items: unknown[] }>(`${posBase(shopId)}/held-bills`);
  return z.array(heldBillDtoSchema).parse(raw.items);
}

export async function createHeldBillApi(
  shopId: string,
  payload: CreateHeldBillRequest,
): Promise<HeldBillDto> {
  const raw = await apiRequest<{ heldBill: unknown }>(`${posBase(shopId)}/held-bills`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return heldBillDtoSchema.parse(raw.heldBill);
}

export async function resumeHeldBillApi(
  shopId: string,
  heldBillId: string,
): Promise<ResumedHeldBill> {
  const raw = await apiRequest<{ heldBill: ResumedHeldBill }>(
    `${posBase(shopId)}/held-bills/${encodeURIComponent(heldBillId)}/resume`,
    { method: 'POST' },
  );
  return raw.heldBill;
}

export async function cancelHeldBillApi(shopId: string, heldBillId: string): Promise<void> {
  await apiRequest<{ message: string }>(
    `${posBase(shopId)}/held-bills/${encodeURIComponent(heldBillId)}`,
    { method: 'DELETE' },
  );
}

// --- Sales, Details & Receipts ---

export interface SaleDetailsResponse {
  sale: SaleDto;
  invoice: InvoiceDto | null;
  payments: PaymentDto[];
  returns: ReturnDto[];
  refunds: RefundDto[];
}

export async function listSalesApi(
  shopId: string,
  params?: {
    search?: string;
    status?: string;
    paymentMethod?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedSalesResponse> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.status) qs.set('status', params.status);
  if (params?.paymentMethod) qs.set('paymentMethod', params.paymentMethod);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${posBase(shopId)}/sales${suffix}`);
  return paginatedSalesResponseSchema.parse(raw);
}

export async function getSaleDetailsApi(
  shopId: string,
  saleId: string,
): Promise<SaleDetailsResponse> {
  const raw = await apiRequest<{
    sale: unknown;
    invoice: unknown;
    payments: unknown[];
    returns: unknown[];
    refunds: unknown[];
  }>(`${posBase(shopId)}/sales/${encodeURIComponent(saleId)}`);
  return {
    sale: saleDtoSchema.parse(raw.sale),
    invoice: raw.invoice ? invoiceDtoSchema.parse(raw.invoice) : null,
    payments: z.array(paymentDtoSchema).parse(raw.payments),
    returns: z.array(returnDtoSchema).parse(raw.returns),
    refunds: z.array(refundDtoSchema).parse(raw.refunds),
  };
}

export async function getReceiptApi(
  shopId: string,
  saleId: string,
): Promise<{ invoice: InvoiceDto; sale: SaleDto; payments: PaymentDto[] }> {
  const raw = await apiRequest<{ invoice: unknown; sale: unknown; payments: unknown[] }>(
    `${posBase(shopId)}/sales/${encodeURIComponent(saleId)}/receipt`,
  );
  return {
    invoice: invoiceDtoSchema.parse(raw.invoice),
    sale: saleDtoSchema.parse(raw.sale),
    payments: z.array(paymentDtoSchema).parse(raw.payments),
  };
}

// --- Returns & Refunds ---

export async function createReturnApi(
  shopId: string,
  saleId: string,
  payload: CreateReturnRequest,
  idempotencyKey: string,
): Promise<{
  returnRecord: ReturnDto;
  refundRecord: RefundDto | null;
  refunds: RefundDto[];
  replayed: boolean;
}> {
  let replayed = false;
  const raw = await apiRequest<{
    return: unknown;
    refund: unknown | null;
    refunds?: unknown[];
  }>(`${posBase(shopId)}/sales/${encodeURIComponent(saleId)}/returns`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  const refundRecord = raw.refund ? refundDtoSchema.parse(raw.refund) : null;
  const refunds = raw.refunds
    ? z.array(refundDtoSchema).parse(raw.refunds)
    : refundRecord
      ? [refundRecord]
      : [];
  return {
    returnRecord: returnDtoSchema.parse(raw.return),
    refundRecord,
    refunds,
    replayed,
  };
}

export async function listReturnsApi(
  shopId: string,
  params?: { saleId?: string; page?: number; limit?: number },
): Promise<PaginatedReturnsResponse> {
  const qs = new URLSearchParams();
  if (params?.saleId) qs.set('saleId', params.saleId);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${posBase(shopId)}/returns${suffix}`);
  return paginatedReturnsResponseSchema.parse(raw);
}

export async function createRefundApi(
  shopId: string,
  returnId: string,
  payload: CreateRefundRequest,
  idempotencyKey: string,
): Promise<{ refund: RefundDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ refund: unknown }>(
    `${posBase(shopId)}/returns/${encodeURIComponent(returnId)}/refunds`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
      onResponse: (res) => {
        replayed = res.headers.get('idempotent-replayed') === 'true';
      },
    },
  );
  return { refund: refundDtoSchema.parse(raw.refund), replayed };
}

// --- Payments Ledger ---

export async function listPaymentsApi(
  shopId: string,
  params?: { method?: string; status?: string; page?: number; limit?: number },
): Promise<PaginatedPaymentsResponse> {
  const qs = new URLSearchParams();
  if (params?.method) qs.set('method', params.method);
  if (params?.status) qs.set('status', params.status);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${posBase(shopId)}/payments${suffix}`);
  return paginatedPaymentsResponseSchema.parse(raw);
}

export async function exportPaymentsCsvApi(shopId: string): Promise<string> {
  return apiRequestText(`${posBase(shopId)}/payments/export`, {
    headers: { Accept: 'text/csv' },
  });
}
