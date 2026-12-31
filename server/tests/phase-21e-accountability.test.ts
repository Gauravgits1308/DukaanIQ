import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { InvoiceModel } from '../src/modules/pos/invoice.model.js';
import { PaymentModel } from '../src/modules/pos/payment.model.js';
import { RefundModel } from '../src/modules/pos/refund.model.js';
import { ReturnModel } from '../src/modules/pos/return.model.js';
import { SaleModel } from '../src/modules/pos/sale.model.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;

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
    name,
  };
}

async function seedShop(prefix: 'a' | 'b') {
  const n = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `p21e-owner-${prefix}@example.com`,
    prefix === 'a' ? 'Owner A' : '=SUM(1+1) EvilOwner',
    `95550000${n}1`,
  );
  const manager = await registerUser(
    `p21e-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `95550000${n}2`,
  );
  const cashier1 = await registerUser(
    `p21e-c1-${prefix}@example.com`,
    `Asha Cashier ${prefix.toUpperCase()}`,
    `95550000${n}3`,
  );
  const cashier2 = await registerUser(
    `p21e-c2-${prefix}@example.com`,
    `Ravi Revoked ${prefix.toUpperCase()}`,
    `95550000${n}4`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Accountability Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `95550001${n}1`,
      address: '10 Market St',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      taxConfig: 'GST_REGULAR',
      gstin: prefix === 'a' ? '27AABCU9603R1ZM' : '27AABCU9603R1ZN',
    });
  expect(shopRes.status).toBe(201);
  const shopId = shopRes.body.shop.id as string;

  const [mgrMem, c1Mem, c2Mem] = await ShopMembershipModel.create([
    {
      userId: new mongoose.Types.ObjectId(manager.userId),
      shopId: new mongoose.Types.ObjectId(shopId),
      role: 'MANAGER',
      status: 'ACTIVE',
    },
    {
      userId: new mongoose.Types.ObjectId(cashier1.userId),
      shopId: new mongoose.Types.ObjectId(shopId),
      role: 'CASHIER',
      status: 'ACTIVE',
    },
    {
      userId: new mongoose.Types.ObjectId(cashier2.userId),
      shopId: new mongoose.Types.ObjectId(shopId),
      role: 'CASHIER',
      status: 'REVOKED',
      revokedAt: new Date('2026-12-22T00:00:00.000Z'),
      revokedBy: new mongoose.Types.ObjectId(owner.userId),
    },
  ]);

  return {
    shopId,
    owner: { ...owner, membershipId: shopRes.body.membership.id as string },
    manager: { ...manager, membershipId: mgrMem!._id.toString() },
    cashier1: { ...cashier1, membershipId: c1Mem!._id.toString() },
    cashier2: { ...cashier2, membershipId: c2Mem!._id.toString() },
  };
}

async function insertSaleDoc(args: {
  shopId: string;
  seq: number;
  cashierUserId: string | null;
  grandTotalMinor: number;
  paymentSummary: 'CASH' | 'UPI' | 'CARD' | 'CREDIT' | 'SPLIT';
  status?: 'COMPLETED' | 'PARTIALLY_RETURNED' | 'RETURNED' | 'VOIDED' | string;
  completedAt: Date;
}) {
  const shopObjId = new mongoose.Types.ObjectId(args.shopId);
  const invoiceId = new mongoose.Types.ObjectId();
  const invNumber = `INV-2627-${String(args.seq).padStart(6, '0')}`;
  const saleNumber = `SAL-2627-${String(args.seq).padStart(6, '0')}`;
  const dummySaleId = new mongoose.Types.ObjectId();

  await InvoiceModel.collection.insertOne({
    _id: invoiceId,
    shopId: shopObjId,
    saleId: dummySaleId,
    invoiceNumber: invNumber,
    invoiceType: 'TAX_INVOICE',
    financialYear: '2627',
    sequence: args.seq,
    issuedAt: args.completedAt,
    createdAt: args.completedAt,
  });

  await SaleModel.collection.insertOne({
    _id: dummySaleId,
    shopId: shopObjId,
    saleNumber,
    invoiceId,
    invoiceNumber: invNumber,
    cashierUserId: args.cashierUserId ? new mongoose.Types.ObjectId(args.cashierUserId) : null,
    customerId: null,
    customerSnapshot: {
      name: 'Walk-in Customer',
      phone: '9999999999',
      state: 'Maharashtra',
      gstin: null,
    },
    gstMode: 'INCLUSIVE',
    taxConfigSnapshot: 'GST_REGULAR',
    placeOfSupplyState: 'Maharashtra',
    items: [
      {
        lineId: new mongoose.Types.ObjectId(),
        productId: new mongoose.Types.ObjectId(),
        variantId: null,
        name: 'Dal 1kg',
        sku: `DAL-${args.seq}`,
        hsnCode: null,
        unitCode: 'kg',
        qtyMilli: 1000,
        returnedQtyMilli: 0,
        unitPriceMinor: args.grandTotalMinor,
        mrpMinor: args.grandTotalMinor,
        gstPercent: 0,
        taxInclusive: true,
        lineGrossMinor: args.grandTotalMinor,
        lineDiscountMinor: 0,
        allocatedBillDiscountMinor: 0,
        taxableMinor: args.grandTotalMinor,
        cgstMinor: 0,
        sgstMinor: 0,
        igstMinor: 0,
        lineTotalMinor: args.grandTotalMinor,
      },
    ],
    subtotalMinor: args.grandTotalMinor,
    totalDiscountMinor: 0,
    totalTaxableMinor: args.grandTotalMinor,
    totalCgstMinor: 0,
    totalSgstMinor: 0,
    totalIgstMinor: 0,
    totalTaxMinor: 0,
    roundOffMinor: 0,
    grandTotalMinor: args.grandTotalMinor,
    paymentSummary: args.paymentSummary,
    paymentStatus: args.paymentSummary === 'CREDIT' ? 'PENDING' : 'PAID',
    status: args.status ?? 'COMPLETED',
    idempotencyKey: `idem-${args.shopId}-${args.seq}`,
    requestHash: `hash-${args.shopId}-${args.seq}`,
    completedAt: args.completedAt,
    createdAt: args.completedAt,
    updatedAt: args.completedAt,
  });

  return {
    saleId: dummySaleId.toString(),
    invoiceId: invoiceId.toString(),
    invoiceNumber: invNumber,
  };
}

async function insertPaymentDoc(args: {
  shopId: string;
  saleId: string;
  invoiceNumber: string;
  method: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
  status: string;
  amountMinor: number;
  recordedByUserId: string | null;
  paidAt: Date;
}) {
  await PaymentModel.collection.insertOne({
    _id: new mongoose.Types.ObjectId(),
    shopId: new mongoose.Types.ObjectId(args.shopId),
    saleId: new mongoose.Types.ObjectId(args.saleId),
    invoiceNumber: args.invoiceNumber,
    method: args.method,
    verificationSource:
      args.method === 'CASH'
        ? 'CASH_COUNTER'
        : args.method === 'CREDIT'
          ? 'CREDIT_ACCOUNT'
          : 'MANUAL_ENTRY',
    status: args.status,
    amountMinor: args.amountMinor,
    tenderedMinor: args.method === 'CASH' ? args.amountMinor : null,
    changeDueMinor: 0,
    refundedAmountMinor: 0,
    reference: null,
    recordedByUserId: args.recordedByUserId
      ? new mongoose.Types.ObjectId(args.recordedByUserId)
      : null,
    paidAt: args.paidAt,
    createdAt: args.paidAt,
    updatedAt: args.paidAt,
  });
}

async function insertReturnAndRefunds(args: {
  shopId: string;
  saleId: string;
  invoiceId: string;
  seq: number;
  returnProcessedBy: string | null;
  totalRefundMinor: number;
  createdAt: Date;
  refunds: Array<{
    method:
      | 'CASH'
      | 'UPI_MANUAL'
      | 'CARD_MANUAL'
      | 'PROVIDER_REFUND'
      | 'KHATA_ADJUSTMENT'
      | 'CUSTOMER_ADVANCE';
    status?: string;
    amountMinor: number;
    processedBy: string | null;
    processedAt: Date;
  }>;
}) {
  const returnId = new mongoose.Types.ObjectId();
  await ReturnModel.collection.insertOne({
    _id: returnId,
    shopId: new mongoose.Types.ObjectId(args.shopId),
    saleId: new mongoose.Types.ObjectId(args.saleId),
    invoiceId: new mongoose.Types.ObjectId(args.invoiceId),
    returnNumber: `RET-2627-${String(args.seq).padStart(6, '0')}`,
    processedByUserId: args.returnProcessedBy
      ? new mongoose.Types.ObjectId(args.returnProcessedBy)
      : null,
    items: [
      {
        saleLineId: new mongoose.Types.ObjectId(),
        productId: new mongoose.Types.ObjectId(),
        variantId: null,
        qtyMilli: 1000,
        refundLineTotalMinor: args.totalRefundMinor,
        refundTaxMinor: 0,
        restockable: true,
        condition: 'SELLABLE',
      },
    ],
    reasonCode: 'CUSTOMER_RETURN',
    notes: null,
    totalRefundMinor: args.totalRefundMinor,
    totalTaxReversalMinor: 0,
    idempotencyKey: `ret-idem-${args.seq}`,
    requestHash: null,
    createdAt: args.createdAt,
  });

  for (let i = 0; i < args.refunds.length; i += 1) {
    const r = args.refunds[i]!;
    await RefundModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: new mongoose.Types.ObjectId(args.shopId),
      saleId: new mongoose.Types.ObjectId(args.saleId),
      returnId,
      paymentId: null,
      refundReference: `RFD-${args.seq}-${i + 1}`,
      method: r.method,
      status:
        r.status ??
        (r.method === 'KHATA_ADJUSTMENT' || r.method === 'CUSTOMER_ADVANCE'
          ? 'APPLIED_TO_KHATA'
          : 'SUCCEEDED'),
      amountMinor: r.amountMinor,
      externalRef: null,
      processedByUserId: r.processedBy ? new mongoose.Types.ObjectId(r.processedBy) : null,
      idempotencyKey: `rfd-idem-${args.seq}-${i + 1}`,
      processedAt: r.processedAt,
      createdAt: r.processedAt,
      updatedAt: r.processedAt,
    });
  }
}

describe('Phase 21E — Cashier Accountability & Operational Summaries APIs', () => {
  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
    await Promise.all([
      UserModel.init(),
      ShopModel.init(),
      ShopMembershipModel.init(),
      SaleModel.init(),
      PaymentModel.init(),
      ReturnModel.init(),
      RefundModel.init(),
      InvoiceModel.init(),
    ]);
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      ShopModel.deleteMany({}),
      ShopMembershipModel.collection.deleteMany({}),
      SaleModel.collection.deleteMany({}),
      PaymentModel.collection.deleteMany({}),
      ReturnModel.collection.deleteMany({}),
      RefundModel.collection.deleteMany({}),
      InvoiceModel.collection.deleteMany({}),
    ]);
  });

  it('enforces RBAC (Owner/Manager allowed, Cashier denied), cross-tenant isolation, and suspended-shop blocking', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    // Owner & Manager allowed on all 4 endpoints
    for (const actor of [shopA.owner, shopA.manager]) {
      const s = await request(app)
        .get(
          `/api/v1/shops/${shopA.shopId}/staff/accountability/summary?fromDate=2026-12-20&toDate=2026-12-20`,
        )
        .set('Authorization', `Bearer ${actor.token}`);
      expect(s.status).toBe(200);

      const a = await request(app)
        .get(
          `/api/v1/shops/${shopA.shopId}/staff/accountability/activity?fromDate=2026-12-20&toDate=2026-12-20`,
        )
        .set('Authorization', `Bearer ${actor.token}`);
      expect(a.status).toBe(200);

      const m = await request(app)
        .get(
          `/api/v1/shops/${shopA.shopId}/staff/${shopA.cashier1.membershipId}/accountability?fromDate=2026-12-20&toDate=2026-12-20`,
        )
        .set('Authorization', `Bearer ${actor.token}`);
      expect(m.status).toBe(200);

      const csv = await request(app)
        .get(
          `/api/v1/shops/${shopA.shopId}/staff/accountability/export.csv?fromDate=2026-12-20&toDate=2026-12-20`,
        )
        .set('Authorization', `Bearer ${actor.token}`);
      expect(csv.status).toBe(200);
      expect(csv.headers['content-type']).toContain('text/csv');
    }

    // Cashier denied on all 4 endpoints
    for (const path of [
      `/api/v1/shops/${shopA.shopId}/staff/accountability/summary`,
      `/api/v1/shops/${shopA.shopId}/staff/accountability/activity`,
      `/api/v1/shops/${shopA.shopId}/staff/${shopA.cashier1.membershipId}/accountability`,
      `/api/v1/shops/${shopA.shopId}/staff/accountability/export.csv`,
    ]) {
      const res = await request(app)
        .get(path)
        .set('Authorization', `Bearer ${shopA.cashier1.token}`);
      expect(res.status).toBe(403);
    }

    // Cross-tenant access rejected
    const crossShop = await request(app)
      .get(`/api/v1/shops/${shopB.shopId}/staff/accountability/summary`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(crossShop.status).toBe(403);

    // Cross-shop membershipId returns 404
    const crossMember = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/staff/${shopB.cashier1.membershipId}/accountability`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(crossMember.status).toBe(404);

    // Suspended shop blocked (Phase 21A enforcement)
    await ShopModel.updateOne({ _id: shopA.shopId }, { $set: { status: 'SUSPENDED' } });
    const suspended = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/staff/accountability/summary`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(suspended.status).toBe(403);
    expect(suspended.body.error.code).toBe('SHOP_SUSPENDED');
  });

  it('validates IST midnight boundaries, invalid date ranges, and returns zeroed empty periods', async () => {
    const shopA = await seedShop('a');

    // Just BEFORE 2026-12-20 00:00:00 IST (= 2026-12-19 18:29:59.999Z) -> excluded
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 1,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 11100,
      paymentSummary: 'CASH',
      completedAt: new Date('2026-12-19T18:29:59.999Z'),
    });
    // Exact START 2026-12-20 00:00:00 IST (= 2026-12-19 18:30:00.000Z) -> included
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 2,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 22200,
      paymentSummary: 'CASH',
      completedAt: new Date('2026-12-19T18:30:00.000Z'),
    });
    // Exact END-1ms 2026-12-20 23:59:59.999 IST (= 2026-12-20 18:29:59.999Z) -> included
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 3,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 33300,
      paymentSummary: 'CASH',
      completedAt: new Date('2026-12-20T18:29:59.999Z'),
    });
    // Exact NEXT DAY 2026-12-21 00:00:00 IST (= 2026-12-20 18:30:00.000Z) -> excluded
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 4,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 44400,
      paymentSummary: 'CASH',
      completedAt: new Date('2026-12-20T18:30:00.000Z'),
    });

    const res = await request(app)
      .get(
        `/api/v1/shops/${shopA.shopId}/staff/accountability/summary?fromDate=2026-12-20&toDate=2026-12-20`,
      )
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(res.status).toBe(200);
    expect(res.body.period.timezone).toBe('Asia/Kolkata');
    expect(res.body.totals.sales.completedSalesCount).toBe(2);
    expect(res.body.totals.sales.grossSalesMinor).toBe(55500);
    expect(res.body.totals.sales.averageTransactionMinor).toBe(27750);

    // Empty period returns clean zeros
    const emptyRes = await request(app)
      .get(
        `/api/v1/shops/${shopA.shopId}/staff/accountability/summary?fromDate=2026-11-01&toDate=2026-11-02`,
      )
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.totals.sales.completedSalesCount).toBe(0);
    expect(emptyRes.body.totals.sales.averageTransactionMinor).toBeNull();
    expect(emptyRes.body.cashiers).toEqual([]);
    expect(emptyRes.body.hasUnattributedActivity).toBe(false);

    // Invalid date ranges rejected
    for (const qs of [
      'fromDate=2026-12-25&toDate=2026-12-20',
      'fromDate=2025-01-01&toDate=2026-12-31',
      'fromDate=2026-02-31&toDate=2026-03-01',
    ]) {
      const bad = await request(app)
        .get(`/api/v1/shops/${shopA.shopId}/staff/accountability/summary?${qs}`)
        .set('Authorization', `Bearer ${shopA.owner.token}`);
      expect(bad.status).toBe(400);
    }
  });

  it('aggregates exact integer paise, separates credit/pending/refund categories, attributes processors independently, and surfaces unattributed records', async () => {
    const shopA = await seedShop('a');
    const ts = new Date('2026-12-20T06:00:00.000Z'); // 11:30 IST

    // Sale 10: created by Cashier 1 (active), split payment: CASH 10005 + UPI 20010 + CREDIT 5000 = 35015
    const s1 = await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 10,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 35015,
      paymentSummary: 'SPLIT',
      completedAt: ts,
    });
    await insertPaymentDoc({
      shopId: shopA.shopId,
      saleId: s1.saleId,
      invoiceNumber: s1.invoiceNumber,
      method: 'CASH',
      status: 'SUCCEEDED',
      amountMinor: 10005,
      recordedByUserId: shopA.cashier1.userId,
      paidAt: ts,
    });
    await insertPaymentDoc({
      shopId: shopA.shopId,
      saleId: s1.saleId,
      invoiceNumber: s1.invoiceNumber,
      method: 'UPI',
      status: 'RECORDED_MANUAL',
      amountMinor: 20010,
      recordedByUserId: shopA.cashier1.userId,
      paidAt: ts,
    });
    await insertPaymentDoc({
      shopId: shopA.shopId,
      saleId: s1.saleId,
      invoiceNumber: s1.invoiceNumber,
      method: 'CREDIT',
      status: 'RECORDED_CREDIT',
      amountMinor: 5000,
      recordedByUserId: shopA.cashier1.userId,
      paidAt: ts,
    });

    // Pending & failed payments must NEVER count in collectedMinor
    await insertPaymentDoc({
      shopId: shopA.shopId,
      saleId: s1.saleId,
      invoiceNumber: s1.invoiceNumber,
      method: 'CARD',
      status: 'PENDING',
      amountMinor: 9999,
      recordedByUserId: shopA.cashier1.userId,
      paidAt: ts,
    });
    await insertPaymentDoc({
      shopId: shopA.shopId,
      saleId: s1.saleId,
      invoiceNumber: s1.invoiceNumber,
      method: 'UPI',
      status: 'FAILED',
      amountMinor: 7777,
      recordedByUserId: shopA.cashier1.userId,
      paidAt: ts,
    });

    // Sale 11: created by Cashier 2 (REVOKED), CARD payment collected by MANAGER (processor != sale creator!)
    const s2 = await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 11,
      cashierUserId: shopA.cashier2.userId,
      grandTotalMinor: 40001,
      paymentSummary: 'CARD',
      completedAt: new Date('2026-12-20T07:00:00.000Z'),
    });
    await insertPaymentDoc({
      shopId: shopA.shopId,
      saleId: s2.saleId,
      invoiceNumber: s2.invoiceNumber,
      method: 'CARD',
      status: 'SUCCEEDED',
      amountMinor: 40001,
      recordedByUserId: shopA.manager.userId,
      paidAt: new Date('2026-12-20T07:05:00.000Z'),
    });

    // Voided sale counted separately, not in completedSalesCount or grossSalesMinor
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 12,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 15000,
      paymentSummary: 'CASH',
      status: 'VOIDED',
      completedAt: new Date('2026-12-20T08:00:00.000Z'),
    });

    // Return processed by MANAGER on Cashier 1's sale: separated payout + Khata + advance + FAILED refund
    await insertReturnAndRefunds({
      shopId: shopA.shopId,
      saleId: s1.saleId,
      invoiceId: s1.invoiceId,
      seq: 10,
      returnProcessedBy: shopA.manager.userId,
      totalRefundMinor: 15000,
      createdAt: new Date('2026-12-20T09:00:00.000Z'),
      refunds: [
        {
          method: 'CASH',
          amountMinor: 6000,
          processedBy: shopA.manager.userId,
          processedAt: new Date('2026-12-20T09:01:00.000Z'),
        },
        {
          method: 'KHATA_ADJUSTMENT',
          amountMinor: 5000,
          processedBy: shopA.manager.userId,
          processedAt: new Date('2026-12-20T09:02:00.000Z'),
        },
        {
          method: 'CUSTOMER_ADVANCE',
          amountMinor: 4000,
          processedBy: shopA.manager.userId,
          processedAt: new Date('2026-12-20T09:03:00.000Z'),
        },
        {
          method: 'CASH',
          status: 'FAILED',
          amountMinor: 9999,
          processedBy: shopA.manager.userId,
          processedAt: new Date('2026-12-20T09:04:00.000Z'),
        },
      ],
    });

    // Unattributed historical sale & payment
    const sUn = await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 13,
      cashierUserId: null,
      grandTotalMinor: 2500,
      paymentSummary: 'CASH',
      completedAt: new Date('2026-12-20T10:00:00.000Z'),
    });
    await insertPaymentDoc({
      shopId: shopA.shopId,
      saleId: sUn.saleId,
      invoiceNumber: sUn.invoiceNumber,
      method: 'CASH',
      status: 'SUCCEEDED',
      amountMinor: 2500,
      recordedByUserId: null,
      paidAt: new Date('2026-12-20T10:00:00.000Z'),
    });

    const summaryRes = await request(app)
      .get(
        `/api/v1/shops/${shopA.shopId}/staff/accountability/summary?fromDate=2026-12-20&toDate=2026-12-20`,
      )
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(summaryRes.status).toBe(200);

    const { totals, cashiers, hasUnattributedActivity } = summaryRes.body;
    expect(hasUnattributedActivity).toBe(true);

    // Shop totals
    expect(totals.sales.completedSalesCount).toBe(3); // s1, s2, sUn (voided excluded)
    expect(totals.sales.voidedSalesCount).toBe(1);
    expect(totals.sales.splitSalesCount).toBe(1);
    expect(totals.sales.grossSalesMinor).toBe(35015 + 40001 + 2500);
    expect(totals.payments.cashMinor).toBe(10005 + 2500);
    expect(totals.payments.upiMinor).toBe(20010);
    expect(totals.payments.cardMinor).toBe(40001);
    expect(totals.payments.collectedMinor).toBe(10005 + 2500 + 20010 + 40001); // CREDIT/PENDING/FAILED excluded!
    expect(totals.payments.creditMinor).toBe(5000);
    expect(totals.payments.pendingMinor).toBe(9999);
    expect(totals.returnsAndRefunds.returnsCount).toBe(1);
    expect(totals.returnsAndRefunds.refundPayoutsMinor).toBe(6000);
    expect(totals.returnsAndRefunds.khataAdjustmentsMinor).toBe(5000);
    expect(totals.returnsAndRefunds.customerAdvancesMinor).toBe(4000);
    expect(totals.returnsAndRefunds.refundsMinor).toBe(15000);

    // Verify independent processor attribution
    const c1 = cashiers.find((c: { userId: string | null }) => c.userId === shopA.cashier1.userId);
    expect(c1.sales.completedSalesCount).toBe(1);
    expect(c1.sales.voidedSalesCount).toBe(1);
    expect(c1.payments.collectedMinor).toBe(30015);
    expect(c1.payments.creditMinor).toBe(5000);
    expect(c1.returnsAndRefunds.returnsCount).toBe(0); // Manager processed the return!

    const c2 = cashiers.find((c: { userId: string | null }) => c.userId === shopA.cashier2.userId);
    expect(c2.membershipStatus).toBe('REVOKED');
    expect(c2.sales.completedSalesCount).toBe(1);
    expect(c2.payments.collectedMinor).toBe(0); // Manager recorded the CARD payment!

    const mgr = cashiers.find((c: { userId: string | null }) => c.userId === shopA.manager.userId);
    expect(mgr.sales.completedSalesCount).toBe(0);
    expect(mgr.payments.cardMinor).toBe(40001);
    expect(mgr.returnsAndRefunds.returnsCount).toBe(1);
    expect(mgr.returnsAndRefunds.refundPayoutsMinor).toBe(6000);

    // Unattributed row is explicit & placed last
    const unattr = cashiers[cashiers.length - 1];
    expect(unattr.isUnattributed).toBe(true);
    expect(unattr.userId).toBeNull();
    expect(unattr.displayName).toBe('Unattributed');
    expect(unattr.sales.grossSalesMinor).toBe(2500);

    // Activity timeline pagination is stable & DB-backed
    const p1 = await request(app)
      .get(
        `/api/v1/shops/${shopA.shopId}/staff/accountability/activity?fromDate=2026-12-20&toDate=2026-12-20&page=1&limit=4`,
      )
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    const p2 = await request(app)
      .get(
        `/api/v1/shops/${shopA.shopId}/staff/accountability/activity?fromDate=2026-12-20&toDate=2026-12-20&page=2&limit=4`,
      )
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(p1.status).toBe(200);
    expect(p2.status).toBe(200);
    expect(p1.body.total).toBe(16); // 4 sales + 7 payments + 1 return + 4 refunds
    const p1Ids = new Set(p1.body.items.map((i: { id: string }) => i.id));
    for (const item of p2.body.items) {
      expect(p1Ids.has(item.id)).toBe(false);
    }

    // CSV export is formula-safe, UTF-8, IST-formatted, and includes Unattributed
    const csvRes = await request(app)
      .get(
        `/api/v1/shops/${shopA.shopId}/staff/accountability/export.csv?fromDate=2026-12-20&toDate=2026-12-20`,
      )
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('UNATTRIBUTED');
    expect(csvRes.text).toContain('20/12/2026 to 20/12/2026 (Asia/Kolkata)');
    expect(csvRes.text).toContain('725.16'); // collectedMinor 72516 paise
    expect(csvRes.text).not.toContain('9999999999'); // no customer phone PII
  });

  it('classifies every actual SaleModel and RefundModel status strictly via allowlists (excluding INITIATED, FAILED, and unexpected statuses)', async () => {
    const shopA = await seedShop('a');
    const ts = new Date('2026-12-20T06:00:00.000Z');

    // Every actual SaleModel status + an unexpected legacy/incomplete status
    const sCompleted = await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 101,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 10000,
      paymentSummary: 'CASH',
      status: 'COMPLETED',
      completedAt: ts,
    });
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 102,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 20000,
      paymentSummary: 'CASH',
      status: 'PARTIALLY_RETURNED',
      completedAt: ts,
    });
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 103,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 30000,
      paymentSummary: 'CASH',
      status: 'RETURNED',
      completedAt: ts,
    });
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 104,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 40000,
      paymentSummary: 'CASH',
      status: 'VOIDED',
      completedAt: ts,
    });
    // Unexpected non-completed status (bypassing Mongoose validation to simulate corrupt/future record)
    await insertSaleDoc({
      shopId: shopA.shopId,
      seq: 105,
      cashierUserId: shopA.cashier1.userId,
      grandTotalMinor: 50000,
      paymentSummary: 'CASH',
      status: 'PENDING',
      completedAt: ts,
    });

    // Every actual RefundModel status + unexpected CANCELLED status
    await insertReturnAndRefunds({
      shopId: shopA.shopId,
      saleId: sCompleted.saleId,
      invoiceId: sCompleted.invoiceId,
      seq: 101,
      returnProcessedBy: shopA.manager.userId,
      totalRefundMinor: 10000,
      createdAt: ts,
      refunds: [
        // Confirmed payouts (SUCCEEDED & RECORDED_MANUAL)
        {
          method: 'CASH',
          status: 'SUCCEEDED',
          amountMinor: 1100,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        {
          method: 'UPI_MANUAL',
          status: 'RECORDED_MANUAL',
          amountMinor: 2200,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        // Confirmed non-cash adjustments (APPLIED_TO_KHATA)
        {
          method: 'KHATA_ADJUSTMENT',
          status: 'APPLIED_TO_KHATA',
          amountMinor: 3300,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        {
          method: 'CUSTOMER_ADVANCE',
          status: 'APPLIED_TO_KHATA',
          amountMinor: 4400,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        // Pending/initiated refunds (must NOT count as completed payouts/adjustments!)
        {
          method: 'PROVIDER_REFUND',
          status: 'INITIATED',
          amountMinor: 5500,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        {
          method: 'CASH',
          status: 'INITIATED',
          amountMinor: 6600,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        {
          method: 'KHATA_ADJUSTMENT',
          status: 'INITIATED',
          amountMinor: 7700,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        // Failed & unexpected CANCELLED refunds (must be excluded completely)
        {
          method: 'CASH',
          status: 'FAILED',
          amountMinor: 8800,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        {
          method: 'CARD_MANUAL',
          status: 'CANCELLED',
          amountMinor: 9900,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        // Mismatched status/method (must NOT be counted as confirmed payout or khata)
        {
          method: 'CASH',
          status: 'APPLIED_TO_KHATA',
          amountMinor: 1200,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
        {
          method: 'KHATA_ADJUSTMENT',
          status: 'SUCCEEDED',
          amountMinor: 1300,
          processedBy: shopA.manager.userId,
          processedAt: ts,
        },
      ],
    });

    const res = await request(app)
      .get(
        `/api/v1/shops/${shopA.shopId}/staff/accountability/summary?fromDate=2026-12-20&toDate=2026-12-20`,
      )
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(res.status).toBe(200);

    const { sales, returnsAndRefunds } = res.body.totals;

    // Sales: COMPLETED + PARTIALLY_RETURNED + RETURNED only (VOIDED & PENDING excluded!)
    expect(sales.completedSalesCount).toBe(3);
    expect(sales.partiallyReturnedSalesCount).toBe(1);
    expect(sales.returnedSalesCount).toBe(1);
    expect(sales.voidedSalesCount).toBe(1);
    expect(sales.otherStatusSalesCount).toBe(1);
    expect(sales.grossSalesMinor).toBe(60000); // 10000 + 20000 + 30000

    // Refunds: strict allowlist per method + status
    expect(returnsAndRefunds.refundPayoutsMinor).toBe(3300); // 1100 SUCCEEDED + 2200 RECORDED_MANUAL
    expect(returnsAndRefunds.khataAdjustmentsMinor).toBe(3300); // APPLIED_TO_KHATA only
    expect(returnsAndRefunds.customerAdvancesMinor).toBe(4400); // APPLIED_TO_KHATA only
    expect(returnsAndRefunds.refundsMinor).toBe(11000); // 3300 + 3300 + 4400
    expect(returnsAndRefunds.pendingRefundsMinor).toBe(19800); // 5500 + 6600 + 7700 INITIATED

    // CSV includes Pending Refunds column and confirmed payout figure
    const csvRes = await request(app)
      .get(
        `/api/v1/shops/${shopA.shopId}/staff/accountability/export.csv?fromDate=2026-12-20&toDate=2026-12-20`,
      )
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Pending Refunds (INR)');
    expect(csvRes.text).toContain('198.00');
  });
});
