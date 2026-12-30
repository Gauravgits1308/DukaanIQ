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
import { CustomerReminderLogModel } from '../src/modules/customers/customerReminderLog.model.js';
import {
  buildWhatsAppDraftUrl,
  buildWhatsAppReminderMessage,
  formatInrGroupedFromPaise,
  normalizeIndianWhatsAppPhone,
} from '../src/modules/customers/customers-reminders.service.js';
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

async function seedShop(
  prefix: 'a' | 'b',
  shopName = `Shree Laxmi Store ${prefix.toUpperCase()}`,
): Promise<SeededShop> {
  const num = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `c19c8-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `96660000${num}1`,
  );
  const manager = await registerUser(
    `c19c8-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `96660000${num}2`,
  );
  const cashier = await registerUser(
    `c19c8-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `96660000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: shopName,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `96660001${num}1`,
      address: '15 Main Market',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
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

  await request(app)
    .put(`/api/v1/shops/${shopId}/customers/policy`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ allowStandaloneManualUdhaar: true });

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

async function snapshotFinancialCollections() {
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
  process.env.JWT_ACCESS_SECRET = 'customers-19c8-integration-test-secret-32-chars';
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
    CustomerReminderLogModel.init(),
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
    mongoose.connection.collection('customerReminderLogs').deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

const AS_OF = '2027-04-10';

describe('Checkpoint 19C.8 — Pure WhatsApp Phone, INR Formatting & URL Safety Helpers', () => {
  it('normalizes valid Indian phone numbers and rejects missing or malformed values', () => {
    expect(normalizeIndianWhatsAppPhone('9876543210')).toBe('919876543210');
    expect(normalizeIndianWhatsAppPhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizeIndianWhatsAppPhone('00919876543210')).toBe('919876543210');
    expect(normalizeIndianWhatsAppPhone('919876543210')).toBe('919876543210');
    expect(normalizeIndianWhatsAppPhone('09876543210')).toBe('919876543210');
    expect(normalizeIndianWhatsAppPhone('(98765) 43210')).toBe('919876543210');

    expect(normalizeIndianWhatsAppPhone(null)).toBeNull();
    expect(normalizeIndianWhatsAppPhone('')).toBeNull();
    expect(normalizeIndianWhatsAppPhone('   ')).toBeNull();
    expect(normalizeIndianWhatsAppPhone('12345')).toBeNull();
    expect(normalizeIndianWhatsAppPhone('5876543210')).toBeNull();
    expect(normalizeIndianWhatsAppPhone('98765abc10')).toBeNull();
    expect(normalizeIndianWhatsAppPhone('+19876543210')).toBeNull();
    expect(normalizeIndianWhatsAppPhone('9876543210123')).toBeNull();
  });

  it('formats integer paise into exact Indian-grouped INR strings without float arithmetic', () => {
    expect(formatInrGroupedFromPaise(0)).toBe('₹0.00');
    expect(formatInrGroupedFromPaise(50)).toBe('₹0.50');
    expect(formatInrGroupedFromPaise(12_345)).toBe('₹123.45');
    expect(formatInrGroupedFromPaise(12_345_678)).toBe('₹1,23,456.78');
    expect(formatInrGroupedFromPaise(1_000_000_000)).toBe('₹1,00,00,000.00');
    expect(formatInrGroupedFromPaise(-5_050)).toBe('-₹50.50');
  });

  it('generates polite EN/HI messages with safe encoding and rejects invalid URL phone numbers', () => {
    const enMsg = buildWhatsAppReminderMessage({
      shopName: 'Shree Laxmi & Sons',
      customerName: 'Ramesh Kumar',
      amountMinor: 123_456,
      earliestDueDate: '2027-04-05',
      maxDaysPastDue: 5,
      category: 'OVERDUE_PAYMENT',
      language: 'en',
    });
    expect(enMsg).toContain('Ramesh Kumar');
    expect(enMsg).toContain('Shree Laxmi & Sons');
    expect(enMsg).toContain('₹1,234.56');
    expect(enMsg).toContain('05/04/2027');
    expect(enMsg).toContain('5 days past due');

    const hiMsg = buildWhatsAppReminderMessage({
      shopName: 'लक्ष्मी किराना',
      customerName: 'रमेश जी',
      amountMinor: 50_000,
      earliestDueDate: '2027-04-12',
      maxDaysPastDue: 0,
      category: 'UPCOMING_DUE',
      language: 'hi',
    });
    expect(hiMsg).toContain('रमेश जी');
    expect(hiMsg).toContain('लक्ष्मी किराना');
    expect(hiMsg).toContain('₹500.00');
    expect(hiMsg).toContain('12/04/2027');

    const url = buildWhatsAppDraftUrl('919876543210', enMsg);
    expect(url.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    expect(url).toContain(encodeURIComponent('&'));
    expect(decodeURIComponent(url.split('?text=')[1]!)).toBe(enMsg);

    expect(() => buildWhatsAppDraftUrl('12345', enMsg)).toThrow(/invalid or missing/i);
    expect(() => buildWhatsAppDraftUrl('', enMsg)).toThrow(/invalid or missing/i);
  });
});

describe('Checkpoint 19C.8 — Eligibility, Draft Generation, History, Lifecycle & Immutability', () => {
  it('computes OVERDUE_PAYMENT and UPCOMING_DUE eligibility accurately with exclusions and separate advances', async () => {
    const shop = await seedShop('a');

    // 1. Overdue customer with 2 overdue receivables + partial payment + credit adjustment + advance
    const custOverdue = await createCustomer(
      shop,
      {
        name: 'Overdue Trader',
        phone: '9666100001',
        creditEnabled: true,
        creditLimitMinor: 500_000,
      },
      'r19c8-el-c1',
    );
    const recOld1 = await createUdhaar(
      shop,
      custOverdue,
      20_000,
      '2027-04-02',
      '8d overdue',
      'r19c8-el-r1',
    );
    await createUdhaar(shop, custOverdue, 15_000, '2027-04-09', '1d overdue', 'r19c8-el-r2');
    // Pay 5,000 against recOld1 -> 15,000 left
    const p1 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custOverdue}/payments`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        amountMinor: 5_000,
        method: 'CASH',
        allocations: [{ receivableId: recOld1, amountMinor: 5_000 }],
        idempotencyKey: 'r19c8-el-p1',
      });
    expect(p1.status).toBe(201);
    // Adjust down 2,000 against recOld1 -> 13,000 left (total overdue = 13,000 + 15,000 = 28,000)
    const adj1 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custOverdue}/adjustments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        direction: 'CREDIT_RECEIVABLE',
        amountMinor: 2_000,
        targetReceivableId: recOld1,
        reason: 'Rate adjustment',
        idempotencyKey: 'r19c8-el-adj1',
      });
    expect(adj1.status).toBe(201);
    // Unallocated advance 40,000 (MUST NOT subtract from eligibleOutstandingMinor!)
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custOverdue}/payments`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        amountMinor: 40_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'r19c8-el-adv1',
      });

    // 2. Settled customer (MUST be excluded)
    const custSettled = await createCustomer(
      shop,
      {
        name: 'Settled Customer',
        phone: '9666100002',
        creditEnabled: true,
        creditLimitMinor: 100_000,
      },
      'r19c8-el-c2',
    );
    const recSettled = await createUdhaar(
      shop,
      custSettled,
      10_000,
      '2027-04-01',
      'Paid off',
      'r19c8-el-r3',
    );
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custSettled}/payments`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        amountMinor: 10_000,
        method: 'CASH',
        allocations: [{ receivableId: recSettled, amountMinor: 10_000 }],
        idempotencyKey: 'r19c8-el-p2',
      });

    // 3. Reversed payment reopens overdue bill (MUST be included)
    const custRev = await createCustomer(
      shop,
      {
        name: 'Reversed Customer',
        phone: '9666100003',
        creditEnabled: true,
        creditLimitMinor: 100_000,
      },
      'r19c8-el-c3',
    );
    const recRev = await createUdhaar(
      shop,
      custRev,
      12_000,
      '2027-04-05',
      'Bounced UPI',
      'r19c8-el-r4',
    );
    const pRev = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custRev}/payments`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        amountMinor: 12_000,
        method: 'UPI',
        referenceNo: 'UPI-REM-REV1',
        allocations: [{ receivableId: recRev, amountMinor: 12_000 }],
        idempotencyKey: 'r19c8-el-p3',
      });
    expect(pRev.status).toBe(201);
    const revRes = await request(app)
      .post(
        `/api/v1/shops/${shop.shopId}/customers/${custRev}/payments/${pRev.body.payment.id}/reverse`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Payment reversed by bank', idempotencyKey: 'r19c8-el-rev1' });
    expect(revRes.status).toBe(200);

    // 4. Upcoming due customer (due today 2027-04-10 + due 2027-04-13 = inside 3d window)
    const custUpcoming = await createCustomer(
      shop,
      {
        name: 'Upcoming Customer',
        phone: '9666100004',
        creditEnabled: true,
        creditLimitMinor: 100_000,
      },
      'r19c8-el-c4',
    );
    await createUdhaar(shop, custUpcoming, 9_000, '2027-04-10', 'Due today', 'r19c8-el-r5');
    await createUdhaar(shop, custUpcoming, 11_000, '2027-04-13', 'Due in 3d', 'r19c8-el-r6');
    // Beyond 3d window (2027-04-14) -> MUST be excluded when upcomingWindowDays=3
    await createUdhaar(shop, custUpcoming, 7_000, '2027-04-14', 'Due in 4d', 'r19c8-el-r7');

    // 5. Archived customer with NO balance (excluded) & raw invalid/missing phone customers (excluded)
    const custArch = await createCustomer(
      shop,
      { name: 'Archived Customer', phone: '9666100005', creditEnabled: false },
      'r19c8-el-c5',
    );
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custArch}/archive`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);

    const shopObjId = new mongoose.Types.ObjectId(shop.shopId);
    const ownerObjId = new mongoose.Types.ObjectId(shop.ownerUserId);
    const badPhoneCustId = new mongoose.Types.ObjectId();
    const missingPhoneCustId = new mongoose.Types.ObjectId();
    await mongoose.connection.collection('customers').insertMany([
      {
        _id: badPhoneCustId,
        shopId: shopObjId,
        customerCode: 'CUST-88801',
        name: 'Bad Phone Guy',
        phone: '12345',
        status: 'ACTIVE',
        creditEnabled: true,
        openingBalanceMinor: 0,
        creditGuardVersion: 0,
        createdBy: ownerObjId,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        _id: missingPhoneCustId,
        shopId: shopObjId,
        customerCode: 'CUST-88802',
        name: 'Missing Phone Guy',
        phone: null,
        status: 'ACTIVE',
        creditEnabled: true,
        openingBalanceMinor: 0,
        creditGuardVersion: 0,
        createdBy: ownerObjId,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    await CustomerReceivableModel.create([
      {
        shopId: shopObjId,
        customerId: badPhoneCustId,
        receivableNumber: 'RCV-88801',
        sourceType: 'MANUAL_UDHAAR',
        issueDate: '2027-03-20',
        dueDate: '2027-04-01',
        principalMinor: 50_000,
        outstandingMinor: 50_000,
        status: 'OPEN',
        reason: 'Bad phone test',
        idempotencyKey: 'r19c8-badphone-r1',
        requestHash: 'h-bp-1',
        createdBy: ownerObjId,
      },
      {
        shopId: shopObjId,
        customerId: missingPhoneCustId,
        receivableNumber: 'RCV-88802',
        sourceType: 'MANUAL_UDHAAR',
        issueDate: '2027-03-20',
        dueDate: '2027-04-01',
        principalMinor: 50_000,
        outstandingMinor: 50_000,
        status: 'OPEN',
        reason: 'Missing phone test',
        idempotencyKey: 'r19c8-missphone-r1',
        requestHash: 'h-mp-1',
        createdBy: ownerObjId,
      },
    ]);

    // Check OVERDUE_PAYMENT eligibility
    const overdueRes = await request(app)
      .get(
        `/api/v1/shops/${shop.shopId}/customers/reminders/eligible?category=OVERDUE_PAYMENT&asOfDate=${AS_OF}`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(overdueRes.status).toBe(200);
    expect(overdueRes.body.total).toBe(2); // custOverdue + custRev ONLY
    expect(overdueRes.body.items[0]).toMatchObject({
      customerId: custOverdue,
      normalizedDestinationPhone: '919666100001',
      category: 'OVERDUE_PAYMENT',
      eligibleOutstandingMinor: 28_000, // 13,000 + 15,000 (advance NOT subtracted)
      unallocatedAdvanceMinor: 40_000,
      receivablesCount: 2,
      earliestDueDate: '2027-04-02',
      maxDaysPastDue: 8,
    });
    expect(overdueRes.body.items[1]).toMatchObject({
      customerId: custRev,
      eligibleOutstandingMinor: 12_000,
      maxDaysPastDue: 5,
    });

    // Check UPCOMING_DUE eligibility (window = 3d -> 2027-04-10..2027-04-13)
    const upcomingRes = await request(app)
      .get(
        `/api/v1/shops/${shop.shopId}/customers/reminders/eligible?category=UPCOMING_DUE&asOfDate=${AS_OF}&upcomingWindowDays=3`,
      )
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(upcomingRes.status).toBe(200);
    expect(upcomingRes.body.total).toBe(1);
    expect(upcomingRes.body.items[0]).toMatchObject({
      customerId: custUpcoming,
      eligibleOutstandingMinor: 20_000, // 9,000 + 11,000 (7,000 on Apr 14 excluded)
      receivablesCount: 2,
      earliestDueDate: '2027-04-10',
      maxDaysPastDue: 0,
    });

    // Search + pagination + validation
    const badCat = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/reminders/eligible?category=BOGUS`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(badCat.status).toBe(400);

    const badWin = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/reminders/eligible?upcomingWindowDays=99`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(badWin.status).toBe(400);

    // Strictly zero reminder logs created by eligibility queries
    expect(await CustomerReminderLogModel.countDocuments({ shopId: shopObjId })).toBe(0);

    // Invalid & missing phone customers rejected on draft generation too
    const badDraft = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${badPhoneCustId.toString()}/reminders/draft`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        category: 'OVERDUE_PAYMENT',
        asOfDate: AS_OF,
        idempotencyKey: 'r19c8-badphone-draft',
      });
    expect(badDraft.status).toBe(400);

    const missDraft = await request(app)
      .post(
        `/api/v1/shops/${shop.shopId}/customers/${missingPhoneCustId.toString()}/reminders/draft`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        category: 'OVERDUE_PAYMENT',
        asOfDate: AS_OF,
        idempotencyKey: 'r19c8-missphone-draft',
      });
    expect(missDraft.status).toBe(400);

    // Archived customer rejected
    const archDraft = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custArch}/reminders/draft`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ category: 'OVERDUE_PAYMENT', asOfDate: AS_OF, idempotencyKey: 'r19c8-arch-draft' });
    expect(archDraft.status).toBe(409);

    // Settled customer rejected (zero eligible balance)
    const zeroDraft = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custSettled}/reminders/draft`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ category: 'OVERDUE_PAYMENT', asOfDate: AS_OF, idempotencyKey: 'r19c8-zero-draft' });
    expect(zeroDraft.status).toBe(409);
  });

  it('creates EN/HI drafts idempotently, handles concurrency & subsequent reminders, preserves immutable snapshots, and supports append-only mark-sent', async () => {
    const shop = await seedShop('a', 'Bharat Kirana Mart');
    const custId = await createCustomer(
      shop,
      { name: 'Suresh Verma', phone: '9666200001', creditEnabled: true, creditLimitMinor: 500_000 },
      'r19c8-dr-c1',
    );
    const recId = await createUdhaar(
      shop,
      custId,
      123_456,
      '2027-04-04',
      'Monthly ration',
      'r19c8-dr-r1',
    );

    // Snapshot financial collections BEFORE draft & mark-sent operations
    const beforeFinance = await snapshotFinancialCollections();

    // 1. Concurrent identical draft requests -> exactly 1 persisted row
    const [d1, d2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/draft`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          category: 'OVERDUE_PAYMENT',
          language: 'en',
          asOfDate: AS_OF,
          idempotencyKey: 'r19c8-draft-en-001',
        }),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/draft`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          category: 'OVERDUE_PAYMENT',
          language: 'en',
          asOfDate: AS_OF,
          idempotencyKey: 'r19c8-draft-en-001',
        }),
    ]);
    const statuses = [d1.status, d2.status].sort();
    expect(statuses).toEqual([200, 201]);
    const primary = d1.status === 201 ? d1.body : d2.body;
    const draftId = primary.reminder.id as string;
    expect(primary.reminder.eventType).toBe('DRAFT_GENERATED');
    expect(primary.reminder.status).toBe('DRAFT_GENERATED');
    expect(primary.reminder.deliveryVerified).toBe(false);
    expect(primary.reminder.manuallyMarkedSent).toBe(false);
    expect(primary.messageText).toContain('₹1,234.56');
    expect(primary.messageText).toContain('Bharat Kirana Mart');
    expect(primary.messageText).not.toContain(custId);
    expect(primary.messageText).not.toContain(recId);
    expect(primary.whatsappDraftUrl).toMatch(/^https:\/\/wa\.me\/919666200001\?text=/);

    // 2. Changed payload with reused idempotency key -> 409 IDEMPOTENCY_KEY_REUSED
    const conflictKey = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/draft`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        category: 'OVERDUE_PAYMENT',
        language: 'hi',
        asOfDate: AS_OF,
        idempotencyKey: 'r19c8-draft-en-001',
      });
    expect(conflictKey.status).toBe(409);
    expect(conflictKey.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // 3. Deliberate subsequent Hindi draft with NEW key -> 201 (2 distinct rows!)
    const hiDraft = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/draft`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        category: 'OVERDUE_PAYMENT',
        language: 'hi',
        asOfDate: AS_OF,
        idempotencyKey: 'r19c8-draft-hi-002',
      });
    expect(hiDraft.status).toBe(201);
    expect(hiDraft.body.language).toBe('hi');
    expect(hiDraft.body.messageText).toContain('₹1,234.56');
    expect(hiDraft.body.messageText).toContain('नमस्ते Suresh Verma');
    expect(hiDraft.body.reminder.deliveryVerified).toBe(false);

    // 4. Mark EN draft as manually sent (concurrent different keys -> only 1 succeeds!)
    const [ms1, ms2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/${draftId}/mark-sent`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({ notes: 'Sent manually via phone WhatsApp', idempotencyKey: 'r19c8-ms-key-001' }),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/${draftId}/mark-sent`)
        .set('Authorization', `Bearer ${shop.managerToken}`)
        .send({ notes: 'Duplicate mark attempt', idempotencyKey: 'r19c8-ms-key-002' }),
    ]);
    const msStatuses = [ms1.status, ms2.status].sort();
    expect(msStatuses).toEqual([201, 409]);
    const msWinner = ms1.status === 201 ? ms1 : ms2;
    const msWinnerKey = ms1.status === 201 ? 'r19c8-ms-key-001' : 'r19c8-ms-key-002';
    const msWinnerNote =
      ms1.status === 201 ? 'Sent manually via phone WhatsApp' : 'Duplicate mark attempt';
    expect(msWinner.body.reminder.eventType).toBe('MANUALLY_MARKED_SENT');
    expect(msWinner.body.reminder.status).toBe('MANUALLY_MARKED_SENT');
    expect(msWinner.body.reminder.deliveryVerified).toBe(false);
    expect(msWinner.body.reminder.sourceDraftId).toBe(draftId);

    // Identical mark-sent retry replays 200
    const msReplay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/${draftId}/mark-sent`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ notes: msWinnerNote, idempotencyKey: msWinnerKey });
    expect(msReplay.status).toBe(200);
    expect(msReplay.headers['idempotent-replayed']).toBe('true');

    // Cannot mark a MANUALLY_MARKED_SENT row as sent again
    const msOnChild = await request(app)
      .post(
        `/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/${msWinner.body.reminder.id}/mark-sent`,
      )
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ notes: 'Invalid nested mark', idempotencyKey: 'r19c8-ms-nested' });
    expect(msOnChild.status).toBe(400);

    // Check history (3 append-only rows: EN draft, HI draft, EN MANUALLY_MARKED_SENT)
    const hist = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders?page=1&limit=10`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(hist.status).toBe(200);
    expect(hist.body.total).toBe(3);
    const enDraftRow = (
      hist.body.items as Array<{
        id: string;
        manuallyMarkedSent: boolean;
        deliveryVerified: boolean;
      }>
    ).find((r) => r.id === draftId);
    expect(enDraftRow?.manuallyMarkedSent).toBe(true);
    expect(enDraftRow?.deliveryVerified).toBe(false);

    // Financial collections remain strictly unchanged across all reminder operations!
    const afterFinance = await snapshotFinancialCollections();
    expect(afterFinance).toEqual(beforeFinance);

    // Append-only immutability guard remains strictly active on CustomerReminderLogModel
    await expect(
      CustomerReminderLogModel.updateOne({ _id: draftId }, { $set: { notes: 'tampered' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(CustomerReminderLogModel.deleteOne({ _id: draftId })).rejects.toThrow(
      /append-only/i,
    );

    // After customer makes a partial payment, replaying EN draft MUST distinguish historical snapshot from live balance
    await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        amountMinor: 23_456,
        method: 'CASH',
        allocations: [{ receivableId: recId, amountMinor: 23_456 }],
        idempotencyKey: 'r19c8-post-pay-1',
      });
    const replayAfterPay = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/customers/${custId}/reminders/draft`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        category: 'OVERDUE_PAYMENT',
        language: 'en',
        asOfDate: AS_OF,
        idempotencyKey: 'r19c8-draft-en-001',
      });
    expect(replayAfterPay.status).toBe(200);
    expect(replayAfterPay.headers['idempotent-replayed']).toBe('true');
    expect(replayAfterPay.body.financialContext.draftAmountMinor).toBe(123_456); // immutable snapshot
    expect(replayAfterPay.body.financialContext.currentGrossOutstandingMinor).toBe(100_000); // live balance
  });

  it('enforces RBAC (Cashier denied 403), cross-shop isolation, and cross-customer isolation', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    const custA1 = await createCustomer(
      shopA,
      { name: 'Customer A1', phone: '9666300001', creditEnabled: true, creditLimitMinor: 100_000 },
      'r19c8-sec-ca1',
    );
    const custA2 = await createCustomer(
      shopA,
      { name: 'Customer A2', phone: '9666300002', creditEnabled: true, creditLimitMinor: 100_000 },
      'r19c8-sec-ca2',
    );
    await createUdhaar(shopA, custA1, 15_000, '2027-04-01', 'Overdue A1', 'r19c8-sec-ra1');

    const draftA1 = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/reminders/draft`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ category: 'OVERDUE_PAYMENT', asOfDate: AS_OF, idempotencyKey: 'r19c8-sec-dr1' });
    expect(draftA1.status).toBe(201);
    const draftId = draftA1.body.reminder.id as string;

    // CASHIER denied 403 on all 4 reminder endpoints
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/customers/reminders/eligible`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/reminders`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/reminders/draft`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
          .send({ idempotencyKey: 'r19c8-cash-dr' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/reminders/${draftId}/mark-sent`)
          .set('Authorization', `Bearer ${shopA.cashierToken}`)
          .send({ notes: 'Cashier denied', idempotencyKey: 'r19c8-cash-ms' })
      ).status,
    ).toBe(403);

    // Cross-shop caller denied 403
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopB.shopId}/customers/reminders/eligible`)
          .set('Authorization', `Bearer ${shopA.ownerToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/customers/${custA1}/reminders`)
          .set('Authorization', `Bearer ${shopB.ownerToken}`)
      ).status,
    ).toBe(403);

    // Cross-customer mark-sent within same shop denied 404
    const crossCust = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/customers/${custA2}/reminders/${draftId}/mark-sent`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({ notes: 'Wrong customer', idempotencyKey: 'r19c8-xcust-ms' });
    expect(crossCust.status).toBe(404);
  });
});
