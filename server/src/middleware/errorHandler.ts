import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../shared/errors/AppError.js';
import type { ApiErrorResponse } from '../shared/types/api.js';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : 'req_unknown';

  if (err instanceof AppError) {
    const payload: ApiErrorResponse = {
      error: {
        code: err.code,
        message: err.message,
        requestId,
        details: err.details,
      },
    };
    res.status(err.statusCode).json(payload);
    return;
  }

  console.error(`[error] requestId=${requestId}`, err);

  const message =
    env.NODE_ENV === 'production'
      ? 'An unexpected server error occurred.'
      : err instanceof Error
        ? err.message
        : 'Unknown error';

  const payload: ApiErrorResponse = {
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message,
      requestId,
      details: [],
    },
  };
  res.status(500).json(payload);
}
