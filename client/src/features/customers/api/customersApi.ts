import {
  customerAdjustmentDtoSchema,
  customerAdvancesResponseSchema,
  customerAgingReportResponseSchema,
  customerAllocationEventDtoSchema,
  customerCreditEligibilitySchema,
  customerDtoSchema,
  customerInsightsResponseSchema,
  customerLedgerEntryDtoSchema,
  customerLedgerViewResponseSchema,
  customerOverviewReportResponseSchema,
  customerPaymentDtoSchema,
  customerPaymentReversalEventDtoSchema,
  customerReceivableDtoSchema,
  customerReminderDraftResponseSchema,
  customerStatementViewResponseSchema,
  customerStatusSchema,
  duplicateCustomerPhoneMatchSchema,
  eligibleRemindersResponseSchema,
  markCustomerReminderSentResponseSchema,
  paginatedCustomerAdjustmentsResponseSchema,
  paginatedCustomerPaymentsResponseSchema,
  paginatedCustomerRemindersResponseSchema,
  paginatedCustomersResponseSchema,
  shopCreditPolicySchema,
  type AllocateCustomerAdvanceRequest,
  type CreateCustomerAdjustmentRequest,
  type CreateCustomerPaymentRequest,
  type CreateCustomerReminderDraftRequest,
  type CreateCustomerRequest,
  type CreateManualUdhaarRequest,
  type CreateOpeningJamaRequest,
  type CustomerAdjustmentDto,
  type CustomerAdvancesResponse,
  type CustomerAgingReportResponse,
  type CustomerAllocationEventDto,
  type CustomerCreditEligibilityDto,
  type CustomerDto,
  type CustomerInsightSeverity,
  type CustomerInsightType,
  type CustomerInsightsResponse,
  type CustomerLedgerEntryDto,
  type CustomerLedgerViewResponse,
  type CustomerOverviewReportResponse,
  type CustomerPaymentDto,
  type CustomerPaymentReversalEventDto,
  type CustomerReceivableDto,
  type CustomerReminderCategory,
  type CustomerReminderDraftResponse,
  type CustomerStatementViewResponse,
  type CustomerStatus,
  type DuplicateCustomerPhoneMatchDto,
  type EligibleRemindersResponse,
  type MarkCustomerReminderSentRequest,
  type MarkCustomerReminderSentResponse,
  type PaginatedCustomerAdjustmentsResponse,
  type PaginatedCustomerPaymentsResponse,
  type PaginatedCustomerRemindersResponse,
  type PaginatedCustomersResponse,
  type ReverseCustomerPaymentRequest,
  type ShopCreditPolicyDto,
  type UpdateCustomerCreditLimitRequest,
  type UpdateCustomerRequest,
  type UpdateShopCreditPolicyRequest,
} from '@dukaaniq/contracts';
import { z } from 'zod';
import { apiRequest, apiRequestText } from '../../../lib/apiClient';

function customersBase(shopId: string): string {
  return `/api/v1/shops/${encodeURIComponent(shopId)}/customers`;
}

export function generateCustomerIdempotencyKey(prefix = 'cust'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

// --- List & Detail ---

export interface ListCustomersParams {
  search?: string;
  segment?: string;
  status?: string;
  includeArchived?: boolean;
  hasDues?: boolean;
  overdue?: boolean;
  sort?: 'name' | 'createdAt' | 'highestBalance';
  page?: number;
  limit?: number;
}

export async function listCustomersApi(
  shopId: string,
  params?: ListCustomersParams,
): Promise<PaginatedCustomersResponse> {
  const qs = new URLSearchParams();
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.segment && params.segment !== 'ALL') qs.set('segment', params.segment);
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params?.includeArchived) qs.set('includeArchived', 'true');
  if (params?.hasDues) qs.set('hasDues', 'true');
  if (params?.overdue) qs.set('overdue', 'true');
  if (params?.sort) qs.set('sort', params.sort);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${customersBase(shopId)}${suffix}`);
  return paginatedCustomersResponseSchema.parse(raw);
}

export async function getCustomerApi(
  shopId: string,
  customerId: string,
): Promise<{ customer: CustomerDto; duplicatePhoneMatches: DuplicateCustomerPhoneMatchDto[] }> {
  const raw = await apiRequest<{ customer: unknown; duplicatePhoneMatches?: unknown[] }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}`,
  );
  return {
    customer: customerDtoSchema.parse(raw.customer),
    duplicatePhoneMatches: z
      .array(duplicateCustomerPhoneMatchSchema)
      .parse(raw.duplicatePhoneMatches ?? []),
  };
}

