import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let replSet: MongoMemoryReplSet;
let app: ReturnType<(typeof import('../src/app.js'))['createApp']>;
let ShopMembershipModel: (typeof import('../src/modules/shops/shopMembership.model.js'))['ShopMembershipModel'];
let InventoryBalanceModel: (typeof import('../src/modules/inventory/inventoryBalance.model.js'))['InventoryBalanceModel'];
let StockMovementModel: (typeof import('../src/modules/inventory/stockMovement.model.js'))['StockMovementModel'];
let SaleModel: (typeof import('../src/modules/pos/sale.model.js'))['SaleModel'];
let InvoiceModel: (typeof import('../src/modules/pos/invoice.model.js'))['InvoiceModel'];
let PaymentModel: (typeof import('../src/modules/pos/payment.model.js'))['PaymentModel'];
let HeldBillModel: (typeof import('../src/modules/pos/heldBill.model.js'))['HeldBillModel'];
let ProductModel: (typeof import('../src/modules/inventory/product.model.js'))['ProductModel'];
let ShopModel: (typeof import('../src/modules/shops/shop.model.js'))['ShopModel'];

const baseShopPayload = {
  name: 'Fatafat Kirana Store',
  shopType: 'KIRANA_GENERAL',
  businessCategory: 'GROCERIES_STAPLES',
  contactPhone: '9876543210',
  address: 'Shop 4, Laxmi Market',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411038',
  taxConfig: 'GST_REGULAR',
  gstin: '27AABCU9603R1ZM',
};

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'pos-integration-test-secret-key-at-least-32-chars';
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());

  const [appMod, memMod, balMod, movMod, saleMod, invMod, payMod, heldMod, prodMod, shopMod] =
    await Promise.all([
      import('../src/app.js'),
      import('../src/modules/shops/shopMembership.model.js'),
      import('../src/modules/inventory/inventoryBalance.model.js'),
      import('../src/modules/inventory/stockMovement.model.js'),
      import('../src/modules/pos/sale.model.js'),
      import('../src/modules/pos/invoice.model.js'),
      import('../src/modules/pos/payment.model.js'),
      import('../src/modules/pos/heldBill.model.js'),
      import('../src/modules/inventory/product.model.js'),
      import('../src/modules/shops/shop.model.js'),
    ]);

  app = appMod.createApp();
  ShopMembershipModel = memMod.ShopMembershipModel;
  InventoryBalanceModel = balMod.InventoryBalanceModel;
  StockMovementModel = movMod.StockMovementModel;
  SaleModel = saleMod.SaleModel;
  InvoiceModel = invMod.InvoiceModel;
  PaymentModel = payMod.PaymentModel;
  HeldBillModel = heldMod.HeldBillModel;
  ProductModel = prodMod.ProductModel;
  ShopModel = shopMod.ShopModel;

  // Initialize indexes upfront to avoid catalog-change WriteConflict inside fresh transactions.
  await Promise.all([
    ShopModel.init(),
    ShopMembershipModel.init(),
    ProductModel.init(),
    InventoryBalanceModel.init(),
    StockMovementModel.init(),
    SaleModel.init(),
    InvoiceModel.init(),
    PaymentModel.init(),
    HeldBillModel.init(),
  ]);
});

