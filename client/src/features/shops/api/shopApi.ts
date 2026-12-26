import {
  createShopResponseSchema,
  shopMembershipSummarySchema,
  userShopsResponseSchema,
  type CreateShopRequest,
  type CreateShopResponse,
  type ShopMembershipSummary,
  type UserShopsResponse,
} from '@dukaaniq/contracts';
import { apiRequest } from '../../../lib/apiClient';

export async function createShopApi(payload: CreateShopRequest): Promise<CreateShopResponse> {
  const raw = await apiRequest<unknown>('/api/v1/shops', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return createShopResponseSchema.parse(raw);
}

export async function listMyShopsApi(): Promise<UserShopsResponse> {
  const raw = await apiRequest<unknown>('/api/v1/shops');
  return userShopsResponseSchema.parse(raw);
}

export async function getShopApi(shopId: string): Promise<ShopMembershipSummary> {
  const raw = await apiRequest<unknown>(`/api/v1/shops/${encodeURIComponent(shopId)}`);
  return shopMembershipSummarySchema.parse(raw);
}
