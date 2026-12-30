import { z } from 'zod';
import { paiseSchema } from './inventory.js';
import { optionalPaymentReferenceSchema } from './pos.js';
import {
  isoDateOnlySchema,
  optionalIsoDateOnlySchema,
  optionalNullableGstinSchema,
  requiredIdempotencyKeySchema,
  signedPaiseSchema,
} from './purchases.js';
import {
  INDIAN_STATES,
  indianPhoneSchema,
  optionalEmailSchema,
  optionalGstinSchema,
  pincodeSchema,
} from './shop.js';

// --- Shared Customer & Khata Primitives ---

const optionalCustomerText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((val) => (val === '' ? null : val))
    .nullable()
    .optional();

const optionalAlternatePhoneSchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? null : val.replace(/[\s-]/g, '').replace(/^\+91/, '')))
  .nullable()
  .optional()
  .refine(
    (val) => val === undefined || val === null || /^[6-9]\d{9}$/.test(val),
    'Enter a valid 10-digit Indian alternate phone number.',
  );

const optionalPincodeSchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional()
  .refine(
    (val) => val === undefined || val === null || pincodeSchema.safeParse(val).success,
    'Enter a valid 6-digit Indian PIN code.',
  );

export const customerCounterPrefixSchema = z.enum(['CUST', 'REC', 'RCP', 'ADJ']);
export type CustomerCounterPrefix = z.infer<typeof customerCounterPrefixSchema>;

export const customerCounterSchema = z.object({
  shopId: z.string().trim().min(1),
  financialYear: z
    .string()
    .regex(/^(?:\d{4}|GLOBAL)$/, 'Financial year must be a 4-digit code or GLOBAL.'),
  prefix: customerCounterPrefixSchema,
  seq: z.number().int().nonnegative(),
});
export type CustomerCounterDto = z.infer<typeof customerCounterSchema>;

// --- 1. Shop Credit Policy (Approved Decision #3 & #1) ---

export const creditOverdueActionSchema = z.enum(['WARN', 'BLOCK']);
export type CreditOverdueAction = z.infer<typeof creditOverdueActionSchema>;

export const creditLimitExceededActionSchema = z.enum(['BLOCK', 'REQUIRE_OVERRIDE']);
export type CreditLimitExceededAction = z.infer<typeof creditLimitExceededActionSchema>;

export const DEFAULT_SHOP_CREDIT_POLICY = {
  creditEnabledByDefault: false,
  defaultCreditLimitMinor: null,
  defaultCreditPeriodDays: 15,
  overdueGraceDays: 0,
  overdueAction: 'BLOCK',
  limitExceededAction: 'REQUIRE_OVERRIDE',
  allowStandaloneManualUdhaar: false,
} as const;

export const shopCreditPolicySchema = z.object({
  shopId: z.string().trim().min(1),
  creditEnabledByDefault: z.boolean().default(false),
  /** null means NO credit limit configured (NEVER unlimited credit). */
  defaultCreditLimitMinor: paiseSchema.nullable().default(null),
  defaultCreditPeriodDays: z.number().int().min(0).max(365).default(15),
  overdueGraceDays: z.number().int().min(0).max(90).default(0),
  overdueAction: creditOverdueActionSchema.default('BLOCK'),
  limitExceededAction: creditLimitExceededActionSchema.default('REQUIRE_OVERRIDE'),
  /** Disabled by default; only SHOP_OWNER may enable. */
  allowStandaloneManualUdhaar: z.boolean().default(false),
  updatedAt: z.iso.datetime(),
});
export type ShopCreditPolicyDto = z.infer<typeof shopCreditPolicySchema>;

export const updateShopCreditPolicySchema = z.object({
  creditEnabledByDefault: z.boolean().optional(),
  /** null means NO credit limit configured (NEVER unlimited credit). */
  defaultCreditLimitMinor: paiseSchema.nullable().optional(),
  defaultCreditPeriodDays: z.number().int().min(0).max(365).optional(),
  overdueGraceDays: z.number().int().min(0).max(90).optional(),
  overdueAction: creditOverdueActionSchema.optional(),
  limitExceededAction: creditLimitExceededActionSchema.optional(),
  allowStandaloneManualUdhaar: z.boolean().optional(),
});
export type UpdateShopCreditPolicyRequest = z.infer<typeof updateShopCreditPolicySchema>;

// --- 2. Customer Profile, Contact & Credit Config ---

export const customerSegmentSchema = z.enum(['REGULAR', 'WHOLESALE', 'PREMIUM', 'VIP']);
export type CustomerSegment = z.infer<typeof customerSegmentSchema>;

export const customerPreferredChannelSchema = z.enum(['WHATSAPP', 'SMS', 'CALL', 'NONE']);
export type CustomerPreferredChannel = z.infer<typeof customerPreferredChannelSchema>;

export const customerStatusSchema = z.enum(['ACTIVE', 'ON_HOLD', 'ARCHIVED']);
export type CustomerStatus = z.infer<typeof customerStatusSchema>;

export const customerLedgerDirectionSchema = z.enum(['DEBIT_RECEIVABLE', 'CREDIT_RECEIVABLE']);
export type CustomerLedgerDirection = z.infer<typeof customerLedgerDirectionSchema>;

export const customerAddressSchema = z.object({
  houseOrShop: optionalCustomerText(120),
  street: optionalCustomerText(200),
  city: optionalCustomerText(80),
  state: z.enum(INDIAN_STATES).nullable().optional(),
  pincode: optionalPincodeSchema,
});
export type CustomerAddressDto = z.infer<typeof customerAddressSchema>;

export const customerTagsSchema = z
  .array(z.string().trim().min(1).max(32))
  .max(10, 'Maximum 10 tags allowed per customer.')
  .default([]);

