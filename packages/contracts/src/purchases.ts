import { z } from 'zod';
import {
  gstSlabSchema,
  nonNegativeQuantitySchema,
  paiseSchema,
  positiveQuantitySchema,
} from './inventory.js';
import {
  discountInputSchema,
  optionalHsnCodeSchema,
  optionalPaymentReferenceSchema,
  taxSummarySlabSchema,
} from './pos.js';
import {
  INDIAN_STATES,
  indianPhoneSchema,
  optionalEmailSchema,
  optionalGstinSchema,
  pincodeSchema,
} from './shop.js';

// --- Shared Kharidari Primitives ---

export const requiredIdempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key must be at least 8 characters.')
  .max(128, 'Idempotency key must be at most 128 characters.')
  .regex(/^[a-zA-Z0-9._:-]+$/, 'Idempotency key may only contain letters, numbers, ., _, :, or -.');

export const signedPaiseSchema = z
  .number()
  .int('Amount must be an integer in paise.')
  .min(Number.MIN_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER);

export const quantityMilliSchema = z
  .number()
  .int('Quantity in milli-units must be an integer.')
  .max(Number.MAX_SAFE_INTEGER);

export const nonNegativeQuantityMilliSchema = quantityMilliSchema.refine(
  (val) => val >= 0,
  'Quantity cannot be negative.',
);

export const positiveQuantityMilliSchema = quantityMilliSchema.refine(
  (val) => val > 0,
  'Quantity must be greater than zero.',
);

export const isoDateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number);
    if (!y || !m || !d) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, 'Enter a valid calendar date.');

export const optionalIsoDateOnlySchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional()
  .refine(
    (val) => val === undefined || val === null || isoDateOnlySchema.safeParse(val).success,
    'Date must be a valid YYYY-MM-DD date.',
  );

export const optionalIfscSchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? null : val.toUpperCase()))
  .nullable()
  .optional()
  .refine(
    (val) => val === undefined || val === null || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(val),
    'Enter a valid 11-character Indian IFSC code.',
  );

export const optionalBankAccountSchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? null : val.replace(/\s+/g, '')))
  .nullable()
  .optional()
  .refine(
    (val) => val === undefined || val === null || /^\d{9,18}$/.test(val),
    'Bank account number must be 9 to 18 digits.',
  );

export const optionalNullableGstinSchema = z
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
    'Enter a valid 15-character GSTIN or leave blank.',
  );

const optionalPurchaseText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((val) => (val === '' ? null : val))
    .nullable()
    .optional();

// --- Procurement Counter (Approved Decision #6: dedicated procurementCounters) ---

export const procurementCounterPrefixSchema = z.enum(['PO', 'GRN', 'PINV', 'SPAY', 'PRET']);
export type ProcurementCounterPrefix = z.infer<typeof procurementCounterPrefixSchema>;

export const procurementCounterSchema = z.object({
  shopId: z.string().trim().min(1),
  financialYear: z.string().regex(/^\d{4}$/, 'Financial year must be a 4-digit code (e.g., 2627).'),
  prefix: procurementCounterPrefixSchema,
  seq: z.number().int().nonnegative(),
});
export type ProcurementCounterDto = z.infer<typeof procurementCounterSchema>;

// --- 1. Suppliers ---

export const supplierPaymentTermsSchema = z.enum(['CREDIT', 'COD', 'ADVANCE']);
export type SupplierPaymentTerms = z.infer<typeof supplierPaymentTermsSchema>;

export const supplierStatusSchema = z.enum(['ACTIVE', 'ON_HOLD', 'ARCHIVED']);
export type SupplierStatus = z.infer<typeof supplierStatusSchema>;

export const createSupplierSchema = z.object({
  businessName: z.string().trim().min(2, 'Supplier name must be at least 2 characters.').max(140),
  contactPerson: z.string().trim().min(2, 'Contact person is required.').max(100),
  phone: indianPhoneSchema,
  alternatePhone: z
    .string()
    .trim()
    .transform((val) => (val === '' ? null : val.replace(/[\s-]/g, '').replace(/^\+91/, '')))
    .nullable()
    .optional()
    .refine(
      (val) => val === undefined || val === null || /^[6-9]\d{9}$/.test(val),
      'Enter a valid 10-digit Indian alternate phone number.',
    ),
  email: optionalEmailSchema,
  gstin: optionalGstinSchema,
  address: optionalPurchaseText(250),
  city: optionalPurchaseText(80),
  state: z.enum(INDIAN_STATES),
  pincode: z
    .string()
    .trim()
    .transform((val) => (val === '' ? null : val))
    .nullable()
    .optional()
    .refine(
      (val) => val === undefined || val === null || pincodeSchema.safeParse(val).success,
      'Enter a valid 6-digit Indian PIN code.',
    ),
  paymentTerms: supplierPaymentTermsSchema.default('CREDIT'),
  creditPeriodDays: z.number().int().min(0).max(365).default(30),
  creditLimitMinor: paiseSchema.nullable().optional().default(null),
  /** Positive = shop owes supplier; negative = advance held with supplier. Immutable after create. */
  openingBalanceMinor: signedPaiseSchema.optional().default(0),
  bankAccountNumber: optionalBankAccountSchema,
  bankIfsc: optionalIfscSchema,
  bankName: optionalPurchaseText(100),
  status: z.enum(['ACTIVE', 'ON_HOLD']).optional().default('ACTIVE'),
  notes: optionalPurchaseText(500),
  idempotencyKey: requiredIdempotencyKeySchema.optional(),
});
export type CreateSupplierRequest = z.infer<typeof createSupplierSchema>;

