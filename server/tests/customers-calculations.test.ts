import { describe, expect, it } from 'vitest';
import {
  createCustomerPaymentSchema,
  createCustomerSchema,
  customerLedgerEntryDtoSchema,
  DEFAULT_SHOP_CREDIT_POLICY,
} from '@dukaaniq/contracts';
import {
  allocateCustomerAdvance,
  allocateCustomerPayment,
  allocateProportionalReturnShares,
  assertCustomerArchivable,
  assertPaymentConservation,
  calculateCreditReturnAllocation,
  calculateCustomerAgingMetrics,
  calculateCustomerLedgerBalance,
  calculateGrossCreditExposure,
  calculateReceivableOutstanding,
  computeCustomerLedgerSignedAmount,
  computeOpeningBalancePosting,
  computeProportionalReturnMinor,
  deriveCustomerDueDate,
  evaluateCreditEligibility,
  formatCustomerDocNumber,
  normalizeCustomerPaymentRef,
  reconcileCustomerKhata,
} from '../src/modules/customers/calculations.js';
import { ROLE_PERMISSIONS, roleHasPermission } from '../src/modules/rbac/permissions.js';

describe('Milestone 19A — Document Numbering, Normalization & RBAC Contracts', () => {
  it('formats customer and Khata FY document numbers', () => {
    expect(formatCustomerDocNumber('CUST', 'GLOBAL', 42)).toBe('CUST-00042');
    expect(formatCustomerDocNumber('REC', '2627', 7)).toBe('REC-2627-000007');
    expect(formatCustomerDocNumber('RCP', '2627', 123)).toBe('RCP-2627-000123');
    expect(formatCustomerDocNumber('ADJ', '2627', 1)).toBe('ADJ-2627-000001');
    expect(() => formatCustomerDocNumber('REC', 'GLOBAL', 1)).toThrow();
    expect(() => formatCustomerDocNumber('RCP', '2627', 0)).toThrow();
  });

  it('normalizes payment references consistently', () => {
    expect(normalizeCustomerPaymentRef('  utr 5129 04412 ')).toBe('UTR512904412');
  });

  it('enforces finalized Phase 19 RBAC permission matrix', () => {
    // Owner-only permissions
    for (const perm of [
      'customers.policy.manage',
      'customers.opening_advance.create',
      'customers.payments.reverse',
      'customers.adjustments.create',
    ] as const) {
      expect(roleHasPermission('SHOP_OWNER', perm)).toBe(true);
      expect(roleHasPermission('MANAGER', perm)).toBe(false);
      expect(roleHasPermission('CASHIER', perm)).toBe(false);
    }

    // Manager + Owner operational permissions (Cashier denied)
    for (const perm of [
      'customers.manage',
      'customers.credit.limit.manage',
      'customers.ledger.read',
      'customers.udhaar.manual',
      'customers.credit.override',
      'customers.statements.export',
      'pos.discount.apply',
    ] as const) {
      expect(roleHasPermission('SHOP_OWNER', perm)).toBe(true);
      expect(roleHasPermission('MANAGER', perm)).toBe(true);
      expect(roleHasPermission('CASHIER', perm)).toBe(false);
    }

    // Cashier allowed permissions
    expect(roleHasPermission('CASHIER', 'customers.read')).toBe(true);
    expect(roleHasPermission('CASHIER', 'customers.credit.sell')).toBe(true);
    expect(roleHasPermission('CASHIER', 'customers.payments.collect')).toBe(true);
    expect(ROLE_PERMISSIONS.SHOP_OWNER.includes('customers.policy.manage')).toBe(true);
  });

  it('enforces default shop policy with non-unlimited null credit limit and manual Udhaar off', () => {
    expect(DEFAULT_SHOP_CREDIT_POLICY).toEqual({
      creditEnabledByDefault: false,
      defaultCreditLimitMinor: null,
      defaultCreditPeriodDays: 15,
      overdueGraceDays: 0,
      overdueAction: 'BLOCK',
      limitExceededAction: 'REQUIRE_OVERRIDE',
      allowStandaloneManualUdhaar: false,
    });
  });
});

