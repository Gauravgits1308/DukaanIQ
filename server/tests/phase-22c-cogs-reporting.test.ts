import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cogsSummaryResponseSchema } from '@dukaaniq/contracts';
import { createApp } from '../src/app.js';
import { AuthSessionModel } from '../src/modules/auth/authSession.model.js';
import { CustomerAllocationEventModel } from '../src/modules/customers/customerAllocationEvent.model.js';
import { CustomerLedgerEntryModel } from '../src/modules/customers/customerLedgerEntry.model.js';
import { CustomerModel } from '../src/modules/customers/customer.model.js';
import { CustomerPaymentModel } from '../src/modules/customers/customerPayment.model.js';
import { CustomerReceivableModel } from '../src/modules/customers/customerReceivable.model.js';
import { ShopCreditPolicyModel } from '../src/modules/customers/shopCreditPolicy.model.js';
import { CategoryModel } from '../src/modules/inventory/category.model.js';
import { InventoryBalanceModel } from '../src/modules/inventory/inventoryBalance.model.js';
import { ProductModel } from '../src/modules/inventory/product.model.js';
import { StockMovementModel } from '../src/modules/inventory/stockMovement.model.js';
import { UnitModel } from '../src/modules/inventory/unit.model.js';
import { InvoiceCounterModel } from '../src/modules/pos/invoiceCounter.model.js';
import { InvoiceModel } from '../src/modules/pos/invoice.model.js';
import { PaymentModel } from '../src/modules/pos/payment.model.js';
import { RefundModel } from '../src/modules/pos/refund.model.js';
import { ReturnModel } from '../src/modules/pos/return.model.js';
import { SaleModel } from '../src/modules/pos/sale.model.js';
import {
  computeSaleLineCogsMinor,
  computeTelescopingReturnCogsMinor,
  roundDivHalfUpSigned,
} from '../src/modules/reports/cogs.service.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { AuditLogModel } from '../src/modules/staff/auditLog.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;
let phoneCounter = 100;

interface TestActor {
  token: string;
  userId: string;
  email: string;
}

async function registerUser(name: string, email: string): Promise<TestActor> {
  phoneCounter += 1;
  const phone = `977700${String(phoneCounter).padStart(4, '0')}`;
  const res = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    phone,
    password: 'StrongPassword@123',
    acceptTerms: true,
  });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken as string,
    userId: res.body.user.id as string,
    email,
  };
}

async function createShop(
  ownerToken: string,
  name: string,
  taxConfig: 'NON_GST' | 'GST_REGULAR' | 'GST_COMPOSITION' = 'GST_REGULAR',
): Promise<string> {
  const gstin =
    taxConfig === 'GST_REGULAR'
      ? `27AABCU9603R1Z${String.fromCharCode(65 + (phoneCounter % 20))}`
      : null;
  const res = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      name,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: '9876543210',
      address: '12 Main Market',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      taxConfig,
      ...(gstin ? { gstin } : {}),
    });
  expect(res.status).toBe(201);
  return res.body.shop.id as string;
}

async function addMember(
  shopId: string,
  userId: string,
  role: 'MANAGER' | 'CASHIER',
): Promise<void> {
  await ShopMembershipModel.create({
    shopId: new mongoose.Types.ObjectId(shopId),
    userId: new mongoose.Types.ObjectId(userId),
    role,
    status: 'ACTIVE',
  });
}

async function seedCatalogItem(params: {
  shopId: string;
  token: string;
  sku: string;
  name: string;
  purchasePriceMinor: number;
  sellingPriceMinor: number;
  gstPercent: 0 | 5 | 12 | 18 | 28;
  taxInclusive: boolean;
  allowFractional?: boolean;
  openingQty?: number;
}) {
  const shopObjId = new mongoose.Types.ObjectId(params.shopId);
  let cat = await CategoryModel.findOne({ shopId: shopObjId, name: 'Staples' });
  if (!cat) {
    const catRes = await request(app)
      .post(`/api/v1/shops/${params.shopId}/inventory/categories`)
      .set('Authorization', `Bearer ${params.token}`)
      .send({ name: 'Staples' });
    expect(catRes.status).toBe(201);
    cat = await CategoryModel.findById(catRes.body.category.id);
  }
  const unitsRes = await request(app)
    .get(`/api/v1/shops/${params.shopId}/inventory/units`)
    .set('Authorization', `Bearer ${params.token}`);
  expect(unitsRes.status).toBe(200);
  const existingUnits = (unitsRes.body.units ?? unitsRes.body.items ?? unitsRes.body) as Array<{
    id: string;
    code: string;
    allowFractional: boolean;
  }>;
  const unit = existingUnits.find((u) => u.allowFractional === Boolean(params.allowFractional));
  expect(unit).toBeDefined();
  const res = await request(app)
    .post(`/api/v1/shops/${params.shopId}/inventory/products`)
    .set('Authorization', `Bearer ${params.token}`)
    .send({
      name: params.name,
      sku: params.sku,
      categoryId: cat!._id.toString(),
      unitId: unit!.id,
      mrpMinor: Math.max(params.sellingPriceMinor, params.purchasePriceMinor) + 5000,
      sellingPriceMinor: params.sellingPriceMinor,
      purchasePriceMinor: params.purchasePriceMinor,
      gstPercent: params.gstPercent,
      taxInclusive: params.taxInclusive,
      openingStock: params.openingQty ?? 100,
    });
  expect(res.status).toBe(201);
  return res.body.product.id as string;
}