beforeEach(async () => {
  await Promise.all([
    mongoose.connection.collection('users').deleteMany({}),
    mongoose.connection.collection('shops').deleteMany({}),
    mongoose.connection.collection('shopMemberships').deleteMany({}),
    mongoose.connection.collection('authSessions').deleteMany({}),
    mongoose.connection.collection('categories').deleteMany({}),
    mongoose.connection.collection('units').deleteMany({}),
    mongoose.connection.collection('products').deleteMany({}),
    mongoose.connection.collection('inventoryBalances').deleteMany({}),
    mongoose.connection.collection('stockMovements').deleteMany({}),
    mongoose.connection.collection('sales').deleteMany({}),
    mongoose.connection.collection('payments').deleteMany({}),
    mongoose.connection.collection('invoices').deleteMany({}),
    mongoose.connection.collection('invoiceCounters').deleteMany({}),
    mongoose.connection.collection('heldBills').deleteMany({}),
    mongoose.connection.collection('returns').deleteMany({}),
    mongoose.connection.collection('refunds').deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

async function setupShopWithProducts(email: string, phone: string, name = 'Fatafat Kirana') {
  const reg = await request(app).post('/api/v1/auth/register').send({
    name: 'Shop Owner',
    email,
    phone,
    password: 'StrongPassword1',
    acceptTerms: true,
  });
  const token = reg.body.accessToken as string;
  const shop = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${token}`)
    .send({ ...baseShopPayload, name, contactPhone: phone });
  const shopId = shop.body.shop.id as string;

  const cat = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/categories`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'Groceries' });
  const units = await request(app)
    .get(`/api/v1/shops/${shopId}/inventory/units`)
    .set('Authorization', `Bearer ${token}`);
  const pktId = (units.body.items as Array<{ id: string; code: string }>).find(
    (u) => u.code === 'pkt',
  )!.id;

  const surf = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      name: 'Surf Excel 1kg',
      sku: 'SURF-1KG',
      barcode: '8901030888001',
      hsnCode: '3402',
      categoryId: cat.body.category.id,
      unitId: pktId,
      mrpMinor: 13500,
      sellingPriceMinor: 13500,
      purchasePriceMinor: 11000,
      gstPercent: 18,
      taxInclusive: true,
      openingStock: 20,
    });

  const milk = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      name: 'Amul Taaza 500ml',
      sku: 'AMUL-500',
      barcode: '8901262010016',
      hsnCode: '0401',
      categoryId: cat.body.category.id,
      unitId: pktId,
      mrpMinor: 2700,
      sellingPriceMinor: 2700,
      purchasePriceMinor: 2400,
      gstPercent: 0,
      taxInclusive: true,
      openingStock: 10,
    });

  return {
    token,
    ownerId: reg.body.user.id as string,
    shopId,
    surfId: surf.body.product.id as string,
    milkId: milk.body.product.id as string,
  };
}

async function addCashier(shopId: string, email: string, phone: string) {
  const reg = await request(app).post('/api/v1/auth/register').send({
    name: 'Cashier Staff',
    email,
    phone,
    password: 'StrongPassword1',
    acceptTerms: true,
  });
  await ShopMembershipModel.create({
    userId: reg.body.user.id,
    shopId,
    role: 'CASHIER',
    status: 'ACTIVE',
  });
  return { token: reg.body.accessToken as string, userId: reg.body.user.id as string };
}

