import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BillCalculationResultDto,
  InvoiceDto,
  PaymentDto,
  PosProductDto,
  SaleDto,
} from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as inventoryApi from '../src/features/inventory/api/inventoryApi';
import * as posApi from '../src/features/pos/api/posApi';
import { HeldBillsPage } from '../src/features/pos/pages/HeldBillsPage';
import { PosWorkspacePage } from '../src/features/pos/pages/PosWorkspacePage';
import { ReceiptPreviewPage } from '../src/features/pos/pages/ReceiptPreviewPage';
import { ReturnsRefundsPage } from '../src/features/pos/pages/ReturnsRefundsPage';
import { SaleDetailInvoicePage } from '../src/features/pos/pages/SaleDetailInvoicePage';
import { SalesListPage } from '../src/features/pos/pages/SalesListPage';
import { setAppLocale } from '../src/i18n';
import { ApiClientError } from '../src/lib/apiClient';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const SHOP_ID = 'shop_pos_1';

const sampleSurf: PosProductDto = {
  id: 'prod_surf',
  shopId: SHOP_ID,
  name: 'Surf Excel 1kg',
  brand: 'HUL',
  sku: 'SURF-1KG',
  barcode: '8901030888001',
  hsnCode: '3402',
  categoryId: 'cat_1',
  categoryName: 'Home Care',
  unitCode: 'pkt',
  allowFractional: false,
  mrpMinor: 13500,
  sellingPriceMinor: 13500,
  gstPercent: 18,
  taxInclusive: true,
  currentStock: 10,
  isActive: true,
};

const sampleOos: PosProductDto = {
  ...sampleSurf,
  id: 'prod_oos',
  name: 'Fortune Oil 1L',
  sku: 'FORT-1L',
  barcode: null,
  currentStock: 0,
};

const sampleCalc: BillCalculationResultDto = {
  documentType: 'TAX_INVOICE',
  taxConfig: 'GST_REGULAR',
  isInterState: false,
  lines: [
    {
      productId: sampleSurf.id,
      variantId: null,
      qtyMilli: 1000,
      unitPriceMinor: 13500,
      gstPercent: 18,
      taxInclusive: true,
      lineGrossMinor: 13500,
      lineDiscountMinor: 0,
      allocatedBillDiscountMinor: 0,
      totalLineDiscountMinor: 0,
      lineNetMinor: 13500,
      taxableMinor: 11441,
      cgstMinor: 1029,
      sgstMinor: 1030,
      igstMinor: 0,
      taxMinor: 2059,
      lineTotalMinor: 13500,
    },
  ],
  taxSummaryBySlab: [
    {
      gstPercent: 18,
      taxableMinor: 11441,
      cgstMinor: 1029,
      sgstMinor: 1030,
      igstMinor: 0,
      totalTaxMinor: 2059,
    },
  ],
  subtotalMinor: 13500,
  totalLineDiscountMinor: 0,
  billDiscountMinor: 0,
  totalDiscountMinor: 0,
  totalTaxableMinor: 11441,
  totalCgstMinor: 1029,
  totalSgstMinor: 1030,
  totalIgstMinor: 0,
  totalTaxMinor: 2059,
  preRoundTotalMinor: 13500,
  roundOffMinor: 0,
  grandTotalMinor: 13500,
};

const sampleSale: SaleDto = {
  id: 'sale_1',
  shopId: SHOP_ID,
  saleNumber: 'SAL-2627-000001',
  invoiceId: 'inv_1',
  invoiceNumber: 'INV-2627-000001',
  cashierUserId: 'user_1',
  cashierName: 'Rahul Sharma',
  customerSnapshot: { name: 'Walk-in Customer', phone: null, state: null, gstin: null },
  gstMode: 'INCLUSIVE',
  taxConfigSnapshot: 'GST_REGULAR',
  placeOfSupplyState: 'Maharashtra',
  items: [
    {
      lineId: 'line_1',
      productId: sampleSurf.id,
      variantId: null,
      name: sampleSurf.name,
      sku: sampleSurf.sku,
      hsnCode: '3402',
      unitCode: 'pkt',
      quantity: 2,
      returnedQuantity: 0,
      unitPriceMinor: 13500,
      mrpMinor: 13500,
      gstPercent: 18,
      taxInclusive: true,
      lineGrossMinor: 27000,
      lineDiscountMinor: 0,
      allocatedBillDiscountMinor: 0,
      taxableMinor: 22881,
      cgstMinor: 2059,
      sgstMinor: 2060,
      igstMinor: 0,
      lineTotalMinor: 27000,
    },
  ],
  subtotalMinor: 27000,
  totalDiscountMinor: 0,
  totalTaxableMinor: 22881,
  totalCgstMinor: 2059,
  totalSgstMinor: 2060,
  totalIgstMinor: 0,
  totalTaxMinor: 4119,
  roundOffMinor: 0,
  grandTotalMinor: 27000,
  paymentSummary: 'CASH',
  paymentStatus: 'PAID',
  status: 'COMPLETED',
  notes: null,
  voidReason: null,
  completedAt: '2026-12-27T10:00:00.000Z',
};

