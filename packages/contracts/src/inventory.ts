import { z } from 'zod';

export const gstSlabSchema = z.union([
  z.literal(0),
  z.literal(5),
  z.literal(12),
  z.literal(18),
  z.literal(28),
]);
export type GstSlab = z.infer<typeof gstSlabSchema>;

export const movementTypeSchema = z.enum([
  'OPENING_BALANCE',
  'PURCHASE_RECEIPT',
  'SALE',
  'DAMAGE_EXPIRY',
  'STOCK_ADJUSTMENT',
  'CUSTOMER_RETURN',
  'SUPPLIER_RETURN',
]);
export type MovementType = z.infer<typeof movementTypeSchema>;

export const adjustmentModeSchema = z.enum(['ADD', 'REMOVE', 'SET_COUNT']);
export type AdjustmentMode = z.infer<typeof adjustmentModeSchema>;

export const adjustmentReasonSchema = z.enum([
  'PHYSICAL_COUNT',
  'DAMAGED',
  'EXPIRED',
  'MISSING',
  'OTHER',
]);
export type AdjustmentReason = z.infer<typeof adjustmentReasonSchema>;

export const movementReasonCodeSchema = z.enum([
  'OPENING_STOCK',
  'PHYSICAL_COUNT',
  'DAMAGED',
  'EXPIRED',
  'MISSING',
  'OTHER',
]);
export type MovementReasonCode = z.infer<typeof movementReasonCodeSchema>;

export const paiseSchema = z
  .number()
  .int('Amount must be an integer in paise.')
  .min(0, 'Amount cannot be negative.')
  .max(Number.MAX_SAFE_INTEGER);

export const quantitySchema = z
  .number()
  .finite('Quantity must be a valid number.')
  .refine(
    (val) => Math.abs(Math.round(val * 1000) - val * 1000) < 1e-6,
    'Quantity supports at most 3 decimal places.',
  );

export const nonNegativeQuantitySchema = quantitySchema.refine(
  (val) => val >= 0,
  'Quantity cannot be negative.',
);

export const positiveQuantitySchema = quantitySchema.refine(
  (val) => val > 0,
  'Quantity must be greater than zero.',
);

// --- Categories ---

export const createCategorySchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters.').max(80),
  subcategories: z.array(z.string().trim().min(1).max(60)).max(50).optional().default([]),
  description: z.string().trim().max(250).optional().default(''),
});
export type CreateCategoryRequest = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  subcategories: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  description: z.string().trim().max(250).optional(),
  isArchived: z.boolean().optional(),
});
export type UpdateCategoryRequest = z.infer<typeof updateCategorySchema>;

export const categoryResponseSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  name: z.string(),
  subcategories: z.array(z.string()),
  description: z.string(),
  productCount: z.number().int().nonnegative(),
  isArchived: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type CategoryDto = z.infer<typeof categoryResponseSchema>;

// --- Units ---

export const createUnitSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, 'Unit code is required.')
      .max(12)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Unit code must contain only letters, numbers, _ or -.'),
    name: z.string().trim().min(1, 'Unit name is required.').max(50),
    allowFractional: z.boolean().default(false),
    baseUnitCode: z
      .string()
      .trim()
      .transform((val) => (val === '' ? undefined : val))
      .optional(),
    conversionFactor: z.number().positive('Conversion factor must be positive.').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.baseUnitCode && !data.conversionFactor) {
      ctx.addIssue({
        code: 'custom',
        path: ['conversionFactor'],
        message: 'Conversion factor is required when a base unit is specified.',
      });
    }
    if (!data.baseUnitCode && data.conversionFactor !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['baseUnitCode'],
        message: 'Base unit code is required when specifying a conversion factor.',
      });
    }
    if (data.baseUnitCode && data.baseUnitCode.toLowerCase() === data.code.toLowerCase()) {
      ctx.addIssue({
        code: 'custom',
        path: ['baseUnitCode'],
        message: 'A unit cannot convert to itself.',
      });
    }
  });
export type CreateUnitRequest = z.infer<typeof createUnitSchema>;

export const updateUnitSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  allowFractional: z.boolean().optional(),
  isArchived: z.boolean().optional(),
});
export type UpdateUnitRequest = z.infer<typeof updateUnitSchema>;

export const unitResponseSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  code: z.string(),
  name: z.string(),
  allowFractional: z.boolean(),
  baseUnitCode: z.string().nullable(),
  conversionFactor: z.number().nullable(),
  isSystemDefault: z.boolean(),
  isArchived: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type UnitDto = z.infer<typeof unitResponseSchema>;

// --- Variants & Products ---

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((val) => (val === '' ? undefined : val))
    .optional();

