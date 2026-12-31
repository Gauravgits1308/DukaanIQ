import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DashboardCashierResponse,
  DashboardFullResponse,
  Permission,
  ShopRole,
} from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as dashboardApi from '../src/features/dashboard/api/dashboardApi';
import { SalesTrendChart } from '../src/features/dashboard/components/SalesTrendChart';
import { CashierDashboardPage } from '../src/features/dashboard/pages/CashierDashboardPage';
import { OwnerDashboardPage } from '../src/features/dashboard/pages/OwnerDashboardPage';
import {
  formatNullablePercent,
  validateCustomDateRange,
} from '../src/features/dashboard/utils/dashboardFormatters';
import { setAppLocale } from '../src/i18n';
import { ApiClientError } from '../src/lib/apiClient';
import { ThemeContext } from '../src/theme/themeContext';

// Recharts ResponsiveContainer needs a stable mock box in jsdom.
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

const SHOP_ID = 'shop_22e_1';
const fullSample: DashboardFullResponse = {
  shopId: SHOP_ID,
  accessTier: 'FULL',
  preset: 'last7',
  period: {
    fromDate: '2026-12-25',
    toDate: '2026-12-31',
    timezone: 'Asia/Kolkata',
    startInclusiveIso: '2026-12-24T18:30:00.000Z',
    endExclusiveIso: '2026-12-31T18:30:00.000Z',
  },
  generatedAt: '2026-12-31T04:30:00.000Z',
  sales: {
    grossSalesMinor: 236000,
    returnedSalesMinor: 11800,
    netSalesMinor: 224200,
    grandTotalSalesMinor: 236000,
    roundOffMinor: 0,
    completedSalesCount: 12,
    voidedSalesCount: 1,
    averageTransactionMinor: 19667,
    collectedMinor: 180000,
    cashMinor: 100000,
    upiMinor: 80000,
    cardMinor: 0,
    creditMinor: 56000,
    pendingMinor: 15000,
    refundPayoutsMinor: 5000,
    khataAdjustmentsMinor: 6800,
    customerAdvancesMinor: 0,
    previousPeriod: {
      fromDate: '2026-12-18',
      toDate: '2026-12-24',
      timezone: 'Asia/Kolkata',
      startInclusiveIso: '2026-12-17T18:30:00.000Z',
      endExclusiveIso: '2026-12-24T18:30:00.000Z',
    },
    previousPeriodComparison: {
      grossSalesMinor: {
        current: 236000,
        previous: 118000,
        absoluteDiff: 118000,
        percentDiff: 100,
      },
      netSalesMinor: { current: 224200, previous: 0, absoluteDiff: 224200, percentDiff: null },
      completedSalesCount: { current: 12, previous: 8, absoluteDiff: 4, percentDiff: 50 },
      collectedMinor: { current: 180000, previous: 100000, absoluteDiff: 80000, percentDiff: 80 },
      creditMinor: { current: 56000, previous: 18000, absoluteDiff: 38000, percentDiff: 211.11 },
    },
    dailyTrend: [
      {
        date: '2026-12-30',
        grossSalesMinor: 118000,
        returnedSalesMinor: 0,
        netSalesMinor: 118000,
        completedSalesCount: 6,
      },
      {
        date: '2026-12-31',
        grossSalesMinor: 118000,
        returnedSalesMinor: 11800,
        netSalesMinor: 106200,
        completedSalesCount: 6,
      },
    ],
  },
  profitability: {
    costBasis: 'SALE_TIME_PURCHASE_PRICE_SNAPSHOT',
    revenueBasis: 'TAX_EXCLUSIVE',
    taxableSalesMinor: 200000,
    returnedTaxableMinor: 10000,
    netTaxableRevenueMinor: 190000,
    knownNetTaxableRevenueMinor: 150000,
    netKnownCogsMinor: 110000,
    knownGrossProfitMinor: 40000,
    knownGrossMarginBps: 2667,
    knownGrossMarginPercent: 26.67,
    costCoverageBps: 8000,
    costCoveragePercent: 80,
    revenueCostCoveragePercent: 78.95,
    unknownCostSalesMinor: 47200,
    unknownCostLineCount: 2,
    totalEligibleSaleLineCount: 10,
    hasUnknownCosts: true,
  },
  inventory: {
    totalActiveProducts: 45,
    totalStockUnits: 320,
    lowStockCount: 3,
    outOfStockCount: 1,
    valuationLabel: 'Current Product Purchase-Price Valuation',
    totalCostValueMinor: 5400000,
    totalRetailValueMinor: 6850000,
    categoryDistribution: [],
    lowStockPreview: [
      {
        productId: 'prod_1',
        name: 'Tata Salt 1kg',
        sku: 'SALT-1',
        currentStock: 2,
        minStockThreshold: 5,
        status: 'LOW_STOCK',
      },
    ],
  },
  expiryHints: {
    label: 'Recorded GRN expiry hints (not verified shelf-stock expiry)',
    leadDays: 30,
    expiredHintCount: 1,
    expiringSoonHintCount: 2,
    hints: [
      {
        grnId: 'grn_1',
        grnNumber: 'GRN-2627-001',
        productId: 'prod_1',
        productName: 'Milk Pack',
        sku: 'MILK-1',
        batchNo: 'B-10',
        expiryDate: '2026-12-28',
        receivedDate: '2026-12-01',
        acceptedQtyMilli: 5000,
        isExpired: true,
      },
    ],
  },
  purchases: {
    financialYear: '2627',
    fyTotalPurchasesMinor: 9200000,
    periodPurchasesMinor: 450000,
    periodInvoiceCount: 3,
    outstandingDuesMinor: 120000,
    pendingPoCount: 2,
    awaitingDeliveryCount: 1,
    overdueInvoiceCount: 4,
    topSuppliers: [
      {
        supplierId: 'sup_1',
        businessName: 'Bharat Wholesale',
        totalPurchasesMinor: 4500000,
      },
    ],
    dailyTrend: [
      {
        date: '2026-12-30',
        totalPurchasesMinor: 450000,
        invoiceCount: 3,
      },
    ],
  },
  customers: {
    totalCustomers: 28,
    activeCustomers: 25,
    creditEnabledCustomers: 12,
    newCustomersInPeriod: 4,
    grossOutstandingReceivablesMinor: 250000,
    overdueReceivablesMinor: 90000,
    customersWithDuesCount: 7,
    customersWithOverdueCount: 2,
    totalUnallocatedAdvanceMinor: 35000,
    agingBuckets: {
      currentMinor: 160000,
      days1to30Minor: 40000,
      days31to60Minor: 30000,
      days61to90Minor: 20000,
      days90PlusMinor: 0,
    },
    insightsPreview: [
      {
        type: 'SIGNIFICANT_OVERDUE_BALANCE',
        severity: 'CRITICAL',
        customerId: 'cust_1',
        customerName: 'Ramesh Patel',
        amountMinor: 90000,
        summary: 'Overdue by 35 days',
      },
    ],
  },
  staff: {
    hasUnattributedActivity: false,
    activeActorsCount: 2,
    topActorsPreview: [
      {
        userId: 'usr_cash',
        displayName: 'Asha Verma',
        role: 'CASHIER',
        completedSalesCount: 8,
        grossSalesMinor: 150000,
        collectedMinor: 120000,
        creditMinor: 30000,
        isUnattributed: false,
      },
    ],
  },
  alerts: [
    { code: 'OUT_OF_STOCK', severity: 'CRITICAL', title: 'Out-of-stock active products', count: 1 },
    { code: 'LOW_STOCK', severity: 'WARNING', title: 'Low-stock active products', count: 3 },
    {
      code: 'OVERDUE_SUPPLIER_INVOICES',
      severity: 'WARNING',
      title: 'Overdue supplier invoices',
      count: 4,
    },
    {
      code: 'OVERDUE_RECEIVABLES',
      severity: 'CRITICAL',
      title: 'Overdue customer Khata receivables',
      count: 2,
      amountMinor: 90000,
    },
  ],
};