const sampleInvoice: InvoiceDto = {
  id: 'inv_1',
  shopId: SHOP_ID,
  saleId: 'sale_1',
  invoiceNumber: 'INV-2627-000001',
  financialYear: '2627',
  documentType: 'TAX_INVOICE',
  status: 'ISSUED',
  shopSnapshot: {
    name: 'Sharma General Store',
    address: 'Shop 4, Main Road',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411038',
    phone: '9876543210',
    gstin: '27AABCU9603R1ZM',
    taxConfig: 'GST_REGULAR',
  },
  customerSnapshot: sampleSale.customerSnapshot,
  taxSummaryBySlab: sampleCalc.taxSummaryBySlab,
  issuedAt: '2026-12-27T10:00:00.000Z',
};

const samplePayment: PaymentDto = {
  id: 'pay_1',
  shopId: SHOP_ID,
  saleId: 'sale_1',
  invoiceNumber: 'INV-2627-000001',
  method: 'CASH',
  verificationSource: 'CASH_COUNTER',
  status: 'SUCCEEDED',
  amountMinor: 27000,
  tenderedMinor: 30000,
  changeDueMinor: 3000,
  refundedAmountMinor: 0,
  reference: null,
  recordedByName: 'Rahul Sharma',
  paidAt: '2026-12-27T10:00:00.000Z',
};

function makeAuth(role: 'SHOP_OWNER' | 'CASHIER' = 'SHOP_OWNER'): AuthContextValue {
  const perms =
    role === 'SHOP_OWNER'
      ? [
          'pos.read',
          'pos.sell',
          'pos.discount.apply',
          'pos.bill.hold',
          'pos.bill.cancel',
          'pos.returns.create',
          'pos.refunds.process',
          'sales.read',
        ]
      : ['pos.read', 'pos.sell', 'pos.bill.hold', 'sales.read'];
  return {
    status: 'authenticated',
    user: {
      id: 'user_1',
      name: 'Rahul Sharma',
      email: 'rahul@example.com',
      phone: '9876543210',
      accountStatus: 'ACTIVE',
      emailVerified: false,
      phoneVerified: false,
      createdAt: '2026-12-27T06:00:00.000Z',
      updatedAt: '2026-12-27T06:00:00.000Z',
    },
    memberships: [
      {
        membershipId: 'mem_1',
        shopId: SHOP_ID,
        role,
        status: 'ACTIVE',
        permissions: perms as AuthContextValue['memberships'][number]['permissions'],
        shop: {
          id: SHOP_ID,
          name: 'Sharma General Store',
          slug: 'sharma-general-store',
          ownerUserId: 'user_1',
          shopType: 'KIRANA_GENERAL',
          businessCategory: 'GROCERIES_STAPLES',
          contactPhone: '9876543210',
          contactEmail: null,
          address: 'Shop 4, Main Road',
          city: 'Pune',
          state: 'Maharashtra',
          pincode: '411038',
          gstin: '27AABCU9603R1ZM',
          billingPreference: 'THERMAL_WHATSAPP',
          taxConfig: 'GST_REGULAR',
          currency: 'INR',
          openingHours: '07:00 AM - 10:00 PM',
          weeklySchedule: 'Open all 7 days',
          onboardingStatus: 'COMPLETED',
          status: 'ACTIVE',
          createdAt: '2026-12-27T06:00:00.000Z',
          updatedAt: '2026-12-27T06:00:00.000Z',
        },
      },
    ],
    verificationDeliveryConfigured: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    addCreatedShop: vi.fn(),
    getMembershipForShop: () => undefined,
    hasPermission: (_sid, p) => perms.includes(p),
  };
}

