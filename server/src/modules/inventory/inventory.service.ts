import mongoose, { type ClientSession } from 'mongoose';
import type {
  CategoryDistributionItemDto,
  CategoryDto,
  CreateCategoryRequest,
  CreateProductRequest,
  CreateUnitRequest,
  GstSlab,
  InventoryBalanceDto,
  InventoryOverviewDto,
  LowStockItemDto,
  MovementType,
  OpeningStockRequest,
  PaginatedMovementsResponse,
  PaginatedProductsResponse,
  ProductDto,
  StockAdjustmentRequest,
  StockMovementDto,
  UnitDto,
  UpdateCategoryRequest,
  UpdateProductRequest,
  UpdateUnitRequest,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { assertUnitQuantityAllowed, fromMilliUnits, toMilliUnits } from '../../shared/quantity.js';
import { UserModel } from '../users/user.model.js';
import { CategoryModel, type CategoryDocument } from './category.model.js';
import { InventoryBalanceModel } from './inventoryBalance.model.js';
import { ProductModel, type ProductDocument } from './product.model.js';
import { StockMovementModel, type StockMovementDocument } from './stockMovement.model.js';
import { UnitModel, type UnitDocument } from './unit.model.js';

const STANDARD_INDIAN_UNITS: Array<{
  code: string;
  name: string;
  allowFractional: boolean;
  baseUnitCode: string | null;
  conversionFactor: number | null;
}> = [
  { code: 'pc', name: 'Piece', allowFractional: false, baseUnitCode: null, conversionFactor: null },
  {
    code: 'pkt',
    name: 'Packet',
    allowFractional: false,
    baseUnitCode: null,
    conversionFactor: null,
  },
  {
    code: 'kg',
    name: 'Kilogram',
    allowFractional: true,
    baseUnitCode: 'g',
    conversionFactor: 1000,
  },
  { code: 'g', name: 'Gram', allowFractional: true, baseUnitCode: null, conversionFactor: null },
  { code: 'L', name: 'Litre', allowFractional: true, baseUnitCode: 'ml', conversionFactor: 1000 },
  {
    code: 'ml',
    name: 'Millilitre',
    allowFractional: true,
    baseUnitCode: null,
    conversionFactor: null,
  },
  { code: 'doz', name: 'Dozen', allowFractional: false, baseUnitCode: 'pc', conversionFactor: 12 },
  { code: 'box', name: 'Box', allowFractional: false, baseUnitCode: null, conversionFactor: null },
  {
    code: 'ctn',
    name: 'Carton',
    allowFractional: false,
    baseUnitCode: null,
    conversionFactor: null,
  },
];

function isObjectId(id: string): boolean {
  return mongoose.Types.ObjectId.isValid(id);
}

function isTransactionUnsupportedError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const candidate = error as Error & { code?: number; originalError?: unknown };
  const msg = candidate.message;
  if (
    msg.includes('Transaction numbers are only allowed on a replica set') ||
    msg.includes('does not support retryable writes') ||
    msg.includes('standalone') ||
    candidate.code === 20
  ) {
    return true;
  }
  return candidate.originalError ? isTransactionUnsupportedError(candidate.originalError) : false;
}

/**
 * Runs a stock/inventory mutation inside a strict MongoDB ACID transaction.
 * Never silently downgrades to non-transactional compensating writes.
 */
