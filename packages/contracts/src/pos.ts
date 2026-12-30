import { z } from 'zod';
import {
  gstSlabSchema,
  idempotencyKeySchema,
  paiseSchema,
  positiveQuantitySchema,
} from './inventory.js';
import { INDIAN_STATES, taxConfigSchema } from './shop.js';

// Approved Milestone 17A defaults
export const DEFAULT_CASHIER_MAX_DISCOUNT_BPS = 0;

// --- Shared POS primitives & enums ---

export const optionalHsnCodeSchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional()
  .refine(
    (val) => val === undefined || val === null || /^\d{4}(\d{2})?(\d{2})?$/.test(val),
    'HSN/SAC code must be 4, 6, or 8 digits.',
  );

export const optionalPaymentReferenceSchema = z
  .string()
  .trim()
  .max(64, 'Payment reference cannot exceed 64 characters.')
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional();

export const gstModeSchema = z.enum(['INCLUSIVE', 'EXCLUSIVE']);
export type GstMode = z.infer<typeof gstModeSchema>;

export const discountInputSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('FLAT'),
    amountMinor: paiseSchema,
  }),
  z.object({
    type: z.literal('PERCENT'),
    /** Basis points: 100 bps = 1.00%, 10000 bps = 100.00%. */
    basisPoints: z
      .number()
      .int('Discount percentage must be an integer in basis points.')
      .min(0, 'Discount cannot be negative.')
      .max(10000, 'Discount cannot exceed 100%.'),
  }),
]);
export type DiscountInput = z.infer<typeof discountInputSchema>;

export const paymentMethodSchema = z.enum(['CASH', 'UPI', 'CARD', 'CREDIT']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const paymentSummaryModeSchema = z.enum(['CASH', 'UPI', 'CARD', 'CREDIT', 'SPLIT']);
export type PaymentSummaryMode = z.infer<typeof paymentSummaryModeSchema>;

export const paymentVerificationSourceSchema = z.enum([
  'CASH_COUNTER',
  'MANUAL_ENTRY',
  'CREDIT_ACCOUNT',
  'PROVIDER_WEBHOOK',
]);
export type PaymentVerificationSource = z.infer<typeof paymentVerificationSourceSchema>;

export const paymentStatusSchema = z.enum([
  'INITIATED',
  'PENDING',
  'SUCCEEDED',
  'RECORDED_MANUAL',
  'RECORDED_CREDIT',
  'FAILED',
  'CANCELLED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
]);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export const salePaymentStatusSchema = z.enum([
  'PAID',
  'PAID_MANUAL_REF',
  'PARTIAL',
  'PENDING',
  'FAILED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
]);
export type SalePaymentStatus = z.infer<typeof salePaymentStatusSchema>;

export const saleStatusSchema = z.enum(['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED', 'VOIDED']);
export type SaleStatus = z.infer<typeof saleStatusSchema>;

export const invoiceDocumentTypeSchema = z.enum(['TAX_INVOICE', 'BILL_OF_SUPPLY']);
export type InvoiceDocumentType = z.infer<typeof invoiceDocumentTypeSchema>;

export const invoiceStatusSchema = z.enum(['ISSUED', 'CANCELLED']);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

export const heldBillStatusSchema = z.enum(['ACTIVE', 'RESUMED', 'CANCELLED']);
export type HeldBillStatus = z.infer<typeof heldBillStatusSchema>;

export const returnReasonCodeSchema = z.enum([
  'CUSTOMER_RETURN',
  'DAMAGED',
  'EXPIRED',
  'WRONG_ITEM',
  'QUALITY_ISSUE',
  'OTHER',
]);
export type ReturnReasonCode = z.infer<typeof returnReasonCodeSchema>;

export const returnConditionSchema = z.enum(['SELLABLE', 'DAMAGED']);
export type ReturnCondition = z.infer<typeof returnConditionSchema>;

export const refundMethodSchema = z.enum([
  'CASH',
  'UPI_MANUAL',
  'CARD_MANUAL',
  'PROVIDER_REFUND',
  'KHATA_ADJUSTMENT',
  'CUSTOMER_ADVANCE',
]);
export type RefundMethod = z.infer<typeof refundMethodSchema>;

export const refundStatusSchema = z.enum([
  'INITIATED',
  'SUCCEEDED',
  'RECORDED_MANUAL',
  'APPLIED_TO_KHATA',
  'FAILED',
]);
export type RefundStatus = z.infer<typeof refundStatusSchema>;

// --- Customer snapshot for walk-in or future Customers & Khata ---

export const posCustomerSnapshotSchema = z.object({
  id: z.string().trim().min(1).nullable().optional(),
  name: z.string().trim().min(1).max(120).default('Walk-in Customer'),
  phone: z
    .string()
    .trim()
    .transform((val) => (val === '' ? null : val))
    .nullable()
    .optional(),
  state: z.enum(INDIAN_STATES).nullable().optional(),
  gstin: z
    .string()
    .trim()
    .transform((val) => (val === '' ? null : val.toUpperCase()))
    .nullable()
    .optional()
    .refine(
      (val) =>
        val === undefined ||
        val === null ||
        /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val),
      'Enter a valid 15-character GSTIN.',
    ),
});
export type PosCustomerSnapshot = z.infer<typeof posCustomerSnapshotSchema>;

