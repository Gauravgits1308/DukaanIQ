import { describe, expect, it } from 'vitest';
import {
  billCalculationResultSchema,
  checkoutRequestSchema,
  createReturnRequestSchema,
  DEFAULT_CASHIER_MAX_DISCOUNT_BPS,
  optionalHsnCodeSchema,
  paymentTenderInputSchema,
} from '@dukaaniq/contracts';
import {
  allocateBillDiscountLargestRemainder,
  calculatePosBill,
  computeLineGrossMinor,
  formatInvoiceNumber,
  getIndianFinancialYearCode,
  resolveDiscountMinor,
  roundDivHalfUp,
} from '../src/modules/pos/gst.js';

describe('POS GST Engine — Integer Paise Arithmetic', () => {
  it('performs exact BigInt half-up division and line gross calculations', () => {
    expect(roundDivHalfUp(5n, 2n)).toBe(3n); // 2.5 -> 3
    expect(roundDivHalfUp(4n, 2n)).toBe(2n);
    expect(roundDivHalfUp(1n, 3n)).toBe(0n);
    expect(roundDivHalfUp(2n, 3n)).toBe(1n);

    // 1.250 kg @ ₹100.50/kg = ₹125.625 -> half-up 12563 paise
    expect(computeLineGrossMinor(10050, 1250)).toBe(12563);
    // 2.000 pkt @ ₹27.00 = 5400 paise
    expect(computeLineGrossMinor(2700, 2000)).toBe(5400);
    // Rejects invalid / float inputs
    expect(() => computeLineGrossMinor(100.5, 1000)).toThrow();
    expect(() => computeLineGrossMinor(100, 0)).toThrow();
    expect(() => computeLineGrossMinor(-100, 1000)).toThrow();
  });

  it('allocates bill discounts deterministically via largest-remainder with exact sum invariant', () => {
    // 3 equal lines of 1000 paise, bill discount 100 paise -> 33.333... each -> [34, 33, 33] (tie breaks to lowest index)
    expect(allocateBillDiscountLargestRemainder([1000, 1000, 1000], 100)).toEqual([34, 33, 33]);

    // Unequal bases: [100, 200, 300], discount 5 paise -> exact shares [0.833, 1.666, 2.5] -> remainders [500, 400, 300]
    const alloc = allocateBillDiscountLargestRemainder([100, 200, 300], 5);
    expect(alloc).toEqual([1, 2, 2]);
    expect(alloc.reduce((a, b) => a + b, 0)).toBe(5);

    // Zero discount
    expect(allocateBillDiscountLargestRemainder([500, 1500], 0)).toEqual([0, 0]);
    // Full 100% discount
    expect(allocateBillDiscountLargestRemainder([500, 1500], 2000)).toEqual([500, 1500]);
    // Excess discount rejected
    expect(() => allocateBillDiscountLargestRemainder([500, 500], 1001)).toThrow();
    // Non-empty discount with zero lines rejected
    expect(() => allocateBillDiscountLargestRemainder([], 100)).toThrow();
  });

  it('resolves flat and basis-point discounts safely', () => {
    expect(resolveDiscountMinor(10000, { type: 'FLAT', amountMinor: 250 })).toBe(250);
    // 5.50% (550 bps) of ₹100.00 (10000 paise) = 550 paise
    expect(resolveDiscountMinor(10000, { type: 'PERCENT', basisPoints: 550 })).toBe(550);
    // Half-up edge: 12.5% (1250 bps) of 100 paise = 12.5 -> 13 paise
    expect(resolveDiscountMinor(100, { type: 'PERCENT', basisPoints: 1250 })).toBe(13);
    // Rejects flat discount exceeding base
    expect(() => resolveDiscountMinor(500, { type: 'FLAT', amountMinor: 501 })).toThrow();
  });

  it('computes the exact Stitch fatafat_bill_1 cart (correcting the mockup taxable-value typo)', () => {
    // Amul Taaza Milk 500ml: 2 x ₹27.00, 0% GST, incl
    // Aashirvaad Atta 5kg:   1 x ₹245.00, 0% GST, incl
    // Surf Excel 1kg:        1 x ₹135.00, ₹5.00 line disc, 18% GST, incl
    // Plus bill discount:    ₹10.00 flat
    const result = calculatePosBill({
      shopTaxConfig: 'GST_REGULAR',
      shopState: 'Maharashtra',
      items: [
        {
          productId: 'p1',
          unitPriceMinor: 2700,
          qtyMilli: 2000,
          gstPercent: 0,
          taxInclusive: true,
        },
        {
          productId: 'p2',
          unitPriceMinor: 24500,
          qtyMilli: 1000,
          gstPercent: 0,
          taxInclusive: true,
        },
        {
          productId: 'p3',
          unitPriceMinor: 13500,
          qtyMilli: 1000,
          gstPercent: 18,
          taxInclusive: true,
          lineDiscount: { type: 'FLAT', amountMinor: 500 },
        },
      ],
      billDiscount: { type: 'FLAT', amountMinor: 1000 },
    });

    // Validates cleanly against shared Zod output schema
    expect(billCalculationResultSchema.parse(result)).toBeTruthy();
    expect(result.documentType).toBe('TAX_INVOICE');
    expect(result.subtotalMinor).toBe(43400);
    expect(result.totalDiscountMinor).toBe(1500);
    expect(result.grandTotalMinor).toBe(41900);
    expect(result.totalTaxableMinor + result.totalTaxMinor).toBe(result.grandTotalMinor);
    expect(result.totalCgstMinor + result.totalSgstMinor).toBe(result.totalTaxMinor);
    expect(result.totalIgstMinor).toBe(0);
    expect(result.roundOffMinor).toBe(0);
  });

  it('splits odd-paisa GST deterministically with CGST + SGST === totalTax (Surf Excel case)', () => {
    // ₹135.00 - ₹5.00 = ₹130.00 (13000 paise) inclusive of 18% GST
    // Taxable = 13000 * 100 / 118 = 11016.949 -> 11017 paise
    // Tax = 13000 - 11017 = 1983 paise -> CGST 991, SGST 992
    const result = calculatePosBill({
      shopTaxConfig: 'GST_REGULAR',
      shopState: 'Maharashtra',
      items: [
        {
          productId: 'surf',
          unitPriceMinor: 13500,
          qtyMilli: 1000,
          gstPercent: 18,
          taxInclusive: true,
          lineDiscount: { type: 'FLAT', amountMinor: 500 },
        },
      ],
    });

    expect(result.totalTaxableMinor).toBe(11017);
    expect(result.totalTaxMinor).toBe(1983);
    expect(result.totalCgstMinor).toBe(991);
    expect(result.totalSgstMinor).toBe(992);
    expect(result.totalCgstMinor + result.totalSgstMinor).toBe(1983);
    expect(result.grandTotalMinor).toBe(13000);
  });

  it('handles GST-exclusive calculations across all 5 slabs (0, 5, 12, 18, 28)', () => {
    const slabs = [0, 5, 12, 18, 28] as const;
    const result = calculatePosBill({
      shopTaxConfig: 'GST_REGULAR',
      shopState: 'Karnataka',
      items: slabs.map((gstPercent, i) => ({
        productId: `p${i}`,
        unitPriceMinor: 10000,
        qtyMilli: 1000,
        gstPercent,
        taxInclusive: false,
      })),
    });

    expect(result.subtotalMinor).toBe(50000);
    expect(result.totalTaxableMinor).toBe(50000);
    // Taxes: 0 + 500 + 1200 + 1800 + 2800 = 6300 paise
    expect(result.totalTaxMinor).toBe(6300);
    expect(result.grandTotalMinor).toBe(56300);
    expect(result.taxSummaryBySlab.map((s) => s.gstPercent)).toEqual([0, 5, 12, 18, 28]);
  });

  it('charges IGST for inter-state supplies and zero tax for NON_GST / GST_COMPOSITION', () => {
    const interState = calculatePosBill({
      shopTaxConfig: 'GST_REGULAR',
      shopState: 'Maharashtra',
      customerState: 'Gujarat',
      items: [
        {
          productId: 'p1',
          unitPriceMinor: 10000,
          qtyMilli: 1000,
          gstPercent: 18,
          taxInclusive: false,
        },
      ],
    });
    expect(interState.isInterState).toBe(true);
    expect(interState.totalIgstMinor).toBe(1800);
    expect(interState.totalCgstMinor).toBe(0);
    expect(interState.totalSgstMinor).toBe(0);

    for (const taxConfig of ['NON_GST', 'GST_COMPOSITION'] as const) {
      const bill = calculatePosBill({
        shopTaxConfig: taxConfig,
        shopState: 'Maharashtra',
        customerState: 'Gujarat',
        items: [
          {
            productId: 'p1',
            unitPriceMinor: 10000,
            qtyMilli: 1000,
            gstPercent: 18,
            taxInclusive: false,
          },
        ],
      });
      expect(bill.documentType).toBe('BILL_OF_SUPPLY');
      expect(bill.isInterState).toBe(false);
      expect(bill.totalTaxMinor).toBe(0);
      expect(bill.taxSummaryBySlab).toEqual([]);
      expect(bill.grandTotalMinor).toBe(10000);
    }
  });

  it('keeps round-off disabled by default and applies nearest-rupee half-up when opted in', () => {
    const item = {
      productId: 'p1',
      unitPriceMinor: 10049,
      qtyMilli: 1000,
      gstPercent: 0 as const,
      taxInclusive: true,
    };
    const off = calculatePosBill({
      shopTaxConfig: 'NON_GST',
      shopState: 'Delhi',
      items: [item],
    });
    expect(off.roundOffMinor).toBe(0);
    expect(off.grandTotalMinor).toBe(10049);

    const down = calculatePosBill({
      shopTaxConfig: 'NON_GST',
      shopState: 'Delhi',
      items: [item],
      enableRoundOff: true,
    });
    expect(down.roundOffMinor).toBe(-49);
    expect(down.grandTotalMinor).toBe(10000);

    const up = calculatePosBill({
      shopTaxConfig: 'NON_GST',
      shopState: 'Delhi',
      items: [{ ...item, unitPriceMinor: 10050 }],
      enableRoundOff: true,
    });
    expect(up.roundOffMinor).toBe(50);
    expect(up.grandTotalMinor).toBe(10100);
  });

  it('computes Indian financial year codes in Asia/Kolkata IST and formats invoice numbers', () => {
    // 2026-03-31 23:59:59.999 IST == 2026-03-31T18:29:59.999Z -> FY 2526
    expect(getIndianFinancialYearCode(new Date('2026-03-31T18:29:59.999Z'))).toBe('2526');
    // 2026-04-01 00:00:00.000 IST == 2026-03-31T18:30:00.000Z -> FY 2627
    expect(getIndianFinancialYearCode(new Date('2026-03-31T18:30:00.000Z'))).toBe('2627');
    expect(formatInvoiceNumber('INV', '2627', 1)).toBe('INV-2627-000001');
    expect(formatInvoiceNumber('BOS', '2627', 418)).toBe('BOS-2627-000418');
    expect(formatInvoiceNumber('INV', '2627', 1_000_005)).toBe('INV-2627-1000005');
    expect(() => formatInvoiceNumber('INV', '262', 1)).toThrow();
    expect(() => formatInvoiceNumber('INV', '2627', 0)).toThrow();
  });
});

