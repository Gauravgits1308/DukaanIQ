import type { Request, Response } from 'express';
import {
  idempotencyKeySchema,
  type CreateCategoryRequest,
  type CreateProductRequest,
  type CreateUnitRequest,
  type OpeningStockRequest,
  type StockAdjustmentRequest,
  type UpdateCategoryRequest,
  type UpdateProductRequest,
  type UpdateUnitRequest,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import {
  adjustProductStock,
  archiveCategory,
  archiveProduct,
  createCategory,
  createProduct,
  createUnit,
  getInventoryOverview,
  getProductBalance,
  getProductById,
  listCategories,
  listLowStockItems,
  listMovements,
  listProducts,
  listUnits,
  recordOpeningStock,
  updateCategory,
  updateProduct,
  updateUnit,
} from './inventory.service.js';

function requireTenantShopId(req: Request): string {
  if (!req.tenant) {
    throw new AppError('Tenant membership required.', 403, 'MEMBERSHIP_REQUIRED');
  }
  return req.tenant.shopId;
}

function requireUserId(req: Request): string {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }
  return req.auth.userId;
}

export async function listCategoriesHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const categories = await listCategories(shopId, {
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    includeArchived: req.query.includeArchived === 'true',
  });
  res.status(200).json({ items: categories });
}

export async function createCategoryHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const category = await createCategory(shopId, req.body as CreateCategoryRequest);
  res.status(201).json({ category });
}

export async function updateCategoryHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const category = await updateCategory(
    shopId,
    String(req.params.categoryId),
    req.body as UpdateCategoryRequest,
  );
  res.status(200).json({ category });
}

export async function archiveCategoryHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const category = await archiveCategory(shopId, String(req.params.categoryId));
  res.status(200).json({ category });
}

export async function listUnitsHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const units = await listUnits(shopId, req.query.includeArchived === 'true');
  res.status(200).json({ items: units });
}

export async function createUnitHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const unit = await createUnit(shopId, req.body as CreateUnitRequest);
  res.status(201).json({ unit });
}

export async function updateUnitHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const unit = await updateUnit(shopId, String(req.params.unitId), req.body as UpdateUnitRequest);
  res.status(200).json({ unit });
}

export async function listProductsHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const status =
    req.query.status === 'active' ||
    req.query.status === 'inactive' ||
    req.query.status === 'archived' ||
    req.query.status === 'all'
      ? req.query.status
      : undefined;
  const sort =
    req.query.sort === 'price_asc' ||
    req.query.sort === 'price_desc' ||
    req.query.sort === 'newest' ||
    req.query.sort === 'name'
      ? req.query.sort
      : undefined;

  const result = await listProducts(shopId, {
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
    status,
    sort,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createProductHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const product = await createProduct(shopId, userId, req.body as CreateProductRequest);
  res.status(201).json({ product });
}

export async function getProductHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const product = await getProductById(shopId, String(req.params.productId));
  res.status(200).json({ product });
}

export async function updateProductHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const product = await updateProduct(
    shopId,
    String(req.params.productId),
    req.body as UpdateProductRequest,
  );
  res.status(200).json({ product });
}

export async function archiveProductHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const product = await archiveProduct(shopId, String(req.params.productId));
  res.status(200).json({ product });
}

export async function getProductBalanceHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const balance = await getProductBalance(
    shopId,
    String(req.params.productId),
    typeof req.query.variantId === 'string' ? req.query.variantId : null,
  );
  res.status(200).json({ balance });
}

function extractIdempotencyKey(req: Request, bodyKey?: string): string | undefined {
  const headerVal = req.header('Idempotency-Key');
  const candidate = headerVal?.trim() || bodyKey?.trim() || undefined;
  if (!candidate) return undefined;
  const parsed = idempotencyKeySchema.safeParse(candidate);
  if (!parsed.success) {
    throw new AppError(
      parsed.error.issues[0]?.message ?? 'Invalid Idempotency-Key header.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return parsed.data;
}

export async function openingStockHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as OpeningStockRequest;
  const idempotencyKey = extractIdempotencyKey(req, body.idempotencyKey);
  const { movement, replayed } = await recordOpeningStock(
    shopId,
    String(req.params.productId),
    userId,
    {
      ...body,
      idempotencyKey,
    },
  );
  if (replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(replayed ? 200 : 201).json({ movement });
}

export async function adjustStockHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const userId = requireUserId(req);
  const body = req.body as StockAdjustmentRequest;
  const idempotencyKey = extractIdempotencyKey(req, body.idempotencyKey);
  const { movement, replayed } = await adjustProductStock(
    shopId,
    String(req.params.productId),
    userId,
    {
      ...body,
      idempotencyKey,
    },
  );
  if (replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(replayed ? 200 : 201).json({ movement });
}

export async function listProductMovementsHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await listMovements(shopId, {
    productId: String(req.params.productId),
    movementType: typeof req.query.movementType === 'string' ? req.query.movementType : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function listShopMovementsHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const result = await listMovements(shopId, {
    productId: typeof req.query.productId === 'string' ? req.query.productId : undefined,
    movementType: typeof req.query.movementType === 'string' ? req.query.movementType : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function getOverviewHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const overview = await getInventoryOverview(shopId);
  res.status(200).json(overview);
}

export async function getLowStockHandler(req: Request, res: Response): Promise<void> {
  const shopId = requireTenantShopId(req);
  const items = await listLowStockItems(shopId);
  res.status(200).json({ items });
}
