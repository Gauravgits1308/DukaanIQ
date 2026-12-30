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
import { CategoryModel } from '../src/modules/inventory/category.model.js';
import { InventoryBalanceModel } from '../src/modules/inventory/inventoryBalance.model.js';
import { ProductModel } from '../src/modules/inventory/product.model.js';
import { StockMovementModel } from '../src/modules/inventory/stockMovement.model.js';
import { UnitModel } from '../src/modules/inventory/unit.model.js';
import { InvoiceModel } from '../src/modules/pos/invoice.model.js';
import { InvoiceCounterModel } from '../src/modules/pos/invoiceCounter.model.js';
import { PaymentModel } from '../src/modules/pos/payment.model.js';
import { ReturnModel } from '../src/modules/pos/return.model.js';
import { SaleModel } from '../src/modules/pos/sale.model.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;

interface SeededEnv {
  shopId: string;
  ownerToken: string;
  ownerUserId: string;
  managerToken: string;
  cashierToken: string;
  productId: string; // ₹100.00 (10,000 paise) inclusive GST 0% for exact clean math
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

async function seedShop(prefix: 'a' | 'b'): Promise<SeededEnv> {
  const num = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `p19d1-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `95550000${num}1`,
  );
  const manager = await registerUser(
    `p19d1-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `95550000${num}2`,
  );
  const cashier = await registerUser(
    `p19d1-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `95550000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `POS Credit Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `95550001${num}1`,
      address: '8 Bazaar Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      taxConfig: 'GST_REGULAR',
      gstin: prefix === 'a' ? '27AABCU9603R1ZM' : '27AABCU9603R1ZN',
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

  const catRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/categories`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'Staples' });
  expect(catRes.status).toBe(201);

  const unitRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/units`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'Bag', code: 'bag', allowFractional: false });
  expect(unitRes.status).toBe(201);

  const prodRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: 'Rice Bag 2kg',
      sku: `RICE-${prefix.toUpperCase()}-100`,
      categoryId: catRes.body.category.id,
      unitId: unitRes.body.unit.id,
      purchasePriceMinor: 8_000,
      mrpMinor: 11_000,
      sellingPriceMinor: 10_000, // ₹100.00
      gstPercent: 0,
      taxInclusive: true,
      openingStock: 100,
      lowStockThreshold: 5,
    });
  expect(prodRes.status).toBe(201);

  await request(app)
    .put(`/api/v1/shops/${shopId}/customers/policy`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      allowStandaloneManualUdhaar: true,
      defaultCreditLimitMinor: null,
      defaultCreditPeriodDays: 15,
      overdueGraceDays: 2,
      overdueAction: 'BLOCK',
      limitExceededAction: 'REQUIRE_OVERRIDE',
    });

  return {
    shopId,
    ownerToken: owner.token,
    ownerUserId: owner.userId,
    managerToken: manager.token,
    cashierToken: cashier.token,
    productId: prodRes.body.product.id as string,
  };
}

async function createCustomer(
  env: SeededEnv,
  payload: Record<string, unknown>,
  idemKey: string,
): Promise<string> {
  const res = await request(app)
    .post(`/api/v1/shops/${env.shopId}/customers`)
    .set('Authorization', `Bearer ${env.ownerToken}`)
    .set('Idempotency-Key', idemKey)
    .send(payload);
  expect(res.status).toBe(201);
  return res.body.customer.id as string;
}

async function assertUniversalReconciliation(shopId: string, customerId: string) {
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const custObjId = new mongoose.Types.ObjectId(customerId);
  const [ledgerRows, openRecs, activePayments] = await Promise.all([
    CustomerLedgerEntryModel.find({ shopId: shopObjId, customerId: custObjId }).lean(),
    CustomerReceivableModel.find({
      shopId: shopObjId,
      customerId: custObjId,
      status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
    }).lean(),
    CustomerPaymentModel.find({
      shopId: shopObjId,
      customerId: custObjId,
      status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
    }).lean(),
  ]);

  const ledgerSum = ledgerRows.reduce((s, r) => s + r.signedAmountMinor, 0);
  const grossRec = openRecs.reduce((s, r) => s + r.outstandingMinor, 0);
  const totalAdv = activePayments.reduce((s, p) => s + p.unallocatedAdvanceMinor, 0);

  expect(ledgerSum).toBe(grossRec - totalAdv);
  for (const rec of openRecs) {
    expect(rec.outstandingMinor).toBe(
      rec.principalMinor - rec.paidMinor - rec.returnedMinor - rec.adjustedDownMinor,
    );
  }
  for (const pay of activePayments) {
    expect(pay.allocatedTotalMinor + pay.unallocatedAdvanceMinor).toBe(pay.amountMinor);
  }
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'pos-credit-19d1-test-secret-key-at-least-32-chars';
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    UserModel.init(),
    AuthSessionModel.init(),
    ShopModel.init(),
    ShopMembershipModel.init(),
    CategoryModel.init(),
    UnitModel.init(),
    ProductModel.init(),
    InventoryBalanceModel.init(),
    StockMovementModel.init(),
    SaleModel.init(),
    InvoiceModel.init(),
    InvoiceCounterModel.init(),
    PaymentModel.init(),
    ReturnModel.init(),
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
  vi.restoreAllMocks();
  await Promise.all([
    mongoose.connection.collection('users').deleteMany({}),
    mongoose.connection.collection('authSessions').deleteMany({}),
    mongoose.connection.collection('shops').deleteMany({}),
    mongoose.connection.collection('shopMemberships').deleteMany({}),
    mongoose.connection.collection('categories').deleteMany({}),
    mongoose.connection.collection('units').deleteMany({}),
    mongoose.connection.collection('products').deleteMany({}),
    mongoose.connection.collection('inventoryBalances').deleteMany({}),
    mongoose.connection.collection('stockMovements').deleteMany({}),
    mongoose.connection.collection('sales').deleteMany({}),
    mongoose.connection.collection('invoices').deleteMany({}),
    mongoose.connection.collection('invoiceCounters').deleteMany({}),
    mongoose.connection.collection('payments').deleteMany({}),
    mongoose.connection.collection('returns').deleteMany({}),
    mongoose.connection.collection('refunds').deleteMany({}),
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

describe('Phase 19D.1 — Policy-Safe POS Credit Checkout & Split Payments', () => {
  it('completes full CREDIT and SPLIT (CASH/UPI/CARD + CREDIT) checkouts with exact Khata accounting and zero fake cash', async () => {
    const env = await seedShop('a');
    const custId = await createCustomer(
      env,
      {
        name: 'Ramesh Traders',
        phone: '9555100001',
        creditEnabled: true,
        creditLimitMinor: 500_000,
      },
      'p19d1-c1',
    );

    // A. Full CREDIT checkout (10 bags × ₹100 = ₹1,000 = 100,000 paise)
    const fullRes = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 10 }],
        customer: { id: custId, name: 'Ramesh Traders' },
        tenders: [{ method: 'CREDIT', amountMinor: 100_000 }],
        idempotencyKey: 'p19d1-full-credit-01',
      });
    expect(fullRes.status).toBe(201);
    expect(fullRes.body.sale.paymentSummary).toBe('CREDIT');
    expect(fullRes.body.sale.paymentStatus).toBe('PENDING');
    expect(fullRes.body.payments).toHaveLength(1);
    expect(fullRes.body.payments[0]).toMatchObject({
      method: 'CREDIT',
      verificationSource: 'CREDIT_ACCOUNT',
      status: 'RECORDED_CREDIT',
      amountMinor: 100_000,
    });

    const fullSaleId = fullRes.body.sale.id as string;
    const fullRec = await CustomerReceivableModel.findOne({
      shopId: env.shopId,
      sourceType: 'SALE',
      sourceDocId: fullSaleId,
    }).lean();
    expect(fullRec).toMatchObject({
      principalMinor: 100_000,
      outstandingMinor: 100_000,
      invoiceNumber: fullRes.body.invoice.invoiceNumber,
      status: 'OPEN',
    });

    const fullLedger = await CustomerLedgerEntryModel.find({
      shopId: env.shopId,
      sourceDocType: 'SALE',
      sourceDocId: fullSaleId,
    }).lean();
    expect(fullLedger).toHaveLength(1);
    expect(fullLedger[0]).toMatchObject({
      entryType: 'CREDIT_SALE',
      direction: 'DEBIT_RECEIVABLE',
      signedAmountMinor: 100_000,
    });

    // B1. SPLIT: UPI ₹400 + CREDIT ₹600 = ₹1,000
    const splitUpi = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.managerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 10 }],
        customer: { id: custId, name: 'Ramesh Traders' },
        tenders: [
          { method: 'UPI', amountMinor: 40_000, reference: 'UPI-SPLIT-001' },
          { method: 'CREDIT', amountMinor: 60_000 },
        ],
        idempotencyKey: 'p19d1-split-upi-01',
      });
    expect(splitUpi.status).toBe(201);
    expect(splitUpi.body.sale.paymentSummary).toBe('SPLIT');
    expect(splitUpi.body.sale.paymentStatus).toBe('PARTIAL');

    const upiRec = await CustomerReceivableModel.findOne({
      shopId: env.shopId,
      sourceType: 'SALE',
      sourceDocId: splitUpi.body.sale.id,
    }).lean();
    expect(upiRec?.principalMinor).toBe(60_000); // Credit portion ONLY

    // B2. SPLIT: CASH ₹300 + CREDIT ₹200 = ₹500 (by CASHIER within policy!)
    const splitCash = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.cashierToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 5 }],
        customer: { id: custId, name: 'Ramesh Traders' },
        tenders: [
          { method: 'CASH', amountMinor: 30_000, tenderedMinor: 50_000 },
          { method: 'CREDIT', amountMinor: 20_000 },
        ],
        idempotencyKey: 'p19d1-split-cash-01',
      });
    expect(splitCash.status).toBe(201);
    expect(splitCash.body.sale.paymentSummary).toBe('SPLIT');
    expect(splitCash.body.sale.paymentStatus).toBe('PARTIAL');
    const cashPay = (
      splitCash.body.payments as Array<{ method: string; changeDueMinor: number }>
    ).find((p) => p.method === 'CASH');
    expect(cashPay?.changeDueMinor).toBe(20_000);

    // B3. SPLIT: CARD ₹250 + CREDIT ₹250 = ₹500
    const splitCard = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 5 }],
        customer: { id: custId, name: 'Ramesh Traders' },
        tenders: [
          { method: 'CARD', amountMinor: 25_000, reference: 'CARD-AUTH-001' },
          { method: 'CREDIT', amountMinor: 25_000 },
        ],
        idempotencyKey: 'p19d1-split-card-01',
      });
    expect(splitCard.status).toBe(201);
    expect(splitCard.body.sale.paymentSummary).toBe('SPLIT');
    expect(splitCard.body.sale.paymentStatus).toBe('PARTIAL');

    // Verify zero fake cash for full credit and exact payment totals
    const payList = await request(app)
      .get(`/api/v1/shops/${env.shopId}/pos/payments`)
      .set('Authorization', `Bearer ${env.ownerToken}`);
    expect(payList.status).toBe(200);
    expect(payList.body.summary.cashMinor).toBe(30_000);
    expect(payList.body.summary.upiMinor).toBe(40_000);
    expect(payList.body.summary.cardMinor).toBe(25_000);
    expect(payList.body.summary.creditMinor).toBe(205_000); // 100k + 60k + 20k + 25k

    // Customer-linked immediate payment sale creates ZERO receivable
    const cashOnly = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.cashierToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 1 }],
        customer: { id: custId, name: 'Ramesh Traders' },
        tenders: [{ method: 'CASH', amountMinor: 10_000 }],
        idempotencyKey: 'p19d1-cash-linked-01',
      });
    expect(cashOnly.status).toBe(201);
    expect(cashOnly.body.sale.paymentSummary).toBe('CASH');
    expect(cashOnly.body.sale.paymentStatus).toBe('PAID');
    expect(
      await CustomerReceivableModel.countDocuments({
        shopId: env.shopId,
        sourceDocId: cashOnly.body.sale.id,
      }),
    ).toBe(0);

    await assertUniversalReconciliation(env.shopId, custId);
  });

  it('validates customer ownership, blocks multiple CREDIT tenders, enforces RBAC and cashier discount limit', async () => {
    const envA = await seedShop('a');
    const envB = await seedShop('b');

    const custA = await createCustomer(
      envA,
      { name: 'Shop A Buyer', phone: '9555200001', creditEnabled: true, creditLimitMinor: 100_000 },
      'p19d1-va-c1',
    );
    const custB = await createCustomer(
      envB,
      { name: 'Shop B Buyer', phone: '9555200002', creditEnabled: true, creditLimitMinor: 100_000 },
      'p19d1-vb-c1',
    );

    // Full credit without customer -> 400 CUSTOMER_REQUIRED_FOR_CREDIT
    const noCust = await request(app)
      .post(`/api/v1/shops/${envA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${envA.ownerToken}`)
      .send({
        items: [{ productId: envA.productId, quantity: 1 }],
        tenders: [{ method: 'CREDIT', amountMinor: 10_000 }],
        idempotencyKey: 'p19d1-no-cust',
      });
    expect(noCust.status).toBe(400);
    expect(noCust.body.error.code).toBe('CUSTOMER_REQUIRED_FOR_CREDIT');

    // Walk-in customer (no id) -> 400
    const walkIn = await request(app)
      .post(`/api/v1/shops/${envA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${envA.ownerToken}`)
      .send({
        items: [{ productId: envA.productId, quantity: 1 }],
        customer: { name: 'Walk-in Customer' },
        tenders: [{ method: 'CREDIT', amountMinor: 10_000 }],
        idempotencyKey: 'p19d1-walkin',
      });
    expect(walkIn.status).toBe(400);

    // Two CREDIT tenders -> 400
    const multiCredit = await request(app)
      .post(`/api/v1/shops/${envA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${envA.ownerToken}`)
      .send({
        items: [{ productId: envA.productId, quantity: 2 }],
        customer: { id: custA, name: 'Shop A Buyer' },
        tenders: [
          { method: 'CREDIT', amountMinor: 10_000 },
          { method: 'CREDIT', amountMinor: 10_000 },
        ],
        idempotencyKey: 'p19d1-multi-credit',
      });
    expect(multiCredit.status).toBe(400);

    // Cross-shop customer rejected on CREDIT checkout (non-leaking 404)
    const crossCredit = await request(app)
      .post(`/api/v1/shops/${envA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${envA.ownerToken}`)
      .send({
        items: [{ productId: envA.productId, quantity: 1 }],
        customer: { id: custB, name: 'Foreign' },
        tenders: [{ method: 'CREDIT', amountMinor: 10_000 }],
        idempotencyKey: 'p19d1-cross-credit',
      });
    expect(crossCredit.status).toBe(404);

    // Cross-shop customer rejected EVEN on immediate CASH checkout (non-leaking 404)
    const crossCash = await request(app)
      .post(`/api/v1/shops/${envA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${envA.ownerToken}`)
      .send({
        items: [{ productId: envA.productId, quantity: 1 }],
        customer: { id: custB, name: 'Foreign' },
        tenders: [{ method: 'CASH', amountMinor: 10_000 }],
        idempotencyKey: 'p19d1-cross-cash',
      });
    expect(crossCash.status).toBe(404);

    // Nonexistent / invalid customer ID -> 404
    const fakeCust = await request(app)
      .post(`/api/v1/shops/${envA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${envA.ownerToken}`)
      .send({
        items: [{ productId: envA.productId, quantity: 1 }],
        customer: { id: 'not-an-object-id', name: 'Ghost' },
        tenders: [{ method: 'CREDIT', amountMinor: 10_000 }],
        idempotencyKey: 'p19d1-fake-cust',
      });
    expect(fakeCust.status).toBe(404);

    // Cashier still blocked from applying discounts even on credit sales
    const cashDisc = await request(app)
      .post(`/api/v1/shops/${envA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${envA.cashierToken}`)
      .send({
        items: [{ productId: envA.productId, quantity: 1 }],
        customer: { id: custA, name: 'Shop A Buyer' },
        billDiscount: { type: 'FLAT', amountMinor: 500 },
        tenders: [{ method: 'CREDIT', amountMinor: 9_500 }],
        idempotencyKey: 'p19d1-cash-disc',
      });
    expect(cashDisc.status).toBe(403);
    expect(cashDisc.body.error.code).toBe('DISCOUNT_NOT_ALLOWED');
  });

  it('strictly enforces credit policy (archived, on-hold, disabled, null/zero/exceeded limit, overdue+grace) and blocks overrides', async () => {
    const env = await seedShop('a');

    // Archived
    const cArch = await createCustomer(
      env,
      { name: 'Archived Buyer', phone: '9555300001', creditEnabled: false },
      'p19d1-pol-arch',
    );
    await request(app)
      .post(`/api/v1/shops/${env.shopId}/customers/${cArch}/archive`)
      .set('Authorization', `Bearer ${env.ownerToken}`);

    // On hold
    const cHold = await createCustomer(
      env,
      { name: 'Hold Buyer', phone: '9555300002', creditEnabled: true, creditLimitMinor: 50_000 },
      'p19d1-pol-hold',
    );
    await CustomerModel.updateOne({ _id: cHold }, { $set: { status: 'ON_HOLD' } });

    // Credit disabled
    const cOff = await createCustomer(
      env,
      { name: 'Disabled Buyer', phone: '9555300003', creditEnabled: false },
      'p19d1-pol-off',
    );

    // Null limit (NOT unlimited!)
    const cNull = await createCustomer(
      env,
      {
        name: 'Null Limit Buyer',
        phone: '9555300004',
        creditEnabled: true,
        creditLimitMinor: null,
      },
      'p19d1-pol-null',
    );

    // Zero limit
    const cZero = await createCustomer(
      env,
      { name: 'Zero Limit Buyer', phone: '9555300005', creditEnabled: true, creditLimitMinor: 0 },
      'p19d1-pol-zero',
    );

    // Over limit WITH unallocated advance (advance MUST NOT free credit limit!)
    const cLim = await createCustomer(
      env,
      { name: 'Limit Buyer', phone: '9555300006', creditEnabled: true, creditLimitMinor: 15_000 },
      'p19d1-pol-lim',
    );
    await request(app)
      .post(`/api/v1/shops/${env.shopId}/customers/${cLim}/payments`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        amountMinor: 50_000,
        method: 'CASH',
        autoAllocateFifo: false,
        idempotencyKey: 'p19d1-pol-adv',
      });

    // Overdue past 2d grace
    const cOver = await createCustomer(
      env,
      {
        name: 'Overdue Buyer',
        phone: '9555300007',
        creditEnabled: true,
        creditLimitMinor: 100_000,
      },
      'p19d1-pol-over',
    );
    await CustomerReceivableModel.create({
      shopId: new mongoose.Types.ObjectId(env.shopId),
      customerId: new mongoose.Types.ObjectId(cOver),
      receivableNumber: 'RCV-OLD-001',
      sourceType: 'MANUAL_UDHAAR',
      issueDate: '2026-12-01',
      dueDate: '2026-12-10', // well past grace
      principalMinor: 5_000,
      outstandingMinor: 5_000,
      status: 'OPEN',
      reason: 'Seed overdue bill',
      idempotencyKey: 'p19d1-seed-overdue',
      requestHash: 'seed-overdue',
      createdBy: new mongoose.Types.ObjectId(env.ownerUserId),
    });

    const cases = [
      { id: cArch, qty: 1, amt: 10_000, status: 409, code: 'CUSTOMER_ARCHIVED', key: 'blk-arch' },
      { id: cHold, qty: 1, amt: 10_000, status: 409, code: 'CREDIT_DISABLED', key: 'blk-hold' },
      { id: cOff, qty: 1, amt: 10_000, status: 403, code: 'CREDIT_DISABLED', key: 'blk-off' },
      {
        id: cNull,
        qty: 1,
        amt: 10_000,
        status: 409,
        code: 'CREDIT_LIMIT_NOT_CONFIGURED',
        key: 'blk-null',
      },
      {
        id: cZero,
        qty: 1,
        amt: 10_000,
        status: 409,
        code: 'CREDIT_LIMIT_EXCEEDED',
        key: 'blk-zero',
      },
      { id: cLim, qty: 2, amt: 20_000, status: 409, code: 'CREDIT_LIMIT_EXCEEDED', key: 'blk-lim' },
      {
        id: cOver,
        qty: 1,
        amt: 10_000,
        status: 409,
        code: 'CUSTOMER_OVERDUE_BLOCKED',
        key: 'blk-over',
      },
    ];

    for (const c of cases) {
      // Even SHOP_OWNER passing creditOverrideReason MUST still be blocked!
      const res = await request(app)
        .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
        .set('Authorization', `Bearer ${env.ownerToken}`)
        .send({
          items: [{ productId: env.productId, quantity: c.qty }],
          customer: { id: c.id, name: 'Test' },
          tenders: [{ method: 'CREDIT', amountMinor: c.amt }],
          creditOverrideReason: 'Owner attempting override bypass',
          idempotencyKey: `p19d1-${c.key}`,
        });
      expect(res.status).toBe(c.status);
      expect(res.body.error.code).toBe(c.code);
    }

    // Zero sales or stock movements created for any blocked checkout
    expect(await SaleModel.countDocuments({ shopId: env.shopId })).toBe(0);
    const bal = await InventoryBalanceModel.findOne({
      shopId: env.shopId,
      productId: env.productId,
    }).lean();
    expect(bal?.quantityMilli).toBe(100_000);
  });

  it('serializes competing credit checkouts via customer lock, handles idempotent retries, Return requestHash, and rolls back cleanly', async () => {
    const env = await seedShop('a');
    // Limit = ₹100 (10,000 paise) -> only ONE ₹100 credit checkout may succeed!
    const custId = await createCustomer(
      env,
      { name: 'Race Buyer', phone: '9555400001', creditEnabled: true, creditLimitMinor: 10_000 },
      'p19d1-rc-c1',
    );

    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
        .set('Authorization', `Bearer ${env.ownerToken}`)
        .send({
          items: [{ productId: env.productId, quantity: 1 }],
          customer: { id: custId, name: 'Race Buyer' },
          tenders: [{ method: 'CREDIT', amountMinor: 10_000 }],
          idempotencyKey: 'p19d1-race-01',
        }),
      request(app)
        .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
        .set('Authorization', `Bearer ${env.managerToken}`)
        .send({
          items: [{ productId: env.productId, quantity: 1 }],
          customer: { id: custId, name: 'Race Buyer' },
          tenders: [{ method: 'CREDIT', amountMinor: 10_000 }],
          idempotencyKey: 'p19d1-race-02',
        }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);

    const openRecs = await CustomerReceivableModel.find({
      shopId: env.shopId,
      customerId: custId,
    }).lean();
    expect(openRecs).toHaveLength(1);
    expect(openRecs[0]!.outstandingMinor).toBe(10_000);

    // Concurrent duplicate idempotency key -> exactly 1 sale & 1 receivable
    const winnerKey = r1.status === 201 ? 'p19d1-race-01' : 'p19d1-race-02';
    const replay = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 1 }],
        customer: { id: custId, name: 'Race Buyer' },
        tenders: [{ method: 'CREDIT', amountMinor: 10_000 }],
        idempotencyKey: winnerKey,
      });
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');

    // Changed creditOverrideReason with reused key -> 409 IDEMPOTENCY_KEY_REUSED
    const changed = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 1 }],
        customer: { id: custId, name: 'Race Buyer' },
        tenders: [{ method: 'CREDIT', amountMinor: 10_000 }],
        creditOverrideReason: 'Changed hash field',
        idempotencyKey: winnerKey,
      });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Return requestHash idempotency check (immediate cash sale)
    const cashSale = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 2 }],
        tenders: [{ method: 'CASH', amountMinor: 20_000 }],
        idempotencyKey: 'p19d1-ret-sale',
      });
    expect(cashSale.status).toBe(201);
    const lineId = cashSale.body.sale.items[0].lineId as string;

    const ret1 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${cashSale.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'p19d1-ret-key-1',
      });
    expect(ret1.status).toBe(201);

    const retReplay = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${cashSale.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'p19d1-ret-key-1',
      });
    expect(retReplay.status).toBe(200);
    expect(retReplay.headers['idempotent-replayed']).toBe('true');

    const retDiffHash = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${cashSale.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 2, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'p19d1-ret-key-1',
      });
    expect(retDiffHash.status).toBe(409);
    expect(retDiffHash.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Transaction rollback: fail AFTER inventory & sale & invoice writes when creating ledger entry
    const custRb = await createCustomer(
      env,
      {
        name: 'Rollback Buyer',
        phone: '9555400002',
        creditEnabled: true,
        creditLimitMinor: 50_000,
      },
      'p19d1-rb-c1',
    );
    const balBefore = await InventoryBalanceModel.findOne({
      shopId: env.shopId,
      productId: env.productId,
    }).lean();
    const salesBefore = await SaleModel.countDocuments({ shopId: env.shopId });
    const invBefore = await InvoiceModel.countDocuments({ shopId: env.shopId });
    const recBefore = await CustomerReceivableModel.countDocuments({ shopId: env.shopId });
    const ledBefore = await CustomerLedgerEntryModel.countDocuments({ shopId: env.shopId });

    vi.spyOn(CustomerLedgerEntryModel, 'create').mockRejectedValueOnce(
      new Error('Simulated Khata ledger write failure'),
    );

    const failRes = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 2 }],
        customer: { id: custRb, name: 'Rollback Buyer' },
        tenders: [{ method: 'CREDIT', amountMinor: 20_000 }],
        idempotencyKey: 'p19d1-rollback-01',
      });
    expect(failRes.status).toBe(500);

    const balAfter = await InventoryBalanceModel.findOne({
      shopId: env.shopId,
      productId: env.productId,
    }).lean();
    expect(balAfter?.quantityMilli).toBe(balBefore?.quantityMilli);
    expect(await SaleModel.countDocuments({ shopId: env.shopId })).toBe(salesBefore);
    expect(await InvoiceModel.countDocuments({ shopId: env.shopId })).toBe(invBefore);
    expect(await CustomerReceivableModel.countDocuments({ shopId: env.shopId })).toBe(recBefore);
    expect(await CustomerLedgerEntryModel.countDocuments({ shopId: env.shopId })).toBe(ledBefore);

    await assertUniversalReconciliation(env.shopId, custId);
    await assertUniversalReconciliation(env.shopId, custRb);
  });
});
