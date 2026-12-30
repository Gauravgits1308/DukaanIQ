import { z } from 'zod';

export const appEnvironmentSchema = z.enum(['development', 'test', 'production']);
export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;

export const apiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'INTERNAL_SERVER_ERROR',
  'BAD_REQUEST',
  'CONFLICT',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'ACCOUNT_SUSPENDED',
  'EMAIL_ALREADY_EXISTS',
  'PHONE_ALREADY_EXISTS',
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'INVALID_TOKEN',
  'FORBIDDEN',
  'INSUFFICIENT_PERMISSION',
  'SHOP_NOT_FOUND',
  'SHOP_SUSPENDED',
  'MEMBERSHIP_REQUIRED',
  'MEMBERSHIP_ALREADY_ACTIVE',
  'STAFF_INVITATION_INVALID',
  'STAFF_INVITATION_EXISTS',
  'EMAIL_NOT_VERIFIED',
  'INVITATION_EMAIL_MISMATCH',
  'SELF_ACTION_NOT_ALLOWED',
  'OWNER_PROTECTED',
  'RATE_LIMITED',
  'CATEGORY_IN_USE',
  'DUPLICATE_SKU',
  'DUPLICATE_BARCODE',
  'INSUFFICIENT_STOCK',
  'INVALID_CONVERSION',
  'OPENING_STOCK_EXISTS',
  'IDEMPOTENCY_KEY_REUSED',
  'TRANSACTIONS_REQUIRED',
  'BARCODE_NOT_FOUND',
  'PRODUCT_UNAVAILABLE',
  'PRICE_CHANGED',
  'PAYMENT_MISMATCH',
  'OVERPAYMENT_NOT_ALLOWED',
  'DUPLICATE_PAYMENT_REFERENCE',
  'DISCOUNT_NOT_ALLOWED',
  'RETURN_QTY_EXCEEDED',
  'REFUND_EXCEEDS_PAID',
  'SALE_NOT_RETURNABLE',
  'SUPPLIER_ARCHIVED',
  'DUPLICATE_GSTIN',
  'OPENING_BALANCE_IMMUTABLE',
  'INVALID_PO_STATUS',
  'PO_NOT_RECEIVABLE',
  'GRN_QTY_MISMATCH',
  'EXCESS_QTY_NOT_ALLOWED',
  'DUPLICATE_SUPPLIER_INVOICE',
  'INVOICE_GRN_SUPPLIER_MISMATCH',
  'INVOICE_QTY_EXCEEDS_GRN',
  'INVOICE_HAS_ALLOCATIONS',
  'INVOICE_NOT_POSTED',
  'ALLOCATION_SUM_EXCEEDED',
  'SUPPLIER_MISMATCH',
  'GRN_NOT_FINALIZED',
  'CUSTOMER_ARCHIVED',
  'CUSTOMER_HAS_OPEN_BALANCE',
  'CUSTOMER_REQUIRED_FOR_CREDIT',
  'CREDIT_DISABLED',
  'CREDIT_LIMIT_NOT_CONFIGURED',
  'CREDIT_LIMIT_EXCEEDED',
  'CUSTOMER_OVERDUE_BLOCKED',
  'MANUAL_UDHAAR_DISABLED',
  'INSUFFICIENT_ADVANCE',
  'RECEIVABLE_HAS_ALLOCATIONS',
  'INVALID_OPENING_BALANCE',
  'PAYMENT_REVERSAL_NOT_ALLOWED',
]);
export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

export const apiErrorResponseSchema = z.object({
  error: z.object({
    code: apiErrorCodeSchema,
    message: z.string(),
    requestId: z.string(),
    details: z.array(z.unknown()),
  }),
});
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export const databaseStatusSchema = z.enum([
  'not_configured',
  'disconnected',
  'connecting',
  'connected',
  'disconnecting',
]);
export type DatabaseStatus = z.infer<typeof databaseStatusSchema>;

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  version: z.string(),
  environment: appEnvironmentSchema,
  timestamp: z.iso.datetime(),
  uptimeSeconds: z.number().int().nonnegative(),
  requestId: z.string(),
  database: z.object({
    status: databaseStatusSchema,
  }),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