const emptyFullSample: DashboardFullResponse = {
  ...fullSample,
  sales: {
    ...fullSample.sales,
    grossSalesMinor: 0,
    returnedSalesMinor: 0,
    netSalesMinor: 0,
    grandTotalSalesMinor: 0,
    completedSalesCount: 0,
    averageTransactionMinor: null,
    collectedMinor: 0,
    creditMinor: 0,
    pendingMinor: 0,
    dailyTrend: [],
  },
  profitability: {
    ...fullSample.profitability,
    taxableSalesMinor: 0,
    returnedTaxableMinor: 0,
    netTaxableRevenueMinor: 0,
    knownNetTaxableRevenueMinor: 0,
    netKnownCogsMinor: 0,
    knownGrossProfitMinor: 0,
    knownGrossMarginPercent: null,
    costCoveragePercent: null,
    hasUnknownCosts: false,
    unknownCostLineCount: 0,
    totalEligibleSaleLineCount: 0,
  },
  inventory: {
    ...fullSample.inventory,
    totalActiveProducts: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    totalCostValueMinor: 0,
    totalRetailValueMinor: 0,
    lowStockPreview: [],
  },
  purchases: {
    ...fullSample.purchases,
    fyTotalPurchasesMinor: 0,
    periodPurchasesMinor: 0,
    periodInvoiceCount: 0,
    outstandingDuesMinor: 0,
    overdueInvoiceCount: 0,
    topSuppliers: [],
    dailyTrend: [],
  },
  customers: {
    ...fullSample.customers,
    totalCustomers: 0,
    activeCustomers: 0,
    newCustomersInPeriod: 0,
    grossOutstandingReceivablesMinor: 0,
    overdueReceivablesMinor: 0,
    insightsPreview: [],
  },
  alerts: [],
};

