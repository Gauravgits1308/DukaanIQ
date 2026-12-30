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
    `c19c3-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `98550000${num}1`,
  );
  const manager = await registerUser(
    `c19c3-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `98550000${num}2`,
  );
  const cashier = await registerUser(
    `c19c3-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `98550000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Collection Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `98550001${num}1`,
      address: '12 Bazaar Marg',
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

async function createUdhaar(
  shop: SeededShop,
  customerId: string,
  amountMinor: number,
  key: string,
  issueDate: string,
  dueDate: string,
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

/**
 * Strictly asserts universal Khata ledger reconciliation plus per-payment
 * and per-receivable conservation for a customer.
 */
async function assertFullConservationAndReconciliation(shopId: string, customerId: string) {
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const customerObjId = new mongoose.Types.ObjectId(customerId);
  const [ledger, recs, payments] = await Promise.all([
    CustomerLedgerEntryModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerReceivableModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
    CustomerPaymentModel.find({ shopId: shopObjId, customerId: customerObjId }).lean(),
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
  };
}

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET = 'customers-19c3-integration-test-secret-32-chars';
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
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Phase 19C.3 — Customer Collections, Opening Jama & Advance Allocation', () => {
  it('records CASH, UPI, BANK_TRANSFER, CHEQUE collections with manual verification, receipt numbers, idempotency, and duplicate UTR protection', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    const custARes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ name: 'Multi Method Buyer', phone: '9855110001' });
    const custAId = custARes.body.customer.id as string;
    await enableCreditAndManualUdhaar(shopA, custAId, 500_000);
    await createUdhaar(shopA, custAId, 100_000, 'mm-rec-1', '2026-12-01', '2026-12-20');

    const custBRes = await request(app)
      .post(`/api/v1/shops/${shopB.shopId}/customers`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`)
      .send({ name: 'Shop B Buyer', phone: '9855110002' });
    const custBId = custBRes.body.customer.id as string;

    // 1. CASH recorded by CASHIER (counter verification, RECORDED)
    const cashRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.cashierToken}`)
      .send({
        amountMinor: 20_000,
        method: 'CASH',
        autoAllocateFifo: true,
        idempotencyKey: 'pay-cash-001',
      });
    expect(cashRes.status).toBe(201);
    expect(cashRes.body.payment.method).toBe('CASH');
    expect(cashRes.body.payment.verificationSource).toBe('CASH_COUNTER');
    expect(cashRes.body.payment.status).toBe('RECORDED');
    expect(cashRes.body.payment.receiptNumber).toMatch(/^RCP-\d{4}-\d{6}$/);
    expect(cashRes.body.allocationEvent).not.toBeNull();

    // Cashier is DENIED from reading full payment register / customer payments / advances
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/customers/payments`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(
            `/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments/${cashRes.body.payment.id}`,
          )
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/advances`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
      ).status,
    ).toBe(403);

    // 2. UPI recorded manually (never gateway-verified) with idempotency replay & changed-payload 409
    const upiPayload = {
      amountMinor: 15_000,
      method: 'UPI',
      referenceNo: 'utr 9988 7766 55',
      autoAllocateFifo: true,
      idempotencyKey: 'pay-upi-001',
    };
    const upiRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.managerToken}`)
      .send(upiPayload);
    expect(upiRes.status).toBe(201);
    expect(upiRes.body.payment.verificationSource).toBe('MANUAL_ENTRY');
    expect(upiRes.body.payment.status).toBe('RECORDED_MANUAL');

    const upiReplay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.managerToken}`)
      .send(upiPayload);
    expect(upiReplay.status).toBe(200);
    expect(upiReplay.header['idempotent-replayed']).toBe('true');
    expect(upiReplay.body.payment.id).toBe(upiRes.body.payment.id);

    const upiChanged = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.managerToken}`)
      .send({ ...upiPayload, amountMinor: 16_000 });
    expect(upiChanged.status).toBe(409);
    expect(upiChanged.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Duplicate UTR (case/space normalized) rejected with 409 DUPLICATE_PAYMENT_REFERENCE
    const dupUtr = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        amountMinor: 5_000,
        method: 'UPI',
        referenceNo: 'UTR9988776655',
        idempotencyKey: 'pay-upi-dup-utr',
      });
    expect(dupUtr.status).toBe(409);
    expect(dupUtr.body.error.code).toBe('DUPLICATE_PAYMENT_REFERENCE');

    // Same reference allowed on a different method or different shop
    const bankSameRef = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        amountMinor: 10_000,
        method: 'BANK_TRANSFER',
        referenceNo: 'UTR9988776655',
        bankName: 'HDFC Bank',
        autoAllocateFifo: true,
        idempotencyKey: 'pay-bank-001',
      });
    expect(bankSameRef.status).toBe(201);
    expect(bankSameRef.body.payment.verificationSource).toBe('MANUAL_ENTRY');
    expect(bankSameRef.body.payment.status).toBe('RECORDED_MANUAL');

    const shopBSameUtr = await request(app)
      .post(`/api/v1/shops/${shopB.shopId}/customers/${custBId}/payments`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`)
      .send({
        amountMinor: 5_000,
        method: 'UPI',
        referenceNo: 'UTR9988776655',
        idempotencyKey: 'pay-shopb-upi-001',
      });
    expect(shopBSameUtr.status).toBe(201);

    // 3. CHEQUE requires referenceNo (400 without, 201 with)
    const chequeMissingRef = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        amountMinor: 10_000,
        method: 'CHEQUE',
        idempotencyKey: 'pay-cheque-no-ref',
      });
    expect(chequeMissingRef.status).toBe(400);

    const chequeRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        amountMinor: 10_000,
        method: 'CHEQUE',
        referenceNo: 'CHQ-445566',
        chequeDate: '2026-12-29',
        bankName: 'SBI',
        autoAllocateFifo: true,
        idempotencyKey: 'pay-cheque-001',
      });
    expect(chequeRes.status).toBe(201);
    expect(chequeRes.body.payment.verificationSource).toBe('MANUAL_ENTRY');
    expect(chequeRes.body.payment.status).toBe('RECORDED_MANUAL');

    // OPENING_ADVANCE cannot be smuggled through normal payment endpoint
    const smuggleRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        amountMinor: 5_000,
        method: 'OPENING_ADVANCE',
        idempotencyKey: 'pay-smuggle-opening',
      });
    expect(smuggleRes.status).toBe(400);

    // Verify all 4 receipts in Shop A are unique & conserved
    const listRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/customers/${custAId}/payments`)
      .set('Authorization', `Bearer ${shopA.managerToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.total).toBe(4);
    expect(listRes.body.summary.collectedTotalMinor).toBe(55_000);
    const receipts = new Set(
      listRes.body.items.map((p: { receiptNumber: string }) => p.receiptNumber),
    );
    expect(receipts.size).toBe(4);

    const rec = await assertFullConservationAndReconciliation(shopA.shopId, custAId);
    expect(rec.openRecSum).toBe(45_000);
    expect(rec.ledgerSum).toBe(45_000);
  });

  it('supports FIFO, explicit multi-invoice allocation, unallocated advances, gross-exposure isolation, multiple allocation events, and durable idempotency', async () => {
    const shop = await seedShop('a');
    const custRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'FIFO Advance Buyer', phone: '9855110010' });
    const custId = custRes.body.customer.id as string;
    await enableCreditAndManualUdhaar(shop, custId, 100_000);

    // Create 3 receivables with intentionally out-of-order dueDates:
    // recLate (due 2027-02-10, 40,000), recEarliest (due 2027-01-05, 30,000), recMid (due 2027-01-20, 20,000)
    // Total gross exposure = 90,000 (available = 10,000)
    const recLate = await createUdhaar(
      shop,
      custId,
      40_000,
      'fifo-rec-1',
      '2026-12-01',
      '2027-02-10',
    );
    const recEarliest = await createUdhaar(
      shop,
      custId,
      30_000,
      'fifo-rec-2',
      '2026-12-10',
      '2027-01-05',
    );
    const recMid = await createUdhaar(
      shop,
      custId,
      20_000,
      'fifo-rec-3',
      '2026-12-05',
      '2027-01-20',
    );

    // 1. Unallocated advance of 25,000 (CUSTOMER_ADVANCE ledger entry; NO receivable touched!)
    const advRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 25_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'adv-create-001',
      });
    expect(advRes.status).toBe(201);
    const advPaymentId = advRes.body.payment.id as string;
    expect(advRes.body.payment.allocatedTotalMinor).toBe(0);
    expect(advRes.body.payment.unallocatedAdvanceMinor).toBe(25_000);
    expect(advRes.body.allocationEvent).toBeNull();

    // Unallocated advance MUST NOT reduce gross exposure or increase available credit!
    const summaryWithAdv = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/summary`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(summaryWithAdv.status).toBe(200);
    expect(summaryWithAdv.body.summary.credit.grossOutstandingMinor).toBe(90_000);
    expect(summaryWithAdv.body.summary.credit.unallocatedAdvanceMinor).toBe(25_000);
    expect(summaryWithAdv.body.summary.credit.netBalanceMinor).toBe(65_000);
    expect(summaryWithAdv.body.summary.credit.availableCreditMinor).toBe(10_000);

    const advListRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/advances`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(advListRes.status).toBe(200);
    expect(advListRes.body.totalUnallocatedAdvanceMinor).toBe(25_000);
    expect(advListRes.body.items).toHaveLength(1);

    // Track ledger count before allocating advance: allocating MUST create ZERO ledger entries!
    const ledgerCountBeforeAlloc = await CustomerLedgerEntryModel.countDocuments({
      shopId: new mongoose.Types.ObjectId(shop.shopId),
      customerId: new mongoose.Types.ObjectId(custId),
    });

    // 2. First explicit allocation on advance: 10,000 -> recMid (leaves 15,000 advance)
    const alloc1 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${advPaymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        allocations: [{ receivableId: recMid, amountMinor: 10_000 }],
        idempotencyKey: 'adv-alloc-key-1',
      });
    expect(alloc1.status).toBe(201);
    expect(alloc1.body.payment.allocatedTotalMinor).toBe(10_000);
    expect(alloc1.body.payment.unallocatedAdvanceMinor).toBe(15_000);

    // Idempotent retry of alloc1 replays 200
    const alloc1Replay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${advPaymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        allocations: [{ receivableId: recMid, amountMinor: 10_000 }],
        idempotencyKey: 'adv-alloc-key-1',
      });
    expect(alloc1Replay.status).toBe(200);
    expect(alloc1Replay.header['idempotent-replayed']).toBe('true');

    // Changed payload with same allocation key -> 409 IDEMPOTENCY_KEY_REUSED
    const alloc1Changed = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${advPaymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        allocations: [{ receivableId: recLate, amountMinor: 10_000 }],
        idempotencyKey: 'adv-alloc-key-1',
      });
    expect(alloc1Changed.status).toBe(409);
    expect(alloc1Changed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Over-allocation exceeding remaining advance (15,000) -> 409 INSUFFICIENT_ADVANCE
    const overAdv = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${advPaymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        allocations: [{ receivableId: recLate, amountMinor: 16_000 }],
        idempotencyKey: 'adv-alloc-over',
      });
    expect(overAdv.status).toBe(409);
    expect(overAdv.body.error.code).toBe('INSUFFICIENT_ADVANCE');

    // 3. Second legitimate allocation on the SAME payment using FIFO (15,000 -> recEarliest!)
    const alloc2 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${advPaymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        autoAllocateFifo: true,
        idempotencyKey: 'adv-alloc-key-2',
      });
    expect(alloc2.status).toBe(201);
    expect(alloc2.body.payment.allocatedTotalMinor).toBe(25_000);
    expect(alloc2.body.payment.unallocatedAdvanceMinor).toBe(0);
    expect(alloc2.body.allocationEvent.allocations[0].receivableId).toBe(recEarliest);
    expect(alloc2.body.allocationEvent.allocations[0].allocatedMinor).toBe(15_000);

    // Zero new ledger entries were created by allocations!
    const ledgerCountAfterAlloc = await CustomerLedgerEntryModel.countDocuments({
      shopId: new mongoose.Types.ObjectId(shop.shopId),
      customerId: new mongoose.Types.ObjectId(custId),
    });
    expect(ledgerCountAfterAlloc).toBe(ledgerCountBeforeAlloc);

    // Payment detail shows both immutable append-only allocation events in order
    const payDetail = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${advPaymentId}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(payDetail.status).toBe(200);
    expect(payDetail.body.allocationEvents).toHaveLength(2);
    expect(payDetail.body.payment.allocations).toHaveLength(2);

    // 4. Direct multi-invoice FIFO payment (50,000 -> clears recEarliest 15,000, recMid 10,000, takes 25,000 of recLate)
    const fifoPay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 50_000,
        method: 'UPI',
        referenceNo: 'FIFO-MULTI-001',
        autoAllocateFifo: true,
        idempotencyKey: 'pay-fifo-multi',
      });
    expect(fifoPay.status).toBe(201);
    expect(fifoPay.body.payment.allocatedTotalMinor).toBe(50_000);
    expect(fifoPay.body.payment.unallocatedAdvanceMinor).toBe(0);

    const [earliestDoc, midDoc, lateDoc] = await Promise.all([
      CustomerReceivableModel.findById(recEarliest).lean(),
      CustomerReceivableModel.findById(recMid).lean(),
      CustomerReceivableModel.findById(recLate).lean(),
    ]);
    expect(earliestDoc?.status).toBe('SETTLED');
    expect(earliestDoc?.outstandingMinor).toBe(0);
    expect(midDoc?.status).toBe('SETTLED');
    expect(midDoc?.outstandingMinor).toBe(0);
    expect(lateDoc?.status).toBe('PARTIALLY_PAID');
    expect(lateDoc?.outstandingMinor).toBe(15_000);

    // 5. Overpaying a single receivable with explicit allocation rejected, leaving advance intact
    const explicitOverpay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 20_000,
        method: 'CASH',
        allocations: [{ receivableId: recLate, amountMinor: 16_000 }],
        idempotencyKey: 'pay-over-rec',
      });
    expect(explicitOverpay.status).toBe(400);
    expect(explicitOverpay.body.error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    const rec = await assertFullConservationAndReconciliation(shop.shopId, custId);
    expect(rec.openRecSum).toBe(15_000);
    expect(rec.advSum).toBe(0);
    expect(rec.ledgerSum).toBe(15_000);
  });

  it('enforces Owner-only negative opening Jama on create and standalone endpoint, prevents duplicates, and excludes migrations from collection KPIs', async () => {
    const shop = await seedShop('a');

    // Manager & Cashier DENIED from creating negative opening Jama on POST /customers
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shop.shopId}/customers`)
          .set('Authorization', `Bearer ${shop.managerToken}`)
          .send({
            name: 'Mgr Jama Fail',
            phone: '9855110021',
            openingBalanceMinor: 30_000,
            openingBalanceDirection: 'CREDIT_RECEIVABLE',
            openingBalanceReason: 'Manager should be denied',
          })
      ).status,
    ).toBe(403);

    // Owner creates new customer with negative opening Jama atomically
    const newCustJama = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .set('Idempotency-Key', 'cust-open-jama-001')
      .send({
        name: 'Opening Jama Customer',
        phone: '9855110022',
        openingBalanceMinor: 40_000,
        openingBalanceDirection: 'CREDIT_RECEIVABLE',
        openingBalanceReason: 'Advance deposit migrated from paper khata',
      });
    expect(newCustJama.status).toBe(201);
    const jamaCustId = newCustJama.body.customer.id as string;
    expect(newCustJama.body.customer.grossOutstandingMinor).toBe(0);
    expect(newCustJama.body.customer.unallocatedAdvanceMinor).toBe(40_000);
    expect(newCustJama.body.customer.netBalanceMinor).toBe(-40_000);

    // Idempotent retry replays 200 without duplicating customer/payment/ledger
    const newCustJamaReplay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .set('Idempotency-Key', 'cust-open-jama-001')
      .send({
        name: 'Opening Jama Customer',
        phone: '9855110022',
        openingBalanceMinor: 40_000,
        openingBalanceDirection: 'CREDIT_RECEIVABLE',
        openingBalanceReason: 'Advance deposit migrated from paper khata',
      });
    expect(newCustJamaReplay.status).toBe(200);
    expect(newCustJamaReplay.header['idempotent-replayed']).toBe('true');
    expect(newCustJamaReplay.body.customer.id).toBe(jamaCustId);

    // No negative receivable ever created!
    expect(
      await CustomerReceivableModel.countDocuments({
        shopId: new mongoose.Types.ObjectId(shop.shopId),
        customerId: new mongoose.Types.ObjectId(jamaCustId),
      }),
    ).toBe(0);

    // Standalone POST /opening-jama blocked on customer that already has opening balance
    const dupOpenJama = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${jamaCustId}/opening-jama`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 10_000,
        reason: 'Duplicate opening Jama attempt',
        idempotencyKey: 'open-jama-dup-001',
      });
    expect(dupOpenJama.status).toBe(409);
    expect(dupOpenJama.body.error.code).toBe('OPENING_BALANCE_IMMUTABLE');

    // Existing customer without opening balance: test Manager/Cashier 403, missing reason 400, Owner 201
    const plainCust = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'Plain Customer', phone: '9855110023' });
    const plainCustId = plainCust.body.customer.id as string;

    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shop.shopId}/customers/${plainCustId}/opening-jama`)
          .set('Authorization', `Bearer ${shop.managerToken}`)
          .send({
            amountMinor: 20_000,
            reason: 'Manager denied',
            idempotencyKey: 'open-jama-mgr-deny',
          })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shop.shopId}/customers/${plainCustId}/opening-jama`)
          .set('Authorization', `Bearer ${shop.cashierToken}`)
          .send({
            amountMinor: 20_000,
            reason: 'Cashier denied',
            idempotencyKey: 'open-jama-cash-deny',
          })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shop.shopId}/customers/${plainCustId}/opening-jama`)
          .set('Authorization', `Bearer ${shop.ownerToken}`)
          .send({
            amountMinor: 20_000,
            reason: 'x',
            idempotencyKey: 'open-jama-bad-reason',
          })
      ).status,
    ).toBe(400);

    const standaloneJama = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${plainCustId}/opening-jama`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 25_000,
        reason: 'Migrated advance from register B',
        idempotencyKey: 'open-jama-standalone-001',
      });
    expect(standaloneJama.status).toBe(201);
    expect(standaloneJama.body.payment.method).toBe('OPENING_ADVANCE');
    expect(standaloneJama.body.payment.verificationSource).toBe('OPENING_MIGRATION');
    expect(standaloneJama.body.payment.unallocatedAdvanceMinor).toBe(25_000);

    // Record one real CASH collection (12,000) & verify collection KPI excludes OPENING_MIGRATION!
    const realCash = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${plainCustId}/payments`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        amountMinor: 12_000,
        method: 'CASH',
        idempotencyKey: 'real-cash-kpi-check',
      });
    expect(realCash.status).toBe(201);

    const shopPayments = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/payments?excludeNonCollections=true`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(shopPayments.status).toBe(200);
    expect(shopPayments.body.total).toBe(1);
    expect(shopPayments.body.summary.collectedTotalMinor).toBe(12_000);
    expect(shopPayments.body.summary.excludedOpeningMigrationMinor).toBe(65_000);

    // Allocating OPENING_ADVANCE against a new receivable transfers effect with ZERO extra ledger row!
    await enableCreditAndManualUdhaar(shop, jamaCustId, 100_000);
    const newRecId = await createUdhaar(
      shop,
      jamaCustId,
      15_000,
      'jama-settle-rec',
      '2026-12-20',
      '2027-01-05',
    );
    const jamaAdvRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${jamaCustId}/advances`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(jamaAdvRes.body.openingMigrationAdvanceMinor).toBe(40_000);
    const jamaPayId = jamaAdvRes.body.items[0].id as string;

    const allocJama = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${jamaCustId}/payments/${jamaPayId}/allocate`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        allocations: [{ receivableId: newRecId, amountMinor: 15_000 }],
        idempotencyKey: 'alloc-opening-jama-001',
      });
    expect(allocJama.status).toBe(201);
    expect(allocJama.body.payment.unallocatedAdvanceMinor).toBe(25_000);

    const r1 = await assertFullConservationAndReconciliation(shop.shopId, jamaCustId);
    expect(r1.ledgerSum).toBe(-25_000);
    expect(r1.openRecSum).toBe(0);
    expect(r1.advSum).toBe(25_000);
    const r2 = await assertFullConservationAndReconciliation(shop.shopId, plainCustId);
    expect(r2.ledgerSum).toBe(-37_000);
  });

  it('serializes concurrent advance allocations and concurrent payment collections, enforces cross-shop/cross-customer isolation, and rolls back atomically on failures', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    const c1Res = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ name: 'Race Buyer', phone: '9855110031' });
    const c2Res = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ name: 'Other Buyer', phone: '9855110032' });
    const c1Id = c1Res.body.customer.id as string;
    const c2Id = c2Res.body.customer.id as string;
    await enableCreditAndManualUdhaar(shopA, c1Id, 200_000);

    const recId = await createUdhaar(shopA, c1Id, 50_000, 'race-rec-1', '2026-12-01', '2027-01-10');

    // Concurrent payment recording generates unique sequential receipt numbers
    const [p1, p2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/payments`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`)
        .send({
          amountMinor: 10_000,
          method: 'CASH',
          idempotencyKey: 'conc-pay-1',
        }),
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/payments`)
        .set('Authorization', `Bearer ${shopA.managerToken}`)
        .send({
          amountMinor: 10_000,
          method: 'UPI',
          referenceNo: 'CONC-UPI-001',
          idempotencyKey: 'conc-pay-2',
        }),
    ]);
    expect([p1.status, p2.status]).toEqual([201, 201]);
    expect(p1.body.payment.receiptNumber).not.toBe(p2.body.payment.receiptNumber);

    // Concurrent allocation race on the SAME 10,000-paise advance pool: two requests for 6,000 paise -> strictly [201, 409]!
    const targetPayId = p1.body.payment.id as string;
    const [a1, a2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/payments/${targetPayId}/allocate`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`)
        .send({
          allocations: [{ receivableId: recId, amountMinor: 6_000 }],
          idempotencyKey: 'conc-alloc-1',
        }),
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/payments/${targetPayId}/allocate`)
        .set('Authorization', `Bearer ${shopA.managerToken}`)
        .send({
          allocations: [{ receivableId: recId, amountMinor: 6_000 }],
          idempotencyKey: 'conc-alloc-2',
        }),
    ]);
    expect([a1.status, a2.status].sort()).toEqual([201, 409]);

    // Cross-customer (same shop) & cross-shop ownership violations -> 404 NOT_FOUND
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/customers/${c2Id}/payments/${targetPayId}`)
          .set('Authorization', `Bearer ${shopA.ownerToken}`)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${c2Id}/payments/${targetPayId}/allocate`)
          .set('Authorization', `Bearer ${shopA.ownerToken}`)
          .send({
            allocations: [{ receivableId: recId, amountMinor: 1_000 }],
            idempotencyKey: 'cross-cust-alloc',
          })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopB.shopId}/customers/${c1Id}/payments`)
          .set('Authorization', `Bearer ${shopB.ownerToken}`)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopB.shopId}/customers/${c1Id}/advances`)
          .set('Authorization', `Bearer ${shopB.ownerToken}`)
      ).status,
    ).toBe(404);

    // Atomic rollbacks on payment, allocation-event, and ledger failures
    const before = await assertFullConservationAndReconciliation(shopA.shopId, c1Id);

    const paySpy = vi
      .spyOn(CustomerPaymentModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated payment create failure'));
    try {
      const failPay = await request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/payments`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`)
        .send({
          amountMinor: 5_000,
          method: 'CASH',
          autoAllocateFifo: true,
          idempotencyKey: 'rollback-pay-fail',
        });
      expect(failPay.status).toBe(500);
    } finally {
      paySpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shopA.shopId, c1Id)).toEqual(before);

    const ledgerSpy = vi
      .spyOn(CustomerLedgerEntryModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated ledger create failure'));
    try {
      const failLedger = await request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${c1Id}/payments`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`)
        .send({
          amountMinor: 5_000,
          method: 'CASH',
          autoAllocateFifo: true,
          idempotencyKey: 'rollback-ledger-fail',
        });
      expect(failLedger.status).toBe(500);
    } finally {
      ledgerSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shopA.shopId, c1Id)).toEqual(before);

    const eventSpy = vi
      .spyOn(CustomerAllocationEventModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated allocation event create failure'));
    try {
      const failEvent = await request(app)
        .post(
          `/api/v1/shops/${shopA.shopId}/customers/${c1Id}/payments/${p2.body.payment.id}/allocate`,
        )
        .set('Authorization', `Bearer ${shopA.ownerToken}`)
        .send({
          allocations: [{ receivableId: recId, amountMinor: 3_000 }],
          idempotencyKey: 'rollback-event-fail',
        });
      expect(failEvent.status).toBe(500);
    } finally {
      eventSpy.mockRestore();
    }
    expect(await assertFullConservationAndReconciliation(shopA.shopId, c1Id)).toEqual(before);
  });
});