// --- Checkout & Preview Requests ---

export const checkoutLineInputSchema = z.object({
  productId: z.string().trim().min(1, 'Product ID is required.'),
  variantId: z.string().trim().min(1).nullable().optional(),
  quantity: positiveQuantitySchema,
  expectedUnitPriceMinor: paiseSchema.optional(),
  lineDiscount: discountInputSchema.optional(),
  hsnCode: optionalHsnCodeSchema,
});
export type CheckoutLineInput = z.infer<typeof checkoutLineInputSchema>;

export const paymentTenderInputSchema = z
  .object({
    method: paymentMethodSchema,
    amountMinor: paiseSchema.refine((v) => v > 0, 'Payment amount must be greater than zero.'),
    tenderedMinor: paiseSchema.optional(),
    /** Optional manual UTR / card approval reference. Never treated as provider-verified. */
    reference: optionalPaymentReferenceSchema,
  })
  .superRefine((data, ctx) => {
    if (data.method === 'CASH') {
      if (data.tenderedMinor !== undefined && data.tenderedMinor < data.amountMinor) {
        ctx.addIssue({
          code: 'custom',
          path: ['tenderedMinor'],
          message: 'Cash tendered cannot be less than the cash payment amount.',
        });
      }
    } else if (data.tenderedMinor !== undefined && data.tenderedMinor > data.amountMinor) {
      ctx.addIssue({
        code: 'custom',
        path: ['tenderedMinor'],
        message: 'Overpayment is only allowed for cash tenders.',
      });
    }
  });
export type PaymentTenderInput = z.infer<typeof paymentTenderInputSchema>;

export const checkoutPreviewRequestSchema = z.object({
  items: z.array(checkoutLineInputSchema).min(1, 'Cart cannot be empty.').max(100),
  billDiscount: discountInputSchema.optional(),
  gstMode: gstModeSchema.optional(),
  customer: posCustomerSnapshotSchema.optional(),
  /** Opt-in per shop; disabled by default (Decision #5). */
  enableRoundOff: z.boolean().optional().default(false),
});
export type CheckoutPreviewRequest = z.infer<typeof checkoutPreviewRequestSchema>;

