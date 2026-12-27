import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS, roleHasPermission } from '../src/modules/rbac/permissions.js';
import { ProductModel } from '../src/modules/inventory/product.model.js';
import { InventoryBalanceModel } from '../src/modules/inventory/inventoryBalance.model.js';
import { StockMovementModel } from '../src/modules/inventory/stockMovement.model.js';
import {
  applyStockMovementInSession,
  runInStrictTransaction,
} from '../src/modules/inventory/inventory.service.js';
import { SaleModel } from '../src/modules/pos/sale.model.js';
import { PaymentModel } from '../src/modules/pos/payment.model.js';
import { InvoiceModel } from '../src/modules/pos/invoice.model.js';
import { InvoiceCounterModel } from '../src/modules/pos/invoiceCounter.model.js';
import { HeldBillModel } from '../src/modules/pos/heldBill.model.js';
import { ReturnModel } from '../src/modules/pos/return.model.js';
import { RefundModel } from '../src/modules/pos/refund.model.js';

let replSet: MongoMemoryReplSet;

const shopA = () => new mongoose.Types.ObjectId();
const userId = () => new mongoose.Types.ObjectId();

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    ProductModel.init(),
    InventoryBalanceModel.init(),
    StockMovementModel.init(),
    SaleModel.init(),
    PaymentModel.init(),
    InvoiceModel.init(),
    InvoiceCounterModel.init(),
    HeldBillModel.init(),
    ReturnModel.init(),
    RefundModel.init(),
  ]);
});

