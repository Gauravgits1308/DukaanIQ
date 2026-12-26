import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let mongoServer: MongoMemoryServer;
let app: ReturnType<(typeof import('../src/app.js'))['createApp']>;
let UserModel: (typeof import('../src/modules/users/user.model.js'))['UserModel'];
let ShopMembershipModel: (typeof import('../src/modules/shops/shopMembership.model.js'))['ShopMembershipModel'];
let AuthSessionModel: (typeof import('../src/modules/auth/authSession.model.js'))['AuthSessionModel'];

const sampleShopPayload = {
  name: 'Sharma General Store',
  shopType: 'KIRANA_GENERAL',
  businessCategory: 'GROCERIES_STAPLES',
  contactPhone: '9876543210',
  contactEmail: 'sharma@example.com',
  address: 'Shop 4, Laxmi Market, Kothrud',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411038',
  gstin: '27AABCU9603R1ZM',
  billingPreference: 'THERMAL_WHATSAPP',
  taxConfig: 'GST_REGULAR',
  openingHours: '07:00 AM - 10:00 PM',
  weeklySchedule: 'Open all 7 days',
};

function extractRefreshCookie(setCookieHeader: string[] | undefined): string {
  const cookie = (setCookieHeader ?? []).find((c) => c.startsWith('dukaaniq_rt='));
  if (!cookie) throw new Error('Missing dukaaniq_rt cookie');
  return cookie.split(';')[0] ?? '';
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'test-secret-key-with-at-least-32-characters-12345';
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());

  const [{ createApp }, userMod, membershipMod, sessionMod] = await Promise.all([
    import('../src/app.js'),
    import('../src/modules/users/user.model.js'),
    import('../src/modules/shops/shopMembership.model.js'),
    import('../src/modules/auth/authSession.model.js'),
  ]);
  app = createApp();
  UserModel = userMod.UserModel;
  ShopMembershipModel = membershipMod.ShopMembershipModel;
  AuthSessionModel = sessionMod.AuthSessionModel;
});