export const checkoutRequestSchema = checkoutPreviewRequestSchema.extend({
  tenders: z
    .array(paymentTenderInputSchema)
    .min(1, 'At least one payment tender is required.')
    .max(4),
  strictPriceCheck: z.boolean().optional().default(true),
  creditOverrideReason: z.string().trim().min(3).max(300).optional(),
  notes: z.string().trim().max(300).optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

// --- Tax & Bill Calculation DTOs ---

export const taxSummarySlabSchema = z.object({
  gstPercent: gstSlabSchema,
  taxableMinor: paiseSchema,
  cgstMinor: paiseSchema,
  sgstMinor: paiseSchema,
  igstMinor: paiseSchema,
  totalTaxMinor: paiseSchema,
});
export type TaxSummarySlabDto = z.infer<typeof taxSummarySlabSchema>;

export const computedLineSchema = z.object({
  productId: z.string(),
  variantId: z.string().nullable(),
  qtyMilli: z.number().int().positive(),
  unitPriceMinor: paiseSchema,
  gstPercent: gstSlabSchema,
  taxInclusive: z.boolean(),
  lineGrossMinor: paiseSchema,
  lineDiscountMinor: paiseSchema,
  allocatedBillDiscountMinor: paiseSchema,
  totalLineDiscountMinor: paiseSchema,
  lineNetMinor: paiseSchema,
  taxableMinor: paiseSchema,
  cgstMinor: paiseSchema,
  sgstMinor: paiseSchema,
  igstMinor: paiseSchema,
  taxMinor: paiseSchema,
  lineTotalMinor: paiseSchema,
});
export type ComputedLineDto = z.infer<typeof computedLineSchema>;

export const billCalculationResultSchema = z.object({
  documentType: invoiceDocumentTypeSchema,
  taxConfig: taxConfigSchema,
  isInterState: z.boolean(),
  lines: z.array(computedLineSchema),
  taxSummaryBySlab: z.array(taxSummarySlabSchema),
  subtotalMinor: paiseSchema,
  totalLineDiscountMinor: paiseSchema,
  billDiscountMinor: paiseSchema,
  totalDiscountMinor: paiseSchema,
  totalTaxableMinor: paiseSchema,
  totalCgstMinor: paiseSchema,
  totalSgstMinor: paiseSchema,
  totalIgstMinor: paiseSchema,
  totalTaxMinor: paiseSchema,
  preRoundTotalMinor: paiseSchema,
  /** Integer paise delta in range [-49, +50] when enableRoundOff=true, else 0. */
  roundOffMinor: z.number().int().min(-49).max(50),
  grandTotalMinor: paiseSchema,
});
export type BillCalculationResultDto = z.infer<typeof billCalculationResultSchema>;

// --- Held Bills, Void, Returns & Refunds Requests ---

export const heldBillLineInputSchema = z.object({
  productId: z.string().trim().min(1),
  variantId: z.string().trim().min(1).nullable().optional(),
  quantity: positiveQuantitySchema,
  lineDiscount: discountInputSchema.optional(),
});
export type HeldBillLineInput = z.infer<typeof heldBillLineInputSchema>;

export const createHeldBillRequestSchema = z.object({
  label: z.string().trim().max(80).optional(),
  customer: posCustomerSnapshotSchema.optional(),
  items: z.array(heldBillLineInputSchema).min(1, 'Cannot hold an empty bill.').max(100),
  billDiscount: discountInputSchema.optional(),
  gstMode: gstModeSchema.optional(),
  notes: z.string().trim().max(300).optional(),
});
export type CreateHeldBillRequest = z.infer<typeof createHeldBillRequestSchema>;

export const voidSaleRequestSchema = z.object({
  reason: z.string().trim().min(3, 'A void reason is required.').max(300),
  idempotencyKey: idempotencyKeySchema,
});
export type VoidSaleRequest = z.infer<typeof voidSaleRequestSchema>;

export const returnLineInputSchema = z
  .object({
    saleLineId: z.string().trim().min(1, 'Sale line ID is required.'),
    quantity: positiveQuantitySchema,
    restockable: z.boolean(),
    condition: returnConditionSchema,
  })
  .superRefine((data, ctx) => {
    if (data.condition === 'DAMAGED' && data.restockable) {
      ctx.addIssue({
        code: 'custom',
        path: ['restockable'],
        message: 'Damaged items cannot be restocked into sellable inventory.',
      });
    }
  });
export type ReturnLineInput = z.infer<typeof returnLineInputSchema>;

export const createReturnRequestSchema = z.object({
  items: z.array(returnLineInputSchema).min(1, 'Select at least one item to return.').max(100),
  reasonCode: returnReasonCodeSchema,
  notes: z.string().trim().max(300).optional(),
  refundMethod: refundMethodSchema.optional(),
  refundReference: optionalPaymentReferenceSchema,
  excessRefundSettlement: z.enum(['ORIGINAL_METHOD', 'CUSTOMER_ADVANCE']).optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type CreateReturnRequest = z.infer<typeof createReturnRequestSchema>;

export const createRefundRequestSchema = z.object({
  method: refundMethodSchema,
  amountMinor: paiseSchema.refine((v) => v > 0, 'Refund amount must be greater than zero.'),
  paymentId: z.string().trim().min(1).nullable().optional(),
  externalRef: optionalPaymentReferenceSchema,
  idempotencyKey: idempotencyKeySchema,
});
export type CreateRefundRequest = z.infer<typeof createRefundRequestSchema>;

// --- Response DTOs ---

export const posProductDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  sku: z.string(),
  barcode: z.string().nullable(),
  hsnCode: z.string().nullable(),
  categoryId: z.string(),
  categoryName: z.string(),
  unitCode: z.string(),
  allowFractional: z.boolean(),
  mrpMinor: paiseSchema,
  sellingPriceMinor: paiseSchema,
  gstPercent: gstSlabSchema,
  taxInclusive: z.boolean(),
  currentStock: z.number(),
  isActive: z.boolean(),
});
export type PosProductDto = z.infer<typeof posProductDtoSchema>;

export const saleLineDtoSchema = z.object({
  lineId: z.string(),
  productId: z.string(),
  variantId: z.string().nullable(),
  name: z.string(),
  sku: z.string(),
  hsnCode: z.string().nullable(),
  unitCode: z.string(),
  quantity: z.number(),
  returnedQuantity: z.number(),
  unitPriceMinor: paiseSchema,
  /** Optional historical unit purchase cost snapshot in integer paise (omitted for pre-21A sales or unauthorized roles; missing != 0). */
  unitCostSnapshotMinor: paiseSchema.optional(),
  mrpMinor: paiseSchema,
  gstPercent: gstSlabSchema,
  taxInclusive: z.boolean(),
  lineGrossMinor: paiseSchema,
  lineDiscountMinor: paiseSchema,
  allocatedBillDiscountMinor: paiseSchema,
  taxableMinor: paiseSchema,
  cgstMinor: paiseSchema,
  sgstMinor: paiseSchema,
  igstMinor: paiseSchema,
  lineTotalMinor: paiseSchema,
});
export type SaleLineDto = z.infer<typeof saleLineDtoSchema>;

export const paymentDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  saleId: z.string(),
  invoiceNumber: z.string(),
  method: paymentMethodSchema,
  verificationSource: paymentVerificationSourceSchema,
  status: paymentStatusSchema,
  amountMinor: paiseSchema,
  tenderedMinor: paiseSchema.nullable(),
  changeDueMinor: paiseSchema,
  refundedAmountMinor: paiseSchema,
  reference: z.string().nullable(),
  recordedByName: z.string(),
  paidAt: z.iso.datetime(),
});
export type PaymentDto = z.infer<typeof paymentDtoSchema>;

