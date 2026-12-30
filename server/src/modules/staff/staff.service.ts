import mongoose from 'mongoose';
import {
  STAFF_INVITATION_TTL_DAYS,
  type AcceptStaffInvitationResponse,
  type CreateStaffInvitationRequest,
  type CreateStaffInvitationResponse,
  type InvitableStaffRole,
  type MembershipStatus,
  type PaginatedStaffInvitationsResponse,
  type PaginatedStaffListResponse,
  type SafeStaffInvitationSummaryDto,
  type SafeStaffMembershipSummaryDto,
  type ShopRole,
  type StaffInvitationPreviewResponse,
  type StaffInvitationStatus,
} from '@dukaaniq/contracts';
import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors/AppError.js';
import { runInStrictTransaction } from '../inventory/inventory.service.js';
import { canManageStaffRole, getPermissionsForRole } from '../rbac/permissions.js';
import { ShopModel } from '../shops/shop.model.js';
import { ShopMembershipModel, type ShopMembershipDocument } from '../shops/shopMembership.model.js';
import { UserModel } from '../users/user.model.js';
import { AuditLogModel } from './auditLog.model.js';
import { generateStaffInvitationToken, hashStaffInvitationToken } from './invitationToken.js';
import {
  StaffInvitationModel,
  isStaffInvitationCurrentlyValid,
  type StaffInvitationDocument,
} from './staffInvitation.model.js';

const INVITATION_TTL_MS = STAFF_INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000;

function isObjectId(id: string): boolean {
  return mongoose.Types.ObjectId.isValid(id);
}

