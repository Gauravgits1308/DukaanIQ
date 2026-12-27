import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let replSet: MongoMemoryReplSet;
let app: ReturnType<(typeof import('../src/app.js'))['createApp']>;
let ShopMembershipModel: (typeof import('../src/modules/shops/shopMembership.model.js'))['ShopMembershipModel'];
let InventoryBalanceModel: (typeof import('../src/modules/inventory/inventoryBalance.model.js'))['InventoryBalanceModel'];
let StockMovementModel: (typeof import('../src/modules/inventory/stockMovement.model.js'))['StockMovementModel'];

const baseShopPayload = {
  name: 'Sharma General Store',
  shopType: 'KIRANA_GENERAL',
  businessCategory: 'GROCERIES_STAPLES',
  contactPhone: '9876543210',
  address: 'Shop 4, Laxmi Market',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411038',
};

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'inventory-test-secret-key-at-least-32-characters-long';
  // Real replica set so MongoDB multi-document ACID transactions execute natively.
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());

  const [{ createApp }, userMod, shopMod, memMod, catMod, unitMod, prodMod, balMod, movMod] =
    await Promise.all([
      import('../src/app.js'),
      import('../src/modules/users/user.model.js'),
      import('../src/modules/shops/shop.model.js'),
      import('../src/modules/shops/shopMembership.model.js'),
      import('../src/modules/inventory/category.model.js'),
      import('../src/modules/inventory/unit.model.js'),
      import('../src/modules/inventory/product.model.js'),
      import('../src/modules/inventory/inventoryBalance.model.js'),
      import('../src/modules/inventory/stockMovement.model.js'),
    ]);
  app = createApp();
  ShopMembershipModel = memMod.ShopMembershipModel;
  InventoryBalanceModel = balMod.InventoryBalanceModel;
  StockMovementModel = movMod.StockMovementModel;

  // Build indexes upfront so first replica-set transactions never hit cold-start catalog/IX locks.
  await Promise.all([
    userMod.UserModel.init(),
    shopMod.ShopModel.init(),
    ShopMembershipModel.init(),
    catMod.CategoryModel.init(),
    unitMod.UnitModel.init(),
    prodMod.ProductModel.init(),
    InventoryBalanceModel.init(),
    StockMovementModel.init(),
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
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

async function setupShop(email: string, phone: string, shopName = 'Sharma General Store') {
  const reg = await request(app).post('/api/v1/auth/register').send({
    name: 'Test Owner',
    email,
    phone,
    password: 'StrongPassword1',
    acceptTerms: true,
  });
  const token = reg.body.accessToken as string;
  const shop = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${token}`)
    .send({ ...baseShopPayload, name: shopName, contactPhone: phone });
  return { token, userId: reg.body.user.id as string, shopId: shop.body.shop.id as string };
}

async function seedCategoryAndUnit(shopId: string, token: string, catName = 'Atta & Rice') {
  const catRes = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/categories`)
    .set('Authorization', `Bearer ${token}`)
    .send({ name: catName, subcategories: ['Chakki Atta'] });
  const unitsRes = await request(app)
    .get(`/api/v1/shops/${shopId}/inventory/units`)
    .set('Authorization', `Bearer ${token}`);
  const pktUnit = (unitsRes.body.items as Array<{ id: string; code: string }>).find(
    (u) => u.code === 'pkt',
  )!;
  const kgUnit = (unitsRes.body.items as Array<{ id: string; code: string }>).find(
    (u) => u.code === 'kg',
  )!;
  return { categoryId: catRes.body.category.id as string, pktUnit, kgUnit };
}

describe('Mera Stock — Categories & Units', () => {
  it('creates categories, enforces case-insensitive uniqueness per shop, and blocks archiving used categories', async () => {
    const { token, shopId } = await setupShop('cat@example.com', '9876543210');

    const cat = await request(app)
      .post(`/api/v1/shops/${shopId}/inventory/categories`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Dairy Products', subcategories: ['Milk', 'Paneer'] });
    expect(cat.status).toBe(201);

    const dup = await request(app)
      .post(`/api/v1/shops/${shopId}/inventory/categories`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'dairy products' });
    expect(dup.status).toBe(409);

    const unitsRes = await request(app)
      .get(`/api/v1/shops/${shopId}/inventory/units`)
      .set('Authorization', `Bearer ${token}`);
    const pktId = (unitsRes.body.items as Array<{ id: string; code: string }>).find(
      (u) => u.code === 'pkt',
    )!.id;

    await request(app)
      .post(`/api/v1/shops/${shopId}/inventory/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Amul Taaza 500ml',
        sku: 'AMUL-500',
        categoryId: cat.body.category.id,
        unitId: pktId,
        mrpMinor: 2800,
        sellingPriceMinor: 2700,
        purchasePriceMinor: 2450,
        gstPercent: 0,
      });

    const delUsed = await request(app)
      .delete(`/api/v1/shops/${shopId}/inventory/categories/${cat.body.category.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delUsed.status).toBe(409);
    expect(delUsed.body.error.code).toBe('CATEGORY_IN_USE');
  });

  it('seeds standard Indian units and validates custom unit conversions', async () => {
    const { token, shopId } = await setupShop('unit@example.com', '9876543210');

    const list = await request(app)
      .get(`/api/v1/shops/${shopId}/inventory/units`)
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    const codes = (list.body.items as Array<{ code: string }>).map((u) => u.code);
    expect(codes).toEqual(
      expect.arrayContaining(['pc', 'pkt', 'kg', 'g', 'L', 'ml', 'doz', 'box', 'ctn']),
    );

    const customOk = await request(app)
      .post(`/api/v1/shops/${shopId}/inventory/units`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        code: 'sack',
        name: 'Sack (25 kg)',
        allowFractional: false,
        baseUnitCode: 'kg',
        conversionFactor: 25,
      });
    expect(customOk.status).toBe(201);
    expect(customOk.body.unit.conversionFactor).toBe(25);

    const badConv = await request(app)
      .post(`/api/v1/shops/${shopId}/inventory/units`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'bag', name: 'Bag', baseUnitCode: 'unknown', conversionFactor: 10 });
    expect(badConv.status).toBe(400);
    expect(badConv.body.error.code).toBe('INVALID_CONVERSION');
  });
});

