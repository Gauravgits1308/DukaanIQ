import { Router } from 'express';
import {
  createCategorySchema,
  createProductSchema,
  createUnitSchema,
  openingStockRequestSchema,
  stockAdjustmentRequestSchema,
  updateCategorySchema,
  updateProductSchema,
  updateUnitSchema,
} from '@dukaaniq/contracts';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { requireShopMembership } from '../../middleware/requireShopMembership.js';
import { validateBody } from '../../middleware/validate.js';
import {
  adjustStockHandler,
  archiveCategoryHandler,
  archiveProductHandler,
  createCategoryHandler,
  createProductHandler,
  createUnitHandler,
  getLowStockHandler,
  getOverviewHandler,
  getProductBalanceHandler,
  getProductHandler,
  listCategoriesHandler,
  listProductMovementsHandler,
  listProductsHandler,
  listShopMovementsHandler,
  listUnitsHandler,
  openingStockHandler,
  updateCategoryHandler,
  updateProductHandler,
  updateUnitHandler,
} from './inventory.controller.js';

export const inventoryRouter = Router({ mergeParams: true });

inventoryRouter.use(authenticate, requireShopMembership);

// Overview & alerts
inventoryRouter.get('/overview', authorize('inventory.read'), getOverviewHandler);
inventoryRouter.get('/low-stock', authorize('inventory.read'), getLowStockHandler);
inventoryRouter.get('/movements', authorize('inventory.read'), listShopMovementsHandler);

// Categories
inventoryRouter.get('/categories', authorize('inventory.read'), listCategoriesHandler);
inventoryRouter.post(
  '/categories',
  authorize('inventory.manage'),
  validateBody(createCategorySchema),
  createCategoryHandler,
);
inventoryRouter.patch(
  '/categories/:categoryId',
  authorize('inventory.manage'),
  validateBody(updateCategorySchema),
  updateCategoryHandler,
);
inventoryRouter.delete(
  '/categories/:categoryId',
  authorize('inventory.manage'),
  archiveCategoryHandler,
);

// Units
inventoryRouter.get('/units', authorize('inventory.read'), listUnitsHandler);
inventoryRouter.post(
  '/units',
  authorize('inventory.manage'),
  validateBody(createUnitSchema),
  createUnitHandler,
);
inventoryRouter.patch(
  '/units/:unitId',
  authorize('inventory.manage'),
  validateBody(updateUnitSchema),
  updateUnitHandler,
);

// Products
inventoryRouter.get('/products', authorize('inventory.read'), listProductsHandler);
inventoryRouter.post(
  '/products',
  authorize('inventory.manage'),
  validateBody(createProductSchema),
  createProductHandler,
);
inventoryRouter.get('/products/:productId', authorize('inventory.read'), getProductHandler);
inventoryRouter.patch(
  '/products/:productId',
  authorize('inventory.manage'),
  validateBody(updateProductSchema),
  updateProductHandler,
);
inventoryRouter.delete(
  '/products/:productId',
  authorize('inventory.manage'),
  archiveProductHandler,
);

// Stock balance & ledger
inventoryRouter.get(
  '/products/:productId/balance',
  authorize('inventory.read'),
  getProductBalanceHandler,
);
inventoryRouter.post(
  '/products/:productId/opening-stock',
  authorize('inventory.manage'),
  validateBody(openingStockRequestSchema),
  openingStockHandler,
);
inventoryRouter.post(
  '/products/:productId/adjustments',
  authorize('inventory.manage'),
  validateBody(stockAdjustmentRequestSchema),
  adjustStockHandler,
);
inventoryRouter.get(
  '/products/:productId/movements',
  authorize('inventory.read'),
  listProductMovementsHandler,
);
