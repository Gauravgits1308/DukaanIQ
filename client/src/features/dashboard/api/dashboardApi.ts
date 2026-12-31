import {
  dashboardResponseSchema,
  type DashboardPreset,
  type DashboardResponse,
} from '@dukaaniq/contracts';
import { apiRequest } from '../../../lib/apiClient';

export interface DashboardFilterParams {
  preset: DashboardPreset;
  fromDate?: string;
  toDate?: string;
}

export const dashboardQueryKeys = {
  all: (shopId: string) => ['dashboard', shopId] as const,
  detail: (shopId: string, params: DashboardFilterParams) =>
    [
      'dashboard',
      shopId,
      params.preset,
      params.preset === 'custom' ? (params.fromDate ?? '') : '',
      params.preset === 'custom' ? (params.toDate ?? '') : '',
    ] as const,
};

export async function getDashboardApi(
  shopId: string,
  params: DashboardFilterParams,
): Promise<DashboardResponse> {
  const search = new URLSearchParams();
  search.set('preset', params.preset);
  if (params.preset === 'custom') {
    if (params.fromDate) search.set('fromDate', params.fromDate);
    if (params.toDate) search.set('toDate', params.toDate);
  }
  const raw = await apiRequest<unknown>(
    `/api/v1/shops/${encodeURIComponent(shopId)}/reports/dashboard?${search.toString()}`,
  );
  return dashboardResponseSchema.parse(raw);
}
