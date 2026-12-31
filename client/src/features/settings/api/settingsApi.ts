import {
  shopSettingsResponseSchema,
  updateShopSettingsResponseSchema,
  type ShopSettingsResponse,
  type UpdateShopSettingsRequest,
  type UpdateShopSettingsResponse,
} from '@dukaaniq/contracts';
import { apiRequest } from '../../../lib/apiClient';

export const shopSettingsQueryKeys = {
  all: (shopId: string) => ['shopSettings', shopId] as const,
  detail: (shopId: string) => ['shopSettings', shopId, 'detail'] as const,
};

export async function getShopSettingsApi(shopId: string): Promise<ShopSettingsResponse> {
  const data = await apiRequest<unknown>(`/api/v1/shops/${shopId}/settings`);
  return shopSettingsResponseSchema.parse(data);
}

export async function updateShopSettingsApi(
  shopId: string,
  payload: UpdateShopSettingsRequest,
): Promise<UpdateShopSettingsResponse> {
  const data = await apiRequest<unknown>(`/api/v1/shops/${shopId}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return updateShopSettingsResponseSchema.parse(data);
}
