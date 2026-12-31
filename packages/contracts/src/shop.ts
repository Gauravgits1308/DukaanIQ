import { z } from 'zod';

export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
] as const;

export const shopRoleSchema = z.enum(['SHOP_OWNER', 'MANAGER', 'CASHIER']);
export type ShopRole = z.infer<typeof shopRoleSchema>;

export const membershipStatusSchema = z.enum(['ACTIVE', 'REVOKED']);
export type MembershipStatus = z.infer<typeof membershipStatusSchema>;

export const permissionSchema = z.enum([
  'dashboard.read',
  'shop.read',
  'shop.update',
  'staff.read',
  'staff.manage',
  'inventory.read',
  'inventory.manage',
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
  'pos.read',
  'pos.sell',
  'pos.discount.apply',
  'pos.bill.hold',
  'pos.bill.cancel',
  'pos.returns.create',
  'pos.refunds.process',
  'sales.read',
  'customers.read',
  'customers.manage',
  'customers.policy.manage',
  'customers.credit.limit.manage',
  'customers.ledger.read',
  'customers.credit.sell',
  'customers.udhaar.manual',
  'customers.credit.override',
  'customers.opening_advance.create',
  'customers.payments.collect',
  'customers.payments.reverse',
  'customers.adjustments.create',
  'customers.statements.export',
  'reports.read',
  'subscription.read',
  'subscription.manage',
]);
export type Permission = z.infer<typeof permissionSchema>;

export const shopTypeSchema = z.enum([
  'KIRANA_GENERAL',
  'GROCERY_SUPERMARKET',
  'MEDICAL_PHARMACY',
  'DAIRY_BAKERY',
  'FRUIT_VEGETABLE',
  'OTHER_RETAIL',
]);
export type ShopType = z.infer<typeof shopTypeSchema>;

export const businessCategorySchema = z.enum([
  'GROCERIES_STAPLES',
  'FMCG_PACKAGED',
  'DAIRY_BEVERAGES',
  'PERSONAL_HOME_CARE',
  'MIXED_GENERAL',
]);
export type BusinessCategory = z.infer<typeof businessCategorySchema>;

export const billingPreferenceSchema = z.enum(['THERMAL_WHATSAPP', 'A4_GST', 'QUICK_CASH_UPI']);
export type BillingPreference = z.infer<typeof billingPreferenceSchema>;

export const taxConfigSchema = z.enum(['NON_GST', 'GST_REGULAR', 'GST_COMPOSITION']);
export type TaxConfig = z.infer<typeof taxConfigSchema>;

export const onboardingStatusSchema = z.enum(['INCOMPLETE', 'COMPLETED']);
export type OnboardingStatus = z.infer<typeof onboardingStatusSchema>;

export const shopStatusSchema = z.enum(['ACTIVE', 'SUSPENDED']);
export type ShopStatus = z.infer<typeof shopStatusSchema>;

export const indianPhoneSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/[\s-]/g, '').replace(/^\+91/, ''))
  .refine((val) => /^[6-9]\d{9}$/.test(val), 'Enter a valid 10-digit Indian mobile number.');

export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit Indian PIN code.');

export const optionalGstinSchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? undefined : val.toUpperCase()))
  .optional()
  .refine(
    (val) =>
      val === undefined || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val),
    'Enter a valid 15-character GSTIN or leave blank.',
  );

export const optionalEmailSchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? undefined : val.toLowerCase()))
  .optional()
  .refine((val) => val === undefined || z.email().safeParse(val).success, 'Enter a valid email.');

export const createShopRequestSchema = z.object({
  name: z.string().trim().min(2, 'Shop name must be at least 2 characters.').max(120),
  shopType: shopTypeSchema,
  businessCategory: businessCategorySchema,
  contactPhone: indianPhoneSchema,
  contactEmail: optionalEmailSchema,
  address: z.string().trim().min(5, 'Enter the shop street address.').max(250),
  city: z.string().trim().min(2, 'Enter the city name.').max(80),
  state: z.enum(INDIAN_STATES),
  pincode: pincodeSchema,
  gstin: optionalGstinSchema,
  billingPreference: billingPreferenceSchema.default('THERMAL_WHATSAPP'),
  taxConfig: taxConfigSchema.default('NON_GST'),
  openingHours: z.string().trim().min(2).max(60).default('07:00 AM - 10:00 PM'),
  weeklySchedule: z.string().trim().min(2).max(60).default('Open all 7 days'),
});
export type CreateShopRequest = z.infer<typeof createShopRequestSchema>;

