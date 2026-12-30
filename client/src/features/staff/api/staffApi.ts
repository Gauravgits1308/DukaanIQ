import {
  acceptStaffInvitationResponseSchema,
  cashierAccountabilitySummaryResponseSchema,
  createStaffInvitationResponseSchema,
  memberAccountabilityResponseSchema,
  paginatedOperationalActivityResponseSchema,
  paginatedStaffInvitationsResponseSchema,
  paginatedStaffListResponseSchema,
  safeStaffInvitationSummarySchema,
  safeStaffMembershipSummarySchema,
  staffInvitationPreviewResponseSchema,
  type AcceptStaffInvitationResponse,
  type CashierAccountabilitySummaryResponse,
  type ChangeStaffRoleRequest,
  type CreateStaffInvitationRequest,
  type CreateStaffInvitationResponse,
  type MemberAccountabilityResponse,
  type MembershipStatus,
  type OperationalActivityType,
  type PaginatedOperationalActivityResponse,
  type PaginatedStaffInvitationsResponse,
  type PaginatedStaffListResponse,
  type SafeStaffInvitationSummaryDto,
  type SafeStaffMembershipSummaryDto,
  type StaffInvitationPreviewResponse,
  type StaffInvitationStatus,
} from '@dukaaniq/contracts';
import { z } from 'zod';
import { apiRequest, apiRequestText } from '../../../lib/apiClient';

const staffDetailResponseSchema = z.object({
  membership: safeStaffMembershipSummarySchema,
});

const revokeInvitationResponseSchema = z.object({
  invitation: safeStaffInvitationSummarySchema,
  replayed: z.boolean(),
});

const changeRoleResponseSchema = z.object({
  membership: safeStaffMembershipSummarySchema,
  changed: z.boolean(),
});

const revokeAccessResponseSchema = z.object({
  membership: safeStaffMembershipSummarySchema,
  revoked: z.boolean(),
});

export const staffQueryKeys = {
  all: (shopId: string) => ['staff', shopId] as const,
  members: (
    shopId: string,
    params?: { status?: MembershipStatus; page?: number; limit?: number },
  ) => ['staff', shopId, 'members', params ?? {}] as const,
  memberDetail: (shopId: string, membershipId: string) =>
    ['staff', shopId, 'detail', membershipId] as const,
  invitations: (
    shopId: string,
    params?: { status?: StaffInvitationStatus; page?: number; limit?: number },
  ) => ['staff', shopId, 'invitations', params ?? {}] as const,
  accountabilitySummary: (shopId: string, params: { fromDate: string; toDate: string }) =>
    ['staff', shopId, 'accountability', 'summary', params] as const,
  operationalActivity: (
    shopId: string,
    params: {
      fromDate: string;
      toDate: string;
      userId?: string;
      type?: OperationalActivityType;
      page?: number;
      limit?: number;
    },
  ) => ['staff', shopId, 'accountability', 'activity', params] as const,
  memberAccountability: (
    shopId: string,
    membershipId: string,
    params: { fromDate: string; toDate: string; page?: number; limit?: number },
  ) => ['staff', shopId, 'accountability', 'member', membershipId, params] as const,
};

