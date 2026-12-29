import {
  goodsReceiptDtoSchema,
  paginatedGoodsReceiptsResponseSchema,
  paginatedPurchaseInvoicesResponseSchema,
  paginatedPurchaseOrdersResponseSchema,
  paginatedPurchaseReturnsResponseSchema,
  paginatedSupplierPaymentsResponseSchema,
  paginatedSuppliersResponseSchema,
  purchaseCalculationResultSchema,
  purchaseInvoiceDtoSchema,
  purchaseOrderDtoSchema,
  purchaseReturnDtoSchema,
  supplierDtoSchema,
  supplierDuesResponseSchema,
  supplierLedgerResponseSchema,
  supplierPaymentDtoSchema,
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
  type GoodsReceiptDto,
  type PaginatedGoodsReceiptsResponse,
  type PaginatedPurchaseInvoicesResponse,
  type PaginatedPurchaseOrdersResponse,
  type PaginatedPurchaseReturnsResponse,
  type PaginatedSupplierPaymentsResponse,
  type PaginatedSuppliersResponse,
  type PurchaseCalculationResultDto,
  type PurchaseInvoiceDto,
  type PurchaseOrderDto,
  type PurchaseOrderPreviewRequest,
  type PurchaseReturnDto,
  type ReverseSupplierPaymentRequest,
  type SupplierDto,
  type SupplierDuesResponse,
  type SupplierLedgerResponse,
  type SupplierPaymentDto,
  type UpdatePurchaseOrderRequest,
  type UpdateSupplierRequest,
  type VoidPurchaseInvoiceRequest,
} from '@dukaaniq/contracts';
import { apiRequest, apiRequestText } from '../../../lib/apiClient';

function purchasesBase(shopId: string): string {
  return `/api/v1/shops/${encodeURIComponent(shopId)}/purchases`;
}

function suppliersBase(shopId: string): string {
  return `/api/v1/shops/${encodeURIComponent(shopId)}/suppliers`;
}

export interface DuplicatePhoneWarningDto {
  supplierId: string;
  businessName: string;
  phone: string;
}

export interface PurchasesOverviewDto {
  financialYear: string;
  totalPurchasesMinor: number;
  outstandingDuesMinor: number;
  pendingPoCount: number;
  awaitingDeliveryCount: number;
  overdueInvoiceCount: number;
  paymentReminders: Array<{
    invoiceId: string;
    supplierId: string;
    supplierName: string;
    supplierInvoiceNo: string;
    dueDate: string;
    outstandingMinor: number;
    isOverdue: boolean;
  }>;
  topSuppliers: Array<{
    supplierId: string;
    businessName: string;
    totalPurchasesMinor: number;
  }>;
  recentOrders: Array<{
    id: string;
    poNumber: string;
    supplierName: string;
    status: string;
    grandTotalMinor: number;
    orderDate: string;
  }>;
  recentReceipts: Array<{
    id: string;
    grnNumber: string;
    supplierName: string;
    deliveryMode: string;
    receivedDate: string;
    totalAcceptedValueMinor: number;
  }>;
}

export interface PurchasesHistoryItemDto {
  type: 'PURCHASE_ORDER' | 'PURCHASE_INVOICE' | 'SUPPLIER_PAYMENT' | 'PURCHASE_RETURN';
  id: string;
  ref: string;
  supplierId: string;
  supplierName: string;
  date: string;
  amountMinor: number;
  status: string;
  createdAt: string;
}

