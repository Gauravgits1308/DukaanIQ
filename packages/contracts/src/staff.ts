import { z } from 'zod';
import { membershipStatusSchema, permissionSchema, shopRoleSchema } from './shop.js';

/** Only MANAGER and CASHIER may be invited; SHOP_OWNER can never be granted via invitation. */
export const invitableStaffRoleSchema = z.enum(['MANAGER', 'CASHIER']);
export type InvitableStaffRole = z.infer<typeof invitableStaffRoleSchema>;

export const staffInvitationStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED']);
export type StaffInvitationStatus = z.infer<typeof staffInvitationStatusSchema>;

export const AUDIT_ACTIONS = [
  'STAFF_INVITATION_CREATED',
  'STAFF_INVITATION_REVOKED',
  'STAFF_INVITATION_ACCEPTED',
  'STAFF_ROLE_CHANGED',
  'STAFF_ACCESS_REVOKED',
  'SHOP_SETTINGS_UPDATED',
  'SHOP_TAX_CONFIG_UPDATED',
] as const;

export const auditActionSchema = z.enum(AUDIT_ACTIONS);
export type AuditAction = z.infer<typeof auditActionSchema>;

export const auditTargetTypeSchema = z.enum(['SHOP_MEMBERSHIP', 'STAFF_INVITATION', 'SHOP']);
export type AuditTargetType = z.infer<typeof auditTargetTypeSchema>;

