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
import { ShopCreditPolicyModel } from '../src/modules/customers/shopCreditPolicy.model.js';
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
    `r19c2-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `98440000${num}1`,
  );
  const manager = await registerUser(
    `r19c2-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `98440000${num}2`,
  );
  const cashier = await registerUser(
    `r19c2-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `98440000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Udhaar Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `98440001${num}1`,
      address: '88 Market Lane',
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
    shopId,
  };
}

async function assertReconciled(shopId: string, customerId: string) {
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const customerObjId = new mongoose.Types.ObjectId(customerId);
  const [ledger, recs, payments] = await Promise.all([
    CustomerLedgerEntryModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerReceivableModel.find({
      shopId: shopObjId,
      customerId: customerObjId,
      status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
    }).lean(),
    CustomerPaymentModel.find({
      shopId: shopObjId,
      customerId: customerObjId,
      status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
    }).lean(),
  ]);
  const ledgerSum = ledger.reduce((acc, e) => acc + e.signedAmountMinor, 0);
  const openRecSum = recs.reduce((acc, r) => acc + r.outstandingMinor, 0);
  const advSum = payments.reduce((acc, p) => acc + p.unallocatedAdvanceMinor, 0);
  expect(ledgerSum).toBe(openRecSum - advSum);
  return { ledgerSum, openRecSum, advSum, ledgerCount: ledger.length, recCount: recs.length };
}

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET = 'customers-19c2-integration-test-secret-32-chars';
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