export const updateSupplierSchema = z.object({
  businessName: z.string().trim().min(2).max(140).optional(),
  contactPerson: z.string().trim().min(2).max(100).optional(),
  phone: indianPhoneSchema.optional(),
  alternatePhone: z
    .string()
    .trim()
    .transform((val) => (val === '' ? null : val.replace(/[\s-]/g, '').replace(/^\+91/, '')))
    .nullable()
    .optional()
    .refine(
      (val) => val === undefined || val === null || /^[6-9]\d{9}$/.test(val),
      'Enter a valid 10-digit Indian alternate phone number.',
    ),
  email: optionalEmailSchema,
  gstin: optionalNullableGstinSchema,
  address: optionalPurchaseText(250),
  city: optionalPurchaseText(80),
  state: z.enum(INDIAN_STATES).optional(),
  pincode: z
    .string()
    .trim()
    .transform((val) => (val === '' ? null : val))
    .nullable()
    .optional()
    .refine(
      (val) => val === undefined || val === null || pincodeSchema.safeParse(val).success,
      'Enter a valid 6-digit Indian PIN code.',
    ),
  paymentTerms: supplierPaymentTermsSchema.optional(),
  creditPeriodDays: z.number().int().min(0).max(365).optional(),
  creditLimitMinor: paiseSchema.nullable().optional(),
  bankAccountNumber: optionalBankAccountSchema,
  bankIfsc: optionalIfscSchema,
  bankName: optionalPurchaseText(100),
  status: z.enum(['ACTIVE', 'ON_HOLD']).optional(),
  notes: optionalPurchaseText(500),
});
export type UpdateSupplierRequest = z.infer<typeof updateSupplierSchema>;

export const supplierSnapshotSchema = z.object({
  supplierId: z.string().trim().min(1),
  businessName: z.string().trim().min(1),
  gstin: z.string().nullable(),
  state: z.string().trim().min(1),
  phone: z.string().trim().min(1),
});
export type SupplierSnapshotDto = z.infer<typeof supplierSnapshotSchema>;