export const createCustomerSchema = z
  .object({
    name: z.string().trim().min(2, 'Customer name must be at least 2 characters.').max(120),
    phone: indianPhoneSchema,
    alternatePhone: optionalAlternatePhoneSchema,
    email: optionalEmailSchema,
    address: customerAddressSchema.optional(),
    gstin: optionalGstinSchema,
    segment: customerSegmentSchema.optional().default('REGULAR'),
    tags: customerTagsSchema.optional().default([]),
    preferredChannel: customerPreferredChannelSchema.optional().default('WHATSAPP'),
    notes: optionalCustomerText(500),
    creditEnabled: z.boolean().optional(),
    /** null means NO credit limit configured (NEVER unlimited credit). */
    creditLimitMinor: paiseSchema.nullable().optional().default(null),
    creditPeriodDays: z.number().int().min(0).max(365).nullable().optional().default(null),
    /** Non-negative magnitude in paise; pair with openingBalanceDirection + reason. */
    openingBalanceMinor: paiseSchema.optional().default(0),
    /** DEBIT_RECEIVABLE = positive Baaki (customer owes shop); CREDIT_RECEIVABLE = negative Jama (Owner-only). */
    openingBalanceDirection: customerLedgerDirectionSchema.nullable().optional().default(null),
    openingBalanceReason: optionalCustomerText(300),
    openingDueDate: optionalIsoDateOnlySchema,
    idempotencyKey: requiredIdempotencyKeySchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.openingBalanceMinor > 0) {
      if (!data.openingBalanceDirection) {
        ctx.addIssue({
          code: 'custom',
          path: ['openingBalanceDirection'],
          message: 'Specify whether the opening balance is Baaki (debit) or Jama (credit).',
        });
      }
      if (!data.openingBalanceReason || data.openingBalanceReason.trim().length < 3) {
        ctx.addIssue({
          code: 'custom',
          path: ['openingBalanceReason'],
          message: 'An audit reason is required when setting a non-zero opening balance.',
        });
      }
    } else if (
      data.openingBalanceDirection !== null &&
      data.openingBalanceDirection !== undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['openingBalanceDirection'],
        message: 'Opening balance direction must be omitted when opening balance is zero.',
      });
    }
  });
export type CreateCustomerRequest = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: indianPhoneSchema.optional(),
  alternatePhone: optionalAlternatePhoneSchema,
  email: optionalEmailSchema,
  address: customerAddressSchema.optional(),
  gstin: optionalNullableGstinSchema,
  segment: customerSegmentSchema.optional(),
  tags: customerTagsSchema.optional(),
  preferredChannel: customerPreferredChannelSchema.optional(),
  status: z.enum(['ACTIVE', 'ON_HOLD']).optional(),
  notes: optionalCustomerText(500),
});
export type UpdateCustomerRequest = z.infer<typeof updateCustomerSchema>;

export const updateCustomerCreditLimitSchema = z.object({
  creditEnabled: z.boolean().optional(),
  /** null means NO credit limit configured (NEVER unlimited credit). */
  creditLimitMinor: paiseSchema.nullable().optional(),
  creditPeriodDays: z.number().int().min(0).max(365).nullable().optional(),
  reason: z.string().trim().min(3, 'A reason is required to change credit limit.').max(300),
});
export type UpdateCustomerCreditLimitRequest = z.infer<typeof updateCustomerCreditLimitSchema>;

export const duplicateCustomerPhoneMatchSchema = z.object({
  id: z.string(),
  customerCode: z.string(),
  name: z.string(),
  phone: z.string(),
  status: customerStatusSchema,
});
export type DuplicateCustomerPhoneMatchDto = z.infer<typeof duplicateCustomerPhoneMatchSchema>;

export const customerCreditEligibilitySchema = z.object({
  creditEnabled: z.boolean(),
  effectiveCreditLimitMinor: paiseSchema.nullable(),
  effectiveCreditPeriodDays: z.number().int().nonnegative(),
  /** Gross exposure: SUM(CustomerReceivable.outstandingMinor). Advances do NOT reduce this. */
  grossOutstandingMinor: paiseSchema,
  unallocatedAdvanceMinor: paiseSchema,
  /** Derived net balance = grossOutstandingMinor - unallocatedAdvanceMinor (may be negative). */
  netBalanceMinor: signedPaiseSchema,
  /** 0 whenever effectiveCreditLimitMinor is null or 0. */
  availableCreditMinor: paiseSchema,
  isOverdue: z.boolean(),
  overdueCount: z.number().int().nonnegative(),
  overdueAmountMinor: paiseSchema,
  canExtendCreditWithoutOverride: z.boolean(),
});
export type CustomerCreditEligibilityDto = z.infer<typeof customerCreditEligibilitySchema>;

export const customerDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  customerCode: z.string(),
  name: z.string(),
  phone: z.string(),
  alternatePhone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.object({
    houseOrShop: z.string().nullable(),
    street: z.string().nullable(),
    city: z.string().nullable(),
    state: z.string().nullable(),
    pincode: z.string().nullable(),
  }),
  gstin: z.string().nullable(),
  segment: customerSegmentSchema,
  tags: z.array(z.string()),
  preferredChannel: customerPreferredChannelSchema,
  notes: z.string().nullable(),
  creditEnabled: z.boolean(),
  creditLimitMinor: paiseSchema.nullable(),
  creditPeriodDays: z.number().int().nullable(),
  openingBalanceMinor: paiseSchema,
  openingBalanceDirection: customerLedgerDirectionSchema.nullable(),
  openingBalanceReason: z.string().nullable(),
  status: customerStatusSchema,
  /** Live derived values (never stored mutably on Customer document). */
  grossOutstandingMinor: paiseSchema,
  unallocatedAdvanceMinor: paiseSchema,
  netBalanceMinor: signedPaiseSchema,
  availableCreditMinor: paiseSchema,
  isOverdue: z.boolean(),
  duplicatePhoneMatches: z.array(duplicateCustomerPhoneMatchSchema).optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type CustomerDto = z.infer<typeof customerDtoSchema>;

