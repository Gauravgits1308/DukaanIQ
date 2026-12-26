import { apiErrorResponseSchema } from '@dukaaniq/contracts';
import { clientEnv } from '../config/env';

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
      const parsedError = apiErrorResponseSchema.safeParse(await response.json());
      if (parsedError.success) {
        errorMessage = parsedError.data.error.message;
        errorCode = parsedError.data.error.code;
        requestId = parsedError.data.error.requestId;
      }
    } catch {
      // Response body was not JSON; keep generic HTTP error message.
    }

    throw new ApiClientError(errorMessage, response.status, errorCode, requestId);
  }

  return (await response.json()) as T;
}