/** Safe staff membership DTO (excludes password hashes, tokens, and session fields). */
export const safeStaffMembershipSummarySchema = z.object({
  membershipId: z.string(),
  shopId: z.string(),
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  role: shopRoleSchema,
  status: membershipStatusSchema,
  permissions: z.array(permissionSchema),
  revokedAt: z.iso.datetime().nullable(),
  revokedBy: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SafeStaffMembershipSummaryDto = z.infer<typeof safeStaffMembershipSummarySchema>;

/** Safe invitation DTO (explicitly omits tokenHash and raw invitation token). */
export const safeStaffInvitationSummarySchema = z.object({
  id: z.string(),
  shopId: z.string(),
  email: z.string(),
  role: invitableStaffRoleSchema,
  status: staffInvitationStatusSchema,
  expiresAt: z.iso.datetime(),
  invitedBy: z.string(),
  acceptedBy: z.string().nullable(),
  acceptedAt: z.iso.datetime().nullable(),
  revokedBy: z.string().nullable(),
  revokedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SafeStaffInvitationSummaryDto = z.infer<typeof safeStaffInvitationSummarySchema>;

export const auditLogEntryDtoSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  actorUserId: z.string(),
  action: auditActionSchema,
  targetType: auditTargetTypeSchema,
  targetId: z.string(),
  metadata: z.record(z.string(), z.unknown()),
  requestId: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type AuditLogEntryDto = z.infer<typeof auditLogEntryDtoSchema>;

export const STAFF_INVITATION_TTL_DAYS = 7;

export const createStaffInvitationRequestSchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254, 'Email cannot exceed 254 characters.')
      .pipe(z.email('Enter a valid email address.')),
    role: invitableStaffRoleSchema,
  })
  .strict();
export type CreateStaffInvitationRequest = z.infer<typeof createStaffInvitationRequestSchema>;

export const createStaffInvitationResponseSchema = z.object({
  invitation: safeStaffInvitationSummarySchema,
  /** Returned ONCE at creation time for manual sharing; raw token is never persisted or re-exposed. */
  inviteUrl: z.string(),
  expiresInDays: z.number().int().positive(),
  manualShareOnly: z.literal(true),
});
export type CreateStaffInvitationResponse = z.infer<typeof createStaffInvitationResponseSchema>;

export const previewStaffInvitationRequestSchema = z
  .object({
    token: z.string().trim().min(20, 'Invalid invitation token.').max(256),
  })
  .strict();
export type PreviewStaffInvitationRequest = z.infer<typeof previewStaffInvitationRequestSchema>;

export const staffInvitationPreviewResponseSchema = z.object({
  shopName: z.string(),
  role: invitableStaffRoleSchema,
  maskedEmail: z.string(),
  status: z.literal('PENDING'),
  expiresAt: z.iso.datetime(),
});
export type StaffInvitationPreviewResponse = z.infer<typeof staffInvitationPreviewResponseSchema>;

export const acceptStaffInvitationRequestSchema = z
  .object({
    token: z.string().trim().min(20, 'Invalid invitation token.').max(256),
  })
  .strict();
export type AcceptStaffInvitationRequest = z.infer<typeof acceptStaffInvitationRequestSchema>;

export const acceptStaffInvitationResponseSchema = z.object({
  membership: safeStaffMembershipSummarySchema,
  invitation: safeStaffInvitationSummarySchema,
});
export type AcceptStaffInvitationResponse = z.infer<typeof acceptStaffInvitationResponseSchema>;

export const changeStaffRoleRequestSchema = z
  .object({
    role: invitableStaffRoleSchema,
  })
  .strict();
export type ChangeStaffRoleRequest = z.infer<typeof changeStaffRoleRequestSchema>;

export const paginatedStaffListResponseSchema = z.object({
  items: z.array(safeStaffMembershipSummarySchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedStaffListResponse = z.infer<typeof paginatedStaffListResponseSchema>;

export const paginatedStaffInvitationsResponseSchema = z.object({
  items: z.array(safeStaffInvitationSummarySchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedStaffInvitationsResponse = z.infer<
  typeof paginatedStaffInvitationsResponseSchema
>;

// --- Phase 21E: Cashier Accountability & Operational Summaries ---

export const MAX_ACCOUNTABILITY_RANGE_DAYS = 366;

export const operationalActivityTypeSchema = z.enum(['SALE', 'PAYMENT', 'RETURN', 'REFUND']);
export type OperationalActivityType = z.infer<typeof operationalActivityTypeSchema>;

export const accountabilityPeriodSchema = z.object({
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timezone: z.literal('Asia/Kolkata'),
  startInclusiveIso: z.iso.datetime(),
  endExclusiveIso: z.iso.datetime(),
});
export type AccountabilityPeriodDto = z.infer<typeof accountabilityPeriodSchema>;

const nonNegativePaiseInt = z.number().int().nonnegative();

export const cashierPaymentBreakdownSchema = z.object({
  /** Actual immediate non-credit collections (cashMinor + upiMinor + cardMinor). */
  collectedMinor: nonNegativePaiseInt,
  cashMinor: nonNegativePaiseInt,
  upiMinor: nonNegativePaiseInt,
  cardMinor: nonNegativePaiseInt,
  /** Credit extended through Udhaar (CREDIT); excluded from collectedMinor. */
  creditMinor: nonNegativePaiseInt,
  /** Total recorded sale tender (collectedMinor + creditMinor). */
  recordedTenderMinor: nonNegativePaiseInt,
  /** Initiated / pending payments not yet collected. */
  pendingMinor: nonNegativePaiseInt,
});
export type CashierPaymentBreakdownDto = z.infer<typeof cashierPaymentBreakdownSchema>;

export const cashierRefundBreakdownSchema = z.object({
  returnsCount: z.number().int().nonnegative(),
  returnsValueMinor: nonNegativePaiseInt,
  /** Total confirmed/applied refunds (refundPayoutsMinor + khataAdjustmentsMinor + customerAdvancesMinor). Excludes INITIATED/FAILED. */
  refundsMinor: nonNegativePaiseInt,
  /** Actual confirmed money paid out via CASH / UPI_MANUAL / CARD_MANUAL / PROVIDER_REFUND with status SUCCEEDED or RECORDED_MANUAL. */
  refundPayoutsMinor: nonNegativePaiseInt,
  /** Confirmed non-cash Khata receivable reductions (KHATA_ADJUSTMENT with status APPLIED_TO_KHATA). */
  khataAdjustmentsMinor: nonNegativePaiseInt,
  /** Confirmed non-cash customer advance pools created from excess returns (CUSTOMER_ADVANCE with status APPLIED_TO_KHATA). */
  customerAdvancesMinor: nonNegativePaiseInt,
  /** Unsettled refund records with status INITIATED; never counted in refundPayoutsMinor or refundsMinor. */
  pendingRefundsMinor: nonNegativePaiseInt,
});
export type CashierRefundBreakdownDto = z.infer<typeof cashierRefundBreakdownSchema>;

export const cashierSalesMetricsSchema = z.object({
  /** Explicitly completed sales: status in COMPLETED, PARTIALLY_RETURNED, RETURNED. */
  completedSalesCount: z.number().int().nonnegative(),
  partiallyReturnedSalesCount: z.number().int().nonnegative(),
  returnedSalesCount: z.number().int().nonnegative(),
  voidedSalesCount: z.number().int().nonnegative(),
  /** Sales with any unexpected/non-completed status outside COMPLETED/PARTIALLY_RETURNED/RETURNED/VOIDED. */
  otherStatusSalesCount: z.number().int().nonnegative(),
  splitSalesCount: z.number().int().nonnegative(),
  grossSalesMinor: nonNegativePaiseInt,
  /** Exact integer paise average (half-up rounded); null when completedSalesCount === 0. */
  averageTransactionMinor: nonNegativePaiseInt.nullable(),
  firstSaleAt: z.iso.datetime().nullable(),
  lastSaleAt: z.iso.datetime().nullable(),
});
export type CashierSalesMetricsDto = z.infer<typeof cashierSalesMetricsSchema>;

export const cashierAccountabilityRowSchema = z.object({
  /** Null when historical/source record lacked cashier attribution. */
  userId: z.string().nullable(),
  membershipId: z.string().nullable(),
  displayName: z.string(),
  role: shopRoleSchema.nullable(),
  membershipStatus: membershipStatusSchema.nullable(),
  isUnattributed: z.boolean(),
  sales: cashierSalesMetricsSchema,
  payments: cashierPaymentBreakdownSchema,
  returnsAndRefunds: cashierRefundBreakdownSchema,
});
export type CashierAccountabilityRowDto = z.infer<typeof cashierAccountabilityRowSchema>;

export const cashierAccountabilityTotalsSchema = z.object({
  sales: cashierSalesMetricsSchema,
  payments: cashierPaymentBreakdownSchema,
  returnsAndRefunds: cashierRefundBreakdownSchema,
});
export type CashierAccountabilityTotalsDto = z.infer<typeof cashierAccountabilityTotalsSchema>;

export const cashierAccountabilitySummaryResponseSchema = z.object({
  period: accountabilityPeriodSchema,
  totals: cashierAccountabilityTotalsSchema,
  cashiers: z.array(cashierAccountabilityRowSchema),
  hasUnattributedActivity: z.boolean(),
  attributionNote: z.object({
    salesField: z.literal('Sale.cashierUserId'),
    paymentsField: z.literal('Payment.recordedByUserId'),
    returnsField: z.literal('Return.processedByUserId'),
    refundsField: z.literal('Refund.processedByUserId'),
  }),
  generatedAt: z.iso.datetime(),
});
export type CashierAccountabilitySummaryResponse = z.infer<
  typeof cashierAccountabilitySummaryResponseSchema
>;

export const operationalActivityItemSchema = z.object({
  id: z.string(),
  type: operationalActivityTypeSchema,
  occurredAt: z.iso.datetime(),
  referenceNumber: z.string(),
  actorUserId: z.string().nullable(),
  actorName: z.string(),
  isUnattributed: z.boolean(),
  amountMinor: nonNegativePaiseInt,
  method: z.string().nullable(),
  status: z.string(),
  isCredit: z.boolean(),
  isNonCashAdjustment: z.boolean(),
});
export type OperationalActivityItemDto = z.infer<typeof operationalActivityItemSchema>;

export const paginatedOperationalActivityResponseSchema = z.object({
  period: accountabilityPeriodSchema,
  items: z.array(operationalActivityItemSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedOperationalActivityResponse = z.infer<
  typeof paginatedOperationalActivityResponseSchema
>;

export const memberAccountabilityResponseSchema = z.object({
  period: accountabilityPeriodSchema,
  member: z.object({
    membershipId: z.string(),
    userId: z.string(),
    name: z.string(),
    role: shopRoleSchema,
    status: membershipStatusSchema,
  }),
  summary: cashierAccountabilityRowSchema,
  activity: z.object({
    items: z.array(operationalActivityItemSchema),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    total: z.number().int().nonnegative(),
    totalPages: z.number().int().positive(),
  }),
  generatedAt: z.iso.datetime(),
});
export type MemberAccountabilityResponse = z.infer<typeof memberAccountabilityResponseSchema>;
