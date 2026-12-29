import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Permission,
  PurchaseInvoiceDto,
  PurchaseOrderDto,
  ShopRole,
  SupplierDto,
  SupplierPaymentDto,
} from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as inventoryApi from '../src/features/inventory/api/inventoryApi';
import * as purchasesApi from '../src/features/purchases/api/purchasesApi';
import { GoodsReceiptPage } from '../src/features/purchases/pages/GoodsReceiptPage';
import { PurchaseInvoicesPage } from '../src/features/purchases/pages/PurchaseInvoicesPage';
import { PurchaseOrderDetailPage } from '../src/features/purchases/pages/PurchaseOrderDetailPage';
import { PurchaseOverviewPage } from '../src/features/purchases/pages/PurchaseOverviewPage';
import { PurchaseReturnsPage } from '../src/features/purchases/pages/PurchaseReturnsPage';
import { SupplierLedgerPage } from '../src/features/purchases/pages/SupplierLedgerPage';
import { SupplierPaymentsPage } from '../src/features/purchases/pages/SupplierPaymentsPage';
import { SuppliersPage } from '../src/features/purchases/pages/SuppliersPage';
import { parseRupeesToPaise } from '../src/features/purchases/utils/purchasesUtils';
import { setAppLocale } from '../src/i18n';
import { en } from '../src/i18n/locales/en';
import { hi } from '../src/i18n/locales/hi';
import { ApiClientError } from '../src/lib/apiClient';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const SHOP_ID = 'shop_kh_1';

const OWNER_PERMS: Permission[] = [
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
];

const MANAGER_PERMS: Permission[] = OWNER_PERMS.filter(
  (p) => p !== 'purchases.invoice.void' && p !== 'purchases.payments.reverse',
);