export async function runInStrictTransaction<T>(
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isTransactionUnsupportedError(error)) {
      throw new AppError(
        'Inventory stock mutations require MongoDB replica set transactions.',
        503,
        'TRANSACTIONS_REQUIRED',
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

function toCategoryDto(doc: CategoryDocument, productCount = 0): CategoryDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    name: doc.name,
    subcategories: doc.subcategories ?? [],
    description: doc.description ?? '',
    productCount,
    isArchived: doc.isArchived,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toUnitDto(doc: UnitDocument): UnitDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    code: doc.code,
    name: doc.name,
    allowFractional: doc.allowFractional,
    baseUnitCode: doc.baseUnitCode ?? null,
    conversionFactor: doc.conversionFactor ?? null,
    isSystemDefault: doc.isSystemDefault,
    isArchived: doc.isArchived,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toProductDto(
  doc: ProductDocument,
  categoryName: string,
  unit: { code: string; name: string },
  currentStockMilli: number,
): ProductDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    name: doc.name,
    brand: doc.brand ?? null,
    description: doc.description ?? null,
    sku: doc.sku,
    barcode: doc.barcode ?? null,
    hsnCode: doc.hsnCode ?? null,
    categoryId: doc.categoryId.toString(),
    categoryName,
    subcategory: doc.subcategory ?? null,
    unitId: doc.unitId.toString(),
    unitCode: unit.code,
    unitName: unit.name,
    mrpMinor: doc.mrpMinor,
    sellingPriceMinor: doc.sellingPriceMinor,
    purchasePriceMinor: doc.purchasePriceMinor,
    gstPercent: doc.gstPercent as GstSlab,
    taxInclusive: doc.taxInclusive,
    currentStock: fromMilliUnits(currentStockMilli),
    minStockThreshold: fromMilliUnits(doc.minStockThresholdMilli),
    reorderQuantity: fromMilliUnits(doc.reorderQuantityMilli),
    shelfLocation: doc.shelfLocation ?? null,
    imageUrl: doc.imageUrl ?? null,
    variants: (doc.variants ?? []).map((v) => ({
      id: v._id.toString(),
      name: v.name,
      sku: v.sku,
      barcode: v.barcode ?? null,
      mrpMinor: v.mrpMinor,
      sellingPriceMinor: v.sellingPriceMinor,
      purchasePriceMinor: v.purchasePriceMinor,
    })),
    isActive: doc.isActive,
    isArchived: doc.isArchived,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function assertValidVariantRef(
  product: Pick<ProductDocument, 'variants'>,
  variantId?: string | null,
): string | null {
  if (!variantId) return null;
  if (!isObjectId(variantId)) {
    throw new AppError('Invalid variant reference.', 400, 'VALIDATION_ERROR');
  }
  const exists = (product.variants ?? []).some((v) => v._id.toString() === variantId);
  if (!exists) {
    throw new AppError('Variant not found on this product.', 404, 'NOT_FOUND');
  }
  return variantId;
}

function assertUniqueVariantsWithinProduct(
  parentSku: string,
  parentBarcode: string | null | undefined,
  variants: Array<{ sku: string; barcode?: string | null }>,
): void {
  const skus = new Set<string>([parentSku.trim().toUpperCase()]);
  const barcodes = new Set<string>();
  if (parentBarcode?.trim()) {
    barcodes.add(parentBarcode.trim());
  }
  for (const variant of variants) {
    const skuKey = variant.sku.trim().toUpperCase();
    if (skus.has(skuKey)) {
      throw new AppError(
        `Duplicate SKU "${skuKey}" found across product and variants.`,
        409,
        'DUPLICATE_SKU',
      );
    }
    skus.add(skuKey);

    const barcodeKey = variant.barcode?.trim();
    if (barcodeKey) {
      if (barcodes.has(barcodeKey)) {
        throw new AppError(
          `Duplicate barcode "${barcodeKey}" found across product and variants.`,
          409,
          'DUPLICATE_BARCODE',
        );
      }
      barcodes.add(barcodeKey);
    }
  }
}

function mapMongoDuplicateError(error: unknown): AppError | null {
  const err = error as { code?: number; keyPattern?: Record<string, unknown> };
  if (err?.code !== 11000) return null;
  if (err.keyPattern?.idempotencyKey) {
    return new AppError(
      'An inventory movement with this idempotency key already exists.',
      409,
      'IDEMPOTENCY_KEY_REUSED',
    );
  }
  if (err.keyPattern?.sku) {
    return new AppError(
      'A product with this SKU already exists in your shop.',
      409,
      'DUPLICATE_SKU',
    );
  }
  if (err.keyPattern?.barcode) {
    return new AppError(
      'A product with this barcode already exists in your shop.',
      409,
      'DUPLICATE_BARCODE',
    );
  }
  if (err.keyPattern?.name) {
    return new AppError('A category with this name already exists in your shop.', 409, 'CONFLICT');
  }
  if (err.keyPattern?.code) {
    return new AppError('A unit with this code already exists in your shop.', 409, 'CONFLICT');
  }
  return new AppError('Duplicate record conflict.', 409, 'CONFLICT');
}

// --- Categories ---

export async function listCategories(
  shopId: string,
  options?: { search?: string; includeArchived?: boolean },
): Promise<CategoryDto[]> {
  const filter: Record<string, unknown> = { shopId: new mongoose.Types.ObjectId(shopId) };
  if (!options?.includeArchived) {
    filter.isArchived = false;
  }
  if (options?.search?.trim()) {
    filter.name = {
      $regex: options.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      $options: 'i',
    };
  }

  const [categories, counts] = await Promise.all([
    CategoryModel.find(filter).sort({ name: 1 }).lean(),
    ProductModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { shopId: new mongoose.Types.ObjectId(shopId), isArchived: false } },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));
  return categories.map((cat) =>
    toCategoryDto(cat as CategoryDocument, countMap.get(cat._id.toString()) ?? 0),
  );
}

export async function createCategory(
  shopId: string,
  input: CreateCategoryRequest,
): Promise<CategoryDto> {
  try {
    const doc = await CategoryModel.create({
      shopId: new mongoose.Types.ObjectId(shopId),
      name: input.name,
      subcategories: input.subcategories ?? [],
      description: input.description ?? '',
      isArchived: false,
    });
    return toCategoryDto(doc.toObject() as CategoryDocument, 0);
  } catch (error) {
    const mapped = mapMongoDuplicateError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export async function updateCategory(
  shopId: string,
  categoryId: string,
  input: UpdateCategoryRequest,
): Promise<CategoryDto> {
  if (!isObjectId(categoryId)) {
    throw new AppError('Category not found.', 404, 'NOT_FOUND');
  }
  if (input.isArchived === true) {
    const activeProducts = await ProductModel.countDocuments({
      shopId,
      categoryId,
      isArchived: false,
    });
    if (activeProducts > 0) {
      throw new AppError(
        'Cannot archive a category that is still used by active products.',
        409,
        'CATEGORY_IN_USE',
      );
    }
  }
  try {
    const updated = await CategoryModel.findOneAndUpdate(
      { _id: categoryId, shopId },
      { $set: input },
      { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!updated) {
      throw new AppError('Category not found.', 404, 'NOT_FOUND');
    }
    const count = await ProductModel.countDocuments({ shopId, categoryId, isArchived: false });
    return toCategoryDto(updated as CategoryDocument, count);
  } catch (error) {
    const mapped = mapMongoDuplicateError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export async function archiveCategory(shopId: string, categoryId: string): Promise<CategoryDto> {
  return updateCategory(shopId, categoryId, { isArchived: true });
}

// --- Units ---

export async function ensureDefaultUnits(shopId: string): Promise<void> {
  const existingCount = await UnitModel.countDocuments({ shopId });
  if (existingCount > 0) return;

  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  await UnitModel.bulkWrite(
    STANDARD_INDIAN_UNITS.map((u) => ({
      updateOne: {
        filter: { shopId: shopObjectId, code: u.code },
        update: {
          $setOnInsert: {
            shopId: shopObjectId,
            code: u.code,
            name: u.name,
            allowFractional: u.allowFractional,
            baseUnitCode: u.baseUnitCode,
            conversionFactor: u.conversionFactor,
            isSystemDefault: true,
            isArchived: false,
          },
        },
        upsert: true,
      },
    })),
  );
}

export async function listUnits(shopId: string, includeArchived = false): Promise<UnitDto[]> {
  await ensureDefaultUnits(shopId);
  const filter: Record<string, unknown> = { shopId };
  if (!includeArchived) {
    filter.isArchived = false;
  }
  const units = await UnitModel.find(filter).sort({ isSystemDefault: -1, code: 1 }).lean();
  return units.map((u) => toUnitDto(u as UnitDocument));
}

export async function createUnit(shopId: string, input: CreateUnitRequest): Promise<UnitDto> {
  await ensureDefaultUnits(shopId);
  let resolvedBaseUnitCode: string | null = null;
  if (input.baseUnitCode) {
    const escaped = input.baseUnitCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const baseUnit = await UnitModel.findOne({
      shopId,
      code: { $regex: `^${escaped}$`, $options: 'i' },
    }).lean();
    if (!baseUnit) {
      throw new AppError(
        `Base unit "${input.baseUnitCode}" does not exist in this shop.`,
        400,
        'INVALID_CONVERSION',
      );
    }
    if (baseUnit.baseUnitCode && baseUnit.baseUnitCode.toLowerCase() === input.code.toLowerCase()) {
      throw new AppError('Circular unit conversion is not allowed.', 400, 'INVALID_CONVERSION');
    }
    resolvedBaseUnitCode = baseUnit.code;
  }

  try {
    const doc = await UnitModel.create({
      shopId: new mongoose.Types.ObjectId(shopId),
      code: input.code,
      name: input.name,
      allowFractional: input.allowFractional,
      baseUnitCode: resolvedBaseUnitCode,
      conversionFactor: input.conversionFactor ?? null,
      isSystemDefault: false,
      isArchived: false,
    });
    return toUnitDto(doc.toObject() as UnitDocument);
  } catch (error) {
    const mapped = mapMongoDuplicateError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export async function updateUnit(
  shopId: string,
  unitId: string,
  input: UpdateUnitRequest,
): Promise<UnitDto> {
  if (!isObjectId(unitId)) {
    throw new AppError('Unit not found.', 404, 'NOT_FOUND');
  }
  const updated = await UnitModel.findOneAndUpdate(
    { _id: unitId, shopId },
    { $set: input },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!updated) {
    throw new AppError('Unit not found.', 404, 'NOT_FOUND');
  }
  return toUnitDto(updated as UnitDocument);
}

// --- Stock Ledger Core (Strict Replica-Set Transaction) ---

export interface LedgerMutationArgs {
  shopId: string;
  productId: string;
  variantId?: string | null;
  movementType: MovementType;
  reasonCode:
    'OPENING_STOCK' | 'PHYSICAL_COUNT' | 'DAMAGED' | 'EXPIRED' | 'MISSING' | 'OTHER' | null;
  mode: 'ADD' | 'REMOVE' | 'SET_COUNT';
  quantityMilli: number;
  actorUserId: string;
  referenceId?: string | null;
  idempotencyKey?: string | null;
  notes?: string | null;
  session: ClientSession;
}

export async function applyStockMovementInSession(args: LedgerMutationArgs): Promise<{
  previousBalanceMilli: number;
  resultingBalanceMilli: number;
  quantityDeltaMilli: number;
  movement: StockMovementDocument;
  replayed: boolean;
}> {
  const shopObjectId = new mongoose.Types.ObjectId(args.shopId);
  const productObjectId = new mongoose.Types.ObjectId(args.productId);
  const variantObjectId = args.variantId ? new mongoose.Types.ObjectId(args.variantId) : null;

  if (args.idempotencyKey) {
    const existingMovement = await StockMovementModel.findOne(
      { shopId: shopObjectId, idempotencyKey: args.idempotencyKey },
      null,
      { session: args.session },
    ).lean();
    if (existingMovement) {
      const sameTarget =
        existingMovement.productId.toString() === args.productId &&
        (existingMovement.variantId ? existingMovement.variantId.toString() : null) ===
          (args.variantId ?? null) &&
        existingMovement.movementType === args.movementType;
      if (!sameTarget) {
        throw new AppError(
          'This idempotency key was already used for a different stock movement.',
          409,
          'IDEMPOTENCY_KEY_REUSED',
        );
      }
      return {
        previousBalanceMilli: existingMovement.previousBalanceMilli,
        resultingBalanceMilli: existingMovement.resultingBalanceMilli,
        quantityDeltaMilli: existingMovement.quantityDeltaMilli,
        movement: existingMovement as StockMovementDocument,
        replayed: true,
      };
    }
  }

  const existingBalance = await InventoryBalanceModel.findOne(
    { shopId: shopObjectId, productId: productObjectId, variantId: variantObjectId },
    null,
    { session: args.session },
  );

  const previousBalanceMilli = existingBalance ? existingBalance.quantityMilli : 0;
  let resultingBalanceMilli = previousBalanceMilli;
  let quantityDeltaMilli = 0;

  if (args.mode === 'ADD') {
    quantityDeltaMilli = args.quantityMilli;
    resultingBalanceMilli = previousBalanceMilli + args.quantityMilli;
  } else if (args.mode === 'REMOVE') {
    quantityDeltaMilli = -args.quantityMilli;
    resultingBalanceMilli = previousBalanceMilli - args.quantityMilli;
  } else {
    resultingBalanceMilli = args.quantityMilli;
    quantityDeltaMilli = args.quantityMilli - previousBalanceMilli;
  }

  if (resultingBalanceMilli < 0) {
    throw new AppError(
      `Insufficient stock. Available: ${fromMilliUnits(previousBalanceMilli)}.`,
      409,
      'INSUFFICIENT_STOCK',
    );
  }

  if (!existingBalance) {
    await InventoryBalanceModel.create(
      [
        {
          shopId: shopObjectId,
          productId: productObjectId,
          variantId: variantObjectId,
          quantityMilli: resultingBalanceMilli,
        },
      ],
      { session: args.session },
    );
  } else {
    await InventoryBalanceModel.updateOne(
      { _id: existingBalance._id },
      { $set: { quantityMilli: resultingBalanceMilli } },
      { session: args.session },
    );
  }

  const [movementDoc] = await StockMovementModel.create(
    [
      {
        shopId: shopObjectId,
        productId: productObjectId,
        variantId: variantObjectId,
        movementType: args.movementType,
        reasonCode: args.reasonCode,
        quantityDeltaMilli,
        previousBalanceMilli,
        resultingBalanceMilli,
        referenceId: args.referenceId ?? null,
        idempotencyKey: args.idempotencyKey ?? null,
        notes: args.notes ?? null,
        createdBy: new mongoose.Types.ObjectId(args.actorUserId),
      },
    ],
    { session: args.session },
  );

  if (!movementDoc) {
    throw new Error('Failed to create stock movement record.');
  }

  return {
    previousBalanceMilli,
    resultingBalanceMilli,
    quantityDeltaMilli,
    movement: movementDoc.toObject() as StockMovementDocument,
    replayed: false,
  };
}

// --- Products ---

export async function createProduct(
  shopId: string,
  actorUserId: string,
  input: CreateProductRequest,
): Promise<ProductDto> {
  if (!isObjectId(input.categoryId) || !isObjectId(input.unitId)) {
    throw new AppError('Invalid category or unit reference.', 400, 'VALIDATION_ERROR');
  }

  const [category, unit] = await Promise.all([
    CategoryModel.findOne({ _id: input.categoryId, shopId, isArchived: false }).lean(),
    UnitModel.findOne({ _id: input.unitId, shopId, isArchived: false }).lean(),
  ]);

  if (!category) {
    throw new AppError('Category not found in this shop.', 404, 'NOT_FOUND');
  }
  if (!unit) {
    throw new AppError('Unit not found in this shop.', 404, 'NOT_FOUND');
  }

  const openingStockMilli = toMilliUnits(input.openingStock ?? 0);
  const minThresholdMilli = toMilliUnits(input.minStockThreshold ?? 0);
  const reorderQtyMilli = toMilliUnits(input.reorderQuantity ?? 0);
  assertUnitQuantityAllowed(openingStockMilli, unit.allowFractional);
  assertUniqueVariantsWithinProduct(input.sku, input.barcode, input.variants ?? []);

  try {
    const result = await runInStrictTransaction(async (session) => {
      const [created] = await ProductModel.create(
        [
          {
            shopId: new mongoose.Types.ObjectId(shopId),
            name: input.name,
            brand: input.brand ?? null,
            description: input.description ?? null,
            sku: input.sku,
            barcode: input.barcode ?? null,
            hsnCode: input.hsnCode ?? null,
            categoryId: new mongoose.Types.ObjectId(input.categoryId),
            subcategory: input.subcategory ?? null,
            unitId: new mongoose.Types.ObjectId(input.unitId),
            mrpMinor: input.mrpMinor,
            sellingPriceMinor: input.sellingPriceMinor,
            purchasePriceMinor: input.purchasePriceMinor,
            gstPercent: input.gstPercent,
            taxInclusive: input.taxInclusive,
            minStockThresholdMilli: minThresholdMilli,
            reorderQuantityMilli: reorderQtyMilli,
            shelfLocation: input.shelfLocation ?? null,
            imageUrl: input.imageUrl ?? null,
            variants: (input.variants ?? []).map((v) => ({
              name: v.name,
              sku: v.sku,
              barcode: v.barcode ?? null,
              mrpMinor: v.mrpMinor,
              sellingPriceMinor: v.sellingPriceMinor,
              purchasePriceMinor: v.purchasePriceMinor,
            })),
            isActive: input.isActive ?? true,
            isArchived: false,
          },
        ],
        { session },
      );

      if (!created) {
        throw new Error('Failed to create product.');
      }

      if (openingStockMilli > 0) {
        await applyStockMovementInSession({
          shopId,
          productId: created._id.toString(),
          movementType: 'OPENING_BALANCE',
          reasonCode: 'OPENING_STOCK',
          mode: 'ADD',
          quantityMilli: openingStockMilli,
          actorUserId,
          notes: 'Initial opening stock',
          session,
        });
      } else {
        await InventoryBalanceModel.create(
          [
            {
              shopId: new mongoose.Types.ObjectId(shopId),
              productId: created._id,
              variantId: null,
              quantityMilli: 0,
            },
          ],
          { session },
        );
      }

      return created.toObject() as ProductDocument;
    });

    return toProductDto(result, category.name, unit, openingStockMilli);
  } catch (error) {
    const mapped = mapMongoDuplicateError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export interface ListProductsOptions {
  search?: string;
  categoryId?: string;
  status?: 'active' | 'inactive' | 'archived' | 'all';
  sort?: 'name' | 'price_asc' | 'price_desc' | 'newest';
  page?: number;
  limit?: number;
}

export async function listProducts(
  shopId: string,
  options: ListProductsOptions,
): Promise<PaginatedProductsResponse> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { shopId: new mongoose.Types.ObjectId(shopId) };

  if (options.status === 'archived') {
    filter.isArchived = true;
  } else if (options.status === 'inactive') {
    filter.isArchived = false;
    filter.isActive = false;
  } else if (options.status === 'all') {
    // No status filter
  } else {
    filter.isArchived = false;
    if (options.status === 'active') {
      filter.isActive = true;
    }
  }

  if (options.categoryId && isObjectId(options.categoryId)) {
    filter.categoryId = new mongoose.Types.ObjectId(options.categoryId);
  }

  if (options.search?.trim()) {
    const escaped = options.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { sku: { $regex: escaped, $options: 'i' } },
      { barcode: { $regex: escaped, $options: 'i' } },
      { brand: { $regex: escaped, $options: 'i' } },
    ];
  }

  const sortSpec: Record<string, 1 | -1> =
    options.sort === 'price_asc'
      ? { sellingPriceMinor: 1 }
      : options.sort === 'price_desc'
        ? { sellingPriceMinor: -1 }
        : options.sort === 'newest'
          ? { createdAt: -1 }
          : { name: 1 };

  const [total, products, categories, units] = await Promise.all([
    ProductModel.countDocuments(filter),
    ProductModel.find(filter).sort(sortSpec).skip(skip).limit(limit).lean(),
    CategoryModel.find({ shopId }).lean(),
    UnitModel.find({ shopId }).lean(),
  ]);

  const productIds = products.map((p) => p._id);
  const balances = await InventoryBalanceModel.find({
    shopId,
    productId: { $in: productIds },
    variantId: null,
  }).lean();

  const catMap = new Map(categories.map((c) => [c._id.toString(), c.name]));
  const unitMap = new Map(units.map((u) => [u._id.toString(), { code: u.code, name: u.name }]));
  const balMap = new Map(balances.map((b) => [b.productId.toString(), b.quantityMilli]));

  return {
    items: products.map((p) =>
      toProductDto(
        p as ProductDocument,
        catMap.get(p.categoryId.toString()) ?? 'Uncategorized',
        unitMap.get(p.unitId.toString()) ?? { code: 'pc', name: 'Piece' },
        balMap.get(p._id.toString()) ?? 0,
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getProductById(shopId: string, productId: string): Promise<ProductDto> {
  if (!isObjectId(productId)) {
    throw new AppError('Product not found.', 404, 'NOT_FOUND');
  }
  const product = await ProductModel.findOne({ _id: productId, shopId }).lean();
  if (!product) {
    throw new AppError('Product not found.', 404, 'NOT_FOUND');
  }

  const [category, unit, balance] = await Promise.all([
    CategoryModel.findOne({ _id: product.categoryId, shopId }).lean(),
    UnitModel.findOne({ _id: product.unitId, shopId }).lean(),
    InventoryBalanceModel.findOne({ shopId, productId: product._id, variantId: null }).lean(),
  ]);

  return toProductDto(
    product as ProductDocument,
    category?.name ?? 'Uncategorized',
    unit ? { code: unit.code, name: unit.name } : { code: 'pc', name: 'Piece' },
    balance?.quantityMilli ?? 0,
  );
}

export async function updateProduct(
  shopId: string,
  productId: string,
  input: UpdateProductRequest,
): Promise<ProductDto> {
  if (!isObjectId(productId)) {
    throw new AppError('Product not found.', 404, 'NOT_FOUND');
  }
  const existing = await ProductModel.findOne({ _id: productId, shopId }).lean();
  if (!existing) {
    throw new AppError('Product not found.', 404, 'NOT_FOUND');
  }

  if (input.categoryId) {
    if (!isObjectId(input.categoryId)) {
      throw new AppError('Invalid category reference.', 400, 'VALIDATION_ERROR');
    }
    const cat = await CategoryModel.findOne({
      _id: input.categoryId,
      shopId,
      isArchived: false,
    }).lean();
    if (!cat) {
      throw new AppError('Category not found in this shop.', 404, 'NOT_FOUND');
    }
  }
  if (input.unitId) {
    if (!isObjectId(input.unitId)) {
      throw new AppError('Invalid unit reference.', 400, 'VALIDATION_ERROR');
    }
    const unit = await UnitModel.findOne({ _id: input.unitId, shopId, isArchived: false }).lean();
    if (!unit) {
      throw new AppError('Unit not found in this shop.', 404, 'NOT_FOUND');
    }
    if (!unit.allowFractional) {
      const currentBal = await InventoryBalanceModel.findOne({
        shopId,
        productId,
        variantId: null,
      }).lean();
      if (currentBal) {
        assertUnitQuantityAllowed(currentBal.quantityMilli, false);
      }
    }
  }

  const effectiveSku = input.sku ?? existing.sku;
  const effectiveBarcode = input.barcode !== undefined ? input.barcode : existing.barcode;
  const effectiveVariants = input.variants ?? existing.variants ?? [];
  assertUniqueVariantsWithinProduct(effectiveSku, effectiveBarcode, effectiveVariants);

  const effectiveMrp = input.mrpMinor ?? existing.mrpMinor;
  const effectiveSell = input.sellingPriceMinor ?? existing.sellingPriceMinor;
  if (effectiveMrp > 0 && effectiveSell > effectiveMrp) {
    throw new AppError('Selling price cannot exceed MRP.', 400, 'VALIDATION_ERROR');
  }

  const updateFields: Record<string, unknown> = {};
  if (input.name !== undefined) updateFields.name = input.name;
  if (input.brand !== undefined) updateFields.brand = input.brand ?? null;
  if (input.description !== undefined) updateFields.description = input.description ?? null;
  if (input.sku !== undefined) updateFields.sku = input.sku;
  if (input.barcode !== undefined) updateFields.barcode = input.barcode ?? null;
  if (input.hsnCode !== undefined) updateFields.hsnCode = input.hsnCode ?? null;
  if (input.categoryId !== undefined)
    updateFields.categoryId = new mongoose.Types.ObjectId(input.categoryId);
  if (input.subcategory !== undefined) updateFields.subcategory = input.subcategory ?? null;
  if (input.unitId !== undefined) updateFields.unitId = new mongoose.Types.ObjectId(input.unitId);
  if (input.mrpMinor !== undefined) updateFields.mrpMinor = input.mrpMinor;
  if (input.sellingPriceMinor !== undefined)
    updateFields.sellingPriceMinor = input.sellingPriceMinor;
  if (input.purchasePriceMinor !== undefined)
    updateFields.purchasePriceMinor = input.purchasePriceMinor;
  if (input.gstPercent !== undefined) updateFields.gstPercent = input.gstPercent;
  if (input.taxInclusive !== undefined) updateFields.taxInclusive = input.taxInclusive;
  if (input.minStockThreshold !== undefined)
    updateFields.minStockThresholdMilli = toMilliUnits(input.minStockThreshold);
  if (input.reorderQuantity !== undefined)
    updateFields.reorderQuantityMilli = toMilliUnits(input.reorderQuantity);
  if (input.shelfLocation !== undefined) updateFields.shelfLocation = input.shelfLocation ?? null;
  if (input.imageUrl !== undefined) updateFields.imageUrl = input.imageUrl ?? null;
  if (input.isActive !== undefined) updateFields.isActive = input.isActive;
  if (input.isArchived !== undefined) updateFields.isArchived = input.isArchived;
  if (input.variants !== undefined) {
    updateFields.variants = input.variants.map((v) => ({
      name: v.name,
      sku: v.sku,
      barcode: v.barcode ?? null,
      mrpMinor: v.mrpMinor,
      sellingPriceMinor: v.sellingPriceMinor,
      purchasePriceMinor: v.purchasePriceMinor,
    }));
  }

  try {
    await ProductModel.updateOne({ _id: productId, shopId }, { $set: updateFields });
    return getProductById(shopId, productId);
  } catch (error) {
    const mapped = mapMongoDuplicateError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export async function archiveProduct(shopId: string, productId: string): Promise<ProductDto> {
  return updateProduct(shopId, productId, { isArchived: true, isActive: false });
}

// --- Stock Balance, Opening Stock, Adjustments & Movements ---

export async function getProductBalance(
  shopId: string,
  productId: string,
  variantId?: string | null,
): Promise<InventoryBalanceDto> {
  if (!isObjectId(productId)) {
    throw new AppError('Product not found.', 404, 'NOT_FOUND');
  }
  const product = await ProductModel.findOne({ _id: productId, shopId }).lean();
  if (!product) {
    throw new AppError('Product not found.', 404, 'NOT_FOUND');
  }
  const [unit, balance] = await Promise.all([
    UnitModel.findOne({ _id: product.unitId, shopId }).lean(),
    InventoryBalanceModel.findOne({
      shopId,
      productId,
      variantId: variantId && isObjectId(variantId) ? variantId : null,
    }).lean(),
  ]);

  return {
    shopId,
    productId,
    variantId: variantId ?? null,
    quantity: fromMilliUnits(balance?.quantityMilli ?? 0),
    unitCode: unit?.code ?? 'pc',
    updatedAt: (balance?.updatedAt ?? product.updatedAt).toISOString(),
  };
}

export async function recordOpeningStock(
  shopId: string,
  productId: string,
  actorUserId: string,
  input: OpeningStockRequest,
): Promise<{ movement: StockMovementDto; replayed: boolean }> {
  if (!isObjectId(productId)) {
    throw new AppError('Product not found.', 404, 'NOT_FOUND');
  }
  const product = await ProductModel.findOne({ _id: productId, shopId, isArchived: false }).lean();
  if (!product) {
    throw new AppError('Active product not found.', 404, 'NOT_FOUND');
  }
  const unit = await UnitModel.findOne({ _id: product.unitId, shopId }).lean();
  const quantityMilli = toMilliUnits(input.quantity);
  assertUnitQuantityAllowed(quantityMilli, unit?.allowFractional ?? false);

  const variantId = assertValidVariantRef(product as ProductDocument, input.variantId);
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  let txResult: { movement: StockMovementDocument; replayed: boolean };
  try {
    txResult = await runInStrictTransaction(async (session) => {
      if (idempotencyKey) {
        const prior = await StockMovementModel.findOne({ shopId, idempotencyKey }, null, {
          session,
        }).lean();
        if (prior) {
          const sameTarget =
            prior.productId.toString() === productId &&
            (prior.variantId ? prior.variantId.toString() : null) === variantId &&
            prior.movementType === 'OPENING_BALANCE';
          if (!sameTarget) {
            throw new AppError(
              'This idempotency key was already used for a different stock movement.',
              409,
              'IDEMPOTENCY_KEY_REUSED',
            );
          }
          return { movement: prior as StockMovementDocument, replayed: true };
        }
      }

      const existingOpening = await StockMovementModel.findOne(
        { shopId, productId, variantId, movementType: 'OPENING_BALANCE' },
        null,
        { session },
      ).lean();
      if (existingOpening) {
        throw new AppError(
          'Opening stock has already been recorded for this product.',
          409,
          'OPENING_STOCK_EXISTS',
        );
      }

      const res = await applyStockMovementInSession({
        shopId,
        productId,
        variantId,
        movementType: 'OPENING_BALANCE',
        reasonCode: 'OPENING_STOCK',
        mode: 'ADD',
        quantityMilli,
        actorUserId,
        idempotencyKey,
        notes: input.notes ?? 'Opening stock recorded',
        session,
      });
      return { movement: res.movement, replayed: res.replayed };
    });
  } catch (error) {
    if (idempotencyKey && (error as { code?: number })?.code === 11000) {
      const prior = await StockMovementModel.findOne({ shopId, idempotencyKey }).lean();
      if (prior && prior.productId.toString() === productId) {
        txResult = { movement: prior as StockMovementDocument, replayed: true };
      } else {
        throw new AppError(
          'This idempotency key was already used for a different stock movement.',
          409,
          'IDEMPOTENCY_KEY_REUSED',
        );
      }
    } else {
      throw error;
    }
  }

  const actor = await UserModel.findById(actorUserId).lean();
  return {
    replayed: txResult.replayed,
    movement: {
      id: txResult.movement._id.toString(),
      shopId,
      productId,
      productName: product.name,
      productSku: product.sku,
      unitCode: unit?.code ?? 'pc',
      variantId,
      movementType: 'OPENING_BALANCE',
      reasonCode: 'OPENING_STOCK',
      quantityDelta: fromMilliUnits(txResult.movement.quantityDeltaMilli),
      previousBalance: fromMilliUnits(txResult.movement.previousBalanceMilli),
      resultingBalance: fromMilliUnits(txResult.movement.resultingBalanceMilli),
      referenceId: txResult.movement.referenceId ?? null,
      notes: txResult.movement.notes ?? null,
      createdByName: actor?.name ?? 'User',
      createdAt: txResult.movement.createdAt.toISOString(),
    },
  };
}

export async function adjustProductStock(
  shopId: string,
  productId: string,
  actorUserId: string,
  input: StockAdjustmentRequest,
): Promise<{ movement: StockMovementDto; replayed: boolean }> {
  if (!isObjectId(productId)) {
    throw new AppError('Product not found.', 404, 'NOT_FOUND');
  }
  const product = await ProductModel.findOne({ _id: productId, shopId, isArchived: false }).lean();
  if (!product) {
    throw new AppError('Active product not found.', 404, 'NOT_FOUND');
  }
  const unit = await UnitModel.findOne({ _id: product.unitId, shopId }).lean();
  const quantityMilli = toMilliUnits(input.quantity);
  assertUnitQuantityAllowed(quantityMilli, unit?.allowFractional ?? false);

  const variantId = assertValidVariantRef(product as ProductDocument, input.variantId);
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  let txResult: { movement: StockMovementDocument; replayed: boolean };
  try {
    txResult = await runInStrictTransaction(async (session) => {
      const res = await applyStockMovementInSession({
        shopId,
        productId,
        variantId,
        movementType: 'STOCK_ADJUSTMENT',
        reasonCode: input.reasonCode,
        mode: input.mode,
        quantityMilli,
        actorUserId,
        referenceId: input.referenceId ?? null,
        idempotencyKey,
        notes: input.notes,
        session,
      });
      return { movement: res.movement, replayed: res.replayed };
    });
  } catch (error) {
    if (idempotencyKey && (error as { code?: number })?.code === 11000) {
      const prior = await StockMovementModel.findOne({ shopId, idempotencyKey }).lean();
      if (prior && prior.productId.toString() === productId) {
        txResult = { movement: prior as StockMovementDocument, replayed: true };
      } else {
        throw new AppError(
          'This idempotency key was already used for a different stock movement.',
          409,
          'IDEMPOTENCY_KEY_REUSED',
        );
      }
    } else {
      throw error;
    }
  }

  const actor = await UserModel.findById(actorUserId).lean();
  return {
    replayed: txResult.replayed,
    movement: {
      id: txResult.movement._id.toString(),
      shopId,
      productId,
      productName: product.name,
      productSku: product.sku,
      unitCode: unit?.code ?? 'pc',
      variantId,
      movementType: 'STOCK_ADJUSTMENT',
      reasonCode: input.reasonCode,
      quantityDelta: fromMilliUnits(txResult.movement.quantityDeltaMilli),
      previousBalance: fromMilliUnits(txResult.movement.previousBalanceMilli),
      resultingBalance: fromMilliUnits(txResult.movement.resultingBalanceMilli),
      referenceId: txResult.movement.referenceId ?? null,
      notes: txResult.movement.notes ?? null,
      createdByName: actor?.name ?? 'User',
      createdAt: txResult.movement.createdAt.toISOString(),
    },
  };
}

export async function listMovements(
  shopId: string,
  options: { productId?: string; movementType?: string; page?: number; limit?: number },
): Promise<PaginatedMovementsResponse> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { shopId: new mongoose.Types.ObjectId(shopId) };
  if (options.productId) {
    if (!isObjectId(options.productId)) {
      throw new AppError('Product not found.', 404, 'NOT_FOUND');
    }
    filter.productId = new mongoose.Types.ObjectId(options.productId);
  }
  if (options.movementType) {
    filter.movementType = options.movementType;
  }

  const [total, movements] = await Promise.all([
    StockMovementModel.countDocuments(filter),
    StockMovementModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const productIds = [...new Set(movements.map((m) => m.productId.toString()))];
  const actorIds = [...new Set(movements.map((m) => m.createdBy.toString()))];

  const [products, actors, units] = await Promise.all([
    ProductModel.find({ shopId, _id: { $in: productIds } }).lean(),
    UserModel.find({ _id: { $in: actorIds } }).lean(),
    UnitModel.find({ shopId }).lean(),
  ]);

  const prodMap = new Map(products.map((p) => [p._id.toString(), p]));
  const actorMap = new Map(actors.map((a) => [a._id.toString(), a.name]));
  const unitMap = new Map(units.map((u) => [u._id.toString(), u.code]));

  return {
    items: movements.map((m) => {
      const prod = prodMap.get(m.productId.toString());
      return {
        id: m._id.toString(),
        shopId: m.shopId.toString(),
        productId: m.productId.toString(),
        productName: prod?.name ?? 'Deleted Product',
        productSku: prod?.sku ?? '—',
        unitCode: prod ? (unitMap.get(prod.unitId.toString()) ?? 'pc') : 'pc',
        variantId: m.variantId ? m.variantId.toString() : null,
        movementType: m.movementType as MovementType,
        reasonCode: (m.reasonCode ?? null) as StockMovementDto['reasonCode'],
        quantityDelta: fromMilliUnits(m.quantityDeltaMilli),
        previousBalance: fromMilliUnits(m.previousBalanceMilli),
        resultingBalance: fromMilliUnits(m.resultingBalanceMilli),
        referenceId: m.referenceId ?? null,
        notes: m.notes ?? null,
        createdByName: actorMap.get(m.createdBy.toString()) ?? 'User',
        createdAt: m.createdAt.toISOString(),
      };
    }),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// --- Overview & Low Stock ---

export async function getInventoryOverview(shopId: string): Promise<InventoryOverviewDto> {
  const [products, categories, units, balances, recentMovementsPage] = await Promise.all([
    ProductModel.find({ shopId, isArchived: false }).lean(),
    CategoryModel.find({ shopId }).lean(),
    UnitModel.find({ shopId }).lean(),
    InventoryBalanceModel.find({ shopId, variantId: null }).lean(),
    listMovements(shopId, { page: 1, limit: 8 }),
  ]);

  const catMap = new Map(categories.map((c) => [c._id.toString(), c.name]));
  const unitMap = new Map(units.map((u) => [u._id.toString(), u.code]));
  const balMap = new Map(balances.map((b) => [b.productId.toString(), b.quantityMilli]));

  let totalStockMilliBig = 0n;
  let totalCostValueBig = 0n;
  let totalRetailValueBig = 0n;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  const catAgg = new Map<
    string,
    { name: string; count: number; unitsMilli: bigint; valueMinor: bigint }
  >();
  const lowStockItems: LowStockItemDto[] = [];

  for (const product of products) {
    const qtyMilli = balMap.get(product._id.toString()) ?? 0;
    const qtyBig = BigInt(qtyMilli);
    totalStockMilliBig += qtyBig;

    // Exact BigInt half-up valuation (integer paise, no floating-point Math.round).
    const costValueBig = (BigInt(product.purchasePriceMinor) * qtyBig + 500n) / 1000n;
    const retailValueBig = (BigInt(product.sellingPriceMinor) * qtyBig + 500n) / 1000n;
    totalCostValueBig += costValueBig;
    totalRetailValueBig += retailValueBig;

    const catKey = product.categoryId.toString();
    const catName = catMap.get(catKey) ?? 'Uncategorized';
    const existingCat = catAgg.get(catKey) ?? {
      name: catName,
      count: 0,
      unitsMilli: 0n,
      valueMinor: 0n,
    };
    existingCat.count += 1;
    existingCat.unitsMilli += qtyBig;
    existingCat.valueMinor += costValueBig;
    catAgg.set(catKey, existingCat);

    if (product.isActive) {
      if (qtyMilli === 0) {
        outOfStockCount += 1;
        lowStockItems.push({
          productId: product._id.toString(),
          name: product.name,
          sku: product.sku,
          categoryName: catName,
          unitCode: unitMap.get(product.unitId.toString()) ?? 'pc',
          currentStock: 0,
          minStockThreshold: fromMilliUnits(product.minStockThresholdMilli),
          reorderQuantity: fromMilliUnits(product.reorderQuantityMilli),
          purchasePriceMinor: product.purchasePriceMinor,
          status: 'OUT_OF_STOCK',
        });
      } else if (product.minStockThresholdMilli > 0 && qtyMilli <= product.minStockThresholdMilli) {
        lowStockCount += 1;
        lowStockItems.push({
          productId: product._id.toString(),
          name: product.name,
          sku: product.sku,
          categoryName: catName,
          unitCode: unitMap.get(product.unitId.toString()) ?? 'pc',
          currentStock: fromMilliUnits(qtyMilli),
          minStockThreshold: fromMilliUnits(product.minStockThresholdMilli),
          reorderQuantity: fromMilliUnits(product.reorderQuantityMilli),
          purchasePriceMinor: product.purchasePriceMinor,
          status: 'LOW_STOCK',
        });
      }
    }
  }

  const toSafeNonNegativeInt = (v: bigint, label: string): number => {
    if (v < 0n || v > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new AppError(`${label} exceeds safe integer range.`, 500, 'INTERNAL_SERVER_ERROR');
    }
    return Number(v);
  };

  const categoryDistribution: CategoryDistributionItemDto[] = [...catAgg.entries()]
    .map(([categoryId, data]) => ({
      categoryId,
      categoryName: data.name,
      productCount: data.count,
      totalUnits: fromMilliUnits(toSafeNonNegativeInt(data.unitsMilli, 'Category units')),
      inventoryValueMinor: toSafeNonNegativeInt(data.valueMinor, 'Category inventory value'),
    }))
    .sort((a, b) => b.inventoryValueMinor - a.inventoryValueMinor);

  return {
    totalProducts: products.length,
    totalStockUnits: fromMilliUnits(toSafeNonNegativeInt(totalStockMilliBig, 'Total stock units')),
    totalCostValueMinor: toSafeNonNegativeInt(totalCostValueBig, 'Total cost valuation'),
    totalRetailValueMinor: toSafeNonNegativeInt(totalRetailValueBig, 'Total retail valuation'),
    lowStockCount,
    outOfStockCount,
    // ProductBatch/expiry tracking is deferred to the expiry sub-phase; report null honestly.
    expiringSoonCount: null,
    categoryDistribution,
    lowStockItems: lowStockItems.slice(0, 10),
    recentMovements: recentMovementsPage.items,
  };
}

export async function listLowStockItems(shopId: string): Promise<LowStockItemDto[]> {
  const [products, categories, units, balances] = await Promise.all([
    ProductModel.find({ shopId, isArchived: false, isActive: true }).lean(),
    CategoryModel.find({ shopId }).lean(),
    UnitModel.find({ shopId }).lean(),
    InventoryBalanceModel.find({ shopId, variantId: null }).lean(),
  ]);

  const catMap = new Map(categories.map((c) => [c._id.toString(), c.name]));
  const unitMap = new Map(units.map((u) => [u._id.toString(), u.code]));
  const balMap = new Map(balances.map((b) => [b.productId.toString(), b.quantityMilli]));

  const items: LowStockItemDto[] = [];
  for (const product of products) {
    const qtyMilli = balMap.get(product._id.toString()) ?? 0;
    if (
      qtyMilli === 0 ||
      (product.minStockThresholdMilli > 0 && qtyMilli <= product.minStockThresholdMilli)
    ) {
      items.push({
        productId: product._id.toString(),
        name: product.name,
        sku: product.sku,
        categoryName: catMap.get(product.categoryId.toString()) ?? 'Uncategorized',
        unitCode: unitMap.get(product.unitId.toString()) ?? 'pc',
        currentStock: fromMilliUnits(qtyMilli),
        minStockThreshold: fromMilliUnits(product.minStockThresholdMilli),
        reorderQuantity: fromMilliUnits(product.reorderQuantityMilli),
        purchasePriceMinor: product.purchasePriceMinor,
        status: qtyMilli === 0 ? 'OUT_OF_STOCK' : 'LOW_STOCK',
      });
    }
  }

  return items.sort((a, b) => a.currentStock - b.currentStock);
}