describe('Milestone 19A — Ledger Sign Convention & Opening Balances (Decisions #5 & #9)', () => {
  it('computes signed amounts strictly under receivable-centric convention', () => {
    expect(
      computeCustomerLedgerSignedAmount({
        entryType: 'CREDIT_SALE',
        direction: 'DEBIT_RECEIVABLE',
        magnitudeMinor: 25_000,
      }),
    ).toBe(25_000);

    expect(
      computeCustomerLedgerSignedAmount({
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'CREDIT_RECEIVABLE',
        magnitudeMinor: 10_000,
      }),
    ).toBe(-10_000);

    // Reject zero amount, PAYMENT_ALLOCATION, and MEMO_NEUTRAL
    expect(() =>
      computeCustomerLedgerSignedAmount({
        entryType: 'PAYMENT_ALLOCATION',
        direction: 'CREDIT_RECEIVABLE',
        magnitudeMinor: 100,
      }),
    ).toThrow();
    expect(() =>
      computeCustomerLedgerSignedAmount({
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'MEMO_NEUTRAL',
        magnitudeMinor: 100,
      }),
    ).toThrow();
    expect(() =>
      computeCustomerLedgerSignedAmount({
        entryType: 'CREDIT_SALE',
        direction: 'DEBIT_RECEIVABLE',
        magnitudeMinor: 0,
      }),
    ).toThrow();
  });

  it('validates opening Baaki (positive) and opening Jama (negative) postings', () => {
    const zero = computeOpeningBalancePosting({ openingBalanceMinor: 0 });
    expect(zero.hasOpeningBalance).toBe(false);
    expect(zero.signedAmountMinor).toBe(0);
    expect(zero.countsAsCashCollection).toBe(false);

    const baaki = computeOpeningBalancePosting({
      openingBalanceMinor: 150_000,
      openingBalanceDirection: 'DEBIT_RECEIVABLE',
      openingBalanceReason: 'Migrated from paper khata page 12',
    });
    expect(baaki).toMatchObject({
      hasOpeningBalance: true,
      signedAmountMinor: 150_000,
      createsReceivable: true,
      createsOpeningAdvancePayment: false,
      countsAsCashCollection: false,
    });

    const jama = computeOpeningBalancePosting({
      openingBalanceMinor: 50_000,
      openingBalanceDirection: 'CREDIT_RECEIVABLE',
      openingBalanceReason: 'Advance deposit migrated from paper register',
    });
    expect(jama).toMatchObject({
      hasOpeningBalance: true,
      signedAmountMinor: -50_000,
      createsReceivable: false,
      createsOpeningAdvancePayment: true,
      countsAsCashCollection: false,
    });

    // Reject missing direction / reason
    expect(() => computeOpeningBalancePosting({ openingBalanceMinor: 10_000 })).toThrow();
    expect(() =>
      computeOpeningBalancePosting({
        openingBalanceMinor: 10_000,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
        openingBalanceReason: '',
      }),
    ).toThrow();
    expect(() =>
      computeOpeningBalancePosting({
        openingBalanceMinor: 0,
        openingBalanceDirection: 'DEBIT_RECEIVABLE',
      }),
    ).toThrow();
  });

  it('tracks chronological running Baaki and rejects zero-delta or mismatched-sign entries', () => {
    const summary = calculateCustomerLedgerBalance([
      { entryType: 'OPENING_BALANCE', direction: 'DEBIT_RECEIVABLE', signedAmountMinor: 380_000 },
      { entryType: 'CREDIT_SALE', direction: 'DEBIT_RECEIVABLE', signedAmountMinor: 520_000 },
      {
        entryType: 'CUSTOMER_PAYMENT',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -400_000,
      },
      { entryType: 'SALES_RETURN', direction: 'CREDIT_RECEIVABLE', signedAmountMinor: -45_000 },
      { entryType: 'PAYMENT_REVERSAL', direction: 'DEBIT_RECEIVABLE', signedAmountMinor: 400_000 },
    ]);

    expect(summary.totalDebitMinor).toBe(1_300_000);
    expect(summary.totalCreditMinor).toBe(445_000);
    expect(summary.balanceMinor).toBe(855_000);
    expect(summary.runningBalancesMinor).toEqual([380_000, 900_000, 500_000, 455_000, 855_000]);

    expect(() =>
      calculateCustomerLedgerBalance([
        { entryType: 'CREDIT_SALE', direction: 'DEBIT_RECEIVABLE', signedAmountMinor: 0 },
      ]),
    ).toThrow();
    expect(() =>
      calculateCustomerLedgerBalance([
        { entryType: 'CREDIT_SALE', direction: 'DEBIT_RECEIVABLE', signedAmountMinor: -100 },
      ]),
    ).toThrow();
    expect(() =>
      calculateCustomerLedgerBalance([
        { entryType: 'CUSTOMER_PAYMENT', direction: 'CREDIT_RECEIVABLE', signedAmountMinor: 100 },
      ]),
    ).toThrow();
  });

  it('validates Zod schemas for opening balance and zero-delta ledger rejection', () => {
    const badCreate = createCustomerSchema.safeParse({
      name: 'Ramesh Patel',
      phone: '9823011402',
      openingBalanceMinor: 5000,
    });
    expect(badCreate.success).toBe(false);

    const badZeroLedger = customerLedgerEntryDtoSchema.safeParse({
      id: '1',
      shopId: 's1',
      customerId: 'c1',
      entryType: 'CUSTOMER_PAYMENT',
      direction: 'CREDIT_RECEIVABLE',
      signedAmountMinor: 0,
      runningBalanceMinor: 0,
      currency: 'INR',
      entryDate: '2026-12-29',
      sourceDocType: 'CUSTOMER_PAYMENT',
      sourceDocId: 'p1',
      sourceDocRef: 'RCP-2627-000001',
      notes: null,
      createdByName: 'Owner',
      createdAt: '2026-12-29T10:00:00.000Z',
    });
    expect(badZeroLedger.success).toBe(false);
  });
});