function buildQuery(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export async function listShopStaffApi(
  shopId: string,
  params: { status?: MembershipStatus; page?: number; limit?: number } = {},
): Promise<PaginatedStaffListResponse> {
  const qs = buildQuery({
    status: params.status,
    page: params.page ?? 1,
    limit: params.limit ?? 20,
  });
  const data = await apiRequest<unknown>(`/api/v1/shops/${shopId}/staff${qs}`);
  return paginatedStaffListResponseSchema.parse(data);
}

export async function getShopStaffDetailApi(
  shopId: string,
  membershipId: string,
): Promise<{ membership: SafeStaffMembershipSummaryDto }> {
  const data = await apiRequest<unknown>(`/api/v1/shops/${shopId}/staff/${membershipId}`);
  return staffDetailResponseSchema.parse(data);
}

export async function listShopInvitationsApi(
  shopId: string,
  params: { status?: StaffInvitationStatus; page?: number; limit?: number } = {},
): Promise<PaginatedStaffInvitationsResponse> {
  const qs = buildQuery({
    status: params.status,
    page: params.page ?? 1,
    limit: params.limit ?? 20,
  });
  const data = await apiRequest<unknown>(`/api/v1/shops/${shopId}/staff/invitations${qs}`);
  return paginatedStaffInvitationsResponseSchema.parse(data);
}

export async function createStaffInvitationApi(
  shopId: string,
  payload: CreateStaffInvitationRequest,
): Promise<CreateStaffInvitationResponse> {
  const data = await apiRequest<unknown>(`/api/v1/shops/${shopId}/staff/invitations`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return createStaffInvitationResponseSchema.parse(data);
}

export async function revokeStaffInvitationApi(
  shopId: string,
  invitationId: string,
): Promise<{ invitation: SafeStaffInvitationSummaryDto; replayed: boolean }> {
  const data = await apiRequest<unknown>(
    `/api/v1/shops/${shopId}/staff/invitations/${invitationId}/revoke`,
    { method: 'POST' },
  );
  return revokeInvitationResponseSchema.parse(data);
}

export async function changeStaffRoleApi(
  shopId: string,
  membershipId: string,
  payload: ChangeStaffRoleRequest,
): Promise<{ membership: SafeStaffMembershipSummaryDto; changed: boolean }> {
  const data = await apiRequest<unknown>(`/api/v1/shops/${shopId}/staff/${membershipId}/role`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return changeRoleResponseSchema.parse(data);
}

export async function revokeStaffAccessApi(
  shopId: string,
  membershipId: string,
): Promise<{ membership: SafeStaffMembershipSummaryDto; revoked: boolean }> {
  const data = await apiRequest<unknown>(`/api/v1/shops/${shopId}/staff/${membershipId}/revoke`, {
    method: 'POST',
  });
  return revokeAccessResponseSchema.parse(data);
}

/**
 * Security: sends raw invitation token strictly in POST JSON body (never in query string).
 * Never store this call's input token in query cache or browser storage.
 */
export async function previewStaffInvitationApi(
  token: string,
): Promise<StaffInvitationPreviewResponse> {
  const data = await apiRequest<unknown>('/api/v1/staff-invitations/preview', {
    method: 'POST',
    body: JSON.stringify({ token }),
    referrerPolicy: 'no-referrer',
    skipAuthRetry: true,
  });
  return staffInvitationPreviewResponseSchema.parse(data);
}

export async function acceptStaffInvitationApi(
  token: string,
): Promise<AcceptStaffInvitationResponse> {
  const data = await apiRequest<unknown>('/api/v1/staff-invitations/accept', {
    method: 'POST',
    body: JSON.stringify({ token }),
    referrerPolicy: 'no-referrer',
  });
  return acceptStaffInvitationResponseSchema.parse(data);
}

// --- Phase 21E: Cashier Accountability & Operational Summaries ---

export async function getCashierAccountabilitySummaryApi(
  shopId: string,
  params: { fromDate: string; toDate: string },
): Promise<CashierAccountabilitySummaryResponse> {
  const qs = buildQuery({ fromDate: params.fromDate, toDate: params.toDate });
  const data = await apiRequest<unknown>(
    `/api/v1/shops/${shopId}/staff/accountability/summary${qs}`,
  );
  return cashierAccountabilitySummaryResponseSchema.parse(data);
}

export async function getOperationalActivityApi(
  shopId: string,
  params: {
    fromDate: string;
    toDate: string;
    userId?: string;
    type?: OperationalActivityType;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedOperationalActivityResponse> {
  const qs = buildQuery({
    fromDate: params.fromDate,
    toDate: params.toDate,
    userId: params.userId,
    type: params.type,
    page: params.page ?? 1,
    limit: params.limit ?? 10,
  });
  const data = await apiRequest<unknown>(
    `/api/v1/shops/${shopId}/staff/accountability/activity${qs}`,
  );
  return paginatedOperationalActivityResponseSchema.parse(data);
}

export async function getStaffMemberAccountabilityApi(
  shopId: string,
  membershipId: string,
  params: { fromDate: string; toDate: string; page?: number; limit?: number },
): Promise<MemberAccountabilityResponse> {
  const qs = buildQuery({
    fromDate: params.fromDate,
    toDate: params.toDate,
    page: params.page ?? 1,
    limit: params.limit ?? 10,
  });
  const data = await apiRequest<unknown>(
    `/api/v1/shops/${shopId}/staff/${membershipId}/accountability${qs}`,
  );
  return memberAccountabilityResponseSchema.parse(data);
}

export async function exportCashierAccountabilityCsvApi(
  shopId: string,
  params: { fromDate: string; toDate: string },
): Promise<string> {
  const qs = buildQuery({ fromDate: params.fromDate, toDate: params.toDate });
  return apiRequestText(`/api/v1/shops/${shopId}/staff/accountability/export.csv${qs}`);
}