export const productVariantInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sku: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .transform((v) => v.toUpperCase()),
  barcode: optionalTrimmedString(48),
  mrpMinor: paiseSchema,
  sellingPriceMinor: paiseSchema,
  purchasePriceMinor: paiseSchema,
});
export type ProductVariantInput = z.infer<typeof productVariantInputSchema>;

export const productVariantResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  sku: z.string(),
  barcode: z.string().nullable(),
  mrpMinor: paiseSchema,
  sellingPriceMinor: paiseSchema,
  purchasePriceMinor: paiseSchema,
});
export type ProductVariantDto = z.infer<typeof productVariantResponseSchema>;

export const createProductSchema = z
  .object({
    name: z.string().trim().min(2, 'Product name must be at least 2 characters.').max(140),
    brand: optionalTrimmedString(80),
    description: optionalTrimmedString(500),
    sku: z
      .string()
      .trim()
      .min(2, 'SKU must be at least 2 characters.')
      .max(40)
      .transform((v) => v.toUpperCase()),
    barcode: optionalTrimmedString(48),
    hsnCode: z
      .string()
      .trim()
      .transform((val) => (val === '' ? null : val))
      .nullable()
      .optional()
      .refine(
        (val) => val === undefined || val === null || /^\d{4}(\d{2})?(\d{2})?$/.test(val),
        'HSN/SAC code must be 4, 6, or 8 digits.',
      ),
    categoryId: z.string().trim().min(1, 'Category is required.'),
    subcategory: optionalTrimmedString(60),
    unitId: z.string().trim().min(1, 'Selling unit is required.'),
    mrpMinor: paiseSchema,
    sellingPriceMinor: paiseSchema,
    purchasePriceMinor: paiseSchema,
    gstPercent: gstSlabSchema.default(0),
    taxInclusive: z.boolean().default(true),
    openingStock: nonNegativeQuantitySchema.optional().default(0),
    minStockThreshold: nonNegativeQuantitySchema.optional().default(0),
    reorderQuantity: nonNegativeQuantitySchema.optional().default(0),
    shelfLocation: optionalTrimmedString(60),
    imageUrl: optionalTrimmedString(500),
    variants: z.array(productVariantInputSchema).max(20).optional().default([]),
    isActive: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.mrpMinor > 0 && data.sellingPriceMinor > data.mrpMinor) {
      ctx.addIssue({
        code: 'custom',
        path: ['sellingPriceMinor'],
        message: 'Selling price cannot exceed MRP.',
      });
    }
  });
export type CreateProductRequest = z.infer<typeof createProductSchema>;

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(2).max(140).optional(),
    brand: optionalTrimmedString(80),
    description: optionalTrimmedString(500),
    sku: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .transform((v) => v.toUpperCase())
      .optional(),
    barcode: optionalTrimmedString(48),
    hsnCode: z
      .string()
      .trim()
      .transform((val) => (val === '' ? null : val))
      .nullable()
      .optional()
      .refine(
        (val) => val === undefined || val === null || /^\d{4}(\d{2})?(\d{2})?$/.test(val),
        'HSN/SAC code must be 4, 6, or 8 digits.',
      ),
    categoryId: z.string().trim().min(1).optional(),
    subcategory: optionalTrimmedString(60),
    unitId: z.string().trim().min(1).optional(),
    mrpMinor: paiseSchema.optional(),
    sellingPriceMinor: paiseSchema.optional(),
    purchasePriceMinor: paiseSchema.optional(),
    gstPercent: gstSlabSchema.optional(),
    taxInclusive: z.boolean().optional(),
    minStockThreshold: nonNegativeQuantitySchema.optional(),
    reorderQuantity: nonNegativeQuantitySchema.optional(),
    shelfLocation: optionalTrimmedString(60),
    imageUrl: optionalTrimmedString(500),
    variants: z.array(productVariantInputSchema).max(20).optional(),
    isActive: z.boolean().optional(),
    isArchived: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.mrpMinor !== undefined &&
      data.sellingPriceMinor !== undefined &&
      data.mrpMinor > 0 &&
      data.sellingPriceMinor > data.mrpMinor
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['sellingPriceMinor'],
        message: 'Selling price cannot exceed MRP.',
      });
    }
  });
export type UpdateProductRequest = z.infer<typeof updateProductSchema>;