// --- Create, Update & Archive ---

export async function createCustomerApi(
  shopId: string,
  payload: CreateCustomerRequest,
  idempotencyKey?: string,
): Promise<{
  customer: CustomerDto;
  duplicatePhoneMatches: DuplicateCustomerPhoneMatchDto[];
  replayed: boolean;
}> {
  let replayed = false;
  const headers: Record<string, string> = {};
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  const raw = await apiRequest<{ customer: unknown; duplicatePhoneMatches?: unknown[] }>(
    customersBase(shopId),
    {
      method: 'POST',
      headers,
      body: JSON.stringify(idempotencyKey ? { ...payload, idempotencyKey } : payload),
      onResponse: (res) => {
        replayed = res.headers.get('idempotent-replayed') === 'true';
      },
    },
  );
  return {
    customer: customerDtoSchema.parse(raw.customer),
    duplicatePhoneMatches: z
      .array(duplicateCustomerPhoneMatchSchema)
      .parse(raw.duplicatePhoneMatches ?? []),
    replayed,
  };
}

export async function updateCustomerApi(
  shopId: string,
  customerId: string,
  payload: UpdateCustomerRequest,
): Promise<{ customer: CustomerDto; duplicatePhoneMatches: DuplicateCustomerPhoneMatchDto[] }> {
  const raw = await apiRequest<{ customer: unknown; duplicatePhoneMatches?: unknown[] }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return {
    customer: customerDtoSchema.parse(raw.customer),
    duplicatePhoneMatches: z
      .array(duplicateCustomerPhoneMatchSchema)
      .parse(raw.duplicatePhoneMatches ?? []),
  };
}

export async function archiveCustomerApi(
  shopId: string,
  customerId: string,
): Promise<{ customer: CustomerDto }> {
  const raw = await apiRequest<{ customer: unknown }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/archive`,
    { method: 'POST' },
  );
  return { customer: customerDtoSchema.parse(raw.customer) };
}

// --- Credit Settings & Shop Credit Policy ---

export interface CustomerCreditSettingsResponse {
  customerId: string;
  customerCode: string;
  status: CustomerStatus;
  creditEnabled: boolean;
  creditLimitMinor: number | null;
  creditPeriodDays: number | null;
  effectiveCreditLimitMinor: number | null;
  effectiveCreditPeriodDays: number;
  shopPolicy: ShopCreditPolicyDto;
  eligibility: CustomerCreditEligibilityDto;
}

const customerCreditSettingsResponseSchema = z.object({
  customerId: z.string(),
  customerCode: z.string(),
  status: customerStatusSchema,
  creditEnabled: z.boolean(),
  creditLimitMinor: z.number().int().nonnegative().nullable(),
  creditPeriodDays: z.number().int().nonnegative().nullable(),
  effectiveCreditLimitMinor: z.number().int().nonnegative().nullable(),
  effectiveCreditPeriodDays: z.number().int().nonnegative(),
  shopPolicy: shopCreditPolicySchema,
  eligibility: customerCreditEligibilitySchema,
});

export async function getCustomerCreditSettingsApi(
  shopId: string,
  customerId: string,
): Promise<CustomerCreditSettingsResponse> {
  const raw = await apiRequest<{ settings: unknown }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/credit-settings`,
  );
  return customerCreditSettingsResponseSchema.parse(raw.settings);
}

