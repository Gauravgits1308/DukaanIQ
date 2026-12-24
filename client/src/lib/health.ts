import { apiRequest } from './apiClient';
import type { HealthResponse } from '../types/api';

export interface HealthCheckResult {
  data: HealthResponse;
  latencyMs: number;
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<HealthCheckResult> {
  const startedAt = performance.now();
  const data = await apiRequest<HealthResponse>('/api/v1/health', { signal });
  const latencyMs = Math.round(performance.now() - startedAt);
  return { data, latencyMs };
}