export const invoiceDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  saleId: z.string(),
  invoiceNumber: z.string(),
  financialYear: z.string(),
  documentType: invoiceDocumentTypeSchema,
  status: invoiceStatusSchema,
  shopSnapshot: z.object({
    name: z.string(),
    address: z.string(),
    city: z.string(),
    state: z.string(),
    pincode: z.string(),
    phone: z.string(),
    gstin: z.string().nullable(),
    taxConfig: taxConfigSchema,
  }),
  customerSnapshot: z.object({
    name: z.string(),
    phone: z.string().nullable(),
    state: z.string().nullable(),
    gstin: z.string().nullable(),
  }),
  taxSummaryBySlab: z.array(taxSummarySlabSchema),
  issuedAt: z.iso.datetime(),
});
export type InvoiceDto = z.infer<typeof invoiceDtoSchema>;

export const saleDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  saleNumber: z.string(),
  invoiceId: z.string(),
  invoiceNumber: z.string(),
  cashierUserId: z.string(),
  cashierName: z.string(),
  customerSnapshot: z.object({
    name: z.string(),
    phone: z.string().nullable(),
    state: z.string().nullable(),
    gstin: z.string().nullable(),
  }),
  gstMode: gstModeSchema,
  taxConfigSnapshot: taxConfigSchema,
  placeOfSupplyState: z.string(),
  items: z.array(saleLineDtoSchema),
  subtotalMinor: paiseSchema,
  totalDiscountMinor: paiseSchema,
  totalTaxableMinor: paiseSchema,
  totalCgstMinor: paiseSchema,
  totalSgstMinor: paiseSchema,
  totalIgstMinor: paiseSchema,
  totalTaxMinor: paiseSchema,
  roundOffMinor: z.number().int().min(-49).max(50),
  grandTotalMinor: paiseSchema,
  paymentSummary: paymentSummaryModeSchema,
  paymentStatus: salePaymentStatusSchema,
  status: saleStatusSchema,
  notes: z.string().nullable(),
  voidReason: z.string().nullable(),
  completedAt: z.iso.datetime(),
});
export type SaleDto = z.infer<typeof saleDtoSchema>;