export const paginatedCustomersResponseSchema = z.object({
  items: z.array(customerDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedCustomersResponse = z.infer<typeof paginatedCustomersResponseSchema>;

// --- 3. Customer Receivables & Standalone Manual Udhaar ---

export const customerReceivableSourceTypeSchema = z.enum([
  'SALE',
  'OPENING_BALANCE',
  'MANUAL_UDHAAR',
  'CREDIT_ADJUSTMENT',
]);
export type CustomerReceivableSourceType = z.infer<typeof customerReceivableSourceTypeSchema>;

export const customerReceivableStatusSchema = z.enum([
  'OPEN',
  'PARTIALLY_PAID',
  'SETTLED',
  'WRITTEN_OFF',
]);
export type CustomerReceivableStatus = z.infer<typeof customerReceivableStatusSchema>;

export const customerReceivableDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  customerId: z.string(),
  receivableNumber: z.string(),
  sourceType: customerReceivableSourceTypeSchema,
  sourceDocId: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  issueDate: isoDateOnlySchema,
  dueDate: isoDateOnlySchema,
  principalMinor: paiseSchema.refine((v) => v > 0),
  paidMinor: paiseSchema,
  returnedMinor: paiseSchema,
  adjustedDownMinor: paiseSchema,
  outstandingMinor: paiseSchema,
  status: customerReceivableStatusSchema,
  overrideApprovedByName: z.string().nullable(),
  overrideReason: z.string().nullable(),
  reason: z.string().nullable(),
  notes: z.string().nullable(),
  daysPastDue: z.number().int().nonnegative(),
  invoiceAgeDays: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});
export type CustomerReceivableDto = z.infer<typeof customerReceivableDtoSchema>;

export const createManualUdhaarSchema = z.object({
  amountMinor: paiseSchema.refine((v) => v > 0, 'Udhaar amount must be greater than zero.'),
  issueDate: isoDateOnlySchema.optional(),
  dueDate: optionalIsoDateOnlySchema,
  referenceInvoiceNumber: optionalCustomerText(40),
  reason: z.string().trim().min(3, 'A mandatory reason is required for manual Udhaar.').max(300),
  overrideReason: optionalCustomerText(300),
  notes: optionalCustomerText(500),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type CreateManualUdhaarRequest = z.infer<typeof createManualUdhaarSchema>;

// --- 4. Customer Payments, Multi-Invoice Allocations & Advances ---

export const customerCollectionMethodSchema = z.enum([
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
  'CHEQUE',
  'OTHER',
]);
export type CustomerCollectionMethod = z.infer<typeof customerCollectionMethodSchema>;

export const customerPaymentMethodSchema = z.enum([
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
  'CHEQUE',
  'OTHER',
  'OPENING_ADVANCE',
  'RETURN_CREDIT_ADVANCE',
]);
export type CustomerPaymentMethod = z.infer<typeof customerPaymentMethodSchema>;

export const customerPaymentVerificationSourceSchema = z.enum([
  'CASH_COUNTER',
  'MANUAL_ENTRY',
  'OPENING_MIGRATION',
  'RETURN_SETTLEMENT',
]);
export type CustomerPaymentVerificationSource = z.infer<
  typeof customerPaymentVerificationSourceSchema
>;

export const customerPaymentStatusSchema = z.enum(['RECORDED', 'RECORDED_MANUAL', 'REVERSED']);
export type CustomerPaymentStatus = z.infer<typeof customerPaymentStatusSchema>;

export const customerReceivableAllocationInputSchema = z.object({
  receivableId: z.string().trim().min(1, 'Receivable ID is required.'),
  amountMinor: paiseSchema.refine((v) => v > 0, 'Allocation amount must be greater than zero.'),
});
export type CustomerReceivableAllocationInput = z.infer<
  typeof customerReceivableAllocationInputSchema
>;

export const customerPaymentAllocationDtoSchema = z.object({
  receivableId: z.string(),
  receivableNumber: z.string(),
  allocatedMinor: paiseSchema.refine((v) => v > 0),
  allocatedAt: z.iso.datetime(),
});
export type CustomerPaymentAllocationDto = z.infer<typeof customerPaymentAllocationDtoSchema>;

export const createCustomerPaymentSchema = z
  .object({
    amountMinor: paiseSchema.refine((v) => v > 0, 'Payment amount must be greater than zero.'),
    paymentDate: isoDateOnlySchema.optional(),
    method: customerCollectionMethodSchema,
    referenceNo: optionalPaymentReferenceSchema,
    chequeDate: optionalIsoDateOnlySchema,
    bankName: optionalCustomerText(100),
    autoAllocateFifo: z.boolean().optional().default(false),
    allocations: z.array(customerReceivableAllocationInputSchema).max(100).optional().default([]),
    notes: optionalCustomerText(300),
    idempotencyKey: requiredIdempotencyKeySchema,
  })
  .superRefine((data, ctx) => {
    if (data.autoAllocateFifo && data.allocations.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['allocations'],
        message: 'Choose either auto-FIFO allocation or explicit receivable allocations, not both.',
      });
    }
    const allocSum = data.allocations.reduce((acc, a) => acc + a.amountMinor, 0);
    if (allocSum > data.amountMinor) {
      ctx.addIssue({
        code: 'custom',
        path: ['allocations'],
        message: 'Total allocated amount cannot exceed the payment amount.',
      });
    }
    if (data.method === 'CHEQUE' && !data.referenceNo) {
      ctx.addIssue({
        code: 'custom',
        path: ['referenceNo'],
        message: 'Cheque number is required for cheque collections.',
      });
    }
  });
export type CreateCustomerPaymentRequest = z.infer<typeof createCustomerPaymentSchema>;

export const allocateCustomerAdvanceSchema = z
  .object({
    autoAllocateFifo: z.boolean().optional().default(false),
    allocations: z.array(customerReceivableAllocationInputSchema).max(100).optional().default([]),
    idempotencyKey: requiredIdempotencyKeySchema,
  })
  .superRefine((data, ctx) => {
    if (data.autoAllocateFifo && data.allocations.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['allocations'],
        message: 'Choose either auto-FIFO allocation or explicit receivable allocations, not both.',
      });
    }
    if (!data.autoAllocateFifo && data.allocations.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['allocations'],
        message: 'At least one receivable allocation is required unless autoAllocateFifo is true.',
      });
    }
  });
export type AllocateCustomerAdvanceRequest = z.infer<typeof allocateCustomerAdvanceSchema>;

