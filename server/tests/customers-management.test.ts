import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthSessionModel } from '../src/modules/auth/authSession.model.js';
import { CustomerModel } from '../src/modules/customers/customer.model.js';
import { CustomerCounterModel } from '../src/modules/customers/customerCounter.model.js';
import { CustomerCreditLimitEventModel } from '../src/modules/customers/customerCreditLimitEvent.model.js';
import { CustomerLedgerEntryModel } from '../src/modules/customers/customerLedgerEntry.model.js';
import { CustomerPaymentModel } from '../src/modules/customers/customerPayment.model.js';
import { CustomerReceivableModel } from '../src/modules/customers/customerReceivable.model.js';
import { ensureShopCreditPolicy } from '../src/modules/customers/customers.service.js';
import { lockCustomerInSession } from '../src/modules/customers/integrity.js';
import { ShopCreditPolicyModel } from '../src/modules/customers/shopCreditPolicy.model.js';
import { runInStrictTransaction } from '../src/modules/inventory/inventory.service.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;

interface SeededShop {
  ownerToken: string;
  ownerUserId: string;
  managerToken: string;
  managerUserId: string;
  cashierToken: string;
  cashierUserId: string;
  shopId: string;
}

async function registerUser(email: string, name: string, phone: string) {
  const res = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    phone,
    password: 'Password@123',
    acceptTerms: true,
  });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken as string,
    userId: res.body.user.id as string,
  };
}

async function seedShop(prefix: 'a' | 'b'): Promise<SeededShop> {
  const num = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `c19-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `98330000${num}1`,
  );
  const manager = await registerUser(
    `c19-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `98330000${num}2`,
  );
  const cashier = await registerUser(
    `c19-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `98330000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Khata Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `98330001${num}1`,
      address: '45 Station Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      taxConfig: 'GST_REGULAR',
    });
  expect(shopRes.status).toBe(201);
  const shopId = shopRes.body.shop.id as string;

  await ShopMembershipModel.create([
    {
      userId: new mongoose.Types.ObjectId(manager.userId),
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
    ownerToken: owner.token,
    ownerUserId: owner.userId,
    managerToken: manager.token,
    managerUserId: manager.userId,
    cashierToken: cashier.token,
    cashierUserId: cashier.userId,
    shopId,
  };
}

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET = 'customers-19c1-integration-test-secret-32-chars';
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    UserModel.init(),
    AuthSessionModel.init(),
    ShopModel.init(),
    ShopMembershipModel.init(),
    CustomerModel.init(),
    CustomerCounterModel.init(),
    CustomerCreditLimitEventModel.init(),
    ShopCreditPolicyModel.init(),
    CustomerReceivableModel.init(),
    CustomerPaymentModel.init(),
    CustomerLedgerEntryModel.init(),
  ]);
});

