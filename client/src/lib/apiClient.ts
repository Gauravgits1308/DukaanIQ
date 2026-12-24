import { clientEnv } from '../config/env';
import type { ApiErrorBody } from '../types/api';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;

  constructor(message: string, status: number, code: string, requestId?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${clientEnv.apiBaseUrl}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let errorMessage = `Request failed with status ${response.status}`;
    let errorCode = 'HTTP_ERROR';
    let requestId: string | undefined;

    try {
      const body = (await response.json()) as Partial<ApiErrorBody>;
      if (body.error?.message) errorMessage = body.error.message;
      if (body.error?.code) errorCode = body.error.code;
      if (body.error?.requestId) requestId = body.error.requestId;
    } catch {
      // Response body was not JSON; keep generic HTTP error message.
    }

    throw new ApiClientError(errorMessage, response.status, errorCode, requestId);
  }

  return (await response.json()) as T;
}