export async function updateCustomerCreditLimitApi(
  shopId: string,
  customerId: string,
  payload: UpdateCustomerCreditLimitRequest,
): Promise<{ customer: CustomerDto; eligibility: CustomerCreditEligibilityDto }> {
  const raw = await apiRequest<{ customer: unknown; eligibility: unknown }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/credit-limit`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return {
    customer: customerDtoSchema.parse(raw.customer),
    eligibility: customerCreditEligibilitySchema.parse(raw.eligibility),
  };
}

export async function getShopCreditPolicyApi(shopId: string): Promise<ShopCreditPolicyDto> {
  const raw = await apiRequest<{ policy: unknown }>(`${customersBase(shopId)}/policy`);
  return shopCreditPolicySchema.parse(raw.policy);
}

export async function updateShopCreditPolicyApi(
  shopId: string,
  payload: UpdateShopCreditPolicyRequest,
): Promise<ShopCreditPolicyDto> {
  const raw = await apiRequest<{ policy: unknown }>(`${customersBase(shopId)}/policy`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return shopCreditPolicySchema.parse(raw.policy);
}

// --- Phase 20C: Customer Summary ---

export interface CustomerSummaryResponse {
  id: string;
  customerCode: string;
  name: string;
  phone: string;
  status: CustomerStatus;
  credit: CustomerCreditEligibilityDto;
}

const customerSummaryResponseSchema = z.object({
  id: z.string(),
  customerCode: z.string(),
  name: z.string(),
  phone: z.string(),
  status: customerStatusSchema,
  credit: customerCreditEligibilitySchema,
});

export async function getCustomerSummaryApi(
  shopId: string,
  customerId: string,
): Promise<CustomerSummaryResponse> {
  const raw = await apiRequest<{ summary: unknown }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/summary`,
  );
  return customerSummaryResponseSchema.parse(raw.summary);
}

// --- Phase 20C: Receivables & Manual Udhaar ---

const paginatedReceivablesResponseSchema = z.object({
  items: z.array(customerReceivableDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});

export type PaginatedReceivablesResponse = z.infer<typeof paginatedReceivablesResponseSchema>;

export interface ListCustomerReceivablesParams {
  status?: string;
  sourceType?: string;
  page?: number;
  limit?: number;
}

export async function listCustomerReceivablesApi(
  shopId: string,
  customerId: string,
  params?: ListCustomerReceivablesParams,
): Promise<PaginatedReceivablesResponse> {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params?.sourceType && params.sourceType !== 'ALL') qs.set('sourceType', params.sourceType);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/receivables${suffix}`,
  );
  return paginatedReceivablesResponseSchema.parse(raw);
}

export async function createManualUdhaarApi(
  shopId: string,
  customerId: string,
  payload: Omit<CreateManualUdhaarRequest, 'idempotencyKey'>,
  idempotencyKey: string,
): Promise<{
  receivable: CustomerReceivableDto;
  ledgerEntry: CustomerLedgerEntryDto;
  credit: CustomerCreditEligibilityDto;
  replayed: boolean;
}> {
  let replayed = false;
  const raw = await apiRequest<{
    receivable: unknown;
    ledgerEntry: unknown;
    credit: unknown;
    replayed?: boolean;
  }>(`${customersBase(shopId)}/${encodeURIComponent(customerId)}/udhaar`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  return {
    receivable: customerReceivableDtoSchema.parse(raw.receivable),
    ledgerEntry: customerLedgerEntryDtoSchema.parse(raw.ledgerEntry),
    credit: customerCreditEligibilitySchema.parse(raw.credit),
    replayed: Boolean(raw.replayed ?? replayed),
  };
}

// --- Phase 20C: Customer Collections, Opening Jama & Advance Allocation ---

export interface ListCustomerPaymentsParams {
  method?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
  excludeNonCollections?: boolean;
  page?: number;
  limit?: number;
}

export async function listCustomerPaymentsApi(
  shopId: string,
  customerId: string,
  params?: ListCustomerPaymentsParams,
): Promise<PaginatedCustomerPaymentsResponse> {
  const qs = new URLSearchParams();
  if (params?.method && params.method !== 'ALL') qs.set('method', params.method);
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params?.fromDate) qs.set('fromDate', params.fromDate);
  if (params?.toDate) qs.set('toDate', params.toDate);
  if (params?.excludeNonCollections) qs.set('excludeNonCollections', 'true');
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/payments${suffix}`,
  );
  return paginatedCustomerPaymentsResponseSchema.parse(raw);
}