describe('Milestone 19A — Gross Credit Exposure, Null Limit & Archival Guard (Decisions #2, #3, #6)', () => {
  it('blocks credit sales when credit limit is null (NOT unlimited) or 0', () => {
    const nullLimit = evaluateCreditEligibility({
      creditEnabled: true,
      customerCreditLimitMinor: null,
      shopDefaultCreditLimitMinor: null,
      customerCreditPeriodDays: null,
      shopDefaultCreditPeriodDays: 15,
      overdueGraceDays: 0,
      overdueAction: 'BLOCK',
      limitExceededAction: 'REQUIRE_OVERRIDE',
      asOfDate: '2026-12-29',
      openReceivables: [],
      unallocatedAdvancesMinor: [],
      requestedCreditMinor: 100,
    });
    expect(nullLimit.allowedWithoutOverride).toBe(false);
    expect(nullLimit.blockCode).toBe('CREDIT_LIMIT_NOT_CONFIGURED');
    expect(nullLimit.eligibility.availableCreditMinor).toBe(0);
    expect(nullLimit.requiresOverride).toBe(true);

    const zeroLimit = evaluateCreditEligibility({
      creditEnabled: true,
      customerCreditLimitMinor: 0,
      shopDefaultCreditLimitMinor: 500_000,
      customerCreditPeriodDays: 15,
      shopDefaultCreditPeriodDays: 15,
      overdueGraceDays: 0,
      overdueAction: 'BLOCK',
      limitExceededAction: 'BLOCK',
      asOfDate: '2026-12-29',
      openReceivables: [],
      unallocatedAdvancesMinor: [],
      requestedCreditMinor: 100,
    });
    expect(zeroLimit.allowedWithoutOverride).toBe(false);
    expect(zeroLimit.blockCode).toBe('CREDIT_LIMIT_EXCEEDED');
    expect(zeroLimit.eligibility.availableCreditMinor).toBe(0);
    expect(zeroLimit.requiresOverride).toBe(false);
  });

  it('uses gross outstanding receivables — unallocated advances do NOT free credit limit', () => {
    const exposure = calculateGrossCreditExposure({
      openReceivablesOutstandingMinor: [300_000, 200_000],
      unallocatedAdvancesMinor: [400_000],
      effectiveCreditLimitMinor: 500_000,
    });
    expect(exposure.grossOutstandingMinor).toBe(500_000);
    expect(exposure.unallocatedAdvanceMinor).toBe(400_000);
    expect(exposure.netBalanceMinor).toBe(100_000);
    // Even though net balance is ₹1,000, gross exposure is ₹5,000 === limit -> ₹0 available!
    expect(exposure.availableCreditMinor).toBe(0);

    const evalRes = evaluateCreditEligibility({
      creditEnabled: true,
      customerCreditLimitMinor: 500_000,
      shopDefaultCreditLimitMinor: null,
      customerCreditPeriodDays: 15,
      shopDefaultCreditPeriodDays: 15,
      overdueGraceDays: 0,
      overdueAction: 'BLOCK',
      limitExceededAction: 'REQUIRE_OVERRIDE',
      asOfDate: '2026-12-29',
      openReceivables: [
        { issueDate: '2026-12-20', dueDate: '2027-01-04', outstandingMinor: 500_000 },
      ],
      unallocatedAdvancesMinor: [400_000],
      requestedCreditMinor: 1,
    });
    expect(evalRes.allowedWithoutOverride).toBe(false);
    expect(evalRes.blockCode).toBe('CREDIT_LIMIT_EXCEEDED');
    expect(evalRes.requiresOverride).toBe(true);
  });

  it('blocks archival when gross outstanding receivable or unallocated advance is non-zero', () => {
    expect(() =>
      assertCustomerArchivable({ grossOutstandingMinor: 0, unallocatedAdvanceMinor: 0 }),
    ).not.toThrow();
    expect(() =>
      assertCustomerArchivable({ grossOutstandingMinor: 1, unallocatedAdvanceMinor: 0 }),
    ).toThrow(/archive/i);
    expect(() =>
      assertCustomerArchivable({ grossOutstandingMinor: 0, unallocatedAdvanceMinor: 1 }),
    ).toThrow(/archive/i);
  });
});