describe('Mera Stock — Products, Stock Ledger & Isolation', () => {
  it('enforces SKU/barcode uniqueness within a shop, allows reuse across shops, and rejects invalid money', async () => {
    const shopA = await setupShop('a@example.com', '9876543210', 'Shop A');
    const shopB = await setupShop('b@example.com', '9876543211', 'Shop B');
    const metaA = await seedCategoryAndUnit(shopA.shopId, shopA.token);
    const metaB = await seedCategoryAndUnit(shopB.shopId, shopB.token);

    // Reject float / negative paise
    const badMoney = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${shopA.token}`)
      .send({
        name: 'Bad Price Item',
        sku: 'BAD-1',
        categoryId: metaA.categoryId,
        unitId: metaA.pktUnit.id,
        mrpMinor: 100.5,
        sellingPriceMinor: -10,
        purchasePriceMinor: 500,
      });
    expect(badMoney.status).toBe(400);

    const prodA = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${shopA.token}`)
      .send({
        name: 'Aashirvaad Atta 5kg',
        brand: 'ITC',
        sku: 'DIQ-ATT-005',
        barcode: '8901725123456',
        categoryId: metaA.categoryId,
        unitId: metaA.kgUnit.id,
        mrpMinor: 29500,
        sellingPriceMinor: 28200,
        purchasePriceMinor: 24500,
        gstPercent: 5,
        openingStock: 10.5,
        minStockThreshold: 5,
        variants: [
          {
            name: '10 kg',
            sku: 'DIQ-ATT-010',
            mrpMinor: 54500,
            sellingPriceMinor: 51800,
            purchasePriceMinor: 47000,
          },
        ],
      });
    expect(prodA.status).toBe(201);
    expect(prodA.body.product.currentStock).toBe(10.5);
    expect(prodA.body.product.variants).toHaveLength(1);

    // Duplicate SKU in same shop
    const dupSku = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${shopA.token}`)
      .send({
        name: 'Another Atta',
        sku: 'DIQ-ATT-005',
        categoryId: metaA.categoryId,
        unitId: metaA.kgUnit.id,
        mrpMinor: 29500,
        sellingPriceMinor: 28000,
        purchasePriceMinor: 24000,
      });
    expect(dupSku.status).toBe(409);
    expect(dupSku.body.error.code).toBe('DUPLICATE_SKU');

    // Duplicate barcode in same shop
    const dupBarcode = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${shopA.token}`)
      .send({
        name: 'Another Item',
        sku: 'OTHER-1',
        barcode: '8901725123456',
        categoryId: metaA.categoryId,
        unitId: metaA.kgUnit.id,
        mrpMinor: 10000,
        sellingPriceMinor: 9000,
        purchasePriceMinor: 8000,
      });
    expect(dupBarcode.status).toBe(409);
    expect(dupBarcode.body.error.code).toBe('DUPLICATE_BARCODE');

    // Same SKU & barcode in Shop B is allowed!
    const prodB = await request(app)
      .post(`/api/v1/shops/${shopB.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${shopB.token}`)
      .send({
        name: 'Aashirvaad Atta 5kg',
        sku: 'DIQ-ATT-005',
        barcode: '8901725123456',
        categoryId: metaB.categoryId,
        unitId: metaB.kgUnit.id,
        mrpMinor: 29500,
        sellingPriceMinor: 28500,
        purchasePriceMinor: 24500,
      });
    expect(prodB.status).toBe(201);

    // Cross-tenant read & adjustment rejected
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${shopA.shopId}/inventory/products/${prodA.body.product.id}`)
          .set('Authorization', `Bearer ${shopB.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(
            `/api/v1/shops/${shopA.shopId}/inventory/products/${prodA.body.product.id}/adjustments`,
          )
          .set('Authorization', `Bearer ${shopB.token}`)
          .send({ mode: 'ADD', quantity: 5, reasonCode: 'PHYSICAL_COUNT', notes: 'Attack' })
      ).status,
    ).toBe(403);
  });

  it('maintains ACID ledger consistency, blocks negative stock, handles concurrent adjustments, and enforces RBAC', async () => {
    const owner = await setupShop('ledger@example.com', '9876543210');
    const meta = await seedCategoryAndUnit(owner.shopId, owner.token);

    // Create cashier member
    const cashierReg = await request(app).post('/api/v1/auth/register').send({
      name: 'Cashier User',
      email: 'cashier-inv@example.com',
      phone: '9876543299',
      password: 'StrongPassword1',
      acceptTerms: true,
    });
    await ShopMembershipModel.create({
      userId: cashierReg.body.user.id,
      shopId: owner.shopId,
      role: 'CASHIER',
      status: 'ACTIVE',
    });

    const prod = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Tata Salt 1kg',
        sku: 'TATA-1KG',
        categoryId: meta.categoryId,
        unitId: meta.pktUnit.id,
        mrpMinor: 2800,
        sellingPriceMinor: 2800,
        purchasePriceMinor: 2350,
        minStockThreshold: 10,
      });
    const productId = prod.body.product.id as string;

    // Record opening stock separately + reject duplicate opening stock
    const opening = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products/${productId}/opening-stock`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ quantity: 20, notes: 'Initial count' });
    expect(opening.status).toBe(201);

    const dupOpening = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products/${productId}/opening-stock`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ quantity: 5 });
    expect(dupOpening.status).toBe(409);
    expect(dupOpening.body.error.code).toBe('OPENING_STOCK_EXISTS');

    // Cashier can read, CANNOT adjust stock
    expect(
      (
        await request(app)
          .get(`/api/v1/shops/${owner.shopId}/inventory/products/${productId}`)
          .set('Authorization', `Bearer ${cashierReg.body.accessToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${owner.shopId}/inventory/products/${productId}/adjustments`)
          .set('Authorization', `Bearer ${cashierReg.body.accessToken}`)
          .send({ mode: 'ADD', quantity: 5, reasonCode: 'PHYSICAL_COUNT', notes: 'Nope' })
      ).status,
    ).toBe(403);

    // Reject insufficient stock (20 - 25 < 0)
    const tooMuch = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products/${productId}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ mode: 'REMOVE', quantity: 25, reasonCode: 'DAMAGED', notes: 'Too high' });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_STOCK');

    // Concurrent stock adjustments (5x +3 and 5x -1 -> net +10 => final 30)
    const ops = [
      ...Array.from({ length: 5 }, () =>
        request(app)
          .post(`/api/v1/shops/${owner.shopId}/inventory/products/${productId}/adjustments`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ mode: 'ADD', quantity: 3, reasonCode: 'PHYSICAL_COUNT', notes: 'Add batch' }),
      ),
      ...Array.from({ length: 5 }, () =>
        request(app)
          .post(`/api/v1/shops/${owner.shopId}/inventory/products/${productId}/adjustments`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ mode: 'REMOVE', quantity: 1, reasonCode: 'DAMAGED', notes: 'Damaged pkt' }),
      ),
    ];
    const results = await Promise.all(ops);
    expect(results.every((r) => r.status === 201)).toBe(true);

    // Reconcile balance strictly against immutable StockMovement ledger!
    const balanceDoc = await InventoryBalanceModel.findOne({
      shopId: owner.shopId,
      productId,
      variantId: null,
    }).lean();
    const movements = await StockMovementModel.find({
      shopId: owner.shopId,
      productId,
    }).lean();
    const sumDeltaMilli = movements.reduce((acc, m) => acc + m.quantityDeltaMilli, 0);

    expect(balanceDoc?.quantityMilli).toBe(sumDeltaMilli);
    expect(balanceDoc?.quantityMilli).toBe(30_000);

    // Archive product & verify hidden from default catalogue listing
    const arch = await request(app)
      .delete(`/api/v1/shops/${owner.shopId}/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(arch.status).toBe(200);
    expect(arch.body.product.isArchived).toBe(true);

    const activeList = await request(app)
      .get(`/api/v1/shops/${owner.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(activeList.body.items).toHaveLength(0);

    const overview = await request(app)
      .get(`/api/v1/shops/${owner.shopId}/inventory/overview`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(overview.status).toBe(200);
    expect(overview.body.expiringSoonCount).toBeNull();
  });

  it('enforces idempotency keys, append-only ledger guards, and atomic transaction rollback', async () => {
    const owner = await setupShop('idem@example.com', '9876543212');
    const meta = await seedCategoryAndUnit(owner.shopId, owner.token);

    const p1 = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Sugar 1kg',
        sku: 'SUG-1KG',
        categoryId: meta.categoryId,
        unitId: meta.kgUnit.id,
        mrpMinor: 5000,
        sellingPriceMinor: 4800,
        purchasePriceMinor: 4200,
        openingStock: 10,
        minStockThreshold: 12,
      });
    const p2 = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Rice 1kg',
        sku: 'RICE-1KG',
        categoryId: meta.categoryId,
        unitId: meta.kgUnit.id,
        mrpMinor: 7000,
        sellingPriceMinor: 6500,
        purchasePriceMinor: 5500,
        openingStock: 0,
        minStockThreshold: 5,
        isActive: false,
      });
    const p1Id = p1.body.product.id as string;
    const p2Id = p2.body.product.id as string;

    // 1. Idempotency replay via header & body applies stock change only ONCE
    const first = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('Idempotency-Key', 'adj-retry-key-001')
      .send({ mode: 'ADD', quantity: 5, reasonCode: 'PHYSICAL_COUNT', notes: 'Retry safe' });
    expect(first.status).toBe(201);
    expect(first.body.movement.resultingBalance).toBe(15);

    const replay = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        mode: 'ADD',
        quantity: 5,
        reasonCode: 'PHYSICAL_COUNT',
        notes: 'Retry safe',
        idempotencyKey: 'adj-retry-key-001',
      });
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.movement.id).toBe(first.body.movement.id);

    // 2. Concurrent duplicate idempotency requests apply only ONCE
    const dupRace = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}/adjustments`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('Idempotency-Key', 'adj-race-key-002')
        .send({ mode: 'ADD', quantity: 2, reasonCode: 'PHYSICAL_COUNT', notes: 'Race test' }),
      request(app)
        .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}/adjustments`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('Idempotency-Key', 'adj-race-key-002')
        .send({ mode: 'ADD', quantity: 2, reasonCode: 'PHYSICAL_COUNT', notes: 'Race test' }),
    ]);
    expect(dupRace.map((r) => r.status).sort()).toEqual([200, 201]);

    // 3. Reusing same idempotencyKey on a DIFFERENT product is rejected
    const reusedWrongTarget = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p2Id}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('Idempotency-Key', 'adj-retry-key-001')
      .send({ mode: 'ADD', quantity: 1, reasonCode: 'PHYSICAL_COUNT', notes: 'Wrong target' });
    expect(reusedWrongTarget.status).toBe(409);
    expect(reusedWrongTarget.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // 4. Ledger immutability guards prevent update/delete
    await expect(
      StockMovementModel.updateOne({ _id: first.body.movement.id }, { $set: { notes: 'tamper' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(StockMovementModel.deleteOne({ _id: first.body.movement.id })).rejects.toThrow(
      /append-only/i,
    );

    // 5. Transaction rollback: failure creating movement reverts balance mutation
    const createSpy = vi
      .spyOn(StockMovementModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated ledger write failure'));
    const failedAdj = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ mode: 'ADD', quantity: 99, reasonCode: 'PHYSICAL_COUNT', notes: 'Should rollback' });
    expect(failedAdj.status).toBe(500);
    createSpy.mockRestore();

    const balAfterRollback = await InventoryBalanceModel.findOne({
      shopId: owner.shopId,
      productId: p1Id,
      variantId: null,
    }).lean();
    expect(balAfterRollback?.quantityMilli).toBe(17_000); // 10 + 5 + 2 (NOT +99, NOT double-counted)

    // 6. Overview valuation uses purchasePriceMinor (cost) and matches /low-stock alerts
    const overview = await request(app)
      .get(`/api/v1/shops/${owner.shopId}/inventory/overview`)
      .set('Authorization', `Bearer ${owner.token}`);
    const lowStock = await request(app)
      .get(`/api/v1/shops/${owner.shopId}/inventory/low-stock`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(overview.status).toBe(200);
    // 17 kg * ₹42.00 = ₹714.00 (71400 paise); Retail: 17 * ₹48.00 = 81600 paise
    expect(overview.body.totalCostValueMinor).toBe(71400);
    expect(overview.body.totalRetailValueMinor).toBe(81600);
    // p2 is inactive so it must NOT trigger out-of-stock alerts in either endpoint
    expect(overview.body.outOfStockCount).toBe(0);
    expect(lowStock.body.items).toHaveLength(0);

    // 7. PATCH category archive bypass is blocked when in use
    const patchArchiveUsed = await request(app)
      .patch(`/api/v1/shops/${owner.shopId}/inventory/categories/${meta.categoryId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ isArchived: true });
    expect(patchArchiveUsed.status).toBe(409);
    expect(patchArchiveUsed.body.error.code).toBe('CATEGORY_IN_USE');

    // 8. Intra-product duplicate variant SKU blocked & invalid variantId rejected
    const dupVarSku = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Variant Test',
        sku: 'VAR-ROOT',
        categoryId: meta.categoryId,
        unitId: meta.pktUnit.id,
        mrpMinor: 1000,
        sellingPriceMinor: 900,
        purchasePriceMinor: 700,
        variants: [
          {
            name: 'Pack 1',
            sku: 'VAR-ROOT',
            mrpMinor: 1000,
            sellingPriceMinor: 900,
            purchasePriceMinor: 700,
          },
        ],
      });
    expect(dupVarSku.status).toBe(409);
    expect(dupVarSku.body.error.code).toBe('DUPLICATE_SKU');

    const badVariantId = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        mode: 'ADD',
        quantity: 1,
        reasonCode: 'PHYSICAL_COUNT',
        notes: 'Bad variant',
        variantId: 'not-an-id',
      });
    expect(badVariantId.status).toBe(400);

    // 9. Case-insensitive unit conversion baseUnitCode ('KG' resolves to 'kg')
    const caseUnit = await request(app)
      .post(`/api/v1/shops/${owner.shopId}/inventory/units`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ code: 'bag5', name: 'Bag (5 kg)', baseUnitCode: 'KG', conversionFactor: 5 });
    expect(caseUnit.status).toBe(201);
    expect(caseUnit.body.unit.baseUnitCode).toBe('kg');

    // 10. Archiving product preserves balance/ledger & blocks opening-stock / adjustment
    const archived = await request(app)
      .delete(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(archived.status).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}/opening-stock`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ quantity: 5 })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/shops/${owner.shopId}/inventory/products/${p1Id}/adjustments`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ mode: 'ADD', quantity: 1, reasonCode: 'PHYSICAL_COUNT', notes: 'After archive' })
      ).status,
    ).toBe(404);
    const preservedBal = await InventoryBalanceModel.findOne({
      shopId: owner.shopId,
      productId: p1Id,
      variantId: null,
    }).lean();
    expect(preservedBal?.quantityMilli).toBe(17_000);
  });
});