describe('POS Shared Contracts — Approved Milestone 17A Decisions', () => {
  it('enforces approved defaults and validation rules', () => {
    // Decision #3: Cashier discount defaults to 0%
    expect(DEFAULT_CASHIER_MAX_DISCOUNT_BPS).toBe(0);

    // Decision #1: Optional & nullable hsnCode (4, 6, or 8 digits)
    expect(optionalHsnCodeSchema.parse(undefined)).toBeUndefined();
    expect(optionalHsnCodeSchema.parse(null)).toBeNull();
    expect(optionalHsnCodeSchema.parse('')).toBeNull();
    expect(optionalHsnCodeSchema.parse('1101')).toBe('1101');
    expect(optionalHsnCodeSchema.parse('11010010')).toBe('11010010');
    expect(optionalHsnCodeSchema.safeParse('123').success).toBe(false);

    // Decision #4: Manual UPI UTR reference is optional
    expect(
      paymentTenderInputSchema.parse({ method: 'UPI', amountMinor: 5000 }).reference,
    ).toBeUndefined();
    expect(
      paymentTenderInputSchema.parse({ method: 'UPI', amountMinor: 5000, reference: '' }).reference,
    ).toBeNull();

    // Cash allows tendering more (change due), rejects tendering less; non-cash rejects overpayment
    expect(
      paymentTenderInputSchema.safeParse({
        method: 'CASH',
        amountMinor: 5000,
        tenderedMinor: 10000,
      }).success,
    ).toBe(true);
    expect(
      paymentTenderInputSchema.safeParse({ method: 'CASH', amountMinor: 5000, tenderedMinor: 4000 })
        .success,
    ).toBe(false);
    expect(
      paymentTenderInputSchema.safeParse({ method: 'UPI', amountMinor: 5000, tenderedMinor: 6000 })
        .success,
    ).toBe(false);

    // Decision #5: enableRoundOff defaults to false
    const parsedCheckout = checkoutRequestSchema.parse({
      items: [{ productId: 'prod_1', quantity: 1 }],
      tenders: [{ method: 'CASH', amountMinor: 1000 }],
    });
    expect(parsedCheckout.enableRoundOff).toBe(false);
    expect(parsedCheckout.strictPriceCheck).toBe(true);

    // Return guard: damaged item cannot be restocked
    expect(
      createReturnRequestSchema.safeParse({
        items: [{ saleLineId: 'l1', quantity: 1, condition: 'DAMAGED', restockable: true }],
        reasonCode: 'DAMAGED',
      }).success,
    ).toBe(false);
    expect(
      createReturnRequestSchema.safeParse({
        items: [{ saleLineId: 'l1', quantity: 1, condition: 'SELLABLE', restockable: true }],
        reasonCode: 'CUSTOMER_RETURN',
      }).success,
    ).toBe(true);
  });
});
