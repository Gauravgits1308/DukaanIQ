import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthSessionModel } from '../src/modules/auth/authSession.model.js';
import { CustomerModel } from '../src/modules/customers/customer.model.js';
import { CustomerAdjustmentModel } from '../src/modules/customers/customerAdjustment.model.js';
import { CustomerAllocationEventModel } from '../src/modules/customers/customerAllocationEvent.model.js';
import { CustomerCounterModel } from '../src/modules/customers/customerCounter.model.js';
import { CustomerCreditLimitEventModel } from '../src/modules/customers/customerCreditLimitEvent.model.js';
import { CustomerLedgerEntryModel } from '../src/modules/customers/customerLedgerEntry.model.js';
import { CustomerPaymentModel } from '../src/modules/customers/customerPayment.model.js';
import { CustomerPaymentReversalEventModel } from '../src/modules/customers/customerPaymentReversalEvent.model.js';
import { CustomerReceivableModel } from '../src/modules/customers/customerReceivable.model.js';
import { createCustomerAdjustment } from '../src/modules/customers/customers-adjustments.service.js';
import { ShopCreditPolicyModel } from '../src/modules/customers/shopCreditPolicy.model.js';
import { PaymentModel } from '../src/modules/pos/payment.model.js';
import { RefundModel } from '../src/modules/pos/refund.model.js';
import { SaleModel } from '../src/modules/pos/sale.model.js';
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
    `c19c5-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `98770000${num}1`,
  );
  const manager = await registerUser(
    `c19c5-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `98770000${num}2`,
  );
  const cashier = await registerUser(
    `c19c5-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `98770000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Adjustment Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `98770001${num}1`,
      address: '21 Wholesale Road',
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

async function enableCreditAndManualUdhaar(
  shop: SeededShop,
  customerId: string,
  limitMinor = 500_000,
) {
  await request(app)
    .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
    .set('Authorization', `Bearer ${shop.ownerToken}`)
    .send({ allowStandaloneManualUdhaar: true });
  await request(app)
    .patch(`/api/v1/shops/${shop.shopId}/customers/${customerId}/credit-limit`)
    .set('Authorization', `Bearer ${shop.ownerToken}`)
    .send({ creditEnabled: true, creditLimitMinor: limitMinor, reason: 'Enable credit for tests' });
}

async function createCustomer(shop: SeededShop, name: string, phone: string): Promise<string> {
  const res = await request(app)
    .post(`/api/v1/shops/${shop.shopId}/customers`)
    .set('Authorization', `Bearer ${shop.ownerToken}`)
    .send({ name, phone });
  expect(res.status).toBe(201);
  return res.body.customer.id as string;
}

async function createUdhaar(
  shop: SeededShop,
  customerId: string,
  amountMinor: number,
  key: string,
  issueDate = '2026-12-01',
  dueDate = '2027-01-15',
): Promise<string> {
  const res = await request(app)
    .post(`/api/v1/shops/${shop.shopId}/customers/${customerId}/udhaar`)
    .set('Authorization', `Bearer ${shop.ownerToken}`)
    .send({
      amountMinor,
      issueDate,
      dueDate,
      reason: `Seed Udhaar ${key}`,
      idempotencyKey: key,
    });
  expect(res.status).toBe(201);
  return res.body.receivable.id as string;
}

async function assertFullConservationAndReconciliation(shopId: string, customerId: string) {
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const customerObjId = new mongoose.Types.ObjectId(customerId);
  const [ledger, recs, payments, adjustments] = await Promise.all([
    CustomerLedgerEntryModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerReceivableModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerPaymentModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerAdjustmentModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
  ]);

  for (const r of recs) {
    expect(r.paidMinor + r.returnedMinor + r.adjustedDownMinor + r.outstandingMinor).toBe(
      r.principalMinor,
    );
    expect(r.outstandingMinor).toBeGreaterThanOrEqual(0);
  }
  for (const p of payments) {
    if (p.status === 'REVERSED') {
      expect(p.unallocatedAdvanceMinor).toBe(0);
    } else {
      expect(p.allocatedTotalMinor + p.unallocatedAdvanceMinor).toBe(p.amountMinor);
    }
    const allocSum = p.allocations.reduce((acc, a) => acc + a.allocatedMinor, 0);
    expect(allocSum).toBe(p.allocatedTotalMinor);
  }
  for (const e of ledger) {
    expect(e.signedAmountMinor).not.toBe(0);
  }

  const ledgerSum = ledger.reduce((acc, e) => acc + e.signedAmountMinor, 0);
  const openRecSum = recs
    .filter((r) => r.status === 'OPEN' || r.status === 'PARTIALLY_PAID')
    .reduce((acc, r) => acc + r.outstandingMinor, 0);
  const advSum = payments
    .filter((p) => p.status === 'RECORDED' || p.status === 'RECORDED_MANUAL')
    .reduce((acc, p) => acc + p.unallocatedAdvanceMinor, 0);

  expect(ledgerSum).toBe(openRecSum - advSum);
  return {
    ledgerSum,
    openRecSum,
    advSum,
    ledgerCount: ledger.length,
    recCount: recs.length,
    adjustmentCount: adjustments.length,
  };
}

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET = 'customers-19c5-integration-test-secret-32-chars';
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
    CustomerAllocationEventModel.init(),
    CustomerLedgerEntryModel.init(),
    CustomerPaymentReversalEventModel.init(),
    CustomerAdjustmentModel.init(),
    SaleModel.init(),
    PaymentModel.init(),
    RefundModel.init(),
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
    mongoose.connection.collection('customerAllocationEvents').deleteMany({}),
    mongoose.connection.collection('customerLedgerEntries').deleteMany({}),
    mongoose.connection.collection('customerPaymentReversalEvents').deleteMany({}),
    mongoose.connection.collection('customerAdjustments').deleteMany({}),
    mongoose.connection.collection('sales').deleteMany({}),
    mongoose.connection.collection('payments').deleteMany({}),
    mongoose.connection.collection('refunds').deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Checkpoint 19C.5 — Owner-Only Manual Credit/Debit Adjustments', () => {
  it('enforces Owner-only RBAC, strict input validation, archived block, and cross-shop/cross-customer isolation', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    const custA1 = await createCustomer(shopA, 'Adj Primary', '9877110001');
    const custA2 = await createCustomer(shopA, 'Adj Other', '9877110002');
    const custArch = await createCustomer(shopA, 'Adj Archived', '9877110003');
    await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custArch}/archive`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`);

    // Manager & Cashier denied 403 on POST
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/adjustments`)
          .set('Authorization', `Bearer ${shopA.managerToken}`)
          .send({
            direction: 'DEBIT_RECEIVABLE',
            amountMinor: 10_000,
            reason: 'Manager attempt',
            idempotencyKey: 'adj-mgr-deny',
          })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/adjustments`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
          .send({
            direction: 'DEBIT_RECEIVABLE',
            amountMinor: 10_000,
            reason: 'Cashier attempt',
            idempotencyKey: 'adj-cash-deny',
          })
      ).status,
    ).toBe(403);

    // Defense-in-depth at service level
    await expect(
      createCustomerAdjustment(shopA.shopId, custA1, shopA.managerUserId, 'MANAGER', {
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 10_000,
        targetReceivableId: null,
        reason: 'Direct service bypass',
        idempotencyKey: 'adj-svc-mgr-deny',
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_PERMISSION' });
    await expect(
      createCustomerAdjustment(shopA.shopId, custA1, shopA.cashierUserId, 'CASHIER', {
        direction: 'CREDIT_RECEIVABLE',
        amountMinor: 5_000,
        targetReceivableId: null,
        reason: 'Direct service bypass',
        idempotencyKey: 'adj-svc-cash-deny',
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_PERMISSION' });

    // Validation: blank reason, zero, negative, fractional, unsafe integer, debit with targetReceivableId
    for (const badBody of [
      {
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 1000,
        reason: '   ',
        idempotencyKey: 'bad-r-1',
      },
      {
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 0,
        reason: 'Zero test',
        idempotencyKey: 'bad-r-2',
      },
      {
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: -500,
        reason: 'Neg test',
        idempotencyKey: 'bad-r-3',
      },
      {
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 100.5,
        reason: 'Float test',
        idempotencyKey: 'bad-r-4',
      },
      {
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: Number.MAX_SAFE_INTEGER + 10,
        reason: 'Unsafe test',
        idempotencyKey: 'bad-r-5',
      },
      {
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 1000,
        targetReceivableId: new mongoose.Types.ObjectId().toString(),
        reason: 'Debit target invalid',
        idempotencyKey: 'bad-r-6',
      },
    ]) {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/adjustments`)
            .set('Authorization', `Bearer ${shopA.ownerToken}`)
            .send(badBody)
        ).status,
      ).toBe(400);
    }

    // Archived customer rejected
    const archRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custArch}/adjustments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 5_000,
        reason: 'Archived test',
        idempotencyKey: 'adj-arch-fail',
      });
    expect(archRes.status).toBe(409);
    expect(archRes.body.error.code).toBe('CUSTOMER_ARCHIVED');

    // Cross-shop rejected
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopB.shopId}/customers/${custA1}/adjustments`)
          .set('Authorization', `Bearer ${shopB.ownerToken}`)
          .send({
            direction: 'DEBIT_RECEIVABLE',
            amountMinor: 5_000,
            reason: 'Cross shop debit',
            idempotencyKey: 'adj-xshop-fail',
          })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopB.shopId}/customers/${custA1}/adjustments`)
          .set('Authorization', `Bearer ${shopB.ownerToken}`)
      ).status,
    ).toBe(404);

    // Owner creates debit adjustment on custA1 -> cross-customer credit target rejected 404
    const debitOk = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/adjustments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 25_000,
        reason: 'Old bill rounding omission correction',
        idempotencyKey: 'adj-debit-ok-1',
      });
    expect(debitOk.status).toBe(201);
    const createdRecId = debitOk.body.adjustment.createdReceivableId as string;

    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA2}/adjustments`)
          .set('Authorization', `Bearer ${shopA.ownerToken}`)
          .send({
            direction: 'CREDIT_RECEIVABLE',
            amountMinor: 5_000,
            targetReceivableId: createdRecId,
            reason: 'Cross customer target',
            idempotencyKey: 'adj-xcust-target',
          })
      ).status,
    ).toBe(404);

    // GET adjustments history: Cashier 403, Manager 200, Owner 200
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/adjustments`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
      ).status,
    ).toBe(403);
    const mgrList = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/adjustments`)
      .set('Authorization', `Bearer ${shopA.managerToken}`);
    expect(mgrList.status).toBe(200);
    expect(mgrList.body.total).toBe(1);
    expect(mgrList.body.items[0].adjustmentNumber).toMatch(/^ADJ-\d{4}-\d{6}$/);
  });

  it('posts debit/credit adjustments with FIFO & explicit targeting, blocks excess credits, preserves advances/payments/reversals, and creates no fake Sale/Payment/Refund', async () => {
    const shop = await seedShop('a');
    const custId = await createCustomer(shop, 'Adj Accounting Buyer', '9877110010');
    await enableCreditAndManualUdhaar(shop, custId, 500_000);

    // Two Udhaar receivables with out-of-order dueDates:
    // recLate: due 2027-02-10 (40,000), recEarly: due 2027-01-05 (30,000)
    const recLate = await createUdhaar(
      shop,
      custId,
      40_000,
      'adj-rec-late',
      '2026-12-01',
      '2027-02-10',
    );
    const recEarly = await createUdhaar(
      shop,
      custId,
      30_000,
      'adj-rec-early',
      '2026-12-05',
      '2027-01-05',
    );

    // Unallocated advance (must remain untouched by adjustments!)
    const advPay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 20_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'adj-keep-adv',
      });
    expect(advPay.status).toBe(201);

    // 1. DEBIT_RECEIVABLE adjustment (+15,000 paise) -> creates adjustment-backed receivable + positive ledger row
    const debitRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 15_000,
        dueDate: '2027-03-01',
        reason: 'Transport handling charge missed on paper slip',
        idempotencyKey: 'adj-debit-acc-1',
      });
    expect(debitRes.status).toBe(201);
    expect(debitRes.body.adjustment.direction).toBe('DEBIT_RECEIVABLE');
    expect(debitRes.body.adjustment.createdReceivableId).not.toBeNull();
    const debitRecId = debitRes.body.adjustment.createdReceivableId as string;

    const debitLedger = await CustomerLedgerEntryModel.findById(
      debitRes.body.adjustment.ledgerEntryId,
    ).lean();
    expect(debitLedger?.entryType).toBe('CREDIT_ADJUSTMENT');
    expect(debitLedger?.direction).toBe('DEBIT_RECEIVABLE');
    expect(debitLedger?.signedAmountMinor).toBe(15_000);
    expect(debitLedger?.sourceDocRef).toBe(debitRes.body.adjustment.adjustmentNumber);

    // Total open receivables = 40,000 + 30,000 + 15,000 = 85,000; advance = 20,000; net = 65,000
    let state = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(state.openRecSum).toBe(85_000);
    expect(state.advSum).toBe(20_000);
    expect(state.ledgerSum).toBe(65_000);

    // 2. Excess CREDIT_RECEIVABLE (85,001 > 85,000) strictly rejected (never creates negative rec or advance!)
    const excessCredit = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'CREDIT_RECEIVABLE',
        amountMinor: 85_001,
        reason: 'Excess waiver attempt',
        idempotencyKey: 'adj-credit-excess',
      });
    expect(excessCredit.status).toBe(409);
    expect(excessCredit.body.error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    // 3. FIFO CREDIT_RECEIVABLE (45,000 -> clears recEarly 30,000 SETTLED + takes 15,000 off recLate PARTIALLY_PAID)
    const fifoCredit = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'CREDIT_RECEIVABLE',
        amountMinor: 45_000,
        reason: 'Annual festival goodwill discount',
        idempotencyKey: 'adj-credit-fifo-1',
      });
    expect(fifoCredit.status).toBe(201);
    expect(fifoCredit.body.adjustment.createdReceivableId).toBeNull();
    expect(fifoCredit.body.adjustment.affectedReceivables).toHaveLength(2);
    expect(fifoCredit.body.adjustment.affectedReceivables[0]).toMatchObject({
      receivableId: recEarly,
      appliedMinor: 30_000,
      previousOutstandingMinor: 30_000,
      resultingOutstandingMinor: 0,
      resultingStatus: 'SETTLED',
    });
    expect(fifoCredit.body.adjustment.affectedReceivables[1]).toMatchObject({
      receivableId: recLate,
      appliedMinor: 15_000,
      previousOutstandingMinor: 40_000,
      resultingOutstandingMinor: 25_000,
      resultingStatus: 'PARTIALLY_PAID',
    });

    const recEarlyDoc = await CustomerReceivableModel.findById(recEarly).lean();
    expect(recEarlyDoc?.paidMinor).toBe(0);
    expect(recEarlyDoc?.returnedMinor).toBe(0);
    expect(recEarlyDoc?.adjustedDownMinor).toBe(30_000);
    expect(recEarlyDoc?.status).toBe('SETTLED');

    // 4. Explicit targetReceivableId CREDIT_RECEIVABLE on debitRecId (5,000 of 15,000)
    const targetedCredit = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'CREDIT_RECEIVABLE',
        amountMinor: 5_000,
        targetReceivableId: debitRecId,
        reason: 'Partial waiver on transport charge',
        idempotencyKey: 'adj-credit-target-1',
      });
    expect(targetedCredit.status).toBe(201);
    expect(targetedCredit.body.adjustment.affectedReceivables).toHaveLength(1);
    expect(targetedCredit.body.adjustment.affectedReceivables[0].receivableId).toBe(debitRecId);

    // Existing advance untouched (20,000); zero fake Sale, POS Payment, or Refund!
    const advAfter = await CustomerPaymentModel.findById(advPay.body.payment.id).lean();
    expect(advAfter?.unallocatedAdvanceMinor).toBe(20_000);
    expect(
      await SaleModel.countDocuments({ shopId: new mongoose.Types.ObjectId(shop.shopId) }),
    ).toBe(0);
    expect(
      await PaymentModel.countDocuments({ shopId: new mongoose.Types.ObjectId(shop.shopId) }),
    ).toBe(0);
    expect(
      await RefundModel.countDocuments({ shopId: new mongoose.Types.ObjectId(shop.shopId) }),
    ).toBe(0);

    state = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(state.openRecSum).toBe(35_000);
    expect(state.advSum).toBe(20_000);
    expect(state.ledgerSum).toBe(15_000);
    expect(state.adjustmentCount).toBe(3);
  });

  it('handles idempotent replay, changed-payload 409, concurrent numbering/duplicates, and concurrent credit races', async () => {
    const shop = await seedShop('a');
    const custId = await createCustomer(shop, 'Adj Race Buyer', '9877110020');
    await enableCreditAndManualUdhaar(shop, custId, 500_000);
    await createUdhaar(shop, custId, 10_000, 'adj-race-rec');

    // 1. Concurrent identical duplicate requests -> both 201/200, single adjustment & ledger entry!
    const [dup1, dup2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          direction: 'DEBIT_RECEIVABLE',
          amountMinor: 5_000,
          reason: 'Concurrent identical submit',
          idempotencyKey: 'adj-conc-same-key',
        }),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          direction: 'DEBIT_RECEIVABLE',
          amountMinor: 5_000,
          reason: 'Concurrent identical submit',
          idempotencyKey: 'adj-conc-same-key',
        }),
    ]);
    expect([200, 201]).toContain(dup1.status);
    expect([200, 201]).toContain(dup2.status);
    expect(dup1.body.adjustment.id).toBe(dup2.body.adjustment.id);

    // Identical sequential replay -> 200 + Idempotent-Replayed: true
    const replay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 5_000,
        reason: 'Concurrent identical submit',
        idempotencyKey: 'adj-conc-same-key',
      });
    expect(replay.status).toBe(200);
    expect(replay.header['idempotent-replayed']).toBe('true');

    // Same key with changed payload -> 409 IDEMPOTENCY_KEY_REUSED
    const changed = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 6_000,
        reason: 'Concurrent identical submit',
        idempotencyKey: 'adj-conc-same-key',
      });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // 2. Concurrent distinct debit adjustments -> unique sequential adjustmentNumbers
    const [d1, d2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          direction: 'DEBIT_RECEIVABLE',
          amountMinor: 2_000,
          reason: 'Concurrent debit 1',
          idempotencyKey: 'adj-conc-num-1',
        }),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          direction: 'DEBIT_RECEIVABLE',
          amountMinor: 3_000,
          reason: 'Concurrent debit 2',
          idempotencyKey: 'adj-conc-num-2',
        }),
    ]);
    expect([d1.status, d2.status]).toEqual([201, 201]);
    expect(d1.body.adjustment.adjustmentNumber).not.toBe(d2.body.adjustment.adjustmentNumber);

    // 3. Concurrent credit adjustments racing against 20,000 open balance: two 12,000 waivers -> strictly [201, 409]!
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          direction: 'CREDIT_RECEIVABLE',
          amountMinor: 12_000,
          reason: 'Concurrent waiver 1',
          idempotencyKey: 'adj-conc-cred-1',
        }),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          direction: 'CREDIT_RECEIVABLE',
          amountMinor: 12_000,
          reason: 'Concurrent waiver 2',
          idempotencyKey: 'adj-conc-cred-2',
        }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([201, 409]);

    const finalState = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(finalState.openRecSum).toBe(8_000);
    expect(finalState.ledgerSum).toBe(8_000);
  });

  it('enforces append-only immutability on CustomerAdjustment and rolls back atomically across every failure stage', async () => {
    const shop = await seedShop('a');
    const custId = await createCustomer(shop, 'Adj Rollback Buyer', '9877110030');
    await enableCreditAndManualUdhaar(shop, custId, 500_000);
    await createUdhaar(shop, custId, 40_000, 'adj-rb-rec');
    const before = await assertFullConservationAndReconciliation(shop.shopId, custId);

    // 1. Debit receivable create failure rolls back
    const recCreateSpy = vi
      .spyOn(CustomerReceivableModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated debit receivable create failure'));
    try {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
            .set('Authorization', `Bearer ${shop.ownerToken}`)
            .send({
              direction: 'DEBIT_RECEIVABLE',
              amountMinor: 5_000,
              reason: 'Rollback debit rec',
              idempotencyKey: 'adj-rb-debit-rec',
            })
        ).status,
      ).toBe(500);
    } finally {
      recCreateSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shop.shopId, custId)).toEqual(before);

    // 2. Credit receivable mutation failure rolls back
    const recUpdateSpy = vi
      .spyOn(CustomerReceivableModel, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('Simulated credit receivable update failure'));
    try {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
            .set('Authorization', `Bearer ${shop.ownerToken}`)
            .send({
              direction: 'CREDIT_RECEIVABLE',
              amountMinor: 10_000,
              reason: 'Rollback credit rec',
              idempotencyKey: 'adj-rb-credit-rec',
            })
        ).status,
      ).toBe(500);
    } finally {
      recUpdateSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shop.shopId, custId)).toEqual(before);

    // 3. Ledger posting failure rolls back
    const ledgerSpy = vi
      .spyOn(CustomerLedgerEntryModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated adjustment ledger failure'));
    try {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
            .set('Authorization', `Bearer ${shop.ownerToken}`)
            .send({
              direction: 'CREDIT_RECEIVABLE',
              amountMinor: 10_000,
              reason: 'Rollback ledger',
              idempotencyKey: 'adj-rb-ledger',
            })
        ).status,
      ).toBe(500);
    } finally {
      ledgerSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shop.shopId, custId)).toEqual(before);

    // 4. Adjustment document / snapshot persistence failure rolls back
    const adjCreateSpy = vi
      .spyOn(CustomerAdjustmentModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated adjustment create failure'));
    try {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
            .set('Authorization', `Bearer ${shop.ownerToken}`)
            .send({
              direction: 'CREDIT_RECEIVABLE',
              amountMinor: 10_000,
              reason: 'Rollback adj doc',
              idempotencyKey: 'adj-rb-doc',
            })
        ).status,
      ).toBe(500);
    } finally {
      adjCreateSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shop.shopId, custId)).toEqual(before);

    // Create valid adjustment & verify deep append-only immutability
    const okAdj = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'CREDIT_RECEIVABLE',
        amountMinor: 10_000,
        reason: 'Final valid waiver',
        idempotencyKey: 'adj-ok-immut',
      });
    expect(okAdj.status).toBe(201);
    const adjId = okAdj.body.adjustment.id as string;

    const loaded = await CustomerAdjustmentModel.findById(adjId);
    loaded!.reason = 'tampered';
    await expect(loaded!.save()).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAdjustmentModel.updateOne({ _id: adjId }, { $set: { reason: 'tampered' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAdjustmentModel.updateMany({ _id: adjId }, { $set: { reason: 'tampered' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAdjustmentModel.findOneAndUpdate({ _id: adjId }, { $set: { reason: 'tampered' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAdjustmentModel.replaceOne({ _id: adjId }, { reason: 'x' }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAdjustmentModel.findOneAndReplace({ _id: adjId }, { reason: 'x' }),
    ).rejects.toThrow(/append-only/i);
    await expect(CustomerAdjustmentModel.deleteOne({ _id: adjId })).rejects.toThrow(/append-only/i);
    await expect(CustomerAdjustmentModel.deleteMany({ _id: adjId })).rejects.toThrow(
      /append-only/i,
    );
    await expect(CustomerAdjustmentModel.findOneAndDelete({ _id: adjId })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      CustomerAdjustmentModel.bulkWrite([
        { updateOne: { filter: { _id: adjId }, update: { $set: { reason: 'tampered' } } } },
      ]),
    ).rejects.toThrow(/immutable/i);
    await expect(
      CustomerAdjustmentModel.bulkWrite([{ deleteOne: { filter: { _id: adjId } } }]),
    ).rejects.toThrow(/immutable/i);

    const finalState = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(finalState.openRecSum).toBe(30_000);
    expect(finalState.ledgerSum).toBe(30_000);
    expect(finalState.adjustmentCount).toBe(1);
  });
});
