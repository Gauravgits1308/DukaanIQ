import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthSessionModel } from '../src/modules/auth/authSession.model.js';
import { CustomerModel } from '../src/modules/customers/customer.model.js';
import { CustomerAllocationEventModel } from '../src/modules/customers/customerAllocationEvent.model.js';
import { CustomerCounterModel } from '../src/modules/customers/customerCounter.model.js';
import { CustomerCreditLimitEventModel } from '../src/modules/customers/customerCreditLimitEvent.model.js';
import { CustomerLedgerEntryModel } from '../src/modules/customers/customerLedgerEntry.model.js';
import { CustomerPaymentModel } from '../src/modules/customers/customerPayment.model.js';
import { CustomerPaymentReversalEventModel } from '../src/modules/customers/customerPaymentReversalEvent.model.js';
import { CustomerReceivableModel } from '../src/modules/customers/customerReceivable.model.js';
import { reverseCustomerPayment } from '../src/modules/customers/customers-reversals.service.js';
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
    `c19c4-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `98660000${num}1`,
  );
  const manager = await registerUser(
    `c19c4-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `98660000${num}2`,
  );
  const cashier = await registerUser(
    `c19c4-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `98660000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Reversal Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `98660001${num}1`,
      address: '99 Grain Market',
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
  const [ledger, recs, payments, reversals] = await Promise.all([
    CustomerLedgerEntryModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerReceivableModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerPaymentModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerPaymentReversalEventModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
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
    paymentCount: payments.length,
    reversalCount: reversals.length,
  };
}

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET = 'customers-19c4-integration-test-secret-32-chars';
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
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Checkpoint 19C.4 — Owner-Only Customer Payment Reversals', () => {
  it('enforces Owner-only RBAC, reason validation, opening/return advance blocks, and cross-shop/cross-customer isolation', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    const custA1 = await createCustomer(shopA, 'Primary Buyer', '9866110001');
    const custA2 = await createCustomer(shopA, 'Other Buyer', '9866110002');
    await enableCreditAndManualUdhaar(shopA, custA1, 300_000);
    await createUdhaar(shopA, custA1, 100_000, 'auth-rec-001');

    // Genuine CASH collection
    const cashPay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/payments`)
      .set('Authorization', `Bearer ${shopA.cashierToken}`)
      .send({
        amountMinor: 25_000,
        method: 'CASH',
        autoAllocateFifo: true,
        idempotencyKey: 'auth-cash-001',
      });
    expect(cashPay.status).toBe(201);
    const cashPayId = cashPay.body.payment.id as string;

    // 1. Manager & Cashier denied 403 at route level
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/payments/${cashPayId}/reverse`)
          .set('Authorization', `Bearer ${shopA.managerToken}`)
          .send({ reason: 'Manager attempt', idempotencyKey: 'rev-mgr-deny' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/payments/${cashPayId}/reverse`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
          .send({ reason: 'Cashier attempt', idempotencyKey: 'rev-cash-deny' })
      ).status,
    ).toBe(403);

    // Defense-in-depth at service level
    await expect(
      reverseCustomerPayment(shopA.shopId, custA1, cashPayId, shopA.managerUserId, 'MANAGER', {
        reason: 'Direct service bypass attempt',
        idempotencyKey: 'rev-svc-mgr-deny',
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_PERMISSION' });
    await expect(
      reverseCustomerPayment(shopA.shopId, custA1, cashPayId, shopA.cashierUserId, 'CASHIER', {
        reason: 'Direct service bypass attempt',
        idempotencyKey: 'rev-svc-cash-deny',
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_PERMISSION' });

    // 2. Empty / whitespace-only reason rejected with 400
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/payments/${cashPayId}/reverse`)
          .set('Authorization', `Bearer ${shopA.ownerToken}`)
          .send({ reason: '   ', idempotencyKey: 'rev-blank-reason' })
      ).status,
    ).toBe(400);

    // 3. Cross-customer (same shop) & cross-shop rejected with 404 NOT_FOUND
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA2}/payments/${cashPayId}/reverse`)
          .set('Authorization', `Bearer ${shopA.ownerToken}`)
          .send({ reason: 'Wrong customer', idempotencyKey: 'rev-cross-cust' })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopB.shopId}/customers/${custA1}/payments/${cashPayId}/reverse`)
          .set('Authorization', `Bearer ${shopB.ownerToken}`)
          .send({ reason: 'Wrong shop', idempotencyKey: 'rev-cross-shop' })
      ).status,
    ).toBe(404);

    // 4. OPENING_ADVANCE (OPENING_MIGRATION) cannot be reversed
    const openJama = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custA2}/opening-jama`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        amountMinor: 30_000,
        reason: 'Migrated advance',
        idempotencyKey: 'seed-open-jama-rev',
      });
    expect(openJama.status).toBe(201);
    const revOpenJama = await request(app)
      .post(
        `/api/v1/shops/${shopA.shopId}/customers/${custA2}/payments/${openJama.body.payment.id}/reverse`,
      )
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ reason: 'Should be blocked', idempotencyKey: 'rev-open-jama-fail' });
    expect(revOpenJama.status).toBe(409);
    expect(revOpenJama.body.error.code).toBe('PAYMENT_REVERSAL_NOT_ALLOWED');

    // 5. RETURN_CREDIT_ADVANCE (RETURN_SETTLEMENT) cannot be reversed
    const retAdv = await CustomerPaymentModel.create({
      shopId: new mongoose.Types.ObjectId(shopA.shopId),
      customerId: new mongoose.Types.ObjectId(custA1),
      receiptNumber: 'RCP-2627-999001',
      paymentDate: '2026-12-29',
      method: 'RETURN_CREDIT_ADVANCE',
      verificationSource: 'RETURN_SETTLEMENT',
      status: 'RECORDED',
      amountMinor: 10_000,
      allocatedTotalMinor: 0,
      unallocatedAdvanceMinor: 10_000,
      idempotencyKey: 'seed-ret-adv-rev',
      requestHash: 'hash-ret-adv-rev',
      collectedBy: new mongoose.Types.ObjectId(shopA.ownerUserId),
    });
    const revRetAdv = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/payments/${retAdv._id}/reverse`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ reason: 'Return advance blocked', idempotencyKey: 'rev-ret-adv-fail' });
    expect(revRetAdv.status).toBe(409);
    expect(revRetAdv.body.error.code).toBe('PAYMENT_REVERSAL_NOT_ALLOWED');

    // 6. Owner successfully reverses the valid cash collection
    const okRev = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/payments/${cashPayId}/reverse`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ reason: 'Duplicate counter entry', idempotencyKey: 'rev-cash-ok-001' });
    expect(okRev.status).toBe(200);
    expect(okRev.body.payment.status).toBe('REVERSED');
    expect(okRev.body.payment.unallocatedAdvanceMinor).toBe(0);
    expect(okRev.body.reversal.reversalNumber).toBe(`REV-${cashPay.body.payment.receiptNumber}`);
    expect(okRev.body.reversal.reversedAmountMinor).toBe(25_000);
    expect(okRev.body.reversal.reason).toBe('Duplicate counter entry');
  });

  it('reverses fully allocated, partially allocated, fully unallocated, mixed multi-event, and multi-receivable payments while preserving immutable history', async () => {
    const shop = await seedShop('a');
    const custId = await createCustomer(shop, 'Accounting Buyer', '9866110010');
    await enableCreditAndManualUdhaar(shop, custId, 500_000);

    const rec1 = await createUdhaar(
      shop,
      custId,
      100_000,
      'acc-rec-001',
      '2026-12-01',
      '2027-01-05',
    );
    const rec2 = await createUdhaar(
      shop,
      custId,
      60_000,
      'acc-rec-002',
      '2026-12-02',
      '2027-01-10',
    );

    // Case 1: Mixed payment — ₹1,000 (100,000 paise):
    // 40,000 allocated initially to rec1 + 30,000 allocated LATER to rec1 (2 separate events!)
    // + 30,000 left as unallocated advance.
    const mixedPay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 100_000,
        method: 'UPI',
        referenceNo: 'MIXED-UTR-001',
        allocations: [{ receivableId: rec1, amountMinor: 40_000 }],
        idempotencyKey: 'acc-pay-mixed',
      });
    expect(mixedPay.status).toBe(201);
    const mixedPayId = mixedPay.body.payment.id as string;

    const secondAlloc = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${mixedPayId}/allocate`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        allocations: [{ receivableId: rec1, amountMinor: 30_000 }],
        idempotencyKey: 'acc-mixed-alloc-2',
      });
    expect(secondAlloc.status).toBe(201);
    expect(secondAlloc.body.payment.allocatedTotalMinor).toBe(70_000);
    expect(secondAlloc.body.payment.unallocatedAdvanceMinor).toBe(30_000);

    const origAllocEventsBefore = await CustomerAllocationEventModel.find({
      paymentId: new mongoose.Types.ObjectId(mixedPayId),
    })
      .sort({ createdAt: 1 })
      .lean();
    const origLedgerBefore = await CustomerLedgerEntryModel.find({
      sourceDocId: new mongoose.Types.ObjectId(mixedPayId),
      entryType: 'CUSTOMER_PAYMENT',
    }).lean();
    expect(origAllocEventsBefore).toHaveLength(2);
    expect(origLedgerBefore).toHaveLength(1);
    expect(origLedgerBefore[0]?.signedAmountMinor).toBe(-100_000);

    await assertFullConservationAndReconciliation(shop.shopId, custId);

    // Reverse mixed payment -> restores 70,000 on rec1 (back to 100,000 OPEN), eliminates 30,000 advance, posts +100,000 ledger entry
    const revMixed = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${mixedPayId}/reverse`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'UPI payment bounced back', idempotencyKey: 'rev-mixed-001' });
    expect(revMixed.status).toBe(200);
    expect(revMixed.body.reversal.reversedAmountMinor).toBe(100_000);
    expect(revMixed.body.reversal.reversedAllocatedMinor).toBe(70_000);
    expect(revMixed.body.reversal.reversedUnallocatedAdvanceMinor).toBe(30_000);
    expect(revMixed.body.reversal.restoredAllocations).toHaveLength(1);
    expect(revMixed.body.reversal.restoredAllocations[0]).toMatchObject({
      receivableId: rec1,
      restoredMinor: 70_000,
      previousOutstandingMinor: 30_000,
      resultingOutstandingMinor: 100_000,
      resultingStatus: 'OPEN',
    });

    // Cannot allocate remaining advance from reversed payment!
    const allocAfterRev = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${mixedPayId}/allocate`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        allocations: [{ receivableId: rec2, amountMinor: 10_000 }],
        idempotencyKey: 'alloc-after-rev',
      });
    expect(allocAfterRev.status).toBe(409);

    // Original allocation events, payment embedded allocations, and original ledger row remain untouched!
    const origAllocEventsAfter = await CustomerAllocationEventModel.find({
      paymentId: new mongoose.Types.ObjectId(mixedPayId),
    })
      .sort({ createdAt: 1 })
      .lean();
    expect(origAllocEventsAfter).toEqual(origAllocEventsBefore);
    const origLedgerAfter = await CustomerLedgerEntryModel.findById(
      origLedgerBefore[0]!._id,
    ).lean();
    expect(origLedgerAfter).toEqual(origLedgerBefore[0]);
    const compLedger = await CustomerLedgerEntryModel.findOne({
      sourceDocId: new mongoose.Types.ObjectId(mixedPayId),
      entryType: 'PAYMENT_REVERSAL',
    }).lean();
    expect(compLedger?.direction).toBe('DEBIT_RECEIVABLE');
    expect(compLedger?.signedAmountMinor).toBe(100_000);
    expect(revMixed.body.payment.allocations).toHaveLength(2);
    expect(revMixed.body.payment.allocatedTotalMinor).toBe(70_000);
    expect(revMixed.body.payment.unallocatedAdvanceMinor).toBe(0);

    const recStateAfterMixed = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(recStateAfterMixed.openRecSum).toBe(160_000);
    expect(recStateAfterMixed.advSum).toBe(0);
    expect(recStateAfterMixed.ledgerSum).toBe(160_000);

    // Case 2: Fully allocated multi-receivable payment (clears rec2=60,000 + pays 20,000 of rec1)
    const multiPay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 80_000,
        method: 'CHEQUE',
        referenceNo: 'CHQ-REV-001',
        allocations: [
          { receivableId: rec1, amountMinor: 20_000 },
          { receivableId: rec2, amountMinor: 60_000 },
        ],
        idempotencyKey: 'acc-pay-multi',
      });
    expect(multiPay.status).toBe(201);
    const rec2Settled = await CustomerReceivableModel.findById(rec2).lean();
    expect(rec2Settled?.status).toBe('SETTLED');
    expect(rec2Settled?.outstandingMinor).toBe(0);

    // Reverse multiPay -> rec1 restores to 100,000 OPEN, rec2 reopens to 60,000 OPEN
    const revMulti = await request(app)
      .post(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${multiPay.body.payment.id}/reverse`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Cheque dishonoured by bank', idempotencyKey: 'rev-multi-001' });
    expect(revMulti.status).toBe(200);
    expect(revMulti.body.reversal.restoredAllocations).toHaveLength(2);
    expect((await CustomerReceivableModel.findById(rec1).lean())?.status).toBe('OPEN');
    expect((await CustomerReceivableModel.findById(rec2).lean())?.status).toBe('OPEN');

    // Case 3: Partially allocated payment keeping unrelated prior payment intact (reopens to PARTIALLY_PAID)
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 25_000,
        method: 'CASH',
        allocations: [{ receivableId: rec2, amountMinor: 25_000 }],
        idempotencyKey: 'acc-rec2-keep-pay',
      });
    const extraPay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 35_000,
        method: 'BANK_TRANSFER',
        referenceNo: 'NEFT-REV-001',
        allocations: [{ receivableId: rec2, amountMinor: 35_000 }],
        idempotencyKey: 'acc-rec2-rev-pay',
      });
    expect(extraPay.status).toBe(201);
    expect((await CustomerReceivableModel.findById(rec2).lean())?.status).toBe('SETTLED');

    const revExtra = await request(app)
      .post(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${extraPay.body.payment.id}/reverse`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Wrong transfer credited', idempotencyKey: 'rev-extra-001' });
    expect(revExtra.status).toBe(200);
    const rec2Partial = await CustomerReceivableModel.findById(rec2).lean();
    expect(rec2Partial?.status).toBe('PARTIALLY_PAID');
    expect(rec2Partial?.paidMinor).toBe(25_000);
    expect(rec2Partial?.outstandingMinor).toBe(35_000);

    // Case 4: Fully unallocated advance reversal
    const unallocPay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 15_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'acc-unalloc-only',
      });
    expect(unallocPay.status).toBe(201);
    const revUnalloc = await request(app)
      .post(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${unallocPay.body.payment.id}/reverse`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Refunded wrong advance deposit', idempotencyKey: 'rev-unalloc-001' });
    expect(revUnalloc.status).toBe(200);
    expect(revUnalloc.body.reversal.restoredAllocations).toHaveLength(0);
    expect(revUnalloc.body.reversal.reversedAllocatedMinor).toBe(0);
    expect(revUnalloc.body.reversal.reversedUnallocatedAdvanceMinor).toBe(15_000);

    const finalState = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(finalState.openRecSum).toBe(135_000);
    expect(finalState.advSum).toBe(0);
    expect(finalState.ledgerSum).toBe(135_000);
    expect(finalState.reversalCount).toBe(4);
  });

  it('handles idempotent replay, changed-payload 409, different-key double reversal prevention, and concurrent reversal races', async () => {
    const shop = await seedShop('a');
    const custId = await createCustomer(shop, 'Race Buyer', '9866110020');
    await enableCreditAndManualUdhaar(shop, custId, 300_000);
    await createUdhaar(shop, custId, 80_000, 'race-rev-rec');

    const p1 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 20_000,
        method: 'CASH',
        autoAllocateFifo: true,
        idempotencyKey: 'race-rev-p1',
      });
    const p2 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 15_000,
        method: 'CASH',
        autoAllocateFifo: true,
        idempotencyKey: 'race-rev-p2',
      });
    const p1Id = p1.body.payment.id as string;
    const p2Id = p2.body.payment.id as string;

    // 1. Concurrent reversal attempts with DIFFERENT idempotency keys -> strictly [200, 409]!
    const [rDiff1, rDiff2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${p1Id}/reverse`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ reason: 'Concurrent key A', idempotencyKey: 'race-rev-diff-key-a' }),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${p1Id}/reverse`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ reason: 'Concurrent key B', idempotencyKey: 'race-rev-diff-key-b' }),
    ]);
    expect([rDiff1.status, rDiff2.status].sort()).toEqual([200, 409]);
    const winnerKey = rDiff1.status === 200 ? 'race-rev-diff-key-a' : 'race-rev-diff-key-b';
    const winnerReason = rDiff1.status === 200 ? 'Concurrent key A' : 'Concurrent key B';
    const winnerRevId = (rDiff1.status === 200 ? rDiff1.body : rDiff2.body).reversal.id as string;

    // Identical retry replays 200 + Idempotent-Replayed: true
    const replay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${p1Id}/reverse`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: winnerReason, idempotencyKey: winnerKey });
    expect(replay.status).toBe(200);
    expect(replay.header['idempotent-replayed']).toBe('true');
    expect(replay.body.reversal.id).toBe(winnerRevId);

    // Same key with changed reason -> 409 IDEMPOTENCY_KEY_REUSED
    const changedReason = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${p1Id}/reverse`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Completely different reason', idempotencyKey: winnerKey });
    expect(changedReason.status).toBe(409);
    expect(changedReason.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Same key targeting a different payment -> 409 IDEMPOTENCY_KEY_REUSED
    const diffPaymentSameKey = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${p2Id}/reverse`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: winnerReason, idempotencyKey: winnerKey });
    expect(diffPaymentSameKey.status).toBe(409);
    expect(diffPaymentSameKey.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Different key cannot reverse already-reversed payment a second time -> 409 CONFLICT
    const secondRev = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${p1Id}/reverse`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Second attempt new key', idempotencyKey: 'race-rev-second-key' });
    expect(secondRev.status).toBe(409);

    // 2. Concurrent identical requests with SAME idempotency key on p2 -> both 200, single reversal event!
    const [rSame1, rSame2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${p2Id}/reverse`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ reason: 'Duplicate submit click', idempotencyKey: 'race-rev-same-key-p2' }),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${p2Id}/reverse`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ reason: 'Duplicate submit click', idempotencyKey: 'race-rev-same-key-p2' }),
    ]);
    expect(rSame1.status).toBe(200);
    expect(rSame2.status).toBe(200);
    expect(rSame1.body.reversal.id).toBe(rSame2.body.reversal.id);

    expect(
      await CustomerPaymentReversalEventModel.countDocuments({
        shopId: new mongoose.Types.ObjectId(shop.shopId),
        paymentId: new mongoose.Types.ObjectId(p2Id),
      }),
    ).toBe(1);
    expect(
      await CustomerLedgerEntryModel.countDocuments({
        shopId: new mongoose.Types.ObjectId(shop.shopId),
        sourceDocId: new mongoose.Types.ObjectId(p2Id),
        entryType: 'PAYMENT_REVERSAL',
      }),
    ).toBe(1);

    // 3. Reversal duplicate-key race recovery outside aborted transaction:
    // unique index on { shopId, paymentId } rejects direct duplicate insert.
    const existingRev = await CustomerPaymentReversalEventModel.findOne({
      shopId: new mongoose.Types.ObjectId(shop.shopId),
      paymentId: new mongoose.Types.ObjectId(p1Id),
    }).lean();
    await expect(
      CustomerPaymentReversalEventModel.create({
        shopId: existingRev!.shopId,
        customerId: existingRev!.customerId,
        paymentId: existingRev!.paymentId,
        paymentReceiptNumber: existingRev!.paymentReceiptNumber,
        reversalNumber: 'REV-DUP-MANUAL',
        reversalDate: existingRev!.reversalDate,
        reversedAmountMinor: existingRev!.reversedAmountMinor,
        reversedAllocatedMinor: existingRev!.reversedAllocatedMinor,
        reversedUnallocatedAdvanceMinor: existingRev!.reversedUnallocatedAdvanceMinor,
        restoredAllocations: existingRev!.restoredAllocations,
        ledgerEntryId: existingRev!.ledgerEntryId,
        reason: 'Manual duplicate DB insert',
        idempotencyKey: 'manual-dup-rev-key-001',
        requestHash: 'manual-dup-hash',
        responseSnapshot: existingRev!.responseSnapshot,
        reversedBy: existingRev!.reversedBy,
      }),
    ).rejects.toThrow(/duplicate key/i);

    const finalState = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(finalState.openRecSum).toBe(80_000);
    expect(finalState.ledgerSum).toBe(80_000);
    expect(finalState.reversalCount).toBe(2);
  });

  it('enforces append-only immutability on CustomerPaymentReversalEvent and rolls back atomically across every failure stage', async () => {
    const shop = await seedShop('a');
    const custId = await createCustomer(shop, 'Rollback Buyer', '9866110030');
    await enableCreditAndManualUdhaar(shop, custId, 300_000);
    await createUdhaar(shop, custId, 50_000, 'rb-rev-rec');

    const pay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 30_000,
        method: 'CASH',
        autoAllocateFifo: true,
        idempotencyKey: 'rb-rev-pay',
      });
    const payId = pay.body.payment.id as string;
    const before = await assertFullConservationAndReconciliation(shop.shopId, custId);

    // 1. Failure during receivable restoration
    const recSpy = vi
      .spyOn(CustomerReceivableModel, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('Simulated receivable restore failure'));
    try {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${payId}/reverse`)
            .set('Authorization', `Bearer ${shop.ownerToken}`)
            .send({ reason: 'Fail stage 1', idempotencyKey: 'rb-stage-1-key' })
        ).status,
      ).toBe(500);
    } finally {
      recSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shop.shopId, custId)).toEqual(before);

    // 2. Failure during compensating ledger posting
    const ledgerSpy = vi
      .spyOn(CustomerLedgerEntryModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated ledger reversal failure'));
    try {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${payId}/reverse`)
            .set('Authorization', `Bearer ${shop.ownerToken}`)
            .send({ reason: 'Fail stage 2', idempotencyKey: 'rb-stage-2-key' })
        ).status,
      ).toBe(500);
    } finally {
      ledgerSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shop.shopId, custId)).toEqual(before);

    // 3. Failure during reversal event creation
    const revEventSpy = vi
      .spyOn(CustomerPaymentReversalEventModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated reversal event write failure'));
    try {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${payId}/reverse`)
            .set('Authorization', `Bearer ${shop.ownerToken}`)
            .send({ reason: 'Fail stage 3', idempotencyKey: 'rb-stage-3-key' })
        ).status,
      ).toBe(500);
    } finally {
      revEventSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shop.shopId, custId)).toEqual(before);

    // 4. Failure during payment state transition
    const payStateSpy = vi
      .spyOn(CustomerPaymentModel, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('Simulated payment status update failure'));
    try {
      expect(
        (
          await request(app)
            .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${payId}/reverse`)
            .set('Authorization', `Bearer ${shop.ownerToken}`)
            .send({ reason: 'Fail stage 4', idempotencyKey: 'rb-stage-4-key' })
        ).status,
      ).toBe(500);
    } finally {
      payStateSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shop.shopId, custId)).toEqual(before);
    expect((await CustomerPaymentModel.findById(payId).lean())?.status).toBe('RECORDED');

    // Now succeed cleanly and test append-only immutability on CustomerPaymentReversalEvent
    const okRev = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${payId}/reverse`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Final valid reversal', idempotencyKey: 'rb-stage-ok-key' });
    expect(okRev.status).toBe(200);
    const revEventId = okRev.body.reversal.id as string;

    const loaded = await CustomerPaymentReversalEventModel.findById(revEventId);
    loaded!.reason = 'tampered';
    await expect(loaded!.save()).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentReversalEventModel.updateOne(
        { _id: revEventId },
        { $set: { reason: 'tampered' } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentReversalEventModel.updateMany(
        { _id: revEventId },
        { $set: { reason: 'tampered' } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentReversalEventModel.findOneAndUpdate(
        { _id: revEventId },
        { $set: { reason: 'tampered' } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentReversalEventModel.replaceOne({ _id: revEventId }, { reason: 'x' }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentReversalEventModel.findOneAndReplace({ _id: revEventId }, { reason: 'x' }),
    ).rejects.toThrow(/append-only/i);
    await expect(CustomerPaymentReversalEventModel.deleteOne({ _id: revEventId })).rejects.toThrow(
      /append-only/i,
    );
    await expect(CustomerPaymentReversalEventModel.deleteMany({ _id: revEventId })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      CustomerPaymentReversalEventModel.findOneAndDelete({ _id: revEventId }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentReversalEventModel.bulkWrite([
        {
          updateOne: {
            filter: { _id: revEventId },
            update: { $set: { reason: 'tampered' } },
          },
        },
      ]),
    ).rejects.toThrow(/immutable/i);
    await expect(
      CustomerPaymentReversalEventModel.bulkWrite([
        {
          deleteOne: {
            filter: { _id: revEventId },
          },
        },
      ]),
    ).rejects.toThrow(/immutable/i);

    const finalState = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(finalState.openRecSum).toBe(50_000);
    expect(finalState.ledgerSum).toBe(50_000);
    expect(finalState.reversalCount).toBe(1);
  });
});
