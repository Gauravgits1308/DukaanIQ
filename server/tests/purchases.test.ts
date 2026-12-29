import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthSessionModel } from '../src/modules/auth/authSession.model.js';
import { CategoryModel } from '../src/modules/inventory/category.model.js';
import { InventoryBalanceModel } from '../src/modules/inventory/inventoryBalance.model.js';
import { ProductModel } from '../src/modules/inventory/product.model.js';
import { StockMovementModel } from '../src/modules/inventory/stockMovement.model.js';
import { UnitModel } from '../src/modules/inventory/unit.model.js';
import { AdvanceAllocationEventModel } from '../src/modules/purchases/advanceAllocationEvent.model.js';
import { GoodsReceiptModel } from '../src/modules/purchases/goodsReceipt.model.js';
import { ProcurementCounterModel } from '../src/modules/purchases/procurementCounter.model.js';
import { PurchaseInvoiceModel } from '../src/modules/purchases/purchaseInvoice.model.js';
import { PurchaseOrderModel } from '../src/modules/purchases/purchaseOrder.model.js';
import { PurchaseReturnModel } from '../src/modules/purchases/purchaseReturn.model.js';
import { SupplierModel } from '../src/modules/purchases/supplier.model.js';
import { SupplierLedgerEntryModel } from '../src/modules/purchases/supplierLedgerEntry.model.js';
import { SupplierPaymentModel } from '../src/modules/purchases/supplierPayment.model.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;

interface SeededShop {
  ownerToken: string;
  managerToken: string;
  cashierToken: string;
  shopId: string;
  productId: string;
  productBId: string;
  categoryId: string;
  unitId: string;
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
  prefix: string,
  state = 'Maharashtra',
  taxConfig = 'GST_REGULAR',
): Promise<SeededShop> {
  const num = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `owner-${prefix}@example.com`,
    `Owner ${prefix}`,
    `98220000${num}1`,
  );
  const manager = await registerUser(
    `mgr-${prefix}@example.com`,
    `Manager ${prefix}`,
    `98220000${num}2`,
  );
  const cashier = await registerUser(
    `cash-${prefix}@example.com`,
    `Cashier ${prefix}`,
    `98220000${num}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `98220001${num}1`,
      address: '123 Main Market Road',
      city: 'Pune',
      state,
      pincode: '411038',
      taxConfig,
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
  const categoryId = catRes.body.category.id as string;

  const unitsRes = await request(app)
    .get(`/api/v1/shops/${shopId}/inventory/units`)
    .set('Authorization', `Bearer ${owner.token}`);
  expect(unitsRes.status).toBe(200);
  const pktUnit = (unitsRes.body.items as Array<{ id: string; code: string }>).find(
    (u) => u.code === 'pkt',
  )!;

  const p1Res = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: 'Aashirvaad Atta 5kg',
      sku: `ATTA-${prefix.toUpperCase()}`,
      categoryId,
      unitId: pktUnit.id,
      mrpMinor: 28000,
      sellingPriceMinor: 26500,
      purchasePriceMinor: 21000,
      gstPercent: 5,
      taxInclusive: false,
      hsnCode: '1101',
    });
  expect(p1Res.status).toBe(201);

  const p2Res = await request(app)
    .post(`/api/v1/shops/${shopId}/inventory/products`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: 'Surf Excel 1kg',
      sku: `SURF-${prefix.toUpperCase()}`,
      categoryId,
      unitId: pktUnit.id,
      mrpMinor: 15000,
      sellingPriceMinor: 14000,
      purchasePriceMinor: 11200,
      gstPercent: 18,
      taxInclusive: false,
      hsnCode: '3402',
    });
  expect(p2Res.status).toBe(201);

  return {
    ownerToken: owner.token,
    managerToken: manager.token,
    cashierToken: cashier.token,
    shopId,
    productId: p1Res.body.product.id as string,
    productBId: p2Res.body.product.id as string,
    categoryId,
    unitId: pktUnit.id,
  };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'purchases-integration-test-secret-at-least-32-chars';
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
    SupplierModel.init(),
    PurchaseOrderModel.init(),
    GoodsReceiptModel.init(),
    PurchaseInvoiceModel.init(),
    SupplierPaymentModel.init(),
    PurchaseReturnModel.init(),
    SupplierLedgerEntryModel.init(),
    ProcurementCounterModel.init(),
    AdvanceAllocationEventModel.init(),
  ]);
});

beforeEach(async () => {
  vi.restoreAllMocks();
  const cols = await mongoose.connection.db!.collections();
  await Promise.all(cols.map((c) => c.deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Milestone 18C — Suppliers, Cross-Tenant Isolation & RBAC', () => {
  it('supports supplier CRUD, opening balance ledger, duplicate GSTIN 409, duplicate-phone warning, archive, and CSV formula escaping', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    // Cashier blocked on all Kharidari endpoints
    const cashierRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shopA.cashierToken}`);
    expect(cashierRes.status).toBe(403);

    // Create supplier with opening balance (formula-like name to test CSV injection escaping)
    const createRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        businessName: '=SUM(1+1) Distributors',
        contactPerson: 'Suresh Kulkarni',
        phone: '9822044112',
        gstin: '27AABCM4512F1Z5',
        state: 'Maharashtra',
        paymentTerms: 'CREDIT',
        creditPeriodDays: 30,
        openingBalanceMinor: 500_000,
        bankAccountNumber: '123456789012',
        bankIfsc: 'HDFC0001234',
      });
    expect(createRes.status).toBe(201);
    const supA = createRes.body.supplier;
    expect(supA.outstandingMinor).toBe(500_000);
    expect(supA.bankAccountMasked).toBe('XXXXXXXX9012');
    expect(createRes.body.warnings).toHaveLength(0);

    // Duplicate GSTIN rejected
    const dupGstinRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        businessName: 'Other Name',
        contactPerson: 'Ravi',
        phone: '9822099991',
        gstin: '27AABCM4512F1Z5',
        state: 'Maharashtra',
      });
    expect(dupGstinRes.status).toBe(409);
    expect(dupGstinRes.body.error.code).toBe('DUPLICATE_GSTIN');

    // Duplicate phone succeeds WITH warning
    const dupPhoneRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shopA.managerToken}`)
      .send({
        businessName: 'Second Branch Distributors',
        contactPerson: 'Amit',
        phone: '9822044112',
        state: 'Maharashtra',
      });
    expect(dupPhoneRes.status).toBe(201);
    expect(dupPhoneRes.body.warnings).toHaveLength(1);
    expect(dupPhoneRes.body.warnings[0].supplierId).toBe(supA.id);

    // Cross-tenant rejection (Shop B owner cannot read Shop A supplier)
    const crossRes = await request(app)
      .get(`/api/v1/shops/${shopB.shopId}/suppliers/${supA.id}`)
      .set('Authorization', `Bearer ${shopB.ownerToken}`);
    expect(crossRes.status).toBe(404);

    // Archive supplier
    const archRes = await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/suppliers/${dupPhoneRes.body.supplier.id}/archive`)
      .set('Authorization', `Bearer ${shopA.managerToken}`);
    expect(archRes.status).toBe(200);
    expect(archRes.body.supplier.isArchived).toBe(true);

    // Verify CSV formula-injection escaping on dues export using a posted invoice with formula supplier name
    await request(app)
      .post(`/api/v1/shops/${shopA.shopId}/purchases/invoices`)
      .set('Authorization', `Bearer ${shopA.ownerToken}`)
      .send({
        supplierId: supA.id,
        supplierInvoiceNo: 'INV-CSV-01',
        invoiceDate: '2026-12-01',
        items: [{ productId: shopA.productId, quantity: 1, unitCostMinor: 21000, gstPercent: 0 }],
        idempotencyKey: 'inv-csv-test-001',
      });

    const csvRes = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/purchases/dues/export?asOfDate=2026-12-28`)
      .set('Authorization', `Bearer ${shopA.managerToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("'=SUM(1+1) Distributors");
  });
});