export async function getCustomerPaymentApi(
  shopId: string,
  customerId: string,
  paymentId: string,
): Promise<{ payment: CustomerPaymentDto; allocationEvents: CustomerAllocationEventDto[] }> {
  const raw = await apiRequest<{ payment: unknown; allocationEvents?: unknown[] }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/payments/${encodeURIComponent(paymentId)}`,
  );
  return {
    payment: customerPaymentDtoSchema.parse(raw.payment),
    allocationEvents: z.array(customerAllocationEventDtoSchema).parse(raw.allocationEvents ?? []),
  };
}

export async function recordCustomerPaymentApi(
  shopId: string,
  customerId: string,
  payload: Omit<CreateCustomerPaymentRequest, 'idempotencyKey'>,
  idempotencyKey: string,
): Promise<{
  payment: CustomerPaymentDto;
  allocationEvent: CustomerAllocationEventDto | null;
  replayed: boolean;
}> {
  let replayed = false;
  const raw = await apiRequest<{
    payment: unknown;
    allocationEvent?: unknown | null;
    replayed?: boolean;
  }>(`${customersBase(shopId)}/${encodeURIComponent(customerId)}/payments`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ ...payload, idempotencyKey }),
    onResponse: (res) => {
      replayed = res.headers.get('idempotent-replayed') === 'true';
    },
  });
  return {
    payment: customerPaymentDtoSchema.parse(raw.payment),
    allocationEvent: raw.allocationEvent
      ? customerAllocationEventDtoSchema.parse(raw.allocationEvent)
      : null,
    replayed: Boolean(raw.replayed ?? replayed),
  };
}

export async function allocateCustomerAdvanceApi(
  shopId: string,
  customerId: string,
  paymentId: string,
  payload: Omit<AllocateCustomerAdvanceRequest, 'idempotencyKey'>,
  idempotencyKey: string,
): Promise<{
  payment: CustomerPaymentDto;
  allocationEvent: CustomerAllocationEventDto;
  replayed: boolean;
}> {
  let replayed = false;
  const raw = await apiRequest<{
    payment: unknown;
    allocationEvent: unknown;
    replayed?: boolean;
  }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/payments/${encodeURIComponent(paymentId)}/allocate`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
      onResponse: (res) => {
        replayed = res.headers.get('idempotent-replayed') === 'true';
      },
    },
  );
  return {
    payment: customerPaymentDtoSchema.parse(raw.payment),
    allocationEvent: customerAllocationEventDtoSchema.parse(raw.allocationEvent),
    replayed: Boolean(raw.replayed ?? replayed),
  };
}

export async function getCustomerAdvancesApi(
  shopId: string,
  customerId: string,
): Promise<CustomerAdvancesResponse> {
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/advances`,
  );
  return customerAdvancesResponseSchema.parse(raw);
}

export async function createOpeningJamaApi(
  shopId: string,
  customerId: string,
  payload: Omit<CreateOpeningJamaRequest, 'idempotencyKey'>,
  idempotencyKey: string,
): Promise<{ payment: CustomerPaymentDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ payment: unknown; replayed?: boolean }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/opening-jama`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
      onResponse: (res) => {
        replayed = res.headers.get('idempotent-replayed') === 'true';
      },
    },
  );
  return {
    payment: customerPaymentDtoSchema.parse(raw.payment),
    replayed: Boolean(raw.replayed ?? replayed),
  };
}

// --- Phase 20C: Payment Reversals (Owner-only) ---