export const createOpeningJamaSchema = z.object({
  amountMinor: paiseSchema.refine(
    (v) => v > 0,
    'Opening Jama advance amount must be greater than zero.',
  ),
  paymentDate: isoDateOnlySchema.optional(),
  reason: z
    .string()
    .trim()
    .min(3, 'A mandatory audit reason is required for opening Jama.')
    .max(300),
  notes: optionalCustomerText(300),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type CreateOpeningJamaRequest = z.infer<typeof createOpeningJamaSchema>;

export const reverseCustomerPaymentSchema = z.object({
  reason: z.string().trim().min(3, 'A reversal reason is required.').max(300),
  idempotencyKey: requiredIdempotencyKeySchema,
});
export type ReverseCustomerPaymentRequest = z.infer<typeof reverseCustomerPaymentSchema>;

export const customerPaymentReversalAllocationDtoSchema = z.object({
  receivableId: z.string(),
  receivableNumber: z.string(),
  restoredMinor: paiseSchema.refine((v) => v > 0),
  previousOutstandingMinor: paiseSchema,
  resultingOutstandingMinor: paiseSchema.refine((v) => v > 0),
  resultingStatus: z.enum(['OPEN', 'PARTIALLY_PAID']),
});
export type CustomerPaymentReversalAllocationDto = z.infer<
  typeof customerPaymentReversalAllocationDtoSchema
>;

export const customerPaymentReversalEventDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  customerId: z.string(),
  paymentId: z.string(),
  paymentReceiptNumber: z.string(),
  reversalNumber: z.string(),
  reversalDate: isoDateOnlySchema,
  reversedAmountMinor: paiseSchema.refine((v) => v > 0),
  reversedAllocatedMinor: paiseSchema,
  reversedUnallocatedAdvanceMinor: paiseSchema,
  restoredAllocations: z.array(customerPaymentReversalAllocationDtoSchema),
  ledgerEntryId: z.string(),
  reason: z.string(),
  reversedByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type CustomerPaymentReversalEventDto = z.infer<typeof customerPaymentReversalEventDtoSchema>;

export const customerPaymentDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  customerId: z.string(),
  customerName: z.string().optional(),
  receiptNumber: z.string(),
  paymentDate: isoDateOnlySchema,
  method: customerPaymentMethodSchema,
  verificationSource: customerPaymentVerificationSourceSchema,
  status: customerPaymentStatusSchema,
  amountMinor: paiseSchema.refine((v) => v > 0),
  allocatedTotalMinor: paiseSchema,
  unallocatedAdvanceMinor: paiseSchema,
  allocations: z.array(customerPaymentAllocationDtoSchema),
  referenceNo: z.string().nullable(),
  chequeDate: z.string().nullable(),
  bankName: z.string().nullable(),
  notes: z.string().nullable(),
  reversedAt: z.iso.datetime().nullable(),
  reversedByName: z.string().nullable(),
  reversalReason: z.string().nullable(),
  collectedByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type CustomerPaymentDto = z.infer<typeof customerPaymentDtoSchema>;

export const customerAllocationEventDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  paymentId: z.string(),
  customerId: z.string(),
  idempotencyKey: z.string(),
  allocations: z.array(customerPaymentAllocationDtoSchema),
  allocatedTotalMinor: paiseSchema.refine((v) => v > 0),
  resultingAllocatedTotalMinor: paiseSchema.refine((v) => v > 0),
  resultingUnallocatedAdvanceMinor: paiseSchema,
  allocatedByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type CustomerAllocationEventDto = z.infer<typeof customerAllocationEventDtoSchema>;

export const customerPaymentCollectionSummarySchema = z.object({
  /** Real customer collections only (CASH_COUNTER + MANUAL_ENTRY). Strictly excludes migrations & returns. */
  collectedTotalMinor: paiseSchema,
  /** Total OPENING_MIGRATION advances excluded from daily collection KPIs. */
  excludedOpeningMigrationMinor: paiseSchema,
  /** Total RETURN_SETTLEMENT advances excluded from daily collection KPIs. */
  excludedReturnSettlementMinor: paiseSchema,
});
export type CustomerPaymentCollectionSummaryDto = z.infer<
  typeof customerPaymentCollectionSummarySchema
>;

export const paginatedCustomerPaymentsResponseSchema = z.object({
  items: z.array(customerPaymentDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
  summary: customerPaymentCollectionSummarySchema.optional(),
});
export type PaginatedCustomerPaymentsResponse = z.infer<
  typeof paginatedCustomerPaymentsResponseSchema
>;

export const customerAdvancesResponseSchema = z.object({
  customerId: z.string(),
  totalUnallocatedAdvanceMinor: paiseSchema,
  /** Sum of unallocated advances from OPENING_MIGRATION only (excluded from collection KPIs). */
  openingMigrationAdvanceMinor: paiseSchema,
  items: z.array(customerPaymentDtoSchema),
});
export type CustomerAdvancesResponse = z.infer<typeof customerAdvancesResponseSchema>;

// --- 5. Customer Financial Adjustments (Owner-only) ---

export const createCustomerAdjustmentSchema = z
  .object({
    direction: customerLedgerDirectionSchema,
    amountMinor: paiseSchema.refine((v) => v > 0, 'Adjustment amount must be greater than zero.'),
    targetReceivableId: z.string().trim().min(1).nullable().optional().default(null),
    dueDate: optionalIsoDateOnlySchema,
    reason: z.string().trim().min(3, 'A mandatory audit reason is required.').max(300),
    notes: optionalCustomerText(500),
    idempotencyKey: requiredIdempotencyKeySchema,
  })
  .superRefine((data, ctx) => {
    if (data.direction === 'DEBIT_RECEIVABLE' && data.targetReceivableId) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetReceivableId'],
        message: 'A debit adjustment creates a new receivable and cannot target an existing one.',
      });
    }
  });
export type CreateCustomerAdjustmentRequest = z.infer<typeof createCustomerAdjustmentSchema>;

export const customerAdjustmentAllocationDtoSchema = z.object({
  receivableId: z.string(),
  receivableNumber: z.string(),
  appliedMinor: paiseSchema.refine((v) => v > 0),
  previousOutstandingMinor: paiseSchema,
  resultingOutstandingMinor: paiseSchema,
  resultingStatus: z.enum(['OPEN', 'PARTIALLY_PAID', 'SETTLED']),
});
export type CustomerAdjustmentAllocationDto = z.infer<typeof customerAdjustmentAllocationDtoSchema>;

export const customerAdjustmentDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  customerId: z.string(),
  adjustmentNumber: z.string(),
  adjustmentDate: isoDateOnlySchema,
  direction: customerLedgerDirectionSchema,
  amountMinor: paiseSchema.refine((v) => v > 0),
  reason: z.string(),
  notes: z.string().nullable(),
  createdReceivableId: z.string().nullable(),
  affectedReceivables: z.array(customerAdjustmentAllocationDtoSchema),
  ledgerEntryId: z.string(),
  createdByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type CustomerAdjustmentDto = z.infer<typeof customerAdjustmentDtoSchema>;

