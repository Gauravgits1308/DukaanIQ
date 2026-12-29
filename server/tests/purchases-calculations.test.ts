import {
  createGoodsReceiptRequestSchema,
  createPurchaseInvoiceRequestSchema,
  createPurchaseOrderRequestSchema,
  createPurchaseReturnRequestSchema,
  createSupplierPaymentRequestSchema,
  createSupplierSchema,
  goodsReceiptLineInputSchema,
  optionalBankAccountSchema,
  optionalIfscSchema,
  procurementCounterSchema,
  purchaseOrderLineInputSchema,
  requiredIdempotencyKeySchema,
  supplierLedgerEntryDtoSchema,
  updateSupplierSchema,
} from '@dukaaniq/contracts';
import { describe, expect, it } from 'vitest';
import {
  allocateBillDiscountLargestRemainder,
  allocateSupplierPayment,
  calculateFreightTax,
  calculatePurchaseDocument,
  calculatePurchaseReturnDocument,
  calculatePurchaseReturnLine,
  calculateSupplierOutstandingFromLedger,
  computeGoodsReceiptLineQuantities,
  derivePurchaseOrderStatusFromReceipts,
  evaluateThreeWayMatch,
  formatProcurementDocNumber,
  getIndianFinancialYearCode,
  isInterStatePurchase,
  normalizeExternalRef,
  reconcileSupplierPayable,
} from '../src/modules/purchases/calculations.js';