describe('Milestone 18C — PO Lifecycle, GRN Atomicity, Excess Override & Price Update', () => {
  it('handles DRAFT -> CONFIRMED -> partial/full GRN, excludes damaged, rejects/overrides excess, handles concurrent idempotency, and opt-in price update', async () => {
    const shop = await seedShop('a');
    const supRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        businessName: 'Mahalakshmi Distributors',
        contactPerson: 'Suresh',
        phone: '9822044112',
        state: 'Maharashtra',
      });
    const supplierId = supRes.body.supplier.id as string;

    // 1. Create DRAFT PO (zero stock movement!)
    const poRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/orders`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        status: 'DRAFT',
        items: [
          {
            productId: shop.productId,
            quantity: 10,
            unitCostMinor: 22000,
            gstPercent: 5,
            taxInclusive: false,
          },
        ],
        idempotencyKey: 'po-create-00001',
      });
    expect(poRes.status).toBe(201);
    const poId = poRes.body.purchaseOrder.id as string;
    expect(poRes.body.purchaseOrder.poNumber).toMatch(/^PO-\d{4}-000001$/);
    expect(await StockMovementModel.countDocuments({ shopId: shop.shopId })).toBe(0);

    // Cannot receive goods against DRAFT PO
    const draftGrnRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        poId,
        receivedDate: '2026-12-28',
        items: [
          {
            poLineIndex: 0,
            productId: shop.productId,
            receivedQty: 5,
            acceptedQty: 5,
            unitCostMinor: 22000,
          },
        ],
        idempotencyKey: 'grn-draft-fail-01',
      });
    expect(draftGrnRes.status).toBe(409);
    expect(draftGrnRes.body.error.code).toBe('PO_NOT_RECEIVABLE');

    // Confirm PO
    const confirmRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/orders/${poId}/confirm`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.purchaseOrder.status).toBe('CONFIRMED');

    // Cannot confirm twice or edit CONFIRMED PO
    const reConfirm = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/orders/${poId}/confirm`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(reConfirm.status).toBe(409);

    const editConfirmed = await request(app)
      .patch(`/api/v1/shops/${shop.shopId}/purchases/orders/${poId}`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({ notes: 'Should fail' });
    expect(editConfirmed.status).toBe(409);

    // 2. Concurrent duplicate GRN requests (same idempotency key): partial receipt 6 received -> 5 accepted, 1 damaged
    const grnPayload = {
      supplierId,
      poId,
      receivedDate: '2026-12-28',
      items: [
        {
          poLineIndex: 0,
          productId: shop.productId,
          receivedQty: 6,
          acceptedQty: 5,
          damagedRejectedQty: 1,
          unitCostMinor: 23000,
          gstPercent: 5,
          batchNo: 'BATCH-DEC-01',
          mfgDate: '2026-12-01',
          expiryDate: '2027-06-01',
        },
      ],
      idempotencyKey: 'grn-partial-concurrent-01',
    };

    const [g1, g2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
        .set('Authorization', `Bearer ${shop.managerToken}`)
        .send(grnPayload),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
        .set('Authorization', `Bearer ${shop.managerToken}`)
        .send(grnPayload),
    ]);
    expect([g1.status, g2.status].sort()).toEqual([200, 201]);
    expect(g1.body.goodsReceipt.id).toBe(g2.body.goodsReceipt.id);

    // Only 5 accepted added to sellable stock (1 damaged excluded!)
    const bal1 = await InventoryBalanceModel.findOne({
      shopId: shop.shopId,
      productId: shop.productId,
    }).lean();
    expect(bal1?.quantityMilli).toBe(5_000);
    // Default updateProductPurchasePrice=false keeps product cost at 21000
    const prodBefore = await ProductModel.findById(shop.productId).lean();
    expect(prodBefore?.purchasePriceMinor).toBe(21_000);

    // 3. Excess delivery rejected by default (remaining = 5, trying to accept 6)
    const excessFail = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        poId,
        receivedDate: '2026-12-28',
        items: [
          {
            poLineIndex: 0,
            productId: shop.productId,
            receivedQty: 6,
            acceptedQty: 6,
            unitCostMinor: 23000,
            gstPercent: 5,
          },
        ],
        idempotencyKey: 'grn-excess-fail-01',
      });
    expect(excessFail.status).toBe(400);
    expect(excessFail.body.error.code).toBe('EXCESS_QTY_NOT_ALLOWED');

    // Excess allowed with explicit override + opt-in updateProductPurchasePrice: true
    const excessOk = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        poId,
        receivedDate: '2026-12-28',
        updateProductPurchasePrice: true,
        items: [
          {
            poLineIndex: 0,
            productId: shop.productId,
            receivedQty: 6,
            acceptedQty: 6,
            unitCostMinor: 23500,
            gstPercent: 5,
            allowExcessOverride: true,
            excessOverrideReason: 'Supplier rounded sack quantity',
          },
        ],
        idempotencyKey: 'grn-excess-ok-01',
      });
    expect(excessOk.status).toBe(201);
    const bal2 = await InventoryBalanceModel.findOne({
      shopId: shop.shopId,
      productId: shop.productId,
    }).lean();
    expect(bal2?.quantityMilli).toBe(11_000);
    const prodAfter = await ProductModel.findById(shop.productId).lean();
    expect(prodAfter?.purchasePriceMinor).toBe(23_500);

    // PO derived status is now RECEIVED and cancel is blocked
    const poCheck = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/purchases/orders/${poId}`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(poCheck.body.purchaseOrder.status).toBe('RECEIVED');

    const cancelAfterGrn = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/orders/${poId}/cancel`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({ reason: 'Too late' });
    expect(cancelAfterGrn.status).toBe(409);

    // Direct GRN (poId: null) works independently
    const directRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        poId: null,
        receivedDate: '2026-12-28',
        items: [
          {
            productId: shop.productBId,
            receivedQty: 4,
            acceptedQty: 4,
            unitCostMinor: 11200,
            gstPercent: 18,
          },
        ],
        idempotencyKey: 'grn-direct-ok-01',
      });
    expect(directRes.status).toBe(201);
    expect(directRes.body.goodsReceipt.deliveryMode).toBe('DIRECT');
  });

  it('rolls back GRN transaction atomically if document insert fails after stock movement', async () => {
    const shop = await seedShop('a');
    const supRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        businessName: 'Rollback Vendor',
        contactPerson: 'Suresh',
        phone: '9822044112',
        state: 'Maharashtra',
      });
    const supplierId = supRes.body.supplier.id as string;

    const balBefore = await InventoryBalanceModel.findOne({
      shopId: shop.shopId,
      productId: shop.productId,
    }).lean();
    const movBefore = await StockMovementModel.countDocuments({ shopId: shop.shopId });

    vi.spyOn(GoodsReceiptModel, 'create').mockRejectedValueOnce(
      new Error('Simulated GRN write failure'),
    );

    const res = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        poId: null,
        receivedDate: '2026-12-28',
        items: [
          {
            productId: shop.productId,
            receivedQty: 5,
            acceptedQty: 5,
            unitCostMinor: 21000,
          },
        ],
        idempotencyKey: 'grn-rollback-001',
      });
    expect(res.status).toBe(500);
    const balAfter = await InventoryBalanceModel.findOne({
      shopId: shop.shopId,
      productId: shop.productId,
    }).lean();
    expect(balAfter?.quantityMilli ?? 0).toBe(balBefore?.quantityMilli ?? 0);
    expect(await StockMovementModel.countDocuments({ shopId: shop.shopId })).toBe(movBefore);
    expect(await GoodsReceiptModel.countDocuments({ shopId: shop.shopId })).toBe(0);
  });
});

describe('Milestone 18C — 3-Way Match, Nested Immutability, Payments, Ledger, Reversal & Returns', () => {
  it('enforces nested dot-notation, pipeline, replaceOne, and bulkWrite immutability guards on posted invoices', async () => {
    const shop = await seedShop('a');
    const supRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        businessName: 'Immutability Vendor',
        contactPerson: 'Suresh',
        phone: '9822044112',
        state: 'Maharashtra',
      });
    const supplierId = supRes.body.supplier.id as string;

    const invRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        supplierId,
        supplierInvoiceNo: 'INV-IMM-001',
        invoiceDate: '2026-12-20',
        items: [{ productId: shop.productId, quantity: 2, unitCostMinor: 21000, gstPercent: 5 }],
        idempotencyKey: 'inv-imm-00001',
      });
    expect(invRes.status).toBe(201);
    const invId = invRes.body.invoice.id as string;

    // Dot-notation nested field mutation blocked
    await expect(
      PurchaseInvoiceModel.updateOne({ _id: invId }, { $set: { 'items.0.unitCostMinor': 1 } }),
    ).rejects.toThrow(/immutable/i);

    // Aggregation-pipeline update blocked (with Mongoose 9 updatePipeline: true)
    await expect(
      PurchaseInvoiceModel.updateOne({ _id: invId }, [{ $set: { grandTotalMinor: 0 } }], {
        updatePipeline: true,
      }),
    ).rejects.toThrow(/immutable/i);

    // replaceOne & findOneAndReplace blocked
    await expect(
      PurchaseInvoiceModel.replaceOne({ _id: invId }, { status: 'VOIDED' } as never),
    ).rejects.toThrow(/cannot be replaced/i);
    await expect(
      PurchaseInvoiceModel.findOneAndReplace({ _id: invId }, { status: 'VOIDED' } as never),
    ).rejects.toThrow(/cannot be replaced/i);

    // bulkWrite mutating nested field blocked
    await expect(
      PurchaseInvoiceModel.bulkWrite([
        {
          updateOne: {
            filter: { _id: new mongoose.Types.ObjectId(invId) },
            update: { $set: { 'items.0.qtyMilli': 999 } },
          },
        },
      ]),
    ).rejects.toThrow(/immutable/i);
  });

  it('covers 3-way match, void/re-entry, payments/advances, duplicate UTR, Owner-only reversal/void, concurrent payments, and purchase returns', async () => {
    const shop = await seedShop('a');
    const supRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        businessName: 'Complete Flow Distributors',
        contactPerson: 'Suresh',
        phone: '9822044112',
        state: 'Maharashtra',
        paymentTerms: 'CREDIT',
        creditPeriodDays: 15,
      });
    const supplierId = supRes.body.supplier.id as string;

    // PO: 10 units @ ₹200 (20000p) excl 5% GST
    const poRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/orders`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        status: 'CONFIRMED',
        items: [{ productId: shop.productId, quantity: 10, unitCostMinor: 20000, gstPercent: 5 }],
        idempotencyKey: 'flow-po-00001',
      });
    const poId = poRes.body.purchaseOrder.id as string;

    // GRN: 10 received -> 8 accepted, 2 damaged
    const grnRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        poId,
        receivedDate: '2026-12-01',
        items: [
          {
            poLineIndex: 0,
            productId: shop.productId,
            receivedQty: 10,
            acceptedQty: 8,
            damagedRejectedQty: 2,
            unitCostMinor: 20000,
            gstPercent: 5,
          },
        ],
        idempotencyKey: 'flow-grn-00001',
      });
    const grnId = grnRes.body.goodsReceipt.id as string;

    // MISMATCH_QTY invoice (invoicing 10 when accepted was 8) -> DRAFT_PENDING_REVIEW
    const mismatchRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        supplierInvoiceNo: 'INV-FLOW-01',
        poId,
        grnIds: [grnId],
        invoiceDate: '2026-12-01',
        items: [
          {
            productId: shop.productId,
            grnId,
            grnLineIndex: 0,
            quantity: 10,
            unitCostMinor: 20000,
            gstPercent: 5,
          },
        ],
        idempotencyKey: 'flow-inv-mismatch-01',
      });
    expect(mismatchRes.status).toBe(201);
    expect(mismatchRes.body.invoice.matchStatus).toBe('MISMATCH_QTY');
    expect(mismatchRes.body.invoice.status).toBe('DRAFT_PENDING_REVIEW');

    // Manager CANNOT void invoice (Owner-only!)
    const mgrVoid = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices/${mismatchRes.body.invoice.id}/void`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({ reason: 'Try void', idempotencyKey: 'void-mgr-fail-01' });
    expect(mgrVoid.status).toBe(403);

    // Owner voids it -> same supplierInvoiceNo can now be re-entered cleanly!
    const ownerVoid = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices/${mismatchRes.body.invoice.id}/void`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ reason: 'Wrong qty billed', idempotencyKey: 'void-owner-ok-01' });
    expect(ownerVoid.status).toBe(200);
    expect(ownerVoid.body.invoice.status).toBe('VOIDED');

    // MATCHED invoice for 8 accepted units @ ₹200 + 5% GST = ₹1,680.00 (168000p)
    const matchedRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        supplierInvoiceNo: 'INV-FLOW-01',
        poId,
        grnIds: [grnId],
        invoiceDate: '2026-12-01',
        items: [
          {
            productId: shop.productId,
            grnId,
            grnLineIndex: 0,
            quantity: 8,
            unitCostMinor: 20000,
            gstPercent: 5,
          },
        ],
        idempotencyKey: 'flow-inv-matched-01',
      });
    expect(matchedRes.status).toBe(201);
    expect(matchedRes.body.invoice.matchStatus).toBe('MATCHED');
    expect(matchedRes.body.invoice.status).toBe('POSTED');
    expect(matchedRes.body.invoice.dueDate).toBe('2026-12-16'); // derived from creditPeriodDays: 15
    expect(matchedRes.body.invoice.grandTotalMinor).toBe(168_000);
    const invId = matchedRes.body.invoice.id as string;

    // Aging reports daysPastDue (12) and invoiceAgeDays (27) separately on 2026-12-28
    const duesRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/purchases/dues?asOfDate=2026-12-28`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(duesRes.status).toBe(200);
    expect(duesRes.body.invoiceDetails[0].daysPastDue).toBe(12);
    expect(duesRes.body.invoiceDetails[0].invoiceAgeDays).toBe(27);

    // Concurrent payments trying to pay 100000 each against 168000 invoice -> exactly ONE succeeds, ONE fails!
    const [pA, pB] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/purchases/payments`)
        .set('Authorization', `Bearer ${shop.managerToken}`)
        .send({
          supplierId,
          paymentType: 'PARTIAL',
          paymentMethod: 'UPI',
          amountMinor: 100_000,
          paymentDate: '2026-12-28',
          referenceNo: 'UTR-RACE-001',
          allocations: [{ invoiceId: invId, amountMinor: 100_000 }],
          idempotencyKey: 'pay-race-00001',
        }),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/purchases/payments`)
        .set('Authorization', `Bearer ${shop.managerToken}`)
        .send({
          supplierId,
          paymentType: 'PARTIAL',
          paymentMethod: 'UPI',
          amountMinor: 100_000,
          paymentDate: '2026-12-28',
          referenceNo: 'UTR-RACE-002',
          allocations: [{ invoiceId: invId, amountMinor: 100_000 }],
          idempotencyKey: 'pay-race-00002',
        }),
    ]);
    expect([pA.status, pB.status].sort()).toEqual([201, 400]);
    const winnerPayment = pA.status === 201 ? pA.body.payment : pB.body.payment;
    expect(winnerPayment.verificationSource).toBe('MANUAL');

    // Duplicate UTR rejected
    const dupUtr = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        paymentType: 'ADVANCE',
        paymentMethod: 'UPI',
        amountMinor: 10_000,
        paymentDate: '2026-12-28',
        referenceNo: winnerPayment.referenceNo,
        idempotencyKey: 'pay-dup-utr-001',
      });
    expect(dupUtr.status).toBe(409);
    expect(dupUtr.body.error.code).toBe('DUPLICATE_PAYMENT_REFERENCE');

    // Manager CANNOT reverse payment (Owner-only!)
    const mgrRev = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${winnerPayment.id}/reverse`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({ status: 'REVERSED', reason: 'Try reverse', idempotencyKey: 'rev-mgr-001' });
    expect(mgrRev.status).toBe(403);

    // Purchase return: 2 units RESTOCK_DEDUCT (deducts stock 8 -> 6) + 2 units REJECTED_AT_DOCK (no stock move!)
    const retRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/returns`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        grnId,
        invoiceId: invId,
        returnDate: '2026-12-28',
        reason: 'DAMAGED',
        items: [
          {
            grnLineIndex: 0,
            productId: shop.productId,
            returnQty: 2,
            stockAction: 'RESTOCK_DEDUCT',
          },
          {
            grnLineIndex: 0,
            productId: shop.productId,
            returnQty: 2,
            stockAction: 'REJECTED_AT_DOCK',
          },
        ],
        idempotencyKey: 'flow-ret-00001',
      });
    expect(retRes.status).toBe(201);
    const balAfterRet = await InventoryBalanceModel.findOne({
      shopId: shop.shopId,
      productId: shop.productId,
    }).lean();
    expect(balAfterRet?.quantityMilli).toBe(6_000); // 8 - 2 shelf return (dock return did not deduct!)

    // Attach optional supplier credit note without changing return totals
    const cnRes = await request(app)
      .patch(
        `/api/v1/shops/${shop.shopId}/purchases/returns/${retRes.body.purchaseReturn.id}/credit-note`,
      )
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierCreditNoteNo: 'CN-CF-2026-01',
        supplierCreditNoteDate: '2026-12-29',
      });
    expect(cnRes.status).toBe(200);
    expect(cnRes.body.purchaseReturn.supplierCreditNoteNo).toBe('CN-CF-2026-01');
    expect(cnRes.body.purchaseReturn.grandTotalMinor).toBe(
      retRes.body.purchaseReturn.grandTotalMinor,
    );

    // Owner reverses payment -> compensating CREDIT_PAYABLE ledger entry posted, original kept
    const ownerRev = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${winnerPayment.id}/reverse`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({ status: 'BOUNCED', reason: 'Cheque/UPI bounced', idempotencyKey: 'rev-owner-001' });
    expect(ownerRev.status).toBe(200);
    expect(ownerRev.body.payment.status).toBe('BOUNCED');

    // Final ledger reconciliation check:
    // Invoice +168000, Payment -100000, Return -(4 units * 21000 = 84000), Reversal +100000 => net +84000
    const ledgerRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/suppliers/${supplierId}/ledger`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(ledgerRes.status).toBe(200);
    expect(ledgerRes.body.outstandingMinor).toBe(84_000);
  });

  it('handles MISMATCH_PRICE variance approval, unallocated advance allocation, and IDEMPOTENCY_KEY_REUSED', async () => {
    const shop = await seedShop('a');
    const supRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        businessName: 'Advance Variance Vendor',
        contactPerson: 'Suresh',
        phone: '9822044112',
        state: 'Maharashtra',
      });
    const supplierId = supRes.body.supplier.id as string;

    const poRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/orders`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        status: 'CONFIRMED',
        items: [{ productId: shop.productId, quantity: 5, unitCostMinor: 20000, gstPercent: 0 }],
        idempotencyKey: 'var-po-00001',
      });
    const poId = poRes.body.purchaseOrder.id as string;

    const grnRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/grn`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        poId,
        receivedDate: '2026-12-28',
        items: [
          {
            poLineIndex: 0,
            productId: shop.productId,
            receivedQty: 5,
            acceptedQty: 5,
            unitCostMinor: 20000,
            gstPercent: 0,
          },
        ],
        idempotencyKey: 'var-grn-00001',
      });
    const grnId = grnRes.body.goodsReceipt.id as string;

    // MISMATCH_PRICE invoice (rate 20500 vs PO 20000)
    const invRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        supplierInvoiceNo: 'INV-VAR-01',
        poId,
        grnIds: [grnId],
        invoiceDate: '2026-12-28',
        items: [
          {
            productId: shop.productId,
            grnId,
            grnLineIndex: 0,
            quantity: 5,
            unitCostMinor: 20500,
            gstPercent: 0,
          },
        ],
        idempotencyKey: 'var-inv-00001',
      });
    expect(invRes.status).toBe(201);
    expect(invRes.body.invoice.matchStatus).toBe('MISMATCH_PRICE');
    expect(invRes.body.invoice.status).toBe('DRAFT_PENDING_REVIEW');

    // Reusing same idempotencyKey with different payload returns 409 IDEMPOTENCY_KEY_REUSED
    const reusedRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        supplierInvoiceNo: 'INV-VAR-02',
        invoiceDate: '2026-12-28',
        items: [{ productId: shop.productId, quantity: 1, unitCostMinor: 1000, gstPercent: 0 }],
        idempotencyKey: 'var-inv-00001',
      });
    expect(reusedRes.status).toBe(409);
    expect(reusedRes.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Manager approves variance -> POSTED (102500p)
    const approveRes = await request(app)
      .post(
        `/api/v1/shops/${shop.shopId}/purchases/invoices/${invRes.body.invoice.id}/approve-variance`,
      )
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({ reason: 'Market price increase approved' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.invoice.matchStatus).toBe('VARIANCE_APPROVED');
    expect(approveRes.body.invoice.status).toBe('POSTED');

    // Advance payment of 50000p -> later allocated to the posted invoice
    const advRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        paymentType: 'ADVANCE',
        paymentMethod: 'BANK_TRANSFER',
        amountMinor: 50_000,
        paymentDate: '2026-12-28',
        referenceNo: 'NEFT-ADV-001',
        idempotencyKey: 'var-adv-00001',
      });
    expect(advRes.status).toBe(201);
    expect(advRes.body.payment.unallocatedAdvanceMinor).toBe(50_000);

    const allocRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${advRes.body.payment.id}/allocate`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        allocations: [{ invoiceId: invRes.body.invoice.id, amountMinor: 50_000 }],
        idempotencyKey: 'var-alloc-00001',
      });
    expect(allocRes.status).toBe(200);
    expect(allocRes.body.payment.unallocatedAdvanceMinor).toBe(0);

    const invAfter = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/purchases/invoices/${invRes.body.invoice.id}`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(invAfter.body.invoice.outstandingMinor).toBe(52_500);
    expect(invAfter.body.invoice.paymentStatus).toBe('PARTIAL');

    const ledgerAfter = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/suppliers/${supplierId}/ledger`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(ledgerAfter.body.outstandingMinor).toBe(52_500);
  });
});

