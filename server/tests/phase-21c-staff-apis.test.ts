import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthSessionModel } from '../src/modules/auth/authSession.model.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { AuditLogModel } from '../src/modules/staff/auditLog.model.js';
import { hashStaffInvitationToken } from '../src/modules/staff/invitationToken.js';
import { StaffInvitationModel } from '../src/modules/staff/staffInvitation.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;

function extractRefreshCookie(setCookieHeader: string[] | undefined): string {
  const cookie = (setCookieHeader ?? []).find((c) => c.startsWith('dukaaniq_rt='));
  if (!cookie) throw new Error('Missing dukaaniq_rt cookie');
  return cookie.split(';')[0] ?? '';
}

function extractRawTokenFromInviteUrl(inviteUrl: string): string {
  const parts = inviteUrl.split('/invite/');
  const tok = parts[1];
  if (!tok) throw new Error(`Malformed inviteUrl: ${inviteUrl}`);
  return tok;
}

async function registerUser(
  email: string,
  name: string,
  phone: string,
  options?: { verified?: boolean },
) {
  const res = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    phone,
    password: 'Password@123',
    acceptTerms: true,
  });
  expect(res.status).toBe(201);
  if (options?.verified) {
    await UserModel.updateOne({ _id: res.body.user.id }, { $set: { emailVerifiedAt: new Date() } });
  }
  return {
    token: res.body.accessToken as string,
    cookie: extractRefreshCookie(res.headers['set-cookie'] as string[] | undefined),
    userId: res.body.user.id as string,
    email,
  };
}

