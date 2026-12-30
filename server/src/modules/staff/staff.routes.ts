import { Router } from 'express';
import {
  acceptStaffInvitationRequestSchema,
  changeStaffRoleRequestSchema,
  createStaffInvitationRequestSchema,
  previewStaffInvitationRequestSchema,
} from '@dukaaniq/contracts';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { createAuthRateLimiter } from '../../middleware/rateLimit.js';
import { requireShopMembership } from '../../middleware/requireShopMembership.js';
import { validateBody } from '../../middleware/validate.js';
import {
  acceptStaffInvitationHandler,
  changeStaffRoleHandler,
  createStaffInvitationHandler,
  exportCashierAccountabilityCsvHandler,
  getCashierAccountabilitySummaryHandler,
  getShopStaffDetailHandler,
  getStaffMemberAccountabilityHandler,
  listOperationalActivityHandler,
  listShopInvitationsHandler,
  listShopStaffHandler,
  previewStaffInvitationHandler,
  revokeStaffAccessHandler,
  revokeStaffInvitationHandler,
} from './staff.controller.js';

// Shop-scoped staff management routes (mounted at /api/v1/shops/:shopId/staff).
// authenticate + requireShopMembership enforces active membership and Phase 21A suspension checks.
export const staffRouter = Router({ mergeParams: true });

staffRouter.use(authenticate, requireShopMembership);

staffRouter.get('/', authorize('staff.read'), listShopStaffHandler);
staffRouter.get('/invitations', authorize('staff.read'), listShopInvitationsHandler);
staffRouter.post(
  '/invitations',
  authorize('staff.read'),
  validateBody(createStaffInvitationRequestSchema),
  createStaffInvitationHandler,
);
staffRouter.post(
  '/invitations/:invitationId/revoke',
  authorize('staff.read'),
  revokeStaffInvitationHandler,
);

// Phase 21E: Cashier accountability & operational summaries (Owner/Manager via reports.read).
// Registered before /:membershipId so literal segments never collide with membership ObjectIds.
staffRouter.get(
  '/accountability/summary',
  authorize('reports.read'),
  getCashierAccountabilitySummaryHandler,
);
staffRouter.get(
  '/accountability/activity',
  authorize('reports.read'),
  listOperationalActivityHandler,
);
staffRouter.get(
  '/accountability/export.csv',
  authorize('reports.read'),
  exportCashierAccountabilityCsvHandler,
);

staffRouter.get(
  '/:membershipId/accountability',
  authorize('reports.read'),
  getStaffMemberAccountabilityHandler,
);
staffRouter.get('/:membershipId', authorize('staff.read'), getShopStaffDetailHandler);
staffRouter.patch(
  '/:membershipId/role',
  authorize('staff.read'),
  validateBody(changeStaffRoleRequestSchema),
  changeStaffRoleHandler,
);
staffRouter.post('/:membershipId/revoke', authorize('staff.read'), revokeStaffAccessHandler);

// Public preview & authenticated acceptance routes (mounted at /api/v1/staff-invitations).
export const staffInvitationsRouter = Router();

const inviteLimiter = createAuthRateLimiter();

staffInvitationsRouter.post(
  '/preview',
  inviteLimiter,
  validateBody(previewStaffInvitationRequestSchema),
  previewStaffInvitationHandler,
);
staffInvitationsRouter.post(
  '/accept',
  inviteLimiter,
  authenticate,
  validateBody(acceptStaffInvitationRequestSchema),
  acceptStaffInvitationHandler,
);