export async function reverseCustomerPaymentApi(
  shopId: string,
  customerId: string,
  paymentId: string,
  payload: Omit<ReverseCustomerPaymentRequest, 'idempotencyKey'>,
  idempotencyKey: string,
): Promise<{
  payment: CustomerPaymentDto;
  reversal: CustomerPaymentReversalEventDto;
  replayed: boolean;
}> {
  let replayed = false;
  const raw = await apiRequest<{
    payment: unknown;
    reversal: unknown;
    replayed?: boolean;
  }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/payments/${encodeURIComponent(paymentId)}/reverse`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
      onResponse: (res) => {
        replayed = res.headers.get('idempotent-replayed') === 'true';
      },
    },
  );
  return {
    payment: customerPaymentDtoSchema.parse(raw.payment),
    reversal: customerPaymentReversalEventDtoSchema.parse(raw.reversal),
    replayed: Boolean(raw.replayed ?? replayed),
  };
}

// --- Phase 20C: Manual Customer Adjustments (Owner-only) ---

export interface ListCustomerAdjustmentsParams {
  direction?: string;
  page?: number;
  limit?: number;
}

export async function listCustomerAdjustmentsApi(
  shopId: string,
  customerId: string,
  params?: ListCustomerAdjustmentsParams,
): Promise<PaginatedCustomerAdjustmentsResponse> {
  const qs = new URLSearchParams();
  if (params?.direction && params.direction !== 'ALL') qs.set('direction', params.direction);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/adjustments${suffix}`,
  );
  return paginatedCustomerAdjustmentsResponseSchema.parse(raw);
}

export async function createCustomerAdjustmentApi(
  shopId: string,
  customerId: string,
  payload: Omit<CreateCustomerAdjustmentRequest, 'idempotencyKey'>,
  idempotencyKey: string,
): Promise<{ adjustment: CustomerAdjustmentDto; replayed: boolean }> {
  let replayed = false;
  const raw = await apiRequest<{ adjustment: unknown; replayed?: boolean }>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/adjustments`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
      onResponse: (res) => {
        replayed = res.headers.get('idempotent-replayed') === 'true';
      },
    },
  );
  return {
    adjustment: customerAdjustmentDtoSchema.parse(raw.adjustment),
    replayed: Boolean(raw.replayed ?? replayed),
  };
}

// --- Phase 20C: Unified Customer Ledger ---

export interface GetCustomerLedgerParams {
  fromDate?: string;
  toDate?: string;
  entryType?: string;
  direction?: string;
  page?: number;
  limit?: number;
}

export async function getCustomerLedgerApi(
  shopId: string,
  customerId: string,
  params?: GetCustomerLedgerParams,
): Promise<CustomerLedgerViewResponse> {
  const qs = new URLSearchParams();
  if (params?.fromDate) qs.set('fromDate', params.fromDate);
  if (params?.toDate) qs.set('toDate', params.toDate);
  if (params?.entryType && params.entryType !== 'ALL') qs.set('entryType', params.entryType);
  if (params?.direction && params.direction !== 'ALL') qs.set('direction', params.direction);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/ledger${suffix}`,
  );
  return customerLedgerViewResponseSchema.parse(raw);
}

// --- Phase 20D: Overview, Receivable Aging & Rule-Based Insights (Read-Only) ---

export type CustomerAgingBucketFilter = 'ALL' | 'NOT_DUE' | '1_30' | '31_60' | '61_90' | '90_PLUS';

export async function getCustomerOverviewReportApi(
  shopId: string,
  params?: { asOfDate?: string },
): Promise<CustomerOverviewReportResponse> {
  const qs = new URLSearchParams();
  if (params?.asOfDate) qs.set('asOfDate', params.asOfDate);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${customersBase(shopId)}/overview${suffix}`);
  return customerOverviewReportResponseSchema.parse(raw);
}

export interface GetCustomerAgingReportParams {
  asOfDate?: string;
  search?: string;
  overdueOnly?: boolean;
  bucket?: CustomerAgingBucketFilter;
  page?: number;
  limit?: number;
}

export async function getCustomerAgingReportApi(
  shopId: string,
  params?: GetCustomerAgingReportParams,
): Promise<CustomerAgingReportResponse> {
  const qs = new URLSearchParams();
  if (params?.asOfDate) qs.set('asOfDate', params.asOfDate);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.overdueOnly) qs.set('overdueOnly', 'true');
  if (params?.bucket && params.bucket !== 'ALL') qs.set('bucket', params.bucket);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${customersBase(shopId)}/aging${suffix}`);
  return customerAgingReportResponseSchema.parse(raw);
}

