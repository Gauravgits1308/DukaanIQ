import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { AppError } from '../shared/errors/AppError.js';

export function createAuthRateLimiter(maxOverride?: number) {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: maxOverride ?? env.RATE_LIMIT_MAX_AUTH,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.NODE_ENV === 'test' && maxOverride === undefined,
    handler: (_req, _res, next) => {
      next(
        new AppError(
          'Too many authentication attempts. Please try again later.',
          429,
          'RATE_LIMITED',
        ),
      );
    },
  });
}