export const updateOnboardingStatusRequestSchema = z.object({
  onboardingStatus: onboardingStatusSchema,
});
export type UpdateOnboardingStatusRequest = z.infer<typeof updateOnboardingStatusRequestSchema>;

export const shopSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  ownerUserId: z.string(),
  shopType: shopTypeSchema,
  businessCategory: businessCategorySchema,
  contactPhone: z.string(),
  contactEmail: z.string().nullable(),
  address: z.string(),
  city: z.string(),
  state: z.string(),
  pincode: z.string(),
  gstin: z.string().nullable(),
  billingPreference: billingPreferenceSchema,
  taxConfig: taxConfigSchema,
  currency: z.literal('INR'),
  openingHours: z.string(),
  weeklySchedule: z.string(),
  onboardingStatus: onboardingStatusSchema,
  status: shopStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ShopDto = z.infer<typeof shopSchema>;

export const shopMembershipSummarySchema = z.object({
  membershipId: z.string(),
  shopId: z.string(),
  role: shopRoleSchema,
  status: membershipStatusSchema,
  permissions: z.array(permissionSchema),
  shop: shopSchema,
});
export type ShopMembershipSummary = z.infer<typeof shopMembershipSummarySchema>;

export const userShopsResponseSchema = z.object({
  shops: z.array(shopMembershipSummarySchema),
});
export type UserShopsResponse = z.infer<typeof userShopsResponseSchema>;

export const createShopResponseSchema = z.object({
  shop: shopSchema,
  membership: z.object({
    id: z.string(),
    userId: z.string(),
    shopId: z.string(),
    role: shopRoleSchema,
    status: membershipStatusSchema,
    permissions: z.array(permissionSchema),
  }),
});
export type CreateShopResponse = z.infer<typeof createShopResponseSchema>;

// --- Phase 22A: Persistent Shop Settings ---

export const READ_ONLY_INVOICE_PREFIXES = ['INV', 'BOS', 'SAL', 'RET'] as const;

export const shopLanguageSchema = z.enum(['en', 'hi']);
export type ShopLanguage = z.infer<typeof shopLanguageSchema>;

export const DEFAULT_SHOP_REGIONAL_SETTINGS = {
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  dateFormat: 'DD/MM/YYYY',
  numberFormat: 'en-IN',
  defaultLanguage: 'en',
} as const;

export const DEFAULT_SHOP_BILLING_SETTINGS = {
  invoiceDisplayName: null as string | null,
  invoiceFooter: null as string | null,
  showGstinOnInvoice: true,
  showPhoneOnInvoice: true,
} as const;

export const DEFAULT_SHOP_INVENTORY_SETTINGS = {
  defaultLowStockThresholdMilli: 5000,
  expiryTrackingEnabled: false,
  expiryHintLeadDays: 30,
} as const;

export const shopRegionalSettingsDtoSchema = z.object({
  currency: z.literal('INR'),
  timezone: z.literal('Asia/Kolkata'),
  dateFormat: z.literal('DD/MM/YYYY'),
  numberFormat: z.literal('en-IN'),
  defaultLanguage: shopLanguageSchema,
});
export type ShopRegionalSettingsDto = z.infer<typeof shopRegionalSettingsDtoSchema>;

export const shopBillingSettingsDtoSchema = z.object({
  invoiceDisplayName: z.string().nullable(),
  invoiceFooter: z.string().nullable(),
  showGstinOnInvoice: z.boolean(),
  showPhoneOnInvoice: z.boolean(),
});
export type ShopBillingSettingsDto = z.infer<typeof shopBillingSettingsDtoSchema>;

export const shopInventorySettingsDtoSchema = z.object({
  defaultLowStockThresholdMilli: z.number().int().nonnegative(),
  expiryTrackingEnabled: z.boolean(),
  expiryHintLeadDays: z.number().int().positive(),
});
export type ShopInventorySettingsDto = z.infer<typeof shopInventorySettingsDtoSchema>;

export const shopSettingsConstraintsSchema = z.object({
  invoicePrefixes: z.array(z.enum(READ_ONLY_INVOICE_PREFIXES)),
  negativeStockAllowed: z.literal(false),
  currency: z.literal('INR'),
  timezone: z.literal('Asia/Kolkata'),
  dateFormat: z.literal('DD/MM/YYYY'),
});
export type ShopSettingsConstraintsDto = z.infer<typeof shopSettingsConstraintsSchema>;

