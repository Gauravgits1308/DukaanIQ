import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CategoryDto, ProductDto, UnitDto } from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as inventoryApi from '../src/features/inventory/api/inventoryApi';
import { ProductCataloguePage } from '../src/features/inventory/pages/ProductCataloguePage';
import { ProductDetailsPage } from '../src/features/inventory/pages/ProductDetailsPage';
import { ProductFormPage } from '../src/features/inventory/pages/ProductFormPage';
import { StockAdjustmentPage } from '../src/features/inventory/pages/StockAdjustmentPage';
import { setAppLocale } from '../src/i18n';
import { ApiClientError } from '../src/lib/apiClient';

const SHOP_ID = 'shop_inv_1';

const sampleCategories: CategoryDto[] = [
  {
    id: 'cat_grains',
    shopId: SHOP_ID,
    name: 'Atta & Grains',
    subcategories: ['Wheat Flour', 'Rice'],
    description: 'Staples',
    productCount: 1,
    isArchived: false,
    createdAt: '2026-12-26T06:00:00.000Z',
    updatedAt: '2026-12-26T06:00:00.000Z',
  },
];

const sampleUnits: UnitDto[] = [
  {
    id: 'unit_kg',
    shopId: SHOP_ID,
    code: 'kg',
    name: 'Kilogram',
    allowFractional: true,
    baseUnitCode: 'g',
    conversionFactor: 1000,
    isSystemDefault: true,
    isArchived: false,
    createdAt: '2026-12-26T06:00:00.000Z',
    updatedAt: '2026-12-26T06:00:00.000Z',
  },
];

const sampleProduct: ProductDto = {
  id: 'prod_atta',
  shopId: SHOP_ID,
  name: 'Aashirvaad Atta 5kg',
  brand: 'ITC',
  description: 'Whole wheat flour',
  sku: 'DIQ-ATT-005',
  barcode: '8901725123456',
  categoryId: 'cat_grains',
  categoryName: 'Atta & Grains',
  subcategory: 'Wheat Flour',
  unitId: 'unit_kg',
  unitCode: 'kg',
  unitName: 'Kilogram',
  mrpMinor: 28000,
  sellingPriceMinor: 26500,
  purchasePriceMinor: 23000,
  gstPercent: 5,
  taxInclusive: true,
  currentStock: 12,
  minStockThreshold: 5,
  reorderQuantity: 10,
  shelfLocation: 'Aisle 1',
  imageUrl: null,
  variants: [],
  isActive: true,
  isArchived: false,
  createdAt: '2026-12-26T06:00:00.000Z',
  updatedAt: '2026-12-26T06:00:00.000Z',
};

function makeAuthValue(canManage = true): AuthContextValue {
  return {
    status: 'authenticated',
    user: {
      id: 'user_1',
      name: 'Rajesh Sharma',
      email: 'rajesh@example.com',
      phone: '9876543210',
      accountStatus: 'ACTIVE',
      emailVerified: false,
      phoneVerified: false,
      createdAt: '2026-12-26T06:00:00.000Z',
      updatedAt: '2026-12-26T06:00:00.000Z',
    },
    memberships: [],
    verificationDeliveryConfigured: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    addCreatedShop: vi.fn(),
    getMembershipForShop: () => undefined,
    hasPermission: (_shopId, perm) =>
      perm === 'inventory.read' || (canManage && perm === 'inventory.manage'),
  };
}