function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  if (!domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function buildInviteUrl(rawToken: string): string {
  const origin = (env.allowedOrigins[0] ?? 'http://localhost:5173').replace(/\/+$/, '');
  return `${origin}/invite/${rawToken}`;
}

function toSafeMembershipDto(
  membership: ShopMembershipDocument,
  user: { name: string; email: string; phone?: string | null },
): SafeStaffMembershipSummaryDto {
  const role = membership.role as ShopRole;
  return {
    membershipId: membership._id.toString(),
    shopId: membership.shopId.toString(),
    userId: membership.userId.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    role,
    status: membership.status as MembershipStatus,
    permissions: getPermissionsForRole(role),
    revokedAt: membership.revokedAt ? membership.revokedAt.toISOString() : null,
    revokedBy: membership.revokedBy ? membership.revokedBy.toString() : null,
    createdAt: membership.createdAt.toISOString(),
    updatedAt: membership.updatedAt.toISOString(),
  };
}

function toSafeInvitationDto(
  invitation: StaffInvitationDocument,
  now: Date = new Date(),
): SafeStaffInvitationSummaryDto {
  // Never expose an expired PENDING invitation as valid PENDING.
  const effectiveStatus: StaffInvitationStatus =
    invitation.status === 'PENDING' && !isStaffInvitationCurrentlyValid(invitation, now)
      ? 'EXPIRED'
      : (invitation.status as StaffInvitationStatus);

  return {
    id: invitation._id.toString(),
    shopId: invitation.shopId.toString(),
    email: invitation.email,
    role: invitation.role as InvitableStaffRole,
    status: effectiveStatus,
    expiresAt: invitation.expiresAt.toISOString(),
    invitedBy: invitation.invitedBy.toString(),
    acceptedBy: invitation.acceptedBy ? invitation.acceptedBy.toString() : null,
    acceptedAt: invitation.acceptedAt ? invitation.acceptedAt.toISOString() : null,
    revokedBy: invitation.revokedBy ? invitation.revokedBy.toString() : null,
    revokedAt: invitation.revokedAt ? invitation.revokedAt.toISOString() : null,
    createdAt: invitation.createdAt.toISOString(),
    updatedAt: invitation.updatedAt.toISOString(),
  };
}

// --- 1. Staff Directory & Detail ---

export async function listShopStaff(
  shopId: string,
  options: { status?: MembershipStatus; page?: number; limit?: number },
): Promise<PaginatedStaffListResponse> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { shopId: new mongoose.Types.ObjectId(shopId) };
  if (options.status) {
    filter.status = options.status;
  }

  const [total, memberships] = await Promise.all([
    ShopMembershipModel.countDocuments(filter),
    ShopMembershipModel.find(filter).sort({ createdAt: 1, _id: 1 }).skip(skip).limit(limit).lean(),
  ]);

  const userIds = [...new Set(memberships.map((m) => m.userId.toString()))];
  const users = await UserModel.find(
    { _id: { $in: userIds } },
    { name: 1, email: 1, phone: 1 },
  ).lean();
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  const items: SafeStaffMembershipSummaryDto[] = memberships.map((m) => {
    const user = userMap.get(m.userId.toString()) ?? {
      name: 'User',
      email: '',
      phone: null,
    };
    return toSafeMembershipDto(m as ShopMembershipDocument, user);
  });

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getShopStaffDetail(
  shopId: string,
  membershipId: string,
): Promise<SafeStaffMembershipSummaryDto> {
  if (!isObjectId(membershipId)) {
    throw new AppError('Staff membership not found.', 404, 'NOT_FOUND');
  }
  const membership = await ShopMembershipModel.findOne({
    _id: membershipId,
    shopId,
  }).lean();
  if (!membership) {
    throw new AppError('Staff membership not found.', 404, 'NOT_FOUND');
  }
  const user = await UserModel.findById(membership.userId, {
    name: 1,
    email: 1,
    phone: 1,
  }).lean();
  if (!user) {
    throw new AppError('Staff membership not found.', 404, 'NOT_FOUND');
  }
  return toSafeMembershipDto(membership as ShopMembershipDocument, user);
}

// --- 2. Staff Invitations Listing & Creation ---

export async function listShopInvitations(
  shopId: string,
  options: { status?: StaffInvitationStatus; page?: number; limit?: number },
): Promise<PaginatedStaffInvitationsResponse> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const skip = (page - 1) * limit;
  const now = new Date();

  const filter: Record<string, unknown> = { shopId: new mongoose.Types.ObjectId(shopId) };
  if (options.status === 'PENDING') {
    filter.status = 'PENDING';
    filter.expiresAt = { $gt: now };
  } else if (options.status === 'EXPIRED') {
    filter.$or = [{ status: 'EXPIRED' }, { status: 'PENDING', expiresAt: { $lte: now } }];
  } else if (options.status) {
    filter.status = options.status;
  }

  const [total, docs] = await Promise.all([
    StaffInvitationModel.countDocuments(filter),
    StaffInvitationModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  return {
    items: docs.map((d) => toSafeInvitationDto(d as StaffInvitationDocument, now)),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function createStaffInvitation(
  shopId: string,
  actorUserId: string,
  actorRole: ShopRole,
  input: CreateStaffInvitationRequest,
  requestId?: string,
): Promise<CreateStaffInvitationResponse> {
  if (!canManageStaffRole(actorRole, input.role)) {
    throw new AppError(
      'You do not have permission to invite a user with this role.',
      403,
      'INSUFFICIENT_PERMISSION',
    );
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
  const { rawToken, tokenHash } = generateStaffInvitationToken();

  let createdDoc: StaffInvitationDocument;

  try {
    createdDoc = await runInStrictTransaction(async (session) => {
      // Handle an existing PENDING invitation for this shop + normalized email.
      const existingPending = await StaffInvitationModel.findOne(
        { shopId: shopObjId, email: normalizedEmail, status: 'PENDING' },
        null,
        { session },
      ).exec();

      if (existingPending) {
        if (isStaffInvitationCurrentlyValid(existingPending, now)) {
          throw new AppError(
            'An active pending invitation already exists for this email.',
            409,
            'STAFF_INVITATION_EXISTS',
          );
        }
        // Preserve history by transitioning expired PENDING invite to EXPIRED before replacement.
        await StaffInvitationModel.updateOne(
          { _id: existingPending._id, status: 'PENDING' },
          { $set: { status: 'EXPIRED' } },
          { session },
        );
      }

      const [created] = await StaffInvitationModel.create(
        [
          {
            shopId: shopObjId,
            email: normalizedEmail,
            role: input.role,
            tokenHash,
            status: 'PENDING',
            expiresAt,
            invitedBy: actorObjId,
            acceptedBy: null,
            acceptedAt: null,
            revokedBy: null,
            revokedAt: null,
          },
        ],
        { session },
      );

      if (!created) {
        throw new Error('Failed to create staff invitation.');
      }

      await AuditLogModel.create(
        [
          {
            shopId: shopObjId,
            actorUserId: actorObjId,
            action: 'STAFF_INVITATION_CREATED',
            targetType: 'STAFF_INVITATION',
            targetId: created._id,
            metadata: {
              invitationId: created._id.toString(),
              invitedEmail: normalizedEmail,
              invitedRole: input.role,
              expiresAt: expiresAt.toISOString(),
            },
            requestId: requestId ?? null,
          },
        ],
        { session },
      );

      return created.toObject() as unknown as StaffInvitationDocument;
    });
  } catch (error) {
    const mongoErr = error as { code?: number };
    if (mongoErr?.code === 11000) {
      throw new AppError(
        'An active pending invitation already exists for this email.',
        409,
        'STAFF_INVITATION_EXISTS',
      );
    }
    throw error;
  }

  return {
    invitation: toSafeInvitationDto(createdDoc, now),
    inviteUrl: buildInviteUrl(rawToken),
    expiresInDays: STAFF_INVITATION_TTL_DAYS,
    manualShareOnly: true,
  };
}

// --- 3. Public Preview & Authenticated Acceptance ---

export async function previewStaffInvitation(
  rawToken: string,
): Promise<StaffInvitationPreviewResponse> {
  const trimmed = rawToken.trim();
  if (trimmed.length < 20 || trimmed.length > 256) {
    throw new AppError(
      'This invitation link is invalid or no longer active.',
      400,
      'STAFF_INVITATION_INVALID',
    );
  }

  const tokenHash = hashStaffInvitationToken(trimmed);
  const now = new Date();
  const invitation = await StaffInvitationModel.findOne({ tokenHash }).lean();

  if (!invitation || !isStaffInvitationCurrentlyValid(invitation, now)) {
    throw new AppError(
      'This invitation link is invalid or no longer active.',
      400,
      'STAFF_INVITATION_INVALID',
    );
  }

  const shop = await ShopModel.findById(invitation.shopId, { name: 1, status: 1 }).lean();
  if (!shop || shop.status === 'SUSPENDED') {
    throw new AppError(
      'This invitation link is invalid or no longer active.',
      400,
      'STAFF_INVITATION_INVALID',
    );
  }

  return {
    shopName: shop.name,
    role: invitation.role as InvitableStaffRole,
    maskedEmail: maskEmail(invitation.email),
    status: 'PENDING',
    expiresAt: invitation.expiresAt.toISOString(),
  };
}

export async function acceptStaffInvitation(
  rawToken: string,
  actorUserId: string,
  requestId?: string,
): Promise<AcceptStaffInvitationResponse> {
  const tokenHash = hashStaffInvitationToken(rawToken.trim());
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);
  const now = new Date();

  const user = await UserModel.findById(actorObjId, {
    name: 1,
    email: 1,
    phone: 1,
    emailVerifiedAt: 1,
    accountStatus: 1,
  }).lean();

  if (!user) {
    throw new AppError('Account not found.', 401, 'UNAUTHENTICATED');
  }
  if (!user.emailVerifiedAt) {
    throw new AppError(
      'You must verify your email address before accepting a staff invitation.',
      403,
      'EMAIL_NOT_VERIFIED',
    );
  }

  const result = await runInStrictTransaction(async (session) => {
    // Look up invitation first to return accurate non-leaking identity/state errors.
    const existing = await StaffInvitationModel.findOne({ tokenHash }, null, { session }).lean();
    if (!existing) {
      throw new AppError(
        'This invitation link is invalid or no longer active.',
        400,
        'STAFF_INVITATION_INVALID',
      );
    }

    if (!isStaffInvitationCurrentlyValid(existing, now)) {
      throw new AppError(
        'This invitation link is invalid or no longer active.',
        400,
        'STAFF_INVITATION_INVALID',
      );
    }

    const shop = await ShopModel.findById(existing.shopId, { status: 1 }, { session }).lean();
    if (!shop) {
      throw new AppError(
        'This invitation link is invalid or no longer active.',
        400,
        'STAFF_INVITATION_INVALID',
      );
    }
    if (shop.status === 'SUSPENDED') {
      throw new AppError(
        'This shop is currently suspended. Access to shop operations is disabled.',
        403,
        'SHOP_SUSPENDED',
      );
    }

    if (user.email.toLowerCase() !== existing.email.toLowerCase()) {
      throw new AppError(
        'Your signed-in verified email does not match this invitation.',
        403,
        'INVITATION_EMAIL_MISMATCH',
      );
    }

    // Atomically claim the PENDING, non-expired invitation (prevents concurrent double acceptance).
    const claimed = await StaffInvitationModel.findOneAndUpdate(
      { _id: existing._id, status: 'PENDING', expiresAt: { $gt: now } },
      { $set: { status: 'ACCEPTED', acceptedBy: actorObjId, acceptedAt: now } },
      { session, returnDocument: 'after' },
    ).lean();

    if (!claimed) {
      throw new AppError(
        'This invitation link is invalid or no longer active.',
        400,
        'STAFF_INVITATION_INVALID',
      );
    }

    const existingMembership = await ShopMembershipModel.findOne(
      { shopId: claimed.shopId, userId: actorObjId },
      null,
      { session },
    ).exec();

    let membershipDoc: ShopMembershipDocument;
    let membershipAction: 'CREATED' | 'REACTIVATED';

    if (existingMembership) {
      if (existingMembership.status === 'ACTIVE') {
        throw new AppError(
          'You already have an active membership in this shop.',
          409,
          'MEMBERSHIP_ALREADY_ACTIVE',
        );
      }
      // Safely reactivate a previously revoked membership with the newly invited role.
      const reactivated = await ShopMembershipModel.findOneAndUpdate(
        { _id: existingMembership._id, status: 'REVOKED' },
        {
          $set: {
            status: 'ACTIVE',
            role: claimed.role,
            revokedAt: null,
            revokedBy: null,
          },
        },
        { session, returnDocument: 'after' },
      ).lean();
      if (!reactivated) {
        throw new AppError(
          'You already have an active membership in this shop.',
          409,
          'MEMBERSHIP_ALREADY_ACTIVE',
        );
      }
      membershipDoc = reactivated as ShopMembershipDocument;
      membershipAction = 'REACTIVATED';
    } else {
      const [createdMem] = await ShopMembershipModel.create(
        [
          {
            shopId: claimed.shopId,
            userId: actorObjId,
            role: claimed.role,
            status: 'ACTIVE',
            revokedAt: null,
            revokedBy: null,
          },
        ],
        { session },
      );
      if (!createdMem) {
        throw new Error('Failed to create staff membership.');
      }
      membershipDoc = createdMem.toObject() as unknown as ShopMembershipDocument;
      membershipAction = 'CREATED';
    }

    await AuditLogModel.create(
      [
        {
          shopId: claimed.shopId,
          actorUserId: actorObjId,
          action: 'STAFF_INVITATION_ACCEPTED',
          targetType: 'STAFF_INVITATION',
          targetId: claimed._id,
          metadata: {
            invitationId: claimed._id.toString(),
            membershipId: membershipDoc._id.toString(),
            invitedRole: claimed.role,
            membershipAction,
          },
          requestId: requestId ?? null,
        },
      ],
      { session },
    );

    return { claimed: claimed as StaffInvitationDocument, membershipDoc };
  });

  return {
    membership: toSafeMembershipDto(result.membershipDoc, user),
    invitation: toSafeInvitationDto(result.claimed, now),
  };
}

// --- 4. Invitation Revocation ---

export async function revokeStaffInvitation(
  shopId: string,
  invitationId: string,
  actorUserId: string,
  actorRole: ShopRole,
  requestId?: string,
): Promise<{ invitation: SafeStaffInvitationSummaryDto; replayed: boolean }> {
  if (!isObjectId(invitationId)) {
    throw new AppError('Invitation not found.', 404, 'NOT_FOUND');
  }

  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);
  const now = new Date();

  let markedExpired = false;

  const outcome = await runInStrictTransaction(async (session) => {
    const invitation = await StaffInvitationModel.findOne(
      { _id: invitationId, shopId: shopObjId },
      null,
      { session },
    ).lean();

    if (!invitation) {
      throw new AppError('Invitation not found.', 404, 'NOT_FOUND');
    }

    if (!canManageStaffRole(actorRole, invitation.role as ShopRole)) {
      throw new AppError(
        'You do not have permission to revoke this invitation.',
        403,
        'INSUFFICIENT_PERMISSION',
      );
    }

    if (invitation.status === 'REVOKED') {
      return { doc: invitation as StaffInvitationDocument, replayed: true };
    }

    if (invitation.status === 'ACCEPTED' || invitation.status === 'EXPIRED') {
      throw new AppError(
        `Cannot revoke an invitation with status ${invitation.status}.`,
        409,
        'CONFLICT',
      );
    }

    // Expired PENDING invitation transitions to EXPIRED (committed), not REVOKED.
    if (!isStaffInvitationCurrentlyValid(invitation, now)) {
      const expired = await StaffInvitationModel.findOneAndUpdate(
        { _id: invitation._id, status: 'PENDING' },
        { $set: { status: 'EXPIRED' } },
        { session, returnDocument: 'after' },
      ).lean();
      markedExpired = true;
      return { doc: (expired ?? invitation) as StaffInvitationDocument, replayed: false };
    }

    const updated = await StaffInvitationModel.findOneAndUpdate(
      { _id: invitation._id, shopId: shopObjId, status: 'PENDING', expiresAt: { $gt: now } },
      { $set: { status: 'REVOKED', revokedBy: actorObjId, revokedAt: now } },
      { session, returnDocument: 'after' },
    ).lean();

    if (!updated) {
      throw new AppError(
        'This invitation can no longer be revoked.',
        409,
        'STAFF_INVITATION_INVALID',
      );
    }

    await AuditLogModel.create(
      [
        {
          shopId: shopObjId,
          actorUserId: actorObjId,
          action: 'STAFF_INVITATION_REVOKED',
          targetType: 'STAFF_INVITATION',
          targetId: updated._id,
          metadata: {
            invitationId: updated._id.toString(),
            invitedEmail: updated.email,
            invitedRole: updated.role,
          },
          requestId: requestId ?? null,
        },
      ],
      { session },
    );

    return { doc: updated as StaffInvitationDocument, replayed: false };
  });

  if (markedExpired) {
    throw new AppError(
      'This invitation has already expired and has been marked EXPIRED.',
      409,
      'STAFF_INVITATION_INVALID',
    );
  }

  return {
    invitation: toSafeInvitationDto(outcome.doc, now),
    replayed: outcome.replayed,
  };
}

// --- 5. Staff Role Changes ---

export async function changeStaffRole(
  shopId: string,
  membershipId: string,
  nextRole: InvitableStaffRole,
  actorUserId: string,
  actorRole: ShopRole,
  requestId?: string,
): Promise<{ membership: SafeStaffMembershipSummaryDto; changed: boolean }> {
  if (!isObjectId(membershipId)) {
    throw new AppError('Staff membership not found.', 404, 'NOT_FOUND');
  }

  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);

  const txOutcome = await runInStrictTransaction(async (session) => {
    const membership = await ShopMembershipModel.findOne(
      { _id: membershipId, shopId: shopObjId },
      null,
      { session },
    ).lean();

    if (!membership) {
      throw new AppError('Staff membership not found.', 404, 'NOT_FOUND');
    }

    if (membership.userId.toString() === actorUserId) {
      throw new AppError('You cannot change your own role.', 403, 'SELF_ACTION_NOT_ALLOWED');
    }

    if (membership.role === 'SHOP_OWNER') {
      throw new AppError(
        'Shop owner role cannot be modified through staff management.',
        403,
        'OWNER_PROTECTED',
      );
    }

    if (membership.status !== 'ACTIVE') {
      throw new AppError('Cannot change the role of a revoked membership.', 409, 'CONFLICT');
    }

    if (
      !canManageStaffRole(actorRole, membership.role as ShopRole) ||
      !canManageStaffRole(actorRole, nextRole)
    ) {
      throw new AppError(
        'You do not have permission to change this staff member role.',
        403,
        'INSUFFICIENT_PERMISSION',
      );
    }

    if (membership.role === nextRole) {
      return { doc: membership as ShopMembershipDocument, changed: false };
    }

    const updated = await ShopMembershipModel.findOneAndUpdate(
      { _id: membership._id, shopId: shopObjId, status: 'ACTIVE', role: membership.role },
      { $set: { role: nextRole } },
      { session, returnDocument: 'after' },
    ).lean();

    if (!updated) {
      throw new AppError('Staff membership changed concurrently. Please retry.', 409, 'CONFLICT');
    }

    await AuditLogModel.create(
      [
        {
          shopId: shopObjId,
          actorUserId: actorObjId,
          action: 'STAFF_ROLE_CHANGED',
          targetType: 'SHOP_MEMBERSHIP',
          targetId: updated._id,
          metadata: {
            membershipId: updated._id.toString(),
            previousRole: membership.role,
            newRole: nextRole,
          },
          requestId: requestId ?? null,
        },
      ],
      { session },
    );

    return { doc: updated as ShopMembershipDocument, changed: true };
  });

  const user = await UserModel.findById(txOutcome.doc.userId, {
    name: 1,
    email: 1,
    phone: 1,
  }).lean();

  return {
    membership: toSafeMembershipDto(
      txOutcome.doc,
      user ?? { name: 'User', email: '', phone: null },
    ),
    changed: txOutcome.changed,
  };
}

// --- 6. Staff Access Revocation (Immediate Shop-Specific Invalidation) ---

export async function revokeStaffAccess(
  shopId: string,
  membershipId: string,
  actorUserId: string,
  actorRole: ShopRole,
  requestId?: string,
): Promise<{ membership: SafeStaffMembershipSummaryDto; revoked: boolean }> {
  if (!isObjectId(membershipId)) {
    throw new AppError('Staff membership not found.', 404, 'NOT_FOUND');
  }

  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);
  const now = new Date();

  const txOutcome = await runInStrictTransaction(async (session) => {
    const membership = await ShopMembershipModel.findOne(
      { _id: membershipId, shopId: shopObjId },
      null,
      { session },
    ).lean();

    if (!membership) {
      throw new AppError('Staff membership not found.', 404, 'NOT_FOUND');
    }

    if (membership.userId.toString() === actorUserId) {
      throw new AppError('You cannot revoke your own access.', 403, 'SELF_ACTION_NOT_ALLOWED');
    }

    if (membership.role === 'SHOP_OWNER') {
      throw new AppError(
        'Shop owner access cannot be revoked through staff management.',
        403,
        'OWNER_PROTECTED',
      );
    }

    if (!canManageStaffRole(actorRole, membership.role as ShopRole)) {
      throw new AppError(
        'You do not have permission to revoke this staff member.',
        403,
        'INSUFFICIENT_PERMISSION',
      );
    }

    if (membership.status === 'REVOKED') {
      return { doc: membership as ShopMembershipDocument, revoked: false };
    }

    const updated = await ShopMembershipModel.findOneAndUpdate(
      { _id: membership._id, shopId: shopObjId, status: 'ACTIVE' },
      { $set: { status: 'REVOKED', revokedAt: now, revokedBy: actorObjId } },
      { session, returnDocument: 'after' },
    ).lean();

    if (!updated) {
      const current = await ShopMembershipModel.findById(membership._id, null, { session }).lean();
      return { doc: (current ?? membership) as ShopMembershipDocument, revoked: false };
    }

    await AuditLogModel.create(
      [
        {
          shopId: shopObjId,
          actorUserId: actorObjId,
          action: 'STAFF_ACCESS_REVOKED',
          targetType: 'SHOP_MEMBERSHIP',
          targetId: updated._id,
          metadata: {
            membershipId: updated._id.toString(),
            previousRole: membership.role,
            previousStatus: 'ACTIVE',
            newStatus: 'REVOKED',
          },
          requestId: requestId ?? null,
        },
      ],
      { session },
    );

    return { doc: updated as ShopMembershipDocument, revoked: true };
  });

  const user = await UserModel.findById(txOutcome.doc.userId, {
    name: 1,
    email: 1,
    phone: 1,
  }).lean();

  return {
    membership: toSafeMembershipDto(
      txOutcome.doc,
      user ?? { name: 'User', email: '', phone: null },
    ),
    revoked: txOutcome.revoked,
  };
}