describe('Fatafat Bill — POS Checkout, Payments, Invoices & Ledger', () => {
  it('supports search/barcode lookup, cash checkout with change, GST extraction, and inventory deduction', async () => {
    const s = await setupShopWithProducts('cash@example.com', '9876543210');

    const byBarcode = await request(app)
      .get(`/api/v1/shops/${s.shopId}/pos/products/barcode/8901030888001`)
      .set('Authorization', `Bearer ${s.token}`);
    expect(byBarcode.status).toBe(200);
    expect(byBarcode.body.product.hsnCode).toBe('3402');

    const missingBarcode = await request(app)
      .get(`/api/v1/shops/${s.shopId}/pos/products/barcode/0000000000`)
      .set('Authorization', `Bearer ${s.token}`);
    expect(missingBarcode.status).toBe(404);
    expect(missingBarcode.body.error.code).toBe('BARCODE_NOT_FOUND');

    // Owner applies ₹5 discount on Surf Excel (13500 - 500 = 13000) + 2 milk (5400) = 18400 paise
    const checkout = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .set('Idempotency-Key', 'pos-cash-key-001')
      .send({
        items: [
          {
            productId: s.surfId,
            quantity: 1,
            expectedUnitPriceMinor: 13500,
            lineDiscount: { type: 'FLAT', amountMinor: 500 },
          },
          { productId: s.milkId, quantity: 2, expectedUnitPriceMinor: 2700 },
        ],
        tenders: [{ method: 'CASH', amountMinor: 18400, tenderedMinor: 20000 }],
      });

    expect(checkout.status).toBe(201);
    expect(checkout.body.sale.grandTotalMinor).toBe(18400);
    expect(checkout.body.sale.totalCgstMinor).toBe(991);
    expect(checkout.body.sale.totalSgstMinor).toBe(992);
    expect(checkout.body.sale.paymentStatus).toBe('PAID');
    expect(checkout.body.payments[0].changeDueMinor).toBe(1600);
    expect(checkout.body.invoice.invoiceNumber).toMatch(/^INV-\d{4}-000001$/);

    // Check inventory balances decremented (Surf: 20-1=19, Milk: 10-2=8)
    const surfBal = await InventoryBalanceModel.findOne({ shopId: s.shopId, productId: s.surfId });
    const milkBal = await InventoryBalanceModel.findOne({ shopId: s.shopId, productId: s.milkId });
    expect(surfBal?.quantityMilli).toBe(19_000);
    expect(milkBal?.quantityMilli).toBe(8_000);
  });

  it('records manual UPI/CARD honestly, prevents duplicate UTR, validates SPLIT, and blocks CREDIT', async () => {
    const s = await setupShopWithProducts('pay@example.com', '9876543211');

    // Credit / Udhaar disabled
    const credit = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.milkId, quantity: 1 }],
        tenders: [{ method: 'CREDIT', amountMinor: 2700 }],
      });
    expect(credit.status).toBe(400);

    // Manual UPI checkout -> MUST be RECORDED_MANUAL, NEVER SUCCEEDED
    const upi = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.milkId, quantity: 1 }],
        tenders: [{ method: 'UPI', amountMinor: 2700, reference: '612948201944' }],
      });
    expect(upi.status).toBe(201);
    expect(upi.body.sale.paymentStatus).toBe('PAID_MANUAL_REF');
    expect(upi.body.payments[0].verificationSource).toBe('MANUAL_ENTRY');
    expect(upi.body.payments[0].status).toBe('RECORDED_MANUAL');

    // Duplicate UTR blocked in same shop
    const dupUtr = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.milkId, quantity: 1 }],
        tenders: [{ method: 'UPI', amountMinor: 2700, reference: '612948201944' }],
      });
    expect(dupUtr.status).toBe(409);
    expect(dupUtr.body.error.code).toBe('DUPLICATE_PAYMENT_REFERENCE');

    // Split payment mismatch rejected
    const badSplit = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.surfId, quantity: 1 }],
        tenders: [
          { method: 'CASH', amountMinor: 5000 },
          { method: 'CARD', amountMinor: 5000, reference: 'CARD-001' },
        ],
      });
    expect(badSplit.status).toBe(400);
    expect(badSplit.body.error.code).toBe('PAYMENT_MISMATCH');

    // Valid split payment (CASH 10000 + CARD 3500 = 13500)
    const okSplit = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.surfId, quantity: 1 }],
        tenders: [
          { method: 'CASH', amountMinor: 10000 },
          { method: 'CARD', amountMinor: 3500, reference: 'CARD-001' },
        ],
      });
    expect(okSplit.status).toBe(201);
    expect(okSplit.body.sale.paymentSummary).toBe('SPLIT');
    expect(okSplit.body.sale.paymentStatus).toBe('PAID_MANUAL_REF');
    expect(okSplit.body.payments).toHaveLength(2);
  });

  it('blocks insufficient stock, price tampering, and rolls back cleanly on transaction failure', async () => {
    const s = await setupShopWithProducts('guard@example.com', '9876543212');

    // Price tampering / stale price guard
    const priceChanged = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.milkId, quantity: 1, expectedUnitPriceMinor: 100 }],
        tenders: [{ method: 'CASH', amountMinor: 100 }],
      });
    expect(priceChanged.status).toBe(409);
    expect(priceChanged.body.error.code).toBe('PRICE_CHANGED');

    // Insufficient stock (milk has 10)
    const lowStock = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.milkId, quantity: 15 }],
        tenders: [{ method: 'CASH', amountMinor: 15 * 2700 }],
      });
    expect(lowStock.status).toBe(409);
    expect(lowStock.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await SaleModel.countDocuments({ shopId: s.shopId })).toBe(0);
    expect(await InvoiceModel.countDocuments({ shopId: s.shopId })).toBe(0);

    // Forced failure during StockMovementModel.create rolls back Sale, Payment, Invoice & balance
    const spy = vi
      .spyOn(StockMovementModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated ledger failure'));
    const failed = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.milkId, quantity: 2 }],
        tenders: [{ method: 'CASH', amountMinor: 5400 }],
      });
    expect(failed.status).toBe(500);
    spy.mockRestore();

    expect(await SaleModel.countDocuments({ shopId: s.shopId })).toBe(0);
    expect(await PaymentModel.countDocuments({ shopId: s.shopId })).toBe(0);
    expect(await InvoiceModel.countDocuments({ shopId: s.shopId })).toBe(0);
    const bal = await InventoryBalanceModel.findOne({ shopId: s.shopId, productId: s.milkId });
    expect(bal?.quantityMilli).toBe(10_000);
  });

  it('guarantees idempotency, concurrent invoice uniqueness, and cross-tenant/RBAC isolation', async () => {
    const shopA = await setupShopWithProducts('posA@example.com', '9876543213', 'Shop A');
    const shopB = await setupShopWithProducts('posB@example.com', '9876543214', 'Shop B');
    const cashier = await addCashier(shopA.shopId, 'cashier-pos@example.com', '9876543298');

    // Duplicate checkout sequential + conflict
    const first = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shopA.token}`)
      .set('Idempotency-Key', 'idem-checkout-001')
      .send({
        items: [{ productId: shopA.milkId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 2700 }],
      });
    expect(first.status).toBe(201);

    const replay = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shopA.token}`)
      .set('Idempotency-Key', 'idem-checkout-001')
      .send({
        items: [{ productId: shopA.milkId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 2700 }],
      });
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.sale.id).toBe(first.body.sale.id);

    const reusedWrong = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${shopA.token}`)
      .set('Idempotency-Key', 'idem-checkout-001')
      .send({
        items: [{ productId: shopA.surfId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 13500 }],
      });
    expect(reusedWrong.status).toBe(409);
    expect(reusedWrong.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Concurrent distinct checkouts -> unique sequential invoice numbers
    const race = await Promise.all(
      [1, 2, 3].map((n) =>
        request(app)
          .post(`/api/v1/shops/${shopA.shopId}/pos/checkout`)
          .set('Authorization', `Bearer ${shopA.token}`)
          .set('Idempotency-Key', `concurrent-sale-${n}`)
          .send({
            items: [{ productId: shopA.milkId, quantity: 1 }],
            tenders: [{ method: 'CASH', amountMinor: 2700 }],
          }),
      ),
    );
    expect(race.every((r) => r.status === 201)).toBe(true);
    const invNumbers = new Set(race.map((r) => r.body.invoice.invoiceNumber as string));
    expect(invNumbers.size).toBe(3);

    // Cashier cannot apply discounts
    const cashierDisc = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${cashier.token}`)
      .send({
        items: [
          {
            productId: shopA.surfId,
            quantity: 1,
            lineDiscount: { type: 'FLAT', amountMinor: 100 },
          },
        ],
        tenders: [{ method: 'CASH', amountMinor: 13400 }],
      });
    expect(cashierDisc.status).toBe(403);
    expect(cashierDisc.body.error.code).toBe('DISCOUNT_NOT_ALLOWED');

    // Cashier CAN sell without discount, and CANNOT view owner's sale or receipt
    const cashierSale = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${cashier.token}`)
      .send({
        items: [{ productId: shopA.surfId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 13500 }],
      });
    expect(cashierSale.status).toBe(201);

    const listForCashier = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/pos/sales`)
      .set('Authorization', `Bearer ${cashier.token}`);
    expect(listForCashier.body.items).toHaveLength(1);
    expect(listForCashier.body.items[0].id).toBe(cashierSale.body.sale.id);

    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/pos/sales/${first.body.sale.id}`)
          .set('Authorization', `Bearer ${cashier.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/pos/sales/${first.body.sale.id}/receipt`)
          .set('Authorization', `Bearer ${cashier.token}`)
      ).status,
    ).toBe(403);

    // Cross-tenant denied
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/pos/sales/${first.body.sale.id}`)
          .set('Authorization', `Bearer ${shopB.token}`)
      ).status,
    ).toBe(403);
  });

  it('handles held bill expiry, immutable returns/refunds, idempotent refunds, and reconciles inventory', async () => {
    const s = await setupShopWithProducts('ret@example.com', '9876543215');

    // Held bill creation & expiry check even before TTL sweep
    const held = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/held-bills`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        label: 'Yellow bag',
        items: [{ productId: s.surfId, quantity: 2 }],
      });
    expect(held.status).toBe(201);
    await HeldBillModel.updateOne(
      { _id: held.body.heldBill.id },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );
    const expiredResume = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/held-bills/${held.body.heldBill.id}/resume`)
      .set('Authorization', `Bearer ${s.token}`);
    expect(expiredResume.status).toBe(410);

    // Sell 3 Surf Excel + 2 Milk
    const saleRes = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [
          { productId: s.surfId, quantity: 3 },
          { productId: s.milkId, quantity: 2 },
        ],
        tenders: [{ method: 'CASH', amountMinor: 3 * 13500 + 2 * 2700 }],
      });
    expect(saleRes.status).toBe(201);
    const saleId = saleRes.body.sale.id as string;
    const surfLineId = saleRes.body.sale.items[0].lineId as string;
    const milkLineId = saleRes.body.sale.items[1].lineId as string;

    // Partial return: 1 Surf SELLABLE (restockable) + 1 Milk DAMAGED (NOT restockable)
    const ret1 = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${s.token}`)
      .set('Idempotency-Key', 'ret-key-001')
      .send({
        items: [
          { saleLineId: surfLineId, quantity: 1, condition: 'SELLABLE', restockable: true },
          { saleLineId: milkLineId, quantity: 1, condition: 'DAMAGED', restockable: false },
        ],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'CASH',
      });
    expect(ret1.status).toBe(201);
    expect(ret1.body.return.totalRefundMinor).toBe(13500 + 2700);
    expect(ret1.body.refund.status).toBe('SUCCEEDED');

    // Original Sale record in MongoDB MUST remain untouched (returnedQtyMilli still 0, status COMPLETED)!
    const rawSale = await SaleModel.findById(saleId).lean();
    expect(rawSale?.status).toBe('COMPLETED');
    expect(rawSale?.items[0]?.returnedQtyMilli).toBe(0);

    // Over-return blocked (only 2 Surf left returnable)
    const overRet = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ saleLineId: surfLineId, quantity: 3, condition: 'SELLABLE', restockable: true }],
        reasonCode: 'CUSTOMER_RETURN',
      });
    expect(overRet.status).toBe(409);
    expect(overRet.body.error.code).toBe('RETURN_QTY_EXCEEDED');

    // Return remaining 2 Surf without inline refund, then test idempotent & over-refund
    const ret2 = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ saleLineId: surfLineId, quantity: 2, condition: 'SELLABLE', restockable: true }],
        reasonCode: 'CUSTOMER_RETURN',
      });
    expect(ret2.status).toBe(201);
    const ret2Id = ret2.body.return.id as string;

    const ref1 = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/returns/${ret2Id}/refunds`)
      .set('Authorization', `Bearer ${s.token}`)
      .set('Idempotency-Key', 'ref-key-002')
      .send({ method: 'CASH', amountMinor: 2 * 13500 });
    expect(ref1.status).toBe(201);

    const refReplay = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/returns/${ret2Id}/refunds`)
      .set('Authorization', `Bearer ${s.token}`)
      .set('Idempotency-Key', 'ref-key-002')
      .send({ method: 'CASH', amountMinor: 2 * 13500 });
    expect(refReplay.status).toBe(200);
    expect(refReplay.headers['idempotent-replayed']).toBe('true');

    const overRef = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/returns/${ret2Id}/refunds`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({ method: 'CASH', amountMinor: 100 });
    expect(overRef.status).toBe(409);
    expect(overRef.body.error.code).toBe('REFUND_EXCEEDS_PAID');

    // Verify damaged milk did NOT restock: Surf 20 - 3 + 1 + 2 = 20; Milk 10 - 2 + 0 = 8!
    for (const [pId, expectedMilli] of [
      [s.surfId, 20_000],
      [s.milkId, 8_000],
    ] as const) {
      const bal = await InventoryBalanceModel.findOne({ shopId: s.shopId, productId: pId }).lean();
      const movs = await StockMovementModel.find({ shopId: s.shopId, productId: pId }).lean();
      const sumDelta = movs.reduce((acc, m) => acc + m.quantityDeltaMilli, 0);
      expect(bal?.quantityMilli).toBe(expectedMilli);
      expect(bal?.quantityMilli).toBe(sumDelta);
    }

    // Payments CSV export works for owner & escapes formula-injection characters
    await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.milkId, quantity: 1 }],
        tenders: [{ method: 'UPI', amountMinor: 2700, reference: '=CMD|calc!A0' }],
      });
    const csv = await request(app)
      .get(`/api/v1/shops/${s.shopId}/pos/payments/export`)
      .set('Authorization', `Bearer ${s.token}`);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Invoice Number');
    expect(csv.text).toContain("'=CMD|calc!A0");

    // Concurrent duplicate refund idempotency race applies refund ONCE
    const refRaceSale = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [{ productId: s.surfId, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 13500 }],
      });
    const refRaceRet = await request(app)
      .post(`/api/v1/shops/${s.shopId}/pos/sales/${refRaceSale.body.sale.id}/returns`)
      .set('Authorization', `Bearer ${s.token}`)
      .send({
        items: [
          {
            saleLineId: refRaceSale.body.sale.items[0].lineId,
            quantity: 1,
            condition: 'SELLABLE',
            restockable: true,
          },
        ],
        reasonCode: 'CUSTOMER_RETURN',
      });
    const refRace = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${s.shopId}/pos/returns/${refRaceRet.body.return.id}/refunds`)
        .set('Authorization', `Bearer ${s.token}`)
        .set('Idempotency-Key', 'ref-race-key-999')
        .send({ method: 'CASH', amountMinor: 13500 }),
      request(app)
        .post(`/api/v1/shops/${s.shopId}/pos/returns/${refRaceRet.body.return.id}/refunds`)
        .set('Authorization', `Bearer ${s.token}`)
        .set('Idempotency-Key', 'ref-race-key-999')
        .send({ method: 'CASH', amountMinor: 13500 }),
    ]);
    expect(refRace.map((r) => r.status).sort()).toEqual([200, 201]);

    // Final ledger reconciliation check on Surf Excel & Amul Milk
    for (const pId of [s.surfId, s.milkId]) {
      const bal = await InventoryBalanceModel.findOne({ shopId: s.shopId, productId: pId }).lean();
      const movs = await StockMovementModel.find({ shopId: s.shopId, productId: pId }).lean();
      expect(bal?.quantityMilli).toBe(movs.reduce((acc, m) => acc + m.quantityDeltaMilli, 0));
    }
  });
});
