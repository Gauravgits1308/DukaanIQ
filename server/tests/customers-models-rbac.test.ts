import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CustomerModel } from '../src/modules/customers/customer.model.js';
import { CustomerAllocationEventModel } from '../src/modules/customers/customerAllocationEvent.model.js';
import { CustomerCounterModel } from '../src/modules/customers/customerCounter.model.js';
import { CustomerLedgerEntryModel } from '../src/modules/customers/customerLedgerEntry.model.js';
import { CustomerPaymentModel } from '../src/modules/customers/customerPayment.model.js';
import { CustomerReceivableModel } from '../src/modules/customers/customerReceivable.model.js';
import { CustomerReminderLogModel } from '../src/modules/customers/customerReminderLog.model.js';
import { ShopCreditPolicyModel } from '../src/modules/customers/shopCreditPolicy.model.js';
import {
  assertCustomerPaymentOwnedByCustomer,
  assertReceivablesOwnedByCustomer,
  findDuplicateCustomerPhoneMatches,
  lockCustomerInSession,
  nextCustomerDocNumber,
} from '../src/modules/customers/integrity.js';
import { runInStrictTransaction } from '../src/modules/inventory/inventory.service.js';
import { InvoiceCounterModel } from '../src/modules/pos/invoiceCounter.model.js';
import { PaymentModel } from '../src/modules/pos/payment.model.js';
import { RefundModel } from '../src/modules/pos/refund.model.js';
import { SaleModel } from '../src/modules/pos/sale.model.js';
import { ProcurementCounterModel } from '../src/modules/purchases/procurementCounter.model.js';
import { roleHasPermission } from '../src/modules/rbac/permissions.js';

let replSet: MongoMemoryReplSet;
const oid = () => new mongoose.Types.ObjectId();

async function createBaseCustomer(overrides: Record<string, unknown> = {}) {
  const shopId = (overrides.shopId as mongoose.Types.ObjectId) ?? oid();
  const createdBy = (overrides.createdBy as mongoose.Types.ObjectId) ?? oid();
  return CustomerModel.create({
    shopId,
    customerCode: (overrides.customerCode as string) ?? 'CUST-00001',
    name: 'Ramesh Patel',
    phone: '9823011402',
    createdBy,
    ...overrides,
  });
}

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    CustomerModel.init(),
    ShopCreditPolicyModel.init(),
    CustomerReceivableModel.init(),
    CustomerPaymentModel.init(),
    CustomerAllocationEventModel.init(),
    CustomerLedgerEntryModel.init(),
    CustomerCounterModel.init(),
    CustomerReminderLogModel.init(),
    SaleModel.init(),
    PaymentModel.init(),
    RefundModel.init(),
    InvoiceCounterModel.init(),
    ProcurementCounterModel.init(),
  ]);
});

