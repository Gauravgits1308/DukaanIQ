import { healthResponseSchema, type HealthResponse } from '@dukaaniq/contracts';
import { apiRequest } from './apiClient';

export interface HealthCheckResult {
  data: HealthResponse;
  latencyMs: number;
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<HealthCheckResult> {
  const startedAt = performance.now();
  const raw = await apiRequest<unknown>('/api/v1/health', { signal });
  const data = healthResponseSchema.parse(raw);
  const latencyMs = Math.round(performance.now() - startedAt);
  return { data, latencyMs };
}
