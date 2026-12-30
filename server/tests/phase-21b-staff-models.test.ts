import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditActionSchema,
  invitableStaffRoleSchema,
  safeStaffInvitationSummarySchema,
  staffInvitationStatusSchema,
} from '@dukaaniq/contracts';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { AuditLogModel } from '../src/modules/staff/auditLog.model.js';
import {
  generateStaffInvitationToken,
  hashStaffInvitationToken,
} from '../src/modules/staff/invitationToken.js';
import {
  StaffInvitationModel,
  isStaffInvitationCurrentlyValid,
} from '../src/modules/staff/staffInvitation.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

let replSet: MongoMemoryReplSet;

async function seedActorsAndShops() {
  const [owner, invitee] = await UserModel.create([
    {
      name: 'Owner One',
      email: 'p21b-owner@example.com',
      phone: '9888000001',
      passwordHash: 'hashed_pw_1',
    },
    {
      name: 'Staff One',
      email: 'p21b-staff@example.com',
      phone: '9888000002',
      passwordHash: 'hashed_pw_2',
    },
  ]);

  const [shopA, shopB] = await ShopModel.create([
    {
      name: 'Kirana A',
      slug: 'kirana-a-21b',
      ownerUserId: owner!._id,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: '9888000101',
      address: '1 Main Bazaar',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
    },
    {
      name: 'Kirana B',
      slug: 'kirana-b-21b',
      ownerUserId: owner!._id,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: '9888000102',
      address: '2 Main Bazaar',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
    },
  ]);

  return { owner: owner!, invitee: invitee!, shopA: shopA!, shopB: shopB! };
}

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    UserModel.init(),
    ShopModel.init(),
    ShopMembershipModel.init(),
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

describe('Phase 21B — ShopMembership lifecycle foundation', () => {
  it('supports valid creation, multiple shops per user, and rejects duplicate memberships for same shop+user', async () => {
    const { owner, invitee, shopA, shopB } = await seedActorsAndShops();

    const mA = await ShopMembershipModel.create({
      userId: invitee._id,
      shopId: shopA._id,
      role: 'CASHIER',
      status: 'ACTIVE',
    });
    const mB = await ShopMembershipModel.create({
      userId: invitee._id,
      shopId: shopB._id,
      role: 'MANAGER',
      status: 'ACTIVE',
    });
    expect(mA.status).toBe('ACTIVE');
    expect(mA.revokedAt).toBeNull();
    expect(mB.role).toBe('MANAGER');

    // Duplicate user+shop rejected by unique index
    await expect(
      ShopMembershipModel.create({
        userId: invitee._id,
        shopId: shopA._id,
        role: 'MANAGER',
        status: 'ACTIVE',
      }),
    ).rejects.toMatchObject({ code: 11000 });

    // Owner role remains valid
    const ownerMem = await ShopMembershipModel.create({
      userId: owner._id,
      shopId: shopA._id,
      role: 'SHOP_OWNER',
      status: 'ACTIVE',
    });
    expect(ownerMem.role).toBe('SHOP_OWNER');
  });

  it('rejects invalid role/status, forbids revocation metadata on ACTIVE memberships, and blocks hard deletes', async () => {
    const { owner, invitee, shopA } = await seedActorsAndShops();

    await expect(
      ShopMembershipModel.create({
        userId: invitee._id,
        shopId: shopA._id,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
      }),
    ).rejects.toThrow();

    await expect(
      ShopMembershipModel.create({
        userId: invitee._id,
        shopId: shopA._id,
        role: 'CASHIER',
        status: 'DELETED',
      }),
    ).rejects.toThrow();

    await expect(
      ShopMembershipModel.create({
        userId: invitee._id,
        shopId: shopA._id,
        role: 'CASHIER',
        status: 'ACTIVE',
        revokedAt: new Date(),
      }),
    ).rejects.toThrow(/revocation metadata/i);

    const revoked = await ShopMembershipModel.create({
      userId: invitee._id,
      shopId: shopA._id,
      role: 'CASHIER',
      status: 'REVOKED',
      revokedAt: new Date(),
      revokedBy: owner._id,
    });
    expect(revoked.status).toBe('REVOKED');

    // Active query excludes revoked membership
    const activeCount = await ShopMembershipModel.countDocuments({
      userId: invitee._id,
      shopId: shopA._id,
      status: 'ACTIVE',
    });
    expect(activeCount).toBe(0);

    // Hard deletion blocked
    await expect(ShopMembershipModel.deleteOne({ _id: revoked._id })).rejects.toThrow(/deleted/i);
    await expect(ShopMembershipModel.deleteMany({ shopId: shopA._id })).rejects.toThrow(/deleted/i);
    await expect(ShopMembershipModel.findOneAndDelete({ _id: revoked._id })).rejects.toThrow(
      /deleted/i,
    );
  });
});