async function seedShop(prefix: 'a' | 'b') {
  const n = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `p21c-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `94440000${n}1`,
    { verified: true },
  );
  const manager = await registerUser(
    `p21c-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `94440000${n}2`,
    { verified: true },
  );
  const manager2 = await registerUser(
    `p21c-mgr2-${prefix}@example.com`,
    `Manager2 ${prefix.toUpperCase()}`,
    `94440000${n}3`,
    { verified: true },
  );
  const cashier = await registerUser(
    `p21c-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `94440000${n}4`,
    { verified: true },
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Staff API Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `94440001${n}1`,
      address: '55 MG Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      taxConfig: 'GST_REGULAR',
      gstin: prefix === 'a' ? '27AABCU9603R1ZM' : '27AABCU9603R1ZN',
    });
  expect(shopRes.status).toBe(201);
  const shopId = shopRes.body.shop.id as string;

  const ownerMemId = shopRes.body.membership.id as string;
  const [mgrMem, mgr2Mem, cashMem] = await ShopMembershipModel.create([
    {
      userId: new mongoose.Types.ObjectId(manager.userId),
      shopId: new mongoose.Types.ObjectId(shopId),
      role: 'MANAGER',
      status: 'ACTIVE',
    },
    {
      userId: new mongoose.Types.ObjectId(manager2.userId),
      shopId: new mongoose.Types.ObjectId(shopId),
      role: 'MANAGER',
      status: 'ACTIVE',
    },
    {
      userId: new mongoose.Types.ObjectId(cashier.userId),
      shopId: new mongoose.Types.ObjectId(shopId),
      role: 'CASHIER',
      status: 'ACTIVE',
    },
  ]);

  return {
    shopId,
    owner: { ...owner, membershipId: ownerMemId },
    manager: { ...manager, membershipId: mgrMem!._id.toString() },
    manager2: { ...manager2, membershipId: mgr2Mem!._id.toString() },
    cashier: { ...cashier, membershipId: cashMem!._id.toString() },
  };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'test-secret-key-with-at-least-32-characters-21c-test';
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());

  await Promise.all([
    UserModel.init(),
    ShopModel.init(),
    ShopMembershipModel.init(),
    AuthSessionModel.init(),
    StaffInvitationModel.init(),
    AuditLogModel.init(),
  ]);
}, 60_000);

beforeEach(async () => {
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Phase 21C — Staff Listing, Detail & Invitation Creation', () => {
  it('lists staff & detail safely, enforces cross-shop non-leaking 404, and enforces invitation RBAC', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    // Owner & Manager can list staff; Cashier is denied 403
    const ownerList = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/staff`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.items).toHaveLength(4);
    expect(ownerList.body.items[0].passwordHash).toBeUndefined();

    const mgrList = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/staff`)
      .set('Authorization', `Bearer ${shopA.manager.token}`);
    expect(mgrList.status).toBe(200);

    const cashList = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/staff`)
      .set('Authorization', `Bearer ${shopA.cashier.token}`);
    expect(cashList.status).toBe(403);

    // Detail: valid & non-leaking cross-shop 404
    const detail = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/staff/${shopA.cashier.membershipId}`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.membership.role).toBe('CASHIER');

    const crossDetail = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/staff/${shopB.cashier.membershipId}`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(crossDetail.status).toBe(404);

    // Owner creates MANAGER invitation
    const ownerMgrInv = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({ email: 'NewMgr@Example.com', role: 'MANAGER' });
    expect(ownerMgrInv.status).toBe(201);
    expect(ownerMgrInv.body.manualShareOnly).toBe(true);
    expect(ownerMgrInv.body.expiresInDays).toBe(7);
    expect(ownerMgrInv.body.invitation.email).toBe('newmgr@example.com');
    expect(ownerMgrInv.body.invitation.tokenHash).toBeUndefined();
    const rawMgrToken = extractRawTokenFromInviteUrl(ownerMgrInv.body.inviteUrl as string);

    // Raw token NEVER stored in DB or AuditLog; hash matches
    const rawDbInv = await mongoose.connection
      .collection('staffInvitations')
      .findOne({ _id: new mongoose.Types.ObjectId(ownerMgrInv.body.invitation.id as string) });
    expect(JSON.stringify(rawDbInv)).not.toContain(rawMgrToken);
    expect(rawDbInv?.tokenHash).toBe(hashStaffInvitationToken(rawMgrToken));

    const auditDocs = await AuditLogModel.find({ shopId: shopA.shopId }).lean();
    expect(auditDocs).toHaveLength(1);
    expect(auditDocs[0]!.action).toBe('STAFF_INVITATION_CREATED');
    expect(JSON.stringify(auditDocs[0])).not.toContain(rawMgrToken);
    expect(JSON.stringify(auditDocs[0])).not.toContain(rawDbInv?.tokenHash as string);

    // Invitation listing NEVER exposes raw token or tokenHash
    const invList = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(invList.status).toBe(200);
    expect(JSON.stringify(invList.body)).not.toContain(rawMgrToken);
    expect(JSON.stringify(invList.body)).not.toContain(rawDbInv?.tokenHash as string);

    // Manager creates CASHIER invitation (allowed), cannot create MANAGER invitation (403)
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
          .set('Authorization', `Bearer ${shopA.manager.token}`)
          .send({ email: 'newcash@example.com', role: 'CASHIER' })
      ).status,
    ).toBe(201);

    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
          .set('Authorization', `Bearer ${shopA.manager.token}`)
          .send({ email: 'blockedmgr@example.com', role: 'MANAGER' })
      ).status,
    ).toBe(403);

    // Cashier cannot create invitation; SHOP_OWNER / invalid email / extra fields rejected
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
          .set('Authorization', `Bearer ${shopA.cashier.token}`)
          .send({ email: 'x@example.com', role: 'CASHIER' })
      ).status,
    ).toBe(403);

    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
          .set('Authorization', `Bearer ${shopA.owner.token}`)
          .send({ email: 'bad@example.com', role: 'SHOP_OWNER' })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
          .set('Authorization', `Bearer ${shopA.owner.token}`)
          .send({ email: 'not-an-email', role: 'CASHIER' })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
          .set('Authorization', `Bearer ${shopA.owner.token}`)
          .send({ email: 'extra@example.com', role: 'CASHIER', shopId: shopB.shopId })
      ).status,
    ).toBe(400);
  });

  it('rejects duplicate valid pending invites and transitions expired pending invites to EXPIRED before replacement', async () => {
    const shop = await seedShop('a');

    const first = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shop.owner.token}`)
      .send({ email: 'dup@example.com', role: 'CASHIER' });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shop.owner.token}`)
      .send({ email: 'DUP@example.com', role: 'MANAGER' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('STAFF_INVITATION_EXISTS');

    // Expire the first invitation in DB
    await StaffInvitationModel.updateOne(
      { _id: first.body.invitation.id },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );

    // Listing exposes expired PENDING invitation accurately as EXPIRED
    const listBefore = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shop.owner.token}`);
    expect(listBefore.body.items[0].status).toBe('EXPIRED');

    // Creating replacement transitions old invite to EXPIRED (preserving history) & creates new PENDING invite
    const replacement = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shop.owner.token}`)
      .send({ email: 'dup@example.com', role: 'MANAGER' });
    expect(replacement.status).toBe(201);

    const oldDoc = await StaffInvitationModel.findById(first.body.invitation.id).lean();
    expect(oldDoc?.status).toBe('EXPIRED');
    expect(replacement.body.invitation.status).toBe('PENDING');
    expect(replacement.body.invitation.role).toBe('MANAGER');
  });
});

