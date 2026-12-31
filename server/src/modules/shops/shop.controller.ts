import type { Request, Response } from 'express';
import type {
  CreateShopRequest,
  UpdateOnboardingStatusRequest,
  UpdateShopSettingsRequest,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import {
  createShopWithOwner,
  getShopForMember,
  getShopSettings,
  listUserShops,
  updateShopOnboardingStatus,
  updateShopSettings,
} from './shop.service.js';

export async function createShopHandler(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }

  const input = req.body as CreateShopRequest;
  const result = await createShopWithOwner(req.auth.userId, input);
  res.status(201).json(result);
}

export async function listMyShopsHandler(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }

  const shops = await listUserShops(req.auth.userId);
  res.status(200).json({ shops });
}

export async function getShopHandler(req: Request, res: Response): Promise<void> {
  if (!req.tenant) {
    throw new AppError('Tenant context required.', 403, 'MEMBERSHIP_REQUIRED');
  }

  const summary = await getShopForMember(req.tenant.shopId, req.tenant.membershipId);
  res.status(200).json(summary);
}

export async function getMyMembershipHandler(req: Request, res: Response): Promise<void> {
  if (!req.tenant) {
    throw new AppError('Tenant context required.', 403, 'MEMBERSHIP_REQUIRED');
  }

  res.status(200).json({
    membershipId: req.tenant.membershipId,
    shopId: req.tenant.shopId,
    role: req.tenant.role,
    permissions: req.tenant.permissions,
  });
}

export async function updateOnboardingHandler(req: Request, res: Response): Promise<void> {
  if (!req.tenant) {
    throw new AppError('Tenant context required.', 403, 'MEMBERSHIP_REQUIRED');
  }

  const { onboardingStatus } = req.body as UpdateOnboardingStatusRequest;
  const shop = await updateShopOnboardingStatus(req.tenant.shopId, onboardingStatus);
  res.status(200).json({ shop });
}

export async function getShopSettingsHandler(req: Request, res: Response): Promise<void> {
  if (!req.tenant) {
    throw new AppError('Tenant context required.', 403, 'MEMBERSHIP_REQUIRED');
  }

  const settings = await getShopSettings(req.tenant.shopId);
  res.status(200).json({ settings });
}

export async function updateShopSettingsHandler(req: Request, res: Response): Promise<void> {
  if (!req.tenant) {
    throw new AppError('Tenant context required.', 403, 'MEMBERSHIP_REQUIRED');
  }
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }

  const body = req.body as UpdateShopSettingsRequest;
  const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
  const result = await updateShopSettings(req.tenant.shopId, req.auth.userId, body, requestId);
  res.status(200).json(result);
}