describe('Phase 21B — StaffInvitation model & token security', () => {
  it('generates 256-bit tokens, persists only SHA-256 hash, hides hash by default, and supports lookup', async () => {
    const { owner, shopA } = await seedActorsAndShops();
    const { rawToken, tokenHash } = generateStaffInvitationToken();

    expect(rawToken.length).toBeGreaterThanOrEqual(40);
    expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(tokenHash).not.toBe(rawToken);
    expect(hashStaffInvitationToken(rawToken)).toBe(tokenHash);

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const created = await StaffInvitationModel.create({
      shopId: shopA._id,
      email: '  NewStaff@Example.COM  ',
      role: 'CASHIER',
      tokenHash,
      status: 'PENDING',
      expiresAt,
      invitedBy: owner._id,
    });

    // Normalized lowercase email
    expect(created.email).toBe('newstaff@example.com');
    // Raw JSON serialization never leaks tokenHash or rawToken
    const json = created.toJSON() as Record<string, unknown>;
    expect(json.tokenHash).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain(rawToken);
    expect(JSON.stringify(json)).not.toContain(tokenHash);

    // Default query excludes tokenHash (select: false)
    const defaultRead = await StaffInvitationModel.findById(created._id).lean();
    expect((defaultRead as Record<string, unknown>)?.tokenHash).toBeUndefined();

    // Deterministic lookup by hashed token succeeds
    const byHash = await StaffInvitationModel.findOne({
      tokenHash: hashStaffInvitationToken(rawToken),
    }).lean();
    expect(byHash?._id.toString()).toBe(created._id.toString());

    // Raw MongoDB document never contains rawToken
    const rawDoc = await mongoose.connection
      .collection('staffInvitations')
      .findOne({ _id: created._id });
    expect(JSON.stringify(rawDoc)).not.toContain(rawToken);
  });

  it('validates expiry, revocation, single-use acceptance, and forbids SHOP_OWNER invitations', async () => {
    const { owner, invitee, shopA } = await seedActorsAndShops();

    // Shared contract forbids SHOP_OWNER
    expect(invitableStaffRoleSchema.safeParse('MANAGER').success).toBe(true);
    expect(invitableStaffRoleSchema.safeParse('CASHIER').success).toBe(true);
    expect(invitableStaffRoleSchema.safeParse('SHOP_OWNER').success).toBe(false);
    expect(staffInvitationStatusSchema.safeParse('EXPIRED').success).toBe(true);

    // Model rejects SHOP_OWNER and invalid roles
    const ownerTok = generateStaffInvitationToken();
    await expect(
      StaffInvitationModel.create({
        shopId: shopA._id,
        email: 'bad@example.com',
        role: 'SHOP_OWNER',
        tokenHash: ownerTok.tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
        invitedBy: owner._id,
      }),
    ).rejects.toThrow();

    // Valid future PENDING invitation
    const activeTok = generateStaffInvitationToken();
    const activeInv = await StaffInvitationModel.create({
      shopId: shopA._id,
      email: 'valid@example.com',
      role: 'MANAGER',
      tokenHash: activeTok.tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: owner._id,
    });
    expect(isStaffInvitationCurrentlyValid(activeInv)).toBe(true);

    // Expired by timestamp even if status is still PENDING
    expect(
      isStaffInvitationCurrentlyValid({
        status: 'PENDING',
        expiresAt: new Date(Date.now() - 1000),
      }),
    ).toBe(false);

    // Revoked invitation invalid
    const revTok = generateStaffInvitationToken();
    const revInv = await StaffInvitationModel.create({
      shopId: shopA._id,
      email: 'revoked@example.com',
      role: 'CASHIER',
      tokenHash: revTok.tokenHash,
      status: 'REVOKED',
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: owner._id,
      revokedBy: owner._id,
      revokedAt: new Date(),
    });
    expect(isStaffInvitationCurrentlyValid(revInv)).toBe(false);

    // Accepted invitation cannot be reused
    const accTok = generateStaffInvitationToken();
    const accInv = await StaffInvitationModel.create({
      shopId: shopA._id,
      email: 'accepted@example.com',
      role: 'CASHIER',
      tokenHash: accTok.tokenHash,
      status: 'ACCEPTED',
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: owner._id,
      acceptedBy: invitee._id,
      acceptedAt: new Date(),
    });
    expect(isStaffInvitationCurrentlyValid(accInv)).toBe(false);

    // Hard delete blocked
    await expect(StaffInvitationModel.deleteOne({ _id: activeInv._id })).rejects.toThrow(
      /deleted/i,
    );

    // Safe DTO schema omits tokenHash/token
    const parsedDto = safeStaffInvitationSummarySchema.parse({
      id: activeInv._id.toString(),
      shopId: shopA._id.toString(),
      email: activeInv.email,
      role: activeInv.role,
      status: activeInv.status,
      expiresAt: activeInv.expiresAt.toISOString(),
      invitedBy: owner._id.toString(),
      acceptedBy: null,
      acceptedAt: null,
      revokedBy: null,
      revokedAt: null,
      createdAt: activeInv.createdAt.toISOString(),
      updatedAt: activeInv.updatedAt.toISOString(),
    });
    expect('tokenHash' in parsedDto).toBe(false);
    expect('rawToken' in parsedDto).toBe(false);
  });

  it('enforces unique PENDING invite per shop+email while allowing re-invite after ACCEPTED, REVOKED, or EXPIRED', async () => {
    const { owner, invitee, shopA, shopB } = await seedActorsAndShops();

    const t1 = generateStaffInvitationToken();
    const first = await StaffInvitationModel.create({
      shopId: shopA._id,
      email: 'repeat@example.com',
      role: 'CASHIER',
      tokenHash: t1.tokenHash,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: owner._id,
    });

    // Duplicate PENDING for same shop + normalized email rejected
    const t2 = generateStaffInvitationToken();
    await expect(
      StaffInvitationModel.create({
        shopId: shopA._id,
        email: 'REPEAT@example.com',
        role: 'MANAGER',
        tokenHash: t2.tokenHash,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 60_000),
        invitedBy: owner._id,
      }),
    ).rejects.toMatchObject({ code: 11000 });

    // Same email in a DIFFERENT shop IS allowed
    const tOtherShop = generateStaffInvitationToken();
    const otherShopInv = await StaffInvitationModel.create({
      shopId: shopB._id,
      email: 'repeat@example.com',
      role: 'CASHIER',
      tokenHash: tOtherShop.tokenHash,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: owner._id,
    });
    expect(otherShopInv.status).toBe('PENDING');

    // After marking first REVOKED -> new PENDING invite allowed
    await StaffInvitationModel.updateOne(
      { _id: first._id },
      { $set: { status: 'REVOKED', revokedBy: owner._id, revokedAt: new Date() } },
    );
    const t3 = generateStaffInvitationToken();
    const second = await StaffInvitationModel.create({
      shopId: shopA._id,
      email: 'repeat@example.com',
      role: 'MANAGER',
      tokenHash: t3.tokenHash,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: owner._id,
    });

    // After marking second EXPIRED -> new PENDING invite allowed
    await StaffInvitationModel.updateOne({ _id: second._id }, { $set: { status: 'EXPIRED' } });
    const t4 = generateStaffInvitationToken();
    const third = await StaffInvitationModel.create({
      shopId: shopA._id,
      email: 'repeat@example.com',
      role: 'CASHIER',
      tokenHash: t4.tokenHash,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: owner._id,
    });

    // After marking third ACCEPTED -> historical record retained and new invite allowed
    await StaffInvitationModel.updateOne(
      { _id: third._id },
      { $set: { status: 'ACCEPTED', acceptedBy: invitee._id, acceptedAt: new Date() } },
    );
    const t5 = generateStaffInvitationToken();
    const fourth = await StaffInvitationModel.create({
      shopId: shopA._id,
      email: 'repeat@example.com',
      role: 'CASHIER',
      tokenHash: t5.tokenHash,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: owner._id,
    });
    expect(fourth.status).toBe('PENDING');

    // Confirm NO TTL indexes exist on staffInvitations
    const indexes = await mongoose.connection.collection('staffInvitations').indexes();
    expect(indexes.some((idx) => 'expireAfterSeconds' in idx)).toBe(false);
  });
});