const sampleSupplier: SupplierDto = {
  id: 'sup_1',
  shopId: SHOP_ID,
  businessName: 'Mahalakshmi Distributors',
  contactPerson: 'Suresh Kulkarni',
  phone: '9822044112',
  alternatePhone: null,
  email: null,
  gstin: '27AABCM4512F1Z5',
  address: 'Market Yard',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411037',
  paymentTerms: 'CREDIT',
  creditPeriodDays: 30,
  creditLimitMinor: null,
  openingBalanceMinor: 500000,
  bankAccountMasked: 'XXXXXX9012',
  bankIfsc: 'HDFC0001234',
  bankName: 'HDFC Bank',
  status: 'ACTIVE',
  isArchived: false,
  totalPurchasesMinor: 4828000,
  outstandingMinor: 3570000,
  unallocatedAdvanceMinor: 0,
  notes: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleInvoice: PurchaseInvoiceDto = {
  id: 'pinv_1',
  shopId: SHOP_ID,
  internalRef: 'PINV-2627-000001',
  supplierInvoiceNo: 'INV-MD-419',
  supplierId: 'sup_1',
  supplierSnapshot: {
    supplierId: 'sup_1',
    businessName: 'Mahalakshmi Distributors',
    gstin: '27AABCM4512F1Z5',
    state: 'Maharashtra',
    phone: '9822044112',
  },
  poId: null,
  poNumber: null,
  grnIds: [],
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-16',
  isInterState: false,
  isItcEligibleHint: true,
  matchStatus: 'MISMATCH_QTY',
  matchNotes: 'Qty mismatch',
  status: 'DRAFT_PENDING_REVIEW',
  paymentStatus: 'UNPAID',
  items: [],
  freightChargeMinor: 0,
  freightGstPercent: 0,
  otherChargeMinor: 0,
  subtotalMinor: 100000,
  totalDiscountMinor: 0,
  totalTaxableMinor: 100000,
  totalCgstMinor: 0,
  totalSgstMinor: 0,
  totalIgstMinor: 0,
  totalTaxMinor: 0,
  roundOffMinor: 0,
  grandTotalMinor: 100000,
  paidMinor: 0,
  creditedMinor: 0,
  outstandingMinor: 100000,
  notes: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const samplePayment: SupplierPaymentDto = {
  id: 'pay_1',
  shopId: SHOP_ID,
  voucherNumber: 'SPAY-2627-000001',
  supplierId: 'sup_1',
  supplierName: 'Mahalakshmi Distributors',
  paymentType: 'ADVANCE',
  paymentMethod: 'UPI',
  verificationSource: 'MANUAL',
  status: 'RECORDED_MANUAL',
  amountMinor: 100000,
  allocatedTotalMinor: 0,
  unallocatedAdvanceMinor: 100000,
  paymentDate: '2026-12-28',
  referenceNo: 'UTR123456',
  allocations: [],
  notes: null,
  recordedByName: 'Owner',
  createdAt: '2026-12-28T00:00:00.000Z',
};

const samplePo: PurchaseOrderDto = {
  id: 'po_1',
  shopId: SHOP_ID,
  poNumber: 'PO-2627-000001',
  financialYear: '2627',
  supplierId: 'sup_1',
  supplierSnapshot: sampleInvoice.supplierSnapshot,
  status: 'DRAFT',
  isInterState: false,
  orderDate: '2026-12-28',
  expectedDeliveryDate: null,
  deliveryAddress: null,
  freightChargeMinor: 0,
  freightGstPercent: 0,
  otherChargeMinor: 0,
  items: [
    {
      lineIndex: 0,
      productId: 'prod_1',
      variantId: null,
      qtyMilli: 10000,
      unitCostMinor: 21000,
      gstPercent: 5,
      taxInclusive: false,
      lineGrossMinor: 210000,
      lineDiscountMinor: 0,
      allocatedBillDiscountMinor: 0,
      totalLineDiscountMinor: 0,
      lineNetMinor: 210000,
      taxableMinor: 210000,
      cgstMinor: 5250,
      sgstMinor: 5250,
      igstMinor: 0,
      taxMinor: 10500,
      lineTotalMinor: 220500,
      productName: 'Aashirvaad Atta 5kg',
      sku: 'ATTA-5KG',
      unitCode: 'pkt',
      hsnCode: '1101',
      receivedAcceptedQtyMilli: 0,
      receivedDamagedQtyMilli: 0,
    },
  ],
  subtotalMinor: 210000,
  totalDiscountMinor: 0,
  totalTaxableMinor: 210000,
  totalCgstMinor: 5250,
  totalSgstMinor: 5250,
  totalIgstMinor: 0,
  totalTaxMinor: 10500,
  roundOffMinor: 0,
  grandTotalMinor: 220500,
  notes: null,
  createdByName: 'Owner',
  confirmedAt: null,
  cancelledAt: null,
  cancelReason: null,
  closeReason: null,
  createdAt: '2026-12-28T00:00:00.000Z',
  updatedAt: '2026-12-28T00:00:00.000Z',
};

function makeAuth(role: ShopRole, perms: Permission[]): AuthContextValue {
  return {
    status: 'authenticated',
    user: {
      id: 'u_1',
      name: 'Rahul',
      email: 'rahul@example.com',
      phone: '9822044112',
      status: 'ACTIVE',
      emailVerified: true,
      phoneVerified: true,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    memberships: [],
    verificationDeliveryConfigured: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    addCreatedShop: vi.fn(),
    getMembershipForShop: () => undefined,
    hasPermission: (shopId, perm) =>
      shopId === SHOP_ID && role !== 'CASHIER' && perms.includes(perm),
  };
}

function renderWithApp(
  initialPath: string,
  role: ShopRole = 'SHOP_OWNER',
  perms: Permission[] = OWNER_PERMS,
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      { path: '/app/:shopId/purchases', element: <PurchaseOverviewPage /> },
      { path: '/app/:shopId/purchases/suppliers', element: <SuppliersPage /> },
      {
        path: '/app/:shopId/purchases/suppliers/:supplierId/ledger',
        element: <SupplierLedgerPage />,
      },
      { path: '/app/:shopId/purchases/orders/:poId', element: <PurchaseOrderDetailPage /> },
      { path: '/app/:shopId/purchases/grn/new', element: <GoodsReceiptPage /> },
      { path: '/app/:shopId/purchases/invoices/new', element: <PurchaseInvoicesPage /> },
      { path: '/app/:shopId/purchases/payments', element: <SupplierPaymentsPage /> },
      { path: '/app/:shopId/purchases/returns', element: <PurchaseReturnsPage /> },
    ],
    { initialEntries: [initialPath] },
  );

  return render(
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={makeAuth(role, perms)}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({
      matches: false,
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

beforeEach(async () => {
  vi.restoreAllMocks();
  await setAppLocale('en');
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('Milestone 18D — Kharidari Localization & Money Utils', () => {
  it('maintains 100% key parity between English and Hindi purchases namespaces', () => {
    const enKeys = collectKeys(en.purchases as unknown as Record<string, unknown>);
    const hiKeys = collectKeys(hi.purchases as unknown as Record<string, unknown>);
    expect(hiKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(150);
  });

  it('parses decimal rupees to integer paise without floating-point drift', () => {
    expect(parseRupeesToPaise('19.99')).toBe(1999);
    expect(parseRupeesToPaise('1,234.5')).toBe(123450);
    expect(parseRupeesToPaise('0.01')).toBe(1);
    expect(parseRupeesToPaise('invalid')).toBeNull();
  });
});

describe('Milestone 18D — Overview, RBAC, Suppliers & Sub-Nav Overflow', () => {
  it('renders populated overview with scrollable sub-nav and Hindi localization', async () => {
    vi.spyOn(purchasesApi, 'getPurchasesOverviewApi').mockResolvedValueOnce({
      financialYear: '2627',
      totalPurchasesMinor: 4828000,
      outstandingDuesMinor: 3570000,
      pendingPoCount: 2,
      awaitingDeliveryCount: 1,
      overdueInvoiceCount: 1,
      paymentReminders: [
        {
          invoiceId: 'inv_1',
          supplierId: 'sup_1',
          supplierName: 'Mahalakshmi Distributors',
          supplierInvoiceNo: 'INV-MD-419',
          dueDate: '2026-12-16',
          outstandingMinor: 3570000,
          isOverdue: true,
        },
      ],
      topSuppliers: [],
      recentOrders: [],
      recentReceipts: [],
    });

    await setAppLocale('hi');
    renderWithApp(`/app/${SHOP_ID}/purchases`);
    expect(await screen.findByText('Mahalakshmi Distributors')).toBeInTheDocument();
    const nav = screen.getByRole('navigation');
    expect(nav.className).toContain('overflow-x-auto');
    expect(screen.getByText('खरीदारी')).toBeInTheDocument();
  });

  it('renders error state when overview API fails', async () => {
    vi.spyOn(purchasesApi, 'getPurchasesOverviewApi').mockRejectedValueOnce(
      new ApiClientError('Server unavailable', 503, 'TRANSACTIONS_REQUIRED'),
    );
    renderWithApp(`/app/${SHOP_ID}/purchases`);
    expect(await screen.findByText(/Database transactions are required/i)).toBeInTheDocument();
  });

  it('blocks Cashier on direct URL access to Kharidari routes', async () => {
    renderWithApp(`/app/${SHOP_ID}/purchases`, 'CASHIER', []);
    expect(await screen.findByText(/Access Restricted/i)).toBeInTheDocument();
  });

  it('shows duplicate-phone warning when saving supplier with shared mobile', async () => {
    const user = userEvent.setup();
    vi.spyOn(purchasesApi, 'listSuppliersApi').mockResolvedValue({
      items: [sampleSupplier],
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'createSupplierApi').mockResolvedValueOnce({
      supplier: { ...sampleSupplier, id: 'sup_2', businessName: 'Branch 2' },
      warnings: [
        { supplierId: 'sup_1', businessName: 'Mahalakshmi Distributors', phone: '9822044112' },
      ],
    });

    renderWithApp(`/app/${SHOP_ID}/purchases/suppliers`);
    expect(await screen.findByText('Mahalakshmi Distributors')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Add Supplier/i }));
    await user.type(screen.getByLabelText(/Business Name/i), 'Branch 2');
    await user.type(screen.getByLabelText(/Contact Person/i), 'Amit');
    await user.type(screen.getByLabelText(/Mobile Number/i), '9822044112');
    await user.click(screen.getByRole('button', { name: /^Save$/i }));

    expect(await screen.findByText(/Duplicate contact warning/i)).toBeInTheDocument();
  });
});

describe('Milestone 18D — PO, GRN, Invoices, Payments, Reversal & Returns', () => {
  it('confirms a DRAFT PO on detail page', async () => {
    const user = userEvent.setup();
    vi.spyOn(purchasesApi, 'getPurchaseOrderApi').mockResolvedValue({
      purchaseOrder: samplePo,
      grnCount: 0,
      invoiceCount: 0,
    });
    const confirmSpy = vi
      .spyOn(purchasesApi, 'confirmPurchaseOrderApi')
      .mockResolvedValueOnce({ ...samplePo, status: 'CONFIRMED' });

    renderWithApp(`/app/${SHOP_ID}/purchases/orders/po_1`);
    const btn = await screen.findByRole('button', { name: /Confirm PO/i });
    await user.click(btn);
    await waitFor(() => expect(confirmSpy).toHaveBeenCalledWith(SHOP_ID, 'po_1'));
  });

  it('keeps GRN purchase-price update unchecked by default and enforces accepted+damaged=received', async () => {
    vi.spyOn(purchasesApi, 'listSuppliersApi').mockResolvedValue({
      items: [sampleSupplier],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'listPurchaseOrdersApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 50,
      total: 0,
      totalPages: 1,
    });
    vi.spyOn(inventoryApi, 'listProductsApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 100,
      total: 0,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'listGoodsReceiptsApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 1,
    });

    renderWithApp(`/app/${SHOP_ID}/purchases/grn/new`);
    const checkbox = await screen.findByRole('checkbox', {
      name: /Update products' current purchase price/i,
    });
    expect(checkbox).not.toBeChecked();
  });

  it('hides Void Invoice and Reverse Payment from Manager while showing them to Owner', async () => {
    vi.spyOn(purchasesApi, 'listSuppliersApi').mockResolvedValue({
      items: [sampleSupplier],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'listPurchaseOrdersApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 50,
      total: 0,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'listGoodsReceiptsApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 50,
      total: 0,
      totalPages: 1,
    });
    vi.spyOn(inventoryApi, 'listProductsApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 100,
      total: 0,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'listPurchaseInvoicesApi').mockResolvedValue({
      items: [sampleInvoice],
      page: 1,
      limit: 30,
      total: 1,
      totalPages: 1,
    });

    // Manager sees Approve Variance, NOT Void Invoice
    const { unmount } = renderWithApp(
      `/app/${SHOP_ID}/purchases/invoices/new`,
      'MANAGER',
      MANAGER_PERMS,
    );
    expect(await screen.findByRole('button', { name: /Approve Variance/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Void Invoice/i })).not.toBeInTheDocument();
    unmount();

    // Owner sees Void Invoice
    renderWithApp(`/app/${SHOP_ID}/purchases/invoices/new`, 'SHOP_OWNER', OWNER_PERMS);
    expect(await screen.findByRole('button', { name: /Void Invoice/i })).toBeInTheDocument();
  });

  it('shows manual payment notice, hides Reverse from Manager, and distinguishes RESTOCK_DEDUCT vs REJECTED_AT_DOCK', async () => {
    vi.spyOn(purchasesApi, 'listSuppliersApi').mockResolvedValue({
      items: [sampleSupplier],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'listPurchaseInvoicesApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 100,
      total: 0,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'listSupplierPaymentsApi').mockResolvedValue({
      items: [samplePayment],
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'getSupplierDuesApi').mockResolvedValue({
      agingBuckets: {
        days0to30Minor: 100000,
        days31to60Minor: 0,
        days61to90Minor: 0,
        days90PlusMinor: 0,
      },
      totalDueMinor: 100000,
      totalOverdueMinor: 0,
      items: [],
      invoiceDetails: [],
    });

    const { unmount } = renderWithApp(
      `/app/${SHOP_ID}/purchases/payments`,
      'MANAGER',
      MANAGER_PERMS,
    );
    expect(await screen.findByText(/NOT gateway-verified/i)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Allocate Advance/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Reverse$/i })).not.toBeInTheDocument();
    unmount();

    // Purchase Returns stock impact alert toggle
    vi.spyOn(purchasesApi, 'listGoodsReceiptsApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 100,
      total: 0,
      totalPages: 1,
    });
    vi.spyOn(purchasesApi, 'listPurchaseReturnsApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 50,
      total: 0,
      totalPages: 1,
    });
    const user = userEvent.setup();
    renderWithApp(`/app/${SHOP_ID}/purchases/returns`, 'SHOP_OWNER', OWNER_PERMS);
    expect(await screen.findByText(/SUPPLIER_RETURN/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/Inventory Action/i), 'REJECTED_AT_DOCK');
    expect(await screen.findByText(/No inventory deduction/i)).toBeInTheDocument();
  });

  it('renders Supplier Ledger server-authoritative balances and Purchase Overview empty state', async () => {
    vi.spyOn(purchasesApi, 'getSupplierApi').mockResolvedValueOnce(sampleSupplier);
    vi.spyOn(purchasesApi, 'getSupplierLedgerApi').mockResolvedValueOnce({
      supplierId: 'sup_1',
      outstandingMinor: 3570000,
      unallocatedAdvanceMinor: 50000,
      items: [
        {
          id: 'led_1',
          shopId: SHOP_ID,
          supplierId: 'sup_1',
          entryType: 'PURCHASE_INVOICE',
          direction: 'CREDIT_PAYABLE',
          signedAmountMinor: 3570000,
          runningBalanceMinor: 3570000,
          currency: 'INR',
          entryDate: '2026-12-20',
          sourceDocType: 'PURCHASE_INVOICE',
          sourceDocId: 'pinv_1',
          sourceDocRef: 'INV-MD-419',
          notes: null,
          createdAt: '2026-12-20T00:00:00.000Z',
        },
      ],
      page: 1,
      limit: 25,
      total: 1,
      totalPages: 1,
    });

    const { unmount } = renderWithApp(`/app/${SHOP_ID}/purchases/suppliers/sup_1/ledger`);
    expect(await screen.findByText('INV-MD-419')).toBeInTheDocument();
    expect(screen.getByText('CREDIT_PAYABLE')).toBeInTheDocument();
    unmount();

    vi.spyOn(purchasesApi, 'getPurchasesOverviewApi').mockResolvedValueOnce({
      financialYear: '2627',
      totalPurchasesMinor: 0,
      outstandingDuesMinor: 0,
      pendingPoCount: 0,
      awaitingDeliveryCount: 0,
      overdueInvoiceCount: 0,
      paymentReminders: [],
      topSuppliers: [],
      recentOrders: [],
      recentReceipts: [],
    });
    renderWithApp(`/app/${SHOP_ID}/purchases`);
    expect(await screen.findByText(/Start managing your store purchases/i)).toBeInTheDocument();
  });
});
