import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
import {
  escapeCsvTextCell,
  formatIsoDateToIndian,
  formatPaiseAsDecimalInr,
} from '../src/modules/customers/customers-ledger.service.js';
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

async function seedShop(prefix: 'a' | 'b', shopName?: string): Promise<SeededShop> {
  const num = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `c19c6-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `98880000${num}1`,
  );
  const manager = await registerUser(
    `c19c6-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `98880000${num}2`,
  );
  const cashier = await registerUser(
    `c19c6-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `98880000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: shopName ?? `Ledger Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `98880001${num}1`,
      address: '10 Mandi Chowk',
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

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET = 'customers-19c6-integration-test-secret-32-chars';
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
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Checkpoint 19C.6 — Unified Customer Ledger, Statements & Formula-Safe CSV', () => {
  it('enforces RBAC, cross-shop isolation, and builds an accurate enriched multi-event ledger covering all 10 lifecycle scenarios', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    await request(app)
      .put(`/api/v1/shops/${shopA.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ allowStandaloneManualUdhaar: true });

    // 1. Opening Baaki (+50,000)
    const custRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .set('Idempotency-Key', 'l19-open-baaki')
      .send({
        name: 'Shree Ganesh Traders',
        phone: '9888110001',
        creditEnabled: true,
        creditLimitMinor: 500_000,
        openingBalanceMinor: 50_000,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        openingBalanceReason: 'Old khata book opening Baaki',
        openingDueDate: '2027-01-05',
      });
    expect(custRes.status).toBe(201);
    const custId = custRes.body.customer.id as string;

    // Seed an unrelated second customer in Shop A (must NEVER leak into custId's ledger!)
    const otherCustRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        name: 'Other Customer',
        phone: '9888110099',
        openingBalanceMinor: 99_900,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        openingBalanceReason: 'Unrelated opening balance',
      });
    expect(otherCustRes.status).toBe(201);

    // 2. Manual Udhaar (+30,000) -> running 80,000
    const udhaarRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custId}/udhaar`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        amountMinor: 30_000,
        dueDate: '2027-01-10',
        reason: 'Monthly ration credit',
        idempotencyKey: 'l19-udhaar-001',
      });
    expect(udhaarRes.status).toBe(201);
    const udhaarRecId = udhaarRes.body.receivable.id as string;

    // 3. Cash collection (-20,000 FIFO) -> running 60,000
    const cashPay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shopA.cashierToken}`)
      .send({
        amountMinor: 20_000,
        method: 'CASH',
        autoAllocateFifo: true,
        idempotencyKey: 'l19-cash-001',
      });
    expect(cashPay.status).toBe(201);

    // 4. UPI manual collection (-15,000 FIFO) -> running 45,000
    const upiPay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shopA.managerToken}`)
      .send({
        amountMinor: 15_000,
        method: 'UPI',
        referenceNo: 'UPI-LEDGER-001',
        autoAllocateFifo: true,
        idempotencyKey: 'l19-upi-001',
      });
    expect(upiPay.status).toBe(201);

    // 5. Partial explicit payment (-10,000 on udhaarRecId) -> running 35,000
    const partialPay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shopA.cashierToken}`)
      .send({
        amountMinor: 10_000,
        method: 'CASH',
        allocations: [{ receivableId: udhaarRecId, amountMinor: 10_000 }],
        idempotencyKey: 'l19-part-001',
      });
    expect(partialPay.status).toBe(201);

    // 6. Unallocated advance (-25,000) -> running 10,000
    const advPay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        amountMinor: 25_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'l19-adv-001',
      });
    expect(advPay.status).toBe(201);

    // 7. Allocate 10,000 from existing advance -> MUST create ZERO new ledger rows! (running stays 10,000)
    const allocAdv = await request(app)
      .post(
        `/api/v1/shops/${shopA.shopId}/customers/${custId}/payments/${advPay.body.payment.id}/allocate`,
      )
      .set('Authorization', `Bearer ${shopA.managerToken}`)
      .send({
        allocations: [{ receivableId: udhaarRecId, amountMinor: 10_000 }],
        idempotencyKey: 'l19-adv-alloc-001',
      });
    expect(allocAdv.status).toBe(201);

    // 8. Reverse UPI payment (+15,000 PAYMENT_REVERSAL) -> running 25,000
    const revRes = await request(app)
      .post(
        `/api/v1/shops/${shopA.shopId}/customers/${custId}/payments/${upiPay.body.payment.id}/reverse`,
      )
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ reason: 'UPI bounced at bank', idempotencyKey: 'l19-rev-upi-001' });
    expect(revRes.status).toBe(200);

    // 9. Debit adjustment (+12,000) -> running 37,000
    const debitAdj = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        direction: 'DEBIT_RECEIVABLE',
        amountMinor: 12_000,
        reason: 'Missed delivery charge',
        idempotencyKey: 'l19-adj-debit-001',
      });
    expect(debitAdj.status).toBe(201);

    // 10. Credit adjustment (-7,000 FIFO) -> running 30,000
    const creditAdj = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        direction: 'CREDIT_RECEIVABLE',
        amountMinor: 7_000,
        reason: 'Goodwill waiver',
        idempotencyKey: 'l19-adj-credit-001',
      });
    expect(creditAdj.status).toBe(201);

    // Authorization checks: Cashier 403 on all 3 endpoints; cross-shop 404 on all 3 endpoints
    for (const path of [
      `/api/v1/shops/${shopA.shopId}/customers/${custId}/ledger`,
      `/api/v1/shops/${shopA.shopId}/customers/${custId}/statement`,
      `/api/v1/shops/${shopA.shopId}/customers/${custId}/statement.csv`,
    ]) {
      expect(
        (await request(app).get(path).set('Authorization', `Bearer ${shopA.cashierToken}`)).status,
      ).toBe(403);
    }
    for (const path of [
      `/api/v1/shops/${shopB.shopId}/customers/${custId}/ledger`,
      `/api/v1/shops/${shopB.shopId}/customers/${custId}/statement`,
      `/api/v1/shops/${shopB.shopId}/customers/${custId}/statement.csv`,
    ]) {
      expect(
        (await request(app).get(path).set('Authorization', `Bearer ${shopB.ownerToken}`)).status,
      ).toBe(404);
    }

    // Manager & Owner fetch unified ledger
    const ledgerRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/customers/${custId}/ledger`)
      .set('Authorization', `Bearer ${shopA.managerToken}`);
    expect(ledgerRes.status).toBe(200);

    // Exactly 9 ledger rows (advance allocation added ZERO rows!)
    expect(ledgerRes.body.total).toBe(9);
    expect(ledgerRes.body.entries).toHaveLength(9);

    const runningSeq = ledgerRes.body.entries.map(
      (e: { runningBalanceMinor: number }) => e.runningBalanceMinor,
    );
    expect(runningSeq).toEqual([
      50_000, 80_000, 60_000, 45_000, 35_000, 10_000, 25_000, 37_000, 30_000,
    ]);

    // Verify enrichment on each specific entry type (zero N+1, zero leak)
    const rows = ledgerRes.body.entries;
    expect(rows[0].entryType).toBe('OPENING_BALANCE');
    expect(rows[0].debitMinor).toBe(50_000);
    expect(rows[0].creditMinor).toBe(0);
    expect(rows[0].receivableNumber).toMatch(/^REC-\d{4}-\d{6}$/);
    expect(rows[0].displayDate).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);

    expect(rows[1].entryType).toBe('CREDIT_SALE');
    expect(rows[1].receivableNumber).toBe(udhaarRes.body.receivable.receivableNumber);

    expect(rows[2].entryType).toBe('CUSTOMER_PAYMENT');
    expect(rows[2].debitMinor).toBe(0);
    expect(rows[2].creditMinor).toBe(20_000);
    expect(rows[2].receiptNumber).toBe(cashPay.body.payment.receiptNumber);

    expect(rows[5].entryType).toBe('CUSTOMER_ADVANCE');
    expect(rows[5].receiptNumber).toBe(advPay.body.payment.receiptNumber);

    expect(rows[6].entryType).toBe('PAYMENT_REVERSAL');
    expect(rows[6].signedAmountMinor).toBe(15_000);
    expect(rows[6].receiptNumber).toBe(upiPay.body.payment.receiptNumber);
    expect(rows[6].reversalNumber).toBe(revRes.body.reversal.reversalNumber);

    expect(rows[7].entryType).toBe('CREDIT_ADJUSTMENT');
    expect(rows[7].direction).toBe('DEBIT_RECEIVABLE');
    expect(rows[7].adjustmentNumber).toBe(debitAdj.body.adjustment.adjustmentNumber);
    expect(rows[7].receivableNumber).toMatch(/^REC-\d{4}-\d{6}$/);

    expect(rows[8].entryType).toBe('CREDIT_ADJUSTMENT');
    expect(rows[8].direction).toBe('CREDIT_RECEIVABLE');
    expect(rows[8].adjustmentNumber).toBe(creditAdj.body.adjustment.adjustmentNumber);
    expect(rows[8].receivableNumber).toBeNull();

    // Summary & reconciliation checks:
    // gross open = (50+30+12) - (20+10+10+7) = 45,000; active advance = 15,000; net = 30,000!
    expect(ledgerRes.body.summary).toMatchObject({
      openingBalanceMinor: 0,
      periodDebitMinor: 107_000,
      periodCreditMinor: 77_000,
      closingBalanceMinor: 30_000,
      totalTransactionCount: 9,
      currentGrossOutstandingMinor: 45_000,
      currentUnallocatedAdvanceMinor: 15_000,
      currentNetBalanceMinor: 30_000,
    });
    expect(ledgerRes.body.summary.reconciliation).toEqual({
      reconciled: true,
      ledgerBalanceMinor: 30_000,
      grossOutstandingMinor: 45_000,
      unallocatedAdvanceMinor: 15_000,
      subledgerBalanceMinor: 30_000,
      discrepancyMinor: 0,
    });

    // Structured statement matches ledger identically
    const stmtRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/customers/${custId}/statement`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.openingBalanceMinor).toBe(0);
    expect(stmtRes.body.closingBalanceMinor).toBe(30_000);
    expect(stmtRes.body.periodDebitMinor).toBe(107_000);
    expect(stmtRes.body.periodCreditMinor).toBe(77_000);
    expect(stmtRes.body.entries).toEqual(ledgerRes.body.entries);
    expect(stmtRes.body.truncated).toBe(false);
    expect(stmtRes.body.shop.id).toBe(shopA.shopId);
  });

  it('handles date-range opening/closing balances, empty ranges, validation, pagination stability, entryType filtering, and identical-timestamp tie-breaking', async () => {
    const shop = await seedShop('a');
    const custRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'Date Range Buyer', phone: '9888110010' });
    const custId = custRes.body.customer.id as string;
    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);
    const custObjId = new mongoose.Types.ObjectId(custId);
    const ownerObjId = new mongoose.Types.ObjectId(shop.ownerUserId);

    // Seed 5 entries across 3 dates, with 2 sharing the exact same createdAt timestamp!
    const tiedTime = new Date('2026-12-10T06:00:00.000Z');
    const entries = [
      {
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'OPENING_BALANCE',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 100_000,
        currency: 'INR',
        entryDate: '2026-12-01',
        sourceDocType: 'CUSTOMER',
        sourceDocId: custObjId,
        sourceDocRef: 'REC-001',
        notes: 'Dec 1 opening',
        createdBy: ownerObjId,
        createdAt: new Date('2026-12-01T05:00:00.000Z'),
      },
      {
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CREDIT_SALE',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 25_000,
        currency: 'INR',
        entryDate: '2026-12-10',
        sourceDocType: 'CUSTOMER_RECEIVABLE',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'REC-002',
        notes: 'Dec 10 tied A',
        createdBy: ownerObjId,
        createdAt: tiedTime,
      },
      {
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -40_000,
        currency: 'INR',
        entryDate: '2026-12-10',
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'RCP-001',
        notes: 'Dec 10 tied B',
        createdBy: ownerObjId,
        createdAt: tiedTime,
      },
      {
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CREDIT_ADJUSTMENT',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 10_000,
        currency: 'INR',
        entryDate: '2026-12-10',
        sourceDocType: 'CUSTOMER_ADJUSTMENT',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'ADJ-001',
        notes: 'Dec 10 later',
        createdBy: ownerObjId,
        createdAt: new Date('2026-12-10T08:00:00.000Z'),
      },
      {
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -20_000,
        currency: 'INR',
        entryDate: '2026-12-20',
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'RCP-002',
        notes: 'Dec 20 payment',
        createdBy: ownerObjId,
        createdAt: new Date('2026-12-20T05:00:00.000Z'),
      },
    ];
    await CustomerLedgerEntryModel.insertMany(entries);

    // Invalid date & fromDate > toDate rejected 400
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?fromDate=2026-02-30`)
          .set('Authorization', `Bearer ${shop.ownerToken}`)
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .get(
            `/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?fromDate=2026-12-20&toDate=2026-12-01`,
          )
          .set('Authorization', `Bearer ${shop.ownerToken}`)
      ).status,
    ).toBe(400);

    // Full ledger vs paginated (limit=2) produces IDENTICAL running balances
    const fullRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/ledger`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(fullRes.status).toBe(200);
    expect(fullRes.body.entries).toHaveLength(5);

    const p1 = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?limit=2&page=1`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    const p2 = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?limit=2&page=2`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    const p3 = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?limit=2&page=3`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);

    expect(p1.body.totalPages).toBe(3);
    expect([...p1.body.entries, ...p2.body.entries, ...p3.body.entries]).toEqual(
      fullRes.body.entries,
    );

    // Filtered range (2026-12-10 inclusive): opening = 100,000, debit = 35,000, credit = 40,000, closing = 95,000
    const dec10 = await request(app)
      .get(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?fromDate=2026-12-10&toDate=2026-12-10`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(dec10.status).toBe(200);
    expect(dec10.body.entries).toHaveLength(3);
    expect(dec10.body.summary.openingBalanceMinor).toBe(100_000);
    expect(dec10.body.summary.periodDebitMinor).toBe(35_000);
    expect(dec10.body.summary.periodCreditMinor).toBe(40_000);
    expect(dec10.body.summary.closingBalanceMinor).toBe(95_000);

    // Empty range between Dec 1 and Dec 10 preserves opening === closing === 100,000
    const emptyRange = await request(app)
      .get(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?fromDate=2026-12-05&toDate=2026-12-06`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(emptyRange.status).toBe(200);
    expect(emptyRange.body.entries).toHaveLength(0);
    expect(emptyRange.body.summary.openingBalanceMinor).toBe(100_000);
    expect(emptyRange.body.summary.closingBalanceMinor).toBe(100_000);

    // entryType filter preserves TRUE chronological runningBalanceMinor!
    const paymentsOnly = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?entryType=CUSTOMER_PAYMENT`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(paymentsOnly.status).toBe(200);
    expect(paymentsOnly.body.entries).toHaveLength(2);
    expect(paymentsOnly.body.entries[1].runningBalanceMinor).toBe(75_000);
  });

  it('neutralizes CSV formula injection (including leading whitespace/control chars), preserves exact numeric columns, and handles Unicode/commas/quotes/newlines', async () => {
    // Pure helper unit assertions
    expect(escapeCsvTextCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvTextCell('  =CMD()')).toBe("'  =CMD()");
    expect(escapeCsvTextCell('\t+1+1')).toBe("'\t+1+1");
    expect(escapeCsvTextCell('\u0000@evil')).toBe("'\u0000@evil");
    expect(escapeCsvTextCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvTextCell('Hello, "World"\nLine2')).toBe('"Hello, ""World""\nLine2"');
    expect(formatPaiseAsDecimalInr(12345)).toBe('123.45');
    expect(formatPaiseAsDecimalInr(-50)).toBe('-0.50');
    expect(formatIsoDateToIndian('2026-12-29')).toBe('29/12/2026');

    const shop = await seedShop('a', '=EVIL_SHOP, "Kirana"');
    const custRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        name: '  +राम किराना, "टेस्ट"',
        phone: '9888110020',
        openingBalanceMinor: 12_345,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        openingBalanceReason: '\u0000@FORMULA("hack")\nSecond line',
      });
    expect(custRes.status).toBe(201);
    const custId = custRes.body.customer.id as string;

    const csvRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/statement.csv`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.header['content-type']).toContain('text/csv; charset=utf-8');
    expect(csvRes.header['content-disposition']).toContain(
      'attachment; filename="customer-statement-',
    );

    const csv = csvRes.text;
    // Neutralized shop name, customer name, and narration
    // (Zod .trim() trims leading spaces on customer name, and escapeCsvTextCell neutralizes all formula prefixes)
    expect(csv).toContain(`"'=EVIL_SHOP, ""Kirana"""`);
    expect(csv).toContain(`"'+राम किराना, ""टेस्ट"""`);
    expect(csv).toContain(`"'\u0000@FORMULA(""hack"")\nSecond line"`);
    // Exact numeric columns preserved without leading apostrophe
    expect(csv).toContain(',123.45,0.00,12345,12345,0,123.45,12345');
    expect(csv).toContain('OPENING_BROUGHT_FORWARD');
    expect(csv).toContain('CLOSING_BALANCE');
  });

  it('orders backdated entries by canonical entryDate ASC -> createdAt ASC -> _id ASC with exact running balances and statement parity', async () => {
    const shop = await seedShop('a');
    const custRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'Backdated Ordering Buyer', phone: '9888110030' });
    const custId = custRes.body.customer.id as string;
    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);
    const custObjId = new mongoose.Types.ObjectId(custId);
    const ownerObjId = new mongoose.Types.ObjectId(shop.ownerUserId);

    // Entry A: inserted EARLIER (10:00Z), later business date (2026-12-20), +100,000 paise
    // Entry B: inserted LATER   (10:05Z), earlier business date (2026-12-10), -40,000 paise
    await CustomerLedgerEntryModel.insertMany([
      {
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CREDIT_SALE',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 100_000,
        currency: 'INR',
        entryDate: '2026-12-20',
        sourceDocType: 'CUSTOMER_RECEIVABLE',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'REC-BACKDATED-A',
        notes: 'Entry A (later entryDate, earlier createdAt)',
        createdBy: ownerObjId,
        createdAt: new Date('2026-12-29T10:00:00.000Z'),
      },
      {
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -40_000,
        currency: 'INR',
        entryDate: '2026-12-10',
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'RCP-BACKDATED-B',
        notes: 'Entry B (earlier entryDate, later createdAt)',
        createdBy: ownerObjId,
        createdAt: new Date('2026-12-29T10:05:00.000Z'),
      },
    ]);

    // Unfiltered ledger: B must appear before A with running balances [-40,000, +60,000]
    const unfiltered = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/ledger`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(unfiltered.status).toBe(200);
    expect(unfiltered.body.entries.map((e: { sourceDocRef: string }) => e.sourceDocRef)).toEqual([
      'RCP-BACKDATED-B',
      'REC-BACKDATED-A',
    ]);
    expect(
      unfiltered.body.entries.map((e: { runningBalanceMinor: number }) => e.runningBalanceMinor),
    ).toEqual([-40_000, 60_000]);

    // Filtered ledger (2026-12-15 to 2026-12-25): opening = -40,000, row A running = +60,000, closing = +60,000
    const filtered = await request(app)
      .get(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/ledger?fromDate=2026-12-15&toDate=2026-12-25`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.summary.openingBalanceMinor).toBe(-40_000);
    expect(filtered.body.summary.periodDebitMinor).toBe(100_000);
    expect(filtered.body.summary.periodCreditMinor).toBe(0);
    expect(filtered.body.summary.closingBalanceMinor).toBe(60_000);
    expect(filtered.body.entries).toHaveLength(1);
    expect(filtered.body.entries[0].sourceDocRef).toBe('REC-BACKDATED-A');
    expect(filtered.body.entries[0].runningBalanceMinor).toBe(60_000);

    // Statement parity for identical date range
    const stmt = await request(app)
      .get(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/statement?fromDate=2026-12-15&toDate=2026-12-25`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(stmt.status).toBe(200);
    expect(stmt.body.openingBalanceMinor).toBe(-40_000);
    expect(stmt.body.closingBalanceMinor).toBe(60_000);
    expect(stmt.body.entries).toEqual(filtered.body.entries);
  });

  it('breaks ties deterministically by _id ASC when entryDate and createdAt are identical regardless of insertion order', async () => {
    const shop = await seedShop('a');
    const custRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ name: 'Tie Breaker Buyer', phone: '9888110031' });
    const custId = custRes.body.customer.id as string;
    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);
    const custObjId = new mongoose.Types.ObjectId(custId);
    const ownerObjId = new mongoose.Types.ObjectId(shop.ownerUserId);

    const sameTime = new Date('2026-12-15T08:00:00.000Z');
    const idFirst = new mongoose.Types.ObjectId('640000000000000000000001');
    const idSecond = new mongoose.Types.ObjectId('640000000000000000000002');
    const idThird = new mongoose.Types.ObjectId('640000000000000000000003');

    // Insert intentionally OUT of _id order: idThird -> idFirst -> idSecond
    await CustomerLedgerEntryModel.insertMany([
      {
        _id: idThird,
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CREDIT_ADJUSTMENT',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 5_000,
        currency: 'INR',
        entryDate: '2026-12-15',
        sourceDocType: 'CUSTOMER_ADJUSTMENT',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'TIE-ID-3',
        notes: 'Third by _id (inserted first)',
        createdBy: ownerObjId,
        createdAt: sameTime,
      },
      {
        _id: idFirst,
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CREDIT_SALE',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 30_000,
        currency: 'INR',
        entryDate: '2026-12-15',
        sourceDocType: 'CUSTOMER_RECEIVABLE',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'TIE-ID-1',
        notes: 'First by _id (inserted second)',
        createdBy: ownerObjId,
        createdAt: sameTime,
      },
      {
        _id: idSecond,
        shopId: shopObjId,
        customerId: custObjId,
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -10_000,
        currency: 'INR',
        entryDate: '2026-12-15',
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId: new mongoose.Types.ObjectId(),
        sourceDocRef: 'TIE-ID-2',
        notes: 'Second by _id (inserted third)',
        createdBy: ownerObjId,
        createdAt: sameTime,
      },
    ]);

    const res = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/ledger`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.entries.map((e: { id: string }) => e.id)).toEqual([
      idFirst.toString(),
      idSecond.toString(),
      idThird.toString(),
    ]);
    expect(res.body.entries.map((e: { sourceDocRef: string }) => e.sourceDocRef)).toEqual([
      'TIE-ID-1',
      'TIE-ID-2',
      'TIE-ID-3',
    ]);
    expect(
      res.body.entries.map((e: { runningBalanceMinor: number }) => e.runningBalanceMinor),
    ).toEqual([30_000, 20_000, 25_000]);
  });
});