describe('Phase 21B — Append-only AuditLog foundation', () => {
  it('persists shop-scoped audit entries, validates action enums, and rejects sensitive metadata keys', async () => {
    const { owner, shopA, shopB } = await seedActorsAndShops();
    const targetId = new mongoose.Types.ObjectId();

    expect(auditActionSchema.safeParse('STAFF_INVITATION_CREATED').success).toBe(true);
    expect(auditActionSchema.safeParse('STAFF_ROLE_CHANGED').success).toBe(true);
    expect(auditActionSchema.safeParse('ARBITRARY_ACTION').success).toBe(false);

    const entry = await AuditLogModel.create({
      shopId: shopA._id,
      actorUserId: owner._id,
      action: 'STAFF_ROLE_CHANGED',
      targetType: 'SHOP_MEMBERSHIP',
      targetId,
      metadata: { previousRole: 'CASHIER', newRole: 'MANAGER' },
      requestId: 'req_test_21b',
    });
    expect(entry.shopId.toString()).toBe(shopA._id.toString());

    // Invalid action rejected
    await expect(
      AuditLogModel.create({
        shopId: shopA._id,
        actorUserId: owner._id,
        action: 'UNKNOWN_EVENT',
        targetType: 'SHOP_MEMBERSHIP',
        targetId,
      }),
    ).rejects.toThrow();

    // Sensitive metadata keys rejected recursively
    for (const badMeta of [
      { rawToken: 'abc' },
      { tokenHash: 'deadbeef' },
      { password: 'secret' },
      { nested: { refreshCookie: 'xyz' } },
      { otpCode: '123456' },
      { authorization: 'Bearer xxx' },
    ]) {
      await expect(
        AuditLogModel.create({
          shopId: shopA._id,
          actorUserId: owner._id,
          action: 'STAFF_INVITATION_CREATED',
          targetType: 'STAFF_INVITATION',
          targetId,
          metadata: badMeta,
        }),
      ).rejects.toThrow(/sensitive/i);
    }

    // Tenant-scoped read returns only Shop A logs
    const shopALogs = await AuditLogModel.find({ shopId: shopA._id }).lean();
    const shopBLogs = await AuditLogModel.find({ shopId: shopB._id }).lean();
    expect(shopALogs).toHaveLength(1);
    expect(shopBLogs).toHaveLength(0);

    // Confirm NO TTL indexes exist on auditLogs
    const indexes = await mongoose.connection.collection('auditLogs').indexes();
    expect(indexes.some((idx) => 'expireAfterSeconds' in idx)).toBe(false);
  });

  it('blocks save-mutation, update, replace, delete, and bulkWrite mutations on AuditLog', async () => {
    const { owner, shopA } = await seedActorsAndShops();
    const entry = await AuditLogModel.create({
      shopId: shopA._id,
      actorUserId: owner._id,
      action: 'STAFF_ACCESS_REVOKED',
      targetType: 'SHOP_MEMBERSHIP',
      targetId: new mongoose.Types.ObjectId(),
      metadata: { reason: 'End of contract' },
    });

    entry.requestId = 'tampered';
    await expect(entry.save()).rejects.toThrow(/append-only/i);
    await expect(
      AuditLogModel.updateOne({ _id: entry._id }, { $set: { requestId: 'x' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      AuditLogModel.updateMany({ shopId: shopA._id }, { $set: { requestId: 'x' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      AuditLogModel.findOneAndUpdate({ _id: entry._id }, { $set: { requestId: 'x' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(AuditLogModel.replaceOne({ _id: entry._id }, { requestId: 'x' })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      AuditLogModel.findOneAndReplace({ _id: entry._id }, { requestId: 'x' }),
    ).rejects.toThrow(/append-only/i);
    await expect(AuditLogModel.deleteOne({ _id: entry._id })).rejects.toThrow(/append-only/i);
    await expect(AuditLogModel.deleteMany({ shopId: shopA._id })).rejects.toThrow(/append-only/i);
    await expect(AuditLogModel.findOneAndDelete({ _id: entry._id })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      AuditLogModel.bulkWrite([
        { updateOne: { filter: { _id: entry._id }, update: { $set: { requestId: 'x' } } } },
      ]),
    ).rejects.toThrow(/bulkWrite mutation is forbidden/i);
  });
});
