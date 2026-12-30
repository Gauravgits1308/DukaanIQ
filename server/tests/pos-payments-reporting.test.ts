import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { paymentLedgerSummarySchema } from '@dukaaniq/contracts';
import { createApp } from '../src/app.js';
import { AuthSessionModel } from '../src/modules/auth/authSession.model.js';
import { CustomerModel } from '../src/modules/customers/customer.model.js';
import { CustomerCounterModel } from '../src/modules/customers/customerCounter.model.js';
import { CustomerCreditLimitEventModel } from '../src/modules/customers/customerCreditLimitEvent.model.js';
import { CustomerLedgerEntryModel } from '../src/modules/customers/customerLedgerEntry.model.js';
import { CustomerPaymentModel } from '../src/modules/customers/customerPayment.model.js';
import { CustomerReceivableModel } from '../src/modules/customers/customerReceivable.model.js';
import {
  escapeCsvTextCell,
  formatPaiseAsDecimalInr,
} from '../src/modules/customers/customers-ledger.service.js';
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
  cashierToken: string;
  productId: string; // ₹100.00 (10,000 paise)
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

async function seedShop(prefix: 'a' | 'b', ownerName = 'Owner A'): Promise<SeededEnv> {
  const num = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `p19d3-owner-${prefix}@example.com`,
    ownerName,
    `93330000${num}1`,
  );
  const cashier = await registerUser(
    `p19d3-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `93330000${num}2`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `POS Reporting Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `93330001${num}1`,
      address: '99 Station Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      taxConfig: 'GST_REGULAR',
      gstin: prefix === 'a' ? '27AABCU9603R1ZM' : '27AABCU9603R1ZN',
    });
  expect(shopRes.status).toBe(201);
  const shopId = shopRes.body.shop.id as string;

  await ShopMembershipModel.create({
    userId: new mongoose.Types.ObjectId(cashier.userId),
    shopId: new mongoose.Types.ObjectId(shopId),
    role: 'CASHIER',
    status: 'ACTIVE',
  });

  const catRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/categories`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'General' });
  expect(catRes.status).toBe(201);

  const unitRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/units`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'Pack', code: 'pack', allowFractional: false });
  expect(unitRes.status).toBe(201);

  const prodRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: 'Oil Pack',
      sku: `OIL-${prefix.toUpperCase()}-100`,
      categoryId: catRes.body.category.id,
      unitId: unitRes.body.unit.id,
      purchasePriceMinor: 8_000,
      mrpMinor: 11_000,
      sellingPriceMinor: 10_000,
      gstPercent: 0,
      taxInclusive: true,
      openingStock: 200,
      lowStockThreshold: 5,
    });
  expect(prodRes.status).toBe(201);

  await request(app)
    .put(`/api/v1/shops/${shopId}/customers/policy`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ allowStandaloneManualUdhaar: true, defaultCreditPeriodDays: 15 });

  return {
    shopId,
    ownerToken: owner.token,
    ownerUserId: owner.userId,
    cashierToken: cashier.token,
    productId: prodRes.body.product.id as string,
  };
}