beforeEach(async () => {
  await Promise.all([
    mongoose.connection.collection('users').deleteMany({}),
    mongoose.connection.collection('shops').deleteMany({}),
    mongoose.connection.collection('shopMemberships').deleteMany({}),
    mongoose.connection.collection('authSessions').deleteMany({}),
    mongoose.connection.collection('passwordResetTokens').deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

async function registerHelper(
  overrides?: Partial<{ name: string; email: string; phone: string; password: string }>,
) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: overrides?.name ?? 'Rajesh Sharma',
      email: overrides?.email ?? 'rajesh@example.com',
      phone: overrides?.phone ?? '9876543210',
      password: overrides?.password ?? 'SecurePass123',
      acceptTerms: true,
    });
  return res;
}

describe('Authentication lifecycle', () => {
  it('registers a user, hides passwordHash, and sets an HttpOnly refresh cookie', async () => {
    const res = await registerHelper();
    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.email).toBe('rajesh@example.com');
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.memberships).toEqual([]);
    expect(res.body.verificationDeliveryConfigured).toBe(false);

    const setCookie = res.headers['set-cookie'] as string[] | undefined;
    const rtCookie = (setCookie ?? []).find((c) => c.startsWith('dukaaniq_rt='));
    expect(rtCookie).toContain('HttpOnly');
    expect(rtCookie).toContain('SameSite=Lax');
  });

  it('rejects duplicate email registration with 409', async () => {
    await registerHelper();
    const dup = await registerHelper({ phone: '9876543211' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('logs in with valid credentials and returns generic 401 for invalid credentials', async () => {
    await registerHelper();

    const ok = await request(app).post('/api/v1/auth/login').send({
      email: 'rajesh@example.com',
      password: 'SecurePass123',
      rememberMe: false,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();

    const badPass = await request(app).post('/api/v1/auth/login').send({
      email: 'rajesh@example.com',
      password: 'WrongPassword1',
    });
    const unknownEmail = await request(app).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'WrongPassword1',
    });
    expect(badPass.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(badPass.body.error.message).toBe(unknownEmail.body.error.message);
  });

  it('blocks suspended account login with 403', async () => {
    await registerHelper();
    await UserModel.updateOne(
      { email: 'rajesh@example.com' },
      { $set: { accountStatus: 'SUSPENDED' } },
    );

    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'rajesh@example.com',
      password: 'SecurePass123',
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('revokes session on logout and rejects subsequent /me calls', async () => {
    const reg = await registerHelper();
    const accessToken = reg.body.accessToken as string;
    const cookie = extractRefreshCookie(reg.headers['set-cookie'] as string[] | undefined);

    const logout = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(logout.status).toBe(200);

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe('SESSION_REVOKED');
  });

  it('rotates refresh tokens and revokes the entire token family on replay', async () => {
    const reg = await registerHelper();
    const oldCookie = extractRefreshCookie(reg.headers['set-cookie'] as string[] | undefined);

    const rotated = await request(app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(rotated.status).toBe(200);
    const newCookie = extractRefreshCookie(rotated.headers['set-cookie'] as string[] | undefined);
    expect(newCookie).not.toBe(oldCookie);

    // Replay the already-rotated old token -> triggers family revocation
    const replay = await request(app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('SESSION_REVOKED');

    // Now even the newer rotated token in the same family must be rejected
    const afterReplay = await request(app).post('/api/v1/auth/refresh').set('Cookie', newCookie);
    expect(afterReplay.status).toBe(401);
    expect(afterReplay.body.error.code).toBe('SESSION_REVOKED');
  });

  it('rejects expired sessions', async () => {
    const reg = await registerHelper();
    const accessToken = reg.body.accessToken as string;
    const cookie = extractRefreshCookie(reg.headers['set-cookie'] as string[] | undefined);

    await AuthSessionModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 60_000) } });

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe('SESSION_EXPIRED');

    const refresh = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(refresh.status).toBe(401);
    expect(refresh.body.error.code).toBe('SESSION_EXPIRED');
  });
});

describe('Shops, multi-tenancy, and RBAC', () => {
  it('creates a shop atomically with SHOP_OWNER membership and supports multiple shops per user', async () => {
    const owner = await registerHelper();
    const token = owner.body.accessToken as string;

    const shop1 = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', `Bearer ${token}`)
      .send(sampleShopPayload);
    expect(shop1.status).toBe(201);
    expect(shop1.body.membership.role).toBe('SHOP_OWNER');
    expect(shop1.body.shop.currency).toBe('INR');

    const shop2 = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...sampleShopPayload, name: 'Verma Supermart', city: 'Nashik' });
    expect(shop2.status).toBe(201);

    const list = await request(app).get('/api/v1/shops').set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.shops).toHaveLength(2);

    // Update onboarding status to INCOMPLETE and back to COMPLETED
    const incomplete = await request(app)
      .patch(`/api/v1/shops/${shop1.body.shop.id}/onboarding`)
      .set('Authorization', `Bearer ${token}`)
      .send({ onboardingStatus: 'INCOMPLETE' });
    expect(incomplete.status).toBe(200);
    expect(incomplete.body.shop.onboardingStatus).toBe('INCOMPLETE');
  });

  it('prevents cross-tenant access and rejects manipulated shopIds', async () => {
    const userA = await registerHelper({ email: 'a@example.com', phone: '9876543210' });
    const userB = await registerHelper({ email: 'b@example.com', phone: '9876543211' });
    const tokenA = userA.body.accessToken as string;
    const tokenB = userB.body.accessToken as string;

    const shopA = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', `Bearer ${tokenA}`)
      .send(sampleShopPayload);

    // User B tries to read Shop A
    const crossRead = await request(app)
      .get(`/api/v1/shops/${shopA.body.shop.id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(crossRead.status).toBe(403);
    expect(crossRead.body.error.code).toBe('MEMBERSHIP_REQUIRED');

    // Invalid manipulated shopId
    const invalid = await request(app)
      .get('/api/v1/shops/not-a-valid-id')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(invalid.status).toBe(404);
    expect(invalid.body.error.code).toBe('SHOP_NOT_FOUND');

    // Access denied immediately after membership revocation
    await ShopMembershipModel.updateOne(
      { userId: userA.body.user.id, shopId: shopA.body.shop.id },
      { $set: { status: 'REVOKED' } },
    );
    const revokedAccess = await request(app)
      .get(`/api/v1/shops/${shopA.body.shop.id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(revokedAccess.status).toBe(403);
    expect(revokedAccess.body.error.code).toBe('MEMBERSHIP_REQUIRED');
  });

  it('enforces SHOP_OWNER, MANAGER, and CASHIER permissions strictly server-side', async () => {
    const owner = await registerHelper({ email: 'owner@example.com', phone: '9876543210' });
    const manager = await registerHelper({ email: 'manager@example.com', phone: '9876543211' });
    const cashier = await registerHelper({ email: 'cashier@example.com', phone: '9876543212' });

    const shopRes = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', `Bearer ${owner.body.accessToken}`)
      .send(sampleShopPayload);
    const shopId = shopRes.body.shop.id as string;

    await ShopMembershipModel.create([
      { userId: manager.body.user.id, shopId, role: 'MANAGER', status: 'ACTIVE' },
      { userId: cashier.body.user.id, shopId, role: 'CASHIER', status: 'ACTIVE' },
    ]);

    // Owner: all three allowed
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/staff-manage`)
          .set('Authorization', `Bearer ${owner.body.accessToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/reports`)
          .set('Authorization', `Bearer ${owner.body.accessToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/pos-sell`)
          .set('Authorization', `Bearer ${owner.body.accessToken}`)
      ).status,
    ).toBe(200);

    // Manager: reports & pos allowed, staff.manage denied
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/reports`)
          .set('Authorization', `Bearer ${manager.body.accessToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/pos-sell`)
          .set('Authorization', `Bearer ${manager.body.accessToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/staff-manage`)
          .set('Authorization', `Bearer ${manager.body.accessToken}`)
      ).status,
    ).toBe(403);

    // Cashier: pos allowed, reports & staff.manage denied
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/pos-sell`)
          .set('Authorization', `Bearer ${cashier.body.accessToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/reports`)
          .set('Authorization', `Bearer ${cashier.body.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/permissions/staff-manage`)
          .set('Authorization', `Bearer ${cashier.body.accessToken}`)
      ).status,
    ).toBe(403);
  });

  it('ignores client-supplied ownerUserId and role escalation fields on shop creation', async () => {
    const userA = await registerHelper({ email: 'legit@example.com', phone: '9876543210' });
    const fakeOwnerId = new mongoose.Types.ObjectId().toString();

    const res = await request(app)
      .post('/api/v1/shops')
      .set('Authorization', `Bearer ${userA.body.accessToken}`)
      .send({
        ...sampleShopPayload,
        ownerUserId: fakeOwnerId,
        role: 'CASHIER',
      });

    expect(res.status).toBe(201);
    expect(res.body.shop.ownerUserId).toBe(userA.body.user.id);
    expect(res.body.membership.role).toBe('SHOP_OWNER');
    expect(res.body.membership.userId).toBe(userA.body.user.id);
  });

  it('rolls back shop creation cleanly if owner membership creation fails', async () => {
    const owner = await registerHelper({ email: 'rollback@example.com', phone: '9876543210' });
    const { vi } = await import('vitest');
    const createSpy = vi
      .spyOn(ShopMembershipModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated membership insert failure'));

    try {
      const res = await request(app)
        .post('/api/v1/shops')
        .set('Authorization', `Bearer ${owner.body.accessToken}`)
        .send(sampleShopPayload);
      expect(res.status).toBe(500);

      const shopCount = await mongoose.connection.collection('shops').countDocuments({});
      const membershipCount = await mongoose.connection
        .collection('shopMemberships')
        .countDocuments({});
      expect(shopCount).toBe(0);
      expect(membershipCount).toBe(0);
    } finally {
      createSpy.mockRestore();
    }
  });
});

describe('Password reset & concurrent refresh hardening', () => {
  it('enforces single-use password reset token and revokes active sessions', async () => {
    const reg = await registerHelper({ email: 'reset@example.com', phone: '9876543210' });
    const oldAccess = reg.body.accessToken as string;

    const forgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'reset@example.com' });
    expect(forgot.status).toBe(200);
    expect(forgot.body.emailDeliveryConfigured).toBe(false);

    // Seed a known hashed reset token (simulating out-of-band delivery)
    const { PasswordResetTokenModel } =
      await import('../src/modules/auth/passwordResetToken.model.js');
    const { hashOpaqueToken } = await import('../src/shared/security/tokens.js');
    const rawToken = 'reset_token_value_1234567890_abcdef';
    await PasswordResetTokenModel.create({
      userId: reg.body.user.id,
      tokenHash: hashOpaqueToken(rawToken),
      expiresAt: new Date(Date.now() + 10 * 60_000),
      usedAt: null,
    });

    const resetOk = await request(app).post('/api/v1/auth/reset-password').send({
      token: rawToken,
      newPassword: 'NewStrongPassword9',
    });
    expect(resetOk.status).toBe(200);

    // Reusing the same reset token must fail
    const resetReuse = await request(app).post('/api/v1/auth/reset-password').send({
      token: rawToken,
      newPassword: 'AnotherPassword9',
    });
    expect(resetReuse.status).toBe(400);
    expect(resetReuse.body.error.code).toBe('INVALID_TOKEN');

    // Old session must be revoked
    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccess}`);
    expect(me.status).toBe(401);

    // Old password rejected; new password accepted
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'reset@example.com', password: 'SecurePass123' })
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'reset@example.com', password: 'NewStrongPassword9' })
      ).status,
    ).toBe(200);
  });

  it('prevents double-minting under concurrent refresh requests with the same cookie', async () => {
    const reg = await registerHelper({ email: 'concurrent@example.com', phone: '9876543210' });
    const cookie = extractRefreshCookie(reg.headers['set-cookie'] as string[] | undefined);

    const [r1, r2] = await Promise.all([
      request(app).post('/api/v1/auth/refresh').set('Cookie', cookie),
      request(app).post('/api/v1/auth/refresh').set('Cookie', cookie),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 401]);
  });
});