describe('Milestone 19A — Aging Buckets, Grace Period & Separate Invoice Age (Decision #8)', () => {
  it('computes dueDate anchor, grace period boundaries, and separate invoiceAgeDays', () => {
    expect(deriveCustomerDueDate({ issueDate: '2026-12-01', creditPeriodDays: 15 })).toBe(
      '2026-12-16',
    );
    expect(() =>
      deriveCustomerDueDate({
        issueDate: '2026-12-10',
        dueDate: '2026-12-09',
        creditPeriodDays: 15,
      }),
    ).toThrow();

    // Exactly on dueDate -> NOT overdue
    const onDue = calculateCustomerAgingMetrics({
      issueDate: '2026-12-01',
      creditPeriodDays: 15,
      asOfDate: '2026-12-16',
      overdueGraceDays: 3,
    });
    expect(onDue.daysPastDue).toBe(0);
    expect(onDue.invoiceAgeDays).toBe(15);
    expect(onDue.isOverdue).toBe(false);
    expect(onDue.dueStatus).toBe('DUE_SOON');
    expect(onDue.agingBucket).toBe('0_30');

    // Inside grace period (2 days past due, grace = 3)
    const inGrace = calculateCustomerAgingMetrics({
      issueDate: '2026-12-01',
      creditPeriodDays: 15,
      asOfDate: '2026-12-18',
      overdueGraceDays: 3,
    });
    expect(inGrace.daysPastDue).toBe(2);
    expect(inGrace.daysPastGrace).toBe(0);
    expect(inGrace.isOverdue).toBe(false);
    expect(inGrace.dueStatus).toBe('DUE_SOON');

    // Past grace period (4 days past due, grace = 3)
    const pastGrace = calculateCustomerAgingMetrics({
      issueDate: '2026-12-01',
      creditPeriodDays: 15,
      asOfDate: '2026-12-20',
      overdueGraceDays: 3,
    });
    expect(pastGrace.isOverdue).toBe(true);
    expect(pastGrace.daysPastGrace).toBe(1);
    expect(pastGrace.dueStatus).toBe('OVERDUE');
    expect(pastGrace.invoiceAgeDays).toBe(19);

    // Aging bucket boundaries: 30, 31, 60, 61, 90, 91
    const bucket = (days: number) =>
      calculateCustomerAgingMetrics({
        issueDate: '2026-01-01',
        dueDate: '2026-01-01',
        creditPeriodDays: 0,
        asOfDate: new Date(Date.UTC(2026, 0, 1 + days)).toISOString().slice(0, 10),
      }).agingBucket;
    expect(bucket(30)).toBe('0_30');
    expect(bucket(31)).toBe('31_60');
    expect(bucket(60)).toBe('31_60');
    expect(bucket(61)).toBe('61_90');
    expect(bucket(90)).toBe('61_90');
    expect(bucket(91)).toBe('90_PLUS');
  });
});

