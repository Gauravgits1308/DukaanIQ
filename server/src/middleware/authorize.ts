import type { NextFunction, Request, Response } from 'express';
import type { Permission } from '@dukaaniq/contracts';
import { AppError } from '../shared/errors/AppError.js';

/**
 * Centralized RBAC permission middleware.
 * Must run after `authenticate` and `requireShopMembership`.
 */
export function authorize(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.tenant) {
      next(new AppError('Tenant membership context is required.', 403, 'MEMBERSHIP_REQUIRED'));
      return;
    }

    if (!req.tenant.permissions.includes(permission)) {
      next(
        new AppError(
          'You do not have permission to perform this action.',
          403,
          'INSUFFICIENT_PERMISSION',
        ),
      );
      return;
    }

    next();
  };
}