export const paginatedCustomerAdjustmentsResponseSchema = z.object({
  items: z.array(customerAdjustmentDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedCustomerAdjustmentsResponse = z.infer<
  typeof paginatedCustomerAdjustmentsResponseSchema
>;

// --- 6. Append-Only Customer Ledger (No PAYMENT_ALLOCATION / No Zero-Delta!) ---

export const customerLedgerEntryTypeSchema = z.enum([
  'OPENING_BALANCE',
  'CREDIT_SALE',
  'CUSTOMER_PAYMENT',
  'CUSTOMER_ADVANCE',
  'SALES_RETURN',
  'PAYMENT_REVERSAL',
  'CREDIT_ADJUSTMENT',
]);
export type CustomerLedgerEntryType = z.infer<typeof customerLedgerEntryTypeSchema>;

export const customerLedgerSourceDocTypeSchema = z.enum([
  'CUSTOMER',
  'SALE',
  'CUSTOMER_RECEIVABLE',
  'CUSTOMER_PAYMENT',
  'RETURN',
  'CUSTOMER_ADJUSTMENT',
]);
export type CustomerLedgerSourceDocType = z.infer<typeof customerLedgerSourceDocTypeSchema>;

export const customerLedgerEntryDtoSchema = z
  .object({
    id: z.string(),
    shopId: z.string(),
    customerId: z.string(),
    entryType: customerLedgerEntryTypeSchema,
    direction: customerLedgerDirectionSchema,
    signedAmountMinor: signedPaiseSchema.refine(
      (v) => v !== 0,
      'Zero-delta customer ledger entries are forbidden.',
    ),
    debitMinor: paiseSchema.optional(),
    creditMinor: paiseSchema.optional(),
    runningBalanceMinor: signedPaiseSchema,
    currency: z.literal('INR'),
    entryDate: isoDateOnlySchema,
    displayDate: z.string().optional(),
    sourceDocType: customerLedgerSourceDocTypeSchema,
    sourceDocId: z.string(),
    sourceDocRef: z.string(),
    receiptNumber: z.string().nullable().optional(),
    adjustmentNumber: z.string().nullable().optional(),
    reversalNumber: z.string().nullable().optional(),
    receivableNumber: z.string().nullable().optional(),
    notes: z.string().nullable(),
    createdByName: z.string(),
    createdAt: z.iso.datetime(),
  })
  .superRefine((data, ctx) => {
    if (data.direction === 'DEBIT_RECEIVABLE' && data.signedAmountMinor <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['signedAmountMinor'],
        message: 'DEBIT_RECEIVABLE entry must have positive signedAmountMinor.',
      });
    }
    if (data.direction === 'CREDIT_RECEIVABLE' && data.signedAmountMinor >= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['signedAmountMinor'],
        message: 'CREDIT_RECEIVABLE entry must have negative signedAmountMinor.',
      });
    }
  });
export type CustomerLedgerEntryDto = z.infer<typeof customerLedgerEntryDtoSchema>;

export const customerLedgerReconciliationSchema = z.object({
  reconciled: z.boolean(),
  ledgerBalanceMinor: signedPaiseSchema,
  grossOutstandingMinor: paiseSchema,
  unallocatedAdvanceMinor: paiseSchema,
  subledgerBalanceMinor: signedPaiseSchema,
  discrepancyMinor: signedPaiseSchema,
});
export type CustomerLedgerReconciliationDto = z.infer<typeof customerLedgerReconciliationSchema>;

export const customerLedgerResponseSchema = z.object({
  customer: customerDtoSchema,
  entries: z.array(customerLedgerEntryDtoSchema),
  allocationEvents: z.array(customerAllocationEventDtoSchema),
  totalDebitMinor: paiseSchema,
  totalCreditMinor: paiseSchema,
  reconciliation: customerLedgerReconciliationSchema,
});
export type CustomerLedgerResponse = z.infer<typeof customerLedgerResponseSchema>;

export const customerStatementResponseSchema = z.object({
  customer: customerDtoSchema,
  fromDate: isoDateOnlySchema,
  toDate: isoDateOnlySchema,
  openingBroughtForwardMinor: signedPaiseSchema,
  periodDebitMinor: paiseSchema,
  periodCreditMinor: paiseSchema,
  closingBalanceMinor: signedPaiseSchema,
  entries: z.array(customerLedgerEntryDtoSchema),
  allocationEvents: z.array(customerAllocationEventDtoSchema),
});
export type CustomerStatementResponse = z.infer<typeof customerStatementResponseSchema>;

export const customerLedgerShopSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  gstin: z.string().nullable(),
  phone: z.string(),
  city: z.string(),
  state: z.string(),
});
export type CustomerLedgerShopSummaryDto = z.infer<typeof customerLedgerShopSummarySchema>;

export const customerLedgerSummarySchema = z.object({
  fromDate: isoDateOnlySchema.nullable(),
  toDate: isoDateOnlySchema.nullable(),
  /** Exact sum of all ledger entries before fromDate (0 when unfiltered). */
  openingBalanceMinor: signedPaiseSchema,
  /** Sum of positive debit entries matching the selected range and filters. */
  periodDebitMinor: paiseSchema,
  /** Sum of absolute negative credit entries matching the selected range and filters. */
  periodCreditMinor: paiseSchema,
  /** openingBalanceMinor + periodDebitMinor - periodCreditMinor (historical period close). */
  closingBalanceMinor: signedPaiseSchema,
  totalTransactionCount: z.number().int().nonnegative(),
  /** Current live gross open receivables (unfiltered). */
  currentGrossOutstandingMinor: paiseSchema,
  /** Current live active unallocated advances (unfiltered). */
  currentUnallocatedAdvanceMinor: paiseSchema,
  /** Current live net balance = grossOutstanding - unallocatedAdvance. */
  currentNetBalanceMinor: signedPaiseSchema,
  reconciliation: customerLedgerReconciliationSchema,
});
export type CustomerLedgerSummaryDto = z.infer<typeof customerLedgerSummarySchema>;