function renderWithProviders(
  routes: Parameters<typeof createMemoryRouter>[0],
  initialEntry: string,
  canManage = true,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [initialEntry] });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={makeAuthValue(canManage)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

describe('Mera Stock — Inventory UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAppLocale('en');
  });

  afterEach(() => {
    setAppLocale('en');
  });

  it('renders product catalogue, supports search/category filtering, and handles loading/error retry states', async () => {
    const user = userEvent.setup();
    vi.spyOn(inventoryApi, 'listCategoriesApi').mockResolvedValue(sampleCategories);
    const listProductsSpy = vi
      .spyOn(inventoryApi, 'listProductsApi')
      .mockRejectedValueOnce(new ApiClientError('Database unavailable', 503, 'INTERNAL_ERROR'))
      .mockResolvedValue({
        items: [sampleProduct],
        page: 1,
        limit: 15,
        total: 1,
        totalPages: 1,
      });

    renderWithProviders(
      [{ path: '/app/:shopId/inventory/products', element: <ProductCataloguePage /> }],
      `/app/${SHOP_ID}/inventory/products`,
    );

    // Error state appears first and retry recovers cleanly
    expect(await screen.findByText('Database unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /retry/i }));

    expect((await screen.findAllByText('Aashirvaad Atta 5kg')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('DIQ-ATT-005').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Atta & Grains').length).toBeGreaterThanOrEqual(1);

    // Search triggers filtered API call
    await user.type(screen.getByPlaceholderText(/search by product name/i), 'Atta');
    await waitFor(() =>
      expect(listProductsSpy).toHaveBeenLastCalledWith(
        SHOP_ID,
        expect.objectContaining({ search: 'Atta', page: 1 }),
      ),
    );

    // Category filter triggers filtered API call
    await user.selectOptions(screen.getByRole('combobox', { name: /category/i }), 'cat_grains');
    await waitFor(() =>
      expect(listProductsSpy).toHaveBeenLastCalledWith(
        SHOP_ID,
        expect.objectContaining({ categoryId: 'cat_grains', page: 1 }),
      ),
    );
  });

  it('validates required product fields, prevents selling price above MRP, and submits opening stock in paise', async () => {
    const user = userEvent.setup();
    vi.spyOn(inventoryApi, 'listCategoriesApi').mockResolvedValue(sampleCategories);
    vi.spyOn(inventoryApi, 'listUnitsApi').mockResolvedValue(sampleUnits);
    vi.spyOn(inventoryApi, 'getProductApi').mockResolvedValue(sampleProduct);
    vi.spyOn(inventoryApi, 'listMovementsApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 15,
      total: 0,
      totalPages: 1,
    });
    const createSpy = vi.spyOn(inventoryApi, 'createProductApi').mockResolvedValue(sampleProduct);

    renderWithProviders(
      [
        { path: '/app/:shopId/inventory/products/new', element: <ProductFormPage /> },
        { path: '/app/:shopId/inventory/products/:productId', element: <ProductDetailsPage /> },
      ],
      `/app/${SHOP_ID}/inventory/products/new`,
    );

    // Wait for default category/unit selection
    await waitFor(() => expect(screen.getByLabelText(/^category$/i)).toHaveValue('cat_grains'));

    // Submit empty -> validation error
    await user.click(screen.getByRole('button', { name: /save product/i }));
    expect(
      await screen.findByText(/product name, sku, category, and selling unit are required/i),
    ).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();

    // Fill details with selling price > MRP
    await user.type(screen.getByLabelText(/product name/i), 'Aashirvaad Atta 5kg');
    await user.type(screen.getByLabelText(/^sku$/i), 'diq-att-005');
    await user.type(screen.getByLabelText(/^mrp$/i), '250');
    await user.type(screen.getByLabelText(/selling price/i), '280');
    await user.type(screen.getByLabelText(/purchase price/i), '220');
    await user.click(screen.getByRole('button', { name: /save product/i }));

    expect(await screen.findByText(/selling price cannot exceed mrp/i)).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();

    // Fix MRP and set opening stock
    const mrpInput = screen.getByLabelText(/^mrp$/i);
    await user.clear(mrpInput);
    await user.type(mrpInput, '300');
    const openingInput = screen.getByLabelText(/opening stock/i);
    await user.clear(openingInput);
    await user.type(openingInput, '12');

    await user.click(screen.getByRole('button', { name: /save product/i }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        SHOP_ID,
        expect.objectContaining({
          name: 'Aashirvaad Atta 5kg',
          sku: 'DIQ-ATT-005',
          categoryId: 'cat_grains',
          unitId: 'unit_kg',
          mrpMinor: 30000,
          sellingPriceMinor: 28000,
          purchasePriceMinor: 22000,
          openingStock: 12,
        }),
      ),
    );
  });

  it('requires confirmation modal before applying stock adjustments and blocks negative balances', async () => {
    const user = userEvent.setup();
    vi.spyOn(inventoryApi, 'listProductsApi').mockResolvedValue({
      items: [sampleProduct],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    const adjustSpy = vi.spyOn(inventoryApi, 'adjustStockApi').mockResolvedValue({
      id: 'mov_1',
      shopId: SHOP_ID,
      productId: sampleProduct.id,
      productName: sampleProduct.name,
      productSku: sampleProduct.sku,
      unitCode: 'kg',
      variantId: null,
      movementType: 'STOCK_ADJUSTMENT',
      reasonCode: 'PHYSICAL_COUNT',
      quantityDelta: 5,
      previousBalance: 12,
      resultingBalance: 17,
      referenceId: null,
      notes: 'Found extra bags',
      createdByName: 'Rajesh Sharma',
      createdAt: '2026-12-26T07:00:00.000Z',
    });

    renderWithProviders(
      [{ path: '/app/:shopId/inventory/adjustments', element: <StockAdjustmentPage /> }],
      `/app/${SHOP_ID}/inventory/adjustments`,
    );

    await waitFor(() =>
      expect(screen.getByLabelText(/select product/i)).toHaveValue(sampleProduct.id),
    );

    // Block negative stock on REMOVE
    await user.click(screen.getByRole('button', { name: /remove stock/i }));
    await user.type(screen.getByLabelText(/quantity/i), '20');
    await user.type(screen.getByLabelText(/notes/i), 'Damaged count');
    await user.click(screen.getByRole('button', { name: /review & apply/i }));
    expect(await screen.findByText(/negative stock balance is not allowed/i)).toBeInTheDocument();
    expect(adjustSpy).not.toHaveBeenCalled();

    // Switch to ADD -> open confirmation modal -> confirm
    await user.click(screen.getByRole('button', { name: /add stock/i }));
    const qtyInput = screen.getByLabelText(/quantity/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '5');
    const notesInput = screen.getByLabelText(/notes/i);
    await user.clear(notesInput);
    await user.type(notesInput, 'Found extra bags');

    await user.click(screen.getByRole('button', { name: /review & apply/i }));
    expect(await screen.findByText(/confirm stock adjustment/i)).toBeInTheDocument();
    expect(adjustSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /confirm adjustment/i }));
    await waitFor(() =>
      expect(adjustSpy).toHaveBeenCalledWith(
        SHOP_ID,
        sampleProduct.id,
        expect.objectContaining({
          mode: 'ADD',
          quantity: 5,
          reasonCode: 'PHYSICAL_COUNT',
          notes: 'Found extra bags',
          idempotencyKey: expect.any(String),
        }),
      ),
    );
    expect(await screen.findByText(/stock adjustment recorded successfully/i)).toBeInTheDocument();
  });

  it('renders Hindi translations cleanly in the product catalogue when locale is hi', async () => {
    setAppLocale('hi');
    vi.spyOn(inventoryApi, 'listCategoriesApi').mockResolvedValue(sampleCategories);
    vi.spyOn(inventoryApi, 'listProductsApi').mockResolvedValue({
      items: [sampleProduct],
      page: 1,
      limit: 15,
      total: 1,
      totalPages: 1,
    });

    renderWithProviders(
      [{ path: '/app/:shopId/inventory/products', element: <ProductCataloguePage /> }],
      `/app/${SHOP_ID}/inventory/products`,
    );

    expect(await screen.findByRole('heading', { name: 'प्रोडक्ट कैटलॉग' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'प्रोडक्ट जोड़ें' })).toBeInTheDocument();
    expect((await screen.findAllByText('Aashirvaad Atta 5kg')).length).toBeGreaterThanOrEqual(1);
  });
});
