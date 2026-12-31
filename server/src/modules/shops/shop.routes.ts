import { Router } from 'express';
import {
  createShopRequestSchema,
  updateOnboardingStatusRequestSchema,
  updateShopSettingsRequestSchema,
} from '@dukaaniq/contracts';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { requireShopMembership } from '../../middleware/requireShopMembership.js';
import { validateBody } from '../../middleware/validate.js';
import {
  createShopHandler,
  getMyMembershipHandler,
  getShopHandler,
  getShopSettingsHandler,
  listMyShopsHandler,
  updateOnboardingHandler,
  updateShopSettingsHandler,
} from './shop.controller.js';

export const shopRouter = Router();

shopRouter.post('/', authenticate, validateBody(createShopRequestSchema), createShopHandler);
shopRouter.get('/', authenticate, listMyShopsHandler);

shopRouter.get(
  '/:shopId',
  authenticate,
  requireShopMembership,
  authorize('shop.read'),
  getShopHandler,
);

shopRouter.get('/:shopId/membership', authenticate, requireShopMembership, getMyMembershipHandler);

shopRouter.patch(
  '/:shopId/onboarding',
  authenticate,
  requireShopMembership,
  authorize('shop.update'),
  validateBody(updateOnboardingStatusRequestSchema),
  updateOnboardingHandler,
);

shopRouter.get(
  '/:shopId/settings',
  authenticate,
  requireShopMembership,
  authorize('shop.read'),
  getShopSettingsHandler,
);

shopRouter.patch(
  '/:shopId/settings',
  authenticate,
  requireShopMembership,
  authorize('shop.update'),
  validateBody(updateShopSettingsRequestSchema),
  updateShopSettingsHandler,
);

// RBAC probe routes used to verify permission boundaries across future modules
shopRouter.get(
  '/:shopId/permissions/reports',
  authenticate,
  requireShopMembership,
  authorize('reports.read'),
  (_req, res) => {
    res.status(200).json({ allowed: true, permission: 'reports.read' });
  },
);

shopRouter.get(
  '/:shopId/permissions/staff-manage',
  authenticate,
  requireShopMembership,
  authorize('staff.manage'),
  (_req, res) => {
    res.status(200).json({ allowed: true, permission: 'staff.manage' });
  },
);

shopRouter.get(
  '/:shopId/permissions/pos-sell',
  authenticate,
  requireShopMembership,
  authorize('pos.sell'),
  (_req, res) => {
    res.status(200).json({ allowed: true, permission: 'pos.sell' });
  },
);