export const checkoutResponseSchema = z.object({
  sale: saleDtoSchema,
  invoice: invoiceDtoSchema,
  payments: z.array(paymentDtoSchema),
});
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

export const heldBillDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  label: z.string().nullable(),
  customerSnapshot: z.object({
    name: z.string(),
    phone: z.string().nullable(),
    state: z.string().nullable(),
    gstin: z.string().nullable(),
  }),
  itemCount: z.number().int().nonnegative(),
  status: heldBillStatusSchema,
  createdByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type HeldBillDto = z.infer<typeof heldBillDtoSchema>;

export const returnLineDtoSchema = z.object({
  saleLineId: z.string(),
  productId: z.string(),
  variantId: z.string().nullable(),
  quantity: z.number(),
  refundLineTotalMinor: paiseSchema,
  refundTaxMinor: paiseSchema,
  /** Optional unit cost snapshot copied from the original SaleLine (omitted when original sale lacks a snapshot or caller lacks reports.read). */
  unitCostSnapshotMinor: paiseSchema.optional(),
  restockable: z.boolean(),
  condition: returnConditionSchema,
});
export type ReturnLineDto = z.infer<typeof returnLineDtoSchema>;

export const returnDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  saleId: z.string(),
  invoiceId: z.string(),
  returnNumber: z.string(),
  items: z.array(returnLineDtoSchema),
  reasonCode: returnReasonCodeSchema,
  notes: z.string().nullable(),
  totalRefundMinor: paiseSchema,
  totalTaxReversalMinor: paiseSchema,
  processedByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type ReturnDto = z.infer<typeof returnDtoSchema>;

export const refundDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  saleId: z.string(),
  returnId: z.string(),
  paymentId: z.string().nullable(),
  refundReference: z.string(),
  method: refundMethodSchema,
  status: refundStatusSchema,
  amountMinor: paiseSchema,
  externalRef: z.string().nullable(),
  processedByName: z.string(),
  processedAt: z.iso.datetime(),
});
export type RefundDto = z.infer<typeof refundDtoSchema>;

export const paymentLedgerSummarySchema = z.object({
  /** Combined recorded sale tender total (collectedMinor + creditMinor). */
  totalSalesMinor: paiseSchema,
  /** Actual immediate money collected only (CASH + UPI + CARD; excludes CREDIT). */
  collectedMinor: paiseSchema,
  cashMinor: paiseSchema,
  upiMinor: paiseSchema,
  cardMinor: paiseSchema,
  /** Credit extended through Udhaar (CREDIT / CREDIT_ACCOUNT / RECORDED_CREDIT). */
  creditMinor: paiseSchema,
  /** Total across all non-FAILED refund records (payouts + Khata adjustments + customer advances). */
  refundsMinor: paiseSchema,
  /** Actual money refunded via CASH / UPI_MANUAL / CARD_MANUAL / PROVIDER_REFUND. */
  refundPayoutsMinor: paiseSchema,
  /** Non-cash Khata receivable reductions (KHATA_ADJUSTMENT). */
  khataAdjustmentsMinor: paiseSchema,
  /** Non-cash customer advance pools created from excess returns (CUSTOMER_ADVANCE). */
  customerAdvancesMinor: paiseSchema,
  pendingMinor: paiseSchema,
});
export type PaymentLedgerSummaryDto = z.infer<typeof paymentLedgerSummarySchema>;

export const paginatedSalesResponseSchema = z.object({
  items: z.array(saleDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedSalesResponse = z.infer<typeof paginatedSalesResponseSchema>;

export const paginatedPaymentsResponseSchema = z.object({
  items: z.array(paymentDtoSchema),
  summary: paymentLedgerSummarySchema,
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedPaymentsResponse = z.infer<typeof paginatedPaymentsResponseSchema>;

export const paginatedReturnsResponseSchema = z.object({
  items: z.array(returnDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedReturnsResponse = z.infer<typeof paginatedReturnsResponseSchema>;