describe('Phase 22C — Historical COGS & Gross Profit Reporting', () => {
  beforeAll(async () => {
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
      SaleModel.init(),
      InvoiceModel.init(),
      InvoiceCounterModel.init(),
      PaymentModel.init(),
      ReturnModel.init(),
      RefundModel.init(),
      CustomerModel.init(),
      ShopCreditPolicyModel.init(),
      CustomerReceivableModel.init(),
      CustomerPaymentModel.init(),
      CustomerAllocationEventModel.init(),
      CustomerLedgerEntryModel.init(),
      AuditLogModel.init(),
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
      AuthSessionModel.deleteMany({}),
      CategoryModel.deleteMany({}),
      UnitModel.deleteMany({}),
      ProductModel.deleteMany({}),
      InventoryBalanceModel.deleteMany({}),
      StockMovementModel.collection.deleteMany({}),
      SaleModel.collection.deleteMany({}),
      InvoiceModel.collection.deleteMany({}),
      InvoiceCounterModel.deleteMany({}),
      PaymentModel.collection.deleteMany({}),
      ReturnModel.collection.deleteMany({}),
      RefundModel.collection.deleteMany({}),
      CustomerModel.collection.deleteMany({}),
      ShopCreditPolicyModel.collection.deleteMany({}),
      CustomerReceivableModel.collection.deleteMany({}),
      CustomerPaymentModel.collection.deleteMany({}),
      CustomerAllocationEventModel.collection.deleteMany({}),
      CustomerLedgerEntryModel.collection.deleteMany({}),
      AuditLogModel.collection.deleteMany({}),
    ]);
  });

  it('pure BigInt helpers conserve exact paise across adversarial partial returns and signed rounding', () => {
    // 1.000 kg @ 1004 paise/kg split into 333 + 333 + 334 milli-units
    const cost = 1004n;
    const origCogs = computeSaleLineCogsMinor(1000, 1004);
    expect(origCogs).toBe(1004n);

    const r1 = computeTelescopingReturnCogsMinor({
      prevReturnedQtyMilli: 0n,
      returnQtyMilli: 333n,
      unitCostSnapshotMinor: cost,
    });
    const r2 = computeTelescopingReturnCogsMinor({
      prevReturnedQtyMilli: 333n,
      returnQtyMilli: 333n,
      unitCostSnapshotMinor: cost,
    });
    const r3 = computeTelescopingReturnCogsMinor({
      prevReturnedQtyMilli: 666n,
      returnQtyMilli: 334n,
      unitCostSnapshotMinor: cost,
    });
    expect(r1 + r2 + r3).toBe(origCogs);
    expect([r1, r2, r3]).toEqual([334n, 335n, 335n]);

    // 17 unequal micro-splits totaling 1000 milli-units @ odd cost 777 paise
    const splits = [1, 7, 13, 29, 41, 53, 67, 71, 89, 97, 101, 103, 107, 109, 55, 42, 15];
    expect(splits.reduce((a, b) => a + b, 0)).toBe(1000);
    let prev = 0n;
    let sum = 0n;
    for (const s of splits) {
      const step = computeTelescopingReturnCogsMinor({
        prevReturnedQtyMilli: prev,
        returnQtyMilli: BigInt(s),
        unitCostSnapshotMinor: 777n,
      });
      expect(step).toBeGreaterThanOrEqual(0n);
      sum += step;
      prev += BigInt(s);
    }
    expect(sum).toBe(777n);

    // Zero cost line stays exactly 0 (valid known cost, distinct from missing)
    expect(computeSaleLineCogsMinor(1500, 0)).toBe(0n);

    // Signed symmetric half-away-from-zero rounding
    expect(roundDivHalfUpSigned(1n, 2n)).toBe(1n);
    expect(roundDivHalfUpSigned(-1n, 2n)).toBe(-1n);
    expect(roundDivHalfUpSigned(0n, 5n)).toBe(0n);
  });

  it('enforces RBAC (Owner & Manager allowed, Cashier denied), cross-tenant isolation, suspended-shop blocking, and empty/zero-revenue nulls', async () => {
    const owner = await registerUser('Owner A', 'ownera@dukaan.in');
    const manager = await registerUser('Manager A', 'managera@dukaan.in');
    const cashier = await registerUser('Cashier A', 'cashiera@dukaan.in');
    const ownerB = await registerUser('Owner B', 'ownerb@dukaan.in');

    const shopA = await createShop(owner.token, 'Shop A');
    const shopB = await createShop(ownerB.token, 'Shop B');
    await addMember(shopA, manager.userId, 'MANAGER');
    await addMember(shopA, cashier.userId, 'CASHIER');

    // Empty shop for Owner & Manager returns null percentages (never 0 or 100)
    const ownerRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/cogs-summary?fromDate=2026-12-01&toDate=2026-12-31`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(ownerRes.status).toBe(200);
    const parsed = cogsSummaryResponseSchema.parse(ownerRes.body);
    expect(parsed.eligibleSaleCount).toBe(0);
    expect(parsed.hasUnknownCosts).toBe(false);
    expect(parsed.costs.totalEligibleSaleLineCount).toBe(0);
    expect(parsed.costs.costCoveragePercent).toBeNull();
    expect(parsed.costs.costCoverageBps).toBeNull();
    expect(parsed.costs.revenueCostCoveragePercent).toBeNull();
    expect(parsed.profit.knownGrossProfitMinor).toBe(0);
    expect(parsed.profit.knownGrossMarginPercent).toBeNull();
    expect(parsed.profit.knownGrossMarginBps).toBeNull();

    const mgrRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/cogs-summary?fromDate=2026-12-01&toDate=2026-12-31`)
      .set('Authorization', `Bearer ${manager.token}`);
    expect(mgrRes.status).toBe(200);
    expect(mgrRes.body).toEqual(ownerRes.body);

    // Cashier strictly denied at backend
    const cashierRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/cogs-summary?fromDate=2026-12-01&toDate=2026-12-31`)
      .set('Authorization', `Bearer ${cashier.token}`);
    expect(cashierRes.status).toBe(403);
    expect(cashierRes.body.error?.code).toBe('INSUFFICIENT_PERMISSION');
    expect(cashierRes.body.costs).toBeUndefined();
    expect(cashierRes.body.profit).toBeUndefined();

    // Cross-tenant isolation (Owner B cannot query Shop A)
    const crossRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/cogs-summary?fromDate=2026-12-01&toDate=2026-12-31`)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(crossRes.status).toBe(403);
    expect(crossRes.body.error?.code).toBe('MEMBERSHIP_REQUIRED');

    // Suspended shop blocked
    await ShopModel.updateOne({ _id: shopB }, { $set: { status: 'SUSPENDED' } });
    const suspRes = await request(app)
      .get(`/api/v1/shops/${shopB}/reports/cogs-summary`)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(suspRes.status).toBe(403);
    expect(suspRes.body.error?.code).toBe('SHOP_SUSPENDED');
  });

  it('computes tax-exclusive gross profit, preserves post-sale cost snapshot immutability, handles fractional qty, and excludes GST from profit', async () => {
    const owner = await registerUser('Owner Tax', 'ownertax@dukaan.in');
    const shopId = await createShop(owner.token, 'Tax Kirana', 'GST_REGULAR');

    // Item 1: Tax-inclusive ₹118 (₹100 taxable + ₹18 GST), purchase cost ₹60/pc
    const pIncl = await seedCatalogItem({
      shopId,
      token: owner.token,
      sku: 'INCL18',
      name: 'Inclusive Soap',
      purchasePriceMinor: 6000,
      sellingPriceMinor: 11800,
      gstPercent: 18,
      taxInclusive: true,
    });
    // Item 2: Tax-exclusive ₹200 (+ ₹24 GST = ₹224), purchase cost ₹150.01/kg, fractional
    const pExcl = await seedCatalogItem({
      shopId,
      token: owner.token,
      sku: 'EXCL12',
      name: 'Exclusive Dal',
      purchasePriceMinor: 15001,
      sellingPriceMinor: 20000,
      gstPercent: 12,
      taxInclusive: false,
      allowFractional: true,
    });

    const checkout = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [
          { productId: pIncl, quantity: 1, unitPriceMinor: 11800 },
          { productId: pExcl, quantity: 1.5, unitPriceMinor: 20000 },
        ],
        tenders: [{ method: 'CASH', amountMinor: 45400 }],
        idempotencyKey: 'cogs-sale-1',
      });
    expect(checkout.status).toBe(201);

    // Mutate BOTH product purchase prices AFTER sale — must NOT alter historical COGS!
    await ProductModel.updateOne({ _id: pIncl }, { $set: { purchasePriceMinor: 9900 } });
    await ProductModel.updateOne({ _id: pExcl }, { $set: { purchasePriceMinor: 1000 } });

    const res = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/cogs-summary`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(200);
    const body = cogsSummaryResponseSchema.parse(res.body);

    // Line 1: lineTotal=11800, taxable=10000, tax=1800, COGS=6000
    // Line 2: qtyMilli=1500, taxable=30000, tax=3600, lineTotal=33600, COGS=roundDivHalfUp(1500*15001, 1000)=22502
    expect(body.eligibleSaleCount).toBe(1);
    expect(body.revenue.grossSalesMinor).toBe(45400);
    expect(body.revenue.totalTaxMinor).toBe(5400);
    expect(body.revenue.taxableSalesMinor).toBe(40000);
    expect(body.revenue.netTaxableRevenueMinor).toBe(40000);
    expect(body.costs.knownSaleCogsMinor).toBe(28502);
    expect(body.costs.netKnownCogsMinor).toBe(28502);
    // Gross profit = 40000 - 28502 = 11498 (GST 5400 is NOT included in profit!)
    expect(body.profit.knownGrossProfitMinor).toBe(11498);
    // Margin = roundHalfUp(11498 * 10000 / 40000) = 2875 bps -> 28.75%
    expect(body.profit.knownGrossMarginBps).toBe(2875);
    expect(body.profit.knownGrossMarginPercent).toBe(28.75);
    expect(body.costs.costCoveragePercent).toBe(100);
    expect(body.hasUnknownCosts).toBe(false);
  });

  it('handles partial returns, multiple partial returns, full returns, missing original costs, mixed lines, and voided sales accurately', async () => {
    const owner = await registerUser('Owner Ret', 'ownerret@dukaan.in');
    const shopId = await createShop(owner.token, 'Return Kirana', 'GST_REGULAR');
    const shopObjId = new mongoose.Types.ObjectId(shopId);

    const pKnown = await seedCatalogItem({
      shopId,
      token: owner.token,
      sku: 'RICE1',
      name: 'Fractional Rice',
      purchasePriceMinor: 1004, // odd cost triggering naive-rounding leak!
      sellingPriceMinor: 2360, // 2000 taxable + 360 GST (18% inclusive)
      gstPercent: 18,
      taxInclusive: true,
      allowFractional: true,
      openingQty: 50,
    });

    // Checkout 1.000 kg
    const saleRes = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [{ productId: pKnown, quantity: 1, unitPriceMinor: 2360 }],
        tenders: [{ method: 'CASH', amountMinor: 2360 }],
        idempotencyKey: 'ret-sale-1',
      });
    expect(saleRes.status).toBe(201);
    const saleId = saleRes.body.sale.id as string;
    const saleLineId = saleRes.body.sale.items[0].lineId as string;

    // Change product cost drastically after sale
    await ProductModel.updateOne({ _id: pKnown }, { $set: { purchasePriceMinor: 99999 } });

    // Partial return 1: 0.333 kg
    const ret1 = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [{ saleLineId, quantity: 0.333, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'CASH',
        idempotencyKey: 'ret-step-1',
      });
    expect(ret1.status).toBe(201);

    // Partial return 2: 0.333 kg
    const ret2 = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [{ saleLineId, quantity: 0.333, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'CASH',
        idempotencyKey: 'ret-step-2',
      });
    expect(ret2.status).toBe(201);

    // Mid-way check after 0.666 kg returned (0.334 kg remains net)
    const midRes = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/cogs-summary`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(midRes.status).toBe(200);
    // Cumulative returned COGS = halfUp(666*1004/1000) = 669 -> net COGS = 1004 - 669 = 335
    expect(midRes.body.costs.knownSaleCogsMinor).toBe(1004);
    expect(midRes.body.costs.knownReturnedCogsMinor).toBe(669);
    expect(midRes.body.costs.netKnownCogsMinor).toBe(335);

    // Final partial return 3: 0.334 kg (now FULL return = 1.000 kg)
    const ret3 = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [{ saleLineId, quantity: 0.334, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        refundMethod: 'CASH',
        idempotencyKey: 'ret-step-3',
      });
    expect(ret3.status).toBe(201);

    // Full return MUST net sales, taxable, COGS, and profit to STRICT ZERO!
    const fullRes = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/cogs-summary`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(fullRes.status).toBe(200);
    expect(fullRes.body.eligibleReturnCount).toBe(3);
    expect(fullRes.body.revenue.netSalesMinor).toBe(0);
    expect(fullRes.body.revenue.netTaxableRevenueMinor).toBe(0);
    expect(fullRes.body.costs.knownReturnedCogsMinor).toBe(1004);
    expect(fullRes.body.costs.netKnownCogsMinor).toBe(0);
    expect(fullRes.body.profit.knownGrossProfitMinor).toBe(0);
    expect(fullRes.body.profit.knownGrossMarginPercent).toBeNull();

    // Insert a legacy pre-21A sale WITHOUT unitCostSnapshotMinor, a legacy return on it, and a VOIDED sale + return on voided sale
    const now = new Date();
    const legacySaleId = new mongoose.Types.ObjectId();
    const legacyLineId = new mongoose.Types.ObjectId();
    await SaleModel.collection.insertOne({
      _id: legacySaleId,
      shopId: shopObjId,
      saleNumber: 'SAL-LEGACY-1',
      invoiceId: new mongoose.Types.ObjectId(),
      invoiceNumber: 'INV-LEGACY-1',
      cashierUserId: new mongoose.Types.ObjectId(owner.userId),
      customerId: null,
      customerSnapshot: { name: 'Walk-in', phone: null, state: 'Maharashtra', gstin: null },
      gstMode: 'INCLUSIVE',
      taxConfigSnapshot: 'GST_REGULAR',
      placeOfSupplyState: 'Maharashtra',
      items: [
        {
          lineId: legacyLineId,
          productId: new mongoose.Types.ObjectId(pKnown),
          variantId: null,
          name: 'Legacy Item',
          sku: 'LEG1',
          unitCode: 'KG',
          qtyMilli: 1000,
          returnedQtyMilli: 500,
          unitPriceMinor: 5900,
          // NO unitCostSnapshotMinor!
          mrpMinor: 6000,
          gstPercent: 18,
          taxInclusive: true,
          lineGrossMinor: 5900,
          lineDiscountMinor: 0,
          allocatedBillDiscountMinor: 0,
          taxableMinor: 5000,
          cgstMinor: 450,
          sgstMinor: 450,
          igstMinor: 0,
          lineTotalMinor: 5900,
        },
      ],
      subtotalMinor: 5900,
      totalDiscountMinor: 0,
      totalTaxableMinor: 5000,
      totalCgstMinor: 450,
      totalSgstMinor: 450,
      totalIgstMinor: 0,
      totalTaxMinor: 900,
      roundOffMinor: 0,
      grandTotalMinor: 5900,
      paymentSummary: 'CASH',
      paymentStatus: 'PARTIALLY_REFUNDED',
      status: 'PARTIALLY_RETURNED',
      idempotencyKey: 'legacy-1',
      requestHash: 'h1',
      completedAt: now,
    });

    await ReturnModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      saleId: legacySaleId,
      invoiceId: new mongoose.Types.ObjectId(),
      returnNumber: 'RET-LEGACY-1',
      processedByUserId: new mongoose.Types.ObjectId(owner.userId),
      items: [
        {
          saleLineId: legacyLineId,
          productId: new mongoose.Types.ObjectId(pKnown),
          variantId: null,
          qtyMilli: 500,
          refundLineTotalMinor: 2950,
          refundTaxMinor: 450,
          // NO unitCostSnapshotMinor!
          restockable: true,
          condition: 'SELLABLE',
        },
      ],
      reasonCode: 'CUSTOMER_RETURN',
      totalRefundMinor: 2950,
      totalTaxReversalMinor: 450,
      idempotencyKey: 'legacy-ret-1',
      createdAt: now,
    });

    const voidSaleId = new mongoose.Types.ObjectId();
    const voidLineId = new mongoose.Types.ObjectId();
    await SaleModel.collection.insertOne({
      _id: voidSaleId,
      shopId: shopObjId,
      saleNumber: 'SAL-VOID-1',
      invoiceId: new mongoose.Types.ObjectId(),
      invoiceNumber: 'INV-VOID-1',
      cashierUserId: new mongoose.Types.ObjectId(owner.userId),
      customerId: null,
      customerSnapshot: { name: 'Walk-in', phone: null, state: 'Maharashtra', gstin: null },
      gstMode: 'INCLUSIVE',
      taxConfigSnapshot: 'GST_REGULAR',
      placeOfSupplyState: 'Maharashtra',
      items: [
        {
          lineId: voidLineId,
          productId: new mongoose.Types.ObjectId(pKnown),
          variantId: null,
          name: 'Voided Item',
          sku: 'VOID1',
          unitCode: 'KG',
          qtyMilli: 2000,
          returnedQtyMilli: 0,
          unitPriceMinor: 10000,
          unitCostSnapshotMinor: 4000,
          mrpMinor: 10000,
          gstPercent: 0,
          taxInclusive: true,
          lineGrossMinor: 20000,
          lineDiscountMinor: 0,
          allocatedBillDiscountMinor: 0,
          taxableMinor: 20000,
          cgstMinor: 0,
          sgstMinor: 0,
          igstMinor: 0,
          lineTotalMinor: 20000,
        },
      ],
      subtotalMinor: 20000,
      totalDiscountMinor: 0,
      totalTaxableMinor: 20000,
      totalCgstMinor: 0,
      totalSgstMinor: 0,
      totalIgstMinor: 0,
      totalTaxMinor: 0,
      roundOffMinor: 0,
      grandTotalMinor: 20000,
      paymentSummary: 'CASH',
      paymentStatus: 'FAILED',
      status: 'VOIDED',
      idempotencyKey: 'void-1',
      requestHash: 'h2',
      voidReason: 'Entered in error',
      completedAt: now,
    });

    await ReturnModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      saleId: voidSaleId,
      invoiceId: new mongoose.Types.ObjectId(),
      returnNumber: 'RET-VOID-1',
      processedByUserId: new mongoose.Types.ObjectId(owner.userId),
      items: [
        {
          saleLineId: voidLineId,
          productId: new mongoose.Types.ObjectId(pKnown),
          variantId: null,
          qtyMilli: 1000,
          refundLineTotalMinor: 10000,
          refundTaxMinor: 0,
          unitCostSnapshotMinor: 4000,
          restockable: true,
          condition: 'SELLABLE',
        },
      ],
      reasonCode: 'OTHER',
      totalRefundMinor: 10000,
      totalTaxReversalMinor: 0,
      idempotencyKey: 'void-ret-1',
      createdAt: now,
    });

    const mixedRes = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/cogs-summary`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(mixedRes.status).toBe(200);
    const mixed = cogsSummaryResponseSchema.parse(mixedRes.body);
    expect(mixed.eligibleSaleCount).toBe(2); // returned rice + legacy sale (void excluded)
    expect(mixed.voidedSaleCount).toBe(1);
    expect(mixed.eligibleReturnCount).toBe(4); // 3 rice + 1 legacy (void return excluded)
    expect(mixed.hasUnknownCosts).toBe(true);
    // 1 known line (rice), 1 unknown line (legacy) => 50% line coverage
    expect(mixed.costs.knownCostLineCount).toBe(1);
    expect(mixed.costs.unknownCostLineCount).toBe(1);
    expect(mixed.costs.totalEligibleSaleLineCount).toBe(2);
    expect(mixed.costs.costCoveragePercent).toBe(50);
    expect(mixed.costs.costCoverageBps).toBe(5000);
    expect(mixed.costs.unknownCostSalesMinor).toBe(5900);
    expect(mixed.costs.unknownCostTaxableSalesMinor).toBe(5000);
    expect(mixed.costs.unknownCostReturnedSalesMinor).toBe(2950);
    expect(mixed.costs.unknownCostReturnLineCount).toBe(1);
    // Unknown revenue MUST NOT inflate knownGrossProfitMinor!
    expect(mixed.revenue.netTaxableRevenueMinor).toBe(2500);
    expect(mixed.revenue.knownNetTaxableRevenueMinor).toBe(0);
    expect(mixed.profit.knownGrossProfitMinor).toBe(0);
    expect(mixed.profit.knownGrossMarginPercent).toBeNull();
  });

  it('never double-counts split refund payouts, Khata adjustments, or customer advances, and enforces exact IST date-range boundaries & period-split return sign', async () => {
    const owner = await registerUser('Owner Khata', 'ownerkhata@dukaan.in');
    const shopId = await createShop(owner.token, 'Khata Kirana', 'GST_REGULAR');
    const shopObjId = new mongoose.Types.ObjectId(shopId);

    // Enable credit policy and create customer
    const policyRes = await request(app)
      .put(`/api/v1/shops/${shopId}/customers/policy`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        creditEnabledByDefault: true,
        defaultCreditLimitMinor: 100000,
        defaultCreditPeriodDays: 15,
        overdueGraceDays: 0,
        overdueAction: 'BLOCK',
        limitExceededAction: 'REQUIRE_OVERRIDE',
      });
    expect(policyRes.status).toBe(200);

    const custRes = await request(app)
      .post(`/api/v1/shops/${shopId}/customers`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('Idempotency-Key', 'cogs-cust-1')
      .send({ name: 'Ramesh', phone: '9876543211', creditEnabled: true, creditLimitMinor: 100000 });
    expect(custRes.status).toBe(201);
    const customerId = custRes.body.customer.id as string;

    const pId = await seedCatalogItem({
      shopId,
      token: owner.token,
      sku: 'OIL1',
      name: 'Cooking Oil',
      purchasePriceMinor: 8000,
      sellingPriceMinor: 11800, // 10000 taxable + 1800 GST
      gstPercent: 18,
      taxInclusive: true,
    });

    // Split payment: ₹100 CASH + ₹136 CREDIT (Udhaar) for qty 2 -> ₹236 total (₹200 taxable + ₹36 GST, COGS ₹160)
    const saleRes = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [{ productId: pId, quantity: 2, unitPriceMinor: 11800 }],
        customer: { id: customerId, name: 'Ramesh', phone: '9876543211', state: 'Maharashtra' },
        tenders: [
          { method: 'CASH', amountMinor: 10000 },
          { method: 'CREDIT', amountMinor: 13600 },
        ],
        idempotencyKey: 'khata-sale-1',
      });
    expect(saleRes.status).toBe(201);
    const saleId = saleRes.body.sale.id as string;
    const saleLineId = saleRes.body.sale.items[0].lineId as string;

    // Return 1 unit (₹118 = ₹100 taxable + ₹18 GST, COGS ₹80): settled via KHATA_ADJUSTMENT
    const retKhata = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [{ saleLineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'khata-ret-1',
      });
    expect(retKhata.status).toBe(201);

    // Return 2nd unit (₹118): remaining Khata ₹18 + ₹100 excess converted to CUSTOMER_ADVANCE!
    const retAdv = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [{ saleLineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        excessRefundSettlement: 'CUSTOMER_ADVANCE',
        idempotencyKey: 'khata-ret-2',
      });
    expect(retAdv.status).toBe(201);

    const refunds = await RefundModel.find({ shopId: shopObjId, saleId }).lean();
    expect(refunds.some((r) => r.method === 'KHATA_ADJUSTMENT')).toBe(true);
    expect(refunds.some((r) => r.method === 'CUSTOMER_ADVANCE')).toBe(true);

    // Despite split refund records, COGS report MUST net strictly to zero!
    const report = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/cogs-summary`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(report.status).toBe(200);
    expect(report.body.revenue.grossSalesMinor).toBe(23600);
    expect(report.body.revenue.returnedSalesMinor).toBe(23600);
    expect(report.body.revenue.netSalesMinor).toBe(0);
    expect(report.body.revenue.netTaxableRevenueMinor).toBe(0);
    expect(report.body.costs.netKnownCogsMinor).toBe(0);
    expect(report.body.profit.knownGrossProfitMinor).toBe(0);

    // IST boundary test: exact start/end inclusive of 2026-12-10 IST
    const makeTimedSale = async (num: string, iso: string, roundOffMinor = 0) => {
      const id = new mongoose.Types.ObjectId();
      const lineId = new mongoose.Types.ObjectId();
      await SaleModel.collection.insertOne({
        _id: id,
        shopId: shopObjId,
        saleNumber: num,
        invoiceId: new mongoose.Types.ObjectId(),
        invoiceNumber: `INV-${num}`,
        cashierUserId: new mongoose.Types.ObjectId(owner.userId),
        customerId: null,
        customerSnapshot: { name: 'Walk-in', phone: null, state: 'Maharashtra', gstin: null },
        gstMode: 'INCLUSIVE',
        taxConfigSnapshot: 'GST_REGULAR',
        placeOfSupplyState: 'Maharashtra',
        items: [
          {
            lineId,
            productId: new mongoose.Types.ObjectId(pId),
            variantId: null,
            name: 'Timed',
            sku: 'OIL1',
            unitCode: 'PCS',
            qtyMilli: 1000,
            returnedQtyMilli: 0,
            unitPriceMinor: 1000,
            unitCostSnapshotMinor: 600,
            mrpMinor: 1000,
            gstPercent: 0,
            taxInclusive: true,
            lineGrossMinor: 1000,
            lineDiscountMinor: 0,
            allocatedBillDiscountMinor: 0,
            taxableMinor: 1000,
            cgstMinor: 0,
            sgstMinor: 0,
            igstMinor: 0,
            lineTotalMinor: 1000,
          },
        ],
        subtotalMinor: 1000,
        totalDiscountMinor: 0,
        totalTaxableMinor: 1000,
        totalCgstMinor: 0,
        totalSgstMinor: 0,
        totalIgstMinor: 0,
        totalTaxMinor: 0,
        roundOffMinor,
        grandTotalMinor: 1000 + roundOffMinor,
        paymentSummary: 'CASH',
        paymentStatus: 'PAID',
        status: 'COMPLETED',
        idempotencyKey: `ist-${num}`,
        requestHash: `h-${num}`,
        completedAt: new Date(iso),
      });
      return { id, lineId };
    };

    await makeTimedSale('BEFORE', '2026-12-09T23:59:59.999+05:30');
    const startSale = await makeTimedSale('START', '2026-12-10T00:00:00.000+05:30', 20);
    await makeTimedSale('END', '2026-12-10T23:59:59.999+05:30');
    await makeTimedSale('AFTER', '2026-12-11T00:00:00.000+05:30');

    const istRes = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2026-12-10&toDate=2026-12-10`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(istRes.status).toBe(200);
    expect(istRes.body.eligibleSaleCount).toBe(2); // START + END only!
    expect(istRes.body.revenue.grossSalesMinor).toBe(2000);
    expect(istRes.body.revenue.roundOffMinor).toBe(20);
    expect(istRes.body.revenue.grandTotalSalesMinor).toBe(2020);
    expect(istRes.body.costs.netKnownCogsMinor).toBe(1200);
    expect(istRes.body.profit.knownGrossProfitMinor).toBe(800);
    expect(istRes.body.profit.knownGrossMarginPercent).toBe(40);

    // Return processed on 2026-12-12 against sale from 2026-12-10 -> negative profit & null margin on return day
    await ReturnModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      saleId: startSale.id,
      invoiceId: new mongoose.Types.ObjectId(),
      returnNumber: 'RET-SPLIT-DAY',
      processedByUserId: new mongoose.Types.ObjectId(owner.userId),
      items: [
        {
          saleLineId: startSale.lineId,
          productId: new mongoose.Types.ObjectId(pId),
          variantId: null,
          qtyMilli: 1000,
          refundLineTotalMinor: 1000,
          refundTaxMinor: 0,
          unitCostSnapshotMinor: 600,
          restockable: true,
          condition: 'SELLABLE',
        },
      ],
      reasonCode: 'CUSTOMER_RETURN',
      totalRefundMinor: 1000,
      totalTaxReversalMinor: 0,
      idempotencyKey: 'ret-split-day',
      createdAt: new Date('2026-12-12T10:00:00.000+05:30'),
    });

    const retDayRes = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2026-12-12&toDate=2026-12-12`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(retDayRes.status).toBe(200);
    expect(retDayRes.body.revenue.netSalesMinor).toBe(-1000);
    expect(retDayRes.body.revenue.netTaxableRevenueMinor).toBe(-1000);
    expect(retDayRes.body.costs.netKnownCogsMinor).toBe(-600);
    expect(retDayRes.body.profit.knownGrossProfitMinor).toBe(-400);
    expect(retDayRes.body.profit.knownGrossMarginPercent).toBeNull();

    // Invalid date range (>366 days) rejected
    const badRange = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2025-01-01&toDate=2026-12-31`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(badRange.status).toBe(400);
    expect(badRange.body.error?.code).toBe('VALIDATION_ERROR');
  });

  it('conserves exact telescoping return COGS across cross-period partial returns and deterministic same-ms _id ASC ordering', async () => {
    const owner = await registerUser('Owner XPeriod', 'ownerxp@dukaan.in');
    const shopId = await createShop(owner.token, 'Cross Period Kirana', 'GST_REGULAR');
    const shopObjId = new mongoose.Types.ObjectId(shopId);

    const pId = await seedCatalogItem({
      shopId,
      token: owner.token,
      sku: 'XPRICE',
      name: 'Cross-Period Rice',
      purchasePriceMinor: 1004, // odd cost where naive per-return rounding leaks 1 paisa
      sellingPriceMinor: 2360, // 2000 taxable + 360 GST (18% inclusive)
      gstPercent: 18,
      taxInclusive: true,
      allowFractional: true,
      openingQty: 20,
    });

    const saleId = new mongoose.Types.ObjectId();
    const saleLineId = new mongoose.Types.ObjectId();
    const invoiceId = new mongoose.Types.ObjectId();

    // Sale completed on 2026-12-01 IST for 1.000 kg @ 1004 paise cost (original COGS = 1004 paise)
    await SaleModel.collection.insertOne({
      _id: saleId,
      shopId: shopObjId,
      saleNumber: 'SAL-XP-1',
      invoiceId,
      invoiceNumber: 'INV-XP-1',
      cashierUserId: new mongoose.Types.ObjectId(owner.userId),
      customerId: null,
      customerSnapshot: { name: 'Walk-in', phone: null, state: 'Maharashtra', gstin: null },
      gstMode: 'INCLUSIVE',
      taxConfigSnapshot: 'GST_REGULAR',
      placeOfSupplyState: 'Maharashtra',
      items: [
        {
          lineId: saleLineId,
          productId: new mongoose.Types.ObjectId(pId),
          variantId: null,
          name: 'Cross-Period Rice',
          sku: 'XPRICE',
          unitCode: 'KG',
          qtyMilli: 1000,
          returnedQtyMilli: 1000,
          unitPriceMinor: 2360,
          unitCostSnapshotMinor: 1004,
          mrpMinor: 2360,
          gstPercent: 18,
          taxInclusive: true,
          lineGrossMinor: 2360,
          lineDiscountMinor: 0,
          allocatedBillDiscountMinor: 0,
          taxableMinor: 2000,
          cgstMinor: 180,
          sgstMinor: 180,
          igstMinor: 0,
          lineTotalMinor: 2360,
        },
      ],
      subtotalMinor: 2360,
      totalDiscountMinor: 0,
      totalTaxableMinor: 2000,
      totalCgstMinor: 180,
      totalSgstMinor: 180,
      totalIgstMinor: 0,
      totalTaxMinor: 360,
      roundOffMinor: 0,
      grandTotalMinor: 2360,
      paymentSummary: 'CASH',
      paymentStatus: 'REFUNDED',
      status: 'RETURNED',
      idempotencyKey: 'xp-sale-1',
      requestHash: 'xp-h1',
      completedAt: new Date('2026-12-01T11:00:00.000+05:30'),
    });

    // Mutate current product cost after sale — must NEVER affect historical cross-period return COGS
    await ProductModel.updateOne({ _id: pId }, { $set: { purchasePriceMinor: 99999 } });

    const insertReturn = async (params: {
      id?: mongoose.Types.ObjectId;
      num: string;
      qtyMilli: number;
      refundLineTotalMinor: number;
      refundTaxMinor: number;
      createdAtIso: string;
    }) => {
      await ReturnModel.collection.insertOne({
        _id: params.id ?? new mongoose.Types.ObjectId(),
        shopId: shopObjId,
        saleId,
        invoiceId,
        returnNumber: params.num,
        processedByUserId: new mongoose.Types.ObjectId(owner.userId),
        items: [
          {
            saleLineId,
            productId: new mongoose.Types.ObjectId(pId),
            variantId: null,
            qtyMilli: params.qtyMilli,
            refundLineTotalMinor: params.refundLineTotalMinor,
            refundTaxMinor: params.refundTaxMinor,
            unitCostSnapshotMinor: 1004,
            restockable: true,
            condition: 'SELLABLE',
          },
        ],
        reasonCode: 'CUSTOMER_RETURN',
        totalRefundMinor: params.refundLineTotalMinor,
        totalTaxReversalMinor: params.refundTaxMinor,
        idempotencyKey: `xp-${params.num}`,
        createdAt: new Date(params.createdAtIso),
      });
    };

    // Return 1 (BEFORE fromDate = 2026-12-10): 0.333 kg -> 0 -> 333 => halfUp(333*1004/1000) - 0 = 334
    await insertReturn({
      num: 'RET-XP-1',
      qtyMilli: 333,
      refundLineTotalMinor: 786,
      refundTaxMinor: 120,
      createdAtIso: '2026-12-05T10:00:00.000+05:30',
    });
    // Return 2 (INSIDE 2026-12-10..2026-12-15): 0.333 kg -> 333 -> 666 => 669 - 334 = 335 (NOT naive 334!)
    await insertReturn({
      num: 'RET-XP-2',
      qtyMilli: 333,
      refundLineTotalMinor: 786,
      refundTaxMinor: 120,
      createdAtIso: '2026-12-12T10:00:00.000+05:30',
    });
    // Return 3 (AFTER toDate = 2026-12-15, completes 1.000 kg): 0.334 kg -> 666 -> 1000 => 1004 - 669 = 335
    await insertReturn({
      num: 'RET-XP-3',
      qtyMilli: 334,
      refundLineTotalMinor: 788,
      refundTaxMinor: 120,
      createdAtIso: '2026-12-20T10:00:00.000+05:30',
    });

    // Slice 1: Return 1 only
    const p1 = cogsSummaryResponseSchema.parse(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2026-12-05&toDate=2026-12-05`)
          .set('Authorization', `Bearer ${owner.token}`)
      ).body,
    );
    expect(p1.eligibleReturnCount).toBe(1);
    expect(p1.costs.knownReturnedCogsMinor).toBe(334);
    expect(p1.costs.netKnownCogsMinor).toBe(-334);

    // Slice 2: Middle period (Return 1 is before fromDate, Return 3 is after toDate)
    const p2 = cogsSummaryResponseSchema.parse(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2026-12-10&toDate=2026-12-15`)
          .set('Authorization', `Bearer ${owner.token}`)
      ).body,
    );
    expect(p2.eligibleSaleCount).toBe(0);
    expect(p2.eligibleReturnCount).toBe(1);
    expect(p2.revenue.returnedSalesMinor).toBe(786);
    expect(p2.revenue.returnedTaxableMinor).toBe(666);
    expect(p2.costs.knownReturnedCogsMinor).toBe(335); // telescoping delta 669 - 334
    expect(p2.costs.netKnownCogsMinor).toBe(-335);
    expect(p2.profit.knownGrossProfitMinor).toBe(-331); // -(666 - 335)
    expect(p2.profit.knownGrossMarginPercent).toBeNull();

    // Slice 3: Final return only (Returns 1 & 2 are before fromDate)
    const p3 = cogsSummaryResponseSchema.parse(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2026-12-20&toDate=2026-12-20`)
          .set('Authorization', `Bearer ${owner.token}`)
      ).body,
    );
    expect(p3.eligibleReturnCount).toBe(1);
    expect(p3.costs.knownReturnedCogsMinor).toBe(335); // telescoping delta 1004 - 669
    expect(p3.costs.netKnownCogsMinor).toBe(-335);

    // Combined Slice 2+3 must equal sum of individual period adjustments (335 + 335 = 670)
    const p23 = cogsSummaryResponseSchema.parse(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2026-12-10&toDate=2026-12-20`)
          .set('Authorization', `Bearer ${owner.token}`)
      ).body,
    );
    expect(p23.eligibleReturnCount).toBe(2);
    expect(p23.costs.knownReturnedCogsMinor).toBe(
      p2.costs.knownReturnedCogsMinor + p3.costs.knownReturnedCogsMinor,
    );
    expect(p23.costs.knownReturnedCogsMinor).toBe(670);

    // Full span (2026-12-01..2026-12-20): exact zero net sales, revenue, COGS, and profit
    const full = cogsSummaryResponseSchema.parse(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2026-12-01&toDate=2026-12-20`)
          .set('Authorization', `Bearer ${owner.token}`)
      ).body,
    );
    expect(full.eligibleSaleCount).toBe(1);
    expect(full.eligibleReturnCount).toBe(3);
    expect(full.costs.knownSaleCogsMinor).toBe(1004);
    expect(full.costs.knownReturnedCogsMinor).toBe(
      p1.costs.knownReturnedCogsMinor +
        p2.costs.knownReturnedCogsMinor +
        p3.costs.knownReturnedCogsMinor,
    );
    expect(full.costs.knownReturnedCogsMinor).toBe(1004);
    expect(full.costs.netKnownCogsMinor).toBe(0);
    expect(full.revenue.netSalesMinor).toBe(0);
    expect(full.revenue.netTaxableRevenueMinor).toBe(0);
    expect(full.profit.knownGrossProfitMinor).toBe(0);
    expect(full.profit.knownGrossMarginPercent).toBeNull();

    // Deterministic same-millisecond tie-break by _id ASC (even when higher _id is inserted first)
    const tieSaleId = new mongoose.Types.ObjectId();
    const tieLineId = new mongoose.Types.ObjectId();
    const tieInvId = new mongoose.Types.ObjectId();
    const sameTs = new Date('2026-12-25T10:00:00.000+05:30');
    const lowId = new mongoose.Types.ObjectId('670000000000000000000001');
    const highId = new mongoose.Types.ObjectId('670000000000000000000002');
    await SaleModel.collection.insertOne({
      _id: tieSaleId,
      shopId: shopObjId,
      saleNumber: 'SAL-TIE-1',
      invoiceId: tieInvId,
      invoiceNumber: 'INV-TIE-1',
      cashierUserId: new mongoose.Types.ObjectId(owner.userId),
      customerId: null,
      customerSnapshot: { name: 'Walk-in', phone: null, state: 'Maharashtra', gstin: null },
      gstMode: 'INCLUSIVE',
      taxConfigSnapshot: 'GST_REGULAR',
      placeOfSupplyState: 'Maharashtra',
      items: [
        {
          lineId: tieLineId,
          productId: new mongoose.Types.ObjectId(pId),
          variantId: null,
          name: 'Tie Rice',
          sku: 'XPRICE',
          unitCode: 'KG',
          qtyMilli: 1000,
          returnedQtyMilli: 666,
          unitPriceMinor: 2000,
          unitCostSnapshotMinor: 1004,
          mrpMinor: 2000,
          gstPercent: 0,
          taxInclusive: true,
          lineGrossMinor: 2000,
          lineDiscountMinor: 0,
          allocatedBillDiscountMinor: 0,
          taxableMinor: 2000,
          cgstMinor: 0,
          sgstMinor: 0,
          igstMinor: 0,
          lineTotalMinor: 2000,
        },
      ],
      subtotalMinor: 2000,
      totalDiscountMinor: 0,
      totalTaxableMinor: 2000,
      totalCgstMinor: 0,
      totalSgstMinor: 0,
      totalIgstMinor: 0,
      totalTaxMinor: 0,
      roundOffMinor: 0,
      grandTotalMinor: 2000,
      paymentSummary: 'CASH',
      paymentStatus: 'PARTIALLY_REFUNDED',
      status: 'PARTIALLY_RETURNED',
      idempotencyKey: 'tie-sale-1',
      requestHash: 'tie-h1',
      completedAt: sameTs,
    });
    // Insert higher _id first to verify explicit sort({ createdAt: 1, _id: 1 })
    await ReturnModel.collection.insertOne({
      _id: highId,
      shopId: shopObjId,
      saleId: tieSaleId,
      invoiceId: tieInvId,
      returnNumber: 'RET-TIE-HIGH',
      processedByUserId: new mongoose.Types.ObjectId(owner.userId),
      items: [
        {
          saleLineId: tieLineId,
          productId: new mongoose.Types.ObjectId(pId),
          variantId: null,
          qtyMilli: 333,
          refundLineTotalMinor: 666,
          refundTaxMinor: 0,
          unitCostSnapshotMinor: 1004,
          restockable: true,
          condition: 'SELLABLE',
        },
      ],
      reasonCode: 'CUSTOMER_RETURN',
      totalRefundMinor: 666,
      totalTaxReversalMinor: 0,
      idempotencyKey: 'tie-ret-high',
      createdAt: sameTs,
    });
    await ReturnModel.collection.insertOne({
      _id: lowId,
      shopId: shopObjId,
      saleId: tieSaleId,
      invoiceId: tieInvId,
      returnNumber: 'RET-TIE-LOW',
      processedByUserId: new mongoose.Types.ObjectId(owner.userId),
      items: [
        {
          saleLineId: tieLineId,
          productId: new mongoose.Types.ObjectId(pId),
          variantId: null,
          qtyMilli: 333,
          refundLineTotalMinor: 666,
          refundTaxMinor: 0,
          unitCostSnapshotMinor: 1004,
          restockable: true,
          condition: 'SELLABLE',
        },
      ],
      reasonCode: 'CUSTOMER_RETURN',
      totalRefundMinor: 666,
      totalTaxReversalMinor: 0,
      idempotencyKey: 'tie-ret-low',
      createdAt: sameTs,
    });

    const tieRes = cogsSummaryResponseSchema.parse(
      (
        await request(app)
          .get(`/api/v1/shops/${shopId}/reports/cogs-summary?fromDate=2026-12-25&toDate=2026-12-25`)
          .set('Authorization', `Bearer ${owner.token}`)
      ).body,
    );
    expect(tieRes.eligibleReturnCount).toBe(2);
    // Cumulative 0 -> 333 -> 666 => halfUp(666*1004/1000) = 669 (NOT naive 334 + 334 = 668)
    expect(tieRes.costs.knownReturnedCogsMinor).toBe(669);
    expect(tieRes.costs.netKnownCogsMinor).toBe(1004 - 669);
  });
});