beforeEach(async () => {
  await Promise.all([
    mongoose.connection.collection('customers').deleteMany({}),
    mongoose.connection.collection('shopCreditPolicies').deleteMany({}),
    mongoose.connection.collection('customerReceivables').deleteMany({}),
    mongoose.connection.collection('customerPayments').deleteMany({}),
    mongoose.connection.collection('customerAllocationEvents').deleteMany({}),
    mongoose.connection.collection('customerLedgerEntries').deleteMany({}),
    mongoose.connection.collection('customerCounters').deleteMany({}),
    mongoose.connection.collection('customerReminderLogs').deleteMany({}),
    mongoose.connection.collection('sales').deleteMany({}),
    mongoose.connection.collection('payments').deleteMany({}),
    mongoose.connection.collection('refunds').deleteMany({}),
    mongoose.connection.collection('invoiceCounters').deleteMany({}),
    mongoose.connection.collection('procurementCounters').deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet.stop();
});

describe('Milestone 19B — Customer, Credit Policy & Counter Models', () => {
  it('enforces shop-scoped customerCode and partial GSTIN uniqueness while allowing shared phones', async () => {
    const shopA = oid();
    const shopB = oid();
    const userId = oid();

    const c1 = await createBaseCustomer({
      shopId: shopA,
      customerCode: 'CUST-00001',
      gstin: null,
      phone: '9823011402',
      createdBy: userId,
    });
    // Multiple null GSTINs & shared phone allowed within same shop
    const c2 = await createBaseCustomer({
      shopId: shopA,
      customerCode: 'CUST-00002',
      gstin: null,
      phone: '9823011402',
      name: 'Sunita Patel',
      createdBy: userId,
    });
    // Same customerCode allowed in another shop
    await createBaseCustomer({
      shopId: shopB,
      customerCode: 'CUST-00001',
      gstin: '27AABCP8120M1Z9',
      createdBy: userId,
    });

    // Duplicate customerCode in same shop blocked
    await expect(
      createBaseCustomer({ shopId: shopA, customerCode: 'CUST-00001', createdBy: userId }),
    ).rejects.toThrow(/duplicate key/i);

    // Duplicate non-null GSTIN in same shop blocked
    await createBaseCustomer({
      shopId: shopA,
      customerCode: 'CUST-00003',
      phone: '9823011409',
      gstin: '27AABCP8120M1Z9',
      createdBy: userId,
    });
    await expect(
      createBaseCustomer({
        shopId: shopA,
        customerCode: 'CUST-00004',
        phone: '9823011410',
        gstin: '27AABCP8120M1Z9',
        createdBy: userId,
      }),
    ).rejects.toThrow(/duplicate key/i);

    // Duplicate-phone warning helper returns matches in same shop only
    const matches = await findDuplicateCustomerPhoneMatches({
      shopId: shopA,
      phone: '9823011402',
      excludeCustomerId: c1._id,
    });
    expect(matches).toHaveLength(1);
    expect(matches[0]?.id).toBe(c2._id.toString());
  });

  it('enforces opening balance rules and deep immutability on Customer', async () => {
    const shopId = oid();
    const userId = oid();

    await expect(
      createBaseCustomer({
        shopId,
        openingBalanceMinor: 5000,
        createdBy: userId,
      }),
    ).rejects.toThrow(/openingBalanceDirection/i);

    await expect(
      createBaseCustomer({
        shopId,
        openingBalanceMinor: 0,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        createdBy: userId,
      }),
    ).rejects.toThrow(/must be null/i);

    const customer = await createBaseCustomer({
      shopId,
      openingBalanceMinor: 100_000,
      openingBalanceDirection: 'DEBIT_RECEIVABLE',
      openingBalanceReason: 'Migrated from paper khata',
      createdBy: userId,
    });
    // No mutable balance field exists on schema
    expect(CustomerModel.schema.path('currentBalanceMinor')).toBeUndefined();
    expect(CustomerModel.schema.path('outstandingMinor')).toBeUndefined();
    expect(customer.creditLimitMinor).toBeNull();
    expect(customer.creditEnabled).toBe(false);

    // Block immutable field mutations across updateOne, pipeline update, replaceOne, bulkWrite, deleteOne
    await expect(
      CustomerModel.updateOne({ _id: customer._id }, { $set: { openingBalanceMinor: 0 } }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      CustomerModel.updateOne({ _id: customer._id }, [{ $set: { customerCode: 'CUST-99999' } }], {
        updatePipeline: true,
      }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      CustomerModel.replaceOne({ _id: customer._id }, { name: 'Replaced' }),
    ).rejects.toThrow(/cannot be replaced/i);
    await expect(
      CustomerModel.bulkWrite([
        {
          updateOne: {
            filter: { _id: customer._id },
            update: { $set: { openingBalanceReason: 'tampered' } },
          },
        },
      ]),
    ).rejects.toThrow(/immutable/i);
    await expect(CustomerModel.deleteOne({ _id: customer._id })).rejects.toThrow(
      /cannot be deleted/i,
    );
  });

  it('enforces ShopCreditPolicy defaults (non-unlimited null limit, manual Udhaar off) and shopId uniqueness', async () => {
    const shopId = oid();
    const userId = oid();
    const policy = await ShopCreditPolicyModel.create({ shopId, updatedBy: userId });

    expect(policy.creditEnabledByDefault).toBe(false);
    expect(policy.defaultCreditLimitMinor).toBeNull();
    expect(policy.defaultCreditPeriodDays).toBe(15);
    expect(policy.overdueGraceDays).toBe(0);
    expect(policy.overdueAction).toBe('BLOCK');
    expect(policy.limitExceededAction).toBe('REQUIRE_OVERRIDE');
    expect(policy.allowStandaloneManualUdhaar).toBe(false);

    await expect(ShopCreditPolicyModel.create({ shopId, updatedBy: userId })).rejects.toThrow(
      /duplicate key/i,
    );
    await expect(
      ShopCreditPolicyModel.updateOne({ _id: policy._id }, { $set: { shopId: oid() } }),
    ).rejects.toThrow(/immutable/i);
    await expect(ShopCreditPolicyModel.deleteOne({ _id: policy._id })).rejects.toThrow(
      /cannot be deleted/i,
    );
  });

  it('generates atomic sequential CustomerCounter numbers concurrently without collisions', async () => {
    const shopId = oid();
    const numbers = await Promise.all(
      Array.from({ length: 12 }, () =>
        runInStrictTransaction((session) =>
          nextCustomerDocNumber({ shopId, financialYear: '2627', prefix: 'REC', session }),
        ),
      ),
    );
    expect(new Set(numbers).size).toBe(12);
    expect([...numbers].sort()[0]).toBe('REC-2627-000001');
    expect([...numbers].sort()[11]).toBe('REC-2627-000012');

    // Separate from POS InvoiceCounter & Kharidari ProcurementCounter
    expect(await InvoiceCounterModel.countDocuments({ shopId })).toBe(0);
    expect(await ProcurementCounterModel.countDocuments({ shopId })).toBe(0);
  });
});

describe('Milestone 19B — Receivable, Payment, AllocationEvent, Ledger & Reminder Models', () => {
  it('enforces CustomerReceivable conservation, partial unique sourceDocId, and immutability', async () => {
    const shopId = oid();
    const userId = oid();
    const customer = await createBaseCustomer({ shopId, createdBy: userId });
    const saleId = oid();

    const rec = await CustomerReceivableModel.create({
      shopId,
      customerId: customer._id,
      receivableNumber: 'REC-2627-000001',
      sourceType: 'SALE',
      sourceDocId: saleId,
      invoiceNumber: 'INV-2627-000001',
      issueDate: '2026-12-01',
      dueDate: '2026-12-16',
      principalMinor: 50_000,
      paidMinor: 10_000,
      returnedMinor: 0,
      adjustedDownMinor: 0,
      outstandingMinor: 40_000,
      status: 'PARTIALLY_PAID',
      idempotencyKey: 'rec-key-0001',
      requestHash: 'hash-1',
      createdBy: userId,
    });

    // Duplicate (shopId, sourceType, sourceDocId) rejected
    await expect(
      CustomerReceivableModel.create({
        shopId,
        customerId: customer._id,
        receivableNumber: 'REC-2627-000002',
        sourceType: 'SALE',
        sourceDocId: saleId,
        issueDate: '2026-12-01',
        dueDate: '2026-12-16',
        principalMinor: 10_000,
        outstandingMinor: 10_000,
        idempotencyKey: 'rec-key-0002',
        requestHash: 'hash-2',
        createdBy: userId,
      }),
    ).rejects.toThrow(/duplicate key/i);

    // Mismatched conservation rejected
    await expect(
      CustomerReceivableModel.create({
        shopId,
        customerId: customer._id,
        receivableNumber: 'REC-2627-000003',
        sourceType: 'MANUAL_UDHAAR',
        sourceDocId: null,
        issueDate: '2026-12-01',
        dueDate: '2026-12-16',
        principalMinor: 10_000,
        paidMinor: 2_000,
        outstandingMinor: 9_000, // wrong
        reason: 'Manual credit note',
        idempotencyKey: 'rec-key-0003',
        requestHash: 'hash-3',
        createdBy: userId,
      }),
    ).rejects.toThrow(/outstandingMinor/i);

    // Immutability & delete guards
    await expect(
      CustomerReceivableModel.updateOne({ _id: rec._id }, { $set: { principalMinor: 1 } }),
    ).rejects.toThrow(/immutable/i);
    await expect(CustomerReceivableModel.deleteOne({ _id: rec._id })).rejects.toThrow(
      /cannot be deleted/i,
    );
  });

  it('enforces CustomerPayment conservation, reference reuse only after REVERSED, and source rules', async () => {
    const shopId = oid();
    const userId = oid();
    const customer = await createBaseCustomer({ shopId, createdBy: userId });

    // Reject OPENING_ADVANCE with wrong verificationSource
    await expect(
      CustomerPaymentModel.create({
        shopId,
        customerId: customer._id,
        receiptNumber: 'RCP-2627-000001',
        paymentDate: '2026-12-01',
        method: 'OPENING_ADVANCE',
        verificationSource: 'CASH_COUNTER',
        status: 'RECORDED',
        amountMinor: 5_000,
        allocatedTotalMinor: 0,
        unallocatedAdvanceMinor: 5_000,
        idempotencyKey: 'pay-bad-1',
        requestHash: 'hash-bad',
        collectedBy: userId,
      }),
    ).rejects.toThrow(/OPENING_MIGRATION/i);

    const p1 = await CustomerPaymentModel.create({
      shopId,
      customerId: customer._id,
      receiptNumber: 'RCP-2627-000002',
      paymentDate: '2026-12-01',
      method: 'UPI',
      verificationSource: 'MANUAL_ENTRY',
      status: 'RECORDED_MANUAL',
      amountMinor: 25_000,
      allocatedTotalMinor: 0,
      unallocatedAdvanceMinor: 25_000,
      referenceNo: 'UTR123456789012',
      normalizedReferenceNo: 'UTR123456789012',
      idempotencyKey: 'pay-key-0002',
      requestHash: 'hash-2',
      collectedBy: userId,
    });

    // Active duplicate UTR blocked
    await expect(
      CustomerPaymentModel.create({
        shopId,
        customerId: customer._id,
        receiptNumber: 'RCP-2627-000003',
        paymentDate: '2026-12-01',
        method: 'UPI',
        verificationSource: 'MANUAL_ENTRY',
        status: 'RECORDED_MANUAL',
        amountMinor: 25_000,
        allocatedTotalMinor: 0,
        unallocatedAdvanceMinor: 25_000,
        normalizedReferenceNo: 'UTR123456789012',
        idempotencyKey: 'pay-key-0003',
        requestHash: 'hash-3',
        collectedBy: userId,
      }),
    ).rejects.toThrow(/duplicate key/i);

    // After REVERSED, same reference may be re-recorded legitimately
    await CustomerPaymentModel.updateOne(
      { _id: p1._id },
      {
        $set: {
          status: 'REVERSED',
          unallocatedAdvanceMinor: 0,
          reversedAt: new Date(),
          reversedBy: userId,
          reversalReason: 'Entered under wrong customer',
        },
      },
    );
    const pReentered = await CustomerPaymentModel.create({
      shopId,
      customerId: customer._id,
      receiptNumber: 'RCP-2627-000004',
      paymentDate: '2026-12-01',
      method: 'UPI',
      verificationSource: 'MANUAL_ENTRY',
      status: 'RECORDED_MANUAL',
      amountMinor: 25_000,
      allocatedTotalMinor: 0,
      unallocatedAdvanceMinor: 25_000,
      normalizedReferenceNo: 'UTR123456789012',
      idempotencyKey: 'pay-key-0004',
      requestHash: 'hash-4',
      collectedBy: userId,
    });
    expect(pReentered._id).toBeDefined();

    // Immutable payment header & delete block
    await expect(
      CustomerPaymentModel.updateOne({ _id: pReentered._id }, { $set: { amountMinor: 100 } }),
    ).rejects.toThrow(/immutable/i);
    await expect(CustomerPaymentModel.deleteOne({ _id: pReentered._id })).rejects.toThrow(
      /cannot be deleted/i,
    );
  });

  it('enforces strict append-only immutability on AllocationEvent, LedgerEntry, and ReminderLog', async () => {
    const shopId = oid();
    const userId = oid();
    const customer = await createBaseCustomer({ shopId, createdBy: userId });
    const sourceDocId = oid();

    // Ledger rejects 0 delta & sign mismatches
    await expect(
      CustomerLedgerEntryModel.create({
        shopId,
        customerId: customer._id,
        entryType: 'CREDIT_SALE',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 0,
        entryDate: '2026-12-01',
        sourceDocType: 'SALE',
        sourceDocId,
        sourceDocRef: 'INV-2627-000001',
        createdBy: userId,
      }),
    ).rejects.toThrow(/non-zero|zero-delta/i);
    await expect(
      CustomerLedgerEntryModel.create({
        shopId,
        customerId: customer._id,
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: 500,
        entryDate: '2026-12-01',
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId,
        sourceDocRef: 'RCP-2627-000001',
        createdBy: userId,
      }),
    ).rejects.toThrow(/signedAmountMinor < 0/i);

    const ledger = await CustomerLedgerEntryModel.create({
      shopId,
      customerId: customer._id,
      entryType: 'CREDIT_SALE',
      direction: 'DEBIT_RECEIVABLE',
      signedAmountMinor: 12_000,
      entryDate: '2026-12-01',
      sourceDocType: 'SALE',
      sourceDocId,
      sourceDocRef: 'INV-2627-000001',
      createdBy: userId,
    });
    // Double-posting same sourceDoc blocked
    await expect(
      CustomerLedgerEntryModel.create({
        shopId,
        customerId: customer._id,
        entryType: 'CREDIT_SALE',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 12_000,
        entryDate: '2026-12-01',
        sourceDocType: 'SALE',
        sourceDocId,
        sourceDocRef: 'INV-2627-000001',
        createdBy: userId,
      }),
    ).rejects.toThrow(/duplicate key/i);

    await expect(
      CustomerLedgerEntryModel.updateOne({ _id: ledger._id }, { $set: { notes: 'hacked' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(CustomerLedgerEntryModel.deleteOne({ _id: ledger._id })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      CustomerLedgerEntryModel.bulkWrite([{ deleteOne: { filter: { _id: ledger._id } } }]),
    ).rejects.toThrow(/immutable/i);

    const event = await CustomerAllocationEventModel.create({
      shopId,
      paymentId: oid(),
      customerId: customer._id,
      idempotencyKey: 'alloc-evt-0001',
      requestHash: 'hash-alloc',
      allocations: [
        {
          receivableId: oid(),
          receivableNumber: 'REC-2627-000001',
          allocatedMinor: 5_000,
          allocatedAt: new Date(),
        },
      ],
      allocatedTotalMinor: 5_000,
      resultingAllocatedTotalMinor: 5_000,
      resultingUnallocatedAdvanceMinor: 0,
      responseSnapshot: { ok: true },
      allocatedBy: userId,
    });
    await expect(
      CustomerAllocationEventModel.updateOne(
        { _id: event._id },
        { $set: { allocatedTotalMinor: 1 } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(CustomerAllocationEventModel.deleteOne({ _id: event._id })).rejects.toThrow(
      /append-only/i,
    );

    const rem = await CustomerReminderLogModel.create({
      shopId,
      customerId: customer._id,
      channel: 'WHATSAPP_DRAFT_OPENED',
      amountDueSnapshotMinor: 12_000,
      loggedBy: userId,
    });
    await expect(
      CustomerReminderLogModel.updateOne({ _id: rem._id }, { $set: { notes: 'edited' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(CustomerReminderLogModel.deleteOne({ _id: rem._id })).rejects.toThrow(
      /append-only/i,
    );
  });
});

describe('Milestone 19B — Additive POS Models, Tenant Isolation, Concurrency & Rollback', () => {
  it('supports CREDIT in SaleModel/PaymentModel and KHATA_ADJUSTMENT/CUSTOMER_ADVANCE in RefundModel', async () => {
    const shopId = oid();
    const userId = oid();
    const saleId = oid();
    const invoiceId = oid();

    const sale = await SaleModel.create({
      _id: saleId,
      shopId,
      saleNumber: 'SAL-2627-000001',
      invoiceId,
      invoiceNumber: 'INV-2627-000001',
      cashierUserId: userId,
      customerId: oid(),
      customerSnapshot: { name: 'Ramesh Patel', phone: '9823011402' },
      gstMode: 'INCLUSIVE',
      taxConfigSnapshot: 'NON_GST',
      placeOfSupplyState: 'Maharashtra',
      items: [
        {
          productId: oid(),
          name: 'Atta 5kg',
          sku: 'ATTA-5',
          unitCode: 'pkt',
          qtyMilli: 1000,
          unitPriceMinor: 25_000,
          mrpMinor: 25_000,
          gstPercent: 0,
          taxInclusive: true,
          lineGrossMinor: 25_000,
          taxableMinor: 25_000,
          lineTotalMinor: 25_000,
        },
      ],
      subtotalMinor: 25_000,
      totalTaxableMinor: 25_000,
      grandTotalMinor: 25_000,
      paymentSummary: 'CREDIT',
      paymentStatus: 'PENDING',
      idempotencyKey: 'sale-credit-001',
      requestHash: 'hash-sale-1',
    });
    expect(sale.paymentSummary).toBe('CREDIT');

    // Valid CREDIT payment
    const creditPay = await PaymentModel.create({
      shopId,
      saleId,
      invoiceNumber: 'INV-2627-000001',
      method: 'CREDIT',
      verificationSource: 'CREDIT_ACCOUNT',
      status: 'RECORDED_CREDIT',
      amountMinor: 25_000,
      recordedByUserId: userId,
    });
    expect(creditPay.status).toBe('RECORDED_CREDIT');

    // Reject invalid CREDIT payment marked SUCCEEDED
    await expect(
      PaymentModel.create({
        shopId,
        saleId,
        invoiceNumber: 'INV-2627-000001',
        method: 'CREDIT',
        verificationSource: 'CASH_COUNTER',
        status: 'SUCCEEDED',
        amountMinor: 25_000,
        recordedByUserId: userId,
      }),
    ).rejects.toThrow(/CREDIT_ACCOUNT/i);

    // Reject CASH payment masquerading as RECORDED_CREDIT
    await expect(
      PaymentModel.create({
        shopId,
        saleId,
        invoiceNumber: 'INV-2627-000001',
        method: 'CASH',
        verificationSource: 'CASH_COUNTER',
        status: 'RECORDED_CREDIT',
        amountMinor: 1_000,
        recordedByUserId: userId,
      }),
    ).rejects.toThrow(/Non-CREDIT/i);

    // Extended RefundModel methods & status
    const rKhata = await RefundModel.create({
      shopId,
      saleId,
      returnId: oid(),
      refundReference: 'REF-KHATA-1',
      method: 'KHATA_ADJUSTMENT',
      status: 'APPLIED_TO_KHATA',
      amountMinor: 15_000,
      processedByUserId: userId,
      idempotencyKey: 'ref-khata-001',
    });
    const rAdv = await RefundModel.create({
      shopId,
      saleId,
      returnId: oid(),
      refundReference: 'REF-ADV-1',
      method: 'CUSTOMER_ADVANCE',
      status: 'APPLIED_TO_KHATA',
      amountMinor: 10_000,
      processedByUserId: userId,
      idempotencyKey: 'ref-adv-001',
    });
    expect(rKhata.method).toBe('KHATA_ADJUSTMENT');
    expect(rAdv.method).toBe('CUSTOMER_ADVANCE');
  });

  it('enforces tenant isolation, concurrent creditGuardVersion locking, and atomic rollback', async () => {
    const shopA = oid();
    const shopB = oid();
    const userId = oid();
    const custA = await createBaseCustomer({ shopId: shopA, createdBy: userId });

    const recA = await CustomerReceivableModel.create({
      shopId: shopA,
      customerId: custA._id,
      receivableNumber: 'REC-2627-000001',
      sourceType: 'SALE',
      sourceDocId: oid(),
      issueDate: '2026-12-01',
      dueDate: '2026-12-16',
      principalMinor: 10_000,
      outstandingMinor: 10_000,
      idempotencyKey: 'iso-rec-001',
      requestHash: 'hash-iso-1',
      createdBy: userId,
    });
    const payA = await CustomerPaymentModel.create({
      shopId: shopA,
      customerId: custA._id,
      receiptNumber: 'RCP-2627-000001',
      paymentDate: '2026-12-01',
      method: 'CASH',
      verificationSource: 'CASH_COUNTER',
      status: 'RECORDED',
      amountMinor: 5_000,
      allocatedTotalMinor: 0,
      unallocatedAdvanceMinor: 5_000,
      idempotencyKey: 'iso-pay-001',
      requestHash: 'hash-iso-2',
      collectedBy: userId,
    });

    // Cross-tenant lookups return 404 NOT_FOUND
    await expect(
      runInStrictTransaction((session) =>
        lockCustomerInSession({ shopId: shopB, customerId: custA._id, session }),
      ),
    ).rejects.toThrow(/not found/i);
    await expect(
      assertReceivablesOwnedByCustomer({
        shopId: shopB,
        customerId: custA._id,
        receivableIds: [recA._id],
      }),
    ).rejects.toThrow(/not belong/i);
    await expect(
      assertCustomerPaymentOwnedByCustomer({
        shopId: shopB,
        customerId: custA._id,
        paymentId: payA._id,
      }),
    ).rejects.toThrow(/not found/i);

    // Concurrent lock increments serialize cleanly with zero lost updates
    await Promise.all(
      Array.from({ length: 6 }, () =>
        runInStrictTransaction((session) =>
          lockCustomerInSession({ shopId: shopA, customerId: custA._id, session }),
        ),
      ),
    );
    const reloaded = await CustomerModel.findById(custA._id).lean();
    expect(reloaded?.creditGuardVersion).toBe(6);

    // Atomic transaction rollback leaves zero orphan rows
    const beforeCustomers = await CustomerModel.countDocuments({ shopId: shopA });
    const beforeRecs = await CustomerReceivableModel.countDocuments({ shopId: shopA });
    const beforeLedger = await CustomerLedgerEntryModel.countDocuments({ shopId: shopA });
    await expect(
      runInStrictTransaction(async (session) => {
        const [temp] = await CustomerModel.create(
          [
            {
              shopId: shopA,
              customerCode: 'CUST-TEMP-RB',
              name: 'Rollback Customer',
              phone: '9999999999',
              openingBalanceMinor: 5_000,
              openingBalanceDirection: 'DEBIT_RECEIVABLE',
              openingBalanceReason: 'Rollback verification',
              createdBy: userId,
            },
          ],
          { session },
        );
        await CustomerReceivableModel.create(
          [
            {
              shopId: shopA,
              customerId: temp!._id,
              receivableNumber: 'REC-2627-999999',
              sourceType: 'OPENING_BALANCE',
              sourceDocId: temp!._id,
              issueDate: '2026-12-01',
              dueDate: '2026-12-16',
              principalMinor: 5_000,
              outstandingMinor: 5_000,
              reason: 'Rollback test',
              idempotencyKey: 'rb-rec-001',
              requestHash: 'hash-rb',
              createdBy: userId,
            },
          ],
          { session },
        );
        throw new Error('Simulated mid-transaction failure');
      }),
    ).rejects.toThrow('Simulated mid-transaction failure');

    expect(await CustomerModel.countDocuments({ shopId: shopA })).toBe(beforeCustomers);
    expect(await CustomerReceivableModel.countDocuments({ shopId: shopA })).toBe(beforeRecs);
    expect(await CustomerLedgerEntryModel.countDocuments({ shopId: shopA })).toBe(beforeLedger);
  });

  it('confirms finalized RBAC mapping for customers.credit.limit.manage', () => {
    expect(roleHasPermission('SHOP_OWNER', 'customers.credit.limit.manage')).toBe(true);
    expect(roleHasPermission('MANAGER', 'customers.credit.limit.manage')).toBe(true);
    expect(roleHasPermission('CASHIER', 'customers.credit.limit.manage')).toBe(false);
    expect(roleHasPermission('MANAGER', 'customers.policy.manage')).toBe(false);
    expect(roleHasPermission('MANAGER', 'customers.opening_advance.create')).toBe(false);
    expect(roleHasPermission('MANAGER', 'customers.payments.reverse')).toBe(false);
    expect(roleHasPermission('MANAGER', 'customers.adjustments.create')).toBe(false);
  });
});

describe('Milestone 19B Persistence-Integrity Audit', () => {
  it('Audit 1: protects CustomerPayment historical allocations and reversal completeness with exact reconciliation', async () => {
    const shopId = oid();
    const userId = oid();
    const ownerId = oid();
    const customer = await createBaseCustomer({ shopId, createdBy: userId });
    const saleId = oid();

    const rec = await CustomerReceivableModel.create({
      shopId,
      customerId: customer._id,
      receivableNumber: 'REC-2627-000101',
      sourceType: 'SALE',
      sourceDocId: saleId,
      invoiceNumber: 'INV-2627-000101',
      issueDate: '2026-12-01',
      dueDate: '2026-12-16',
      principalMinor: 300_000,
      paidMinor: 300_000,
      outstandingMinor: 0,
      status: 'SETTLED',
      idempotencyKey: 'aud1-rec-001',
      requestHash: 'hash-aud1-rec',
      createdBy: userId,
    });

    const pay = await CustomerPaymentModel.create({
      shopId,
      customerId: customer._id,
      receiptNumber: 'RCP-2627-000101',
      paymentDate: '2026-12-05',
      method: 'CHEQUE',
      verificationSource: 'MANUAL_ENTRY',
      status: 'RECORDED_MANUAL',
      amountMinor: 500_000,
      allocatedTotalMinor: 300_000,
      unallocatedAdvanceMinor: 200_000,
      allocations: [
        {
          receivableId: rec._id,
          receivableNumber: rec.receivableNumber,
          allocatedMinor: 300_000,
          allocatedAt: new Date(),
        },
      ],
      referenceNo: 'CHQ-778899',
      normalizedReferenceNo: 'CHQ-778899',
      idempotencyKey: 'aud1-pay-001',
      requestHash: 'hash-aud1-pay',
      collectedBy: userId,
    });

    // Block destructive mutations to historical allocations
    await expect(
      CustomerPaymentModel.updateOne({ _id: pay._id }, { $set: { allocations: [] } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentModel.updateOne({ _id: pay._id }, { $unset: { allocations: '' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentModel.updateOne(
        { _id: pay._id },
        { $pull: { allocations: { receivableId: rec._id } } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentModel.updateOne(
        { _id: pay._id },
        { $set: { 'allocations.0.allocatedMinor': 1 } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerPaymentModel.updateOne({ _id: pay._id }, [{ $set: { status: 'REVERSED' } }], {
        updatePipeline: true,
      }),
    ).rejects.toThrow(/pipeline/i);
    // Block incomplete reversal via updateOne
    await expect(
      CustomerPaymentModel.updateOne({ _id: pay._id }, { $set: { status: 'REVERSED' } }),
    ).rejects.toThrow(/unallocatedAdvanceMinor/i);
    await expect(
      CustomerPaymentModel.updateOne(
        { _id: pay._id },
        { $set: { status: 'REVERSED', unallocatedAdvanceMinor: 0 } },
      ),
    ).rejects.toThrow(/reversalReason/i);

    // Valid atomic reversal preserves allocations & amountMinor and reconciles ledger === subledger
    await runInStrictTransaction(async (session) => {
      await CustomerPaymentModel.updateOne(
        { _id: pay._id, shopId },
        {
          $set: {
            status: 'REVERSED',
            unallocatedAdvanceMinor: 0,
            reversedAt: new Date(),
            reversedBy: ownerId,
            reversalReason: 'Cheque bounced due to insufficient funds',
          },
        },
        { session },
      );
      await CustomerReceivableModel.updateOne(
        { _id: rec._id, shopId },
        { $set: { paidMinor: 0, outstandingMinor: 300_000, status: 'OPEN' } },
        { session },
      );
      await CustomerLedgerEntryModel.create(
        [
          {
            shopId,
            customerId: customer._id,
            entryType: 'CREDIT_SALE',
            direction: 'DEBIT_RECEIVABLE',
            signedAmountMinor: 300_000,
            entryDate: '2026-12-01',
            sourceDocType: 'SALE',
            sourceDocId: saleId,
            sourceDocRef: 'INV-2627-000101',
            createdBy: userId,
          },
          {
            shopId,
            customerId: customer._id,
            entryType: 'CUSTOMER_PAYMENT',
            direction: 'CREDIT_RECEIVABLE',
            signedAmountMinor: -300_000,
            entryDate: '2026-12-05',
            sourceDocType: 'CUSTOMER_PAYMENT',
            sourceDocId: pay._id,
            sourceDocRef: pay.receiptNumber,
            createdBy: userId,
          },
          {
            shopId,
            customerId: customer._id,
            entryType: 'CUSTOMER_ADVANCE',
            direction: 'CREDIT_RECEIVABLE',
            signedAmountMinor: -200_000,
            entryDate: '2026-12-05',
            sourceDocType: 'CUSTOMER_PAYMENT',
            sourceDocId: pay._id,
            sourceDocRef: pay.receiptNumber,
            createdBy: userId,
          },
          {
            shopId,
            customerId: customer._id,
            entryType: 'PAYMENT_REVERSAL',
            direction: 'DEBIT_RECEIVABLE',
            signedAmountMinor: 500_000,
            entryDate: '2026-12-08',
            sourceDocType: 'CUSTOMER_PAYMENT',
            sourceDocId: pay._id,
            sourceDocRef: pay.receiptNumber,
            createdBy: ownerId,
          },
        ],
        { session, ordered: true },
      );
    });

    const afterPay = await CustomerPaymentModel.findById(pay._id).lean();
    expect(afterPay?.amountMinor).toBe(500_000);
    expect(afterPay?.allocatedTotalMinor).toBe(300_000);
    expect(afterPay?.allocations).toHaveLength(1);
    expect(afterPay?.unallocatedAdvanceMinor).toBe(0);
    expect(afterPay?.status).toBe('REVERSED');

    const ledgerSum = (
      await CustomerLedgerEntryModel.find({ shopId, customerId: customer._id }).lean()
    ).reduce((acc, e) => acc + e.signedAmountMinor, 0);
    const openRecSum = (
      await CustomerReceivableModel.find({ shopId, customerId: customer._id }).lean()
    ).reduce((acc, r) => acc + r.outstandingMinor, 0);
    const activeAdvSum = (
      await CustomerPaymentModel.find({
        shopId,
        customerId: customer._id,
        status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
      }).lean()
    ).reduce((acc, p) => acc + p.unallocatedAdvanceMinor, 0);
    expect(ledgerSum).toBe(300_000);
    expect(ledgerSum).toBe(openRecSum - activeAdvSum);
  });

  it('Audit 2: allows legitimate multi-entry source docs in CustomerLedgerEntry while blocking duplicates', async () => {
    const shopId = oid();
    const userId = oid();
    const customer = await createBaseCustomer({ shopId, createdBy: userId });
    const payId = oid();

    // Same paymentId legitimately produces CUSTOMER_PAYMENT, CUSTOMER_ADVANCE, and PAYMENT_REVERSAL
    await CustomerLedgerEntryModel.create([
      {
        shopId,
        customerId: customer._id,
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -100_000,
        entryDate: '2026-12-01',
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId: payId,
        sourceDocRef: 'RCP-2627-000201',
        createdBy: userId,
      },
      {
        shopId,
        customerId: customer._id,
        entryType: 'CUSTOMER_ADVANCE',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -50_000,
        entryDate: '2026-12-01',
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId: payId,
        sourceDocRef: 'RCP-2627-000201',
        createdBy: userId,
      },
      {
        shopId,
        customerId: customer._id,
        entryType: 'PAYMENT_REVERSAL',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 150_000,
        entryDate: '2026-12-02',
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId: payId,
        sourceDocRef: 'RCP-2627-000201',
        createdBy: userId,
      },
    ]);

    // Multiple distinct CREDIT_ADJUSTMENT entries coexist using distinct adjustment sourceDocIds
    await CustomerLedgerEntryModel.create([
      {
        shopId,
        customerId: customer._id,
        entryType: 'CREDIT_ADJUSTMENT',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -1_000,
        entryDate: '2026-12-03',
        sourceDocType: 'CUSTOMER_ADJUSTMENT',
        sourceDocId: oid(),
        sourceDocRef: 'ADJ-2627-000001',
        createdBy: userId,
      },
      {
        shopId,
        customerId: customer._id,
        entryType: 'CREDIT_ADJUSTMENT',
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: 2_500,
        entryDate: '2026-12-04',
        sourceDocType: 'CUSTOMER_ADJUSTMENT',
        sourceDocId: oid(),
        sourceDocRef: 'ADJ-2627-000002',
        createdBy: userId,
      },
    ]);
    expect(
      await CustomerLedgerEntryModel.countDocuments({ shopId, customerId: customer._id }),
    ).toBe(5);
  });

  it('Audit 3: enforces CustomerAllocationEvent idempotency, multi-event support, and all Mongoose write guards', async () => {
    const shopId = oid();
    const userId = oid();
    const customer = await createBaseCustomer({ shopId, createdBy: userId });
    const paymentId = oid();

    // Invalid conservation rejected
    await expect(
      CustomerAllocationEventModel.create({
        shopId,
        paymentId,
        customerId: customer._id,
        idempotencyKey: 'evt-bad-001',
        requestHash: 'h',
        allocations: [
          {
            receivableId: oid(),
            receivableNumber: 'REC-1',
            allocatedMinor: 500,
            allocatedAt: new Date(),
          },
        ],
        allocatedTotalMinor: 500,
        resultingAllocatedTotalMinor: 400,
        resultingUnallocatedAdvanceMinor: 0,
        responseSnapshot: {},
        allocatedBy: userId,
      }),
    ).rejects.toThrow(/resultingAllocatedTotalMinor/i);

    const e1 = await CustomerAllocationEventModel.create({
      shopId,
      paymentId,
      customerId: customer._id,
      idempotencyKey: 'evt-key-001',
      requestHash: 'h1',
      allocations: [
        {
          receivableId: oid(),
          receivableNumber: 'REC-1',
          allocatedMinor: 2000,
          allocatedAt: new Date(),
        },
      ],
      allocatedTotalMinor: 2000,
      resultingAllocatedTotalMinor: 2000,
      resultingUnallocatedAdvanceMinor: 3000,
      responseSnapshot: { ok: 1 },
      allocatedBy: userId,
    });
    // Distinct legitimate allocation on same payment succeeds
    await CustomerAllocationEventModel.create({
      shopId,
      paymentId,
      customerId: customer._id,
      idempotencyKey: 'evt-key-002',
      requestHash: 'h2',
      allocations: [
        {
          receivableId: oid(),
          receivableNumber: 'REC-2',
          allocatedMinor: 3000,
          allocatedAt: new Date(),
        },
      ],
      allocatedTotalMinor: 3000,
      resultingAllocatedTotalMinor: 5000,
      resultingUnallocatedAdvanceMinor: 0,
      responseSnapshot: { ok: 2 },
      allocatedBy: userId,
    });
    // Duplicate idempotencyKey on same payment blocked
    await expect(
      CustomerAllocationEventModel.create({
        shopId,
        paymentId,
        customerId: customer._id,
        idempotencyKey: 'evt-key-001',
        requestHash: 'h1',
        allocations: [
          {
            receivableId: oid(),
            receivableNumber: 'REC-1',
            allocatedMinor: 2000,
            allocatedAt: new Date(),
          },
        ],
        allocatedTotalMinor: 2000,
        resultingAllocatedTotalMinor: 2000,
        resultingUnallocatedAdvanceMinor: 3000,
        responseSnapshot: { ok: 1 },
        allocatedBy: userId,
      }),
    ).rejects.toThrow(/duplicate key/i);
    // Same key on different payment allowed
    await CustomerAllocationEventModel.create({
      shopId,
      paymentId: oid(),
      customerId: customer._id,
      idempotencyKey: 'evt-key-001',
      requestHash: 'h1',
      allocations: [
        {
          receivableId: oid(),
          receivableNumber: 'REC-3',
          allocatedMinor: 1000,
          allocatedAt: new Date(),
        },
      ],
      allocatedTotalMinor: 1000,
      resultingAllocatedTotalMinor: 1000,
      resultingUnallocatedAdvanceMinor: 0,
      responseSnapshot: { ok: 3 },
      allocatedBy: userId,
    });

    // Block every supported Mongoose mutation API
    const loaded = await CustomerAllocationEventModel.findById(e1._id);
    loaded!.requestHash = 'tampered';
    await expect(loaded!.save()).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAllocationEventModel.updateMany({ shopId }, { $set: { requestHash: 'x' } }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAllocationEventModel.findOneAndUpdate(
        { _id: e1._id },
        { $set: { requestHash: 'x' } },
      ),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAllocationEventModel.replaceOne({ _id: e1._id }, { requestHash: 'x' }),
    ).rejects.toThrow(/append-only/i);
    await expect(
      CustomerAllocationEventModel.findOneAndReplace({ _id: e1._id }, { requestHash: 'x' }),
    ).rejects.toThrow(/append-only/i);
    await expect(CustomerAllocationEventModel.deleteMany({ shopId })).rejects.toThrow(
      /append-only/i,
    );
    await expect(CustomerAllocationEventModel.findOneAndDelete({ _id: e1._id })).rejects.toThrow(
      /append-only/i,
    );
    await expect(
      CustomerAllocationEventModel.bulkWrite([
        { updateOne: { filter: { _id: e1._id }, update: { $set: { requestHash: 'x' } } } },
      ]),
    ).rejects.toThrow(/immutable/i);
  });

  it('Audit 4: rejects non-transactional lock/counter calls and serializes concurrent credit-limit race', async () => {
    const shopId = oid();
    const userId = oid();
    const customer = await createBaseCustomer({
      shopId,
      creditEnabled: true,
      creditLimitMinor: 10_000,
      createdBy: userId,
    });

    // Non-transactional session rejected at runtime
    const idleSession = await mongoose.startSession();
    try {
      await expect(
        lockCustomerInSession({ shopId, customerId: customer._id, session: idleSession }),
      ).rejects.toThrow(/active MongoDB transaction/i);
      await expect(
        nextCustomerDocNumber({
          shopId,
          financialYear: '2627',
          prefix: 'REC',
          session: idleSession,
        }),
      ).rejects.toThrow(/active MongoDB transaction/i);
    } finally {
      await idleSession.endSession();
    }

    // Seed initial ₹2,000 receivable
    await CustomerReceivableModel.create({
      shopId,
      customerId: customer._id,
      receivableNumber: 'REC-2627-000000',
      sourceType: 'OPENING_BALANCE',
      sourceDocId: customer._id,
      issueDate: '2026-12-01',
      dueDate: '2026-12-16',
      principalMinor: 2_000,
      outstandingMinor: 2_000,
      reason: 'Seed exposure',
      idempotencyKey: 'race-seed-001',
      requestHash: 'hash-seed',
      createdBy: userId,
    });

    // Two parallel ₹6,000 credit checkouts against ₹10,000 limit: strictly ONE must commit!
    const results = await Promise.allSettled(
      [1, 2].map((n) =>
        runInStrictTransaction(async (session) => {
          await lockCustomerInSession({ shopId, customerId: customer._id, session });
          const openRecs = await CustomerReceivableModel.find(
            { shopId, customerId: customer._id, status: { $in: ['OPEN', 'PARTIALLY_PAID'] } },
            { outstandingMinor: 1 },
            { session },
          ).lean();
          const currentExposure = openRecs.reduce((acc, r) => acc + r.outstandingMinor, 0);
          if (currentExposure + 6_000 > 10_000) {
            throw new Error('CREDIT_LIMIT_EXCEEDED');
          }
          await CustomerReceivableModel.create(
            [
              {
                shopId,
                customerId: customer._id,
                receivableNumber: `REC-2627-00000${n}`,
                sourceType: 'SALE',
                sourceDocId: oid(),
                issueDate: '2026-12-10',
                dueDate: '2026-12-25',
                principalMinor: 6_000,
                outstandingMinor: 6_000,
                idempotencyKey: `race-checkout-${n}`,
                requestHash: `hash-race-${n}`,
                createdBy: userId,
              },
            ],
            { session },
          );
        }),
      ),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const finalExposure = (
      await CustomerReceivableModel.find({ shopId, customerId: customer._id }).lean()
    ).reduce((acc, r) => acc + r.outstandingMinor, 0);
    expect(finalExposure).toBe(8_000);
  });

  it('Audit 5: verifies partial unique indexes on missing, null, empty, and valid values', async () => {
    const shopId = oid();
    const userId = oid();
    const customer = await createBaseCustomer({
      shopId,
      customerCode: 'CUST-P1',
      phone: '9823011501',
      createdBy: userId,
    });
    // Missing gstin & null gstin allowed
    await createBaseCustomer({
      shopId,
      customerCode: 'CUST-P2',
      phone: '9823011502',
      gstin: undefined,
      createdBy: userId,
    });
    await createBaseCustomer({
      shopId,
      customerCode: 'CUST-P3',
      phone: '9823011503',
      gstin: null,
      createdBy: userId,
    });
    // Empty string GSTIN rejected by validator
    await expect(
      createBaseCustomer({
        shopId,
        customerCode: 'CUST-P4',
        phone: '9823011504',
        gstin: '',
        createdBy: userId,
      }),
    ).rejects.toThrow(/GSTIN/i);

    // Multiple null/missing sourceDocId on MANUAL_UDHAAR allowed
    await CustomerReceivableModel.create([
      {
        shopId,
        customerId: customer._id,
        receivableNumber: 'REC-P-001',
        sourceType: 'MANUAL_UDHAAR',
        sourceDocId: null,
        issueDate: '2026-12-01',
        dueDate: '2026-12-16',
        principalMinor: 1_000,
        outstandingMinor: 1_000,
        reason: 'First manual entry',
        idempotencyKey: 'pidx-rec-1',
        requestHash: 'h1',
        createdBy: userId,
      },
      {
        shopId,
        customerId: customer._id,
        receivableNumber: 'REC-P-002',
        sourceType: 'MANUAL_UDHAAR',
        issueDate: '2026-12-01',
        dueDate: '2026-12-16',
        principalMinor: 2_000,
        outstandingMinor: 2_000,
        reason: 'Second manual entry',
        idempotencyKey: 'pidx-rec-2',
        requestHash: 'h2',
        createdBy: userId,
      },
    ]);

    // Missing/null payment references allowed; empty/whitespace-only rejected
    await CustomerPaymentModel.create([
      {
        shopId,
        customerId: customer._id,
        receiptNumber: 'RCP-P-001',
        paymentDate: '2026-12-01',
        method: 'UPI',
        verificationSource: 'MANUAL_ENTRY',
        status: 'RECORDED_MANUAL',
        amountMinor: 1_000,
        unallocatedAdvanceMinor: 1_000,
        normalizedReferenceNo: null,
        idempotencyKey: 'pidx-pay-1',
        requestHash: 'hp1',
        collectedBy: userId,
      },
      {
        shopId,
        customerId: customer._id,
        receiptNumber: 'RCP-P-002',
        paymentDate: '2026-12-01',
        method: 'UPI',
        verificationSource: 'MANUAL_ENTRY',
        status: 'RECORDED_MANUAL',
        amountMinor: 2_000,
        unallocatedAdvanceMinor: 2_000,
        idempotencyKey: 'pidx-pay-2',
        requestHash: 'hp2',
        collectedBy: userId,
      },
    ]);
    await expect(
      CustomerPaymentModel.create({
        shopId,
        customerId: customer._id,
        receiptNumber: 'RCP-P-003',
        paymentDate: '2026-12-01',
        method: 'UPI',
        verificationSource: 'MANUAL_ENTRY',
        status: 'RECORDED_MANUAL',
        amountMinor: 500,
        unallocatedAdvanceMinor: 500,
        normalizedReferenceNo: '   ',
        idempotencyKey: 'pidx-pay-3',
        requestHash: 'hp3',
        collectedBy: userId,
      }),
    ).rejects.toThrow(/non-empty string/i);
  });

  it('Audit 6 & 7: verifies cross-customer (same-shop) isolation and deep immutability across financial models', async () => {
    const shopA = oid();
    const userId = oid();
    const custA = await createBaseCustomer({
      shopId: shopA,
      customerCode: 'CUST-I1',
      phone: '9823011601',
      createdBy: userId,
    });
    const custB = await createBaseCustomer({
      shopId: shopA,
      customerCode: 'CUST-I2',
      phone: '9823011602',
      createdBy: userId,
    });

    const recA = await CustomerReceivableModel.create({
      shopId: shopA,
      customerId: custA._id,
      receivableNumber: 'REC-I-001',
      sourceType: 'SALE',
      sourceDocId: oid(),
      issueDate: '2026-12-01',
      dueDate: '2026-12-16',
      principalMinor: 4_000,
      outstandingMinor: 4_000,
      idempotencyKey: 'iso-cc-rec-1',
      requestHash: 'hi1',
      createdBy: userId,
    });
    const payA = await CustomerPaymentModel.create({
      shopId: shopA,
      customerId: custA._id,
      receiptNumber: 'RCP-I-001',
      paymentDate: '2026-12-01',
      method: 'CASH',
      verificationSource: 'CASH_COUNTER',
      status: 'RECORDED',
      amountMinor: 4_000,
      unallocatedAdvanceMinor: 4_000,
      idempotencyKey: 'iso-cc-pay-1',
      requestHash: 'hi2',
      collectedBy: userId,
    });

    // Cross-customer within the SAME shop rejected
    await expect(
      assertReceivablesOwnedByCustomer({
        shopId: shopA,
        customerId: custB._id,
        receivableIds: [recA._id],
      }),
    ).rejects.toThrow(/not belong/i);
    await expect(
      assertCustomerPaymentOwnedByCustomer({
        shopId: shopA,
        customerId: custB._id,
        paymentId: payA._id,
      }),
    ).rejects.toThrow(/not found/i);

    // Deep immutability checks on CustomerReceivable & CustomerPayment
    await expect(
      CustomerReceivableModel.updateOne({ _id: recA._id }, [{ $set: { principalMinor: 1 } }], {
        updatePipeline: true,
      }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      CustomerReceivableModel.findOneAndReplace({ _id: recA._id }, { principalMinor: 1 }),
    ).rejects.toThrow(/cannot be replaced/i);
    await expect(
      CustomerReceivableModel.bulkWrite([{ deleteOne: { filter: { _id: recA._id } } }]),
    ).rejects.toThrow(/cannot be deleted/i);
    await expect(
      CustomerPaymentModel.bulkWrite([
        {
          updateOne: {
            filter: { _id: payA._id },
            update: { $set: { allocations: [] } },
          },
        },
      ]),
    ).rejects.toThrow(/append-only/i);
  });
});