export interface GetCustomerInsightsParams {
  asOfDate?: string;
  severity?: CustomerInsightSeverity | 'ALL';
  type?: CustomerInsightType | 'ALL';
  limit?: number;
}

export async function getCustomerInsightsApi(
  shopId: string,
  params?: GetCustomerInsightsParams,
): Promise<CustomerInsightsResponse> {
  const qs = new URLSearchParams();
  if (params?.asOfDate) qs.set('asOfDate', params.asOfDate);
  if (params?.severity && params.severity !== 'ALL') qs.set('severity', params.severity);
  if (params?.type && params.type !== 'ALL') qs.set('type', params.type);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${customersBase(shopId)}/insights${suffix}`);
  return customerInsightsResponseSchema.parse(raw);
}

// --- Phase 20D: Customer Statements & Formula-Safe CSV Export ---

export interface CustomerStatementParams {
  fromDate?: string;
  toDate?: string;
}

export async function getCustomerStatementApi(
  shopId: string,
  customerId: string,
  params?: CustomerStatementParams,
): Promise<CustomerStatementViewResponse> {
  const qs = new URLSearchParams();
  if (params?.fromDate) qs.set('fromDate', params.fromDate);
  if (params?.toDate) qs.set('toDate', params.toDate);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/statement${suffix}`,
  );
  return customerStatementViewResponseSchema.parse(raw);
}

export async function exportCustomerStatementCsvApi(
  shopId: string,
  customerId: string,
  params?: CustomerStatementParams,
): Promise<string> {
  const qs = new URLSearchParams();
  if (params?.fromDate) qs.set('fromDate', params.fromDate);
  if (params?.toDate) qs.set('toDate', params.toDate);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequestText(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/statement.csv${suffix}`,
  );
}

// --- Phase 20D: Customer Reminders & WhatsApp Draft Workflows ---

export interface ListEligibleRemindersParams {
  category?: CustomerReminderCategory;
  asOfDate?: string;
  upcomingWindowDays?: number;
  search?: string;
  page?: number;
  limit?: number;
}

export async function listEligibleRemindersApi(
  shopId: string,
  params?: ListEligibleRemindersParams,
): Promise<EligibleRemindersResponse> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.asOfDate) qs.set('asOfDate', params.asOfDate);
  if (params?.upcomingWindowDays !== undefined) {
    qs.set('upcomingWindowDays', String(params.upcomingWindowDays));
  }
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${customersBase(shopId)}/reminders/eligible${suffix}`);
  return eligibleRemindersResponseSchema.parse(raw);
}

export async function listCustomerRemindersApi(
  shopId: string,
  customerId: string,
  params?: { page?: number; limit?: number },
): Promise<PaginatedCustomerRemindersResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/reminders${suffix}`,
  );
  return paginatedCustomerRemindersResponseSchema.parse(raw);
}

export async function createCustomerReminderDraftApi(
  shopId: string,
  customerId: string,
  payload: Omit<CreateCustomerReminderDraftRequest, 'idempotencyKey'>,
  idempotencyKey: string,
): Promise<CustomerReminderDraftResponse> {
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/reminders/draft`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
    },
  );
  return customerReminderDraftResponseSchema.parse(raw);
}

export async function markCustomerReminderSentApi(
  shopId: string,
  customerId: string,
  reminderId: string,
  payload: Omit<MarkCustomerReminderSentRequest, 'idempotencyKey'>,
  idempotencyKey: string,
): Promise<MarkCustomerReminderSentResponse> {
  const raw = await apiRequest<unknown>(
    `${customersBase(shopId)}/${encodeURIComponent(customerId)}/reminders/${encodeURIComponent(reminderId)}/mark-sent`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
    },
  );
  return markCustomerReminderSentResponseSchema.parse(raw);
}
