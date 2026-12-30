import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import type { ShopRole } from '@dukaaniq/contracts';
import { getPermissionsForRole } from '../modules/rbac/permissions.js';
import { ShopModel } from '../modules/shops/shop.model.js';
import { ShopMembershipModel } from '../modules/shops/shopMembership.model.js';
import { AppError } from '../shared/errors/AppError.js';

/**
 * Resolves and verifies active tenant membership for `:shopId` strictly from MongoDB.
 * Never trusts client-supplied shopId, role, or permissions.
 */
export async function requireShopMembership(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.auth) {
      throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
    }

    const shopId = req.params.shopId;
    if (typeof shopId !== 'string' || !mongoose.Types.ObjectId.isValid(shopId)) {
      throw new AppError('Invalid shop identifier.', 404, 'SHOP_NOT_FOUND');
    }

    const shop = await ShopModel.findById(shopId).lean();
    if (!shop) {
      throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
    }

    const membership = await ShopMembershipModel.findOne({
      userId: req.auth.userId,
      shopId,
      status: 'ACTIVE',
    }).lean();

    if (!membership) {
      throw new AppError('You do not have active access to this shop.', 403, 'MEMBERSHIP_REQUIRED');
    }

    // Check suspension strictly after authentication and active membership verification
    // so non-members cannot probe whether another tenant's shop is suspended.
    if (shop.status === 'SUSPENDED') {
      throw new AppError(
        'This shop is currently suspended. Access to shop operations is disabled.',
        403,
        'SHOP_SUSPENDED',
      );
    }

    const role = membership.role as ShopRole;
    req.tenant = {
      shopId,
      membershipId: membership._id.toString(),
      role,
      permissions: getPermissionsForRole(role),
    };
    next();
  } catch (error) {
    next(error);
  }
}
