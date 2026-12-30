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
import { CUSTOMER_INSIGHT_THRESHOLDS } from '../src/modules/customers/customers-aging.service.js';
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
    `c19c7-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `97770000${num}1`,
  );
  const manager = await registerUser(
    `c19c7-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `97770000${num}2`,
  );
  const cashier = await registerUser(
    `c19c7-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `97770000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Aging Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `97770001${num}1`,
      address: '22 Bazaar Lane',
      city: 'Jaipur',
      state: 'Rajasthan',
      pincode: '302001',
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

async function createCustomer(
  shop: SeededShop,
  payload: Record<string, unknown>,
  idemKey: string,
): Promise<string> {
  const res = await request(app)
    .post(`/api/v1/shops/${shop.shopId}/customers`)
    .set('Authorization', `Bearer ${shop.ownerToken}`)
    .set('Idempotency-Key', idemKey)
    .send(payload);
  expect(res.status).toBe(201);
  return res.body.customer.id as string;
}

async function createUdhaar(
  shop: SeededShop,
  customerId: string,
  amountMinor: number,
  dueDate: string,
  reason: string,
  idempotencyKey: string,
): Promise<string> {
  const res = await request(app)
    .post(`/api/v1/shops/${shop.shopId}/customers/${customerId}/udhaar`)
    .set('Authorization', `Bearer ${shop.ownerToken}`)
    .send({ amountMinor, dueDate, reason, idempotencyKey });
  expect(res.status).toBe(201);
  return res.body.receivable.id as string;
}

async function updateCreditLimit(
  shop: SeededShop,
  customerId: string,
  creditLimitMinor: number | null,
  reason: string,
): Promise<void> {
  const res = await request(app)
    .patch(`/api/v1/shops/${shop.shopId}/customers/${customerId}/credit-limit`)
    .set('Authorization', `Bearer ${shop.ownerToken}`)
    .send({ creditEnabled: true, creditLimitMinor, reason });
  expect(res.status).toBe(200);
}

async function snapshotCollections() {
  const names = [
    'customers',
    'customerReceivables',
    'customerPayments',
    'customerAllocationEvents',
    'customerLedgerEntries',
    'customerCounters',
    'shopCreditPolicies',
  ] as const;
  const result: Record<string, unknown[]> = {};
  for (const name of names) {
    result[name] = await mongoose.connection.collection(name).find({}).sort({ _id: 1 }).toArray();
  }
  return result;
}

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET = 'customers-19c7-integration-test-secret-32-chars';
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

// Use asOfDate = 2027-04-02 so all 9 boundary dueDates (>= 2027-01-01) are valid
// future-dated API receivables relative to the current date (2026-12-29):
//   +1d  -> 2027-04-03 (NOT_DUE)
//    0d  -> 2027-04-02 (NOT_DUE)
//   -1d  -> 2027-04-01 (1_30)
//   -30d -> 2027-03-03 (1_30)
//   -31d -> 2027-03-02 (31_60)
//   -60d -> 2027-02-01 (31_60)
//   -61d -> 2027-01-31 (61_90)
//   -90d -> 2027-01-02 (61_90)
//   -91d -> 2027-01-01 (90_PLUS)
const AS_OF = '2027-04-02';

describe('Checkpoint 19C.7 — Customer Aging, Overview KPIs & Rule-Based Insights', () => {
  it('computes exact inclusive IST dueDate aging bucket boundaries and handles filters/pagination cleanly', async () => {
    const shop = await seedShop('a');
    await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ allowStandaloneManualUdhaar: true });

    const custBoundary = await createCustomer(
      shop,
      {
        name: 'Boundary Kirana',
        phone: '9777100001',
        creditEnabled: true,
        creditLimitMinor: 2_000_000,
      },
      'a19c7-b-cust',
    );

    // NOT_DUE: future (2027-04-03) + due today (2027-04-02)
    await createUdhaar(shop, custBoundary, 1_000, '2027-04-03', 'Future due', 'a19c7-d-fut');
    await createUdhaar(shop, custBoundary, 2_000, '2027-04-02', 'Due today', 'a19c7-d-tod');
    // 1_30: 1d (2027-04-01) + 30d (2027-03-03)
    await createUdhaar(shop, custBoundary, 3_000, '2027-04-01', '1d overdue', 'a19c7-d-01');
    await createUdhaar(shop, custBoundary, 4_000, '2027-03-03', '30d overdue', 'a19c7-d-30');
    // 31_60: 31d (2027-03-02) + 60d (2027-02-01)
    await createUdhaar(shop, custBoundary, 5_000, '2027-03-02', '31d overdue', 'a19c7-d-31');
    await createUdhaar(shop, custBoundary, 6_000, '2027-02-01', '60d overdue', 'a19c7-d-60');
    // 61_90: 61d (2027-01-31) + 90d (2027-01-02)
    await createUdhaar(shop, custBoundary, 7_000, '2027-01-31', '61d overdue', 'a19c7-d-61');
    await createUdhaar(shop, custBoundary, 8_000, '2027-01-02', '90d overdue', 'a19c7-d-90');
    // 90_PLUS: 91d (2027-01-01)
    await createUdhaar(shop, custBoundary, 9_000, '2027-01-01', '91d overdue', 'a19c7-d-91');

    // Second customer: NOT_DUE only (must be excluded by overdueOnly=true)
    const custNotDue = await createCustomer(
      shop,
      {
        name: 'Punctual Trader',
        phone: '9777100002',
        creditEnabled: true,
        creditLimitMinor: 100_000,
        openingBalanceMinor: 15_000,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        openingBalanceReason: 'Opening Baaki not yet due',
        openingDueDate: '2027-04-20',
      },
      'a19c7-nd-cust',
    );

    const res = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.asOfDate).toBe(AS_OF);
    expect(res.body.totals).toEqual({
      notDueMinor: 18_000, // 1,000 + 2,000 + 15,000
      notDueCount: 3,
      days1To30Minor: 7_000, // 3,000 + 4,000
      days1To30Count: 2,
      days31To60Minor: 11_000, // 5,000 + 6,000
      days31To60Count: 2,
      days61To90Minor: 15_000, // 7,000 + 8,000
      days61To90Count: 2,
      days90PlusMinor: 9_000, // 9,000
      days90PlusCount: 1,
    });
    expect(res.body.totalGrossOutstandingMinor).toBe(60_000);
    expect(res.body.totalOverdueMinor).toBe(42_000);
    expect(res.body.totalNotDueMinor).toBe(18_000);
    expect(res.body.totalOpenReceivablesCount).toBe(10);
    expect(res.body.total).toBe(2);

    // Oldest dueDate sorts first -> Boundary Kirana first
    const firstRow = res.body.items[0];
    expect(firstRow.customerId).toBe(custBoundary);
    expect(firstRow.totalOutstandingMinor).toBe(45_000);
    expect(firstRow.overdueOutstandingMinor).toBe(42_000);
    expect(firstRow.oldestDueDate).toBe('2027-01-01');
    expect(firstRow.oldestOverdueDueDate).toBe('2027-01-01');
    expect(firstRow.maxDaysPastDue).toBe(91);
    expect(firstRow.openReceivablesCount).toBe(9);
    expect(firstRow.overdueReceivablesCount).toBe(7);

    // Second row (NOT_DUE only) must have oldestOverdueDueDate: null and maxDaysPastDue: 0
    const secondRow = res.body.items[1];
    expect(secondRow.customerId).toBe(custNotDue);
    expect(secondRow.oldestOverdueDueDate).toBeNull();
    expect(secondRow.maxDaysPastDue).toBe(0);

    // overdueOnly=true excludes Punctual Trader while preserving shop-wide totals
    const overdueOnly = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=${AS_OF}&overdueOnly=true`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(overdueOnly.status).toBe(200);
    expect(overdueOnly.body.total).toBe(1);
    expect(overdueOnly.body.items[0].customerId).toBe(custBoundary);
    expect(overdueOnly.body.totalGrossOutstandingMinor).toBe(60_000);

    // bucket=90_PLUS filters strictly to Boundary Kirana
    const b90 = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=${AS_OF}&bucket=90_PLUS`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(b90.status).toBe(200);
    expect(b90.body.total).toBe(1);
    expect(b90.body.items[0].customerId).toBe(custBoundary);

    // search + pagination
    const searched = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=${AS_OF}&search=punctual`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(searched.status).toBe(200);
    expect(searched.body.total).toBe(1);
    expect(searched.body.items[0].customerId).toBe(custNotDue);
    expect(searched.body.totalGrossOutstandingMinor).toBe(60_000);

    const paged = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=${AS_OF}&page=2&limit=1`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(paged.status).toBe(200);
    expect(paged.body.total).toBe(2);
    expect(paged.body.totalPages).toBe(2);
    expect(paged.body.items).toHaveLength(1);
    expect(paged.body.items[0].customerId).toBe(custNotDue);

    // Invalid params -> 400
    const badDate = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=2026-02-30`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(badDate.status).toBe(400);

    const badBucket = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=${AS_OF}&bucket=UNKNOWN`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(badBucket.status).toBe(400);
  });

  it('maintains accounting accuracy across partial payments, settlements, adjustments, reversals, and separate advances', async () => {
    const shop = await seedShop('a');
    await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ allowStandaloneManualUdhaar: true });

    const custId = await createCustomer(
      shop,
      {
        name: 'Khata Precision',
        phone: '9777200001',
        creditEnabled: true,
        creditLimitMinor: 500_000,
      },
      'a19c7-acc-cust',
    );

    // Settled receivable (must be excluded from aging)
    const recSettled = await createUdhaar(
      shop,
      custId,
      10_000,
      '2027-01-01',
      'Old settled bill',
      'a19c7-acc-r1',
    );
    const paySettled = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        amountMinor: 10_000,
        method: 'CASH',
        allocations: [{ receivableId: recSettled, amountMinor: 10_000 }],
        idempotencyKey: 'a19c7-acc-p1',
      });
    expect(paySettled.status).toBe(201);

    // Partially paid receivable (20,000 - 7,000 = 13,000), due 2027-03-14 (19d past 2027-04-02 -> 1_30)
    const recPartial = await createUdhaar(
      shop,
      custId,
      20_000,
      '2027-03-14',
      'Partial bill',
      'a19c7-acc-r2',
    );
    const payPartial = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        amountMinor: 7_000,
        method: 'CASH',
        allocations: [{ receivableId: recPartial, amountMinor: 7_000 }],
        idempotencyKey: 'a19c7-acc-p2',
      });
    expect(payPartial.status).toBe(201);

    // Credit adjustment reducing recPartial by 3,000 -> 10,000 remaining
    const adjRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'CREDIT_RECEIVABLE',
        amountMinor: 3_000,
        targetReceivableId: recPartial,
        reason: 'Damaged pack waiver',
        idempotencyKey: 'a19c7-acc-adj1',
      });
    expect(adjRes.status).toBe(201);

    // Paid receivable whose payment is then REVERSED -> MUST reopen in 61_90 bucket (2027-01-17 = 75d past 2027-04-02)
    const recReopened = await createUdhaar(
      shop,
      custId,
      15_000,
      '2027-01-17',
      'Reopened via reversal',
      'a19c7-acc-r3',
    );
    const payRev = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        amountMinor: 15_000,
        method: 'UPI',
        referenceNo: 'UPI-BOUNCE-19C7',
        allocations: [{ receivableId: recReopened, amountMinor: 15_000 }],
        idempotencyKey: 'a19c7-acc-p3',
      });
    expect(payRev.status).toBe(201);
    const revRes = await request(app)
      .post(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/payments/${payRev.body.payment.id}/reverse`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Cheque/UPI bounced', idempotencyKey: 'a19c7-acc-rev1' });
    expect(revRes.status).toBe(200);

    // Unallocated advance (25,000) -> MUST stay separate from gross receivables
    const advRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 25_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'a19c7-acc-adv1',
      });
    expect(advRes.status).toBe(201);

    const aging = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(aging.status).toBe(200);
    expect(aging.body.total).toBe(1);
    expect(aging.body.totalOpenReceivablesCount).toBe(2); // recPartial + recReopened only
    expect(aging.body.totalGrossOutstandingMinor).toBe(25_000); // 10,000 + 15,000 (advance NOT subtracted)
    expect(aging.body.totals.days1To30Minor).toBe(10_000); // recPartial (2027-03-14, 19d)
    expect(aging.body.totals.days61To90Minor).toBe(15_000); // recReopened (2027-01-17, 75d)
    expect(aging.body.items[0].unallocatedAdvanceMinor).toBe(25_000);
  });

  it('computes overview KPIs accurately including null limits, grace days, archived, and advance-only customers', async () => {
    const shop = await seedShop('a');
    await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        allowStandaloneManualUdhaar: true,
        defaultCreditLimitMinor: null,
        overdueGraceDays: 5,
        overdueAction: 'BLOCK',
      });

    // 1. Customer issued 60,000 then limit lowered to 50,000 -> exceeds limit, AND past 5-day grace (due 2027-03-24 = 9d)
    const cExceeded = await createCustomer(
      shop,
      {
        name: 'Over Limit Co',
        phone: '9777300001',
        creditEnabled: true,
        creditLimitMinor: 100_000,
      },
      'a19c7-ov-c1',
    );
    await createUdhaar(
      shop,
      cExceeded,
      60_000,
      '2027-03-24',
      'Over limit and grace',
      'a19c7-ov-r1',
    );
    await updateCreditLimit(shop, cExceeded, 50_000, 'Reduced credit limit after review');
    // Also holds advance (30,000) -> does NOT offset gross exposure
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${cExceeded}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 30_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'a19c7-ov-adv1',
      });

    // 2. Customer issued 20,000 then limit set to NULL (both customer & policy null) AND overdue within grace (due 2027-03-30 = 3d <= 5d)
    const cNullLimit = await createCustomer(
      shop,
      {
        name: 'Null Limit Within Grace',
        phone: '9777300002',
        creditEnabled: true,
        creditLimitMinor: 100_000,
      },
      'a19c7-ov-c2',
    );
    await createUdhaar(shop, cNullLimit, 20_000, '2027-03-30', 'Within 5d grace', 'a19c7-ov-r2');
    await updateCreditLimit(shop, cNullLimit, null, 'Cleared limit to test null handling');

    // 3. Advance-only customer (not counted in customersWithDuesCount)
    const cAdvOnly = await createCustomer(
      shop,
      { name: 'Advance Only', phone: '9777300003', creditEnabled: false },
      'a19c7-ov-c3',
    );
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${cAdvOnly}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 12_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'a19c7-ov-adv2',
      });

    // 4. Archived customer
    const cArch = await createCustomer(
      shop,
      { name: 'Archived Guy', phone: '9777300004', creditEnabled: false },
      'a19c7-ov-c4',
    );
    const archRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${cArch}/archive`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(archRes.status).toBe(200);

    // 5. On-hold customer
    const cHold = await createCustomer(
      shop,
      { name: 'On Hold Guy', phone: '9777300005', creditEnabled: false },
      'a19c7-ov-c5',
    );
    await CustomerModel.updateOne({ _id: cHold }, { $set: { status: 'ON_HOLD' } });

    const ovBlock = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/overview?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(ovBlock.status).toBe(200);
    expect(ovBlock.body).toMatchObject({
      asOfDate: AS_OF,
      totalCustomers: 5,
      activeCustomers: 3,
      onHoldCustomers: 1,
      archivedCustomers: 1,
      customersWithDuesCount: 2,
      customersWithOverdueCount: 2,
      totalGrossOutstandingMinor: 80_000,
      totalOverdueMinor: 80_000,
      totalNotDueMinor: 0,
      totalOpenReceivablesCount: 2,
      totalUnallocatedAdvanceMinor: 42_000, // 30,000 + 12,000
      customersWithAdvancesCount: 2,
      creditEnabledCustomersCount: 2,
      customersExceedingCreditLimitCount: 1, // cExceeded ONLY; cNullLimit handled safely without throwing
      customersBlockedDueToOverdueCount: 1, // cExceeded ONLY (9d > 5d grace); cNullLimit is 3d <= 5d
    });

    // Switch overdueAction -> WARN: customersBlockedDueToOverdueCount MUST become 0
    await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ overdueAction: 'WARN' });

    const ovWarn = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/overview?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(ovWarn.status).toBe(200);
    expect(ovWarn.body.customersBlockedDueToOverdueCount).toBe(0);
    expect(ovWarn.body.customersExceedingCreditLimitCount).toBe(1);
  });

  it('generates deterministic, deduplicated, explainable rule-based insights with mutually exclusive limit alerts', async () => {
    const shop = await seedShop('a');
    await request(app)
      .put(`/api/v1/shops/${shop.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ allowStandaloneManualUdhaar: true });

    // Customer A: issued 550,000 total then limit lowered to 400,000 -> exceeds limit,
    // >= 500,000 gross, 2 overdue bills (2027-01-27 = 65d -> CRITICAL; 2027-02-27 = 34d),
    // 100% overdue ratio, plus unallocated advance
    const custA = await createCustomer(
      shop,
      {
        name: 'Alpha Heavy',
        phone: '9777400001',
        creditEnabled: true,
        creditLimitMinor: 1_000_000,
      },
      'a19c7-in-ca',
    );
    await createUdhaar(shop, custA, 350_000, '2027-01-27', '65d overdue bill', 'a19c7-in-ra1');
    await createUdhaar(shop, custA, 200_000, '2027-02-27', '34d overdue bill', 'a19c7-in-ra2');
    await updateCreditLimit(shop, custA, 400_000, 'Lowered limit below exposure');
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custA}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 50_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'a19c7-in-adva',
      });

    // Customer B: approaching limit (80% of 100,000 = 80,000), single 35d overdue bill (2027-02-26 -> WARNING)
    const custB = await createCustomer(
      shop,
      {
        name: 'Beta Approaching',
        phone: '9777400002',
        creditEnabled: true,
        creditLimitMinor: 100_000,
      },
      'a19c7-in-cb',
    );
    await createUdhaar(shop, custB, 80_000, '2027-02-26', '35d overdue bill', 'a19c7-in-rb1');

    const res = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/insights?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.thresholds.highOutstandingMinor).toBe(
      CUSTOMER_INSIGHT_THRESHOLDS.HIGH_OUTSTANDING_MINOR,
    );

    const items = res.body.items as Array<{
      type: string;
      severity: string;
      customerId: string;
      suggestedAction: string;
    }>;

    // Deduplication check: unique (type, customerId)
    const keys = items.map((i) => `${i.type}:${i.customerId}`);
    expect(new Set(keys).size).toBe(keys.length);

    // Ordering check: all CRITICAL before WARNING before INFO
    const rank = { CRITICAL: 0, WARNING: 1, INFO: 2 } as const;
    for (let i = 1; i < items.length; i++) {
      expect(rank[items[i]!.severity as keyof typeof rank]).toBeGreaterThanOrEqual(
        rank[items[i - 1]!.severity as keyof typeof rank],
      );
    }

    // Customer A insights: MUST have EXCEEDED (NOT APPROACHING), CRITICAL overdue, HIGH_OUTSTANDING, MULTIPLE_OVERDUE, HIGH_OVERDUE_PROPORTION, UNALLOCATED_ADVANCE_AVAILABLE
    const aTypes = new Set(items.filter((i) => i.customerId === custA).map((i) => i.type));
    expect(aTypes.has('CREDIT_LIMIT_EXCEEDED')).toBe(true);
    expect(aTypes.has('CREDIT_LIMIT_APPROACHING')).toBe(false);
    expect(aTypes.has('SIGNIFICANT_OVERDUE_BALANCE')).toBe(true);
    expect(aTypes.has('HIGH_OUTSTANDING_EXPOSURE')).toBe(true);
    expect(aTypes.has('MULTIPLE_OVERDUE_RECEIVABLES')).toBe(true);
    expect(aTypes.has('HIGH_OVERDUE_PROPORTION')).toBe(true);
    expect(aTypes.has('UNALLOCATED_ADVANCE_AVAILABLE')).toBe(true);

    // Customer B insights: MUST have APPROACHING (NOT EXCEEDED)
    const bTypes = new Set(items.filter((i) => i.customerId === custB).map((i) => i.type));
    expect(bTypes.has('CREDIT_LIMIT_APPROACHING')).toBe(true);
    expect(bTypes.has('CREDIT_LIMIT_EXCEEDED')).toBe(false);
    expect(bTypes.has('SIGNIFICANT_OVERDUE_BALANCE')).toBe(true);

    // Informational only: no wa.me or URLs
    for (const item of items) {
      expect(item.suggestedAction).not.toMatch(/wa\.me|https?:\/\//i);
    }

    // Filters: severity=CRITICAL, type=UNALLOCATED_ADVANCE_AVAILABLE, limit=2
    const crit = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/insights?asOfDate=${AS_OF}&severity=CRITICAL`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(crit.status).toBe(200);
    expect(crit.body.items.length).toBe(2); // SIGNIFICANT_OVERDUE_BALANCE + CREDIT_LIMIT_EXCEEDED on custA
    expect(crit.body.items.every((i: { severity: string }) => i.severity === 'CRITICAL')).toBe(
      true,
    );

    const byType = await request(app)
      .get(
        `/api/v1/shops/${shop.shopId}/customers/insights?asOfDate=${AS_OF}&type=UNALLOCATED_ADVANCE_AVAILABLE`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(byType.status).toBe(200);
    expect(byType.body.total).toBe(1);
    expect(byType.body.items[0].customerId).toBe(custA);

    const limited = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/insights?asOfDate=${AS_OF}&limit=2`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(limited.status).toBe(200);
    expect(limited.body.items).toHaveLength(2);
    expect(limited.body.total).toBe(res.body.total);

    // Invalid filters -> 400
    for (const q of ['asOfDate=bad-date', 'severity=EXTREME', 'type=MADE_UP_RULE']) {
      const bad = await request(app)
        .get(`/api/v1/shops/${shop.shopId}/customers/insights?${q}`)
        .set('Authorization', `Bearer ${shop.ownerToken}`);
      expect(bad.status).toBe(400);
    }
  });

  it('enforces RBAC, cross-shop tenant isolation, and strict read-only behavior across collections', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    await request(app)
      .put(`/api/v1/shops/${shopA.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ allowStandaloneManualUdhaar: true });
    await request(app)
      .put(`/api/v1/shops/${shopB.shopId}/customers/policy`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`)
      .send({ allowStandaloneManualUdhaar: true });

    const custA = await createCustomer(
      shopA,
      {
        name: 'Shop A Secret',
        phone: '9777500001',
        creditEnabled: true,
        creditLimitMinor: 1_000_000,
      },
      'a19c7-sec-ca',
    );
    await createUdhaar(shopA, custA, 600_000, '2027-01-01', 'Shop A big overdue', 'a19c7-sec-ra');
    await updateCreditLimit(shopA, custA, 10_000, 'Lower limit after Udhaar');

    // Snapshot BEFORE read-only requests
    const before = await snapshotCollections();

    for (const endpoint of ['aging', 'overview', 'insights']) {
      // SHOP_OWNER and MANAGER allowed
      const ownerRes = await request(app)
        .get(`/api/v1/shops/${shopA.shopId}/customers/${endpoint}?asOfDate=${AS_OF}`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`);
      expect(ownerRes.status).toBe(200);

      const mgrRes = await request(app)
        .get(`/api/v1/shops/${shopA.shopId}/customers/${endpoint}?asOfDate=${AS_OF}`)
        .set('Authorization', `Bearer ${shopA.managerToken}`);
      expect(mgrRes.status).toBe(200);

      // CASHIER denied 403
      const cashRes = await request(app)
        .get(`/api/v1/shops/${shopA.shopId}/customers/${endpoint}?asOfDate=${AS_OF}`)
        .set('Authorization', `Bearer ${shopA.cashierToken}`);
      expect(cashRes.status).toBe(403);

      // Cross-shop access denied 403
      const crossRes = await request(app)
        .get(`/api/v1/shops/${shopB.shopId}/customers/${endpoint}?asOfDate=${AS_OF}`)
        .set('Authorization', `Bearer ${shopA.ownerToken}`);
      expect(crossRes.status).toBe(403);
    }

    // Shop B sees zero Shop A data
    const bAging = await request(app)
      .get(`/api/v1/shops/${shopB.shopId}/customers/aging?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`);
    expect(bAging.status).toBe(200);
    expect(bAging.body.total).toBe(0);
    expect(bAging.body.totalGrossOutstandingMinor).toBe(0);

    const bOv = await request(app)
      .get(`/api/v1/shops/${shopB.shopId}/customers/overview?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`);
    expect(bOv.status).toBe(200);
    expect(bOv.body.totalCustomers).toBe(0);

    const bIns = await request(app)
      .get(`/api/v1/shops/${shopB.shopId}/customers/insights?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`);
    expect(bIns.status).toBe(200);
    expect(bIns.body.total).toBe(0);

    // Snapshot AFTER read-only requests: strictly unchanged!
    const after = await snapshotCollections();
    expect(after).toEqual(before);
  });

  it('uses default policy values in memory without creating a ShopCreditPolicy document for a shop without one', async () => {
    const shop = await seedShop('a');
    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);
    const ownerObjId = new mongoose.Types.ObjectId(shop.ownerUserId);

    // Confirm no ShopCreditPolicy document exists before requests.
    expect(await ShopCreditPolicyModel.countDocuments({ shopId: shopObjId })).toBe(0);

    // Seed two credit-enabled customers directly via Mongoose (avoiding POST /customers, which lazily creates policy):
    // 1) Null limit, 1 day past due (2027-04-01 vs AS_OF 2027-04-02), high gross (550,000 paise):
    //    - Under DEFAULT_SHOP_CREDIT_POLICY (defaultCreditLimitMinor: null, overdueGraceDays: 0, overdueAction: 'BLOCK'):
    //      * MUST NOT count as exceeding credit limit (null != unlimited and null != exceeding).
    //      * MUST count as blocked due to overdue (1d > 0 grace days with BLOCK action).
    //      * MUST trigger HIGH_OUTSTANDING_EXPOSURE & HIGH_OVERDUE_PROPORTION, NOT limit alerts.
    // 2) Explicit limit 100,000, gross 120,000, due today (2027-04-02 -> NOT_DUE):
    //    - MUST count as exceeding credit limit.
    //    - MUST NOT count as blocked due to overdue (0d past due).
    const [custNullLimit, custOverLimit] = await CustomerModel.create([
      {
        shopId: shopObjId,
        customerCode: 'CUST-90001',
        name: 'Default Policy Null Limit',
        phone: '9777600001',
        creditEnabled: true,
        creditLimitMinor: null,
        createdBy: ownerObjId,
      },
      {
        shopId: shopObjId,
        customerCode: 'CUST-90002',
        name: 'Default Policy Over Limit',
        phone: '9777600002',
        creditEnabled: true,
        creditLimitMinor: 100_000,
        createdBy: ownerObjId,
      },
    ]);

    await CustomerReceivableModel.create([
      {
        shopId: shopObjId,
        customerId: custNullLimit!._id,
        receivableNumber: 'RCV-90001',
        sourceType: 'MANUAL_UDHAAR',
        issueDate: '2027-03-17',
        dueDate: '2027-04-01',
        principalMinor: 550_000,
        paidMinor: 0,
        returnedMinor: 0,
        adjustedDownMinor: 0,
        outstandingMinor: 550_000,
        status: 'OPEN',
        reason: 'Synthetic overdue receivable for default policy test',
        idempotencyKey: 'a19c7-nopol-r1',
        requestHash: 'hash-nopol-r1',
        createdBy: ownerObjId,
      },
      {
        shopId: shopObjId,
        customerId: custOverLimit!._id,
        receivableNumber: 'RCV-90002',
        sourceType: 'MANUAL_UDHAAR',
        issueDate: '2027-03-18',
        dueDate: '2027-04-02',
        principalMinor: 120_000,
        paidMinor: 0,
        returnedMinor: 0,
        adjustedDownMinor: 0,
        outstandingMinor: 120_000,
        status: 'OPEN',
        reason: 'Synthetic due-today over-limit receivable',
        idempotencyKey: 'a19c7-nopol-r2',
        requestHash: 'hash-nopol-r2',
        createdBy: ownerObjId,
      },
    ]);

    // Confirm policy still does not exist and snapshot all collections BEFORE reporting calls.
    expect(await ShopCreditPolicyModel.countDocuments({ shopId: shopObjId })).toBe(0);
    const before = await snapshotCollections();
    expect(before.shopCreditPolicies).toEqual([]);

    const agingRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/aging?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(agingRes.status).toBe(200);
    expect(agingRes.body.totalGrossOutstandingMinor).toBe(670_000);
    expect(agingRes.body.totalOverdueMinor).toBe(550_000);
    expect(agingRes.body.totalNotDueMinor).toBe(120_000);

    const overviewRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/overview?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body).toMatchObject({
      asOfDate: AS_OF,
      totalCustomers: 2,
      activeCustomers: 2,
      customersWithDuesCount: 2,
      customersWithOverdueCount: 1,
      totalGrossOutstandingMinor: 670_000,
      totalOverdueMinor: 550_000,
      totalNotDueMinor: 120_000,
      creditEnabledCustomersCount: 2,
      customersExceedingCreditLimitCount: 1, // custOverLimit only; custNullLimit uses default null limit safely
      customersBlockedDueToOverdueCount: 1, // custNullLimit only (1d > default 0 grace with default BLOCK)
    });

    const insightsRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/insights?asOfDate=${AS_OF}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(insightsRes.status).toBe(200);
    const items = insightsRes.body.items as Array<{ type: string; customerId: string }>;

    const nullLimitTypes = new Set(
      items.filter((i) => i.customerId === custNullLimit!._id.toString()).map((i) => i.type),
    );
    expect(nullLimitTypes.has('CREDIT_LIMIT_EXCEEDED')).toBe(false);
    expect(nullLimitTypes.has('CREDIT_LIMIT_APPROACHING')).toBe(false);
    expect(nullLimitTypes.has('HIGH_OUTSTANDING_EXPOSURE')).toBe(true);
    expect(nullLimitTypes.has('HIGH_OVERDUE_PROPORTION')).toBe(true);

    const overLimitTypes = new Set(
      items.filter((i) => i.customerId === custOverLimit!._id.toString()).map((i) => i.type),
    );
    expect(overLimitTypes.has('CREDIT_LIMIT_EXCEEDED')).toBe(true);

    // Confirm policy document STILL does not exist and ALL collections remain strictly unchanged.
    expect(await ShopCreditPolicyModel.countDocuments({ shopId: shopObjId })).toBe(0);
    const after = await snapshotCollections();
    expect(after).toEqual(before);
  });
});
