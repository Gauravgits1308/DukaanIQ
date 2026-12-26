import {
  categoryResponseSchema,
  inventoryBalanceResponseSchema,
  inventoryOverviewResponseSchema,
  lowStockItemSchema,
  paginatedMovementsResponseSchema,
  paginatedProductsResponseSchema,
  productResponseSchema,
  stockMovementResponseSchema,
  unitResponseSchema,
  type CategoryDto,
  type CreateCategoryRequest,
  type CreateProductRequest,
  type CreateUnitRequest,
  type InventoryBalanceDto,
  type InventoryOverviewDto,
  type LowStockItemDto,
  type OpeningStockRequest,
  type PaginatedMovementsResponse,
  type PaginatedProductsResponse,
  type ProductDto,
  type StockAdjustmentRequest,
  type StockMovementDto,
  type UnitDto,
  type UpdateCategoryRequest,
  type UpdateProductRequest,
} from '@dukaaniq/contracts';
import { z } from 'zod';
import { apiRequest } from '../../../lib/apiClient';

function invBase(shopId: string): string {
  return `/api/v1/shops/${encodeURIComponent(shopId)}/inventory`;
}

// --- Overview & Alerts ---

export async function getInventoryOverviewApi(shopId: string): Promise<InventoryOverviewDto> {
  const raw = await apiRequest<unknown>(`${invBase(shopId)}/overview`);
  return inventoryOverviewResponseSchema.parse(raw);
}

export async function listLowStockApi(shopId: string): Promise<LowStockItemDto[]> {
  const raw = await apiRequest<{ items: unknown[] }>(`${invBase(shopId)}/low-stock`);
  return z.array(lowStockItemSchema).parse(raw.items);
}

// --- Categories ---

export async function listCategoriesApi(
  shopId: string,
  params?: { search?: string; includeArchived?: boolean },
): Promise<CategoryDto[]> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.includeArchived) qs.set('includeArchived', 'true');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<{ items: unknown[] }>(`${invBase(shopId)}/categories${suffix}`);
  return z.array(categoryResponseSchema).parse(raw.items);
}

export async function createCategoryApi(
  shopId: string,
  payload: CreateCategoryRequest,
): Promise<CategoryDto> {
  const raw = await apiRequest<{ category: unknown }>(`${invBase(shopId)}/categories`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return categoryResponseSchema.parse(raw.category);
}

export async function updateCategoryApi(
  shopId: string,
  categoryId: string,
  payload: UpdateCategoryRequest,
): Promise<CategoryDto> {
  const raw = await apiRequest<{ category: unknown }>(
    `${invBase(shopId)}/categories/${encodeURIComponent(categoryId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return categoryResponseSchema.parse(raw.category);
}

export async function archiveCategoryApi(shopId: string, categoryId: string): Promise<CategoryDto> {
  const raw = await apiRequest<{ category: unknown }>(
    `${invBase(shopId)}/categories/${encodeURIComponent(categoryId)}`,
    { method: 'DELETE' },
  );
  return categoryResponseSchema.parse(raw.category);
}

// --- Units ---

export async function listUnitsApi(shopId: string): Promise<UnitDto[]> {
  const raw = await apiRequest<{ items: unknown[] }>(`${invBase(shopId)}/units`);
  return z.array(unitResponseSchema).parse(raw.items);
}

export async function createUnitApi(shopId: string, payload: CreateUnitRequest): Promise<UnitDto> {
  const raw = await apiRequest<{ unit: unknown }>(`${invBase(shopId)}/units`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return unitResponseSchema.parse(raw.unit);
}

// --- Products ---

export async function listProductsApi(
  shopId: string,
  params?: {
    search?: string;
    categoryId?: string;
    status?: 'active' | 'inactive' | 'archived' | 'all';
    sort?: 'name' | 'price_asc' | 'price_desc' | 'newest';
    page?: number;
    limit?: number;
  },
): Promise<PaginatedProductsResponse> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.categoryId) qs.set('categoryId', params.categoryId);
  if (params?.status) qs.set('status', params.status);
  if (params?.sort) qs.set('sort', params.sort);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${invBase(shopId)}/products${suffix}`);
  return paginatedProductsResponseSchema.parse(raw);
}

export async function getProductApi(shopId: string, productId: string): Promise<ProductDto> {
  const raw = await apiRequest<{ product: unknown }>(
    `${invBase(shopId)}/products/${encodeURIComponent(productId)}`,
  );
  return productResponseSchema.parse(raw.product);
}

export async function createProductApi(
  shopId: string,
  payload: CreateProductRequest,
): Promise<ProductDto> {
  const raw = await apiRequest<{ product: unknown }>(`${invBase(shopId)}/products`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return productResponseSchema.parse(raw.product);
}

export async function updateProductApi(
  shopId: string,
  productId: string,
  payload: UpdateProductRequest,
): Promise<ProductDto> {
  const raw = await apiRequest<{ product: unknown }>(
    `${invBase(shopId)}/products/${encodeURIComponent(productId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return productResponseSchema.parse(raw.product);
}

export async function archiveProductApi(shopId: string, productId: string): Promise<ProductDto> {
  const raw = await apiRequest<{ product: unknown }>(
    `${invBase(shopId)}/products/${encodeURIComponent(productId)}`,
    { method: 'DELETE' },
  );
  return productResponseSchema.parse(raw.product);
}

// --- Stock Balance, Opening Stock, Adjustments & Ledger ---

export async function getProductBalanceApi(
  shopId: string,
  productId: string,
): Promise<InventoryBalanceDto> {
  const raw = await apiRequest<{ balance: unknown }>(
    `${invBase(shopId)}/products/${encodeURIComponent(productId)}/balance`,
  );
  return inventoryBalanceResponseSchema.parse(raw.balance);
}

export async function recordOpeningStockApi(
  shopId: string,
  productId: string,
  payload: OpeningStockRequest,
): Promise<StockMovementDto> {
  const raw = await apiRequest<{ movement: unknown }>(
    `${invBase(shopId)}/products/${encodeURIComponent(productId)}/opening-stock`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return stockMovementResponseSchema.parse(raw.movement);
}

export async function adjustStockApi(
  shopId: string,
  productId: string,
  payload: StockAdjustmentRequest,
): Promise<StockMovementDto> {
  const raw = await apiRequest<{ movement: unknown }>(
    `${invBase(shopId)}/products/${encodeURIComponent(productId)}/adjustments`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return stockMovementResponseSchema.parse(raw.movement);
}

export async function listMovementsApi(
  shopId: string,
  params?: { productId?: string; movementType?: string; page?: number; limit?: number },
): Promise<PaginatedMovementsResponse> {
  const qs = new URLSearchParams();
  if (params?.productId) qs.set('productId', params.productId);
  if (params?.movementType) qs.set('movementType', params.movementType);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const raw = await apiRequest<unknown>(`${invBase(shopId)}/movements${suffix}`);
  return paginatedMovementsResponseSchema.parse(raw);
}
