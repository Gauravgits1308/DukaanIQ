import type { NextFunction, Request, Response } from 'express';
import { z, type ZodType } from 'zod';
import { AppError } from '../shared/errors/AppError.js';

export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const flattened = z.flattenError(parsed.error);
      next(
        new AppError('Validation failed. Please check your input.', 400, 'VALIDATION_ERROR', [
          flattened.fieldErrors,
        ]),
      );
      return;
    }
    req.body = parsed.data;
    next();
  };
}
