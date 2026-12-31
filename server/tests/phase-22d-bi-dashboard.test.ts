import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  dashboardCashierResponseSchema,
  dashboardFullResponseSchema,
  dashboardResponseSchema,
} from '@dukaaniq/contracts';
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
import { GoodsReceiptModel } from '../src/modules/purchases/goodsReceipt.model.js';
import { PurchaseInvoiceModel } from '../src/modules/purchases/purchaseInvoice.model.js';
import { PurchaseOrderModel } from '../src/modules/purchases/purchaseOrder.model.js';
import { SupplierLedgerEntryModel } from '../src/modules/purchases/supplierLedgerEntry.model.js';
import { SupplierModel } from '../src/modules/purchases/supplier.model.js';
import {
  buildMetricComparison,
  resolveDashboardPeriods,
} from '../src/modules/reports/dashboard.service.js';
import { getInventoryOverview } from '../src/modules/inventory/inventory.service.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import { AuditLogModel } from '../src/modules/staff/auditLog.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;
let seq = 200;

async function registerUser(name: string, email: string) {
  seq += 1;
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name,
      email,
      phone: `988800${String(seq).padStart(4, '0')}`,
      password: 'StrongPassword@123',
      acceptTerms: true,
    });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken as string,
    userId: res.body.user.id as string,
  };
}

async function createShop(ownerToken: string, name: string) {
  seq += 1;
  const res = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      name,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: '9876543210',
      address: '10 Station Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      taxConfig: 'GST_REGULAR',
      gstin: `27AABCU9603R1Z${String.fromCharCode(65 + (seq % 20))}`,
    });
  expect(res.status).toBe(201);
  return res.body.shop.id as string;
}

async function addMember(shopId: string, userId: string, role: 'MANAGER' | 'CASHIER') {
  await ShopMembershipModel.create({
    shopId: new mongoose.Types.ObjectId(shopId),
    userId: new mongoose.Types.ObjectId(userId),
    role,
    status: 'ACTIVE',
  });
}

async function seedProduct(params: {
  shopId: string;
  token: string;
  sku: string;
  name: string;
  purchasePriceMinor: number;
  sellingPriceMinor: number;
  openingStock: number;
  lowStockThreshold: number;
  gstPercent?: 0 | 5 | 12 | 18 | 28;
}) {
  const shopObjId = new mongoose.Types.ObjectId(params.shopId);
  let cat = await CategoryModel.findOne({ shopId: shopObjId, name: 'General' });
  if (!cat) {
    const catRes = await request(app)
      .post(`/api/v1/shops/${params.shopId}/inventory/categories`)
      .set('Authorization', `Bearer ${params.token}`)
      .send({ name: 'General' });
    expect(catRes.status).toBe(201);
    cat = await CategoryModel.findById(catRes.body.category.id);
  }
  const unitsRes = await request(app)
    .get(`/api/v1/shops/${params.shopId}/inventory/units`)
    .set('Authorization', `Bearer ${params.token}`);
  expect(unitsRes.status).toBe(200);
  const unitList = (unitsRes.body.units ?? unitsRes.body.items ?? unitsRes.body) as Array<{
    id: string;
    allowFractional: boolean;
  }>;
  const unit = unitList.find((u) => !u.allowFractional);
  expect(unit).toBeDefined();

  const res = await request(app)
    .post(`/api/v1/shops/${params.shopId}/inventory/products`)
    .set('Authorization', `Bearer ${params.token}`)
    .send({
      name: params.name,
      sku: params.sku,
      categoryId: cat!._id.toString(),
      unitId: unit!.id,
      mrpMinor: Math.max(params.sellingPriceMinor, params.purchasePriceMinor) + 1000,
      sellingPriceMinor: params.sellingPriceMinor,
      purchasePriceMinor: params.purchasePriceMinor,
      gstPercent: params.gstPercent ?? 18,
      taxInclusive: true,
      openingStock: params.openingStock,
      minStockThreshold: params.lowStockThreshold,
    });
  expect(res.status).toBe(201);
  return res.body.product.id as string;
}