describe('Phase 19C.2 — Opening Baaki, Receivables & Standalone Manual Udhaar', () => {
  it('posts positive opening Baaki atomically, validates reason, prevents duplicates, and reconciles ledger', async () => {
    const shop = await seedShop('a');

    // Missing opening-balance reason rejected
    const missingReason = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        name: 'No Reason Buyer',
        phone: '9844110001',
        openingBalanceMinor: 25_000,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
      });
    expect(missingReason.status).toBe(400);

    // Valid positive opening Baaki with idempotency key
    const createRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .set('Idempotency-Key', 'open-baaki-key-001')
      .send({
        name: 'Paper Khata Customer',
        phone: '9844110002',
        openingBalanceMinor: 150_000,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        openingBalanceReason: 'Migrated from paper khata book #3 page 14',
        openingDueDate: '2027-01-15',
      });
    expect(createRes.status).toBe(201);
    const custId = createRes.body.customer.id as string;
    expect(createRes.body.customer.openingBalanceMinor).toBe(150_000);
    expect(createRes.body.customer.grossOutstandingMinor).toBe(150_000);
    expect(createRes.body.customer.netBalanceMinor).toBe(150_000);

    // Identical idempotent retry replays 200 without duplicating customer/receivable/ledger
    const replayRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .set('Idempotency-Key', 'open-baaki-key-001')
      .send({
        name: 'Paper Khata Customer',
        phone: '9844110002',
        openingBalanceMinor: 150_000,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        openingBalanceReason: 'Migrated from paper khata book #3 page 14',
        openingDueDate: '2027-01-15',
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.header['idempotent-replayed']).toBe('true');
    expect(replayRes.body.customer.id).toBe(custId);

    // Changed payload with same key rejected with 409
    const reusedRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .set('Idempotency-Key', 'open-baaki-key-001')
      .send({
        name: 'Paper Khata Customer',
        phone: '9844110002',
        openingBalanceMinor: 175_000,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        openingBalanceReason: 'Changed amount',
      });
    expect(reusedRes.status).toBe(409);
    expect(reusedRes.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Receivable & ledger match exactly; duplicate direct OPENING_BALANCE blocked by DB unique index
    const rec = await assertReconciled(shop.shopId, custId);
    expect(rec.ledgerSum).toBe(150_000);
    expect(rec.recCount).toBe(1);
    expect(rec.ledgerCount).toBe(1);

    await expect(
      CustomerReceivableModel.create({
        shopId: new mongoose.Types.ObjectId(shop.shopId),
        customerId: new mongoose.Types.ObjectId(custId),
        receivableNumber: 'REC-2627-999001',
        sourceType: 'OPENING_BALANCE',
        sourceDocId: new mongoose.Types.ObjectId(custId),
        issueDate: '2026-12-29',
        dueDate: '2027-01-15',
        principalMinor: 1_000,
        outstandingMinor: 1_000,
        reason: 'Duplicate opening balance',
        idempotencyKey: 'dup-open-rec-001',
        requestHash: 'hash-dup',
        createdBy: new mongoose.Types.ObjectId(shop.ownerUserId),
      }),
    ).rejects.toThrow(/duplicate key/i);

    // Verify GET receivables respects RBAC (Cashier 403, Manager/Owner 200)
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/receivables`)
          .set('Authorization', `Bearer ${shop.cashierToken}`)
      ).status,
    ).toBe(403);
    const listRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/receivables`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(1);
    expect(listRes.body.items[0].sourceType).toBe('OPENING_BALANCE');
    expect(listRes.body.items[0].dueDate).toBe('2027-01-15');
  });

  it('enforces manual Udhaar policy gate, RBAC, null/zero limits, archived/ON_HOLD, gross exposure, and overdue grace', async () => {
    const shop = await seedShop('a');
    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);
    const ownerObjId = new mongoose.Types.ObjectId(shop.ownerUserId);

    const custRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'Ramesh Kirana', phone: '9844110010' });
    expect(custRes.status).toBe(201);
    const custId = custRes.body.customer.id as string;

    // 1. Policy disabled by default -> 403 MANUAL_UDHAAR_DISABLED
    const disabledRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 10_000,
        reason: 'Policy disabled check',
        idempotencyKey: 'udhaar-disabled-001',
      });
    expect(disabledRes.status).toBe(403);
    expect(disabledRes.body.error.code).toBe('MANUAL_UDHAAR_DISABLED');

    // 2. Owner enables standalone manual Udhaar + grace period = 2 days
    const enableRes = await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ allowStandaloneManualUdhaar: true, overdueGraceDays: 2 });
    expect(enableRes.status).toBe(200);

    // 3. Cashier always denied even when policy enabled
    const cashRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        amountMinor: 5_000,
        reason: 'Cashier attempt',
        idempotencyKey: 'udhaar-cashier-001',
      });
    expect(cashRes.status).toBe(403);

    // 4. creditEnabled: false -> 403 CREDIT_DISABLED
    const creditOffRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        amountMinor: 5_000,
        reason: 'Credit disabled check',
        idempotencyKey: 'udhaar-credit-off-001',
      });
    expect(creditOffRes.status).toBe(403);
    expect(creditOffRes.body.error.code).toBe('CREDIT_DISABLED');

    // 5. Enable credit with NULL limit -> 409 CREDIT_LIMIT_NOT_CONFIGURED (NOT unlimited!)
    await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-limit`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ creditEnabled: true, creditLimitMinor: null, reason: 'Enable with null limit' });
    const nullLimitRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 1,
        reason: 'Null limit block check',
        idempotencyKey: 'udhaar-null-lim-001',
      });
    expect(nullLimitRes.status).toBe(409);
    expect(nullLimitRes.body.error.code).toBe('CREDIT_LIMIT_NOT_CONFIGURED');

    // 6. Set limit = 0 -> 409 CREDIT_LIMIT_EXCEEDED
    await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-limit`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ creditLimitMinor: 0, reason: 'Zero limit test' });
    const zeroLimitRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 1,
        reason: 'Zero limit block check',
        idempotencyKey: 'udhaar-zero-lim-001',
      });
    expect(zeroLimitRes.status).toBe(409);
    expect(zeroLimitRes.body.error.code).toBe('CREDIT_LIMIT_EXCEEDED');

    // 7. Shop-level default credit limit fallback works when customer limit is null
    await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ defaultCreditLimitMinor: 10_000 });
    await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}/credit-limit`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ creditLimitMinor: null, reason: 'Fall back to shop default' });

    // Last-paisa boundary: charge 9,999 -> OK; charge 1 -> OK; charge 1 more -> 409!
    const u1 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        amountMinor: 9_999,
        reason: 'Monthly groceries credit',
        idempotencyKey: 'udhaar-lim-part1',
      });
    expect(u1.status).toBe(201);
    expect(u1.body.credit.availableCreditMinor).toBe(1);

    const u2 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 1,
        reason: 'Final paisa within limit',
        idempotencyKey: 'udhaar-lim-part2',
      });
    expect(u2.status).toBe(201);
    expect(u2.body.credit.availableCreditMinor).toBe(0);

    // Retrying final-paisa request with identical key MUST replay 200 (NOT falsely 409!)
    const u2Replay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 1,
        reason: 'Final paisa within limit',
        idempotencyKey: 'udhaar-lim-part2',
      });
    expect(u2Replay.status).toBe(200);
    expect(u2Replay.header['idempotent-replayed']).toBe('true');

    // Changed payload with same key -> 409 IDEMPOTENCY_KEY_REUSED
    const u2Changed = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 2,
        reason: 'Final paisa within limit',
        idempotencyKey: 'udhaar-lim-part2',
      });
    expect(u2Changed.status).toBe(409);
    expect(u2Changed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Even with a 5,000-paise (₹50) unallocated advance, gross exposure stays 10,000 paise (₹100) === limit -> BLOCKED!
    await CustomerPaymentModel.create({
      shopId: shopObjId,
      customerId: new mongoose.Types.ObjectId(custId),
      receiptNumber: 'RCP-2627-000001',
      paymentDate: '2026-12-29',
      method: 'CASH',
      verificationSource: 'CASH_COUNTER',
      status: 'RECORDED',
      amountMinor: 5_000,
      allocatedTotalMinor: 0,
      unallocatedAdvanceMinor: 5_000,
      idempotencyKey: 'seed-adv-gross-001',
      requestHash: 'h-adv',
      collectedBy: ownerObjId,
    });
    const overLimit = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 1,
        reason: 'Should fail despite advance',
        idempotencyKey: 'udhaar-over-gross-001',
      });
    expect(overLimit.status).toBe(409);
    expect(overLimit.body.error.code).toBe('CREDIT_LIMIT_EXCEEDED');

    // ON_HOLD customer blocked
    await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/customers/${custId}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ status: 'ON_HOLD' });
    const onHoldRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 1,
        reason: 'On hold check',
        idempotencyKey: 'udhaar-on-hold-001',
      });
    expect(onHoldRes.status).toBe(409);
    expect(onHoldRes.body.error.code).toBe('CREDIT_DISABLED');

    // Archived customer blocked
    const archCust = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'Archived Buyer', phone: '9844110019' });
    const archCustId = archCust.body.customer.id as string;
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${archCustId}/archive`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    const archUdhaar = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${archCustId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 100,
        reason: 'Archived check',
        idempotencyKey: 'udhaar-arch-001',
      });
    expect(archUdhaar.status).toBe(409);
    expect(archUdhaar.body.error.code).toBe('CUSTOMER_ARCHIVED');

    // Overdue & grace-period check on a fresh customer
    const ovCust = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        name: 'Overdue Buyer',
        phone: '9844110022',
        creditEnabled: true,
        creditLimitMinor: 50_000,
      });
    const ovCustId = ovCust.body.customer.id as string;
    const oldDate = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    const issueOld = new Date(Date.now() - 18 * 86_400_000).toISOString().slice(0, 10);
    await CustomerReceivableModel.create({
      shopId: shopObjId,
      customerId: new mongoose.Types.ObjectId(ovCustId),
      receivableNumber: 'REC-2627-888001',
      sourceType: 'MANUAL_UDHAAR',
      sourceDocId: null,
      issueDate: issueOld,
      dueDate: oldDate, // 3 days past due (> grace=2!)
      principalMinor: 5_000,
      outstandingMinor: 5_000,
      reason: 'Seed overdue',
      idempotencyKey: 'seed-overdue-001',
      requestHash: 'h-ov',
      createdBy: ownerObjId,
    });
    const ovBlocked = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${ovCustId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 100,
        reason: 'Overdue test',
        idempotencyKey: 'udhaar-ov-block-001',
      });
    expect(ovBlocked.status).toBe(409);
    expect(ovBlocked.body.error.code).toBe('CUSTOMER_OVERDUE_BLOCKED');

    // Increase grace period to 5 days -> now inside grace -> ALLOWED!
    await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ overdueGraceDays: 5 });
    const inGraceAllowed = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${ovCustId}/udhaar`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 100,
        reason: 'Within grace period',
        idempotencyKey: 'udhaar-ov-grace-ok',
      });
    expect(inGraceAllowed.status).toBe(201);
  });

  it('serializes concurrent manual Udhaar requests, enforces cross-shop/cross-customer isolation, and rolls back atomically on ledger failure', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    await request(app)
      .put(`/api/v1/shops/${shopA.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ allowStandaloneManualUdhaar: true });

    const c1Res = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        name: 'Concurrent Buyer',
        phone: '9844110030',
        creditEnabled: true,
        creditLimitMinor: 10_000,
      });
    const c2Res = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ name: 'Other Customer', phone: '9844110031' });
    const c1Id = c1Res.body.customer.id as string;
    const c2Id = c2Res.body.customer.id as string;

    // Two concurrent 6,000-paise (₹60) manual Udhaar calls against 10,000-paise (₹100) limit -> strictly ONE succeeds!
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/udhaar`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`)
        .send({
          amountMinor: 6_000,
          reason: 'Concurrent race 1',
          idempotencyKey: 'udhaar-race-1',
        }),
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/udhaar`)
        .set('Authorization', `Bearer ${shopA.managerToken}`)
        .send({
          amountMinor: 6_000,
          reason: 'Concurrent race 2',
          idempotencyKey: 'udhaar-race-2',
        }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    const winnerBody = r1.status === 201 ? r1.body : r2.body;
    const recId = winnerBody.receivable.id as string;
    expect((await assertReconciled(shopA.shopId, c1Id)).ledgerSum).toBe(6_000);

    // Cross-customer (same shop) & cross-shop ownership violations -> 404 NOT_FOUND
    const crossCust = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/customers/${c2Id}/receivables/${recId}`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`);
    expect(crossCust.status).toBe(404);

    const crossShopList = await request(app)
      .get(`/api/v1/shops/${shopB.shopId}/customers/${c1Id}/receivables`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`);
    expect(crossShopList.status).toBe(404);

    const crossShopUdhaar = await request(app)
      .post(`/api/v1/shops/${shopB.shopId}/customers/${c1Id}/udhaar`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`)
      .send({
        amountMinor: 100,
        reason: 'Cross shop attempt',
        idempotencyKey: 'udhaar-cross-shop-001',
      });
    // Shop B policy is disabled by default OR customer not found (never leaks Shop A data)
    expect([403, 404]).toContain(crossShopUdhaar.status);

    // Atomic rollback when CustomerLedgerEntryModel.create fails
    const before = await assertReconciled(shopA.shopId, c1Id);
    const spy = vi
      .spyOn(CustomerLedgerEntryModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated ledger insert failure'));
    try {
      const failRes = await request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/udhaar`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`)
        .send({
          amountMinor: 1_000,
          reason: 'Should roll back cleanly',
          idempotencyKey: 'udhaar-rollback-001',
        });
      expect(failRes.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    const after = await assertReconciled(shopA.shopId, c1Id);
    expect(after).toEqual(before);
  });
});
