import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UpdateShopSettingsRequest } from '@dukaaniq/contracts';
import {
  getShopSettingsApi,
  shopSettingsQueryKeys,
  updateShopSettingsApi,
} from '../api/settingsApi';

export function useShopSettingsQuery(shopId: string) {
  return useQuery({
    queryKey: shopSettingsQueryKeys.detail(shopId),
    queryFn: () => getShopSettingsApi(shopId),
    enabled: Boolean(shopId),
    staleTime: 60_000,
  });
}

export function useUpdateShopSettingsMutation(shopId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateShopSettingsRequest) => updateShopSettingsApi(shopId, payload),
    onSuccess: (result) => {
      // Update shop-scoped cache immediately with canonical server DTO.
      queryClient.setQueryData(shopSettingsQueryKeys.detail(shopId), {
        settings: result.settings,
      });
      void queryClient.invalidateQueries({ queryKey: shopSettingsQueryKeys.all(shopId) });
    },
  });
}