describe('Milestone 18A — Kharidari Pure Calculation Helpers', () => {
  describe('FY numbering & normalization', () => {
    it('formats all 5 procurement document prefixes with 6-digit padding', () => {
      expect(formatProcurementDocNumber('PO', '2627', 1)).toBe('PO-2627-000001');
      expect(formatProcurementDocNumber('GRN', '2627', 148)).toBe('GRN-2627-000148');
      expect(formatProcurementDocNumber('PINV', '2627', 42)).toBe('PINV-2627-000042');
      expect(formatProcurementDocNumber('SPAY', '2627', 884)).toBe('SPAY-2627-000884');
      expect(formatProcurementDocNumber('PRET', '2627', 19)).toBe('PRET-2627-000019');
    });

    it('rejects invalid FY code or non-positive sequence', () => {
      expect(() => formatProcurementDocNumber('PO', '2026', 0)).toThrow();
      expect(() => formatProcurementDocNumber('PO', '26A7', 1)).toThrow();
    });

    it('computes Indian financial year code around Apr 1 IST boundary', () => {
      expect(getIndianFinancialYearCode(new Date('2026-03-31T18:29:59.000Z'))).toBe('2526');
      expect(getIndianFinancialYearCode(new Date('2026-03-31T18:30:00.000Z'))).toBe('2627');
    });

    it('normalizes vendor invoice and UTR references deterministically', () => {
      expect(normalizeExternalRef('  inv -  md  / 419 ')).toBe('INV - MD / 419');
    });
  });

  describe('Purchase GST, inclusive/exclusive, CGST/SGST/IGST & rounding', () => {
    it('calculates intra-state exclusive GST matching kharidari_4 arithmetic', () => {
      const result = calculatePurchaseDocument({
        shopTaxConfig: 'GST_REGULAR',
        shopState: 'Maharashtra',
        supplierState: 'Maharashtra',
        supplierGstin: '27AABCM4512F1Z5',
        items: [
          {
            productId: 'p-atta',
            qtyMilli: 30_000,
            unitCostMinor: 21800,
            gstPercent: 0,
            taxInclusive: false,
            lineDiscount: { type: 'FLAT', amountMinor: 15000 },
          },
          {
            productId: 'p-surf',
            qtyMilli: 24_000,
            unitCostMinor: 11200,
            gstPercent: 18,
            taxInclusive: false,
          },
          {
            productId: 'p-amul',
            qtyMilli: 60_000,
            unitCostMinor: 2450,
            gstPercent: 0,
            taxInclusive: false,
          },
        ],
        freightChargeMinor: 25000,
        freightGstPercent: 0,
      });

      expect(result.isInterState).toBe(false);
      expect(result.isItcEligibleHint).toBe(true);
      expect(result.subtotalMinor).toBe(1_069_800); // ₹10,698.00
      expect(result.totalDiscountMinor).toBe(15_000); // ₹150.00
      expect(result.totalTaxableMinor).toBe(1_079_800); // lines ₹10,548 + freight ₹250
      expect(result.totalCgstMinor).toBe(24_192); // ₹241.92
      expect(result.totalSgstMinor).toBe(24_192); // ₹241.92
      expect(result.totalIgstMinor).toBe(0);
      expect(result.totalTaxMinor).toBe(48_384); // ₹483.84
      expect(result.freight.totalMinor).toBe(25_000);
      expect(result.roundOffMinor).toBe(0);
      expect(result.grandTotalMinor).toBe(1_128_184); // ₹11,281.84
    });

    it('extracts GST-inclusive line amounts and routes odd paisa to SGST', () => {
      // ₹10.01 (1001p) inclusive @ 5% => taxable = round(100100/105) = 953p, tax = 48p (24/24)
      // ₹10.03 (1003p) inclusive @ 5% => taxable = round(100300/105) = 955p, tax = 48p
      // Find odd tax: ₹1.05 inclusive? 100p @ 5% => taxable = round(10000/105) = 95p, tax = 5p => CGST 2, SGST 3
      const result = calculatePurchaseDocument({
        shopTaxConfig: 'GST_REGULAR',
        shopState: 'Maharashtra',
        supplierState: 'Maharashtra',
        supplierGstin: '27AABCM4512F1Z5',
        items: [
          {
            productId: 'p1',
            qtyMilli: 1000,
            unitCostMinor: 100,
            gstPercent: 5,
            taxInclusive: true,
          },
        ],
      });

      const line = result.lines[0]!;
      expect(line.taxableMinor).toBe(95);
      expect(line.taxMinor).toBe(5);
      expect(line.cgstMinor).toBe(2);
      expect(line.sgstMinor).toBe(3);
      expect(line.cgstMinor + line.sgstMinor).toBe(line.taxMinor);
      expect(line.lineTotalMinor).toBe(100);
    });

    it('computes inter-state IGST and tracks supplier GST even for NON_GST shop', () => {
      expect(isInterStatePurchase('Maharashtra', 'Gujarat')).toBe(true);
      const result = calculatePurchaseDocument({
        shopTaxConfig: 'NON_GST',
        shopState: 'Maharashtra',
        supplierState: 'Gujarat',
        supplierGstin: '24AABCM4512F1Z5',
        items: [
          {
            productId: 'p1',
            qtyMilli: 2000,
            unitCostMinor: 5000,
            gstPercent: 12,
            taxInclusive: false,
          },
        ],
      });

      expect(result.isInterState).toBe(true);
      expect(result.isItcEligibleHint).toBe(false); // NON_GST shop cannot claim ITC
      expect(result.totalCgstMinor).toBe(0);
      expect(result.totalSgstMinor).toBe(0);
      expect(result.totalIgstMinor).toBe(1200);
      expect(result.grandTotalMinor).toBe(11_200);
    });

    it('allocates bill-level discounts deterministically via largest remainder', () => {
      // Three equal lines of 100p sharing 100p discount => 34, 33, 33 (tie goes to lowest index)
      const allocs = allocateBillDiscountLargestRemainder([100, 100, 100], 100);
      expect(allocs).toEqual([34, 33, 33]);
      expect(allocs.reduce((a, b) => a + b, 0)).toBe(100);

      const doc = calculatePurchaseDocument({
        shopTaxConfig: 'GST_REGULAR',
        shopState: 'Karnataka',
        supplierState: 'Karnataka',
        items: [
          {
            productId: 'a',
            qtyMilli: 1000,
            unitCostMinor: 1000,
            gstPercent: 5,
            taxInclusive: false,
          },
          {
            productId: 'b',
            qtyMilli: 1000,
            unitCostMinor: 1000,
            gstPercent: 18,
            taxInclusive: false,
          },
          {
            productId: 'c',
            qtyMilli: 1000,
            unitCostMinor: 1000,
            gstPercent: 12,
            taxInclusive: false,
          },
        ],
        billDiscount: { type: 'FLAT', amountMinor: 100 },
      });

      expect(doc.lines.map((l) => l.allocatedBillDiscountMinor)).toEqual([34, 33, 33]);
      expect(doc.billDiscountMinor).toBe(100);
    });

    it('supports configurable freight GST (default 0%, exclusive, and inclusive)', () => {
      const zero = calculateFreightTax({ freightChargeMinor: 25000, isInterState: false });
      expect(zero.taxMinor).toBe(0);
      expect(zero.totalMinor).toBe(25000);

      const excl = calculateFreightTax({
        freightChargeMinor: 10000,
        freightGstPercent: 18,
        isInterState: false,
      });
      expect(excl.taxableMinor).toBe(10000);
      expect(excl.cgstMinor).toBe(900);
      expect(excl.sgstMinor).toBe(900);
      expect(excl.totalMinor).toBe(11800);

      const incl = calculateFreightTax({
        freightChargeMinor: 11800,
        freightGstPercent: 18,
        freightTaxInclusive: true,
        isInterState: true,
      });
      expect(incl.taxableMinor).toBe(10000);
      expect(incl.igstMinor).toBe(1800);
      expect(incl.totalMinor).toBe(11800);
    });

    it('applies opt-in nearest-rupee half-up round-off accurately', () => {
      const up = calculatePurchaseDocument({
        shopTaxConfig: 'GST_REGULAR',
        shopState: 'Maharashtra',
        supplierState: 'Maharashtra',
        items: [
          {
            productId: 'p1',
            qtyMilli: 1000,
            unitCostMinor: 1050, // ₹10.50 -> rounds up to ₹11.00 (+50p)
            gstPercent: 0,
            taxInclusive: false,
          },
        ],
        enableRoundOff: true,
      });
      expect(up.roundOffMinor).toBe(50);
      expect(up.grandTotalMinor).toBe(1100);

      const down = calculatePurchaseDocument({
        shopTaxConfig: 'GST_REGULAR',
        shopState: 'Maharashtra',
        supplierState: 'Maharashtra',
        items: [
          {
            productId: 'p1',
            qtyMilli: 1000,
            unitCostMinor: 1049, // ₹10.49 -> rounds down to ₹10.00 (-49p)
            gstPercent: 0,
            taxInclusive: false,
          },
        ],
        enableRoundOff: true,
      });
      expect(down.roundOffMinor).toBe(-49);
      expect(down.grandTotalMinor).toBe(1000);
    });
  });

  describe('GRN quantity reconciliation & PO status derivation', () => {
    it('handles partial GRN with damaged/rejected exclusion and missing backorder', () => {
      const res = computeGoodsReceiptLineQuantities({
        orderedQtyMilli: 100_000,
        alreadyAcceptedQtyMilli: 40_000,
        receivedQtyMilli: 50_000,
        acceptedQtyMilli: 47_000,
        damagedRejectedQtyMilli: 3_000,
      });

      expect(res.sellableStockAddMilli).toBe(47_000); // damaged 3 excluded
      expect(res.missingQtyMilli).toBe(10_000); // 60 remaining - 50 received
      expect(res.remainingOrderedAfterMilli).toBe(13_000); // 60 remaining - 47 accepted
      expect(res.excessQtyMilli).toBe(0);
    });

    it('supports direct GRN without PO (orderedQtyMilli: null)', () => {
      const res = computeGoodsReceiptLineQuantities({
        orderedQtyMilli: null,
        receivedQtyMilli: 25_000,
        acceptedQtyMilli: 24_000,
        damagedRejectedQtyMilli: 1_000,
      });
      expect(res.sellableStockAddMilli).toBe(24_000);
      expect(res.missingQtyMilli).toBe(0);
      expect(res.excessQtyMilli).toBe(0);
    });

    it('rejects excess delivery by default and permits explicit override with reason', () => {
      expect(() =>
        computeGoodsReceiptLineQuantities({
          orderedQtyMilli: 50_000,
          receivedQtyMilli: 52_000,
          acceptedQtyMilli: 52_000,
          damagedRejectedQtyMilli: 0,
        }),
      ).toThrow(/override/i);

      const overridden = computeGoodsReceiptLineQuantities({
        orderedQtyMilli: 50_000,
        receivedQtyMilli: 52_000,
        acceptedQtyMilli: 52_000,
        damagedRejectedQtyMilli: 0,
        allowExcessOverride: true,
        excessOverrideReason: 'Wholesale sack rounding accepted by manager',
      });
      expect(overridden.excessQtyMilli).toBe(2_000);
      expect(overridden.sellableStockAddMilli).toBe(52_000);
    });

    it('rejects mismatched received vs accepted + damaged quantities', () => {
      expect(() =>
        computeGoodsReceiptLineQuantities({
          orderedQtyMilli: 10_000,
          receivedQtyMilli: 10_000,
          acceptedQtyMilli: 8_000,
          damagedRejectedQtyMilli: 1_000,
        }),
      ).toThrow(/equal received/i);
    });

    it('derives PO status across CONFIRMED, PARTIALLY_RECEIVED, and RECEIVED', () => {
      expect(
        derivePurchaseOrderStatusFromReceipts([
          { orderedQtyMilli: 10_000, receivedAcceptedQtyMilli: 0 },
          { orderedQtyMilli: 5_000, receivedAcceptedQtyMilli: 0 },
        ]),
      ).toBe('CONFIRMED');

      expect(
        derivePurchaseOrderStatusFromReceipts([
          { orderedQtyMilli: 10_000, receivedAcceptedQtyMilli: 10_000 },
          { orderedQtyMilli: 5_000, receivedAcceptedQtyMilli: 2_000 },
        ]),
      ).toBe('PARTIALLY_RECEIVED');

      expect(
        derivePurchaseOrderStatusFromReceipts([
          { orderedQtyMilli: 10_000, receivedAcceptedQtyMilli: 10_000 },
          { orderedQtyMilli: 5_000, receivedAcceptedQtyMilli: 5_000 },
        ]),
      ).toBe('RECEIVED');
    });
  });

  describe('3-way match evaluation', () => {
    it('classifies DIRECT_BILL, MATCHED, MISMATCH_QTY, MISMATCH_PRICE with tolerance', () => {
      expect(evaluateThreeWayMatch({ hasPoOrGrn: false, lines: [] }).matchStatus).toBe(
        'DIRECT_BILL',
      );

      expect(
        evaluateThreeWayMatch({
          hasPoOrGrn: true,
          unitCostToleranceMinor: 100,
          lines: [
            {
              productId: 'p1',
              poOrderedQtyMilli: 10_000,
              poUnitCostMinor: 20_000,
              grnAcceptedQtyMilli: 10_000,
              invoicedQtyMilli: 10_000,
              invoicedUnitCostMinor: 20_050, // within ₹1 tolerance
            },
          ],
        }).matchStatus,
      ).toBe('MATCHED');

      expect(
        evaluateThreeWayMatch({
          hasPoOrGrn: true,
          lines: [
            {
              productId: 'p1',
              poOrderedQtyMilli: 10_000,
              poUnitCostMinor: 20_000,
              grnAcceptedQtyMilli: 8_000,
              invoicedQtyMilli: 10_000,
              invoicedUnitCostMinor: 20_000,
            },
          ],
        }).matchStatus,
      ).toBe('MISMATCH_QTY');

      expect(
        evaluateThreeWayMatch({
          hasPoOrGrn: true,
          unitCostToleranceMinor: 50,
          lines: [
            {
              productId: 'p1',
              poOrderedQtyMilli: 10_000,
              poUnitCostMinor: 20_000,
              grnAcceptedQtyMilli: 10_000,
              invoicedQtyMilli: 10_000,
              invoicedUnitCostMinor: 20_200,
            },
          ],
        }).matchStatus,
      ).toBe('MISMATCH_PRICE');
    });
  });

  describe('Supplier payment allocation & ledger reconciliation', () => {
    it('allocates partial & multi-invoice payments and leaves unallocated advance', () => {
      const result = allocateSupplierPayment({
        paymentAmountMinor: 50_000, // ₹500
        invoices: [
          { invoiceId: 'inv-1', grandTotalMinor: 30_000, paidMinor: 10_000, creditedMinor: 0 }, // due 20000
          { invoiceId: 'inv-2', grandTotalMinor: 40_000, paidMinor: 0, creditedMinor: 5_000 }, // due 35000
        ],
        allocations: [
          { invoiceId: 'inv-1', amountMinor: 20_000 }, // settles inv-1
          { invoiceId: 'inv-2', amountMinor: 20_000 }, // partial on inv-2
        ],
      });

      expect(result.allocatedTotalMinor).toBe(40_000);
      expect(result.unallocatedAdvanceMinor).toBe(10_000);
      expect(result.updatedInvoices[0]).toEqual({
        invoiceId: 'inv-1',
        allocatedMinor: 20_000,
        newPaidMinor: 30_000,
        newOutstandingMinor: 0,
        newPaymentStatus: 'PAID',
      });
      expect(result.updatedInvoices[1]).toEqual({
        invoiceId: 'inv-2',
        allocatedMinor: 20_000,
        newPaidMinor: 20_000,
        newOutstandingMinor: 15_000,
        newPaymentStatus: 'PARTIAL',
      });
    });

    it('rejects overpayment of an invoice and over-allocation of a payment', () => {
      expect(() =>
        allocateSupplierPayment({
          paymentAmountMinor: 50_000,
          invoices: [
            { invoiceId: 'inv-1', grandTotalMinor: 20_000, paidMinor: 5_000, creditedMinor: 0 },
          ],
          allocations: [{ invoiceId: 'inv-1', amountMinor: 16_000 }],
        }),
      ).toThrow(/exceeds outstanding/i);

      expect(() =>
        allocateSupplierPayment({
          paymentAmountMinor: 10_000,
          invoices: [
            { invoiceId: 'inv-1', grandTotalMinor: 20_000, paidMinor: 0, creditedMinor: 0 },
          ],
          allocations: [{ invoiceId: 'inv-1', amountMinor: 15_000 }],
        }),
      ).toThrow(/exceed payment amount/i);
    });

    it('reconciles immutable supplier ledger entries strictly against open invoices minus advances', () => {
      const entries = [
        { direction: 'CREDIT_PAYABLE' as const, signedAmountMinor: 100_000 }, // opening balance
        { direction: 'CREDIT_PAYABLE' as const, signedAmountMinor: 482_800 }, // invoice 1
        { direction: 'DEBIT_PAYABLE' as const, signedAmountMinor: -200_000 }, // partial payment
        { direction: 'DEBIT_PAYABLE' as const, signedAmountMinor: -43_600 }, // return debit note
        { direction: 'DEBIT_PAYABLE' as const, signedAmountMinor: -50_000 }, // unallocated advance
      ];

      const summary = calculateSupplierOutstandingFromLedger(entries);
      expect(summary.totalCreditPayableMinor).toBe(582_800);
      expect(summary.totalDebitPayableMinor).toBe(293_600);
      expect(summary.outstandingMinor).toBe(289_200);
      expect(summary.position).toBe('PAYABLE');

      // Open invoices after allocated payments/returns = 100000 + (482800 - 200000 - 43600) = 339200
      // Minus unallocated advance 50000 = 289200
      const rec = reconcileSupplierPayable({
        ledgerEntries: entries,
        openInvoiceOutstandingsMinor: [100_000, 239_200],
        unallocatedAdvanceMinor: 50_000,
      });
      expect(rec.reconciled).toBe(true);
      expect(rec.discrepancyMinor).toBe(0);
    });

    it('rejects inconsistent ledger direction and sign', () => {
      expect(() =>
        calculateSupplierOutstandingFromLedger([
          { direction: 'DEBIT_PAYABLE', signedAmountMinor: 100 },
        ]),
      ).toThrow(/cannot have a positive/i);
    });
  });

  describe('Purchase return proportional reversal & final-unit remainder', () => {
    it('returns three equal partials summing strictly to the original billed total', () => {
      const base = {
        grnLineIndex: 0,
        productId: 'p1',
        stockAction: 'RESTOCK_DEDUCT' as const,
        originalQtyMilli: 3_000,
        originalTaxableMinor: 100, // odd split across 3 units
        originalCgstMinor: 2,
        originalSgstMinor: 3,
        originalIgstMinor: 0,
        originalLineTotalMinor: 105,
      };

      const r1 = calculatePurchaseReturnLine({
        ...base,
        alreadyReturnedQtyMilli: 0,
        returnQtyMilli: 1_000,
      });
      const r2 = calculatePurchaseReturnLine({
        ...base,
        alreadyReturnedQtyMilli: 1_000,
        returnQtyMilli: 1_000,
        alreadyReturnedTaxableMinor: r1.taxableMinor,
        alreadyReturnedCgstMinor: r1.cgstMinor,
        alreadyReturnedSgstMinor: r1.sgstMinor,
        alreadyReturnedIgstMinor: r1.igstMinor,
        alreadyReturnedTotalMinor: r1.lineTotalMinor,
      });
      const r3 = calculatePurchaseReturnLine({
        ...base,
        alreadyReturnedQtyMilli: 2_000,
        returnQtyMilli: 1_000,
        alreadyReturnedTaxableMinor: r1.taxableMinor + r2.taxableMinor,
        alreadyReturnedCgstMinor: r1.cgstMinor + r2.cgstMinor,
        alreadyReturnedSgstMinor: r1.sgstMinor + r2.sgstMinor,
        alreadyReturnedIgstMinor: r1.igstMinor + r2.igstMinor,
        alreadyReturnedTotalMinor: r1.lineTotalMinor + r2.lineTotalMinor,
      });

      expect(r1.taxableMinor + r2.taxableMinor + r3.taxableMinor).toBe(100);
      expect(r1.cgstMinor + r2.cgstMinor + r3.cgstMinor).toBe(2);
      expect(r1.sgstMinor + r2.sgstMinor + r3.sgstMinor).toBe(3);
      expect(r1.lineTotalMinor + r2.lineTotalMinor + r3.lineTotalMinor).toBe(105);
    });

    it('separates RESTOCK_DEDUCT vs REJECTED_AT_DOCK inventory deductions', () => {
      const doc = calculatePurchaseReturnDocument({
        lines: [
          {
            grnLineIndex: 0,
            productId: 'p1',
            stockAction: 'RESTOCK_DEDUCT',
            originalQtyMilli: 10_000,
            alreadyReturnedQtyMilli: 0,
            returnQtyMilli: 2_000,
            originalTaxableMinor: 100_000,
            originalCgstMinor: 2_500,
            originalSgstMinor: 2_500,
            originalIgstMinor: 0,
            originalLineTotalMinor: 105_000,
          },
          {
            grnLineIndex: 1,
            productId: 'p2',
            stockAction: 'REJECTED_AT_DOCK',
            originalQtyMilli: 3_000,
            alreadyReturnedQtyMilli: 0,
            returnQtyMilli: 3_000,
            originalTaxableMinor: 30_000,
            originalCgstMinor: 0,
            originalSgstMinor: 0,
            originalIgstMinor: 0,
            originalLineTotalMinor: 30_000,
          },
        ],
      });

      expect(doc.totalSellableStockDeductMilli).toBe(2_000); // dock-rejected line does not deduct sellable stock
      expect(doc.totalTaxableMinor).toBe(50_000);
      expect(doc.totalTaxMinor).toBe(1_000);
      expect(doc.grandTotalMinor).toBe(51_000);
    });
  });
});