export const customerLedgerViewResponseSchema = z.object({
  customer: customerDtoSchema,
  entries: z.array(customerLedgerEntryDtoSchema),
  summary: customerLedgerSummarySchema,
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type CustomerLedgerViewResponse = z.infer<typeof customerLedgerViewResponseSchema>;

export const customerStatementViewResponseSchema = z.object({
  shop: customerLedgerShopSummarySchema,
  customer: customerDtoSchema,
  fromDate: isoDateOnlySchema.nullable(),
  toDate: isoDateOnlySchema.nullable(),
  openingBalanceMinor: signedPaiseSchema,
  periodDebitMinor: paiseSchema,
  periodCreditMinor: paiseSchema,
  closingBalanceMinor: signedPaiseSchema,
  totalTransactionCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
  entries: z.array(customerLedgerEntryDtoSchema),
  currentGrossOutstandingMinor: paiseSchema,
  currentUnallocatedAdvanceMinor: paiseSchema,
  currentNetBalanceMinor: signedPaiseSchema,
  reconciliation: customerLedgerReconciliationSchema,
  generatedAt: z.iso.datetime(),
});
export type CustomerStatementViewResponse = z.infer<typeof customerStatementViewResponseSchema>;

// --- 7. Credit-Sale Return Allocation Extension Schemas (Approved Decision #4) ---

/** Extended refund enums for Milestone 19B/19C integration (keeps Phase 17 POS runtime intact in 19A). */
export const khataRefundMethodSchema = z.enum([
  'CASH',
  'UPI_MANUAL',
  'CARD_MANUAL',
  'PROVIDER_REFUND',
  'KHATA_ADJUSTMENT',
  'CUSTOMER_ADVANCE',
]);
export type KhataRefundMethod = z.infer<typeof khataRefundMethodSchema>;

export const khataRefundStatusSchema = z.enum([
  'INITIATED',
  'SUCCEEDED',
  'RECORDED_MANUAL',
  'APPLIED_TO_KHATA',
  'FAILED',
]);
export type KhataRefundStatus = z.infer<typeof khataRefundStatusSchema>;

export const excessReturnSettlementSchema = z.enum(['ORIGINAL_METHOD', 'CUSTOMER_ADVANCE']);
export type ExcessReturnSettlement = z.infer<typeof excessReturnSettlementSchema>;

export const creditReturnAllocationResultSchema = z.object({
  totalReturnMinor: paiseSchema,
  khataAdjustmentMinor: paiseSchema,
  remainingEligibleMinor: paiseSchema,
  originalRefundPayoutMinor: paiseSchema,
  customerAdvanceCreatedMinor: paiseSchema,
  resultingReceivableOutstandingMinor: paiseSchema,
  settlementMode: excessReturnSettlementSchema.nullable(),
});
export type CreditReturnAllocationResultDto = z.infer<typeof creditReturnAllocationResultSchema>;

// --- 8. Aging, Overview, Insights & Manual Reminder Logs ---

export const customerAgingBucketKeySchema = z.enum(['0_30', '31_60', '61_90', '90_PLUS']);
export type CustomerAgingBucketKey = z.infer<typeof customerAgingBucketKeySchema>;

export const customerAgingBucketsSchema = z.object({
  bucket0To30Minor: paiseSchema,
  bucket31To60Minor: paiseSchema,
  bucket61To90Minor: paiseSchema,
  bucket90PlusMinor: paiseSchema,
  bucket0To30Count: z.number().int().nonnegative(),
  bucket31To60Count: z.number().int().nonnegative(),
  bucket61To90Count: z.number().int().nonnegative(),
  bucket90PlusCount: z.number().int().nonnegative(),
});
export type CustomerAgingBucketsDto = z.infer<typeof customerAgingBucketsSchema>;

export const customerAgingRowSchema = z.object({
  customerId: z.string(),
  customerCode: z.string(),
  customerName: z.string(),
  phone: z.string(),
  segment: customerSegmentSchema,
  oldestReceivableId: z.string(),
  oldestReceivableNumber: z.string(),
  issueDate: isoDateOnlySchema,
  dueDate: isoDateOnlySchema,
  daysPastDue: z.number().int().nonnegative(),
  invoiceAgeDays: z.number().int().nonnegative(),
  dueStatus: z.enum(['NOT_DUE', 'DUE_SOON', 'OVERDUE']),
  agingBucket: customerAgingBucketKeySchema,
  grossOutstandingMinor: paiseSchema,
  unallocatedAdvanceMinor: paiseSchema,
  netBalanceMinor: signedPaiseSchema,
});
export type CustomerAgingRowDto = z.infer<typeof customerAgingRowSchema>;

export const customerAgingResponseSchema = z.object({
  asOfDate: isoDateOnlySchema,
  totalGrossOutstandingMinor: paiseSchema,
  totalOverdueMinor: paiseSchema,
  totalUnallocatedAdvanceMinor: paiseSchema,
  buckets: customerAgingBucketsSchema,
  items: z.array(customerAgingRowSchema),
});
export type CustomerAgingResponse = z.infer<typeof customerAgingResponseSchema>;

export const customerOverviewResponseSchema = z.object({
  totalCustomers: z.number().int().nonnegative(),
  activeCustomers: z.number().int().nonnegative(),
  customersWithDuesCount: z.number().int().nonnegative(),
  totalGrossOutstandingMinor: paiseSchema,
  totalUnallocatedAdvanceMinor: paiseSchema,
  /** Strictly excludes OPENING_MIGRATION & RETURN_SETTLEMENT credits. */
  collectedThisMonthMinor: paiseSchema,
  overdueAmountMinor: paiseSchema,
  overdueAccountsCount: z.number().int().nonnegative(),
  topBalances: z.array(customerAgingRowSchema),
  recentEntries: z.array(customerLedgerEntryDtoSchema),
});
export type CustomerOverviewResponse = z.infer<typeof customerOverviewResponseSchema>;

export const customerReminderChannelSchema = z.enum([
  'WHATSAPP_DRAFT_OPENED',
  'MANUAL_CALL',
  'PRINTED_STATEMENT',
]);
export type CustomerReminderChannel = z.infer<typeof customerReminderChannelSchema>;

export const createCustomerReminderLogSchema = z.object({
  channel: customerReminderChannelSchema,
  messageSnapshot: optionalCustomerText(1000),
  notes: optionalCustomerText(300),
});
export type CreateCustomerReminderLogRequest = z.infer<typeof createCustomerReminderLogSchema>;

export const customerReminderLogDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  customerId: z.string(),
  channel: customerReminderChannelSchema,
  messageSnapshot: z.string().nullable(),
  amountDueSnapshotMinor: paiseSchema,
  notes: z.string().nullable(),
  loggedByName: z.string(),
  loggedAt: z.iso.datetime(),
});
export type CustomerReminderLogDto = z.infer<typeof customerReminderLogDtoSchema>;