function renderRoutes(
  routes: Parameters<typeof createMemoryRouter>[0],
  entry: string,
  role: 'SHOP_OWNER' | 'CASHIER' = 'SHOP_OWNER',
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const auth = makeAuth(role);
  if (role === 'CASHIER') {
    auth.getMembershipForShop = () => auth.memberships[0];
  }
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={auth}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('Fatafat Bill — POS Frontend', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    setAppLocale('en');
  });

  afterEach(() => {
    setAppLocale('en');
  });

  it('supports barcode scan Enter, cart ops, server GST preview, cashier discount restriction, and CASH checkout with idempotency key', async () => {
    const user = userEvent.setup();
    vi.spyOn(inventoryApi, 'listCategoriesApi').mockResolvedValue([]);
    vi.spyOn(posApi, 'listPosProductsApi').mockResolvedValue([sampleSurf, sampleOos]);
    vi.spyOn(posApi, 'listHeldBillsApi').mockResolvedValue([]);
    const barcodeSpy = vi.spyOn(posApi, 'findPosProductByBarcodeApi').mockResolvedValue(sampleSurf);
    const previewSpy = vi.spyOn(posApi, 'previewCheckoutApi').mockResolvedValue(sampleCalc);
    const checkoutSpy = vi
      .spyOn(posApi, 'checkoutSaleApi')
      .mockRejectedValueOnce(new ApiClientError('Price changed', 409, 'PRICE_CHANGED'))
      .mockResolvedValue({
        data: { sale: sampleSale, invoice: sampleInvoice, payments: [samplePayment] },
        replayed: false,
      });
    vi.spyOn(posApi, 'getSaleDetailsApi').mockResolvedValue({
      sale: sampleSale,
      invoice: sampleInvoice,
      payments: [samplePayment],
      returns: [],
      refunds: [],
    });

    renderRoutes(
      [
        { path: '/staff/:shopId/pos', element: <PosWorkspacePage /> },
        { path: '/staff/:shopId/sales/:saleId', element: <SaleDetailInvoicePage /> },
      ],
      `/staff/${SHOP_ID}/pos`,
      'CASHIER',
    );

    // Out-of-stock tile is disabled
    const oosButton = (await screen.findByText('Fortune Oil 1L')).closest('button');
    expect(oosButton).toBeDisabled();

    // Cashier sees 0% discount notice and NO discount input
    expect(screen.getByText(/cashier discount limit: 0%/i)).toBeInTheDocument();

    // Barcode scan + Enter adds Surf Excel to cart
    const searchInput = screen.getByLabelText(/search product name, sku or scan barcode/i);
    await user.type(searchInput, '8901030888001{Enter}');
    await waitFor(() => expect(barcodeSpy).toHaveBeenCalledWith(SHOP_ID, '8901030888001'));

    // Server preview populates GST summary & payable amount
    await waitFor(() => expect(previewSpy).toHaveBeenCalled());
    expect(await screen.findByText('₹114.41')).toBeInTheDocument();
    expect(screen.getByText('₹20.59')).toBeInTheDocument();

    // Open Payment Modal -> first submit shows PRICE_CHANGED error -> retry succeeds with same idempotency key
    await user.click(screen.getByRole('button', { name: /proceed to payment/i }));
    await user.click(screen.getByRole('button', { name: /confirm & generate bill/i }));
    expect(await screen.findByText(/product prices changed/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /confirm & generate bill/i }));
    await waitFor(() => expect(checkoutSpy).toHaveBeenCalledTimes(2));
    expect(checkoutSpy.mock.calls[0]![2]).toBe(checkoutSpy.mock.calls[1]![2]);

    // Redirects to invoice success page
    expect(await screen.findByText(/payment recorded & bill generated/i)).toBeInTheDocument();
  });

  it('supports held bills, cashier sales visibility notice, and receipt 58mm/80mm/A4 switcher', async () => {
    const user = userEvent.setup();
    vi.spyOn(posApi, 'listHeldBillsApi').mockResolvedValue([
      {
        id: 'held_1',
        shopId: SHOP_ID,
        label: 'Red bag customer',
        customerSnapshot: { name: 'Walk-in Customer', phone: null, state: null, gstin: null },
        itemCount: 2,
        status: 'ACTIVE',
        createdByName: 'Rahul Sharma',
        createdAt: '2026-12-27T09:00:00.000Z',
      },
    ]);
    vi.spyOn(posApi, 'resumeHeldBillApi').mockRejectedValue(
      new ApiClientError('This held bill has expired.', 410, 'CONFLICT'),
    );

    const { unmount } = renderRoutes(
      [{ path: '/app/:shopId/held-bills', element: <HeldBillsPage /> }],
      `/app/${SHOP_ID}/held-bills`,
      'SHOP_OWNER',
    );
    expect(await screen.findByText('Red bag customer')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /resume/i }));
    expect(await screen.findByText(/this held bill has expired/i)).toBeInTheDocument();
    unmount();

    // Cashier sales notice
    vi.spyOn(posApi, 'listSalesApi').mockResolvedValue({
      items: [sampleSale],
      page: 1,
      limit: 15,
      total: 1,
      totalPages: 1,
    });
    const salesRender = renderRoutes(
      [{ path: '/staff/:shopId/sales', element: <SalesListPage /> }],
      `/staff/${SHOP_ID}/sales`,
      'CASHIER',
    );
    expect(await screen.findByText(/cashier view: showing only bills/i)).toBeInTheDocument();
    expect((await screen.findAllByText('INV-2627-000001')).length).toBeGreaterThanOrEqual(1);
    salesRender.unmount();

    // Receipt format toggle
    vi.spyOn(posApi, 'getReceiptApi').mockResolvedValue({
      invoice: sampleInvoice,
      sale: sampleSale,
      payments: [samplePayment],
    });
    renderRoutes(
      [{ path: '/app/:shopId/sales/:saleId/receipt', element: <ReceiptPreviewPage /> }],
      `/app/${SHOP_ID}/sales/sale_1/receipt`,
    );
    expect(await screen.findByText('Sharma General Store')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /58mm thermal/i }));
    await user.click(screen.getByRole('button', { name: /a4 tax invoice/i }));
    expect(screen.getByText('GRAND TOTAL')).toBeInTheDocument();
  });

  it('handles returns & refunds with damaged non-restock warning and idempotency key', async () => {
    const user = userEvent.setup();
    vi.spyOn(posApi, 'listSalesApi').mockResolvedValue({
      items: [sampleSale],
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(posApi, 'getSaleDetailsApi').mockResolvedValue({
      sale: sampleSale,
      invoice: sampleInvoice,
      payments: [samplePayment],
      returns: [],
      refunds: [],
    });
    const retSpy = vi.spyOn(posApi, 'createReturnApi').mockResolvedValue({
      returnRecord: {
        id: 'ret_1',
        shopId: SHOP_ID,
        saleId: sampleSale.id,
        invoiceId: sampleInvoice.id,
        returnNumber: 'RET-2627-000001',
        items: [],
        reasonCode: 'DAMAGED',
        notes: null,
        totalRefundMinor: 13500,
        totalTaxReversalMinor: 2059,
        processedByName: 'Rahul Sharma',
        createdAt: '2026-12-27T11:00:00.000Z',
      },
      refundRecord: null,
      replayed: false,
    });

    renderRoutes(
      [{ path: '/app/:shopId/returns', element: <ReturnsRefundsPage /> }],
      `/app/${SHOP_ID}/returns?saleId=sale_1`,
      'SHOP_OWNER',
    );

    expect(await screen.findByText('Surf Excel 1kg')).toBeInTheDocument();
    const condSelect = screen.getByLabelText(/condition surf excel 1kg/i);
    await user.selectOptions(condSelect, 'DAMAGED');
    const qtyInput = screen.getByLabelText(/return qty surf excel 1kg/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '1');

    expect(
      await screen.findByText(/damaged items will not be added back to sellable inventory/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /confirm return/i }));
    await waitFor(() =>
      expect(retSpy).toHaveBeenCalledWith(
        SHOP_ID,
        'sale_1',
        expect.objectContaining({
          items: [
            expect.objectContaining({
              saleLineId: 'line_1',
              quantity: 1,
              condition: 'DAMAGED',
              restockable: false,
            }),
          ],
        }),
        expect.stringMatching(/^ret_/),
      ),
    );
    expect(await screen.findByText(/RET-2627-000001/i)).toBeInTheDocument();
  });

  it('renders Hindi translations cleanly on POS workspace', async () => {
    setAppLocale('hi');
    vi.spyOn(inventoryApi, 'listCategoriesApi').mockResolvedValue([]);
    vi.spyOn(posApi, 'listPosProductsApi').mockResolvedValue([sampleSurf]);
    vi.spyOn(posApi, 'listHeldBillsApi').mockResolvedValue([]);

    renderRoutes(
      [{ path: '/app/:shopId/pos', element: <PosWorkspacePage /> }],
      `/app/${SHOP_ID}/pos`,
    );

    expect(await screen.findByRole('heading', { name: 'POS बिलिंग कार्यक्षेत्र' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /भुगतान पर जाएँ/i })).toBeInTheDocument();
  });
});