export interface PaginatedPurchasesHistoryDto {
  items: PurchasesHistoryItemDto[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SupplierDuesInvoiceDetailDto {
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
}

export type SupplierDuesWithDetailsDto = SupplierDuesResponse & {
  invoiceDetails: SupplierDuesInvoiceDetailDto[];
};

export interface PurchaseInvoicePreviewDto {
  calculation: PurchaseCalculationResultDto;
  threeWayMatch: {
    matchStatus: 'MATCHED' | 'MISMATCH_QTY' | 'MISMATCH_PRICE' | 'DIRECT_BILL';
    mismatches: string[];
  };
  dueDate: string;
}

// --- Overview & History ---

export async function getPurchasesOverviewApi(shopId: string): Promise<PurchasesOverviewDto> {
  return apiRequest<PurchasesOverviewDto>(`${purchasesBase(shopId)}/overview`);
}

export async function getPurchasesHistoryApi(
  shopId: string,
  params?: { supplierId?: string; page?: number; limit?: number },
): Promise<PaginatedPurchasesHistoryDto> {
  const qs = new URLSearchParams();
  if (params?.supplierId) qs.set('supplierId', params.supplierId);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<PaginatedPurchasesHistoryDto>(`${purchasesBase(shopId)}/history${suffix}`);
}

// --- Suppliers ---

export async function listSuppliersApi(
  shopId: string,
  params?: {
    search?: string;
    status?: string;
    includeArchived?: boolean;
    sort?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedSuppliersResponse> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.status) qs.set('status', params.status);
  if (params?.includeArchived) qs.set('includeArchived', 'true');
  if (params?.sort) qs.set('sort', params.sort);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${suppliersBase(shopId)}${suffix}`);
  return paginatedSuppliersResponseSchema.parse(raw);
}

export async function createSupplierApi(
  shopId: string,
  payload: CreateSupplierRequest,
): Promise<{ supplier: SupplierDto; warnings: DuplicatePhoneWarningDto[] }> {
  const raw = await apiRequest<{ supplier: unknown; warnings: DuplicatePhoneWarningDto[] }>(
    suppliersBase(shopId),
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return { supplier: supplierDtoSchema.parse(raw.supplier), warnings: raw.warnings ?? [] };
}

export async function getSupplierApi(shopId: string, supplierId: string): Promise<SupplierDto> {
  const raw = await apiRequest<{ supplier: unknown }>(
    `${suppliersBase(shopId)}/${encodeURIComponent(supplierId)}`,
  );
  return supplierDtoSchema.parse(raw.supplier);
}

export async function updateSupplierApi(
  shopId: string,
  supplierId: string,
  payload: UpdateSupplierRequest,
): Promise<{ supplier: SupplierDto; warnings: DuplicatePhoneWarningDto[] }> {
  const raw = await apiRequest<{ supplier: unknown; warnings: DuplicatePhoneWarningDto[] }>(
    `${suppliersBase(shopId)}/${encodeURIComponent(supplierId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  );
  return { supplier: supplierDtoSchema.parse(raw.supplier), warnings: raw.warnings ?? [] };
}

export async function archiveSupplierApi(shopId: string, supplierId: string): Promise<SupplierDto> {
  const raw = await apiRequest<{ supplier: unknown }>(
    `${suppliersBase(shopId)}/${encodeURIComponent(supplierId)}/archive`,
    { method: 'POST' },
  );
  return supplierDtoSchema.parse(raw.supplier);
}

export async function getSupplierLedgerApi(
  shopId: string,
  supplierId: string,
  params?: { page?: number; limit?: number },
): Promise<SupplierLedgerResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(
    `${suppliersBase(shopId)}/${encodeURIComponent(supplierId)}/ledger${suffix}`,
  );
  return supplierLedgerResponseSchema.parse(raw);
}

// --- Purchase Orders ---

export async function previewPurchaseOrderApi(
  shopId: string,
  payload: PurchaseOrderPreviewRequest,
): Promise<PurchaseCalculationResultDto> {
  const raw = await apiRequest<{ calculation: unknown }>(
    `${purchasesBase(shopId)}/orders/preview`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return purchaseCalculationResultSchema.parse(raw.calculation);
}

export async function listPurchaseOrdersApi(
  shopId: string,
  params?: {
    search?: string;
    status?: string;
    supplierId?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedPurchaseOrdersResponse> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.status) qs.set('status', params.status);
  if (params?.supplierId) qs.set('supplierId', params.supplierId);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${purchasesBase(shopId)}/orders${suffix}`);
  return paginatedPurchaseOrdersResponseSchema.parse(raw);
}

export async function createPurchaseOrderApi(
  shopId: string,
  payload: CreatePurchaseOrderRequest,
  idempotencyKey: string,
): Promise<{ purchaseOrder: PurchaseOrderDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ purchaseOrder: unknown }>(`${purchasesBase(shopId)}/orders`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  return { purchaseOrder: purchaseOrderDtoSchema.parse(raw.purchaseOrder), replayed };
}

export async function getPurchaseOrderApi(
  shopId: string,
  poId: string,
): Promise<{ purchaseOrder: PurchaseOrderDto; grnCount: number; invoiceCount: number }> {
  const raw = await apiRequest<{
    purchaseOrder: unknown;
    grnCount: number;
    invoiceCount: number;
  }>(`${purchasesBase(shopId)}/orders/${encodeURIComponent(poId)}`);
  return {
    purchaseOrder: purchaseOrderDtoSchema.parse(raw.purchaseOrder),
    grnCount: raw.grnCount,
    invoiceCount: raw.invoiceCount,
  };
}

export async function updatePurchaseOrderApi(
  shopId: string,
  poId: string,
  payload: UpdatePurchaseOrderRequest,
): Promise<PurchaseOrderDto> {
  const raw = await apiRequest<{ purchaseOrder: unknown }>(
    `${purchasesBase(shopId)}/orders/${encodeURIComponent(poId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  );
  return purchaseOrderDtoSchema.parse(raw.purchaseOrder);
}

export async function confirmPurchaseOrderApi(
  shopId: string,
  poId: string,
): Promise<PurchaseOrderDto> {
  const raw = await apiRequest<{ purchaseOrder: unknown }>(
    `${purchasesBase(shopId)}/orders/${encodeURIComponent(poId)}/confirm`,
    { method: 'POST' },
  );
  return purchaseOrderDtoSchema.parse(raw.purchaseOrder);
}

export async function cancelPurchaseOrderApi(
  shopId: string,
  poId: string,
  payload: CancelPurchaseOrderRequest,
): Promise<PurchaseOrderDto> {
  const raw = await apiRequest<{ purchaseOrder: unknown }>(
    `${purchasesBase(shopId)}/orders/${encodeURIComponent(poId)}/cancel`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return purchaseOrderDtoSchema.parse(raw.purchaseOrder);
}

export async function closePurchaseOrderApi(
  shopId: string,
  poId: string,
  payload: ClosePurchaseOrderRequest,
): Promise<PurchaseOrderDto> {
  const raw = await apiRequest<{ purchaseOrder: unknown }>(
    `${purchasesBase(shopId)}/orders/${encodeURIComponent(poId)}/close`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return purchaseOrderDtoSchema.parse(raw.purchaseOrder);
}

// --- Goods Receipts (GRN) ---

export async function listGoodsReceiptsApi(
  shopId: string,
  params?: { poId?: string; supplierId?: string; search?: string; page?: number; limit?: number },
): Promise<PaginatedGoodsReceiptsResponse> {
  const qs = new URLSearchParams();
  if (params?.poId) qs.set('poId', params.poId);
  if (params?.supplierId) qs.set('supplierId', params.supplierId);
  if (params?.search) qs.set('search', params.search);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${purchasesBase(shopId)}/grn${suffix}`);
  return paginatedGoodsReceiptsResponseSchema.parse(raw);
}

export async function createGoodsReceiptApi(
  shopId: string,
  payload: CreateGoodsReceiptRequest,
  idempotencyKey: string,
): Promise<{ goodsReceipt: GoodsReceiptDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ goodsReceipt: unknown }>(`${purchasesBase(shopId)}/grn`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  return { goodsReceipt: goodsReceiptDtoSchema.parse(raw.goodsReceipt), replayed };
}

// --- Purchase Invoices ---

export async function previewPurchaseInvoiceApi(
  shopId: string,
  payload: CreatePurchaseInvoiceRequest,
): Promise<PurchaseInvoicePreviewDto> {
  const raw = await apiRequest<PurchaseInvoicePreviewDto>(
    `${purchasesBase(shopId)}/invoices/preview`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return {
    calculation: purchaseCalculationResultSchema.parse(raw.calculation),
    threeWayMatch: raw.threeWayMatch,
    dueDate: raw.dueDate,
  };
}

export async function listPurchaseInvoicesApi(
  shopId: string,
  params?: {
    supplierId?: string;
    status?: string;
    paymentStatus?: string;
    matchStatus?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedPurchaseInvoicesResponse> {
  const qs = new URLSearchParams();
  if (params?.supplierId) qs.set('supplierId', params.supplierId);
  if (params?.status) qs.set('status', params.status);
  if (params?.paymentStatus) qs.set('paymentStatus', params.paymentStatus);
  if (params?.matchStatus) qs.set('matchStatus', params.matchStatus);
  if (params?.search) qs.set('search', params.search);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${purchasesBase(shopId)}/invoices${suffix}`);
  return paginatedPurchaseInvoicesResponseSchema.parse(raw);
}

export async function createPurchaseInvoiceApi(
  shopId: string,
  payload: CreatePurchaseInvoiceRequest,
  idempotencyKey: string,
): Promise<{ invoice: PurchaseInvoiceDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ invoice: unknown }>(`${purchasesBase(shopId)}/invoices`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  return { invoice: purchaseInvoiceDtoSchema.parse(raw.invoice), replayed };
}

export async function approveInvoiceVarianceApi(
  shopId: string,
  invoiceId: string,
  payload: ApproveInvoiceVarianceRequest,
): Promise<PurchaseInvoiceDto> {
  const raw = await apiRequest<{ invoice: unknown }>(
    `${purchasesBase(shopId)}/invoices/${encodeURIComponent(invoiceId)}/approve-variance`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return purchaseInvoiceDtoSchema.parse(raw.invoice);
}

export async function voidPurchaseInvoiceApi(
  shopId: string,
  invoiceId: string,
  payload: VoidPurchaseInvoiceRequest,
  idempotencyKey: string,
): Promise<PurchaseInvoiceDto> {
  const raw = await apiRequest<{ invoice: unknown }>(
    `${purchasesBase(shopId)}/invoices/${encodeURIComponent(invoiceId)}/void`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
    },
  );
  return purchaseInvoiceDtoSchema.parse(raw.invoice);
}

// --- Supplier Payments & Dues ---

export async function listSupplierPaymentsApi(
  shopId: string,
  params?: {
    supplierId?: string;
    method?: string;
    status?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedSupplierPaymentsResponse> {
  const qs = new URLSearchParams();
  if (params?.supplierId) qs.set('supplierId', params.supplierId);
  if (params?.method) qs.set('method', params.method);
  if (params?.status) qs.set('status', params.status);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${purchasesBase(shopId)}/payments${suffix}`);
  return paginatedSupplierPaymentsResponseSchema.parse(raw);
}

export async function createSupplierPaymentApi(
  shopId: string,
  payload: CreateSupplierPaymentRequest,
  idempotencyKey: string,
): Promise<{ payment: SupplierPaymentDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ payment: unknown }>(`${purchasesBase(shopId)}/payments`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  return { payment: supplierPaymentDtoSchema.parse(raw.payment), replayed };
}

export async function allocateAdvancePaymentApi(
  shopId: string,
  paymentId: string,
  payload: AllocateAdvancePaymentRequest,
  idempotencyKey: string,
): Promise<{ payment: SupplierPaymentDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ payment: unknown }>(
    `${purchasesBase(shopId)}/payments/${encodeURIComponent(paymentId)}/allocate`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
      onResponse: (res) => {
        replayed = res.headers.get('idempotent-replayed') === 'true';
      },
    },
  );
  return { payment: supplierPaymentDtoSchema.parse(raw.payment), replayed };
}

export async function reverseSupplierPaymentApi(
  shopId: string,
  paymentId: string,
  payload: ReverseSupplierPaymentRequest,
  idempotencyKey: string,
): Promise<SupplierPaymentDto> {
  const raw = await apiRequest<{ payment: unknown }>(
    `${purchasesBase(shopId)}/payments/${encodeURIComponent(paymentId)}/reverse`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
    },
  );
  return supplierPaymentDtoSchema.parse(raw.payment);
}

export async function getSupplierDuesApi(
  shopId: string,
  asOfDate?: string,
): Promise<SupplierDuesWithDetailsDto> {
  const suffix = asOfDate ? `?asOfDate=${encodeURIComponent(asOfDate)}` : '';
  const raw = await apiRequest<SupplierDuesWithDetailsDto>(
    `${purchasesBase(shopId)}/dues${suffix}`,
  );
  const base = supplierDuesResponseSchema.parse(raw);
  return { ...base, invoiceDetails: raw.invoiceDetails ?? [] };
}

export async function exportSupplierDuesCsvApi(shopId: string, asOfDate?: string): Promise<string> {
  const suffix = asOfDate ? `?asOfDate=${encodeURIComponent(asOfDate)}` : '';
  return apiRequestText(`${purchasesBase(shopId)}/dues/export${suffix}`);
}

// --- Purchase Returns ---

export async function listPurchaseReturnsApi(
  shopId: string,
  params?: { supplierId?: string; grnId?: string; page?: number; limit?: number },
): Promise<PaginatedPurchaseReturnsResponse> {
  const qs = new URLSearchParams();
  if (params?.supplierId) qs.set('supplierId', params.supplierId);
  if (params?.grnId) qs.set('grnId', params.grnId);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${purchasesBase(shopId)}/returns${suffix}`);
  return paginatedPurchaseReturnsResponseSchema.parse(raw);
}

export async function createPurchaseReturnApi(
  shopId: string,
  payload: CreatePurchaseReturnRequest,
  idempotencyKey: string,
): Promise<{ purchaseReturn: PurchaseReturnDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ purchaseReturn: unknown }>(`${purchasesBase(shopId)}/returns`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  return { purchaseReturn: purchaseReturnDtoSchema.parse(raw.purchaseReturn), replayed };
}

export async function attachSupplierCreditNoteApi(
  shopId: string,
  returnId: string,
  payload: AttachSupplierCreditNoteRequest,
): Promise<PurchaseReturnDto> {
  const raw = await apiRequest<{ purchaseReturn: unknown }>(
    `${purchasesBase(shopId)}/returns/${encodeURIComponent(returnId)}/credit-note`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  );
  return purchaseReturnDtoSchema.parse(raw.purchaseReturn);
}