// --- 9. Checkpoint 19C.7 — Receivable Aging, Overview KPIs & Rule-Based Insights ---

export const customerAgingBucketTotalsSchema = z.object({
  /** Due date is today or in the future (daysPastDue === 0). */
  notDueMinor: paiseSchema,
  notDueCount: z.number().int().nonnegative(),
  /** 1–30 calendar days past dueDate (inclusive). */
  days1To30Minor: paiseSchema,
  days1To30Count: z.number().int().nonnegative(),
  /** 31–60 calendar days past dueDate (inclusive). */
  days31To60Minor: paiseSchema,
  days31To60Count: z.number().int().nonnegative(),
  /** 61–90 calendar days past dueDate (inclusive). */
  days61To90Minor: paiseSchema,
  days61To90Count: z.number().int().nonnegative(),
  /** 91+ calendar days past dueDate (> 90 days overdue). */
  days90PlusMinor: paiseSchema,
  days90PlusCount: z.number().int().nonnegative(),
});
export type CustomerAgingBucketTotalsDto = z.infer<typeof customerAgingBucketTotalsSchema>;

export const customerAgingReportRowSchema = z.object({
  customerId: z.string(),
  customerCode: z.string(),
  customerName: z.string(),
  phone: z.string(),
  status: customerStatusSchema,
  /** Gross sum of OPEN/PARTIALLY_PAID receivables (advances NOT subtracted). */
  totalOutstandingMinor: paiseSchema,
  overdueOutstandingMinor: paiseSchema,
  /** Unallocated advance held separately from gross exposure. */
  unallocatedAdvanceMinor: paiseSchema,
  buckets: customerAgingBucketTotalsSchema,
  oldestDueDate: isoDateOnlySchema,
  oldestOverdueDueDate: isoDateOnlySchema.nullable(),
  maxDaysPastDue: z.number().int().nonnegative(),
  openReceivablesCount: z.number().int().nonnegative(),
  overdueReceivablesCount: z.number().int().nonnegative(),
});
export type CustomerAgingReportRowDto = z.infer<typeof customerAgingReportRowSchema>;