beforeEach(async () => {
  await Promise.all([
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

describe('Milestone 17B — RBAC POS Permissions', () => {
  it('assigns POS permissions strictly per role and reuses existing sales.read', () => {
    expect(ROLE_PERMISSIONS.SHOP_OWNER).not.toContain('pos.sales.read');
    expect(roleHasPermission('SHOP_OWNER', 'sales.read')).toBe(true);
    expect(roleHasPermission('SHOP_OWNER', 'pos.discount.apply')).toBe(true);
    expect(roleHasPermission('SHOP_OWNER', 'pos.bill.hold')).toBe(true);
    expect(roleHasPermission('SHOP_OWNER', 'pos.bill.cancel')).toBe(true);
    expect(roleHasPermission('SHOP_OWNER', 'pos.returns.create')).toBe(true);
    expect(roleHasPermission('SHOP_OWNER', 'pos.refunds.process')).toBe(true);

    expect(roleHasPermission('MANAGER', 'pos.discount.apply')).toBe(true);
    expect(roleHasPermission('MANAGER', 'pos.bill.hold')).toBe(true);
    expect(roleHasPermission('MANAGER', 'pos.bill.cancel')).toBe(true);
    expect(roleHasPermission('MANAGER', 'pos.returns.create')).toBe(true);
    expect(roleHasPermission('MANAGER', 'pos.refunds.process')).toBe(true);
    expect(roleHasPermission('MANAGER', 'sales.read')).toBe(true);

    expect(roleHasPermission('CASHIER', 'pos.read')).toBe(true);
    expect(roleHasPermission('CASHIER', 'pos.sell')).toBe(true);
    expect(roleHasPermission('CASHIER', 'pos.bill.hold')).toBe(true);
    expect(roleHasPermission('CASHIER', 'sales.read')).toBe(true);
    // Restricted for Cashier
    expect(roleHasPermission('CASHIER', 'pos.discount.apply')).toBe(false);
    expect(roleHasPermission('CASHIER', 'pos.bill.cancel')).toBe(false);
    expect(roleHasPermission('CASHIER', 'pos.returns.create')).toBe(false);
    expect(roleHasPermission('CASHIER', 'pos.refunds.process')).toBe(false);
  });
});

describe('Milestone 17B — Product hsnCode & Reused Ledger Helper', () => {
  it('supports optional nullable hsnCode on ProductModel and rejects invalid formats', async () => {
    const sId = shopA();
    const catId = new mongoose.Types.ObjectId();
    const unitId = new mongoose.Types.ObjectId();

    const pNull = await ProductModel.create({
      shopId: sId,
      name: 'Loose Sugar',
      sku: 'SUG-01',
      categoryId: catId,
      unitId,
      mrpMinor: 5000,
      sellingPriceMinor: 4800,
      purchasePriceMinor: 4200,
    });
    expect(pNull.hsnCode).toBeNull();

    const pHsn = await ProductModel.create({
      shopId: sId,
      name: 'Wheat Atta',
      sku: 'ATT-01',
      hsnCode: '1101',
      categoryId: catId,
      unitId,
      mrpMinor: 28000,
      sellingPriceMinor: 26500,
      purchasePriceMinor: 23000,
    });
    expect(pHsn.hsnCode).toBe('1101');

    await expect(
      ProductModel.create({
        shopId: sId,
        name: 'Bad HSN',
        sku: 'BAD-HSN',
        hsnCode: '123',
        categoryId: catId,
        unitId,
        mrpMinor: 1000,
        sellingPriceMinor: 900,
        purchasePriceMinor: 700,
      }),
    ).rejects.toThrow();
  });

  it('reuses exported runInStrictTransaction and applyStockMovementInSession for SALE and CUSTOMER_RETURN', async () => {
    const sId = shopA().toString();
    const pId = new mongoose.Types.ObjectId().toString();
    const actor = userId().toString();

    await runInStrictTransaction(async (session) => {
      await applyStockMovementInSession({
        shopId: sId,
        productId: pId,
        movementType: 'OPENING_BALANCE',
        reasonCode: 'OPENING_STOCK',
        mode: 'ADD',
        quantityMilli: 10_000,
        actorUserId: actor,
        idempotencyKey: 'm17b-open-1',
        session,
      });
      await applyStockMovementInSession({
        shopId: sId,
        productId: pId,
        movementType: 'SALE',
        reasonCode: null,
        mode: 'REMOVE',
        quantityMilli: 3_500,
        actorUserId: actor,
        idempotencyKey: 'm17b-sale-1:0',
        session,
      });
      await applyStockMovementInSession({
        shopId: sId,
        productId: pId,
        movementType: 'CUSTOMER_RETURN',
        reasonCode: null,
        mode: 'ADD',
        quantityMilli: 500,
        actorUserId: actor,
        idempotencyKey: 'm17b-ret-1:0',
        session,
      });
    });

    const bal = await InventoryBalanceModel.findOne({ shopId: sId, productId: pId }).lean();
    expect(bal?.quantityMilli).toBe(7_000);
  });
});

describe('Milestone 17B — POS Models, Indexes & Immutability Guards', () => {
  it('enforces shop-scoped unique indexes, manual payment status rule, and atomic InvoiceCounter', async () => {
    const sId = shopA();
    const otherShopId = shopA();
    const actor = userId();
    const invId = new mongoose.Types.ObjectId();

    // Atomic FY counter sequencing (isolated per shop)
    const c1 = await InvoiceCounterModel.findOneAndUpdate(
      { shopId: sId, financialYear: '2627', prefix: 'INV' },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    const c2 = await InvoiceCounterModel.findOneAndUpdate(
      { shopId: sId, financialYear: '2627', prefix: 'INV' },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    const cOther = await InvoiceCounterModel.findOneAndUpdate(
      { shopId: otherShopId, financialYear: '2627', prefix: 'INV' },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    expect(c1?.seq).toBe(1);
    expect(c2?.seq).toBe(2);
    expect(cOther?.seq).toBe(1);

    const salePayload = {
      shopId: sId,
      saleNumber: 'SAL-2627-000001',
      invoiceId: invId,
      invoiceNumber: 'INV-2627-000001',
      cashierUserId: actor,
      customerSnapshot: { name: 'Walk-in Customer' },
      gstMode: 'INCLUSIVE' as const,
      taxConfigSnapshot: 'GST_REGULAR' as const,
      placeOfSupplyState: 'Maharashtra',
      items: [
        {
          productId: new mongoose.Types.ObjectId(),
          name: 'Tata Salt 1kg',
          sku: 'TATA-1KG',
          unitCode: 'pkt',
          qtyMilli: 1000,
          unitPriceMinor: 2800,
          mrpMinor: 2800,
          gstPercent: 0,
          taxInclusive: true,
          lineGrossMinor: 2800,
          taxableMinor: 2800,
          lineTotalMinor: 2800,
        },
      ],
      subtotalMinor: 2800,
      totalTaxableMinor: 2800,
      grandTotalMinor: 2800,
      paymentSummary: 'UPI' as const,
      paymentStatus: 'PAID_MANUAL_REF' as const,
      idempotencyKey: 'checkout-idem-001',
      requestHash: 'abc123',
    };

    const sale = await SaleModel.create(salePayload);
    // Duplicate idempotencyKey in same shop blocked
    await expect(
      SaleModel.create({
        ...salePayload,
        saleNumber: 'SAL-2627-000002',
        invoiceId: new mongoose.Types.ObjectId(),
        invoiceNumber: 'INV-2627-000002',
      }),
    ).rejects.toMatchObject({ code: 11000 });
    // Hard delete blocked
    await expect(SaleModel.deleteOne({ _id: sale._id })).rejects.toThrow(/cannot be deleted/i);

    // Invoice unique per shop + FY + invoiceNumber & delete blocked
    const inv = await InvoiceModel.create({
      _id: invId,
      shopId: sId,
      saleId: sale._id,
      invoiceNumber: 'INV-2627-000001',
      financialYear: '2627',
      documentType: 'TAX_INVOICE',
      shopSnapshot: {
        name: 'Demo Kirana',
        address: 'Main Road',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411038',
        phone: '9876543210',
        taxConfig: 'GST_REGULAR',
      },
      customerSnapshot: { name: 'Walk-in Customer' },
    });
    await expect(InvoiceModel.deleteOne({ _id: inv._id })).rejects.toThrow(/cannot be deleted/i);

    // Payment: manual entry CANNOT claim SUCCEEDED; UTR unique per shop
    await expect(
      PaymentModel.create({
        shopId: sId,
        saleId: sale._id,
        invoiceNumber: 'INV-2627-000001',
        method: 'UPI',
        verificationSource: 'MANUAL_ENTRY',
        status: 'SUCCEEDED',
        amountMinor: 2800,
        recordedByUserId: actor,
      }),
    ).rejects.toThrow(/RECORDED_MANUAL/i);

    const pay = await PaymentModel.create({
      shopId: sId,
      saleId: sale._id,
      invoiceNumber: 'INV-2627-000001',
      method: 'UPI',
      verificationSource: 'MANUAL_ENTRY',
      status: 'RECORDED_MANUAL',
      amountMinor: 2800,
      reference: '612948201944',
      recordedByUserId: actor,
    });
    await expect(
      PaymentModel.create({
        shopId: sId,
        saleId: sale._id,
        invoiceNumber: 'INV-2627-000001',
        method: 'UPI',
        verificationSource: 'MANUAL_ENTRY',
        status: 'RECORDED_MANUAL',
        amountMinor: 2800,
        reference: '612948201944',
        recordedByUserId: actor,
      }),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(PaymentModel.deleteOne({ _id: pay._id })).rejects.toThrow(/cannot be deleted/i);

    // HeldBill has default future expiresAt and TTL index
    const held = await HeldBillModel.create({
      shopId: sId,
      createdByUserId: actor,
      label: 'Counter hold',
      items: [
        {
          productId: new mongoose.Types.ObjectId(),
          nameSnapshot: 'Tata Salt 1kg',
          skuSnapshot: 'TATA-1KG',
          unitPriceSnapshotMinor: 2800,
          qtyMilli: 1000,
        },
      ],
    });
    expect(held.expiresAt.getTime()).toBeGreaterThan(Date.now());
    const heldIndexes = await HeldBillModel.collection.indexes();
    expect(heldIndexes.some((idx) => idx.key.expiresAt === 1 && idx.expireAfterSeconds === 0)).toBe(
      true,
    );

    // Return rejects damaged+restockable & enforces append-only immutability
    await expect(
      ReturnModel.create({
        shopId: sId,
        saleId: sale._id,
        invoiceId: inv._id,
        returnNumber: 'RET-2627-000001',
        processedByUserId: actor,
        items: [
          {
            saleLineId: sale.items[0]!.lineId,
            productId: sale.items[0]!.productId,
            qtyMilli: 1000,
            refundLineTotalMinor: 2800,
            restockable: true,
            condition: 'DAMAGED',
          },
        ],
        reasonCode: 'DAMAGED',
        totalRefundMinor: 2800,
        idempotencyKey: 'ret-bad-1',
      }),
    ).rejects.toThrow(/damaged/i);

    const ret = await ReturnModel.create({
      shopId: sId,
      saleId: sale._id,
      invoiceId: inv._id,
      returnNumber: 'RET-2627-000001',
      processedByUserId: actor,
      items: [
        {
          saleLineId: sale.items[0]!.lineId,
          productId: sale.items[0]!.productId,
          qtyMilli: 1000,
          refundLineTotalMinor: 2800,
          restockable: false,
          condition: 'DAMAGED',
        },
      ],
      reasonCode: 'DAMAGED',
      totalRefundMinor: 2800,
      idempotencyKey: 'ret-ok-1',
    });
    await expect(
      ReturnModel.updateOne({ _id: ret._id }, { $set: { notes: 'edit' } }),
    ).rejects.toThrow(/append-only/i);

    const refund = await RefundModel.create({
      shopId: sId,
      saleId: sale._id,
      returnId: ret._id,
      paymentId: pay._id,
      refundReference: 'REF-2627-000001',
      method: 'CASH',
      status: 'SUCCEEDED',
      amountMinor: 2800,
      processedByUserId: actor,
      idempotencyKey: 'ref-ok-1',
    });
    await expect(
      RefundModel.create({
        shopId: sId,
        saleId: sale._id,
        returnId: ret._id,
        refundReference: 'REF-2627-000002',
        method: 'CASH',
        status: 'SUCCEEDED',
        amountMinor: 2800,
        processedByUserId: actor,
        idempotencyKey: 'ref-ok-1',
      }),
    ).rejects.toMatchObject({ code: 11000 });
    await expect(RefundModel.deleteOne({ _id: refund._id })).rejects.toThrow(/cannot be deleted/i);
  });
});