describe('Milestone 19A — Multi-Invoice Payment, Advance Allocation & Conservation', () => {
  const openReceivables = [
    {
      receivableId: 'r1',
      receivableNumber: 'REC-2627-000001',
      issueDate: '2026-11-01',
      dueDate: '2026-11-16',
      outstandingMinor: 300_000,
    },
    {
      receivableId: 'r2',
      receivableNumber: 'REC-2627-000002',
      issueDate: '2026-11-10',
      dueDate: '2026-11-25',
      outstandingMinor: 200_000,
    },
  ];

  it('allocates payments FIFO oldest-due first with leftover stored as unallocated advance', () => {
    const fifo = allocateCustomerPayment({
      paymentAmountMinor: 650_000,
      openReceivables: [openReceivables[1]!, openReceivables[0]!],
      autoAllocateFifo: true,
    });
    expect(fifo.allocatedTotalMinor).toBe(500_000);
    expect(fifo.unallocatedAdvanceMinor).toBe(150_000);
    expect(fifo.allocations.map((a) => [a.receivableId, a.allocatedMinor])).toEqual([
      ['r1', 300_000],
      ['r2', 200_000],
    ]);
    expect(() =>
      assertPaymentConservation({
        amountMinor: fifo.paymentAmountMinor,
        allocatedTotalMinor: fifo.allocatedTotalMinor,
        unallocatedAdvanceMinor: fifo.unallocatedAdvanceMinor,
      }),
    ).not.toThrow();
  });

  it('supports manual partial allocations and subsequent advance allocation bounds', () => {
    const manual = allocateCustomerPayment({
      paymentAmountMinor: 250_000,
      openReceivables,
      allocations: [{ receivableId: 'r2', amountMinor: 100_000 }],
    });
    expect(manual.allocatedTotalMinor).toBe(100_000);
    expect(manual.unallocatedAdvanceMinor).toBe(150_000);

    const adv = allocateCustomerAdvance({
      unallocatedAdvanceMinor: manual.unallocatedAdvanceMinor,
      previousAllocatedTotalMinor: manual.allocatedTotalMinor,
      openReceivables: [openReceivables[0]!, { ...openReceivables[1]!, outstandingMinor: 100_000 }],
      allocations: [{ receivableId: 'r2', amountMinor: 100_000 }],
    });
    expect(adv.allocatedNowMinor).toBe(100_000);
    expect(adv.resultingAllocatedTotalMinor).toBe(200_000);
    expect(adv.resultingUnallocatedAdvanceMinor).toBe(50_000);

    // Reject over-allocation of advance
    expect(() =>
      allocateCustomerAdvance({
        unallocatedAdvanceMinor: 50_000,
        previousAllocatedTotalMinor: 200_000,
        openReceivables,
        allocations: [{ receivableId: 'r1', amountMinor: 60_000 }],
      }),
    ).toThrow();

    // Reject duplicate-mode and cheque-without-ref in Zod contract
    expect(
      createCustomerPaymentSchema.safeParse({
        amountMinor: 10_000,
        method: 'CASH',
        autoAllocateFifo: true,
        allocations: [{ receivableId: 'r1', amountMinor: 5_000 }],
        idempotencyKey: 'pay-key-0001',
      }).success,
    ).toBe(false);
    expect(
      createCustomerPaymentSchema.safeParse({
        amountMinor: 10_000,
        method: 'CHEQUE',
        idempotencyKey: 'pay-key-0002',
      }).success,
    ).toBe(false);
  });

  it('enforces per-receivable conservation and detects inconsistent financial states', () => {
    expect(
      calculateReceivableOutstanding({
        principalMinor: 500_000,
        paidMinor: 200_000,
        returnedMinor: 100_000,
        adjustedDownMinor: 0,
      }),
    ).toEqual({
      outstandingMinor: 200_000,
      settledMinor: 300_000,
      status: 'PARTIALLY_PAID',
    });

    expect(
      calculateReceivableOutstanding({
        principalMinor: 500_000,
        paidMinor: 500_000,
        returnedMinor: 0,
        adjustedDownMinor: 0,
      }).status,
    ).toBe('SETTLED');

    expect(
      calculateReceivableOutstanding({
        principalMinor: 500_000,
        paidMinor: 0,
        returnedMinor: 0,
        adjustedDownMinor: 500_000,
        isWrittenOff: true,
      }).status,
    ).toBe('WRITTEN_OFF');

    // Over-settled receivable must throw
    expect(() =>
      calculateReceivableOutstanding({
        principalMinor: 100_000,
        paidMinor: 60_000,
        returnedMinor: 50_000,
        adjustedDownMinor: 0,
      }),
    ).toThrow();
  });

  it('reconciles universal ledger-to-subledger invariant accurately', () => {
    const rec = reconcileCustomerKhata({
      ledgerEntries: [
        { entryType: 'OPENING_BALANCE', direction: 'DEBIT_RECEIVABLE', signedAmountMinor: 100_000 },
        { entryType: 'CREDIT_SALE', direction: 'DEBIT_RECEIVABLE', signedAmountMinor: 60_000 },
        {
          entryType: 'CUSTOMER_PAYMENT',
          direction: 'CREDIT_RECEIVABLE',
          signedAmountMinor: -80_000,
        },
        {
          entryType: 'CUSTOMER_ADVANCE',
          direction: 'CREDIT_RECEIVABLE',
          signedAmountMinor: -25_000,
        },
      ],
      openReceivablesOutstandingMinor: [80_000],
      unallocatedAdvancesMinor: [25_000],
    });
    expect(rec.reconciled).toBe(true);
    expect(rec.ledgerBalanceMinor).toBe(55_000);
    expect(rec.subledgerBalanceMinor).toBe(55_000);
    expect(rec.discrepancyMinor).toBe(0);

    // Detect discrepancy
    const broken = reconcileCustomerKhata({
      ledgerEntries: [
        { entryType: 'CREDIT_SALE', direction: 'DEBIT_RECEIVABLE', signedAmountMinor: 100_000 },
      ],
      openReceivablesOutstandingMinor: [99_999],
      unallocatedAdvancesMinor: [],
    });
    expect(broken.reconciled).toBe(false);
    expect(broken.discrepancyMinor).toBe(1);
  });
});

