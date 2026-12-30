import type { Request, Response } from 'express';
import type {
  AcceptStaffInvitationRequest,
  ChangeStaffRoleRequest,
  CreateStaffInvitationRequest,
  MembershipStatus,
  OperationalActivityType,
  PreviewStaffInvitationRequest,
  StaffInvitationStatus,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import {
  exportCashierAccountabilityCsv,
  getCashierAccountabilitySummary,
  getStaffMemberAccountability,
  listOperationalActivity,
} from './staff-accountability.service.js';
import {
  acceptStaffInvitation,
  changeStaffRole,
  createStaffInvitation,
  getShopStaffDetail,
  listShopInvitations,
  listShopStaff,
  previewStaffInvitation,
  revokeStaffAccess,
  revokeStaffInvitation,
} from './staff.service.js';

function requireTenant(req: Request) {
  if (!req.tenant) {
    throw new AppError('Shop context missing.', 500, 'INTERNAL_SERVER_ERROR');
  }
  return req.tenant;
}

function requireUserId(req: Request): string {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }
  return req.auth.userId;
}

function getRequestId(res: Response): string | undefined {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
}

export async function listShopStaffHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
  const status: MembershipStatus | undefined =
    rawStatus === 'ACTIVE' || rawStatus === 'REVOKED' ? rawStatus : undefined;
  const result = await listShopStaff(shopId, {
    status,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function getShopStaffDetailHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const membership = await getShopStaffDetail(shopId, String(req.params.membershipId));
  res.status(200).json({ membership });
}

export async function listShopInvitationsHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
  const allowed: StaffInvitationStatus[] = ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'];
  const status = allowed.includes(rawStatus as StaffInvitationStatus)
    ? (rawStatus as StaffInvitationStatus)
    : undefined;
  const result = await listShopInvitations(shopId, {
    status,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createStaffInvitationHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateStaffInvitationRequest;
  const result = await createStaffInvitation(shopId, userId, role, body, getRequestId(res));
  res.status(201).json(result);
}

export async function revokeStaffInvitationHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await revokeStaffInvitation(
    shopId,
    String(req.params.invitationId),
    userId,
    role,
    getRequestId(res),
  );
  res.status(200).json(result);
}

export async function changeStaffRoleHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as ChangeStaffRoleRequest;
  const result = await changeStaffRole(
    shopId,
    String(req.params.membershipId),
    body.role,
    userId,
    role,
    getRequestId(res),
  );
  res.status(200).json(result);
}

export async function revokeStaffAccessHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await revokeStaffAccess(
    shopId,
    String(req.params.membershipId),
    userId,
    role,
    getRequestId(res),
  );
  res.status(200).json(result);
}

export async function previewStaffInvitationHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as PreviewStaffInvitationRequest;
  const result = await previewStaffInvitation(body.token);
  res.status(200).json(result);
}

export async function acceptStaffInvitationHandler(req: Request, res: Response): Promise<void> {
  const userId = requireUserId(req);
  const body = req.body as AcceptStaffInvitationRequest;
  const result = await acceptStaffInvitation(body.token, userId, getRequestId(res));
  res.status(200).json(result);
}

// --- Phase 21E: Cashier Accountability & Operational Summaries ---

export async function getCashierAccountabilitySummaryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await getCashierAccountabilitySummary(shopId, {
    fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
    toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
  });
  res.status(200).json(result);
}

export async function listOperationalActivityHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const rawType = typeof req.query.type === 'string' ? req.query.type : undefined;
  const allowedTypes: OperationalActivityType[] = ['SALE', 'PAYMENT', 'RETURN', 'REFUND'];
  const type = allowedTypes.includes(rawType as OperationalActivityType)
    ? (rawType as OperationalActivityType)
    : undefined;
  if (rawType && !type) {
    throw new AppError('Invalid activity type filter.', 400, 'VALIDATION_ERROR');
  }
  const result = await listOperationalActivity(shopId, {
    fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
    toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    userId: typeof req.query.userId === 'string' ? req.query.userId : undefined,
    type,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function getStaffMemberAccountabilityHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await getStaffMemberAccountability(shopId, String(req.params.membershipId), {
    fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
    toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function exportCashierAccountabilityCsvHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { shopId } = requireTenant(req);
  const { filename, csv } = await exportCashierAccountabilityCsv(shopId, {
    fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
    toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(csv);
}
