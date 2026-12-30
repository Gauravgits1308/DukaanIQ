import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
import { RefundModel } from '../src/modules/pos/refund.model.js';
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
  bagProductId: string; // ₹100.00 (10,000 paise) integer qty
  oddProductId: string; // ₹100.00 (10,000 paise) fractional qty (for 3-way 1-paisa rounding tests)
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
    `p19d2-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `94440000${num}1`,
  );
  const manager = await registerUser(
    `p19d2-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `94440000${num}2`,
  );
  const cashier = await registerUser(
    `p19d2-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `94440000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `POS Returns Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `94440001${num}1`,
      address: '12 Market Lane',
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
    .send({ name: 'Groceries' });
  expect(catRes.status).toBe(201);

  const unitBag = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/units`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'Bag', code: 'bag', allowFractional: false });
  expect(unitBag.status).toBe(201);

  const unitKg = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/units`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'Loose Kg', code: 'lkg', allowFractional: true });
  expect(unitKg.status).toBe(201);

  const prodBag = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: 'Wheat Bag',
      sku: `WHEAT-${prefix.toUpperCase()}-100`,
      categoryId: catRes.body.category.id,
      unitId: unitBag.body.unit.id,
      purchasePriceMinor: 8_000,
      mrpMinor: 11_000,
      sellingPriceMinor: 10_000, // ₹100.00
      gstPercent: 0,
      taxInclusive: true,
      openingStock: 100,
      lowStockThreshold: 5,
    });
  expect(prodBag.status).toBe(201);

  const prodOdd = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: 'Loose Dal',
      sku: `DAL-${prefix.toUpperCase()}-100`,
      categoryId: catRes.body.category.id,
      unitId: unitKg.body.unit.id,
      purchasePriceMinor: 800,
      mrpMinor: 1_200,
      sellingPriceMinor: 1_000, // ₹10.00/kg
      gstPercent: 0,
      taxInclusive: true,
      openingStock: 50,
      lowStockThreshold: 2,
    });
  expect(prodOdd.status).toBe(201);

  await request(app)
    .put(`/api/v1/shops/${shopId}/customers/policy`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      allowStandaloneManualUdhaar: true,
      defaultCreditLimitMinor: null,
      defaultCreditPeriodDays: 15,
      overdueGraceDays: 0,
      overdueAction: 'BLOCK',
      limitExceededAction: 'REQUIRE_OVERRIDE',
    });

  return {
    shopId,
    ownerToken: owner.token,
    ownerUserId: owner.userId,
    managerToken: manager.token,
    cashierToken: cashier.token,
    bagProductId: prodBag.body.product.id as string,
    oddProductId: prodOdd.body.product.id as string,
  };
}

async function createCustomer(
  env: SeededEnv,
  name: string,
  phone: string,
  limitMinor: number,
  idemKey: string,
): Promise<string> {
  const res = await request(app)
    .post(`/api/v1/shops/${env.shopId}/customers`)
    .set('Authorization', `Bearer ${env.ownerToken}`)
    .set('Idempotency-Key', idemKey)
    .send({ name, phone, creditEnabled: true, creditLimitMinor: limitMinor });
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
  process.env.JWT_ACCESS_SECRET = 'pos-credit-returns-19d2-test-secret-32-chars';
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
    RefundModel.init(),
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

describe('Phase 19D.2 — Credit-Sale Returns, Refund Allocation & Excess Customer Advances', () => {
  it('handles partial and full returns against a full-credit sale without creating fake cash refunds', async () => {
    const env = await seedShop('a');
    const custId = await createCustomer(env, 'Credit Return Buyer', '9444100001', 500_000, 'd2-c1');

    // Full credit sale: 10 bags × ₹100 = ₹1,000
    const saleRes = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.bagProductId, quantity: 10 }],
        customer: { id: custId, name: 'Credit Return Buyer' },
        tenders: [{ method: 'CREDIT', amountMinor: 100_000 }],
        idempotencyKey: 'd2-fc-sale-1',
      });
    expect(saleRes.status).toBe(201);
    const saleId = saleRes.body.sale.id as string;
    const lineId = saleRes.body.sale.items[0].lineId as string;

    // Attempting cash refund while receivable is open MUST be rejected!
    const cashAttempt = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 2, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'CASH',
        idempotencyKey: 'd2-fc-cash-bad',
      });
    expect(cashAttempt.status).toBe(409);
    expect(cashAttempt.body.error.code).toBe('REFUND_EXCEEDS_PAID');

    // Partial return: 4 bags = ₹400 -> reduces receivable from ₹1,000 to ₹600
    const ret1 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${env.managerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 4, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd2-fc-ret-1',
      });
    expect(ret1.status).toBe(201);
    expect(ret1.body.return.totalRefundMinor).toBe(40_000);
    expect(ret1.body.refund).toMatchObject({
      method: 'KHATA_ADJUSTMENT',
      status: 'APPLIED_TO_KHATA',
      amountMinor: 40_000,
    });

    let rec = await CustomerReceivableModel.findOne({
      shopId: env.shopId,
      sourceType: 'SALE',
      sourceDocId: saleId,
    }).lean();
    expect(rec).toMatchObject({
      principalMinor: 100_000,
      returnedMinor: 40_000,
      outstandingMinor: 60_000,
      status: 'PARTIALLY_PAID',
    });

    // Standalone refund attempt on ret1 (already covered by KHATA_ADJUSTMENT) MUST fail!
    const dupStandalone = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/returns/${ret1.body.return.id}/refunds`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({ method: 'CASH', amountMinor: 100, idempotencyKey: 'd2-fc-dup-ref' });
    expect(dupStandalone.status).toBe(409);
    expect(dupStandalone.body.error.code).toBe('REFUND_EXCEEDS_PAID');

    // Remaining return: 6 bags = ₹600 -> settles receivable to ₹0
    const ret2 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 6, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd2-fc-ret-2',
      });
    expect(ret2.status).toBe(201);

    rec = await CustomerReceivableModel.findOne({
      shopId: env.shopId,
      sourceType: 'SALE',
      sourceDocId: saleId,
    }).lean();
    expect(rec).toMatchObject({
      principalMinor: 100_000,
      returnedMinor: 100_000,
      outstandingMinor: 0,
      status: 'SETTLED',
    });

    // Zero cash/UPI/card refunds exist
    const nonKhataRefs = await RefundModel.countDocuments({
      shopId: env.shopId,
      saleId,
      method: { $ne: 'KHATA_ADJUSTMENT' },
    });
    expect(nonKhataRefs).toBe(0);

    // Repeating return beyond sold qty rejected
    const overRet = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd2-fc-over-ret',
      });
    expect(overRet.status).toBe(409);
    expect(overRet.body.error.code).toBe('RETURN_QTY_EXCEEDED');

    await assertUniversalReconciliation(env.shopId, custId);
  });

  it('allocates split-sale return ₹800 (UPI ₹400 + CREDIT ₹600) to ₹600 Khata + ₹200 UPI_MANUAL or CUSTOMER_ADVANCE', async () => {
    const env = await seedShop('a');
    const cust1 = await createCustomer(
      env,
      'Split Payout Buyer',
      '9444200001',
      500_000,
      'd2-sp-c1',
    );
    const cust2 = await createCustomer(
      env,
      'Split Advance Buyer',
      '9444200002',
      500_000,
      'd2-sp-c2',
    );

    // Scenario 1: Original-method excess payout (UPI_MANUAL ₹200)
    const sale1 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.bagProductId, quantity: 10 }],
        customer: { id: cust1, name: 'Split Payout Buyer' },
        tenders: [
          { method: 'UPI', amountMinor: 40_000, reference: 'UPI-D2-SPLIT-1' },
          { method: 'CREDIT', amountMinor: 60_000 },
        ],
        idempotencyKey: 'd2-sp-s1',
      });
    expect(sale1.status).toBe(201);
    const line1 = sale1.body.sale.items[0].lineId as string;

    // Return 8 bags = ₹800 -> ₹600 Khata adjustment + ₹200 UPI_MANUAL refund
    const ret1 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${sale1.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: line1, quantity: 8, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'UPI_MANUAL',
        refundReference: 'UPI-REF-200',
        idempotencyKey: 'd2-sp-ret-1',
      });
    expect(ret1.status).toBe(201);
    expect(ret1.body.refunds).toHaveLength(2);
    expect(ret1.body.refunds[0]).toMatchObject({
      method: 'KHATA_ADJUSTMENT',
      status: 'APPLIED_TO_KHATA',
      amountMinor: 60_000,
    });
    expect(ret1.body.refunds[1]).toMatchObject({
      method: 'UPI_MANUAL',
      status: 'RECORDED_MANUAL',
      amountMinor: 20_000,
    });

    // Return remaining 2 bags = ₹200 -> leaves ₹200 eligible UPI refund (total ₹400 = UPI paid!)
    const ret1b = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${sale1.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: line1, quantity: 2, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd2-sp-ret-1b',
      });
    expect(ret1b.status).toBe(201);
    // Standalone refund for ₹200 succeeds (exact collected ceiling reached!)
    const stand1 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/returns/${ret1b.body.return.id}/refunds`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({ method: 'UPI_MANUAL', amountMinor: 20_000, idempotencyKey: 'd2-sp-stand-1' });
    expect(stand1.status).toBe(201);

    await assertUniversalReconciliation(env.shopId, cust1);

    // Scenario 2: Excess refund explicitly converted to CUSTOMER_ADVANCE (excluded from cash collections!)
    const sale2 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.bagProductId, quantity: 10 }],
        customer: { id: cust2, name: 'Split Advance Buyer' },
        tenders: [
          { method: 'UPI', amountMinor: 40_000, reference: 'UPI-D2-SPLIT-2' },
          { method: 'CREDIT', amountMinor: 60_000 },
        ],
        idempotencyKey: 'd2-sp-s2',
      });
    expect(sale2.status).toBe(201);
    const line2 = sale2.body.sale.items[0].lineId as string;

    const ret2 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${sale2.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.managerToken}`)
      .send({
        items: [{ saleLineId: line2, quantity: 8, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        excessRefundSettlement: 'CUSTOMER_ADVANCE',
        idempotencyKey: 'd2-sp-ret-2',
      });
    expect(ret2.status).toBe(201);
    expect(ret2.body.refunds).toHaveLength(2);
    expect(ret2.body.refunds[0]).toMatchObject({ method: 'KHATA_ADJUSTMENT', amountMinor: 60_000 });
    expect(ret2.body.refunds[1]).toMatchObject({
      method: 'CUSTOMER_ADVANCE',
      status: 'APPLIED_TO_KHATA',
      amountMinor: 20_000,
    });

    // Check CustomerPayment row is RETURN_CREDIT_ADVANCE / RETURN_SETTLEMENT and excluded from collection KPIs
    const advPay = await CustomerPaymentModel.findOne({
      shopId: env.shopId,
      customerId: cust2,
      method: 'RETURN_CREDIT_ADVANCE',
    }).lean();
    expect(advPay).toMatchObject({
      verificationSource: 'RETURN_SETTLEMENT',
      status: 'RECORDED',
      amountMinor: 20_000,
      unallocatedAdvanceMinor: 20_000,
    });

    const shopPayments = await request(app)
      .get(`/api/v1/shops/${env.shopId}/customers/payments`)
      .set('Authorization', `Bearer ${env.ownerToken}`);
    expect(shopPayments.status).toBe(200);
    expect(shopPayments.body.summary.collectedTotalMinor).toBe(0);
    expect(shopPayments.body.summary.excludedReturnSettlementMinor).toBe(20_000);

    // Ledger contains BOTH distinct SALES_RETURN entries (-60,000 RETURN & -20,000 CUSTOMER_PAYMENT)
    const ledRows = await CustomerLedgerEntryModel.find({
      shopId: env.shopId,
      customerId: cust2,
      entryType: 'SALES_RETURN',
    }).lean();
    expect(ledRows).toHaveLength(2);
    expect(ledRows.map((l) => l.sourceDocType).sort()).toEqual(['CUSTOMER_PAYMENT', 'RETURN']);

    await assertUniversalReconciliation(env.shopId, cust2);
  });

  it('conserves every last paisa across repeated partial returns, handles concurrency, and enforces RBAC', async () => {
    const env = await seedShop('a');
    const custId = await createCustomer(env, 'Rounding Buyer', '9444300001', 500_000, 'd2-rd-c1');

    // Fractional sale: 3 kg × ₹10.00 = ₹30.00 (3,000 paise); flat bill discount ₹2.00 -> 2,800 paise?
    // Even simpler: 3 kg at ₹10.00 = 3,000 paise with flat discount 200 -> 2,800 paise / 3 = 933.333... per kg!
    // Independent roundDivHalfUp gives 933 + 933 + 933 = 2,799 (LOST 1 paisa!).
    // computeProportionalReturnMinor MUST give 933 + 933 + 934 = 2,800 (EXACT last-paisa conservation!).
    const saleRes = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [
          {
            productId: env.oddProductId,
            quantity: 3,
            lineDiscount: { type: 'FLAT', amountMinor: 200 },
          },
        ],
        customer: { id: custId, name: 'Rounding Buyer' },
        tenders: [{ method: 'CREDIT', amountMinor: 2_800 }],
        idempotencyKey: 'd2-rd-sale-1',
      });
    expect(saleRes.status).toBe(201);
    const saleId = saleRes.body.sale.id as string;
    const lineId = saleRes.body.sale.items[0].lineId as string;

    const r1 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd2-rd-r1',
      });
    const r2 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd2-rd-r2',
      });
    const r3 = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd2-rd-r3',
      });
    expect([r1.status, r2.status, r3.status]).toEqual([201, 201, 201]);
    expect(r1.body.return.totalRefundMinor).toBe(933);
    expect(r2.body.return.totalRefundMinor).toBe(933);
    expect(r3.body.return.totalRefundMinor).toBe(934); // Absorbs final +1 paisa remainder!
    expect(
      r1.body.return.totalRefundMinor +
        r2.body.return.totalRefundMinor +
        r3.body.return.totalRefundMinor,
    ).toBe(2_800);

    const rec = await CustomerReceivableModel.findOne({
      shopId: env.shopId,
      sourceType: 'SALE',
      sourceDocId: saleId,
    }).lean();
    expect(rec?.outstandingMinor).toBe(0);
    expect(rec?.status).toBe('SETTLED');

    // Concurrency: competing return & full collection on the same credit sale MUST serialize via customer lock
    const custRace = await createCustomer(
      env,
      'Race Return Buyer',
      '9444300002',
      500_000,
      'd2-rc-c1',
    );
    const raceSale = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.bagProductId, quantity: 5 }],
        customer: { id: custRace, name: 'Race Return Buyer' },
        tenders: [{ method: 'CREDIT', amountMinor: 50_000 }],
        idempotencyKey: 'd2-rc-s1',
      });
    expect(raceSale.status).toBe(201);
    const raceRec = await CustomerReceivableModel.findOne({
      shopId: env.shopId,
      sourceType: 'SALE',
      sourceDocId: raceSale.body.sale.id,
    }).lean();

    const [retRace, payRace] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${env.shopId}/pos/sales/${raceSale.body.sale.id}/returns`)
        .set('Authorization', `Bearer ${env.ownerToken}`)
        .send({
          items: [
            {
              saleLineId: raceSale.body.sale.items[0].lineId,
              quantity: 5,
              restockable: true,
              condition: 'SELLABLE',
            },
          ],
          reasonCode: 'CUSTOMER_RETURN',
          idempotencyKey: 'd2-rc-ret',
        }),
      request(app)
        .post(`/api/v1/shops/${env.shopId}/customers/${custRace}/payments`)
        .set('Authorization', `Bearer ${env.ownerToken}`)
        .send({
          amountMinor: 50_000,
          method: 'CASH',
          allocations: [{ receivableId: raceRec!._id.toString(), amountMinor: 50_000 }],
          idempotencyKey: 'd2-rc-pay',
        }),
    ]);
    // Both may succeed (if pay runs first -> ret produces excess eligible; OR ret runs first -> pay rejected/conflict)
    expect([201, 409]).toContain(retRace.status);
    expect([201, 409]).toContain(payRace.status);
    await assertUniversalReconciliation(env.shopId, custRace);

    // RBAC: Cashier denied returns and refunds (403)
    const cashRet = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${env.cashierToken}`)
      .send({
        items: [{ saleLineId: lineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd2-rbac-cash',
      });
    expect(cashRet.status).toBe(403);

    await assertUniversalReconciliation(env.shopId, custId);
  });
});