describe('Milestone 19A — Return Priority, Split Sales & Last-Paisa Conservation (Decision #4)', () => {
  it('reduces unpaid receivable first, then handles ORIGINAL_METHOD or CUSTOMER_ADVANCE', () => {
    // Split sale: ₹1,000 (CASH ₹400 + CREDIT ₹600), customer paid ₹200 -> unpaid ₹400, total paid ₹600
    const cashExcess = calculateCreditReturnAllocation({
      totalReturnMinor: 55_000,
      receivableOutstandingMinor: 40_000,
      totalCollectedPaidMinor: 60_000,
      priorNonKhataRefundedMinor: 0,
      excessSettlement: 'ORIGINAL_METHOD',
    });
    expect(cashExcess).toEqual({
      totalReturnMinor: 55_000,
      khataAdjustmentMinor: 40_000,
      remainingEligibleMinor: 15_000,
      originalRefundPayoutMinor: 15_000,
      customerAdvanceCreatedMinor: 0,
      resultingReceivableOutstandingMinor: 0,
      settlementMode: 'ORIGINAL_METHOD',
    });

    const advanceExcess = calculateCreditReturnAllocation({
      totalReturnMinor: 55_000,
      receivableOutstandingMinor: 40_000,
      totalCollectedPaidMinor: 60_000,
      priorNonKhataRefundedMinor: 0,
      excessSettlement: 'CUSTOMER_ADVANCE',
    });
    expect(advanceExcess.originalRefundPayoutMinor).toBe(0);
    expect(advanceExcess.customerAdvanceCreatedMinor).toBe(15_000);
    expect(advanceExcess.khataAdjustmentMinor).toBe(40_000);

    // Block excess exceeding refundable non-credit collected amount
    expect(() =>
      calculateCreditReturnAllocation({
        totalReturnMinor: 55_000,
        receivableOutstandingMinor: 40_000,
        totalCollectedPaidMinor: 10_000,
        priorNonKhataRefundedMinor: 0,
        excessSettlement: 'CUSTOMER_ADVANCE',
      }),
    ).toThrow(/exceeds refundable/i);
  });

  it('conserves exact last paisa across partial line returns and proportional tender shares', () => {
    // 3 equal returns of ₹10.00 (1000 paise) across qty 3000 -> 333 + 333 + 334 = 1000
    const r1 = computeProportionalReturnMinor({
      originalMinor: 1000,
      alreadyReturnedMinor: 0,
      originalQtyMilli: 3000,
      alreadyReturnedQtyMilli: 0,
      returnQtyMilli: 1000,
    });
    const r2 = computeProportionalReturnMinor({
      originalMinor: 1000,
      alreadyReturnedMinor: r1,
      originalQtyMilli: 3000,
      alreadyReturnedQtyMilli: 1000,
      returnQtyMilli: 1000,
    });
    const r3 = computeProportionalReturnMinor({
      originalMinor: 1000,
      alreadyReturnedMinor: r1 + r2,
      originalQtyMilli: 3000,
      alreadyReturnedQtyMilli: 2000,
      returnQtyMilli: 1000,
    });
    expect([r1, r2, r3]).toEqual([333, 333, 334]);
    expect(r1 + r2 + r3).toBe(1000);

    // Hamilton largest-remainder proportional share conservation
    const shares = allocateProportionalReturnShares([100, 100, 100], 100);
    expect(shares).toEqual([34, 33, 33]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);

    expect(() => allocateProportionalReturnShares([100, 100], 201)).toThrow();
  });
});