const cashierSample: DashboardCashierResponse = {
  shopId: SHOP_ID,
  accessTier: 'CASHIER_LIMITED',
  preset: 'last7',
  period: fullSample.period,
  generatedAt: '2026-12-31T04:30:00.000Z',
  ownSales: {
    completedSalesCount: 5,
    grossSalesMinor: 85000,
    collectedMinor: 70000,
    creditMinor: 15000,
    pendingMinor: 5000,
  },
  inventoryStatus: {
    totalActiveProducts: 45,
    lowStockCount: 3,
    outOfStockCount: 1,
  },
  alerts: [
    { code: 'OUT_OF_STOCK', severity: 'CRITICAL', title: 'Out-of-stock active products', count: 1 },
    { code: 'LOW_STOCK', severity: 'WARNING', title: 'Low-stock active products', count: 3 },
  ],
};

function makeAuth(role: ShopRole): AuthContextValue {
  const perms: Permission[] =
    role === 'CASHIER'
      ? ['dashboard.read', 'pos.read', 'pos.sell']
      : ['dashboard.read', 'reports.read'];
  const membership = {
    membershipId: 'mem_1',
    shopId: SHOP_ID,
    role,
    status: 'ACTIVE' as const,
    permissions: perms,
    shop: {
      id: SHOP_ID,
      name: 'Gupta Kirana Store',
      slug: 'gupta-kirana',
      ownerUserId: 'usr_1',
      shopType: 'KIRANA_GENERAL' as const,
      businessCategory: 'GROCERIES_STAPLES' as const,
      contactPhone: '9876543210',
      contactEmail: null,
      address: '12 Main Market',
      city: 'Pune',
      state: 'Maharashtra' as const,
      pincode: '411038',
      gstin: null,
      billingPreference: 'THERMAL_WHATSAPP' as const,
      taxConfig: 'GST_REGULAR' as const,
      currency: 'INR' as const,
      openingHours: '07:00 AM - 10:00 PM',
      weeklySchedule: 'Open all 7 days',
      onboardingStatus: 'COMPLETED' as const,
      status: 'ACTIVE' as const,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  };
  return {
    status: 'authenticated',
    user: {
      id: 'usr_1',
      name: 'Rajesh',
      email: 'owner@dukaaniq.in',
      phone: '9876543210',
      accountStatus: 'ACTIVE',
      emailVerified: true,
      phoneVerified: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    memberships: [membership],
    verificationDeliveryConfigured: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn().mockResolvedValue('tok'),
    addCreatedShop: vi.fn(),
    getMembershipForShop: (sid) => (sid === SHOP_ID ? membership : undefined),
    hasPermission: (sid, perm) => sid === SHOP_ID && perms.includes(perm),
  };
}

function renderDashboard(path: string, role: ShopRole) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  return render(
    <ThemeContext.Provider value={{ mode: 'light', resolvedTheme: 'light', setMode: vi.fn() }}>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={makeAuth(role)}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/app/:shopId/dashboard" element={<OwnerDashboardPage />} />
              <Route path="/staff/:shopId/dashboard" element={<CashierDashboardPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>
    </ThemeContext.Provider>,
  );
}

describe('Phase 22E — Real BI Dashboard Frontend', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await setAppLocale('en');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('generates shop-scoped query keys and validates custom date range rules', () => {
    expect(dashboardApi.dashboardQueryKeys.detail('shop_a', { preset: 'last7' })).not.toEqual(
      dashboardApi.dashboardQueryKeys.detail('shop_b', { preset: 'last7' }),
    );
    expect(validateCustomDateRange('', '2026-12-31')).toBe('missing');
    expect(validateCustomDateRange('2026-02-30', '2026-12-31')).toBe('invalid');
    expect(validateCustomDateRange('2026-12-31', '2026-12-01')).toBe('order');
    expect(validateCustomDateRange('2025-01-01', '2026-12-31')).toBe('maxRange');
    expect(validateCustomDateRange('2026-12-01', '2026-12-31')).toBeNull();
    expect(formatNullablePercent(null, 'en')).toBe('—');
  });

  it('renders FULL Owner dashboard with real data, unknown-cost warning, honest valuation & GRN expiry labels, and no demo text', async () => {
    const spy = vi.spyOn(dashboardApi, 'getDashboardApi').mockResolvedValue(fullSample);
    renderDashboard(`/app/${SHOP_ID}/dashboard`, 'SHOP_OWNER');

    expect(await screen.findByText('Sales Overview')).toBeInTheDocument();
    expect(screen.getByText('Gupta Kirana Store')).toBeInTheDocument();
    expect(screen.getByText('Incomplete cost coverage')).toBeInTheDocument();
    expect(screen.getByText('Current Product Purchase-Price Valuation')).toBeInTheDocument();
    expect(
      screen.getByText('Recorded GRN expiry hints (not verified shelf-stock expiry)'),
    ).toBeInTheDocument();
    expect(screen.getByText('Bharat Wholesale')).toBeInTheDocument();
    expect(screen.getByText('Ramesh Patel')).toBeInTheDocument();
    expect(screen.getByText('Asha Verma')).toBeInTheDocument();
    expect(screen.getByText(/No prior-period baseline/)).toBeInTheDocument();
    expect(screen.queryByText(/Demo Data/i)).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith(SHOP_ID, { preset: 'last7' });

    // Switching preset triggers a new API request
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(SHOP_ID, { preset: 'today' });
    });

    // Hindi localization check
    await setAppLocale('hi');
    expect(await screen.findByText('बिक्री अवलोकन')).toBeInTheDocument();
    expect(screen.getByText('अधूरा लागत कवरेज')).toBeInTheDocument();
  });

  it('validates custom date inputs before issuing requests and renders empty shop state', async () => {
    const spy = vi.spyOn(dashboardApi, 'getDashboardApi').mockResolvedValue(emptyFullSample);
    renderDashboard(`/app/${SHOP_ID}/dashboard`, 'SHOP_OWNER');

    expect(await screen.findByText('Your shop dashboard is ready')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Add Products/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Create First Bill/i })).toBeInTheDocument();

    // Open Custom range, enter invalid reversed dates -> blocks request and displays validation alert
    await userEvent.click(screen.getByRole('button', { name: 'Custom' }));
    const fromInput = screen.getByLabelText('From date');
    const toInput = screen.getByLabelText('To date');
    await userEvent.clear(fromInput);
    await userEvent.type(fromInput, '2026-12-20');
    await userEvent.clear(toInput);
    await userEvent.type(toInput, '2026-12-10');
    await userEvent.click(screen.getByRole('button', { name: 'Apply range' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Start date cannot be later than end date.',
    );
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('renders CASHIER_LIMITED dashboard with zero restricted sections and withholds unexpected FULL payload', async () => {
    const spy = vi.spyOn(dashboardApi, 'getDashboardApi').mockResolvedValue(cashierSample);
    renderDashboard(`/staff/${SHOP_ID}/dashboard`, 'CASHIER');

    expect(await screen.findByText('My Completed Bills')).toBeInTheDocument();
    expect(screen.getByText('Fatafat Bill')).toBeInTheDocument();
    expect(screen.queryByText(/Profitability & COGS/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Purchases & Supplier Dues/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Customers & Khata/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Team Activity/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/GRN expiry hints/i)).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(1);

    cleanup();

    // Safety guard: if Cashier ever receives unexpected FULL payload, withhold sensitive fields!
    spy.mockResolvedValue(fullSample);
    renderDashboard(`/staff/${SHOP_ID}/dashboard`, 'CASHIER');
    expect(await screen.findByText(/unexpected response tier for your role/i)).toBeInTheDocument();
    expect(screen.queryByText('Bharat Wholesale')).not.toBeInTheDocument();
    expect(screen.queryByText('Ramesh Patel')).not.toBeInTheDocument();
    expect(screen.queryByText(/Known Gross Profit/i)).not.toBeInTheDocument();
  });

  it('handles API error retry, 403 forbidden without retry button, and 401 unauthorized cleanly', async () => {
    const spy = vi
      .spyOn(dashboardApi, 'getDashboardApi')
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockResolvedValueOnce(fullSample);

    renderDashboard(`/app/${SHOP_ID}/dashboard`, 'SHOP_OWNER');
    expect(await screen.findByText('Temporary outage')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Sales Overview')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(4);

    cleanup();

    spy.mockRejectedValueOnce(new ApiClientError('Denied', 403, 'INSUFFICIENT_PERMISSION'));
    renderDashboard(`/app/${SHOP_ID}/dashboard`, 'SHOP_OWNER');
    expect(
      await screen.findByText('You do not have permission to view this shop dashboard.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();

    cleanup();

    spy.mockRejectedValueOnce(new ApiClientError('Expired', 401, 'UNAUTHENTICATED'));
    renderDashboard(`/app/${SHOP_ID}/dashboard`, 'SHOP_OWNER');
    expect(
      await screen.findByText('Your session has expired. Please sign in again.'),
    ).toBeInTheDocument();
  });

  it('renders honest empty state for zero-activity trend series and accepts return-only negative netSalesMinor days', () => {
    render(
      <SalesTrendChart
        data={[
          {
            date: '2026-12-30',
            grossSalesMinor: 0,
            returnedSalesMinor: 0,
            netSalesMinor: 0,
            completedSalesCount: 0,
          },
          {
            date: '2026-12-31',
            grossSalesMinor: 0,
            returnedSalesMinor: 0,
            netSalesMinor: 0,
            completedSalesCount: 0,
          },
        ]}
      />,
    );
    expect(screen.getByText('No sales recorded in the selected date range.')).toBeInTheDocument();

    cleanup();

    render(
      <SalesTrendChart
        data={[
          {
            date: '2026-12-30',
            grossSalesMinor: 0,
            returnedSalesMinor: 11800,
            netSalesMinor: -11800,
            completedSalesCount: 0,
          },
          {
            date: '2026-12-31',
            grossSalesMinor: 23600,
            returnedSalesMinor: 0,
            netSalesMinor: 23600,
            completedSalesCount: 1,
          },
        ]}
      />,
    );
    expect(
      screen.queryByText('No sales recorded in the selected date range.'),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Daily Sales Trend')).toBeInTheDocument();
  });

  it('never leaks previous shop dashboard data while switching shops or on mismatched shopId payload', async () => {
    let resolveShopB!: (value: DashboardFullResponse) => void;
    const shopBPromise = new Promise<DashboardFullResponse>((resolve) => {
      resolveShopB = resolve;
    });
    const spy = vi.spyOn(dashboardApi, 'getDashboardApi').mockImplementation((sid) => {
      if (sid === SHOP_ID) return Promise.resolve(fullSample);
      return shopBPromise;
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, retryDelay: 0 } },
    });
    const shopBId = 'shop_22e_2';
    const membershipA = makeAuth('SHOP_OWNER').memberships[0]!;
    const membershipB = {
      ...membershipA,
      membershipId: 'mem_2',
      shopId: shopBId,
      shop: { ...membershipA.shop, id: shopBId, name: 'Shop Two Mart' },
    };
    const authValue: AuthContextValue = {
      ...makeAuth('SHOP_OWNER'),
      memberships: [membershipA, membershipB],
      getMembershipForShop: (sid) =>
        sid === SHOP_ID ? membershipA : sid === shopBId ? membershipB : undefined,
      hasPermission: (sid, perm) =>
        (sid === SHOP_ID || sid === shopBId) && membershipA.permissions.includes(perm),
    };

    const { rerender } = render(
      <ThemeContext.Provider value={{ mode: 'light', resolvedTheme: 'light', setMode: vi.fn() }}>
        <QueryClientProvider client={queryClient}>
          <AuthContext.Provider value={authValue}>
            <MemoryRouter initialEntries={[`/app/${SHOP_ID}/dashboard`]}>
              <Routes>
                <Route path="/app/:shopId/dashboard" element={<OwnerDashboardPage />} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </QueryClientProvider>
      </ThemeContext.Provider>,
    );

    expect(await screen.findByText('Bharat Wholesale')).toBeInTheDocument();

    // Switch router to Shop B while Shop B fetch is still pending — Shop A data MUST disappear!
    rerender(
      <ThemeContext.Provider value={{ mode: 'light', resolvedTheme: 'light', setMode: vi.fn() }}>
        <QueryClientProvider client={queryClient}>
          <AuthContext.Provider value={authValue}>
            <MemoryRouter key="shop-b" initialEntries={[`/app/${shopBId}/dashboard`]}>
              <Routes>
                <Route path="/app/:shopId/dashboard" element={<OwnerDashboardPage />} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </QueryClientProvider>
      </ThemeContext.Provider>,
    );

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(shopBId, { preset: 'last7' });
    });
    expect(screen.queryByText('Bharat Wholesale')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');

    // If a corrupt/spoofed response returns Shop A's shopId for Shop B, show safe malformed error
    resolveShopB({ ...fullSample, shopId: SHOP_ID });
    expect(
      await screen.findByText('Received unexpected data from the dashboard service. Please retry.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Bharat Wholesale')).not.toBeInTheDocument();
  });
});
