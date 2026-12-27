import { apiErrorResponseSchema } from '@dukaaniq/contracts';
import { clientEnv } from '../config/env';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly details?: unknown[];

  constructor(
    message: string,
    status: number,
    code: string,
    requestId?: string,
    details?: unknown[],
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

type TokenGetter = () => string | null;
type RefreshHandler = () => Promise<string | null>;

let getAccessToken: TokenGetter = () => null;
let refreshHandler: RefreshHandler | null = null;
let inflightRefresh: Promise<string | null> | null = null;

export function configureApiAuth(options: {
  getAccessToken: TokenGetter;
  onRefreshToken: RefreshHandler;
}): void {
  getAccessToken = options.getAccessToken;
  refreshHandler = options.onRefreshToken;
}

const NON_REFRESH_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
]);

async function executeFetch(path: string, init: RequestInit | undefined, token: string | null) {
  const url = `${clientEnv.apiBaseUrl}${path}`;
  return fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
}

async function runSingleFlightRefresh(): Promise<string | null> {
  if (!refreshHandler) return null;
  if (!inflightRefresh) {
    inflightRefresh = refreshHandler().finally(() => {
      inflightRefresh = null;
    });
  }
  return inflightRefresh;
}

export async function apiRequest<T>(
  path: string,
  init?: RequestInit & { skipAuthRetry?: boolean; onResponse?: (response: Response) => void },
): Promise<T> {
  const { skipAuthRetry = false, onResponse, ...fetchInit } = init ?? {};
  const currentToken = getAccessToken();

  let response = await executeFetch(path, fetchInit, currentToken);

  if (response.status === 401 && !skipAuthRetry && !NON_REFRESH_PATHS.has(path) && refreshHandler) {
    const newToken = await runSingleFlightRefresh();
    if (newToken) {
      response = await executeFetch(path, fetchInit, newToken);
    }
  }

  onResponse?.(response);

  if (!response.ok) {
    let errorMessage = `Request failed with status ${response.status}`;
    let errorCode = 'HTTP_ERROR';
    let requestId: string | undefined;
    let details: unknown[] | undefined;

    try {
      const parsedError = apiErrorResponseSchema.safeParse(await response.json());
      if (parsedError.success) {
        errorMessage = parsedError.data.error.message;
        errorCode = parsedError.data.error.code;
        requestId = parsedError.data.error.requestId;
        details = parsedError.data.error.details;
      }
    } catch {
      // Response body was not JSON; keep generic HTTP error message.
    }

    throw new ApiClientError(errorMessage, response.status, errorCode, requestId, details);
  }

  return (await response.json()) as T;
}

export async function apiRequestText(
  path: string,
  init?: RequestInit & { skipAuthRetry?: boolean },
): Promise<string> {
  const { skipAuthRetry = false, ...fetchInit } = init ?? {};
  const currentToken = getAccessToken();

  let response = await executeFetch(path, fetchInit, currentToken);

  if (response.status === 401 && !skipAuthRetry && !NON_REFRESH_PATHS.has(path) && refreshHandler) {
    const newToken = await runSingleFlightRefresh();
    if (newToken) {
      response = await executeFetch(path, fetchInit, newToken);
    }
  }

  if (!response.ok) {
    throw new ApiClientError(
      `Request failed with status ${response.status}`,
      response.status,
      'HTTP_ERROR',
    );
  }

  return response.text();
}