async function snapshotAll() {
  const names = [
    'sales',
    'payments',
    'returns',
    'refunds',
    'customers',
    'customerReceivables',
    'customerPayments',
    'customerLedgerEntries',
  ] as const;
  const out: Record<string, unknown[]> = {};
  for (const name of names) {
    out[name] = await mongoose.connection.collection(name).find({}).sort({ _id: 1 }).toArray();
  }
  return out;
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
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'pos-reporting-19d3-test-secret-32-chars-min';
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

describe('Phase 19D.3 — Payment Summary Accuracy, Exact CSV Formatting & End-to-End Regression', () => {
  it('separates collectedMinor, creditMinor, refundPayoutsMinor, khataAdjustmentsMinor, and customerAdvancesMinor across the full lifecycle', async () => {
    const env = await seedShop('a', 'रमेश गुप्ता');
    const custRes = await request(app)
      .post(`/api/v1/shops/${env.shopId}/customers`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .set('Idempotency-Key', 'd3-cust-1')
      .send({
        name: 'Anil Store',
        phone: '9333100001',
        creditEnabled: true,
        creditLimitMinor: 500_000,
      });
    expect(custRes.status).toBe(201);
    const custId = custRes.body.customer.id as string;

    // 1. Full CASH sale (₹200) -> cashier
    const cashSale = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.cashierToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 2 }],
        tenders: [{ method: 'CASH', amountMinor: 20_000 }],
        idempotencyKey: 'd3-s-cash',
      });
    expect(cashSale.status).toBe(201);

    // 2. Full UPI sale (₹300)
    await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 3 }],
        tenders: [{ method: 'UPI', amountMinor: 30_000, reference: 'UPI-D3-001' }],
        idempotencyKey: 'd3-s-upi',
      });

    // 3. Full CARD sale (₹100)
    await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 1 }],
        tenders: [{ method: 'CARD', amountMinor: 10_000, reference: 'CARD-D3-001' }],
        idempotencyKey: 'd3-s-card',
      });

    // 4. Full CREDIT sale (₹500) -> partial return ₹200 (KHATA_ADJUSTMENT), then collect remaining ₹300
    const fullCredit = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 5 }],
        customer: { id: custId, name: 'Anil Store' },
        tenders: [{ method: 'CREDIT', amountMinor: 50_000 }],
        idempotencyKey: 'd3-s-credit',
      });
    expect(fullCredit.status).toBe(201);
    const creditRec = await CustomerReceivableModel.findOne({
      shopId: env.shopId,
      sourceType: 'SALE',
      sourceDocId: fullCredit.body.sale.id,
    }).lean();

    await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${fullCredit.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [
          {
            saleLineId: fullCredit.body.sale.items[0].lineId,
            quantity: 2,
            restockable: true,
            condition: 'SELLABLE',
          },
        ],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'd3-ret-credit',
      });

    // Collect remaining ₹300 via Khata collection (separate from POS register!)
    await request(app)
      .post(`/api/v1/shops/${env.shopId}/customers/${custId}/payments`)
      .set('Authorization', `Bearer ${env.cashierToken}`)
      .send({
        amountMinor: 30_000,
        method: 'CASH',
        allocations: [{ receivableId: creditRec!._id.toString(), amountMinor: 30_000 }],
        idempotencyKey: 'd3-khata-coll-1',
      });

    // 5. Split UPI ₹400 + CREDIT ₹600 = ₹1,000 -> return ₹800 -> ₹600 KHATA_ADJUSTMENT + ₹200 CUSTOMER_ADVANCE
    const splitAdv = await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [{ productId: env.productId, quantity: 10 }],
        customer: { id: custId, name: 'Anil Store' },
        tenders: [
          { method: 'UPI', amountMinor: 40_000, reference: 'UPI-D3-SPLIT-1' },
          { method: 'CREDIT', amountMinor: 60_000 },
        ],
        idempotencyKey: 'd3-s-split-adv',
      });
    expect(splitAdv.status).toBe(201);
    await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${splitAdv.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [
          {
            saleLineId: splitAdv.body.sale.items[0].lineId,
            quantity: 8,
            restockable: true,
            condition: 'SELLABLE',
          },
        ],
        reasonCode: 'CUSTOMER_RETURN',
        excessRefundSettlement: 'CUSTOMER_ADVANCE',
        idempotencyKey: 'd3-ret-split-adv',
      });

    // 6. Cash return payout (₹100 from cashSale)
    await request(app)
      .post(`/api/v1/shops/${env.shopId}/pos/sales/${cashSale.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${env.ownerToken}`)
      .send({
        items: [
          {
            saleLineId: cashSale.body.sale.items[0].lineId,
            quantity: 1,
            restockable: true,
            condition: 'SELLABLE',
          },
        ],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'CASH',
        idempotencyKey: 'd3-ret-cash-1',
      });

    // Snapshot BEFORE read-only reporting calls
    const before = await snapshotAll();

    // Owner sees exact separated summary matching Zod contract
    const payRes = await request(app)
      .get(`/api/v1/shops/${env.shopId}/pos/payments`)
      .set('Authorization', `Bearer ${env.ownerToken}`);
    expect(payRes.status).toBe(200);
    const parsed = paymentLedgerSummarySchema.parse(payRes.body.summary);
    expect(parsed).toEqual({
      cashMinor: 20_000,
      upiMinor: 70_000, // 30k + 40k
      cardMinor: 10_000,
      collectedMinor: 100_000, // 20k + 70k + 10k (CREDIT excluded!)
      creditMinor: 110_000, // 50k + 60k
      totalSalesMinor: 210_000, // 100k + 110k
      refundPayoutsMinor: 10_000, // CASH refund only
      khataAdjustmentsMinor: 80_000, // 20k + 60k
      customerAdvancesMinor: 20_000, // RETURN_CREDIT_ADVANCE excess
      refundsMinor: 110_000, // 10k + 80k + 20k
      pendingMinor: 0,
    });

    // Cashier sees ONLY their own payment (cashSale ₹200) and ZERO owner refunds!
    const cashPayRes = await request(app)
      .get(`/api/v1/shops/${env.shopId}/pos/payments`)
      .set('Authorization', `Bearer ${env.cashierToken}`);
    expect(cashPayRes.status).toBe(200);
    expect(cashPayRes.body.summary.collectedMinor).toBe(20_000);
    expect(cashPayRes.body.summary.creditMinor).toBe(0);
    expect(cashPayRes.body.summary.refundsMinor).toBe(0);

    // Khata collections register keeps real collection (₹300) separate from RETURN_CREDIT_ADVANCE (₹200)
    const khataPayRes = await request(app)
      .get(`/api/v1/shops/${env.shopId}/customers/payments`)
      .set('Authorization', `Bearer ${env.ownerToken}`);
    expect(khataPayRes.status).toBe(200);
    expect(khataPayRes.body.summary.collectedTotalMinor).toBe(30_000);
    expect(khataPayRes.body.summary.excludedReturnSettlementMinor).toBe(20_000);

    // Read-only guarantee verified
    expect(await snapshotAll()).toEqual(before);
    await assertUniversalReconciliation(env.shopId, custId);
  });

  it('exports payments CSV with exact BigInt INR formatting, formula-injection protection, RFC 4180 escaping, and UTF-8', async () => {
    const env = await seedShop('a', '=CMD|calc, "रमेश"');
    const envB = await seedShop('b', 'Shop B Owner');

    // Pure BigInt helper edge cases: 0, 1 paisa, MAX_SAFE_INTEGER, negative, and raw control-char formula
    expect(formatPaiseAsDecimalInr(0)).toBe('0.00');
    expect(formatPaiseAsDecimalInr(1)).toBe('0.01');
    expect(formatPaiseAsDecimalInr(Number.MAX_SAFE_INTEGER)).toBe('90071992547409.91');
    expect(formatPaiseAsDecimalInr(-50)).toBe('-0.50');
    expect(escapeCsvTextCell('\t+1+1')).toBe("'\t+1+1");

    // Seed edge-case payment references & amounts directly via PaymentModel
    const shopObjId = new mongoose.Types.ObjectId(env.shopId);
    const fakeSaleId = new mongoose.Types.ObjectId();
    await PaymentModel.create([
      {
        shopId: shopObjId,
        saleId: fakeSaleId,
        invoiceNumber: 'INV-2627-900001',
        method: 'UPI',
        verificationSource: 'MANUAL_ENTRY',
        status: 'RECORDED_MANUAL',
        amountMinor: 1, // ₹0.01 (one paisa)
        reference: '\t+1+1',
        recordedByUserId: new mongoose.Types.ObjectId(env.ownerUserId),
      },
      {
        shopId: shopObjId,
        saleId: fakeSaleId,
        invoiceNumber: 'INV-2627-900002',
        method: 'CARD',
        verificationSource: 'MANUAL_ENTRY',
        status: 'RECORDED_MANUAL',
        amountMinor: Number.MAX_SAFE_INTEGER, // ₹90071992547409.91
        reference: '=SUM(A1:A2)',
        recordedByUserId: new mongoose.Types.ObjectId(env.ownerUserId),
      },
    ]);

    // Cashier denied CSV export (403)
    const cashCsv = await request(app)
      .get(`/api/v1/shops/${env.shopId}/pos/payments/export`)
      .set('Authorization', `Bearer ${env.cashierToken}`);
    expect(cashCsv.status).toBe(403);

    // Owner CSV export contains exact BigInt amounts, neutralized formulas, RFC 4180 quotes, UTF-8 Devanagari
    const csvRes = await request(app)
      .get(`/api/v1/shops/${env.shopId}/pos/payments/export`)
      .set('Authorization', `Bearer ${env.ownerToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain(',0.01,');
    expect(csvRes.text).toContain(',90071992547409.91,');
    expect(csvRes.text).toContain("'=SUM(A1:A2)");
    // PaymentModel trims leading \t on save, and escapeCsvTextCell neutralizes the remaining +1+1 formula.
    expect(csvRes.text).toContain("'+1+1");
    expect(csvRes.text).toContain('"\'=CMD|calc, ""रमेश"""');

    // Cross-shop isolation: Shop B CSV contains zero Shop A rows
    const bCsv = await request(app)
      .get(`/api/v1/shops/${envB.shopId}/pos/payments/export`)
      .set('Authorization', `Bearer ${envB.ownerToken}`);
    expect(bCsv.status).toBe(200);
    expect(bCsv.text).not.toContain('INV-2627-900001');
  });

  it('strictly allowlists settled payment statuses and confirmed refund method/status pairs in listPayments summary', async () => {
    const env = await seedShop('a');
    const shopObjId = new mongoose.Types.ObjectId(env.shopId);
    const saleObjId = new mongoose.Types.ObjectId();
    const retObjId = new mongoose.Types.ObjectId();
    const ownerObjId = new mongoose.Types.ObjectId(env.ownerUserId);
    const now = new Date();

    await PaymentModel.collection.insertMany([
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        invoiceNumber: 'INV-ALLOW-1',
        method: 'CASH',
        verificationSource: 'CASH_COUNTER',
        status: 'SUCCEEDED',
        amountMinor: 1_000,
        tenderedMinor: 1_000,
        changeDueMinor: 0,
        refundedAmountMinor: 0,
        reference: null,
        recordedByUserId: ownerObjId,
        paidAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        invoiceNumber: 'INV-ALLOW-2',
        method: 'UPI',
        verificationSource: 'MANUAL_ENTRY',
        status: 'PENDING',
        amountMinor: 2_000,
        tenderedMinor: null,
        changeDueMinor: 0,
        refundedAmountMinor: 0,
        reference: null,
        recordedByUserId: ownerObjId,
        paidAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        invoiceNumber: 'INV-ALLOW-3',
        method: 'CARD',
        verificationSource: 'MANUAL_ENTRY',
        status: 'UNEXPECTED_UNKNOWN',
        amountMinor: 9_999,
        tenderedMinor: null,
        changeDueMinor: 0,
        refundedAmountMinor: 0,
        reference: null,
        recordedByUserId: ownerObjId,
        paidAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        invoiceNumber: 'INV-ALLOW-4',
        method: 'CREDIT',
        verificationSource: 'CREDIT_ACCOUNT',
        status: 'RECORDED_CREDIT',
        amountMinor: 3_000,
        tenderedMinor: null,
        changeDueMinor: 0,
        refundedAmountMinor: 0,
        reference: null,
        recordedByUserId: ownerObjId,
        paidAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await RefundModel.collection.insertMany([
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        returnId: retObjId,
        paymentId: null,
        refundReference: 'REF-ALLOW-1',
        method: 'CASH',
        status: 'SUCCEEDED',
        amountMinor: 400,
        externalRef: null,
        processedByUserId: ownerObjId,
        idempotencyKey: 'ref-allow-1',
        processedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        returnId: retObjId,
        paymentId: null,
        refundReference: 'REF-ALLOW-2',
        method: 'UPI_MANUAL',
        status: 'INITIATED',
        amountMinor: 500,
        externalRef: null,
        processedByUserId: ownerObjId,
        idempotencyKey: 'ref-allow-2',
        processedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        returnId: retObjId,
        paymentId: null,
        refundReference: 'REF-ALLOW-3',
        method: 'KHATA_ADJUSTMENT',
        status: 'APPLIED_TO_KHATA',
        amountMinor: 600,
        externalRef: null,
        processedByUserId: ownerObjId,
        idempotencyKey: 'ref-allow-3',
        processedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        returnId: retObjId,
        paymentId: null,
        refundReference: 'REF-ALLOW-4',
        method: 'CUSTOMER_ADVANCE',
        status: 'SUCCEEDED', // mismatched status for non-cash method
        amountMinor: 700,
        externalRef: null,
        processedByUserId: ownerObjId,
        idempotencyKey: 'ref-allow-4',
        processedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId: saleObjId,
        returnId: retObjId,
        paymentId: null,
        refundReference: 'REF-ALLOW-5',
        method: 'CARD_MANUAL',
        status: 'FAILED',
        amountMinor: 800,
        externalRef: null,
        processedByUserId: ownerObjId,
        idempotencyKey: 'ref-allow-5',
        processedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const res = await request(app)
      .get(`/api/v1/shops/${env.shopId}/pos/payments`)
      .set('Authorization', `Bearer ${env.ownerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.summary).toEqual({
      cashMinor: 1_000,
      upiMinor: 0,
      cardMinor: 0,
      collectedMinor: 1_000,
      creditMinor: 3_000,
      totalSalesMinor: 4_000,
      pendingMinor: 2_000,
      refundPayoutsMinor: 400, // INITIATED 500 & FAILED 800 excluded
      khataAdjustmentsMinor: 600,
      customerAdvancesMinor: 0, // mismatched SUCCEEDED 700 excluded
      refundsMinor: 1_000,
    });
  });
});
