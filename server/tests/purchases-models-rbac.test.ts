import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ProductModel } from '../src/modules/inventory/product.model.js';
import { InvoiceCounterModel } from '../src/modules/pos/invoiceCounter.model.js';
import { ROLE_PERMISSIONS, roleHasPermission } from '../src/modules/rbac/permissions.js';
import {
  calculateInvoiceAgingMetrics,
  deriveInvoiceDueDate,
} from '../src/modules/purchases/calculations.js';
import { GoodsReceiptModel } from '../src/modules/purchases/goodsReceipt.model.js';
import {
  assertSameShopDocument,
  assertSupplierAndProductsOwnedByShop,
  findDuplicateSupplierPhoneMatches,
} from '../src/modules/purchases/integrity.js';
import { ProcurementCounterModel } from '../src/modules/purchases/procurementCounter.model.js';
import { PurchaseInvoiceModel } from '../src/modules/purchases/purchaseInvoice.model.js';
import { PurchaseOrderModel } from '../src/modules/purchases/purchaseOrder.model.js';
import { PurchaseReturnModel } from '../src/modules/purchases/purchaseReturn.model.js';
import { SupplierModel } from '../src/modules/purchases/supplier.model.js';
import { SupplierLedgerEntryModel } from '../src/modules/purchases/supplierLedgerEntry.model.js';
import { SupplierPaymentModel } from '../src/modules/purchases/supplierPayment.model.js';

let replSet: MongoMemoryReplSet;

const oid = () => new mongoose.Types.ObjectId();

function makeSnapshot(supplierId: mongoose.Types.ObjectId) {
  return {
    supplierId,
    businessName: 'Mahalakshmi Distributors',
    gstin: '27AABCM4512F1Z5',
    state: 'Maharashtra',
    phone: '9822044112',
  };
}

function makePoLine(productId: mongoose.Types.ObjectId) {
  return {
    lineIndex: 0,
    productId,
    productName: 'Aashirvaad Atta 5kg',
    sku: 'ATTA-5KG',
    unitCode: 'pkt',
    hsnCode: '1101',
    orderedQtyMilli: 10_000,
    unitCostMinor: 21_800,
    gstPercent: 5,
    taxInclusive: false,
    lineGrossMinor: 218_000,
    lineNetMinor: 218_000,
    taxableMinor: 218_000,
    cgstMinor: 5_450,
    sgstMinor: 5_450,
    taxMinor: 10_900,
    lineTotalMinor: 228_900,
  };
}

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    ProductModel.init(),
    InvoiceCounterModel.init(),
    SupplierModel.init(),
    PurchaseOrderModel.init(),
    GoodsReceiptModel.init(),
    PurchaseInvoiceModel.init(),
    SupplierPaymentModel.init(),
    PurchaseReturnModel.init(),
    SupplierLedgerEntryModel.init(),
    ProcurementCounterModel.init(),
  ]);
});