export const supplierDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  businessName: z.string(),
  contactPerson: z.string(),
  phone: z.string(),
  alternatePhone: z.string().nullable(),
  email: z.string().nullable(),
  gstin: z.string().nullable(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string(),
  pincode: z.string().nullable(),
  paymentTerms: supplierPaymentTermsSchema,
  creditPeriodDays: z.number().int().nonnegative(),
  creditLimitMinor: paiseSchema.nullable(),
  openingBalanceMinor: signedPaiseSchema,
  /** Masked account number on reads (e.g. XXXXXX4321). */
  bankAccountMasked: z.string().nullable(),
  bankIfsc: z.string().nullable(),
  bankName: z.string().nullable(),
  status: supplierStatusSchema,
  isArchived: z.boolean(),
  totalPurchasesMinor: paiseSchema,
  outstandingMinor: signedPaiseSchema,
  unallocatedAdvanceMinor: paiseSchema,
  notes: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SupplierDto = z.infer<typeof supplierDtoSchema>;

export const paginatedSuppliersResponseSchema = z.object({
  items: z.array(supplierDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedSuppliersResponse = z.infer<typeof paginatedSuppliersResponseSchema>;

// --- 2. Purchase Orders & Lines (Approved Decision #3: DRAFT -> CONFIRMED) ---

export const purchaseOrderStatusSchema = z.enum([
  'DRAFT',
  'CONFIRMED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CLOSED',
  'CANCELLED',
]);
export type PurchaseOrderStatus = z.infer<typeof purchaseOrderStatusSchema>;

export const purchaseOrderLineInputSchema = z.object({
  productId: z.string().trim().min(1, 'Product ID is required.'),
  variantId: z.string().trim().min(1).nullable().optional(),
  quantity: positiveQuantitySchema,
  unitCostMinor: paiseSchema,
  gstPercent: gstSlabSchema.default(0),
  taxInclusive: z.boolean().default(false),
  lineDiscount: discountInputSchema.optional(),
  hsnCode: optionalHsnCodeSchema,
});
export type PurchaseOrderLineInput = z.infer<typeof purchaseOrderLineInputSchema>;

export const purchaseOrderPreviewRequestSchema = z.object({
  supplierId: z.string().trim().min(1, 'Supplier is required.'),
  items: z.array(purchaseOrderLineInputSchema).min(1, 'Add at least one product line.').max(200),
  billDiscount: discountInputSchema.optional(),
  freightChargeMinor: paiseSchema.optional().default(0),
  freightGstPercent: gstSlabSchema.optional().default(0),
  freightTaxInclusive: z.boolean().optional().default(false),
  otherChargeMinor: paiseSchema.optional().default(0),
  enableRoundOff: z.boolean().optional().default(false),
});
export type PurchaseOrderPreviewRequest = z.infer<typeof purchaseOrderPreviewRequestSchema>;

export const createPurchaseOrderRequestSchema = purchaseOrderPreviewRequestSchema.extend({
  status: z.enum(['DRAFT', 'CONFIRMED']).optional().default('DRAFT'),
  orderDate: isoDateOnlySchema.optional(),
  expectedDeliveryDate: optionalIsoDateOnlySchema,
  deliveryAddress: optionalPurchaseText(250),
  notes: optionalPurchaseText(500),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type CreatePurchaseOrderRequest = z.infer<typeof createPurchaseOrderRequestSchema>;

export const updatePurchaseOrderRequestSchema = z.object({
  supplierId: z.string().trim().min(1).optional(),
  items: z.array(purchaseOrderLineInputSchema).min(1).max(200).optional(),
  billDiscount: discountInputSchema.nullable().optional(),
  freightChargeMinor: paiseSchema.optional(),
  freightGstPercent: gstSlabSchema.optional(),
  freightTaxInclusive: z.boolean().optional(),
  otherChargeMinor: paiseSchema.optional(),
  enableRoundOff: z.boolean().optional(),
  expectedDeliveryDate: optionalIsoDateOnlySchema,
  deliveryAddress: optionalPurchaseText(250),
  notes: optionalPurchaseText(500),
});
export type UpdatePurchaseOrderRequest = z.infer<typeof updatePurchaseOrderRequestSchema>;

export const cancelPurchaseOrderRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason is required.').max(300),
});
export type CancelPurchaseOrderRequest = z.infer<typeof cancelPurchaseOrderRequestSchema>;

export const closePurchaseOrderRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Short-close reason is required.').max(300),
});
export type ClosePurchaseOrderRequest = z.infer<typeof closePurchaseOrderRequestSchema>;

export const purchaseComputedLineSchema = z.object({
  lineIndex: z.number().int().nonnegative(),
  productId: z.string(),
  variantId: z.string().nullable(),
  qtyMilli: positiveQuantityMilliSchema,
  unitCostMinor: paiseSchema,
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
export type PurchaseComputedLineDto = z.infer<typeof purchaseComputedLineSchema>;

export const freightCalculationResultSchema = z.object({
  freightChargeMinor: paiseSchema,
  freightGstPercent: gstSlabSchema,
  freightTaxInclusive: z.boolean(),
  taxableMinor: paiseSchema,
  cgstMinor: paiseSchema,
  sgstMinor: paiseSchema,
  igstMinor: paiseSchema,
  taxMinor: paiseSchema,
  totalMinor: paiseSchema,
});
export type FreightCalculationResultDto = z.infer<typeof freightCalculationResultSchema>;

export const purchaseCalculationResultSchema = z.object({
  isInterState: z.boolean(),
  /** Informational hint only — never legal ITC eligibility advice. */
  isItcEligibleHint: z.boolean(),
  lines: z.array(purchaseComputedLineSchema),
  taxSummaryBySlab: z.array(taxSummarySlabSchema),
  subtotalMinor: paiseSchema,
  totalLineDiscountMinor: paiseSchema,
  billDiscountMinor: paiseSchema,
  totalDiscountMinor: paiseSchema,
  freight: freightCalculationResultSchema,
  otherChargeMinor: paiseSchema,
  totalTaxableMinor: paiseSchema,
  totalCgstMinor: paiseSchema,
  totalSgstMinor: paiseSchema,
  totalIgstMinor: paiseSchema,
  totalTaxMinor: paiseSchema,
  preRoundTotalMinor: paiseSchema,
  roundOffMinor: z.number().int().min(-49).max(50),
  grandTotalMinor: paiseSchema,
});
export type PurchaseCalculationResultDto = z.infer<typeof purchaseCalculationResultSchema>;

export const purchaseOrderLineDtoSchema = purchaseComputedLineSchema.extend({
  productName: z.string(),
  sku: z.string(),
  unitCode: z.string(),
  hsnCode: z.string().nullable(),
  receivedAcceptedQtyMilli: nonNegativeQuantityMilliSchema,
  receivedDamagedQtyMilli: nonNegativeQuantityMilliSchema,
});
export type PurchaseOrderLineDto = z.infer<typeof purchaseOrderLineDtoSchema>;

export const purchaseOrderDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  poNumber: z.string(),
  financialYear: z.string().regex(/^\d{4}$/),
  supplierId: z.string(),
  supplierSnapshot: supplierSnapshotSchema,
  status: purchaseOrderStatusSchema,
  isInterState: z.boolean(),
  orderDate: isoDateOnlySchema,
  expectedDeliveryDate: isoDateOnlySchema.nullable(),
  deliveryAddress: z.string().nullable(),
  freightChargeMinor: paiseSchema,
  freightGstPercent: gstSlabSchema,
  otherChargeMinor: paiseSchema,
  items: z.array(purchaseOrderLineDtoSchema),
  subtotalMinor: paiseSchema,
  totalDiscountMinor: paiseSchema,
  totalTaxableMinor: paiseSchema,
  totalCgstMinor: paiseSchema,
  totalSgstMinor: paiseSchema,
  totalIgstMinor: paiseSchema,
  totalTaxMinor: paiseSchema,
  roundOffMinor: z.number().int().min(-49).max(50),
  grandTotalMinor: paiseSchema,
  notes: z.string().nullable(),
  createdByName: z.string(),
  confirmedAt: z.iso.datetime().nullable(),
  cancelledAt: z.iso.datetime().nullable(),
  cancelReason: z.string().nullable(),
  closeReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type PurchaseOrderDto = z.infer<typeof purchaseOrderDtoSchema>;

export const paginatedPurchaseOrdersResponseSchema = z.object({
  items: z.array(purchaseOrderDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedPurchaseOrdersResponse = z.infer<typeof paginatedPurchaseOrdersResponseSchema>;

// --- 3. Goods Receipts (GRN) & Lines ---
// Approved Decisions #1 (nullable batch/mfg/expiry metadata), #3 (direct GRN poId: null),
// #4 (excess rejected unless explicit override), #8 (opt-in purchase price update).

export const grnDeliveryModeSchema = z.enum(['FULL', 'PARTIAL', 'DIRECT']);
export type GrnDeliveryMode = z.infer<typeof grnDeliveryModeSchema>;

export const goodsReceiptLineInputSchema = z
  .object({
    /** Null/omitted for direct GRN without PO (Decision #3). */
    poLineIndex: z.number().int().nonnegative().nullable().optional(),
    productId: z.string().trim().min(1, 'Product ID is required.'),
    variantId: z.string().trim().min(1).nullable().optional(),
    receivedQty: positiveQuantitySchema,
    acceptedQty: nonNegativeQuantitySchema,
    damagedRejectedQty: nonNegativeQuantitySchema.optional().default(0),
    unitCostMinor: paiseSchema,
    gstPercent: gstSlabSchema.default(0),
    taxInclusive: z.boolean().default(false),
    hsnCode: optionalHsnCodeSchema,
    /** Approved Decision #1: optional nullable metadata only; no ProductBatch ledger. */
    batchNo: optionalPurchaseText(64),
    mfgDate: optionalIsoDateOnlySchema,
    expiryDate: optionalIsoDateOnlySchema,
    rejectionReason: optionalPurchaseText(250),
    /** Approved Decision #4: excess delivery rejected by default unless explicitly overridden. */
    allowExcessOverride: z.boolean().optional().default(false),
    excessOverrideReason: optionalPurchaseText(250),
  })
  .superRefine((data, ctx) => {
    const receivedMilli = Math.round(data.receivedQty * 1000);
    const acceptedMilli = Math.round(data.acceptedQty * 1000);
    const damagedMilli = Math.round(data.damagedRejectedQty * 1000);
    if (acceptedMilli + damagedMilli !== receivedMilli) {
      ctx.addIssue({
        code: 'custom',
        path: ['acceptedQty'],
        message: 'Accepted quantity plus damaged/rejected quantity must equal received quantity.',
      });
    }
    if (data.mfgDate && data.expiryDate && data.expiryDate < data.mfgDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiryDate'],
        message: 'Expiry date cannot be earlier than manufacturing date.',
      });
    }
    if (data.allowExcessOverride && !data.excessOverrideReason) {
      ctx.addIssue({
        code: 'custom',
        path: ['excessOverrideReason'],
        message: 'Provide a reason when overriding excess delivery quantity.',
      });
    }
  });
export type GoodsReceiptLineInput = z.infer<typeof goodsReceiptLineInputSchema>;

export const createGoodsReceiptRequestSchema = z.object({
  supplierId: z.string().trim().min(1, 'Supplier is required.'),
  /** Nullable for direct walk-in/mandi GRN without a PO (Decision #3). */
  poId: z.string().trim().min(1).nullable().optional().default(null),
  receivedDate: isoDateOnlySchema,
  challanNo: optionalPurchaseText(64),
  items: z
    .array(goodsReceiptLineInputSchema)
    .min(1, 'Add at least one received line item.')
    .max(200),
  /** Approved Decision #8: unchecked by default. */
  updateProductPurchasePrice: z.boolean().optional().default(false),
  notes: optionalPurchaseText(500),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type CreateGoodsReceiptRequest = z.infer<typeof createGoodsReceiptRequestSchema>;

export const goodsReceiptLineDtoSchema = z.object({
  lineIndex: z.number().int().nonnegative(),
  poLineIndex: z.number().int().nonnegative().nullable(),
  productId: z.string(),
  variantId: z.string().nullable(),
  productName: z.string(),
  sku: z.string(),
  unitCode: z.string(),
  hsnCode: z.string().nullable(),
  orderedQtyMilli: nonNegativeQuantityMilliSchema.nullable(),
  receivedQtyMilli: positiveQuantityMilliSchema,
  acceptedQtyMilli: nonNegativeQuantityMilliSchema,
  damagedRejectedQtyMilli: nonNegativeQuantityMilliSchema,
  missingQtyMilli: nonNegativeQuantityMilliSchema,
  excessQtyMilli: nonNegativeQuantityMilliSchema,
  unitCostMinor: paiseSchema,
  gstPercent: gstSlabSchema,
  taxInclusive: z.boolean(),
  batchNo: z.string().nullable(),
  mfgDate: isoDateOnlySchema.nullable(),
  expiryDate: isoDateOnlySchema.nullable(),
  rejectionReason: z.string().nullable(),
  stockMovementId: z.string().nullable(),
});
export type GoodsReceiptLineDto = z.infer<typeof goodsReceiptLineDtoSchema>;

export const goodsReceiptDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  grnNumber: z.string(),
  financialYear: z.string().regex(/^\d{4}$/),
  poId: z.string().nullable(),
  poNumber: z.string().nullable(),
  supplierId: z.string(),
  supplierSnapshot: supplierSnapshotSchema,
  receivedDate: isoDateOnlySchema,
  deliveryMode: grnDeliveryModeSchema,
  challanNo: z.string().nullable(),
  items: z.array(goodsReceiptLineDtoSchema),
  totalAcceptedQtyMilli: nonNegativeQuantityMilliSchema,
  totalDamagedQtyMilli: nonNegativeQuantityMilliSchema,
  totalAcceptedValueMinor: paiseSchema,
  notes: z.string().nullable(),
  receivedByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type GoodsReceiptDto = z.infer<typeof goodsReceiptDtoSchema>;

export const paginatedGoodsReceiptsResponseSchema = z.object({
  items: z.array(goodsReceiptDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedGoodsReceiptsResponse = z.infer<typeof paginatedGoodsReceiptsResponseSchema>;

// --- 4. Purchase Invoices & 3-Way Match ---
// Approved Decision #2: invoice PDF/photo uploads deferred until object storage exists.

export const purchaseInvoiceMatchStatusSchema = z.enum([
  'MATCHED',
  'MISMATCH_QTY',
  'MISMATCH_PRICE',
  'VARIANCE_APPROVED',
  'DIRECT_BILL',
]);
export type PurchaseInvoiceMatchStatus = z.infer<typeof purchaseInvoiceMatchStatusSchema>;

export const purchaseInvoiceStatusSchema = z.enum(['DRAFT_PENDING_REVIEW', 'POSTED', 'VOIDED']);
export type PurchaseInvoiceStatus = z.infer<typeof purchaseInvoiceStatusSchema>;

export const purchaseInvoicePaymentStatusSchema = z.enum(['UNPAID', 'PARTIAL', 'PAID']);
export type PurchaseInvoicePaymentStatus = z.infer<typeof purchaseInvoicePaymentStatusSchema>;

export const purchaseInvoiceLineInputSchema = z.object({
  productId: z.string().trim().min(1, 'Product ID is required.'),
  variantId: z.string().trim().min(1).nullable().optional(),
  grnId: z.string().trim().min(1).nullable().optional(),
  grnLineIndex: z.number().int().nonnegative().nullable().optional(),
  quantity: positiveQuantitySchema,
  unitCostMinor: paiseSchema,
  gstPercent: gstSlabSchema.default(0),
  taxInclusive: z.boolean().default(false),
  lineDiscount: discountInputSchema.optional(),
  hsnCode: optionalHsnCodeSchema,
});
export type PurchaseInvoiceLineInput = z.infer<typeof purchaseInvoiceLineInputSchema>;

export const createPurchaseInvoiceRequestSchema = z
  .object({
    supplierId: z.string().trim().min(1, 'Supplier is required.'),
    supplierInvoiceNo: z
      .string()
      .trim()
      .min(1, 'Supplier invoice number is required.')
      .max(64, 'Supplier invoice number cannot exceed 64 characters.'),
    poId: z.string().trim().min(1).nullable().optional().default(null),
    grnIds: z.array(z.string().trim().min(1)).max(50).optional().default([]),
    invoiceDate: isoDateOnlySchema,
    dueDate: optionalIsoDateOnlySchema,
    items: z
      .array(purchaseInvoiceLineInputSchema)
      .min(1, 'Invoice must contain at least one line item.')
      .max(200),
    billDiscount: discountInputSchema.optional(),
    freightChargeMinor: paiseSchema.optional().default(0),
    freightGstPercent: gstSlabSchema.optional().default(0),
    freightTaxInclusive: z.boolean().optional().default(false),
    otherChargeMinor: paiseSchema.optional().default(0),
    enableRoundOff: z.boolean().optional().default(false),
    notes: optionalPurchaseText(500),
    idempotencyKey: requiredIdempotencyKeySchema,
  })
  .superRefine((data, ctx) => {
    if (data.dueDate && data.dueDate < data.invoiceDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['dueDate'],
        message: 'Due date cannot be earlier than invoice date.',
      });
    }
  });
export type CreatePurchaseInvoiceRequest = z.infer<typeof createPurchaseInvoiceRequestSchema>;

export const approveInvoiceVarianceRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Variance approval reason is required.').max(300),
});
export type ApproveInvoiceVarianceRequest = z.infer<typeof approveInvoiceVarianceRequestSchema>;

export const voidPurchaseInvoiceRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Invoice void reason is required.').max(300),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type VoidPurchaseInvoiceRequest = z.infer<typeof voidPurchaseInvoiceRequestSchema>;

export const purchaseInvoiceLineDtoSchema = purchaseComputedLineSchema.extend({
  productName: z.string(),
  sku: z.string(),
  unitCode: z.string(),
  hsnCode: z.string().nullable(),
  grnId: z.string().nullable(),
  grnLineIndex: z.number().int().nonnegative().nullable(),
});
export type PurchaseInvoiceLineDto = z.infer<typeof purchaseInvoiceLineDtoSchema>;

export const purchaseInvoiceDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  internalRef: z.string(),
  supplierInvoiceNo: z.string(),
  supplierId: z.string(),
  supplierSnapshot: supplierSnapshotSchema,
  poId: z.string().nullable(),
  poNumber: z.string().nullable(),
  grnIds: z.array(z.string()),
  invoiceDate: isoDateOnlySchema,
  dueDate: isoDateOnlySchema,
  isInterState: z.boolean(),
  isItcEligibleHint: z.boolean(),
  matchStatus: purchaseInvoiceMatchStatusSchema,
  matchNotes: z.string().nullable(),
  status: purchaseInvoiceStatusSchema,
  paymentStatus: purchaseInvoicePaymentStatusSchema,
  items: z.array(purchaseInvoiceLineDtoSchema),
  freightChargeMinor: paiseSchema,
  freightGstPercent: gstSlabSchema,
  otherChargeMinor: paiseSchema,
  subtotalMinor: paiseSchema,
  totalDiscountMinor: paiseSchema,
  totalTaxableMinor: paiseSchema,
  totalCgstMinor: paiseSchema,
  totalSgstMinor: paiseSchema,
  totalIgstMinor: paiseSchema,
  totalTaxMinor: paiseSchema,
  roundOffMinor: z.number().int().min(-49).max(50),
  grandTotalMinor: paiseSchema,
  paidMinor: paiseSchema,
  creditedMinor: paiseSchema,
  outstandingMinor: paiseSchema,
  notes: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type PurchaseInvoiceDto = z.infer<typeof purchaseInvoiceDtoSchema>;

export const paginatedPurchaseInvoicesResponseSchema = z.object({
  items: z.array(purchaseInvoiceDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedPurchaseInvoicesResponse = z.infer<
  typeof paginatedPurchaseInvoicesResponseSchema
>;

// --- 5. Supplier Payments & Dues ---

export const supplierPaymentTypeSchema = z.enum(['FULL', 'PARTIAL', 'ADVANCE']);
export type SupplierPaymentType = z.infer<typeof supplierPaymentTypeSchema>;

export const supplierPaymentMethodSchema = z.enum([
  'CASH',
  'UPI',
  'BANK_TRANSFER',
  'CHEQUE',
  'OTHER',
]);
export type SupplierPaymentMethod = z.infer<typeof supplierPaymentMethodSchema>;

export const supplierPaymentVerificationSourceSchema = z.enum(['MANUAL', 'PROVIDER_VERIFIED']);
export type SupplierPaymentVerificationSource = z.infer<
  typeof supplierPaymentVerificationSourceSchema
>;

export const supplierPaymentStatusSchema = z.enum([
  'RECORDED_MANUAL',
  'PENDING_CLEARANCE',
  'CLEARED',
  'BOUNCED',
  'REVERSED',
]);
export type SupplierPaymentStatus = z.infer<typeof supplierPaymentStatusSchema>;

export const paymentAllocationInputSchema = z.object({
  invoiceId: z.string().trim().min(1, 'Invoice ID is required.'),
  amountMinor: paiseSchema.refine((v) => v > 0, 'Allocated amount must be greater than zero.'),
});
export type PaymentAllocationInput = z.infer<typeof paymentAllocationInputSchema>;

export const createSupplierPaymentRequestSchema = z
  .object({
    supplierId: z.string().trim().min(1, 'Supplier is required.'),
    paymentType: supplierPaymentTypeSchema,
    paymentMethod: supplierPaymentMethodSchema,
    amountMinor: paiseSchema.refine((v) => v > 0, 'Payment amount must be greater than zero.'),
    paymentDate: isoDateOnlySchema,
    referenceNo: optionalPaymentReferenceSchema,
    chequeDate: optionalIsoDateOnlySchema,
    bankName: optionalPurchaseText(100),
    allocations: z.array(paymentAllocationInputSchema).max(100).optional().default([]),
    notes: optionalPurchaseText(300),
    idempotencyKey: requiredIdempotencyKeySchema,
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    let totalAllocated = 0n;
    for (const [idx, alloc] of data.allocations.entries()) {
      if (seen.has(alloc.invoiceId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['allocations', idx, 'invoiceId'],
          message: 'Duplicate invoice allocation entry.',
        });
      }
      seen.add(alloc.invoiceId);
      totalAllocated += BigInt(alloc.amountMinor);
    }
    if (totalAllocated > BigInt(data.amountMinor)) {
      ctx.addIssue({
        code: 'custom',
        path: ['allocations'],
        message: 'Total allocated amount cannot exceed payment amount.',
      });
    }
    if (data.paymentType === 'ADVANCE' && data.allocations.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['allocations'],
        message: 'Advance payments must not include invoice allocations at creation time.',
      });
    }
  });
export type CreateSupplierPaymentRequest = z.infer<typeof createSupplierPaymentRequestSchema>;

export const allocateAdvancePaymentRequestSchema = z.object({
  allocations: z
    .array(paymentAllocationInputSchema)
    .min(1, 'Select at least one invoice to allocate.')
    .max(100),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type AllocateAdvancePaymentRequest = z.infer<typeof allocateAdvancePaymentRequestSchema>;

export const reverseSupplierPaymentRequestSchema = z.object({
  status: z.enum(['BOUNCED', 'REVERSED']),
  reason: z.string().trim().min(3, 'Reversal reason is required.').max(300),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type ReverseSupplierPaymentRequest = z.infer<typeof reverseSupplierPaymentRequestSchema>;

export const supplierPaymentAllocationDtoSchema = z.object({
  invoiceId: z.string(),
  supplierInvoiceNo: z.string(),
  allocatedMinor: paiseSchema,
  allocatedAt: z.iso.datetime(),
});
export type SupplierPaymentAllocationDto = z.infer<typeof supplierPaymentAllocationDtoSchema>;

export const supplierPaymentDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  voucherNumber: z.string(),
  supplierId: z.string(),
  supplierName: z.string(),
  paymentType: supplierPaymentTypeSchema,
  paymentMethod: supplierPaymentMethodSchema,
  verificationSource: supplierPaymentVerificationSourceSchema,
  status: supplierPaymentStatusSchema,
  amountMinor: paiseSchema,
  allocatedTotalMinor: paiseSchema,
  unallocatedAdvanceMinor: paiseSchema,
  paymentDate: isoDateOnlySchema,
  referenceNo: z.string().nullable(),
  allocations: z.array(supplierPaymentAllocationDtoSchema),
  notes: z.string().nullable(),
  recordedByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type SupplierPaymentDto = z.infer<typeof supplierPaymentDtoSchema>;

export const paginatedSupplierPaymentsResponseSchema = z.object({
  items: z.array(supplierPaymentDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedSupplierPaymentsResponse = z.infer<
  typeof paginatedSupplierPaymentsResponseSchema
>;

export const supplierDuesRowDtoSchema = z.object({
  supplierId: z.string(),
  businessName: z.string(),
  phone: z.string(),
  bucket: z.enum(['NOT_DUE', 'DUE_SOON', 'OVERDUE']),
  oldestUnpaidInvoiceNo: z.string().nullable(),
  oldestDueDate: isoDateOnlySchema.nullable(),
  currentDueMinor: paiseSchema,
  overdueMinor: paiseSchema,
  totalOutstandingMinor: paiseSchema,
});
export type SupplierDuesRowDto = z.infer<typeof supplierDuesRowDtoSchema>;

export const supplierDuesResponseSchema = z.object({
  agingBuckets: z.object({
    days0to30Minor: paiseSchema,
    days31to60Minor: paiseSchema,
    days61to90Minor: paiseSchema,
    days90PlusMinor: paiseSchema,
  }),
  totalDueMinor: paiseSchema,
  totalOverdueMinor: paiseSchema,
  items: z.array(supplierDuesRowDtoSchema),
});
export type SupplierDuesResponse = z.infer<typeof supplierDuesResponseSchema>;

// --- 6. Purchase Returns & Debit Notes / Supplier Credit Notes ---

export const purchaseReturnReasonSchema = z.enum([
  'DAMAGED',
  'EXPIRED',
  'INCORRECT_PRODUCT',
  'EXCESS_QUANTITY',
  'QUALITY_ISSUE',
  'OTHER',
]);
export type PurchaseReturnReason = z.infer<typeof purchaseReturnReasonSchema>;

export const purchaseReturnSettlementTypeSchema = z.enum(['ADJUST_PAYABLE', 'SUPPLIER_REFUND']);
export type PurchaseReturnSettlementType = z.infer<typeof purchaseReturnSettlementTypeSchema>;

export const purchaseReturnStockActionSchema = z.enum(['RESTOCK_DEDUCT', 'REJECTED_AT_DOCK']);
export type PurchaseReturnStockAction = z.infer<typeof purchaseReturnStockActionSchema>;

export const purchaseReturnLineInputSchema = z.object({
  grnLineIndex: z.number().int().nonnegative(),
  productId: z.string().trim().min(1, 'Product ID is required.'),
  variantId: z.string().trim().min(1).nullable().optional(),
  returnQty: positiveQuantitySchema,
  stockAction: purchaseReturnStockActionSchema,
});
export type PurchaseReturnLineInput = z.infer<typeof purchaseReturnLineInputSchema>;

export const createPurchaseReturnRequestSchema = z.object({
  supplierId: z.string().trim().min(1, 'Supplier is required.'),
  grnId: z.string().trim().min(1, 'Original GRN is required.'),
  invoiceId: z.string().trim().min(1).nullable().optional().default(null),
  returnDate: isoDateOnlySchema,
  reason: purchaseReturnReasonSchema,
  settlementType: purchaseReturnSettlementTypeSchema.optional().default('ADJUST_PAYABLE'),
  supplierCreditNoteNo: optionalPurchaseText(64),
  supplierCreditNoteDate: optionalIsoDateOnlySchema,
  items: z
    .array(purchaseReturnLineInputSchema)
    .min(1, 'Select at least one line item to return.')
    .max(200),
  notes: optionalPurchaseText(500),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type CreatePurchaseReturnRequest = z.infer<typeof createPurchaseReturnRequestSchema>;

export const attachSupplierCreditNoteRequestSchema = z.object({
  supplierCreditNoteNo: z
    .string()
    .trim()
    .min(1, 'Supplier credit note number is required.')
    .max(64),
  supplierCreditNoteDate: isoDateOnlySchema,
});
export type AttachSupplierCreditNoteRequest = z.infer<typeof attachSupplierCreditNoteRequestSchema>;

export const purchaseReturnLineDtoSchema = z.object({
  grnLineIndex: z.number().int().nonnegative(),
  productId: z.string(),
  variantId: z.string().nullable(),
  productName: z.string(),
  sku: z.string(),
  unitCode: z.string(),
  hsnCode: z.string().nullable(),
  stockAction: purchaseReturnStockActionSchema,
  returnQtyMilli: positiveQuantityMilliSchema,
  unitCostMinor: paiseSchema,
  gstPercent: gstSlabSchema,
  taxInclusive: z.boolean(),
  taxableMinor: paiseSchema,
  cgstMinor: paiseSchema,
  sgstMinor: paiseSchema,
  igstMinor: paiseSchema,
  taxMinor: paiseSchema,
  lineTotalMinor: paiseSchema,
  stockMovementId: z.string().nullable(),
});
export type PurchaseReturnLineDto = z.infer<typeof purchaseReturnLineDtoSchema>;

export const purchaseReturnDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  returnNumber: z.string(),
  supplierId: z.string(),
  supplierName: z.string(),
  poId: z.string().nullable(),
  grnId: z.string(),
  invoiceId: z.string().nullable(),
  returnDate: isoDateOnlySchema,
  reason: purchaseReturnReasonSchema,
  settlementType: purchaseReturnSettlementTypeSchema,
  supplierCreditNoteNo: z.string().nullable(),
  supplierCreditNoteDate: isoDateOnlySchema.nullable(),
  items: z.array(purchaseReturnLineDtoSchema),
  subtotalMinor: paiseSchema,
  totalTaxableMinor: paiseSchema,
  totalCgstMinor: paiseSchema,
  totalSgstMinor: paiseSchema,
  totalIgstMinor: paiseSchema,
  totalTaxMinor: paiseSchema,
  roundOffMinor: z.number().int().min(-49).max(50),
  grandTotalMinor: paiseSchema,
  notes: z.string().nullable(),
  createdByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type PurchaseReturnDto = z.infer<typeof purchaseReturnDtoSchema>;

export const paginatedPurchaseReturnsResponseSchema = z.object({
  items: z.array(purchaseReturnDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedPurchaseReturnsResponse = z.infer<
  typeof paginatedPurchaseReturnsResponseSchema
>;

// --- 7. Immutable Supplier Ledger Entries ---
// Payable-centric sign convention:
//   CREDIT_PAYABLE => signedAmountMinor > 0 (increases what shop owes supplier)
//   DEBIT_PAYABLE  => signedAmountMinor < 0 (decreases what shop owes supplier)

export const supplierLedgerEntryTypeSchema = z.enum([
  'OPENING_BALANCE',
  'PURCHASE_INVOICE',
  'SUPPLIER_PAYMENT',
  'PURCHASE_RETURN',
  'CREDIT_NOTE_ADJUSTMENT',
  'SUPPLIER_REFUND_RECEIVED',
  'PAYMENT_REVERSAL',
  'INVOICE_VOID_REVERSAL',
]);
export type SupplierLedgerEntryType = z.infer<typeof supplierLedgerEntryTypeSchema>;

export const supplierLedgerDirectionSchema = z.enum(['CREDIT_PAYABLE', 'DEBIT_PAYABLE']);
export type SupplierLedgerDirection = z.infer<typeof supplierLedgerDirectionSchema>;

export const supplierLedgerSourceDocTypeSchema = z.enum([
  'SUPPLIER',
  'PURCHASE_INVOICE',
  'SUPPLIER_PAYMENT',
  'PURCHASE_RETURN',
]);
export type SupplierLedgerSourceDocType = z.infer<typeof supplierLedgerSourceDocTypeSchema>;

export const supplierLedgerEntryDtoSchema = z
  .object({
    id: z.string(),
    shopId: z.string(),
    supplierId: z.string(),
    entryType: supplierLedgerEntryTypeSchema,
    direction: supplierLedgerDirectionSchema,
    signedAmountMinor: signedPaiseSchema,
    runningBalanceMinor: signedPaiseSchema,
    currency: z.literal('INR'),
    entryDate: isoDateOnlySchema,
    sourceDocType: supplierLedgerSourceDocTypeSchema,
    sourceDocId: z.string(),
    sourceDocRef: z.string(),
    notes: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .superRefine((data, ctx) => {
    if (data.direction === 'CREDIT_PAYABLE' && data.signedAmountMinor < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['signedAmountMinor'],
        message: 'CREDIT_PAYABLE entries must have a non-negative signed amount.',
      });
    }
    if (data.direction === 'DEBIT_PAYABLE' && data.signedAmountMinor > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['signedAmountMinor'],
        message: 'DEBIT_PAYABLE entries must have a non-positive signed amount.',
      });
    }
  });
export type SupplierLedgerEntryDto = z.infer<typeof supplierLedgerEntryDtoSchema>;

export const supplierLedgerResponseSchema = z.object({
  supplierId: z.string(),
  outstandingMinor: signedPaiseSchema,
  unallocatedAdvanceMinor: paiseSchema,
  items: z.array(supplierLedgerEntryDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type SupplierLedgerResponse = z.infer<typeof supplierLedgerResponseSchema>;
