import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { returnLineDtoSchema, saleLineDtoSchema } from '@dukaaniq/contracts';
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
import { SupplierModel } from '../src/modules/purchases/supplier.model.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;

interface SeededShop {
  shopId: string;
  ownerToken: string;
  ownerCookie: string;
  ownerUserId: string;
  managerToken: string;
  cashierToken: string;
  categoryId: string;
  unitId: string;
  productId: string;
  customerId: string;
}

function extractRefreshCookie(setCookieHeader: string[] | undefined): string {
  const cookie = (setCookieHeader ?? []).find((c) => c.startsWith('dukaaniq_rt='));
  if (!cookie) throw new Error('Missing dukaaniq_rt cookie');
  return cookie.split(';')[0] ?? '';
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
    cookie: extractRefreshCookie(res.headers['set-cookie'] as string[] | undefined),
    userId: res.body.user.id as string,
  };
}

async function seedShop(
  prefix: 'a' | 'b',
  sharedOwner?: { token: string; cookie: string; userId: string },
): Promise<SeededShop> {
  const num = prefix === 'a' ? '1' : '2';
  const owner =
    sharedOwner ??
    (await registerUser(
      `p21a-owner-${prefix}@example.com`,
      `Owner ${prefix.toUpperCase()}`,
      `96660000${num}1`,
    ));
  const manager = await registerUser(
    `p21a-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `96660000${num}2`,
  );
  const cashier = await registerUser(
    `p21a-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `96660000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Phase21A Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `96660001${num}1`,
      address: '12 Market Road',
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
    .send({ name: `Staples ${prefix.toUpperCase()}` });
  expect(catRes.status).toBe(201);
  const categoryId = catRes.body.category.id as string;

  const unitRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/units`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'Packet', code: `pkt${prefix}`, allowFractional: false });
  expect(unitRes.status).toBe(201);
  const unitId = unitRes.body.unit.id as string;

  const prodRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Toor Dal 1kg ${prefix.toUpperCase()}`,
      sku: `TD-1KG-${prefix.toUpperCase()}`,
      categoryId,
      unitId,
      mrpMinor: 15_000,
      sellingPriceMinor: 12_000, // ₹120.00
      purchasePriceMinor: 9_500, // ₹95.00 authoritative cost
      gstPercent: 0,
      taxInclusive: true,
      openingStock: 50,
    });
  expect(prodRes.status).toBe(201);
  const productId = prodRes.body.product.id as string;

  const policyRes = await request(app)
    .put(`/api/v1/shops/${shopId}/customers/policy`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      creditEnabledByDefault: true,
      defaultCreditLimitMinor: 500_000,
      defaultCreditPeriodDays: 15,
      overdueGraceDays: 0,
      overdueAction: 'BLOCK',
      limitExceededAction: 'BLOCK',
      allowStandaloneManualUdhaar: false,
    });
  expect(policyRes.status).toBe(200);

  const custRes = await request(app)
    .post(`/api/v1/shops/${shopId}/customers`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Customer ${prefix.toUpperCase()}`,
      phone: `96660002${num}1`,
      creditEnabled: true,
      creditLimitMinor: 500_000,
      creditPeriodDays: 15,
    });
  expect(custRes.status).toBe(201);
  const customerId = custRes.body.customer.id as string;

  return {
    shopId,
    ownerToken: owner.token,
    ownerCookie: owner.cookie,
    ownerUserId: owner.userId,
    managerToken: manager.token,
    cashierToken: cashier.token,
    categoryId,
    unitId,
    productId,
    customerId,
  };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'test-secret-key-with-at-least-32-characters-21a-test';
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());

  await Promise.all([
    UserModel.init(),
    ShopModel.init(),
    ShopMembershipModel.init(),
    AuthSessionModel.init(),
    CategoryModel.init(),
    UnitModel.init(),
    ProductModel.init(),
    InventoryBalanceModel.init(),
    StockMovementModel.init(),
    InvoiceCounterModel.init(),
    InvoiceModel.init(),
    SaleModel.init(),
    PaymentModel.init(),
    ReturnModel.init(),
    RefundModel.init(),
    SupplierModel.init(),
    CustomerModel.init(),
    CustomerCounterModel.init(),
    ShopCreditPolicyModel.init(),
    CustomerCreditLimitEventModel.init(),
    CustomerReceivableModel.init(),
    CustomerPaymentModel.init(),
    CustomerLedgerEntryModel.init(),
  ]);
}, 60_000);

