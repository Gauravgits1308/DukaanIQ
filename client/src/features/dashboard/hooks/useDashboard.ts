import { useQuery } from '@tanstack/react-query';
import { ZodError } from 'zod';
import { ApiClientError } from '../../../lib/apiClient';
import {
  dashboardQueryKeys,
  getDashboardApi,
  type DashboardFilterParams,
} from '../api/dashboardApi';

function shouldRetryDashboardError(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  if (error instanceof ZodError) return false;
  if (error instanceof ApiClientError) {
    // Never retry auth, permission, validation, or missing-shop errors.
    if ([400, 401, 403, 404].includes(error.status)) return false;
  }
  return true;
}

export function useDashboardQuery(
  shopId: string,
  params: DashboardFilterParams,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: dashboardQueryKeys.detail(shopId, params),
    queryFn: () => getDashboardApi(shopId, params),
    enabled: Boolean(shopId) && (options?.enabled ?? true),
    staleTime: 60_000,
    // Preserve previous data only within the same shopId so switching shops never displays stale cross-shop metrics.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === shopId ? previousData : undefined,
    retry: shouldRetryDashboardError,
  });
}