describe('Milestone 18A — Kharidari Zod 4 Shared Contracts', () => {
  it('validates supplier create/update schemas including GSTIN, IFSC, bank & immutable opening balance', () => {
    const parsed = createSupplierSchema.parse({
      businessName: 'Mahalakshmi Distributors',
      contactPerson: 'Suresh Kulkarni',
      phone: '+91 98220 44112',
      gstin: '27aabcm4512f1z5',
      state: 'Maharashtra',
      pincode: '411038',
      bankAccountNumber: '1234 5678 9012',
      bankIfsc: 'hdfc0001234',
      openingBalanceMinor: 3_570_000,
    });
    expect(parsed.phone).toBe('9822044112');
    expect(parsed.gstin).toBe('27AABCM4512F1Z5');
    expect(parsed.bankAccountNumber).toBe('123456789012');
    expect(parsed.bankIfsc).toBe('HDFC0001234');

    expect(optionalIfscSchema.safeParse('BADIFSC').success).toBe(false);
    expect(optionalBankAccountSchema.safeParse('123').success).toBe(false);
    expect(
      createSupplierSchema.safeParse({
        businessName: 'Bad GST',
        contactPerson: 'Test',
        phone: '9822044112',
        gstin: 'INVALID123',
        state: 'Maharashtra',
      }).success,
    ).toBe(false);

    // openingBalanceMinor is NOT allowed on update schema
    const updateKeys = Object.keys(updateSupplierSchema.shape);
    expect(updateKeys).not.toContain('openingBalanceMinor');
  });

  it('validates PO & GRN line rules including nullable batch metadata, direct GRN and excess override', () => {
    expect(
      purchaseOrderLineInputSchema.safeParse({
        productId: 'p1',
        quantity: 2.5,
        unitCostMinor: 12000,
        gstPercent: 5,
        hsnCode: '1006',
      }).success,
    ).toBe(true);

    expect(
      purchaseOrderLineInputSchema.safeParse({
        productId: 'p1',
        quantity: 1,
        unitCostMinor: 1000,
        hsnCode: '123', // invalid HSN length
      }).success,
    ).toBe(false);

    expect(
      createPurchaseOrderRequestSchema.safeParse({
        supplierId: 'sup-1',
        items: [{ productId: 'p1', quantity: 10, unitCostMinor: 5000 }],
        freightGstPercent: 18,
        idempotencyKey: 'po-req-00001',
      }).success,
    ).toBe(true);

    expect(
      goodsReceiptLineInputSchema.safeParse({
        productId: 'p1',
        receivedQty: 10,
        acceptedQty: 8,
        damagedRejectedQty: 2,
        unitCostMinor: 5000,
        batchNo: 'B-2026-01',
        mfgDate: '2026-01-10',
        expiryDate: '2027-01-09',
      }).success,
    ).toBe(true);

    // Expiry before mfg must fail
    expect(
      goodsReceiptLineInputSchema.safeParse({
        productId: 'p1',
        receivedQty: 10,
        acceptedQty: 10,
        unitCostMinor: 5000,
        mfgDate: '2026-05-01',
        expiryDate: '2026-04-01',
      }).success,
    ).toBe(false);

    // Excess override requires reason
    expect(
      goodsReceiptLineInputSchema.safeParse({
        productId: 'p1',
        receivedQty: 10,
        acceptedQty: 10,
        unitCostMinor: 5000,
        allowExcessOverride: true,
      }).success,
    ).toBe(false);

    const directGrn = createGoodsReceiptRequestSchema.parse({
      supplierId: 'sup-1',
      poId: null,
      receivedDate: '2026-12-28',
      items: [{ productId: 'p1', receivedQty: 5, acceptedQty: 5, unitCostMinor: 1000 }],
      idempotencyKey: 'grn-direct-001',
    });
    expect(directGrn.poId).toBeNull();
    expect(directGrn.updateProductPurchasePrice).toBe(false);
  });

  it('validates invoice, payment, return, ledger, counter and idempotency schemas', () => {
    expect(
      createPurchaseInvoiceRequestSchema.safeParse({
        supplierId: 'sup-1',
        supplierInvoiceNo: 'INV-MD-419',
        invoiceDate: '2026-12-24',
        dueDate: '2026-12-20', // before invoice date -> invalid
        items: [{ productId: 'p1', quantity: 1, unitCostMinor: 1000 }],
        idempotencyKey: 'pinv-00001',
      }).success,
    ).toBe(false);

    expect(
      createSupplierPaymentRequestSchema.safeParse({
        supplierId: 'sup-1',
        paymentType: 'ADVANCE',
        paymentMethod: 'UPI',
        amountMinor: 50_000,
        paymentDate: '2026-12-28',
        allocations: [{ invoiceId: 'inv-1', amountMinor: 10_000 }],
        idempotencyKey: 'spay-00001',
      }).success,
    ).toBe(false);

    expect(
      createSupplierPaymentRequestSchema.safeParse({
        supplierId: 'sup-1',
        paymentType: 'PARTIAL',
        paymentMethod: 'BANK_TRANSFER',
        amountMinor: 50_000,
        paymentDate: '2026-12-28',
        referenceNo: 'NEFT123456',
        allocations: [{ invoiceId: 'inv-1', amountMinor: 60_000 }],
        idempotencyKey: 'spay-00002',
      }).success,
    ).toBe(false);

    expect(
      createPurchaseReturnRequestSchema.safeParse({
        supplierId: 'sup-1',
        grnId: 'grn-1',
        returnDate: '2026-12-28',
        reason: 'DAMAGED',
        items: [
          {
            grnLineIndex: 0,
            productId: 'p1',
            returnQty: 2,
            stockAction: 'RESTOCK_DEDUCT',
          },
        ],
        idempotencyKey: 'pret-00001',
      }).success,
    ).toBe(true);

    expect(
      supplierLedgerEntryDtoSchema.safeParse({
        id: 'led-1',
        shopId: 'shop-1',
        supplierId: 'sup-1',
        entryType: 'SUPPLIER_PAYMENT',
        direction: 'DEBIT_PAYABLE',
        signedAmountMinor: 500, // wrong sign!
        runningBalanceMinor: 500,
        currency: 'INR',
        entryDate: '2026-12-28',
        sourceDocType: 'SUPPLIER_PAYMENT',
        sourceDocId: 'pay-1',
        sourceDocRef: 'SPAY-2627-000001',
        notes: null,
        createdAt: '2026-12-28T05:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      procurementCounterSchema.safeParse({
        shopId: 'shop-1',
        financialYear: '2627',
        prefix: 'GRN',
        seq: 148,
      }).success,
    ).toBe(true);

    expect(requiredIdempotencyKeySchema.safeParse('short').success).toBe(false);
    expect(requiredIdempotencyKeySchema.safeParse('bad key with spaces').success).toBe(false);
  });
});