beforeEach(async () => {
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Phase 21A — Workstream A: Additive SaleLine COGS Snapshot', () => {
  it('captures authoritative Product.purchasePriceMinor across CASH, CREDIT, and SPLIT + CREDIT sales', async () => {
    const shop = await seedShop('a');

    // 1. Cash sale
    const cashRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [{ productId: shop.productId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 12_000, tenderedMinor: 12_000 }],
        idempotencyKey: 'cogs-cash-1',
      });
    expect(cashRes.status).toBe(201);
    expect(cashRes.body.sale.items[0].unitCostSnapshotMinor).toBe(9_500);
    expect(cashRes.body.sale.items[0].unitPriceMinor).toBe(12_000);

    // 2. Full CREDIT sale
    const creditRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [{ productId: shop.productId, quantity: 1 }],
        customer: { id: shop.customerId, name: 'Customer A' },
        tenders: [{ method: 'CREDIT', amountMinor: 12_000 }],
        idempotencyKey: 'cogs-credit-1',
      });
    expect(creditRes.status).toBe(201);
    expect(creditRes.body.sale.items[0].unitCostSnapshotMinor).toBe(9_500);

    // 3. SPLIT + CREDIT sale
    const splitRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [{ productId: shop.productId, quantity: 1 }],
        customer: { id: shop.customerId, name: 'Customer A' },
        tenders: [
          { method: 'CASH', amountMinor: 5_000, tenderedMinor: 5_000 },
          { method: 'CREDIT', amountMinor: 7_000 },
        ],
        idempotencyKey: 'cogs-split-1',
      });
    expect(splitRes.status).toBe(201);
    expect(splitRes.body.sale.items[0].unitCostSnapshotMinor).toBe(9_500);

    // Verify exact integer paise persistence in MongoDB
    const persistedSales = await SaleModel.find({ shopId: shop.shopId }).lean();
    expect(persistedSales).toHaveLength(3);
    for (const s of persistedSales) {
      expect(s.items[0]!.unitCostSnapshotMinor).toBe(9_500);
      expect(Number.isSafeInteger(s.items[0]!.unitCostSnapshotMinor)).toBe(true);
    }

    // Cashier must NOT see wholesale purchase cost in checkout or sale detail DTOs
    const cashierSale = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shop.cashierToken}`)
      .send({
        items: [{ productId: shop.productId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 12_000, tenderedMinor: 12_000 }],
        idempotencyKey: 'cogs-cashier-1',
      });
    expect(cashierSale.status).toBe(201);
    expect(cashierSale.body.sale.items[0].unitCostSnapshotMinor).toBeUndefined();

    // Persisted doc STILL captured cost even though Cashier DTO omitted it
    const cashierDoc = await SaleModel.findById(cashierSale.body.sale.id).lean();
    expect(cashierDoc?.items[0]?.unitCostSnapshotMinor).toBe(9_500);

    const cashierRead = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/pos/sales/${cashierSale.body.sale.id}`)
      .set('Authorization', `Bearer ${shop.cashierToken}`);
    expect(cashierRead.status).toBe(200);
    expect(cashierRead.body.sale.items[0].unitCostSnapshotMinor).toBeUndefined();

    // Manager (has reports.read) DOES see the snapshot
    const mgrRead = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/pos/sales/${cashierSale.body.sale.id}`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(mgrRead.status).toBe(200);
    expect(mgrRead.body.sale.items[0].unitCostSnapshotMinor).toBe(9_500);
  });

  it('retains independent cost snapshots across product cost changes and preserves original cost on returns', async () => {
    const shop = await seedShop('a');

    // Sale 1 at purchase cost ₹95.00 (9,500 paise)
    const sale1 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [{ productId: shop.productId, quantity: 2 }],
        tenders: [{ method: 'CASH', amountMinor: 24_000, tenderedMinor: 24_000 }],
        idempotencyKey: 'cogs-change-1',
      });
    expect(sale1.status).toBe(201);
    expect(sale1.body.sale.items[0].unitCostSnapshotMinor).toBe(9_500);

    // Update product purchase cost to ₹108.50 (10,850 paise)
    const patchProd = await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/inventory/products/${shop.productId}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ purchasePriceMinor: 10_850 });
    expect(patchProd.status).toBe(200);

    // Sale 2 captures new cost ₹108.50 (10,850 paise)
    const sale2 = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [{ productId: shop.productId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 12_000, tenderedMinor: 12_000 }],
        idempotencyKey: 'cogs-change-2',
      });
    expect(sale2.status).toBe(201);
    expect(sale2.body.sale.items[0].unitCostSnapshotMinor).toBe(10_850);

    // Re-read Sale 1: historical snapshot MUST stay 9,500 (never recalculated from 10,850)
    const sale1Read = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/pos/sales/${sale1.body.sale.id}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(sale1Read.status).toBe(200);
    expect(sale1Read.body.sale.items[0].unitCostSnapshotMinor).toBe(9_500);

    // Return 1 unit of Sale 1 AFTER product cost changed to 10,850:
    // Return line MUST preserve Sale 1's original 9,500 snapshot!
    const retRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/sales/${sale1.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [
          {
            saleLineId: sale1.body.sale.items[0].lineId,
            quantity: 1,
            restockable: true,
            condition: 'SELLABLE',
          },
        ],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'CASH',
        idempotencyKey: 'cogs-return-1',
      });
    expect(retRes.status).toBe(201);
    expect(retRes.body.return.items[0].unitCostSnapshotMinor).toBe(9_500);

    const retDoc = await ReturnModel.findById(retRes.body.return.id).lean();
    expect(retDoc?.items[0]?.unitCostSnapshotMinor).toBe(9_500);

    // listReturns exposes snapshot to owner, omits for cashier
    const ownerReturns = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/pos/returns`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(ownerReturns.status).toBe(200);
    expect(ownerReturns.body.items[0].items[0].unitCostSnapshotMinor).toBe(9_500);

    const cashierReturns = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/pos/returns`)
      .set('Authorization', `Bearer ${shop.cashierToken}`);
    expect(cashierReturns.status).toBe(200);
    expect(cashierReturns.body.items[0].items[0].unitCostSnapshotMinor).toBeUndefined();
  });

  it('keeps historical sales without unitCostSnapshotMinor readable and never treats missing cost as zero', async () => {
    const shop = await seedShop('a');

    // Create a sale, then remove unitCostSnapshotMinor directly in MongoDB to simulate a pre-21A document
    const created = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [{ productId: shop.productId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 12_000, tenderedMinor: 12_000 }],
        idempotencyKey: 'cogs-legacy-1',
      });
    expect(created.status).toBe(201);

    await mongoose.connection
      .collection('sales')
      .updateOne(
        { _id: new mongoose.Types.ObjectId(created.body.sale.id as string) },
        { $unset: { 'items.0.unitCostSnapshotMinor': '' } },
      );

    const readRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/pos/sales/${created.body.sale.id}`)
      .set('Authorization', `Bearer ${shop.ownerToken}`);
    expect(readRes.status).toBe(200);
    expect(readRes.body.sale.items[0].unitCostSnapshotMinor).toBeUndefined();
    expect('unitCostSnapshotMinor' in readRes.body.sale.items[0]).toBe(false);

    // Returning a historical sale without cost snapshot MUST NOT backfill from current Product cost
    const retRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/sales/${created.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [
          {
            saleLineId: created.body.sale.items[0].lineId,
            quantity: 1,
            restockable: true,
            condition: 'SELLABLE',
          },
        ],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'CASH',
        idempotencyKey: 'cogs-legacy-ret-1',
      });
    expect(retRes.status).toBe(201);
    expect(retRes.body.return.items[0].unitCostSnapshotMinor).toBeUndefined();
    expect('unitCostSnapshotMinor' in retRes.body.return.items[0]).toBe(false);

    const retDoc = await ReturnModel.findById(retRes.body.return.id).lean();
    expect(retDoc?.items[0]?.unitCostSnapshotMinor).toBeUndefined();
  });

  it('rejects negative, fractional, or null unitCostSnapshotMinor at schema, contract, and checkout layers', async () => {
    const shop = await seedShop('a');

    // Contract schema validation
    const baseSaleLine = {
      lineId: 'l1',
      productId: shop.productId,
      variantId: null,
      name: 'Item',
      sku: 'SKU1',
      hsnCode: null,
      unitCode: 'pkt',
      quantity: 1,
      returnedQuantity: 0,
      unitPriceMinor: 12_000,
      mrpMinor: 15_000,
      gstPercent: 0 as const,
      taxInclusive: true,
      lineGrossMinor: 12_000,
      lineDiscountMinor: 0,
      allocatedBillDiscountMinor: 0,
      taxableMinor: 12_000,
      cgstMinor: 0,
      sgstMinor: 0,
      igstMinor: 0,
      lineTotalMinor: 12_000,
    };
    expect(saleLineDtoSchema.safeParse(baseSaleLine).success).toBe(true);
    expect(
      saleLineDtoSchema.safeParse({ ...baseSaleLine, unitCostSnapshotMinor: 9_500 }).success,
    ).toBe(true);
    expect(
      saleLineDtoSchema.safeParse({ ...baseSaleLine, unitCostSnapshotMinor: -1 }).success,
    ).toBe(false);
    expect(
      saleLineDtoSchema.safeParse({ ...baseSaleLine, unitCostSnapshotMinor: 99.5 }).success,
    ).toBe(false);
    expect(
      saleLineDtoSchema.safeParse({ ...baseSaleLine, unitCostSnapshotMinor: null }).success,
    ).toBe(false);

    const baseReturnLine = {
      saleLineId: 'l1',
      productId: shop.productId,
      variantId: null,
      quantity: 1,
      refundLineTotalMinor: 12_000,
      refundTaxMinor: 0,
      restockable: true,
      condition: 'SELLABLE' as const,
    };
    expect(returnLineDtoSchema.safeParse(baseReturnLine).success).toBe(true);
    expect(
      returnLineDtoSchema.safeParse({ ...baseReturnLine, unitCostSnapshotMinor: -5 }).success,
    ).toBe(false);
    expect(
      returnLineDtoSchema.safeParse({ ...baseReturnLine, unitCostSnapshotMinor: 12.34 }).success,
    ).toBe(false);

    // Mongoose schema validation rejects invalid cost
    const invalidSale = new SaleModel({
      shopId: new mongoose.Types.ObjectId(shop.shopId),
      saleNumber: 'SAL-2627-999999',
      invoiceId: new mongoose.Types.ObjectId(),
      invoiceNumber: 'INV-2627-999999',
      cashierUserId: new mongoose.Types.ObjectId(shop.ownerUserId),
      customerSnapshot: { name: 'Walk-in Customer' },
      gstMode: 'INCLUSIVE',
      taxConfigSnapshot: 'GST_REGULAR',
      placeOfSupplyState: 'Maharashtra',
      items: [
        {
          lineId: new mongoose.Types.ObjectId(),
          productId: new mongoose.Types.ObjectId(shop.productId),
          variantId: null,
          name: 'Bad Cost',
          sku: 'BAD1',
          unitCode: 'pkt',
          qtyMilli: 1000,
          returnedQtyMilli: 0,
          unitPriceMinor: 12_000,
          unitCostSnapshotMinor: -100,
          mrpMinor: 15_000,
          gstPercent: 0,
          taxInclusive: true,
          lineGrossMinor: 12_000,
          lineDiscountMinor: 0,
          allocatedBillDiscountMinor: 0,
          taxableMinor: 12_000,
          cgstMinor: 0,
          sgstMinor: 0,
          igstMinor: 0,
          lineTotalMinor: 12_000,
        },
      ],
      subtotalMinor: 12_000,
      totalDiscountMinor: 0,
      totalTaxableMinor: 12_000,
      totalCgstMinor: 0,
      totalSgstMinor: 0,
      totalIgstMinor: 0,
      totalTaxMinor: 0,
      roundOffMinor: 0,
      grandTotalMinor: 12_000,
      paymentSummary: 'CASH',
      paymentStatus: 'PAID',
      status: 'COMPLETED',
      idempotencyKey: 'bad-cost-1',
      requestHash: 'hash',
    });
    await expect(invalidSale.validate()).rejects.toThrow(/unitCostSnapshotMinor/);

    // Corrupt product cost in DB causes checkout to fail cleanly with zero persisted sale
    await mongoose.connection
      .collection('products')
      .updateOne(
        { _id: new mongoose.Types.ObjectId(shop.productId) },
        { $set: { purchasePriceMinor: -50 } },
      );

    const badCheckout = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        items: [{ productId: shop.productId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 12_000, tenderedMinor: 12_000 }],
        idempotencyKey: 'cogs-bad-prod-cost-1',
      });
    expect(badCheckout.status).toBe(409);
    expect(await SaleModel.countDocuments({ shopId: shop.shopId })).toBe(0);
  });

  it('leaves no partial sale when checkout transaction aborts', async () => {
    const shop = await seedShop('a');
    const spy = vi
      .spyOn(InvoiceModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated invoice failure'));

    try {
      const res = await request(app)
        .post(`/api/v1/shops/${shop.shopId}/pos/checkout`)
        .set('Authorization', `Bearer ${shop.ownerToken}`)
        .send({
          items: [{ productId: shop.productId, quantity: 2 }],
          tenders: [{ method: 'CASH', amountMinor: 24_000, tenderedMinor: 24_000 }],
          idempotencyKey: 'cogs-tx-rollback-1',
        });
      expect(res.status).toBe(500);

      expect(await SaleModel.countDocuments({ shopId: shop.shopId })).toBe(0);
      expect(await PaymentModel.countDocuments({ shopId: shop.shopId })).toBe(0);
      const bal = await InventoryBalanceModel.findOne({
        shopId: shop.shopId,
        productId: shop.productId,
      }).lean();
      expect(bal?.quantityMilli).toBe(50_000);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Phase 21A — Workstream B: Suspended-Shop Enforcement', () => {
  it('blocks all normal GET/POST/PATCH shop operations for a suspended shop while keeping another active shop working', async () => {
    const sharedOwner = await registerUser(
      'p21a-multi-owner@example.com',
      'Multi Owner',
      '9777000001',
    );
    const shopA = await seedShop('a', sharedOwner);
    const shopB = await seedShop('b', sharedOwner);
    const outsider = await registerUser('p21a-outsider@example.com', 'Outsider', '9777000099');

    // Active shop works before suspension
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}`)
          .set('Authorization', `Bearer ${shopA.ownerToken}`)
      ).status,
    ).toBe(200);

    // Suspend Shop A only
    await ShopModel.updateOne({ _id: shopA.shopId }, { $set: { status: 'SUSPENDED' } });

    // Existing access token is immediately blocked on suspended Shop A
    const existingTokenCheck = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`);
    expect(existingTokenCheck.status).toBe(403);
    expect(existingTokenCheck.body.error.code).toBe('SHOP_SUSPENDED');

    // Refreshed session token STILL blocked on suspended shop
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', shopA.ownerCookie);
    expect(refreshRes.status).toBe(200);
    const freshToken = refreshRes.body.accessToken as string;

    const blockedChecks = [
      // Shop reads & onboarding patch
      request(app)
        .get(`/api/v1/shops/${shopA.shopId}`)
        .set('Authorization', `Bearer ${freshToken}`),
      request(app)
        .get(`/api/v1/shops/${shopA.shopId}/membership`)
        .set('Authorization', `Bearer ${freshToken}`),
      request(app)
        .patch(`/api/v1/shops/${shopA.shopId}/onboarding`)
        .set('Authorization', `Bearer ${freshToken}`)
        .send({ onboardingStatus: 'INCOMPLETE' }),
      request(app)
        .get(`/api/v1/shops/${shopA.shopId}/permissions/pos-sell`)
        .set('Authorization', `Bearer ${shopA.cashierToken}`),
      // POS checkout & reads
      request(app)
        .get(`/api/v1/shops/${shopA.shopId}/pos/products`)
        .set('Authorization', `Bearer ${freshToken}`),
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/pos/checkout`)
        .set('Authorization', `Bearer ${freshToken}`)
        .send({
          items: [{ productId: shopA.productId, quantity: 1 }],
          tenders: [{ method: 'CASH', amountMinor: 12_000, tenderedMinor: 12_000 }],
          idempotencyKey: 'susp-pos-1',
        }),
      // Inventory mutations & reads
      request(app)
        .get(`/api/v1/shops/${shopA.shopId}/inventory/products`)
        .set('Authorization', `Bearer ${shopA.managerToken}`),
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/inventory/categories`)
        .set('Authorization', `Bearer ${freshToken}`)
        .send({ name: 'Blocked Cat' }),
      // Purchases & suppliers
      request(app)
        .get(`/api/v1/shops/${shopA.shopId}/suppliers`)
        .set('Authorization', `Bearer ${freshToken}`),
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/suppliers`)
        .set('Authorization', `Bearer ${freshToken}`)
        .send({
          businessName: 'Blocked Supplier',
          phone: '9876543210',
          city: 'Pune',
          state: 'Maharashtra',
        }),
      // Customers & Khata financial mutations
      request(app)
        .get(`/api/v1/shops/${shopA.shopId}/customers`)
        .set('Authorization', `Bearer ${freshToken}`),
      request(app)
        .post(`/api/v1/shops/${shopA.shopId}/customers/${shopA.customerId}/payments`)
        .set('Authorization', `Bearer ${freshToken}`)
        .send({
          amountMinor: 1_000,
          method: 'CASH',
          autoAllocateFifo: true,
          idempotencyKey: 'susp-pay-1',
        }),
    ];

    const responses = await Promise.all(blockedChecks);
    for (const r of responses) {
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('SHOP_SUSPENDED');
    }

    // Verify zero side effects occurred on suspended shop
    expect(await SaleModel.countDocuments({ shopId: shopA.shopId })).toBe(0);
    expect(await CustomerPaymentModel.countDocuments({ shopId: shopA.shopId })).toBe(0);

    // Non-member outsider MUST receive MEMBERSHIP_REQUIRED (never leak SHOP_SUSPENDED)
    const outsiderRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(outsiderRes.status).toBe(403);
    expect(outsiderRes.body.error.code).toBe('MEMBERSHIP_REQUIRED');

    // Invalid shopId returns 404 SHOP_NOT_FOUND
    const invalidRes = await request(app)
      .get('/api/v1/shops/not-a-valid-id')
      .set('Authorization', `Bearer ${freshToken}`);
    expect(invalidRes.status).toBe(404);
    expect(invalidRes.body.error.code).toBe('SHOP_NOT_FOUND');

    // Unauthenticated call returns 401 UNAUTHENTICATED (auth runs before membership/suspension)
    const unauthRes = await request(app).get(`/api/v1/shops/${shopA.shopId}`);
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.error.code).toBe('UNAUTHENTICATED');

    // Same owner's ACTIVE Shop B continues working normally!
    const shopBRead = await request(app)
      .get(`/api/v1/shops/${shopB.shopId}`)
      .set('Authorization', `Bearer ${freshToken}`);
    expect(shopBRead.status).toBe(200);

    const shopBCheckout = await request(app)
      .post(`/api/v1/shops/${shopB.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${freshToken}`)
      .send({
        items: [{ productId: shopB.productId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 12_000, tenderedMinor: 12_000 }],
        idempotencyKey: 'active-shop-b-1',
      });
    expect(shopBCheckout.status).toBe(201);
    expect(shopBCheckout.body.sale.items[0].unitCostSnapshotMinor).toBe(9_500);
  });
});