beforeEach(async () => {
  await Promise.all([
    mongoose.connection.collection('users').deleteMany({}),
    mongoose.connection.collection('authSessions').deleteMany({}),
    mongoose.connection.collection('shops').deleteMany({}),
    mongoose.connection.collection('shopMemberships').deleteMany({}),
    mongoose.connection.collection('customers').deleteMany({}),
    mongoose.connection.collection('customerCounters').deleteMany({}),
    mongoose.connection.collection('customerCreditLimitEvents').deleteMany({}),
    mongoose.connection.collection('shopCreditPolicies').deleteMany({}),
    mongoose.connection.collection('customerReceivables').deleteMany({}),
    mongoose.connection.collection('customerPayments').deleteMany({}),
    mongoose.connection.collection('customerLedgerEntries').deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Phase 19C.1 — Customer Management, Policy, Credit Limits & Archival', () => {
  it('supports atomic customer numbering, duplicate GSTIN 409, duplicate-phone warning, and cross-shop isolation', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    // Missing auth & non-member access denied
    const unauthRes = await request(app).get(`/api/v1/shops/${shopA.shopId}/customers`);
    expect(unauthRes.status).toBe(401);

    const nonMemberRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`);
    expect(nonMemberRes.status).toBe(403);
    expect(nonMemberRes.body.error.code).toBe('MEMBERSHIP_REQUIRED');

    // Concurrent creation generates unique sequential customer codes
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`)
        .send({
          name: 'Ramesh Patel',
          phone: '9823011402',
          gstin: '27aabcp8120m1z9',
          segment: 'WHOLESALE',
          address: { city: 'Pune', state: 'Maharashtra', pincode: '411038' },
        }),
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers`)
        .set('Authorization', `Bearer ${shopA.managerToken}`)
        .send({
          name: 'Sunita Patel',
          phone: '9823011402',
          segment: 'REGULAR',
        }),
    ]);

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    const codes = [r1.body.customer.customerCode, r2.body.customer.customerCode].sort();
    expect(codes).toEqual(['CUST-00001', 'CUST-00002']);
    // GSTIN normalized to uppercase
    expect(r1.body.customer.gstin).toBe('27AABCP8120M1Z9');
    // Null credit limit NEVER treated as unlimited
    expect(r1.body.customer.creditLimitMinor).toBeNull();
    expect(r1.body.customer.availableCreditMinor).toBe(0);

    // Duplicate GSTIN in same shop rejected with 409
    const dupGstin = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        name: 'Duplicate GSTIN Buyer',
        phone: '9823011499',
        gstin: '27AABCP8120M1Z9',
      });
    expect(dupGstin.status).toBe(409);
    expect(dupGstin.body.error.code).toBe('DUPLICATE_GSTIN');

    // Duplicate phone returns warning (non-blocking 201)
    const dupPhone = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ name: 'Family Member', phone: '9823011402' });
    expect(dupPhone.status).toBe(201);
    expect(dupPhone.body.duplicatePhoneMatches).toHaveLength(2);

    // Same GSTIN allowed in Shop B
    const otherShopGstin = await request(app)
      .post(`/api/v1/shops/${shopB.shopId}/customers`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`)
      .send({
        name: 'Shop B Ramesh',
        phone: '9823011402',
        gstin: '27AABCP8120M1Z9',
      });
    expect(otherShopGstin.status).toBe(201);

    // Cross-shop access returns non-leaking 404
    const custAId = r1.body.customer.id as string;
    for (const [method, path] of [
      ['get', `/api/v1/shops/${shopB.shopId}/customers/${custAId}`],
      ['get', `/api/v1/shops/${shopB.shopId}/customers/${custAId}/summary`],
      ['get', `/api/v1/shops/${shopB.shopId}/customers/${custAId}/credit-settings`],
      ['patch', `/api/v1/shops/${shopB.shopId}/customers/${custAId}`],
      ['patch', `/api/v1/shops/${shopB.shopId}/customers/${custAId}/credit-limit`],
      ['post', `/api/v1/shops/${shopB.shopId}/customers/${custAId}/archive`],
    ] as const) {
      const agent = request(app);
      const reqBuilder = (
        method === 'get'
          ? agent.get(path)
          : method === 'patch'
            ? agent.patch(path)
            : agent.post(path)
      ).set('Authorization', `Bearer ${shopB.ownerToken}`);
      const res =
        method === 'patch'
          ? await reqBuilder.send(
              path.endsWith('/credit-limit')
                ? { creditLimitMinor: 1000, reason: 'Cross-shop test' }
                : { name: 'Hack' },
            )
          : await reqBuilder;
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }

    // List pagination, search & segment filter
    const listRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/customers?search=27AABCP&limit=10&page=1`)
      .set('Authorization', `Bearer ${shopA.cashierToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.total).toBe(1);
    expect(listRes.body.items[0].name).toBe('Ramesh Patel');

    const pagedRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/customers?limit=2&page=2`)
      .set('Authorization', `Bearer ${shopA.cashierToken}`);
    expect(pagedRes.status).toBe(200);
    expect(pagedRes.body.total).toBe(3);
    expect(pagedRes.body.items).toHaveLength(1);
    expect(pagedRes.body.totalPages).toBe(2);
  });

  it('enforces Owner-only policy, Owner/Manager credit limits, Cashier denials, and opening Jama guard', async () => {
    const shop = await seedShop('a');

    // Default policy auto-initialized with exact approved defaults
    const getPolicy = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.cashierToken}`);
    expect(getPolicy.status).toBe(200);
    expect(getPolicy.body.policy).toMatchObject({
      creditEnabledByDefault: false,
      defaultCreditLimitMinor: null,
      defaultCreditPeriodDays: 15,
      overdueGraceDays: 0,
      overdueAction: 'BLOCK',
      limitExceededAction: 'REQUIRE_OVERRIDE',
      allowStandaloneManualUdhaar: false,
    });

    // Manager & Cashier DENIED from updating shop credit policy
    const mgrPolicy = await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({ defaultCreditPeriodDays: 30 });
    expect(mgrPolicy.status).toBe(403);

    const cashPolicy = await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({ allowStandaloneManualUdhaar: true });
    expect(cashPolicy.status).toBe(403);

    // Owner updates shop credit policy
    const ownerPolicy = await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ defaultCreditPeriodDays: 21, overdueGraceDays: 3 });
    expect(ownerPolicy.status).toBe(200);
    expect(ownerPolicy.body.policy.defaultCreditPeriodDays).toBe(21);
    expect(ownerPolicy.body.policy.overdueGraceDays).toBe(3);

    // Manager blocked from Owner-only opening Jama advance
    const mgrJama = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        name: 'Jama Test',
        phone: '9823011488',
        openingBalanceMinor: 50_000,
        openingBalanceDirection: 'CREDIT_RECEIVABLE',
        openingBalanceReason: 'Attempting manager opening advance',
      });
    expect(mgrJama.status).toBe(403);
    expect(mgrJama.body.error.code).toBe('INSUFFICIENT_PERMISSION');

    // Owner negative opening Jama enabled in Checkpoint 19C.3 (creates OPENING_ADVANCE payment + negative ledger entry)
    const ownerJama = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        name: 'Jama Owner Test',
        phone: '9823011487',
        openingBalanceMinor: 50_000,
        openingBalanceDirection: 'CREDIT_RECEIVABLE',
        openingBalanceReason: 'Paper khata advance balance',
      });
    expect(ownerJama.status).toBe(201);
    expect(ownerJama.body.customer.unallocatedAdvanceMinor).toBe(50_000);
    expect(ownerJama.body.customer.netBalanceMinor).toBe(-50_000);

    // Create customer & test Cashier vs Manager/Owner update and credit-limit permissions
    const created = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'Amit Verma', phone: '9823011477' });
    expect(created.status).toBe(201);
    const custId = created.body.customer.id as string;

    // Cashier denied update & credit-limit read/write
    expect(
      (
        await request(app)
          .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}`)
          .set('Authorization', `Bearer ${shop.cashierToken}`)
          .send({ name: 'Blocked Edit' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-settings`)
          .set('Authorization', `Bearer ${shop.cashierToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-limit`)
          .set('Authorization', `Bearer ${shop.cashierToken}`)
          .send({ creditEnabled: true, creditLimitMinor: 100_000, reason: 'Unauthorized' })
      ).status,
    ).toBe(403);

    // Summary explicitly reports null credit limit as 0 available (NOT unlimited)
    const summaryBefore = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/summary`)
      .set('Authorization', `Bearer ${shop.cashierToken}`);
    expect(summaryBefore.status).toBe(200);
    expect(summaryBefore.body.summary.credit.effectiveCreditLimitMinor).toBeNull();
    expect(summaryBefore.body.summary.credit.availableCreditMinor).toBe(0);
    expect(summaryBefore.body.summary.credit.canExtendCreditWithoutOverride).toBe(false);

    // Manager CAN view & configure customer credit limit and period
    const mgrLimit = await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-limit`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        creditEnabled: true,
        creditLimitMinor: 800_000,
        creditPeriodDays: 30,
        reason: 'Verified regular monthly buyer',
      });
    expect(mgrLimit.status).toBe(200);
    expect(mgrLimit.body.customer.creditEnabled).toBe(true);
    expect(mgrLimit.body.customer.creditLimitMinor).toBe(800_000);
    expect(mgrLimit.body.customer.creditPeriodDays).toBe(30);
    expect(mgrLimit.body.eligibility.availableCreditMinor).toBe(800_000);
    expect(mgrLimit.body.eligibility.canExtendCreditWithoutOverride).toBe(true);

    const mgrSettings = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-settings`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(mgrSettings.status).toBe(200);
    expect(mgrSettings.body.settings.effectiveCreditLimitMinor).toBe(800_000);
    expect(mgrSettings.body.settings.effectiveCreditPeriodDays).toBe(30);

    // Spoofed shopId / customerCode in update body are ignored
    const spoofed = await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        name: 'Amit K Verma',
        shopId: new mongoose.Types.ObjectId().toString(),
        customerCode: 'CUST-99999',
      });
    expect(spoofed.status).toBe(200);
    expect(spoofed.body.customer.name).toBe('Amit K Verma');
    expect(spoofed.body.customer.shopId).toBe(shop.shopId);
    expect(spoofed.body.customer.customerCode).toBe(created.body.customer.customerCode);
    expect(spoofed.body.customer.customerCode).toBe('CUST-00002');
  });

  it('blocks archival on open receivable or unallocated advance, allows zero-balance archival, and serializes concurrent race', async () => {
    const shop = await seedShop('a');
    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);
    const ownerObjId = new mongoose.Types.ObjectId(shop.ownerUserId);

    const createOne = async (name: string, phone: string) => {
      const res = await request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ name, phone });
      expect(res.status).toBe(201);
      return res.body.customer.id as string;
    };

    const custWithDue = await createOne('Has Due', '9823011501');
    const custWithAdv = await createOne('Has Advance', '9823011502');
    const custZero = await createOne('Zero Balance', '9823011503');
    const custRace = await createOne('Race Customer', '9823011504');

    // Seed open receivable on custWithDue
    await CustomerReceivableModel.create({
      shopId: shopObjId,
      customerId: new mongoose.Types.ObjectId(custWithDue),
      receivableNumber: 'REC-2627-000001',
      sourceType: 'SALE',
      sourceDocId: new mongoose.Types.ObjectId(),
      issueDate: '2026-12-01',
      dueDate: '2026-12-16',
      principalMinor: 50_000,
      outstandingMinor: 50_000,
      idempotencyKey: 'arch-rec-001',
      requestHash: 'hash-arch-1',
      createdBy: ownerObjId,
    });

    // Seed unallocated advance on custWithAdv
    await CustomerPaymentModel.create({
      shopId: shopObjId,
      customerId: new mongoose.Types.ObjectId(custWithAdv),
      receiptNumber: 'RCP-2627-000001',
      paymentDate: '2026-12-05',
      method: 'CASH',
      verificationSource: 'CASH_COUNTER',
      status: 'RECORDED',
      amountMinor: 20_000,
      allocatedTotalMinor: 0,
      unallocatedAdvanceMinor: 20_000,
      idempotencyKey: 'arch-pay-001',
      requestHash: 'hash-arch-2',
      collectedBy: ownerObjId,
    });

    const archDue = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custWithDue}/archive`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(archDue.status).toBe(409);
    expect(archDue.body.error.code).toBe('CUSTOMER_HAS_OPEN_BALANCE');

    const archAdv = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custWithAdv}/archive`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(archAdv.status).toBe(409);
    expect(archAdv.body.error.code).toBe('CUSTOMER_HAS_OPEN_BALANCE');

    // Successful archival when balances are zero
    const archZero = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custZero}/archive`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(archZero.status).toBe(200);
    expect(archZero.body.customer.status).toBe('ARCHIVED');

    // Archived customer excluded from default list, visible with includeArchived=true
    const defaultList = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(defaultList.body.items.some((c: { id: string }) => c.id === custZero)).toBe(false);

    const incList = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers?includeArchived=true`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(incList.body.items.some((c: { id: string }) => c.id === custZero)).toBe(true);

    // Updating or re-archiving archived customer returns 409 CUSTOMER_ARCHIVED
    expect(
      (
        await request(app)
          .patch(`/api/v1/shops/${shop.shopId}/customers/${custZero}`)
          .set('Authorization', `Bearer ${shop.ownerToken}`)
          .send({ name: 'Should Fail' })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shop.shopId}/customers/${custZero}/archive`)
          .set('Authorization', `Bearer ${shop.ownerToken}`)
      ).status,
    ).toBe(409);

    // Concurrent archival vs credit receivable creation serialized via lockCustomerInSession
    const custRaceObjId = new mongoose.Types.ObjectId(custRace);
    await Promise.allSettled([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custRace}/archive`)
        .set('Authorization', `Bearer ${shop.ownerToken}`),
      runInStrictTransaction(async (session) => {
        const locked = await lockCustomerInSession({
          shopId: shopObjId,
          customerId: custRaceObjId,
          session,
        });
        if (locked.status === 'ARCHIVED') {
          throw new Error('CUSTOMER_ARCHIVED');
        }
        await CustomerReceivableModel.create(
          [
            {
              shopId: shopObjId,
              customerId: custRaceObjId,
              receivableNumber: 'REC-2627-000099',
              sourceType: 'SALE',
              sourceDocId: new mongoose.Types.ObjectId(),
              issueDate: '2026-12-10',
              dueDate: '2026-12-25',
              principalMinor: 10_000,
              outstandingMinor: 10_000,
              idempotencyKey: 'race-arch-rec-001',
              requestHash: 'hash-race-arch',
              createdBy: ownerObjId,
            },
          ],
          { session },
        );
      }),
    ]);

    // Invariant: NEVER archived AND holding a non-zero open receivable!
    const finalCustomer = await CustomerModel.findById(custRaceObjId).lean();
    const openRecCount = await CustomerReceivableModel.countDocuments({
      shopId: shopObjId,
      customerId: custRaceObjId,
      outstandingMinor: { $gt: 0 },
    });
    expect(!(finalCustomer?.status === 'ARCHIVED' && openRecCount > 0)).toBe(true);
    expect(finalCustomer?.creditGuardVersion).toBeGreaterThanOrEqual(1);
  });

  it('persists immutable CustomerCreditLimitEvent audit records atomically and rolls back on audit failure', async () => {
    const shop = await seedShop('a');
    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);

    const created = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'Audit Buyer', phone: '9823011601' });
    expect(created.status).toBe(201);
    const custId = created.body.customer.id as string;
    const custObjId = new mongoose.Types.ObjectId(custId);

    // First credit-limit update (Manager)
    const first = await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-limit`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        creditEnabled: true,
        creditLimitMinor: 500_000,
        creditPeriodDays: 21,
        reason: 'Approved after 3 months of cash purchases',
      });
    expect(first.status).toBe(200);

    // Second credit-limit update (Owner)
    const second = await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-limit`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        creditLimitMinor: 1_200_000,
        creditPeriodDays: 30,
        reason: 'Festival season bulk limit increase',
      });
    expect(second.status).toBe(200);

    const events = await CustomerCreditLimitEventModel.find({
      shopId: shopObjId,
      customerId: custObjId,
    })
      .sort({ createdAt: 1 })
      .lean();
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      previousLimitMinor: null,
      newLimitMinor: 500_000,
      previousCreditEnabled: false,
      newCreditEnabled: true,
      previousCreditPeriodDays: null,
      newCreditPeriodDays: 21,
      reason: 'Approved after 3 months of cash purchases',
    });
    expect(events[0]?.changedBy.toString()).toBe(shop.managerUserId);
    expect(events[0]?.createdAt).toBeInstanceOf(Date);

    expect(events[1]).toMatchObject({
      previousLimitMinor: 500_000,
      newLimitMinor: 1_200_000,
      previousCreditEnabled: true,
      newCreditEnabled: true,
      previousCreditPeriodDays: 21,
      newCreditPeriodDays: 30,
      reason: 'Festival season bulk limit increase',
    });
    expect(events[1]?.changedBy.toString()).toBe(shop.ownerUserId);

    // Append-only immutability on CustomerCreditLimitEvent
    const doc = await CustomerCreditLimitEventModel.findById(events[0]!._id);
    doc!.reason = 'tampered';
    await expect(doc!.save()).rejects.toThrow(/append-only/i);
    await expect(
      CustomerCreditLimitEventModel.updateOne(
        { _id: events[0]!._id },
        { $set: { reason: 'tampered' } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerCreditLimitEventModel.replaceOne({ _id: events[0]!._id }, { reason: 'x' }),
    ).rejects.toThrow(/append-only/i);
    await expect(CustomerCreditLimitEventModel.deleteOne({ _id: events[0]!._id })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      CustomerCreditLimitEventModel.bulkWrite([
        {
          updateOne: {
            filter: { _id: events[0]!._id },
            update: { $set: { reason: 'tampered' } },
          },
        },
      ]),
    ).rejects.toThrow(/immutable/i);

    // Atomic rollback: failed audit insert must revert Customer limit update!
    const spy = vi
      .spyOn(CustomerCreditLimitEventModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated audit write failure'));
    try {
      const failRes = await request(app)
        .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-limit`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ creditLimitMinor: 9_999_900, reason: 'Should roll back cleanly' });
      expect(failRes.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    const afterRollback = await CustomerModel.findById(custObjId).lean();
    expect(afterRollback?.creditLimitMinor).toBe(1_200_000);
    expect(
      await CustomerCreditLimitEventModel.countDocuments({
        shopId: shopObjId,
        customerId: custObjId,
      }),
    ).toBe(2);
  });

  it('handles concurrent first-time ShopCreditPolicy creation cleanly without aborting active transactions', async () => {
    const shop = await seedShop('a');
    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);
    const ownerObjId = new mongoose.Types.ObjectId(shop.ownerUserId);

    // Confirm zero policy exists before first access
    expect(await ShopCreditPolicyModel.countDocuments({ shopId: shopObjId })).toBe(0);

    // Concurrent GET /policy, PUT /policy, and POST /customers on fresh shop
    const [g1, g2, c1, p1] = await Promise.all([
      request(app)
        .get(`/api/v1/shops/${shop.shopId}/customers/policy`)
        .set('Authorization', `Bearer ${shop.cashierToken}`),
      request(app)
        .get(`/api/v1/shops/${shop.shopId}/customers/policy`)
        .set('Authorization', `Bearer ${shop.managerToken}`),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ name: 'First Policy Customer', phone: '9823011701' }),
      request(app)
        .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ defaultCreditPeriodDays: 25 }),
    ]);

    expect(g1.status).toBe(200);
    expect(g2.status).toBe(200);
    expect(c1.status).toBe(201);
    expect(p1.status).toBe(200);
    expect(p1.body.policy.defaultCreditPeriodDays).toBe(25);
    expect(await ShopCreditPolicyModel.countDocuments({ shopId: shopObjId })).toBe(1);

    // Immutability of shopId remains intact
    await expect(
      ShopCreditPolicyModel.updateOne(
        { shopId: shopObjId },
        { $set: { shopId: new mongoose.Types.ObjectId() } },
      ),
    ).rejects.toThrow(/immutable/i);

    // Verify ensureShopCreditPolicy inside an active transaction propagates E11000
    // instead of swallowing it and querying an aborted session.
    const spy = vi.spyOn(ShopCreditPolicyModel, 'findOne').mockReturnValueOnce({
      lean: async () => null,
    } as unknown as ReturnType<typeof ShopCreditPolicyModel.findOne>);
    const session = await mongoose.startSession();
    try {
      session.startTransaction();
      await expect(ensureShopCreditPolicy(shopObjId, ownerObjId, session)).rejects.toMatchObject({
        code: 11000,
      });
    } finally {
      if (session.inTransaction()) {
        await session.abortTransaction();
      }
      await session.endSession();
      spy.mockRestore();
    }
  });
});