export const productResponseSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  description: z.string().nullable(),
  sku: z.string(),
  barcode: z.string().nullable(),
  hsnCode: z.string().nullable().optional(),
  categoryId: z.string(),
  categoryName: z.string(),
  subcategory: z.string().nullable(),
  unitId: z.string(),
  unitCode: z.string(),
  unitName: z.string(),
  mrpMinor: paiseSchema,
  sellingPriceMinor: paiseSchema,
  purchasePriceMinor: paiseSchema,
  gstPercent: gstSlabSchema,
  taxInclusive: z.boolean(),
  currentStock: z.number(),
  minStockThreshold: z.number(),
  reorderQuantity: z.number(),
  shelfLocation: z.string().nullable(),
  imageUrl: z.string().nullable(),
  variants: z.array(productVariantResponseSchema),
  isActive: z.boolean(),
  isArchived: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ProductDto = z.infer<typeof productResponseSchema>;

export const paginatedProductsResponseSchema = z.object({
  items: z.array(productResponseSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedProductsResponse = z.infer<typeof paginatedProductsResponseSchema>;

// --- Balances, Movements & Adjustments ---

export const inventoryBalanceResponseSchema = z.object({
  shopId: z.string(),
  productId: z.string(),
  variantId: z.string().nullable(),
  quantity: z.number(),
  unitCode: z.string(),
  updatedAt: z.iso.datetime(),
});
export type InventoryBalanceDto = z.infer<typeof inventoryBalanceResponseSchema>;

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key must be at least 8 characters.')
  .max(128, 'Idempotency key must be at most 128 characters.')
  .regex(/^[a-zA-Z0-9._:-]+$/, 'Idempotency key may only contain letters, numbers, ., _, :, or -.')
  .optional();

export const openingStockRequestSchema = z.object({
  quantity: positiveQuantitySchema,
  variantId: z.string().trim().min(1).nullable().optional(),
  notes: optionalTrimmedString(250),
  idempotencyKey: idempotencyKeySchema,
});
export type OpeningStockRequest = z.infer<typeof openingStockRequestSchema>;

export const stockAdjustmentRequestSchema = z.object({
  mode: adjustmentModeSchema,
  quantity: nonNegativeQuantitySchema,
  reasonCode: adjustmentReasonSchema,
  notes: z.string().trim().min(2, 'Please provide a brief reason or note.').max(300),
  variantId: z.string().trim().min(1).nullable().optional(),
  referenceId: optionalTrimmedString(80),
  idempotencyKey: idempotencyKeySchema,
});
export type StockAdjustmentRequest = z.infer<typeof stockAdjustmentRequestSchema>;

export const stockMovementResponseSchema = z.object({
  id: z.string(),
  shopId: z.string(),
  productId: z.string(),
  productName: z.string(),
  productSku: z.string(),
  unitCode: z.string(),
  variantId: z.string().nullable(),
  movementType: movementTypeSchema,
  reasonCode: movementReasonCodeSchema.nullable(),
  quantityDelta: z.number(),
  previousBalance: z.number(),
  resultingBalance: z.number(),
  referenceId: z.string().nullable(),
  notes: z.string().nullable(),
  createdByName: z.string(),
  createdAt: z.iso.datetime(),
});
export type StockMovementDto = z.infer<typeof stockMovementResponseSchema>;

export const paginatedMovementsResponseSchema = z.object({
  items: z.array(stockMovementResponseSchema),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().positive(),
});
export type PaginatedMovementsResponse = z.infer<typeof paginatedMovementsResponseSchema>;

// --- Overview & Low Stock ---

export const lowStockItemSchema = z.object({
  productId: z.string(),
  name: z.string(),
  sku: z.string(),
  categoryName: z.string(),
  unitCode: z.string(),
  currentStock: z.number(),
  minStockThreshold: z.number(),
  reorderQuantity: z.number(),
  purchasePriceMinor: paiseSchema,
  status: z.enum(['OUT_OF_STOCK', 'LOW_STOCK']),
});
export type LowStockItemDto = z.infer<typeof lowStockItemSchema>;

export const categoryDistributionItemSchema = z.object({
  categoryId: z.string(),
  categoryName: z.string(),
  productCount: z.number().int().nonnegative(),
  totalUnits: z.number(),
  inventoryValueMinor: paiseSchema,
});
export type CategoryDistributionItemDto = z.infer<typeof categoryDistributionItemSchema>;

export const inventoryOverviewResponseSchema = z.object({
  totalProducts: z.number().int().nonnegative(),
  totalStockUnits: z.number(),
  totalCostValueMinor: paiseSchema,
  totalRetailValueMinor: paiseSchema,
  lowStockCount: z.number().int().nonnegative(),
  outOfStockCount: z.number().int().nonnegative(),
  expiringSoonCount: z.number().int().nonnegative().nullable(),
  categoryDistribution: z.array(categoryDistributionItemSchema),
  lowStockItems: z.array(lowStockItemSchema),
  recentMovements: z.array(stockMovementResponseSchema),
});
export type InventoryOverviewDto = z.infer<typeof inventoryOverviewResponseSchema>;