describe('Milestone 18C.1 — Durable Advance Allocation Idempotency', () => {
  it('replays identical retries, rejects changed payload, handles concurrent duplicates, enforces advance bounds, rolls back cleanly, and keeps ledger reconciled', async () => {
    const shop = await seedShop('a');
    const supRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/suppliers`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        businessName: 'Advance Idempotency Vendor',
        contactPerson: 'Suresh',
        phone: '9822044112',
        state: 'Maharashtra',
      });
    const supplierId = supRes.body.supplier.id as string;

    // Posted invoice: 100,000p (₹1,000.00)
    const invRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        supplierId,
        supplierInvoiceNo: 'INV-ADV-IDEM-01',
        invoiceDate: '2026-12-28',
        items: [{ productId: shop.productId, quantity: 5, unitCostMinor: 20_000, gstPercent: 0 }],
        idempotencyKey: 'adv-idem-inv-001',
      });
    expect(invRes.status).toBe(201);
    const invId = invRes.body.invoice.id as string;

    // Advance payment: 100,000p (₹1,000.00)
    const advRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        supplierId,
        paymentType: 'ADVANCE',
        paymentMethod: 'UPI',
        amountMinor: 100_000,
        paymentDate: '2026-12-28',
        referenceNo: 'UTR-ADV-IDEM-001',
        idempotencyKey: 'adv-idem-pay-001',
      });
    expect(advRes.status).toBe(201);
    const paymentId = advRes.body.payment.id as string;

    const ledgerCountBefore = await SupplierLedgerEntryModel.countDocuments({
      shopId: shop.shopId,
    });

    // 1. Concurrent identical allocation requests (allocating ₹300 while ₹1,000 advance exists!)
    const allocPayload = {
      allocations: [{ invoiceId: invId, amountMinor: 30_000 }],
      idempotencyKey: 'alloc-key-00001',
    };
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${paymentId}/allocate`)
        .set('Authorization', `Bearer ${shop.managerToken}`)
        .send(allocPayload),
      request(app)
        .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${paymentId}/allocate`)
        .set('Authorization', `Bearer ${shop.managerToken}`)
        .send(allocPayload),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.payment.allocatedTotalMinor).toBe(30_000);
    expect(r2.body.payment.allocatedTotalMinor).toBe(30_000);
    expect(r1.body.payment.unallocatedAdvanceMinor).toBe(70_000);
    expect(r2.body.payment.unallocatedAdvanceMinor).toBe(70_000);
    const replayedHeaders = [
      r1.headers['idempotent-replayed'],
      r2.headers['idempotent-replayed'],
    ].filter(Boolean);
    expect(replayedHeaders).toHaveLength(1);

    // Strictly ONE allocation event persisted and ZERO extra supplier ledger entries
    expect(
      await AdvanceAllocationEventModel.countDocuments({ shopId: shop.shopId, paymentId }),
    ).toBe(1);
    expect(await SupplierLedgerEntryModel.countDocuments({ shopId: shop.shopId })).toBe(
      ledgerCountBefore,
    );

    // 2. Identical retry after commit replays exact original snapshot (no second ₹300 deduction!)
    const retryRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${paymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send(allocPayload);
    expect(retryRes.status).toBe(200);
    expect(retryRes.headers['idempotent-replayed']).toBe('true');
    expect(retryRes.body.payment.allocatedTotalMinor).toBe(30_000);
    expect(retryRes.body.payment.unallocatedAdvanceMinor).toBe(70_000);

    // 3. Same idempotencyKey + DIFFERENT payload returns 409 IDEMPOTENCY_KEY_REUSED
    const conflictRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${paymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        allocations: [{ invoiceId: invId, amountMinor: 20_000 }],
        idempotencyKey: 'alloc-key-00001',
      });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // 4. Insufficient advance balance (second invoice has ₹1,000 open, only ₹700 advance remains)
    const inv2Res = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/invoices`)
      .set('Authorization', `Bearer ${shop.ownerToken}`)
      .send({
        supplierId,
        supplierInvoiceNo: 'INV-ADV-IDEM-02',
        invoiceDate: '2026-12-28',
        items: [{ productId: shop.productId, quantity: 5, unitCostMinor: 20_000, gstPercent: 0 }],
        idempotencyKey: 'adv-idem-inv-002',
      });
    expect(inv2Res.status).toBe(201);
    const inv2Id = inv2Res.body.invoice.id as string;

    const insufficientRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${paymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        allocations: [{ invoiceId: inv2Id, amountMinor: 80_000 }],
        idempotencyKey: 'alloc-key-too-big',
      });
    expect(insufficientRes.status).toBe(400);
    expect(insufficientRes.body.error.code).toBe('ALLOCATION_SUM_EXCEEDED');
    expect(
      await AdvanceAllocationEventModel.countDocuments({ shopId: shop.shopId, paymentId }),
    ).toBe(1);

    // 5. Transaction rollback if AdvanceAllocationEventModel.create fails mid-transaction
    vi.spyOn(AdvanceAllocationEventModel, 'create').mockRejectedValueOnce(
      new Error('Simulated allocation event write failure'),
    );
    const rollbackRes = await request(app)
      .post(`/api/v1/shops/${shop.shopId}/purchases/payments/${paymentId}/allocate`)
      .set('Authorization', `Bearer ${shop.managerToken}`)
      .send({
        allocations: [{ invoiceId: invId, amountMinor: 20_000 }],
        idempotencyKey: 'alloc-key-rollback',
      });
    expect(rollbackRes.status).toBe(500);

    const payAfterRollback = await SupplierPaymentModel.findById(paymentId).lean();
    const invAfterRollback = await PurchaseInvoiceModel.findById(invId).lean();
    expect(payAfterRollback?.allocatedTotalMinor).toBe(30_000);
    expect(payAfterRollback?.unallocatedAdvanceMinor).toBe(70_000);
    expect(invAfterRollback?.paidMinor).toBe(30_000);
    expect(invAfterRollback?.outstandingMinor).toBe(70_000);
    expect(
      await AdvanceAllocationEventModel.countDocuments({
        shopId: shop.shopId,
        paymentId,
        idempotencyKey: 'alloc-key-rollback',
      }),
    ).toBe(0);

    // 6. Verify AdvanceAllocationEventModel immutability & ledger reconciliation invariant
    const eventDoc = await AdvanceAllocationEventModel.findOne({ shopId: shop.shopId, paymentId });
    await expect(
      AdvanceAllocationEventModel.updateOne(
        { _id: eventDoc!._id },
        { $set: { allocatedTotalMinor: 1 } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(AdvanceAllocationEventModel.deleteOne({ _id: eventDoc!._id })).rejects.toThrow(
      /append-only/i,
    );

    // Ledger net = +100000 (inv1) + 100000 (inv2) - 100000 (advance payment) = 100000
    // Subledger  = (70000 + 100000) (open invoices) - 70000 (unallocated advance) = 100000
    const ledgerRes = await request(app)
      .get(`/api/v1/shops/${shop.shopId}/suppliers/${supplierId}/ledger`)
      .set('Authorization', `Bearer ${shop.managerToken}`);
    expect(ledgerRes.status).toBe(200);
    expect(ledgerRes.body.outstandingMinor).toBe(100_000);
    expect(ledgerRes.body.unallocatedAdvanceMinor).toBe(70_000);
  });
});