export const customerAgingReportResponseSchema = z.object({
  asOfDate: isoDateOnlySchema,
  totals: customerAgingBucketTotalsSchema,
  totalGrossOutstandingMinor: paiseSchema,
  totalOverdueMinor: paiseSchema,
  totalNotDueMinor: paiseSchema,
  totalOpenReceivablesCount: z.number().int().nonnegative(),
  items: z.array(customerAgingReportRowSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type CustomerAgingReportResponse = z.infer<typeof customerAgingReportResponseSchema>;

export const customerOverviewReportResponseSchema = z.object({
  asOfDate: isoDateOnlySchema,
  totalCustomers: z.number().int().nonnegative(),
  activeCustomers: z.number().int().nonnegative(),
  onHoldCustomers: z.number().int().nonnegative(),
  archivedCustomers: z.number().int().nonnegative(),
  customersWithDuesCount: z.number().int().nonnegative(),
  customersWithOverdueCount: z.number().int().nonnegative(),
  totalGrossOutstandingMinor: paiseSchema,
  totalOverdueMinor: paiseSchema,
  totalNotDueMinor: paiseSchema,
  totalOpenReceivablesCount: z.number().int().nonnegative(),
  buckets: customerAgingBucketTotalsSchema,
  totalUnallocatedAdvanceMinor: paiseSchema,
  customersWithAdvancesCount: z.number().int().nonnegative(),
  creditEnabledCustomersCount: z.number().int().nonnegative(),
  customersExceedingCreditLimitCount: z.number().int().nonnegative(),
  customersBlockedDueToOverdueCount: z.number().int().nonnegative(),
});
export type CustomerOverviewReportResponse = z.infer<typeof customerOverviewReportResponseSchema>;

export const customerInsightTypeSchema = z.enum([
  'SIGNIFICANT_OVERDUE_BALANCE',
  'CREDIT_LIMIT_EXCEEDED',
  'CREDIT_LIMIT_APPROACHING',
  'HIGH_OUTSTANDING_EXPOSURE',
  'MULTIPLE_OVERDUE_RECEIVABLES',
  'UNALLOCATED_ADVANCE_AVAILABLE',
  'HIGH_OVERDUE_PROPORTION',
]);
export type CustomerInsightType = z.infer<typeof customerInsightTypeSchema>;

export const customerInsightSeveritySchema = z.enum(['INFO', 'WARNING', 'CRITICAL']);
export type CustomerInsightSeverity = z.infer<typeof customerInsightSeveritySchema>;

export const customerInsightItemSchema = z.object({
  type: customerInsightTypeSchema,
  severity: customerInsightSeveritySchema,
  customerId: z.string(),
  customerCode: z.string(),
  customerName: z.string(),
  title: z.string(),
  explanation: z.string(),
  amountMinor: paiseSchema,
  metrics: z.record(z.string(), z.union([z.number(), z.string(), z.boolean(), z.null()])),
  suggestedAction: z.string(),
});
export type CustomerInsightItemDto = z.infer<typeof customerInsightItemSchema>;

export const customerInsightsResponseSchema = z.object({
  asOfDate: isoDateOnlySchema,
  thresholds: z.object({
    significantOverdueDaysWarning: z.number().int().positive(),
    significantOverdueDaysCritical: z.number().int().positive(),
    creditLimitApproachingBps: z.number().int().positive(),
    highOutstandingMinor: paiseSchema,
    multipleOverdueCount: z.number().int().positive(),
    highOverdueRatioBps: z.number().int().positive(),
  }),
  total: z.number().int().nonnegative(),
  items: z.array(customerInsightItemSchema),
});
export type CustomerInsightsResponse = z.infer<typeof customerInsightsResponseSchema>;

// --- 10. Checkpoint 19C.8 — Customer Reminders & WhatsApp Draft Workflows ---

export const customerReminderCategorySchema = z.enum(['OVERDUE_PAYMENT', 'UPCOMING_DUE']);
export type CustomerReminderCategory = z.infer<typeof customerReminderCategorySchema>;

export const customerReminderLanguageSchema = z.enum(['en', 'hi']);
export type CustomerReminderLanguage = z.infer<typeof customerReminderLanguageSchema>;

export const customerReminderEventTypeSchema = z.enum(['DRAFT_GENERATED', 'MANUALLY_MARKED_SENT']);
export type CustomerReminderEventType = z.infer<typeof customerReminderEventTypeSchema>;

export const reminderReceivableSnapshotDtoSchema = z.object({
  receivableId: z.string(),
  receivableNumber: z.string(),
  dueDate: isoDateOnlySchema,
  outstandingMinor: paiseSchema,
});
export type ReminderReceivableSnapshotDto = z.infer<typeof reminderReceivableSnapshotDtoSchema>;

export const eligibleReminderCustomerDtoSchema = z.object({
  customerId: z.string(),
  customerCode: z.string(),
  customerName: z.string(),
  phone: z.string(),
  normalizedDestinationPhone: z.string(),
  category: customerReminderCategorySchema,
  /** Gross eligible outstanding for the requested reminder category (advances NOT subtracted). */
  eligibleOutstandingMinor: paiseSchema,
  /** Separate active unallocated advance pool. */
  unallocatedAdvanceMinor: paiseSchema,
  receivablesCount: z.number().int().positive(),
  receivables: z.array(reminderReceivableSnapshotDtoSchema),
  earliestDueDate: isoDateOnlySchema,
  maxDaysPastDue: z.number().int().nonnegative(),
  explanation: z.string(),
});
export type EligibleReminderCustomerDto = z.infer<typeof eligibleReminderCustomerDtoSchema>;

export const eligibleRemindersResponseSchema = z.object({
  category: customerReminderCategorySchema,
  asOfDate: isoDateOnlySchema,
  upcomingWindowDays: z.number().int().nonnegative(),
  items: z.array(eligibleReminderCustomerDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type EligibleRemindersResponse = z.infer<typeof eligibleRemindersResponseSchema>;

export const createCustomerReminderDraftSchema = z.object({
  category: customerReminderCategorySchema.default('OVERDUE_PAYMENT'),
  language: customerReminderLanguageSchema.default('en'),
  asOfDate: optionalIsoDateOnlySchema,
  upcomingWindowDays: z.number().int().min(0).max(30).default(3),
  notes: optionalCustomerText(300),
  idempotencyKey: requiredIdempotencyKeySchema.optional(),
});
export type CreateCustomerReminderDraftRequest = z.infer<typeof createCustomerReminderDraftSchema>;

export const markCustomerReminderSentSchema = z.object({
  notes: z
    .string()
    .trim()
    .min(3, 'A brief audit note is required when manually marking a reminder as sent.')
    .max(300),
  idempotencyKey: requiredIdempotencyKeySchema.optional(),
});
export type MarkCustomerReminderSentRequest = z.infer<typeof markCustomerReminderSentSchema>;

export const customerReminderHistoryItemDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  customerId: z.string(),
  channel: customerReminderChannelSchema,
  eventType: customerReminderEventTypeSchema,
  status: customerReminderEventTypeSchema,
  /** Always false: DukaanIQ records manual actions only and never verifies WhatsApp delivery. */
  deliveryVerified: z.literal(false),
  sourceDraftId: z.string().nullable(),
  category: customerReminderCategorySchema.nullable(),
  language: customerReminderLanguageSchema.nullable(),
  asOfDate: isoDateOnlySchema.nullable(),
  earliestDueDate: isoDateOnlySchema.nullable(),
  maxDaysPastDue: z.number().int().nonnegative(),
  messageSnapshot: z.string().nullable(),
  destinationPhone: z.string().nullable(),
  whatsappDraftUrl: z.string().nullable(),
  /** Snapshot of eligible outstanding at the moment this reminder event was recorded. */
  amountDueSnapshotMinor: paiseSchema,
  unallocatedAdvanceSnapshotMinor: paiseSchema,
  receivables: z.array(reminderReceivableSnapshotDtoSchema),
  notes: z.string().nullable(),
  loggedByName: z.string(),
  loggedAt: z.iso.datetime(),
  /** Derived via append-only MANUALLY_MARKED_SENT child event (for DRAFT_GENERATED rows). */
  manuallyMarkedSent: z.boolean(),
  manuallyMarkedSentAt: z.iso.datetime().nullable(),
  manuallyMarkedSentByName: z.string().nullable(),
});
export type CustomerReminderHistoryItemDto = z.infer<typeof customerReminderHistoryItemDtoSchema>;

export const customerReminderDraftResponseSchema = z.object({
  reminder: customerReminderHistoryItemDtoSchema,
  messageText: z.string(),
  normalizedDestinationPhone: z.string(),
  whatsappDraftUrl: z.string(),
  language: customerReminderLanguageSchema,
  category: customerReminderCategorySchema,
  financialContext: z.object({
    asOfDate: isoDateOnlySchema,
    upcomingWindowDays: z.number().int().nonnegative(),
    /** Amount included in the generated draft (snapshot of eligible receivables). */
    draftAmountMinor: paiseSchema,
    /** Live gross open receivables across all due dates for this customer. */
    currentGrossOutstandingMinor: paiseSchema,
    /** Separate unallocated advance balance (never subtracted from draftAmountMinor). */
    currentUnallocatedAdvanceMinor: paiseSchema,
    earliestDueDate: isoDateOnlySchema,
    maxDaysPastDue: z.number().int().nonnegative(),
    receivables: z.array(reminderReceivableSnapshotDtoSchema),
  }),
  replayed: z.boolean(),
});
export type CustomerReminderDraftResponse = z.infer<typeof customerReminderDraftResponseSchema>;

export const paginatedCustomerRemindersResponseSchema = z.object({
  items: z.array(customerReminderHistoryItemDtoSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedCustomerRemindersResponse = z.infer<
  typeof paginatedCustomerRemindersResponseSchema
>;

export const markCustomerReminderSentResponseSchema = z.object({
  reminder: customerReminderHistoryItemDtoSchema,
  replayed: z.boolean(),
});
export type MarkCustomerReminderSentResponse = z.infer<
  typeof markCustomerReminderSentResponseSchema
>;