describe('Phase 21C — Invitation Preview, Acceptance & Concurrency', () => {
  it('validates preview/accept security (unauth, unverified, wrong email, expired, revoked, accepted)', async () => {
    const shop = await seedShop('a');
    const unverified = await registerUser('invitee@example.com', 'Invitee', '9444000901', {
      verified: false,
    });
    const wrongUser = await registerUser('wrong@example.com', 'Wrong', '9444000902', {
      verified: true,
    });

    const created = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shop.owner.token}`)
      .send({ email: 'invitee@example.com', role: 'CASHIER' });
    expect(created.status).toBe(201);
    const rawToken = extractRawTokenFromInviteUrl(created.body.inviteUrl as string);
    expect(created.body.inviteUrl).toBe(`http://localhost:5173/invite/${rawToken}`);

    // Legacy query-param GET preview must NOT be supported
    const queryPreview = await request(app).get(
      `/api/v1/staff-invitations/preview?token=${encodeURIComponent(rawToken)}`,
    );
    expect(queryPreview.status).toBe(404);

    // Public POST preview returns safe minimal payload without echoing token or hash
    const preview = await request(app)
      .post('/api/v1/staff-invitations/preview')
      .send({ token: rawToken });
    expect(preview.status).toBe(200);
    expect(preview.body.shopName).toBe('Staff API Shop A');
    expect(preview.body.role).toBe('CASHIER');
    expect(preview.body.status).toBe('PENDING');
    expect(preview.body.tokenHash).toBeUndefined();
    expect(preview.body.maskedEmail).not.toBe('invitee@example.com');
    expect(JSON.stringify(preview.body)).not.toContain(rawToken);

    // Invalid token -> consistent 400 without echoing the token
    const badToken = 'invalid_token_value_1234567890';
    const badPreview = await request(app)
      .post('/api/v1/staff-invitations/preview')
      .send({ token: badToken });
    expect(badPreview.status).toBe(400);
    expect(badPreview.body.error.code).toBe('STAFF_INVITATION_INVALID');
    expect(JSON.stringify(badPreview.body)).not.toContain(badToken);

    // Too-short token fails body validation without echoing input
    const shortToken = 'tiny_secret';
    const shortPreview = await request(app)
      .post('/api/v1/staff-invitations/preview')
      .send({ token: shortToken });
    expect(shortPreview.status).toBe(400);
    expect(shortPreview.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(shortPreview.body)).not.toContain(shortToken);

    // Unauthenticated accept -> 401
    expect(
      (await request(app).post('/api/v1/staff-invitations/accept').send({ token: rawToken }))
        .status,
    ).toBe(401);

    // Unverified email accept -> 403 EMAIL_NOT_VERIFIED
    const unvRes = await request(app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', `Bearer ${unverified.token}`)
      .send({ token: rawToken });
    expect(unvRes.status).toBe(403);
    expect(unvRes.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    // Wrong verified email accept -> 403 INVITATION_EMAIL_MISMATCH
    const wrongRes = await request(app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', `Bearer ${wrongUser.token}`)
      .send({ token: rawToken });
    expect(wrongRes.status).toBe(403);
    expect(wrongRes.body.error.code).toBe('INVITATION_EMAIL_MISMATCH');

    // Verify invitee email & accept concurrently -> EXACTLY ONE succeeds & ONE audit entry
    await UserModel.updateOne(
      { _id: unverified.userId },
      { $set: { emailVerifiedAt: new Date() } },
    );

    const [a1, a2] = await Promise.all([
      request(app)
        .post('/api/v1/staff-invitations/accept')
        .set('Authorization', `Bearer ${unverified.token}`)
        .send({ token: rawToken }),
      request(app)
        .post('/api/v1/staff-invitations/accept')
        .set('Authorization', `Bearer ${unverified.token}`)
        .send({ token: rawToken }),
    ]);
    const statuses = [a1.status, a2.status].sort();
    expect(statuses).toEqual([200, 400]);

    const mems = await ShopMembershipModel.find({
      shopId: shop.shopId,
      userId: unverified.userId,
    }).lean();
    expect(mems).toHaveLength(1);
    expect(mems[0]!.role).toBe('CASHIER');
    expect(mems[0]!.status).toBe('ACTIVE');

    const acceptedAudits = await AuditLogModel.find({
      shopId: shop.shopId,
      action: 'STAFF_INVITATION_ACCEPTED',
    }).lean();
    expect(acceptedAudits).toHaveLength(1);

    // Reusing accepted token fails POST preview & accept
    expect(
      (await request(app).post('/api/v1/staff-invitations/preview').send({ token: rawToken }))
        .status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/staff-invitations/accept')
          .set('Authorization', `Bearer ${unverified.token}`)
          .send({ token: rawToken })
      ).status,
    ).toBe(400);
  });

  it('rejects acceptance if active membership exists, reactivates revoked membership, and rolls back cleanly on audit failure', async () => {
    const shop = await seedShop('a');

    // Active member invite accept -> 409 MEMBERSHIP_ALREADY_ACTIVE (role untouched)
    const activeInv = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shop.owner.token}`)
      .send({ email: shop.cashier.email, role: 'MANAGER' });
    const activeTok = extractRawTokenFromInviteUrl(activeInv.body.inviteUrl as string);
    const conflictRes = await request(app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', `Bearer ${shop.cashier.token}`)
      .send({ token: activeTok });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('MEMBERSHIP_ALREADY_ACTIVE');

    const stillCashier = await ShopMembershipModel.findById(shop.cashier.membershipId).lean();
    expect(stillCashier?.role).toBe('CASHIER');

    // Revoke cashier -> re-invite as MANAGER -> accept reactivates membership cleanly
    const rev = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/staff/${shop.cashier.membershipId}/revoke`)
      .set('Authorization', `Bearer ${shop.owner.token}`);
    expect(rev.status).toBe(200);

    // Revoke old invite first so we can issue a clean one (or accept existing activeTok)
    const reactivateRes = await request(app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', `Bearer ${shop.cashier.token}`)
      .send({ token: activeTok });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.membership.status).toBe('ACTIVE');
    expect(reactivateRes.body.membership.role).toBe('MANAGER');
    expect(reactivateRes.body.membership.revokedAt).toBeNull();

    // Rollback test: simulated AuditLog failure leaves invitation PENDING & no new membership
    const rollbackUser = await registerUser('rb@example.com', 'RB User', '9444000955', {
      verified: true,
    });
    const rbInv = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shop.owner.token}`)
      .send({ email: 'rb@example.com', role: 'CASHIER' });
    const rbTok = extractRawTokenFromInviteUrl(rbInv.body.inviteUrl as string);

    const spy = vi
      .spyOn(AuditLogModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated audit failure'));
    try {
      const failRes = await request(app)
        .post('/api/v1/staff-invitations/accept')
        .set('Authorization', `Bearer ${rollbackUser.token}`)
        .send({ token: rbTok });
      expect(failRes.status).toBe(500);
    } finally {
      spy.mockRestore();
    }

    const rbInvDoc = await StaffInvitationModel.findById(rbInv.body.invitation.id).lean();
    expect(rbInvDoc?.status).toBe('PENDING');
    expect(
      await ShopMembershipModel.countDocuments({
        shopId: shop.shopId,
        userId: rollbackUser.userId,
      }),
    ).toBe(0);
  });
});

describe('Phase 21C — Invitation Revocation, Role Changes & Immediate Access Revocation', () => {
  it('enforces invitation revocation RBAC, EXPIRED transition, idempotency, and cross-shop non-leaking 404', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    const mgrInv = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({ email: 'm1@example.com', role: 'MANAGER' });
    const cashInv = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({ email: 'c1@example.com', role: 'CASHIER' });
    const expInv = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({ email: 'exp@example.com', role: 'CASHIER' });
    const shopBInv = await request(app)
      .post(`/api/v1/shops/${shopB.shopId}/staff/invitations`)
      .set('Authorization', `Bearer ${shopB.owner.token}`)
      .send({ email: 'b1@example.com', role: 'CASHIER' });

    // Manager CANNOT revoke MANAGER invitation (403)
    expect(
      (
        await request(app)
          .post(
            `/api/v1/shops/${shopA.shopId}/staff/invitations/${mgrInv.body.invitation.id}/revoke`,
          )
          .set('Authorization', `Bearer ${shopA.manager.token}`)
      ).status,
    ).toBe(403);

    // Cashier CANNOT revoke invitations
    expect(
      (
        await request(app)
          .post(
            `/api/v1/shops/${shopA.shopId}/staff/invitations/${cashInv.body.invitation.id}/revoke`,
          )
          .set('Authorization', `Bearer ${shopA.cashier.token}`)
      ).status,
    ).toBe(403);

    // Cross-shop invitation ID returns non-leaking 404
    expect(
      (
        await request(app)
          .post(
            `/api/v1/shops/${shopA.shopId}/staff/invitations/${shopBInv.body.invitation.id}/revoke`,
          )
          .set('Authorization', `Bearer ${shopA.owner.token}`)
      ).status,
    ).toBe(404);

    // Owner revokes MANAGER invite; Manager revokes CASHIER invite
    expect(
      (
        await request(app)
          .post(
            `/api/v1/shops/${shopA.shopId}/staff/invitations/${mgrInv.body.invitation.id}/revoke`,
          )
          .set('Authorization', `Bearer ${shopA.owner.token}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(
            `/api/v1/shops/${shopA.shopId}/staff/invitations/${cashInv.body.invitation.id}/revoke`,
          )
          .set('Authorization', `Bearer ${shopA.manager.token}`)
      ).status,
    ).toBe(200);

    // Repeat revoke is deterministic no-op with NO duplicate AuditLog entry
    const replay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/staff/invitations/${cashInv.body.invitation.id}/revoke`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(
      await AuditLogModel.countDocuments({
        shopId: shopA.shopId,
        action: 'STAFF_INVITATION_REVOKED',
      }),
    ).toBe(2);

    // Expired PENDING invite transitions to EXPIRED (NOT REVOKED)
    await StaffInvitationModel.updateOne(
      { _id: expInv.body.invitation.id },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );
    const expRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/staff/invitations/${expInv.body.invitation.id}/revoke`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(expRes.status).toBe(409);
    const expDoc = await StaffInvitationModel.findById(expInv.body.invitation.id).lean();
    expect(expDoc?.status).toBe('EXPIRED');
  });

  it('applies role changes immediately to existing tokens and enforces full RBAC / owner / self protection', async () => {
    const shop = await seedShop('a');

    // Before demotion: manager can read reports permission
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shop.shopId}/permissions/reports`)
          .set('Authorization', `Bearer ${shop.manager.token}`)
      ).status,
    ).toBe(200);

    // Manager CANNOT change another Manager, Owner, or self; Cashier denied
    expect(
      (
        await request(app)
          .patch(`/api/v1/shops/${shop.shopId}/staff/${shop.manager2.membershipId}/role`)
          .set('Authorization', `Bearer ${shop.manager.token}`)
          .send({ role: 'CASHIER' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/shops/${shop.shopId}/staff/${shop.owner.membershipId}/role`)
          .set('Authorization', `Bearer ${shop.manager.token}`)
          .send({ role: 'CASHIER' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/shops/${shop.shopId}/staff/${shop.owner.membershipId}/role`)
          .set('Authorization', `Bearer ${shop.owner.token}`)
          .send({ role: 'MANAGER' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/shops/${shop.shopId}/staff/${shop.cashier.membershipId}/role`)
          .set('Authorization', `Bearer ${shop.cashier.token}`)
          .send({ role: 'MANAGER' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/shops/${shop.shopId}/staff/${shop.cashier.membershipId}/role`)
          .set('Authorization', `Bearer ${shop.manager.token}`)
          .send({ role: 'MANAGER' })
      ).status,
    ).toBe(403);

    // Owner demotes Manager -> CASHIER using previously issued Manager token for immediate check
    const demote = await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/staff/${shop.manager.membershipId}/role`)
      .set('Authorization', `Bearer ${shop.owner.token}`)
      .send({ role: 'CASHIER' });
    expect(demote.status).toBe(200);
    expect(demote.body.changed).toBe(true);
    expect(demote.body.membership.role).toBe('CASHIER');

    // IMMEDIATELY with OLD access token: reports permission denied (403)!
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shop.shopId}/permissions/reports`)
          .set('Authorization', `Bearer ${shop.manager.token}`)
      ).status,
    ).toBe(403);
    // Cashier pos permission still works!
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shop.shopId}/permissions/pos-sell`)
          .set('Authorization', `Bearer ${shop.manager.token}`)
      ).status,
    ).toBe(200);

    // AuditLog captures safe before/after role values
    const roleAudit = await AuditLogModel.findOne({
      shopId: shop.shopId,
      action: 'STAFF_ROLE_CHANGED',
    }).lean();
    expect(roleAudit?.metadata).toMatchObject({
      previousRole: 'MANAGER',
      newRole: 'CASHIER',
    });
  });

  it('revokes access immediately for existing & refreshed tokens only in the revoked shop (preserving other shops)', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    // Give Shop A's manager ACTIVE access to Shop B as well
    await ShopMembershipModel.create({
      userId: new mongoose.Types.ObjectId(shopA.manager.userId),
      shopId: new mongoose.Types.ObjectId(shopB.shopId),
      role: 'CASHIER',
      status: 'ACTIVE',
    });

    // Manager CANNOT revoke Manager, Owner, or self; Owner CANNOT revoke self
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/${shopA.manager2.membershipId}/revoke`)
          .set('Authorization', `Bearer ${shopA.manager.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/${shopA.owner.membershipId}/revoke`)
          .set('Authorization', `Bearer ${shopA.owner.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/${shopA.manager.membershipId}/revoke`)
          .set('Authorization', `Bearer ${shopA.manager.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/staff/${shopA.cashier.membershipId}/revoke`)
          .set('Authorization', `Bearer ${shopA.cashier.token}`)
      ).status,
    ).toBe(403);

    // Owner revokes Shop A manager access
    const revokeRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/staff/${shopA.manager.membershipId}/revoke`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.revoked).toBe(true);
    expect(revokeRes.body.membership.status).toBe('REVOKED');

    // Duplicate revoke creates NO duplicate AuditLog entry
    const revReplay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/staff/${shopA.manager.membershipId}/revoke`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(revReplay.status).toBe(200);
    expect(revReplay.body.revoked).toBe(false);
    expect(
      await AuditLogModel.countDocuments({
        shopId: shopA.shopId,
        action: 'STAFF_ACCESS_REVOKED',
      }),
    ).toBe(1);

    // Existing access token is IMMEDIATELY denied for Shop A
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/permissions/pos-sell`)
          .set('Authorization', `Bearer ${shopA.manager.token}`)
      ).status,
    ).toBe(403);

    // Refreshing session does NOT restore Shop A access, AND keeps Shop B working!
    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', shopA.manager.cookie);
    expect(refreshed.status).toBe(200);
    const newTok = refreshed.body.accessToken as string;
    expect(refreshed.body.memberships.map((m: { shopId: string }) => m.shopId)).toEqual([
      shopB.shopId,
    ]);

    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/permissions/pos-sell`)
          .set('Authorization', `Bearer ${newTok}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopB.shopId}/permissions/pos-sell`)
          .set('Authorization', `Bearer ${newTok}`)
      ).status,
    ).toBe(200);

    // UserModel is preserved
    expect(await UserModel.findById(shopA.manager.userId).lean()).not.toBeNull();
  });
});