describe('Phase 22D — Real Business Intelligence Backend', () => {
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
      SupplierModel.init(),
      PurchaseOrderModel.init(),
      GoodsReceiptModel.init(),
      PurchaseInvoiceModel.init(),
      SupplierLedgerEntryModel.init(),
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
      SupplierModel.collection.deleteMany({}),
      PurchaseOrderModel.collection.deleteMany({}),
      GoodsReceiptModel.collection.deleteMany({}),
      PurchaseInvoiceModel.collection.deleteMany({}),
      SupplierLedgerEntryModel.collection.deleteMany({}),
      AuditLogModel.collection.deleteMany({}),
    ]);
  });

  it('resolves all IST presets, thisMonth elapsed-day capping, custom periods, and zero-previous-period comparisons accurately', () => {
    const fixedNow = new Date('2026-03-31T10:00:00.000+05:30'); // Mar 31 IST (Feb 2026 has 28 days)

    const today = resolveDashboardPeriods({ preset: 'today' }, fixedNow);
    expect([today.current.dto.fromDate, today.current.dto.toDate]).toEqual([
      '2026-03-31',
      '2026-03-31',
    ]);
    expect([today.previous.dto.fromDate, today.previous.dto.toDate]).toEqual([
      '2026-03-30',
      '2026-03-30',
    ]);

    const yesterday = resolveDashboardPeriods({ preset: 'yesterday' }, fixedNow);
    expect([yesterday.current.dto.fromDate, yesterday.previous.dto.fromDate]).toEqual([
      '2026-03-30',
      '2026-03-29',
    ]);

    const last7 = resolveDashboardPeriods({ preset: 'last7' }, fixedNow);
    expect([last7.current.dto.fromDate, last7.current.dto.toDate]).toEqual([
      '2026-03-25',
      '2026-03-31',
    ]);
    expect([last7.previous.dto.fromDate, last7.previous.dto.toDate]).toEqual([
      '2026-03-18',
      '2026-03-24',
    ]);

    const last30 = resolveDashboardPeriods({ preset: 'last30' }, fixedNow);
    expect([last30.current.dto.fromDate, last30.current.dto.toDate]).toEqual([
      '2026-03-02',
      '2026-03-31',
    ]);
    expect([last30.previous.dto.fromDate, last30.previous.dto.toDate]).toEqual([
      '2026-01-31',
      '2026-03-01',
    ]);

    // thisMonth caps Mar 31 -> Feb 28 cleanly
    const thisMonth = resolveDashboardPeriods({ preset: 'thisMonth' }, fixedNow);
    expect([thisMonth.current.dto.fromDate, thisMonth.current.dto.toDate]).toEqual([
      '2026-03-01',
      '2026-03-31',
    ]);
    expect([thisMonth.previous.dto.fromDate, thisMonth.previous.dto.toDate]).toEqual([
      '2026-02-01',
      '2026-02-28',
    ]);

    const prevMonth = resolveDashboardPeriods({ preset: 'previousMonth' }, fixedNow);
    expect([prevMonth.current.dto.fromDate, prevMonth.current.dto.toDate]).toEqual([
      '2026-02-01',
      '2026-02-28',
    ]);
    expect([prevMonth.previous.dto.fromDate, prevMonth.previous.dto.toDate]).toEqual([
      '2026-01-01',
      '2026-01-31',
    ]);

    const custom = resolveDashboardPeriods(
      { preset: 'custom', fromDate: '2026-12-10', toDate: '2026-12-12' },
      fixedNow,
    );
    expect([custom.previous.dto.fromDate, custom.previous.dto.toDate]).toEqual([
      '2026-12-07',
      '2026-12-09',
    ]);

    // Zero previous value MUST return null percentDiff (never Infinity)
    expect(buildMetricComparison(5000n, 0n)).toEqual({
      current: 5000,
      previous: 0,
      absoluteDiff: 5000,
      percentDiff: null,
    });
    expect(buildMetricComparison(15000n, 10000n)).toEqual({
      current: 15000,
      previous: 10000,
      absoluteDiff: 5000,
      percentDiff: 50,
    });
    expect(buildMetricComparison(7500n, 10000n)).toEqual({
      current: 7500,
      previous: 10000,
      absoluteDiff: -2500,
      percentDiff: -25,
    });
  });

  it('handles empty shop, RBAC (Owner/Manager FULL vs Cashier restricted zero-leak JSON), cross-tenant, suspended shop, and invalid ranges', async () => {
    const owner = await registerUser('Owner BI', 'ownerbi@dukaan.in');
    const manager = await registerUser('Manager BI', 'managerbi@dukaan.in');
    const cashier = await registerUser('Cashier BI', 'cashierbi@dukaan.in');
    const ownerB = await registerUser('Owner B', 'ownerb@dukaan.in');

    const shopA = await createShop(owner.token, 'BI Shop A');
    const shopB = await createShop(ownerB.token, 'BI Shop B');
    await addMember(shopA, manager.userId, 'MANAGER');
    await addMember(shopA, cashier.userId, 'CASHIER');

    // Empty shop FULL response
    const ownerRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/dashboard?preset=last7`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(ownerRes.status).toBe(200);
    const full = dashboardFullResponseSchema.parse(ownerRes.body);
    expect(full.accessTier).toBe('FULL');
    expect(full.sales.completedSalesCount).toBe(0);
    expect(full.sales.averageTransactionMinor).toBeNull();
    expect(full.sales.previousPeriodComparison.grossSalesMinor.percentDiff).toBeNull();
    expect(full.profitability.knownGrossMarginPercent).toBeNull();
    expect(full.profitability.costCoveragePercent).toBeNull();
    expect(full.inventory.valuationLabel).toBe('Current Product Purchase-Price Valuation');
    expect(full.expiryHints.label).toBe(
      'Recorded GRN expiry hints (not verified shelf-stock expiry)',
    );
    expect(full.expiryHints.expiredHintCount).toBe(0);
    expect(full.expiryHints.expiringSoonHintCount).toBe(0);
    expect(full.sales.dailyTrend).toHaveLength(7);
    expect(full.alerts).toEqual([]);

    // Manager receives FULL response
    const mgrRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/dashboard?preset=last7`)
      .set('Authorization', `Bearer ${manager.token}`);
    expect(mgrRes.status).toBe(200);
    expect(dashboardResponseSchema.parse(mgrRes.body).accessTier).toBe('FULL');

    // Cashier receives strictly CASHIER_LIMITED response with ZERO sensitive fields
    const cashierRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/dashboard?preset=last7`)
      .set('Authorization', `Bearer ${cashier.token}`);
    expect(cashierRes.status).toBe(200);
    const limited = dashboardCashierResponseSchema.parse(cashierRes.body);
    expect(limited.accessTier).toBe('CASHIER_LIMITED');
    const serialized = JSON.stringify(cashierRes.body).toLowerCase();
    for (const forbidden of [
      'profitability',
      'cogs',
      'margin',
      'costcoverage',
      'purchaseprice',
      'wholesale',
      'purchases',
      'supplier',
      'customers',
      'khata',
      'receivable',
      'staff',
      'expiryhints',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    // Cross-tenant denied
    const crossRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/dashboard`)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(crossRes.status).toBe(403);
    expect(crossRes.body.error?.code).toBe('MEMBERSHIP_REQUIRED');

    // Suspended shop denied
    await ShopModel.updateOne({ _id: shopB }, { $set: { status: 'SUSPENDED' } });
    const suspRes = await request(app)
      .get(`/api/v1/shops/${shopB}/reports/dashboard`)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(suspRes.status).toBe(403);
    expect(suspRes.body.error?.code).toBe('SHOP_SUSPENDED');

    // Invalid preset & invalid range rejected
    const badPreset = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/dashboard?preset=forever`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(badPreset.status).toBe(400);

    const badRange = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/dashboard?fromDate=2025-01-01&toDate=2026-12-31`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(badRange.status).toBe(400);
  });

  it('aggregates reused Sales, COGS, Inventory, Purchases, Customers/Khata, Staff, GRN expiry hints, comparisons, split/pending/credit payments, and large BigInt valuations', async () => {
    const owner = await registerUser('Owner Full', 'ownerfull@dukaan.in');
    const cashier = await registerUser('Cashier Full', 'cashierfull@dukaan.in');
    const shopId = await createShop(owner.token, 'Full BI Kirana');
    const shopObjId = new mongoose.Types.ObjectId(shopId);
    await addMember(shopId, cashier.userId, 'CASHIER');

    // Products: normal (low stock), out-of-stock, healthy high-value
    const pLow = await seedProduct({
      shopId,
      token: owner.token,
      sku: 'LOW1',
      name: 'Low Stock Oil',
      purchasePriceMinor: 8000,
      sellingPriceMinor: 11800,
      openingStock: 3,
      lowStockThreshold: 5,
    });
    await seedProduct({
      shopId,
      token: owner.token,
      sku: 'OOS1',
      name: 'Zero Stock Sugar',
      purchasePriceMinor: 4000,
      sellingPriceMinor: 5000,
      openingStock: 0,
      lowStockThreshold: 2,
    });

    // Enable credit policy & create customer with overdue receivable
    await request(app)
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
    const custRes = await request(app)
      .post(`/api/v1/shops/${shopId}/customers`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('Idempotency-Key', 'bi-cust-1')
      .send({ name: 'Suresh', phone: '9876543211', creditEnabled: true, creditLimitMinor: 100000 });
    expect(custRes.status).toBe(201);
    const customerId = custRes.body.customer.id as string;

    const todayIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const shift = (d: string, delta: number) => {
      const [y, m, day] = d.split('-').map(Number);
      return new Date(Date.UTC(y!, m! - 1, day! + delta)).toISOString().slice(0, 10);
    };
    const overdueDate = shift(todayIst, -40);

    // Cashier completes split sale: qty 2 (₹236 = ₹200 taxable + ₹36 GST, COGS ₹160) -> ₹100 CASH + ₹136 CREDIT
    const saleRes = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/checkout`)
      .set('Authorization', `Bearer ${cashier.token}`)
      .send({
        items: [{ productId: pLow, quantity: 2, unitPriceMinor: 11800 }],
        customer: { id: customerId, name: 'Suresh', phone: '9876543211', state: 'Maharashtra' },
        tenders: [
          { method: 'CASH', amountMinor: 10000 },
          { method: 'CREDIT', amountMinor: 13600 },
        ],
        idempotencyKey: 'bi-sale-cashier',
      });
    expect(saleRes.status).toBe(201);
    const saleId = saleRes.body.sale.id as string;
    const saleLineId = saleRes.body.sale.items[0].lineId as string;

    // Seed an overdue receivable (due 40 days ago) after checkout so overdue BLOCK policy doesn't reject sale
    await CustomerReceivableModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      customerId: new mongoose.Types.ObjectId(customerId),
      receivableNumber: 'REC-BI-1',
      sourceType: 'MANUAL_UDHAAR',
      sourceId: new mongoose.Types.ObjectId(),
      principalMinor: 25000,
      paidMinor: 0,
      returnedMinor: 0,
      adjustedDownMinor: 0,
      outstandingMinor: 25000,
      issueDate: shift(todayIst, -55),
      dueDate: overdueDate,
      status: 'OPEN',
      createdAt: new Date(),
    });

    // Record a pending payment so pendingMinor != collectedMinor
    await PaymentModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      saleId: new mongoose.Types.ObjectId(saleId),
      invoiceNumber: saleRes.body.sale.invoiceNumber,
      method: 'UPI',
      verificationSource: 'MANUAL_ENTRY',
      status: 'PENDING',
      amountMinor: 5000,
      changeDueMinor: 0,
      refundedAmountMinor: 0,
      recordedByUserId: new mongoose.Types.ObjectId(cashier.userId),
      paidAt: new Date(),
    });

    // Partial return of 1 unit (₹118 = ₹100 taxable + ₹18 GST, COGS ₹80)
    const retRes = await request(app)
      .post(`/api/v1/shops/${shopId}/pos/sales/${saleId}/returns`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        items: [{ saleLineId, quantity: 1, restockable: true, condition: 'SELLABLE' }],
        reasonCode: 'CUSTOMER_RETURN',
        idempotencyKey: 'bi-ret-1',
      });
    expect(retRes.status).toBe(201);

    // Seed a previous-period completed sale (8 days ago) for comparison
    const prevDate = new Date(`${shift(todayIst, -8)}T12:00:00.000+05:30`);
    await SaleModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      saleNumber: 'SAL-PREV-1',
      invoiceId: new mongoose.Types.ObjectId(),
      invoiceNumber: 'INV-PREV-1',
      cashierUserId: new mongoose.Types.ObjectId(owner.userId),
      customerId: null,
      customerSnapshot: { name: 'Walk-in', phone: null, state: 'Maharashtra', gstin: null },
      gstMode: 'INCLUSIVE',
      taxConfigSnapshot: 'GST_REGULAR',
      placeOfSupplyState: 'Maharashtra',
      items: [
        {
          lineId: new mongoose.Types.ObjectId(),
          productId: new mongoose.Types.ObjectId(pLow),
          variantId: null,
          name: 'Prev Oil',
          sku: 'LOW1',
          unitCode: 'PC',
          qtyMilli: 1000,
          returnedQtyMilli: 0,
          unitPriceMinor: 11800,
          // Missing cost -> tests unknown cost in previous period without contaminating current!
          mrpMinor: 11800,
          gstPercent: 18,
          taxInclusive: true,
          lineGrossMinor: 11800,
          lineDiscountMinor: 0,
          allocatedBillDiscountMinor: 0,
          taxableMinor: 10000,
          cgstMinor: 900,
          sgstMinor: 900,
          igstMinor: 0,
          lineTotalMinor: 11800,
        },
      ],
      subtotalMinor: 11800,
      totalDiscountMinor: 0,
      totalTaxableMinor: 10000,
      totalCgstMinor: 900,
      totalSgstMinor: 900,
      totalIgstMinor: 0,
      totalTaxMinor: 1800,
      roundOffMinor: 0,
      grandTotalMinor: 11800,
      paymentSummary: 'CASH',
      paymentStatus: 'PAID',
      status: 'COMPLETED',
      idempotencyKey: 'bi-prev-1',
      requestHash: 'bi-ph1',
      completedAt: prevDate,
    });

    // Seed supplier invoice & GRN expiry hint (1 expired, 1 expiring soon in 10 days)
    const supplierId = new mongoose.Types.ObjectId();
    await SupplierModel.collection.insertOne({
      _id: supplierId,
      shopId: shopObjId,
      supplierCode: 'SUP-1',
      businessName: 'Bharat Distributors',
      phone: '9876540000',
      state: 'Maharashtra',
      status: 'ACTIVE',
      paymentTerms: 'NET_15',
    });
    await PurchaseInvoiceModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      internalRef: 'PI-BI-1',
      financialYear: '2627',
      supplierInvoiceNo: 'SUPINV-1',
      normalizedSupplierInvoiceNo: 'SUPINV-1',
      supplierId,
      supplierSnapshot: {
        supplierId,
        businessName: 'Bharat Distributors',
        gstin: null,
        state: 'Maharashtra',
        phone: '9876540000',
      },
      invoiceDate: todayIst,
      dueDate: todayIst,
      isInterState: false,
      matchStatus: 'DIRECT_BILL',
      status: 'POSTED',
      paymentStatus: 'UNPAID',
      items: [],
      subtotalMinor: 50000,
      totalDiscountMinor: 0,
      totalTaxableMinor: 50000,
      totalCgstMinor: 0,
      totalSgstMinor: 0,
      totalIgstMinor: 0,
      totalTaxMinor: 0,
      roundOffMinor: 0,
      grandTotalMinor: 50000,
      paidMinor: 0,
      creditedMinor: 0,
      outstandingMinor: 50000,
    });
    await SupplierLedgerEntryModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      supplierId,
      entryType: 'INVOICE_POSTED',
      direction: 'CREDIT',
      sourceDocType: 'PURCHASE_INVOICE',
      sourceDocId: new mongoose.Types.ObjectId(),
      entryDate: todayIst,
      amountMinor: 50000,
      signedAmountMinor: 50000,
      createdAt: new Date(),
    });
    await GoodsReceiptModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopObjId,
      grnNumber: 'GRN-EXP-1',
      financialYear: '2627',
      poId: null,
      supplierId,
      supplierSnapshot: {
        supplierId,
        businessName: 'Bharat Distributors',
        gstin: null,
        state: 'Maharashtra',
        phone: '9876540000',
      },
      receivedDate: todayIst,
      deliveryMode: 'DIRECT',
      items: [
        {
          lineIndex: 0,
          productId: new mongoose.Types.ObjectId(pLow),
          productName: 'Low Stock Oil',
          sku: 'LOW1',
          unitCode: 'PC',
          receivedQtyMilli: 1000,
          acceptedQtyMilli: 1000,
          damagedRejectedQtyMilli: 0,
          missingQtyMilli: 0,
          excessQtyMilli: 0,
          allowExcessOverride: false,
          unitCostMinor: 8000,
          gstPercent: 18,
          taxInclusive: true,
          batchNo: 'B-OLD',
          expiryDate: shift(todayIst, -3),
        },
        {
          lineIndex: 1,
          productId: new mongoose.Types.ObjectId(pLow),
          productName: 'Low Stock Oil',
          sku: 'LOW1',
          unitCode: 'PC',
          receivedQtyMilli: 1000,
          acceptedQtyMilli: 1000,
          damagedRejectedQtyMilli: 0,
          missingQtyMilli: 0,
          excessQtyMilli: 0,
          allowExcessOverride: false,
          unitCostMinor: 8000,
          gstPercent: 18,
          taxInclusive: true,
          batchNo: 'B-SOON',
          expiryDate: shift(todayIst, 10),
        },
      ],
      totalAcceptedQtyMilli: 2000,
      totalDamagedQtyMilli: 0,
      totalAcceptedValueMinor: 16000,
      updateProductPurchasePrice: false,
      idempotencyKey: 'grn-exp-1',
      requestHash: 'grn-h1',
      receivedBy: new mongoose.Types.ObjectId(owner.userId),
      createdAt: new Date(),
    });

    // Verify Owner FULL response
    const dashRes = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/dashboard?preset=last7`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(dashRes.status).toBe(200);
    const full = dashboardFullResponseSchema.parse(dashRes.body);

    // Sales: 2 units gross ₹236 - 1 returned ₹118 = net ₹118
    expect(full.sales.grossSalesMinor).toBe(23600);
    expect(full.sales.returnedSalesMinor).toBe(11800);
    expect(full.sales.netSalesMinor).toBe(11800);
    expect(full.sales.completedSalesCount).toBe(1);
    expect(full.sales.collectedMinor).toBe(10000); // CASH only (CREDIT & PENDING excluded!)
    expect(full.sales.creditMinor).toBe(13600);
    expect(full.sales.pendingMinor).toBe(5000);
    // Comparison: current gross ₹236 vs prev ₹118 => +100%
    expect(full.sales.previousPeriodComparison.grossSalesMinor).toEqual({
      current: 23600,
      previous: 11800,
      absoluteDiff: 11800,
      percentDiff: 100,
    });

    // Profitability (reused from 22C): net taxable ₹100 - net COGS ₹80 = profit ₹20 (20%)
    expect(full.profitability.netTaxableRevenueMinor).toBe(10000);
    expect(full.profitability.netKnownCogsMinor).toBe(8000);
    expect(full.profitability.knownGrossProfitMinor).toBe(2000);
    expect(full.profitability.knownGrossMarginPercent).toBe(20);
    expect(full.profitability.costCoveragePercent).toBe(100);
    expect(full.profitability.hasUnknownCosts).toBe(false);

    // Inventory: 1 low stock (2 left after net 1 sold <= 5), 1 out of stock
    expect(full.inventory.lowStockCount).toBe(1);
    expect(full.inventory.outOfStockCount).toBe(1);
    expect(full.inventory.valuationLabel).toBe('Current Product Purchase-Price Valuation');
    expect(full.inventory.totalCostValueMinor).toBe(16000); // 2 * 8000

    // GRN Expiry hints honestly labelled
    expect(full.expiryHints.expiredHintCount).toBe(1);
    expect(full.expiryHints.expiringSoonHintCount).toBe(1);
    expect(full.expiryHints.hints).toHaveLength(2);

    // Purchases & supplier liabilities
    expect(full.purchases.periodPurchasesMinor).toBe(50000);
    expect(full.purchases.outstandingDuesMinor).toBe(50000);

    // Customers & Khata (reused from 19C.7)
    expect(full.customers.totalCustomers).toBe(1);
    expect(full.customers.newCustomersInPeriod).toBe(1);
    expect(full.customers.grossOutstandingReceivablesMinor).toBeGreaterThanOrEqual(25000);
    expect(full.customers.overdueReceivablesMinor).toBe(25000);

    // Staff preview present for Owner
    expect(full.staff.activeActorsCount).toBeGreaterThanOrEqual(1);

    // Alerts include all active operational conditions
    const alertCodes = full.alerts.map((a) => a.code);
    expect(alertCodes).toContain('OUT_OF_STOCK');
    expect(alertCodes).toContain('LOW_STOCK');
    expect(alertCodes).toContain('GRN_EXPIRY_HINT');
    expect(alertCodes).toContain('OVERDUE_RECEIVABLES');

    // Verify Cashier ONLY sees own sales & stock counts (no profit/cost/GRN/Khata/purchases/staff)
    const cashRes = await request(app)
      .get(`/api/v1/shops/${shopId}/reports/dashboard?preset=last7`)
      .set('Authorization', `Bearer ${cashier.token}`);
    expect(cashRes.status).toBe(200);
    const cashDash = dashboardCashierResponseSchema.parse(cashRes.body);
    expect(cashDash.ownSales.completedSalesCount).toBe(1);
    expect(cashDash.ownSales.grossSalesMinor).toBe(23600);
    expect(cashDash.ownSales.collectedMinor).toBe(10000);
    expect(cashDash.ownSales.creditMinor).toBe(13600);
    expect(cashDash.ownSales.pendingMinor).toBe(5000);
    expect(cashDash.inventoryStatus.lowStockCount).toBe(1);
    expect(cashDash.inventoryStatus.outOfStockCount).toBe(1);
    expect(cashDash.alerts.map((a) => a.code).sort()).toEqual(['LOW_STOCK', 'OUT_OF_STOCK']);

    // Verify BigInt exact inventory valuation on large purchasePrice * qtyMilli (beyond float comfort)
    const bigInvProd = await ProductModel.findById(pLow).lean();
    await ProductModel.collection.updateOne(
      { _id: bigInvProd!._id },
      { $set: { purchasePriceMinor: 900_000_000_001 } },
    );
    await InventoryBalanceModel.collection.updateOne(
      { shopId: shopObjId, productId: bigInvProd!._id, variantId: null },
      { $set: { quantityMilli: 1500 } }, // 1.500 * 900000000001 = 1350000000001.5 -> half-up 1350000000002
    );
    const bigInv = await getInventoryOverview(shopId);
    expect(bigInv.totalCostValueMinor).toBe(1_350_000_000_002);
  });

  it('computes exact uncapped overdue supplier count (>10), matches active product semantics across tiers, enforces forged-userId Cashier isolation, and excludes null GRN expiry dates', async () => {
    const owner = await registerUser('Owner Corr', 'ownercorr@dukaan.in');
    const cashier1 = await registerUser('Cashier One', 'cash1corr@dukaan.in');
    const cashier2 = await registerUser('Cashier Two', 'cash2corr@dukaan.in');
    const ownerB = await registerUser('Owner B Corr', 'ownerbcorr@dukaan.in');

    const shopA = await createShop(owner.token, 'Correction Shop A');
    const shopB = await createShop(ownerB.token, 'Correction Shop B');
    const shopAId = new mongoose.Types.ObjectId(shopA);
    const shopBId = new mongoose.Types.ObjectId(shopB);

    await addMember(shopA, cashier1.userId, 'CASHIER');
    await addMember(shopA, cashier2.userId, 'CASHIER');
    await addMember(shopB, cashier1.userId, 'CASHIER');

    // --- Correction A: >10 open supplier invoices ---
    const todayIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const shift = (d: string, delta: number) => {
      const [y, m, day] = d.split('-').map(Number);
      return new Date(Date.UTC(y!, m! - 1, day! + delta)).toISOString().slice(0, 10);
    };
    const supA = new mongoose.Types.ObjectId();
    const supB = new mongoose.Types.ObjectId();

    const makePurchaseInv = (params: {
      shopId: mongoose.Types.ObjectId;
      supplierId: mongoose.Types.ObjectId;
      ref: string;
      invoiceDate: string;
      dueDate: string;
      status?: string;
      outstandingMinor?: number;
      paidMinor?: number;
    }) => {
      const out = params.outstandingMinor ?? 10000;
      const paid = params.paidMinor ?? 0;
      return {
        _id: new mongoose.Types.ObjectId(),
        shopId: params.shopId,
        internalRef: params.ref,
        financialYear: '2627',
        supplierInvoiceNo: params.ref,
        normalizedSupplierInvoiceNo: params.ref.toUpperCase(),
        supplierId: params.supplierId,
        supplierSnapshot: {
          supplierId: params.supplierId,
          businessName: 'Test Supplier',
          gstin: null,
          state: 'Maharashtra',
          phone: '9876540000',
        },
        invoiceDate: params.invoiceDate,
        dueDate: params.dueDate,
        isInterState: false,
        matchStatus: 'DIRECT_BILL',
        status: params.status ?? 'POSTED',
        paymentStatus: out === 0 ? 'PAID' : 'UNPAID',
        items: [],
        subtotalMinor: out + paid,
        totalDiscountMinor: 0,
        totalTaxableMinor: out + paid,
        totalCgstMinor: 0,
        totalSgstMinor: 0,
        totalIgstMinor: 0,
        totalTaxMinor: 0,
        roundOffMinor: 0,
        grandTotalMinor: out + paid,
        paidMinor: paid,
        creditedMinor: 0,
        outstandingMinor: out,
        idempotencyKey: `idem-${params.ref}`,
        requestHash: `hash-${params.ref}`,
      };
    };

    const invDocs = [];
    // 12 overdue POSTED open invoices (including exact boundary: yesterday)
    for (let i = 1; i <= 12; i += 1) {
      invDocs.push(
        makePurchaseInv({
          shopId: shopAId,
          supplierId: supA,
          ref: `PI-OD-${i}`,
          invoiceDate: shift(todayIst, -(30 + i)),
          dueDate: shift(todayIst, -i),
        }),
      );
    }
    // 2 non-overdue POSTED open invoices (due today = NOT overdue boundary, due tomorrow)
    invDocs.push(
      makePurchaseInv({
        shopId: shopAId,
        supplierId: supA,
        ref: 'PI-TODAY',
        invoiceDate: shift(todayIst, -10),
        dueDate: todayIst,
      }),
    );
    invDocs.push(
      makePurchaseInv({
        shopId: shopAId,
        supplierId: supA,
        ref: 'PI-TOMORROW',
        invoiceDate: shift(todayIst, -10),
        dueDate: shift(todayIst, 1),
      }),
    );
    // Ineligible Shop A invoices: VOIDED overdue + PAID (outstandingMinor 0) overdue
    invDocs.push(
      makePurchaseInv({
        shopId: shopAId,
        supplierId: supA,
        ref: 'PI-VOID-OD',
        invoiceDate: shift(todayIst, -30),
        dueDate: shift(todayIst, -5),
        status: 'VOIDED',
      }),
    );
    invDocs.push(
      makePurchaseInv({
        shopId: shopAId,
        supplierId: supA,
        ref: 'PI-PAID-OD',
        invoiceDate: shift(todayIst, -30),
        dueDate: shift(todayIst, -5),
        outstandingMinor: 0,
        paidMinor: 10000,
      }),
    );
    // Overdue Shop B invoice (cross-tenant — must be excluded from Shop A!)
    invDocs.push(
      makePurchaseInv({
        shopId: shopBId,
        supplierId: supB,
        ref: 'PI-SHOPB-OD',
        invoiceDate: shift(todayIst, -30),
        dueDate: shift(todayIst, -5),
      }),
    );
    await PurchaseInvoiceModel.collection.insertMany(invDocs);

    // --- Correction B: active, inactive, and archived products ---
    const pActive = await seedProduct({
      shopId: shopA,
      token: owner.token,
      sku: 'ACT1',
      name: 'Active Item',
      purchasePriceMinor: 5000,
      sellingPriceMinor: 7000,
      openingStock: 10,
      lowStockThreshold: 2,
    });
    const pInactive = await seedProduct({
      shopId: shopA,
      token: owner.token,
      sku: 'INA1',
      name: 'Inactive Item',
      purchasePriceMinor: 5000,
      sellingPriceMinor: 7000,
      openingStock: 10,
      lowStockThreshold: 2,
    });
    const pArchived = await seedProduct({
      shopId: shopA,
      token: owner.token,
      sku: 'ARC1',
      name: 'Archived Item',
      purchasePriceMinor: 5000,
      sellingPriceMinor: 7000,
      openingStock: 10,
      lowStockThreshold: 2,
    });
    await ProductModel.updateOne({ _id: pInactive }, { $set: { isActive: false } });
    await ProductModel.updateOne(
      { _id: pArchived },
      { $set: { isArchived: true, isActive: false } },
    );

    // Upstream getInventoryOverview.totalProducts stays unchanged (non-archived = 2)
    expect((await getInventoryOverview(shopA)).totalProducts).toBe(2);

    // --- GRN expiry hints: 1 null expiryDate (no alert) + 1 expired line ---
    await GoodsReceiptModel.collection.insertOne({
      _id: new mongoose.Types.ObjectId(),
      shopId: shopAId,
      grnNumber: 'GRN-MIX-1',
      financialYear: '2627',
      poId: null,
      supplierId: supA,
      supplierSnapshot: {
        supplierId: supA,
        businessName: 'Test Supplier',
        gstin: null,
        state: 'Maharashtra',
        phone: '9876540000',
      },
      receivedDate: todayIst,
      deliveryMode: 'DIRECT',
      items: [
        {
          lineIndex: 0,
          productId: new mongoose.Types.ObjectId(pActive),
          productName: 'Active Item',
          sku: 'ACT1',
          unitCode: 'PC',
          receivedQtyMilli: 1000,
          acceptedQtyMilli: 1000,
          damagedRejectedQtyMilli: 0,
          missingQtyMilli: 0,
          excessQtyMilli: 0,
          allowExcessOverride: false,
          unitCostMinor: 5000,
          gstPercent: 18,
          taxInclusive: true,
          batchNo: null,
          expiryDate: null,
        },
        {
          lineIndex: 1,
          productId: new mongoose.Types.ObjectId(pActive),
          productName: 'Active Item',
          sku: 'ACT1',
          unitCode: 'PC',
          receivedQtyMilli: 1000,
          acceptedQtyMilli: 1000,
          damagedRejectedQtyMilli: 0,
          missingQtyMilli: 0,
          excessQtyMilli: 0,
          allowExcessOverride: false,
          unitCostMinor: 5000,
          gstPercent: 18,
          taxInclusive: true,
          batchNo: 'EXP-1',
          expiryDate: shift(todayIst, -1),
        },
      ],
      totalAcceptedQtyMilli: 2000,
      totalDamagedQtyMilli: 0,
      totalAcceptedValueMinor: 10000,
      updateProductPurchasePrice: false,
      idempotencyKey: 'grn-mix-1',
      requestHash: 'grn-mh1',
      receivedBy: new mongoose.Types.ObjectId(owner.userId),
      createdAt: new Date(),
    });

    // --- Security: Cashier 1, Cashier 2 (same shop), Cashier 1 in Shop B ---
    const pShopB = await seedProduct({
      shopId: shopB,
      token: ownerB.token,
      sku: 'BACT1',
      name: 'Shop B Active',
      purchasePriceMinor: 5000,
      sellingPriceMinor: 10000,
      openingStock: 10,
      lowStockThreshold: 2,
    });
    const c1ShopA = await request(app)
      .post(`/api/v1/shops/${shopA}/pos/checkout`)
      .set('Authorization', `Bearer ${cashier1.token}`)
      .send({
        items: [{ productId: pActive, quantity: 1 }],
        tenders: [{ method: 'CASH', amountMinor: 7000 }],
        idempotencyKey: 'c1-shopa',
      });
    expect(c1ShopA.status).toBe(201);

    const c2ShopA = await request(app)
      .post(`/api/v1/shops/${shopA}/pos/checkout`)
      .set('Authorization', `Bearer ${cashier2.token}`)
      .send({
        items: [{ productId: pActive, quantity: 2 }],
        tenders: [{ method: 'CASH', amountMinor: 14000 }],
        idempotencyKey: 'c2-shopa',
      });
    expect(c2ShopA.status).toBe(201);

    const c1ShopB = await request(app)
      .post(`/api/v1/shops/${shopB}/pos/checkout`)
      .set('Authorization', `Bearer ${cashier1.token}`)
      .send({
        items: [{ productId: pShopB, quantity: 3 }],
        tenders: [{ method: 'CASH', amountMinor: 30000 }],
        idempotencyKey: 'c1-shopb',
      });
    expect(c1ShopB.status).toBe(201);

    // Owner FULL response checks
    const fullRes = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/dashboard?preset=last7`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(fullRes.status).toBe(200);
    const full = dashboardFullResponseSchema.parse(fullRes.body);
    expect(full.purchases.overdueInvoiceCount).toBe(12); // exact uncapped count (not 10!)
    expect(full.alerts.find((a) => a.code === 'OVERDUE_SUPPLIER_INVOICES')?.count).toBe(12);
    expect(full.inventory.totalActiveProducts).toBe(1); // matches CASHIER_LIMITED!
    expect(full.expiryHints.expiredHintCount).toBe(1);
    expect(full.expiryHints.expiringSoonHintCount).toBe(0);
    expect(full.expiryHints.hints).toHaveLength(1);
    expect(full.expiryHints.label).toBe(
      'Recorded GRN expiry hints (not verified shelf-stock expiry)',
    );

    // Cashier 1 passes forged userId/cashierUserId params -> MUST ignore and return only own Shop A sale!
    const forgedCashRes = await request(app)
      .get(
        `/api/v1/shops/${shopA}/reports/dashboard?preset=last7&userId=${cashier2.userId}&cashierUserId=${cashier2.userId}`,
      )
      .set('Authorization', `Bearer ${cashier1.token}`);
    expect(forgedCashRes.status).toBe(200);
    const cashDash = dashboardCashierResponseSchema.parse(forgedCashRes.body);
    expect(cashDash.inventoryStatus.totalActiveProducts).toBe(1);
    expect(cashDash.ownSales.completedSalesCount).toBe(1);
    expect(cashDash.ownSales.grossSalesMinor).toBe(7000);
    expect(cashDash.ownSales.collectedMinor).toBe(7000);

    // Cashier MUST remain denied on restricted reporting endpoints
    const denyCogs = await request(app)
      .get(`/api/v1/shops/${shopA}/reports/cogs-summary`)
      .set('Authorization', `Bearer ${cashier1.token}`);
    expect(denyCogs.status).toBe(403);
    const denyAcc = await request(app)
      .get(`/api/v1/shops/${shopA}/staff/accountability/summary`)
      .set('Authorization', `Bearer ${cashier1.token}`);
    expect(denyAcc.status).toBe(403);
    const denyPurch = await request(app)
      .get(`/api/v1/shops/${shopA}/purchases/overview`)
      .set('Authorization', `Bearer ${cashier1.token}`);
    expect(denyPurch.status).toBe(403);
  });
});