export const shopSettingsDtoSchema = z.object({
  id: z.string(),
  slug: z.string(),
  profile: z.object({
    name: z.string(),
    shopType: shopTypeSchema,
    businessCategory: businessCategorySchema,
    contactPhone: z.string(),
    contactEmail: z.string().nullable(),
    address: z.string(),
    city: z.string(),
    state: z.string(),
    pincode: z.string(),
    gstin: z.string().nullable(),
    openingHours: z.string(),
    weeklySchedule: z.string(),
  }),
  regionalSettings: shopRegionalSettingsDtoSchema,
  billingPreferences: z.object({
    billingPreference: billingPreferenceSchema,
    taxConfig: taxConfigSchema,
    invoiceDisplayName: z.string().nullable(),
    invoiceFooter: z.string().nullable(),
    showGstinOnInvoice: z.boolean(),
    showPhoneOnInvoice: z.boolean(),
  }),
  inventorySettings: shopInventorySettingsDtoSchema,
  constraints: shopSettingsConstraintsSchema,
  updatedAt: z.iso.datetime(),
});
export type ShopSettingsDto = z.infer<typeof shopSettingsDtoSchema>;

const nullableTrimmedGstinSchema = z
  .union([z.string(), z.null()])
  .transform((val) => {
    if (val === null) return null;
    const trimmed = val.trim().toUpperCase();
    return trimmed === '' ? null : trimmed;
  })
  .refine(
    (val) => val === null || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val),
    'Enter a valid 15-character GSTIN or null to clear.',
  );

const nullableTrimmedEmailSchema = z
  .union([z.string(), z.null()])
  .transform((val) => {
    if (val === null) return null;
    const trimmed = val.trim().toLowerCase();
    return trimmed === '' ? null : trimmed;
  })
  .refine((val) => val === null || z.email().safeParse(val).success, 'Enter a valid email.');

const nullableTrimmedText = (maxLen: number) =>
  z
    .union([z.string(), z.null()])
    .transform((val) => {
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed;
    })
    .refine((val) => val === null || val.length <= maxLen, `Must be at most ${maxLen} characters.`);

export const updateShopSettingsRequestSchema = z
  .object({
    name: z.string().trim().min(2, 'Shop name must be at least 2 characters.').max(120).optional(),
    shopType: shopTypeSchema.optional(),
    businessCategory: businessCategorySchema.optional(),
    contactPhone: indianPhoneSchema.optional(),
    contactEmail: nullableTrimmedEmailSchema.optional(),
    address: z.string().trim().min(5, 'Enter the shop street address.').max(250).optional(),
    city: z.string().trim().min(2, 'Enter the city name.').max(80).optional(),
    state: z.enum(INDIAN_STATES).optional(),
    pincode: pincodeSchema.optional(),
    gstin: nullableTrimmedGstinSchema.optional(),
    billingPreference: billingPreferenceSchema.optional(),
    taxConfig: taxConfigSchema.optional(),
    openingHours: z.string().trim().min(2).max(60).optional(),
    weeklySchedule: z.string().trim().min(2).max(60).optional(),
    regionalSettings: z
      .object({
        defaultLanguage: shopLanguageSchema.optional(),
      })
      .strict()
      .optional(),
    billingSettings: z
      .object({
        invoiceDisplayName: nullableTrimmedText(120).optional(),
        invoiceFooter: nullableTrimmedText(240).optional(),
        showGstinOnInvoice: z.boolean().optional(),
        showPhoneOnInvoice: z.boolean().optional(),
      })
      .strict()
      .optional(),
    inventorySettings: z
      .object({
        defaultLowStockThresholdMilli: z.number().int().min(0).max(1_000_000_000).optional(),
        expiryTrackingEnabled: z.boolean().optional(),
        expiryHintLeadDays: z.number().int().min(1).max(365).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type UpdateShopSettingsRequest = z.infer<typeof updateShopSettingsRequestSchema>;

export const shopSettingsResponseSchema = z.object({
  settings: shopSettingsDtoSchema,
});
export type ShopSettingsResponse = z.infer<typeof shopSettingsResponseSchema>;

export const updateShopSettingsResponseSchema = z.object({
  settings: shopSettingsDtoSchema,
  changed: z.boolean(),
});
export type UpdateShopSettingsResponse = z.infer<typeof updateShopSettingsResponseSchema>;