beforeEach(async () => {
  await Promise.all([
    mongoose.connection.collection('products').deleteMany({}),
    mongoose.connection.collection('invoiceCounters').deleteMany({}),
    mongoose.connection.collection('suppliers').deleteMany({}),
    mongoose.connection.collection('purchaseOrders').deleteMany({}),
    mongoose.connection.collection('goodsReceipts').deleteMany({}),
    mongoose.connection.collection('purchaseInvoices').deleteMany({}),
    mongoose.connection.collection('supplierPayments').deleteMany({}),
    mongoose.connection.collection('purchaseReturns').deleteMany({}),
    mongoose.connection.collection('supplierLedgerEntries').deleteMany({}),
    mongoose.connection.collection('procurementCounters').deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Milestone 18B — RBAC Kharidari Permission Matrix', () => {
  it('enforces SHOP_OWNER full access, MANAGER operational access (no void/reverse), CASHIER none', () => {
    const allKharidari = [
      'purchases.read',
      'purchases.manage',
      'suppliers.manage',
      'purchases.approve',
      'purchases.receive',
      'purchases.invoice.manage',
      'purchases.invoice.void',
      'purchases.payments.record',
      'purchases.payments.reverse',
      'purchases.returns.create',
      'purchases.ledger.read',
    ] as const;

    for (const perm of allKharidari) {
      expect(roleHasPermission('SHOP_OWNER', perm)).toBe(true);
      expect(roleHasPermission('CASHIER', perm)).toBe(false);
    }

    expect(roleHasPermission('MANAGER', 'purchases.read')).toBe(true);
    expect(roleHasPermission('MANAGER', 'purchases.manage')).toBe(true);
    expect(roleHasPermission('MANAGER', 'suppliers.manage')).toBe(true);
    expect(roleHasPermission('MANAGER', 'purchases.approve')).toBe(true);
    expect(roleHasPermission('MANAGER', 'purchases.receive')).toBe(true);
    expect(roleHasPermission('MANAGER', 'purchases.invoice.manage')).toBe(true);
    expect(roleHasPermission('MANAGER', 'purchases.payments.record')).toBe(true);
    expect(roleHasPermission('MANAGER', 'purchases.returns.create')).toBe(true);
    expect(roleHasPermission('MANAGER', 'purchases.ledger.read')).toBe(true);

    // Explicitly OWNER-only
    expect(ROLE_PERMISSIONS.MANAGER).not.toContain('purchases.invoice.void');
    expect(ROLE_PERMISSIONS.MANAGER).not.toContain('purchases.payments.reverse');
  });
});

describe('Milestone 18B — Shop-Scoped Indexes & Collection Separation', () => {
  it('leads every non-_id index with shopId across all 8 Kharidari collections', async () => {
    const collections = [
      'suppliers',
      'purchaseOrders',
      'goodsReceipts',
      'purchaseInvoices',
      'supplierPayments',
      'purchaseReturns',
      'supplierLedgerEntries',
      'procurementCounters',
    ];

    for (const name of collections) {
      const indexes = await mongoose.connection.collection(name).indexes();
      const nonIdIndexes = indexes.filter((idx) => idx.name !== '_id_');
      expect(nonIdIndexes.length).toBeGreaterThan(0);
      for (const idx of nonIdIndexes) {
        expect(Object.keys(idx.key)[0]).toBe('shopId');
      }
    }
  });
});

describe('Milestone 18B — SupplierModel & Duplicate Phone Warnings', () => {
  it('allows shared phone numbers with duplicate-contact warnings, enforces unique GSTIN, and keeps openingBalanceMinor immutable', async () => {
    const shopId = oid();
    const userId = oid();

    const s1 = await SupplierModel.create({
      shopId,
      businessName: 'Mahalakshmi Distributors',
      contactPerson: 'Suresh Kulkarni',
      phone: '9822044112',
      gstin: '27AABCM4512F1Z5',
      state: 'Maharashtra',
      openingBalanceMinor: 500_000,
      createdBy: userId,
    });

    // No mutable cached balance field on schema
    expect(Object.keys(SupplierModel.schema.paths)).not.toContain('outstandingMinor');
    expect(Object.keys(SupplierModel.schema.paths)).not.toContain('totalPurchasesMinor');

    // Duplicate GSTIN within same shop must fail
    await expect(
      SupplierModel.create({
        shopId,
        businessName: 'Duplicate GSTIN Co',
        contactPerson: 'Ravi',
        phone: '9822044113',
        gstin: '27AABCM4512F1Z5',
        state: 'Maharashtra',
        createdBy: userId,
      }),
    ).rejects.toThrow();

    // Shared phone number within same shop MUST succeed (no strict unique phone constraint)
    const s2 = await SupplierModel.create({
      shopId,
      businessName: 'Mahalakshmi Cold Chain',
      contactPerson: 'Amit Kulkarni',
      phone: '9822044112',
      state: 'Maharashtra',
      createdBy: userId,
    });
    expect(s2._id).toBeDefined();

    // Duplicate-contact warning helper finds s1 when excluding s2
    const warnings = await findDuplicateSupplierPhoneMatches({
      shopId,
      phone: '9822044112',
      excludeSupplierId: s2._id,
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.supplierId).toBe(s1._id.toString());

    // openingBalanceMinor immutable via updateOne and hard delete blocked
    await expect(
      SupplierModel.updateOne({ _id: s1._id }, { $set: { openingBalanceMinor: 0 } }),
    ).rejects.toThrow(/immutable/i);
    await expect(SupplierModel.deleteOne({ _id: s1._id })).rejects.toThrow(/cannot be deleted/i);
  });
});

describe('Milestone 18B — PurchaseOrder, GRN & Invoice Mutation Guards', () => {
  it('supports direct GRN (poId: null) with nullable batch metadata and blocks GRN mutations/deletes', async () => {
    const shopId = oid();
    const supplierId = oid();
    const productId = oid();
    const userId = oid();

    const grn = await GoodsReceiptModel.create({
      shopId,
      grnNumber: 'GRN-2627-000001',
      financialYear: '2627',
      poId: null,
      supplierId,
      supplierSnapshot: makeSnapshot(supplierId),
      receivedDate: '2026-12-28',
      deliveryMode: 'DIRECT',
      items: [
        {
          lineIndex: 0,
          productId,
          productName: 'Loose Rice',
          sku: 'RICE-01',
          unitCode: 'kg',
          receivedQtyMilli: 50_000,
          acceptedQtyMilli: 48_000,
          damagedRejectedQtyMilli: 2_000,
          unitCostMinor: 4_500,
          batchNo: 'B-DEC26',
          mfgDate: '2026-12-01',
          expiryDate: '2027-12-01',
        },
      ],
      totalAcceptedQtyMilli: 48_000,
      totalDamagedQtyMilli: 2_000,
      totalAcceptedValueMinor: 216_000,
      idempotencyKey: 'grn-test-00001',
      requestHash: 'hash-grn-1',
      receivedBy: userId,
    });

    expect(grn.updateProductPurchasePrice).toBe(false);
    expect(grn.items[0]?.batchNo).toBe('B-DEC26');

    grn.notes = 'mutated';
    await expect(grn.save()).rejects.toThrow(/immutable/i);
    await expect(
      GoodsReceiptModel.updateOne({ _id: grn._id }, { $set: { notes: 'hacked' } }),
    ).rejects.toThrow(/immutable/i);
    await expect(GoodsReceiptModel.deleteOne({ _id: grn._id })).rejects.toThrow(/immutable/i);

    // Invalid accepted + damaged !== received rejected
    await expect(
      GoodsReceiptModel.create({
        shopId,
        grnNumber: 'GRN-2627-000002',
        financialYear: '2627',
        poId: null,
        supplierId,
        supplierSnapshot: makeSnapshot(supplierId),
        receivedDate: '2026-12-28',
        deliveryMode: 'DIRECT',
        items: [
          {
            lineIndex: 0,
            productId,
            productName: 'Bad Qty',
            sku: 'BAD-01',
            unitCode: 'kg',
            receivedQtyMilli: 10_000,
            acceptedQtyMilli: 8_000,
            damagedRejectedQtyMilli: 1_000,
            unitCostMinor: 1000,
          },
        ],
        totalAcceptedQtyMilli: 8_000,
        totalDamagedQtyMilli: 1_000,
        totalAcceptedValueMinor: 8_000,
        idempotencyKey: 'grn-test-00002',
        requestHash: 'hash-grn-2',
        receivedBy: userId,
      }),
    ).rejects.toThrow(/must equal received/i);
  });

  it('prevents duplicate supplier invoices (excluding VOIDED) and guards financial snapshot mutations', async () => {
    const shopId = oid();
    const otherShopId = oid();
    const supplierId = oid();
    const otherSupplierId = oid();
    const productId = oid();
    const userId = oid();

    const baseInvoice = {
      shopId,
      internalRef: 'PINV-2627-000001',
      financialYear: '2627',
      supplierInvoiceNo: 'INV-MD-419',
      normalizedSupplierInvoiceNo: 'INV-MD-419',
      supplierId,
      supplierSnapshot: makeSnapshot(supplierId),
      invoiceDate: '2026-12-20',
      dueDate: '2027-01-19',
      matchStatus: 'DIRECT_BILL' as const,
      items: [
        {
          lineIndex: 0,
          productId,
          productName: 'Atta',
          sku: 'ATTA-5KG',
          unitCode: 'pkt',
          qtyMilli: 10_000,
          unitCostMinor: 21_800,
          gstPercent: 0,
          taxInclusive: false,
          lineGrossMinor: 218_000,
          lineNetMinor: 218_000,
          taxableMinor: 218_000,
          lineTotalMinor: 218_000,
        },
      ],
      subtotalMinor: 218_000,
      totalTaxableMinor: 218_000,
      grandTotalMinor: 218_000,
      outstandingMinor: 218_000,
      idempotencyKey: 'pinv-test-00001',
      requestHash: 'hash-pinv-1',
      enteredBy: userId,
    };

    const inv = await PurchaseInvoiceModel.create(baseInvoice);

    // Same shop + same supplier + same normalized invoice # must fail
    await expect(
      PurchaseInvoiceModel.create({
        ...baseInvoice,
        internalRef: 'PINV-2627-000002',
        idempotencyKey: 'pinv-test-00002',
      }),
    ).rejects.toThrow();

    // Same invoice # under different supplier or different shop succeeds
    await expect(
      PurchaseInvoiceModel.create({
        ...baseInvoice,
        internalRef: 'PINV-2627-000003',
        supplierId: otherSupplierId,
        supplierSnapshot: makeSnapshot(otherSupplierId),
        idempotencyKey: 'pinv-test-00003',
      }),
    ).resolves.toBeDefined();

    await expect(
      PurchaseInvoiceModel.create({
        ...baseInvoice,
        shopId: otherShopId,
        internalRef: 'PINV-2627-000001',
        idempotencyKey: 'pinv-test-00001',
      }),
    ).resolves.toBeDefined();

    // Financial snapshot mutation rejected via save and updateOne
    await expect(
      PurchaseInvoiceModel.updateOne({ _id: inv._id }, { $set: { grandTotalMinor: 100 } }),
    ).rejects.toThrow(/immutable/i);
    await expect(PurchaseInvoiceModel.deleteOne({ _id: inv._id })).rejects.toThrow(
      /cannot be hard-deleted/i,
    );

    // Payment settlement fields remain updatable
    inv.paidMinor = 100_000;
    inv.outstandingMinor = 118_000;
    inv.paymentStatus = 'PARTIAL';
    await expect(inv.save()).resolves.toBeDefined();

    // Once voided, the same supplier invoice # may be re-entered cleanly (partial index excludes VOIDED)
    await PurchaseInvoiceModel.updateOne({ _id: inv._id }, { $set: { status: 'VOIDED' } });
    await expect(
      PurchaseInvoiceModel.create({
        ...baseInvoice,
        internalRef: 'PINV-2627-000004',
        idempotencyKey: 'pinv-test-00004',
      }),
    ).resolves.toBeDefined();
  });

  it('validates PurchaseOrder supplier snapshot match and blocks deletion', async () => {
    const shopId = oid();
    const supplierId = oid();
    const productId = oid();
    const userId = oid();

    const po = await PurchaseOrderModel.create({
      shopId,
      poNumber: 'PO-2627-000001',
      financialYear: '2627',
      supplierId,
      supplierSnapshot: makeSnapshot(supplierId),
      orderDate: '2026-12-28',
      items: [makePoLine(productId)],
      subtotalMinor: 218_000,
      totalTaxableMinor: 218_000,
      totalCgstMinor: 5_450,
      totalSgstMinor: 5_450,
      totalTaxMinor: 10_900,
      grandTotalMinor: 228_900,
      idempotencyKey: 'po-test-00001',
      requestHash: 'hash-po-1',
      createdBy: userId,
    });
    expect(po.status).toBe('DRAFT');
    await expect(PurchaseOrderModel.deleteOne({ _id: po._id })).rejects.toThrow(
      /cannot be hard-deleted/i,
    );

    await expect(
      PurchaseOrderModel.create({
        shopId,
        poNumber: 'PO-2627-000002',
        financialYear: '2627',
        supplierId,
        supplierSnapshot: makeSnapshot(oid()), // mismatched snapshot!
        orderDate: '2026-12-28',
        items: [makePoLine(productId)],
        subtotalMinor: 218_000,
        totalTaxableMinor: 218_000,
        grandTotalMinor: 218_000,
        idempotencyKey: 'po-test-00002',
        requestHash: 'hash-po-2',
        createdBy: userId,
      }),
    ).rejects.toThrow(/must match supplierId/i);
  });

  it('guards PurchaseReturn financial fields while allowing supplier credit note attachment', async () => {
    const shopId = oid();
    const supplierId = oid();
    const grnId = oid();
    const productId = oid();
    const userId = oid();

    const ret = await PurchaseReturnModel.create({
      shopId,
      returnNumber: 'PRET-2627-000001',
      financialYear: '2627',
      supplierId,
      grnId,
      returnDate: '2026-12-28',
      reason: 'DAMAGED',
      items: [
        {
          grnLineIndex: 0,
          productId,
          productName: 'Atta',
          sku: 'ATTA-5KG',
          unitCode: 'pkt',
          stockAction: 'REJECTED_AT_DOCK',
          returnQtyMilli: 2_000,
          unitCostMinor: 21_800,
          gstPercent: 0,
          taxInclusive: false,
          taxableMinor: 43_600,
          lineTotalMinor: 43_600,
          stockMovementId: null,
        },
      ],
      subtotalMinor: 43_600,
      totalTaxableMinor: 43_600,
      grandTotalMinor: 43_600,
      idempotencyKey: 'pret-test-00001',
      requestHash: 'hash-pret-1',
      createdBy: userId,
    });

    // Attaching supplier credit note ref is allowed
    ret.supplierCreditNoteNo = 'CN-MD-2026-019';
    ret.supplierCreditNoteDate = '2026-12-29';
    await expect(ret.save()).resolves.toBeDefined();

    // Mutating grandTotalMinor is blocked
    await expect(
      PurchaseReturnModel.updateOne({ _id: ret._id }, { $set: { grandTotalMinor: 0 } }),
    ).rejects.toThrow(/immutable/i);
    await expect(PurchaseReturnModel.deleteOne({ _id: ret._id })).rejects.toThrow(
      /cannot be deleted/i,
    );
  });
});

describe('Milestone 18B — Payment Duplicate Protection, Ledger Immutability & Counter Atomicity', () => {
  it('prevents duplicate UTR/payment references per shop+method while allowing multiple null cash refs', async () => {
    const shopId = oid();
    const supplierId = oid();
    const userId = oid();

    await SupplierPaymentModel.create({
      shopId,
      voucherNumber: 'SPAY-2627-000001',
      financialYear: '2627',
      supplierId,
      paymentType: 'ADVANCE',
      paymentMethod: 'UPI',
      amountMinor: 50_000,
      unallocatedAdvanceMinor: 50_000,
      paymentDate: '2026-12-28',
      referenceNo: 'UTR635912048821',
      normalizedReferenceNo: 'UTR635912048821',
      idempotencyKey: 'spay-test-00001',
      requestHash: 'h1',
      recordedBy: userId,
    });

    // Duplicate UPI UTR in same shop rejected
    await expect(
      SupplierPaymentModel.create({
        shopId,
        voucherNumber: 'SPAY-2627-000002',
        financialYear: '2627',
        supplierId,
        paymentType: 'ADVANCE',
        paymentMethod: 'UPI',
        amountMinor: 50_000,
        unallocatedAdvanceMinor: 50_000,
        paymentDate: '2026-12-28',
        referenceNo: 'UTR635912048821',
        normalizedReferenceNo: 'UTR635912048821',
        idempotencyKey: 'spay-test-00002',
        requestHash: 'h2',
        recordedBy: userId,
      }),
    ).rejects.toThrow();

    // Multiple cash payments without referenceNo succeed
    await SupplierPaymentModel.create({
      shopId,
      voucherNumber: 'SPAY-2627-000003',
      financialYear: '2627',
      supplierId,
      paymentType: 'ADVANCE',
      paymentMethod: 'CASH',
      amountMinor: 10_000,
      unallocatedAdvanceMinor: 10_000,
      paymentDate: '2026-12-28',
      idempotencyKey: 'spay-test-00003',
      requestHash: 'h3',
      recordedBy: userId,
    });
    await expect(
      SupplierPaymentModel.create({
        shopId,
        voucherNumber: 'SPAY-2627-000004',
        financialYear: '2627',
        supplierId,
        paymentType: 'ADVANCE',
        paymentMethod: 'CASH',
        amountMinor: 12_000,
        unallocatedAdvanceMinor: 12_000,
        paymentDate: '2026-12-28',
        idempotencyKey: 'spay-test-00004',
        requestHash: 'h4',
        recordedBy: userId,
      }),
    ).resolves.toBeDefined();
  });

  it('enforces SupplierLedgerEntry sign convention, duplicate source-doc protection and strict append-only immutability', async () => {
    const shopId = oid();
    const supplierId = oid();
    const sourceDocId = oid();
    const userId = oid();

    // Wrong sign rejected
    await expect(
      SupplierLedgerEntryModel.create({
        shopId,
        supplierId,
        entryType: 'SUPPLIER_PAYMENT',
        direction: 'DEBIT_PAYABLE',
        signedAmountMinor: 10_000,
        entryDate: '2026-12-28',
        sourceDocType: 'SUPPLIER_PAYMENT',
        sourceDocId,
        sourceDocRef: 'SPAY-2627-000001',
        createdBy: userId,
      }),
    ).rejects.toThrow(/<= 0/);

    const entry = await SupplierLedgerEntryModel.create({
      shopId,
      supplierId,
      entryType: 'PURCHASE_INVOICE',
      direction: 'CREDIT_PAYABLE',
      signedAmountMinor: 218_000,
      entryDate: '2026-12-28',
      sourceDocType: 'PURCHASE_INVOICE',
      sourceDocId,
      sourceDocRef: 'PINV-2627-000001',
      createdBy: userId,
    });

    // Double posting same source doc rejected
    await expect(
      SupplierLedgerEntryModel.create({
        shopId,
        supplierId,
        entryType: 'PURCHASE_INVOICE',
        direction: 'CREDIT_PAYABLE',
        signedAmountMinor: 218_000,
        entryDate: '2026-12-28',
        sourceDocType: 'PURCHASE_INVOICE',
        sourceDocId,
        sourceDocRef: 'PINV-2627-000001',
        createdBy: userId,
      }),
    ).rejects.toThrow();

    // Strict immutability
    entry.notes = 'tampered';
    await expect(entry.save()).rejects.toThrow(/append-only/i);
    await expect(
      SupplierLedgerEntryModel.updateOne({ _id: entry._id }, { $set: { notes: 'tampered' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(SupplierLedgerEntryModel.deleteOne({ _id: entry._id })).rejects.toThrow(
      /append-only/i,
    );
  });

  it('allocates ProcurementCounter atomically and stays separate from POS InvoiceCounter', async () => {
    const shopId = oid();

    const seqs = await Promise.all(
      Array.from({ length: 20 }, () =>
        ProcurementCounterModel.findOneAndUpdate(
          { shopId, financialYear: '2627', prefix: 'PO' },
          { $inc: { seq: 1 } },
          { upsert: true, returnDocument: 'after' },
        ).then((doc) => doc!.seq),
      ),
    );

    expect([...seqs].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await InvoiceCounterModel.countDocuments({ shopId })).toBe(0);
  });
});

describe('Milestone 18B — Cross-Tenant Reference Rejection & Aging Calculations', () => {
  it('rejects supplier and product references belonging to another shop', async () => {
    const shopA = oid();
    const shopB = oid();
    const userId = oid();

    const supplierB = await SupplierModel.create({
      shopId: shopB,
      businessName: 'Other Shop Vendor',
      contactPerson: 'Vikram',
      phone: '9822099999',
      state: 'Maharashtra',
      createdBy: userId,
    });

    const productA = await ProductModel.create({
      shopId: shopA,
      name: 'Shop A Sugar',
      sku: 'SUG-A1',
      categoryId: oid(),
      unitId: oid(),
      mrpMinor: 5000,
      sellingPriceMinor: 4800,
      purchasePriceMinor: 4200,
    });

    await expect(
      assertSameShopDocument({
        model: SupplierModel,
        id: supplierB._id,
        shopId: shopA,
        label: 'Supplier',
      }),
    ).rejects.toThrow(/not found in this shop/i);

    const supplierA = await SupplierModel.create({
      shopId: shopA,
      businessName: 'Shop A Vendor',
      contactPerson: 'Anil',
      phone: '9822011111',
      state: 'Maharashtra',
      createdBy: userId,
    });

    const productB = await ProductModel.create({
      shopId: shopB,
      name: 'Shop B Sugar',
      sku: 'SUG-B1',
      categoryId: oid(),
      unitId: oid(),
      mrpMinor: 5000,
      sellingPriceMinor: 4800,
      purchasePriceMinor: 4200,
    });

    await expect(
      assertSupplierAndProductsOwnedByShop({
        shopId: shopA,
        supplierId: supplierA._id,
        productIds: [productA._id, productB._id],
      }),
    ).rejects.toThrow(/do not belong to this shop/i);

    await expect(
      assertSupplierAndProductsOwnedByShop({
        shopId: shopA,
        supplierId: supplierA._id,
        productIds: [productA._id],
      }),
    ).resolves.toBeUndefined();
  });

  it('derives dueDate from payment terms and separates dueDate aging from invoiceAgeDays', () => {
    expect(
      deriveInvoiceDueDate({
        invoiceDate: '2026-12-01',
        paymentTerms: 'CREDIT',
        creditPeriodDays: 30,
      }),
    ).toBe('2026-12-31');

    expect(
      deriveInvoiceDueDate({
        invoiceDate: '2026-12-01',
        paymentTerms: 'COD',
        creditPeriodDays: 30,
      }),
    ).toBe('2026-12-01');

    // Invoice aged 25 days, due in 5 days -> DUE_SOON, daysPastDue === 0, bucket 0_30
    const dueSoon = calculateInvoiceAgingMetrics({
      invoiceDate: '2026-12-01',
      paymentTerms: 'CREDIT',
      creditPeriodDays: 30,
      asOfDate: '2026-12-26',
    });
    expect(dueSoon).toEqual({
      effectiveDueDate: '2026-12-31',
      daysPastDue: 0,
      invoiceAgeDays: 25,
      dueStatus: 'DUE_SOON',
      agingBucket: '0_30',
    });

    // Invoice aged 75 days, due 45 days ago -> OVERDUE, bucket 31_60
    const overdue = calculateInvoiceAgingMetrics({
      invoiceDate: '2026-10-15',
      dueDate: '2026-11-14',
      paymentTerms: 'CREDIT',
      creditPeriodDays: 30,
      asOfDate: '2026-12-29',
    });
    expect(overdue).toEqual({
      effectiveDueDate: '2026-11-14',
      daysPastDue: 45,
      invoiceAgeDays: 75,
      dueStatus: 'OVERDUE',
      agingBucket: '31_60',
    });
  });
});
