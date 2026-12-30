import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CustomerAgingReportResponse,
  CustomerDto,
  CustomerInsightsResponse,
  CustomerOverviewReportResponse,
  CustomerReminderDraftResponse,
  CustomerReminderHistoryItemDto,
  CustomerStatementViewResponse,
  EligibleReminderCustomerDto,
  Permission,
  ShopRole,
} from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as customersApi from '../src/features/customers/api/customersApi';
import { CustomerInsightsPage } from '../src/features/customers/pages/CustomerInsightsPage';
import { CustomerRemindersPage } from '../src/features/customers/pages/CustomerRemindersPage';
import { CustomerStatementPage } from '../src/features/customers/pages/CustomerStatementPage';
import { KhataOverviewPage } from '../src/features/customers/pages/KhataOverviewPage';
import { ReceivableAgingPage } from '../src/features/customers/pages/ReceivableAgingPage';
import { setAppLocale } from '../src/i18n';
import * as money from '../src/lib/money';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const SHOP_A = 'shop_rep_a';

const OWNER_PERMS: Permission[] = [
  'customers.read',
  'customers.ledger.read',
  'customers.statements.export',
  'customers.payments.collect',
  'customers.udhaar.manual',
];
const MANAGER_PERMS: Permission[] = [...OWNER_PERMS];
const CASHIER_PERMS: Permission[] = ['customers.read', 'customers.payments.collect'];

const sampleCustomer: CustomerDto = {
  id: 'cust_r1',
  shopId: SHOP_A,
  customerCode: 'CUST-0201',
  name: 'Anita Joshi',
  phone: '9822012345',
  alternatePhone: null,
  email: null,
  address: {
    houseOrShop: null,
    street: null,
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
  },
  gstin: null,
  segment: 'REGULAR',
  tags: [],
  preferredChannel: 'WHATSAPP',
  notes: null,
  creditEnabled: true,
  creditLimitMinor: 500000,
  creditPeriodDays: 15,
  openingBalanceMinor: 0,
  openingBalanceDirection: null,
  openingBalanceReason: null,
  status: 'ACTIVE',
  grossOutstandingMinor: 350000,
  unallocatedAdvanceMinor: 50000,
  netBalanceMinor: 300000,
  availableCreditMinor: 150000,
  isOverdue: true,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
};

const sampleOverview: CustomerOverviewReportResponse = {
  asOfDate: '2026-12-30',
  totalCustomers: 42,
  activeCustomers: 38,
  onHoldCustomers: 2,
  archivedCustomers: 2,
  customersWithDuesCount: 12,
  customersWithOverdueCount: 4,
  totalGrossOutstandingMinor: 1250050,
  totalOverdueMinor: 450025,
  totalNotDueMinor: 800025,
  totalOpenReceivablesCount: 18,
  buckets: {
    notDueMinor: 800025,
    notDueCount: 10,
    days1To30Minor: 250000,
    days1To30Count: 4,
    days31To60Minor: 150025,
    days31To60Count: 2,
    days61To90Minor: 50000,
    days61To90Count: 2,
    days90PlusMinor: 0,
    days90PlusCount: 0,
  },
  totalUnallocatedAdvanceMinor: 150000,
  customersWithAdvancesCount: 3,
  creditEnabledCustomersCount: 20,
  customersExceedingCreditLimitCount: 1,
  customersBlockedDueToOverdueCount: 4,
};

const sampleAging: CustomerAgingReportResponse = {
  asOfDate: '2026-12-30',
  totals: sampleOverview.buckets,
  totalGrossOutstandingMinor: 1250050,
  totalOverdueMinor: 450025,
  totalNotDueMinor: 800025,
  totalOpenReceivablesCount: 18,
  items: [
    {
      customerId: 'cust_r1',
      customerCode: 'CUST-0201',
      customerName: 'Anita Joshi',
      phone: '9822012345',
      status: 'ACTIVE',
      totalOutstandingMinor: 350000,
      overdueOutstandingMinor: 200000,
      unallocatedAdvanceMinor: 50000,
      buckets: sampleOverview.buckets,
      oldestDueDate: '2026-11-20',
      oldestOverdueDueDate: '2026-11-20',
      maxDaysPastDue: 40,
      openReceivablesCount: 2,
      overdueReceivablesCount: 1,
    },
  ],
  page: 1,
  limit: 20,
  total: 1,
  totalPages: 1,
};

const sampleInsights: CustomerInsightsResponse = {
  asOfDate: '2026-12-30',
  thresholds: {
    significantOverdueDaysWarning: 31,
    significantOverdueDaysCritical: 61,
    creditLimitApproachingBps: 8000,
    highOutstandingMinor: 500000,
    multipleOverdueCount: 2,
    highOverdueRatioBps: 6000,
  },
  total: 1,
  items: [
    {
      type: 'SIGNIFICANT_OVERDUE_BALANCE',
      severity: 'WARNING',
      customerId: 'cust_r1',
      customerCode: 'CUST-0201',
      customerName: 'Anita Joshi',
      title: 'Overdue balance for 40 days',
      explanation: '₹2,000.00 past due date.',
      amountMinor: 200000,
      metrics: { maxDaysPastDue: 40 },
      suggestedAction: 'Send a polite payment reminder.',
    },
  ],
};

const sampleStatement: CustomerStatementViewResponse = {
  shop: {
    id: SHOP_A,
    name: 'Sharma General Store',
    gstin: '27AABCU9603R1ZM',
    phone: '9822000000',
    city: 'Pune',
    state: 'Maharashtra',
  },
  customer: sampleCustomer,
  fromDate: '2026-12-01',
  toDate: '2026-12-30',
  openingBalanceMinor: 100000,
  periodDebitMinor: 250050,
  periodCreditMinor: 50000,
  closingBalanceMinor: 300050,
  totalTransactionCount: 2,
  truncated: true,
  entries: [
    {
      id: 'st_1',
      shopId: SHOP_A,
      customerId: 'cust_r1',
      entryType: 'CREDIT_SALE',
      direction: 'DEBIT_RECEIVABLE',
      signedAmountMinor: 250050,
      runningBalanceMinor: 350050,
      currency: 'INR',
      entryDate: '2026-12-05',
      sourceDocType: 'SALE',
      sourceDocId: 'sale_1',
      sourceDocRef: 'INV-2627-0001',
      notes: null,
      createdByName: 'Owner',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
  ],
  currentGrossOutstandingMinor: 350000,
  currentUnallocatedAdvanceMinor: 50000,
  currentNetBalanceMinor: 300000,
  reconciliation: {
    reconciled: true,
    ledgerBalanceMinor: 300000,
    grossOutstandingMinor: 350000,
    unallocatedAdvanceMinor: 50000,
    subledgerBalanceMinor: 300000,
    discrepancyMinor: 0,
  },
  generatedAt: '2026-12-30T09:00:00.000Z',
};

const sampleEligibleReminder: EligibleReminderCustomerDto = {
  customerId: 'cust_r1',
  customerCode: 'CUST-0201',
  customerName: 'Anita Joshi',
  phone: '9822012345',
  normalizedDestinationPhone: '919822012345',
  category: 'OVERDUE_PAYMENT',
  eligibleOutstandingMinor: 200000,
  unallocatedAdvanceMinor: 50000,
  receivablesCount: 1,
  receivables: [
    {
      receivableId: 'rec_r1',
      receivableNumber: 'REC-2627-0001',
      dueDate: '2026-11-20',
      outstandingMinor: 200000,
    },
  ],
  earliestDueDate: '2026-11-20',
  maxDaysPastDue: 40,
  explanation: '1 overdue bill past dueDate.',
};

const sampleHistoryItem: CustomerReminderHistoryItemDto = {
  id: 'rem_1',
  shopId: SHOP_A,
  customerId: 'cust_r1',
  channel: 'WHATSAPP_DRAFT_OPENED',
  eventType: 'DRAFT_GENERATED',
  status: 'DRAFT_GENERATED',
  deliveryVerified: false,
  sourceDraftId: null,
  category: 'OVERDUE_PAYMENT',
  language: 'en',
  asOfDate: '2026-12-30',
  earliestDueDate: '2026-11-20',
  maxDaysPastDue: 40,
  messageSnapshot: 'Namaste Anita Joshi, your overdue balance is ₹2,000.00.',
  destinationPhone: '919822012345',
  whatsappDraftUrl: 'https://wa.me/919822012345?text=Namaste%20Anita',
  amountDueSnapshotMinor: 200000,
  unallocatedAdvanceSnapshotMinor: 50000,
  receivables: sampleEligibleReminder.receivables,
  notes: null,
  loggedByName: 'Owner',
  loggedAt: '2026-12-30T09:00:00.000Z',
  manuallyMarkedSent: false,
  manuallyMarkedSentAt: null,
  manuallyMarkedSentByName: null,
};

const sampleDraftResponse: CustomerReminderDraftResponse = {
  reminder: sampleHistoryItem,
  messageText: 'Namaste Anita Joshi, your overdue balance is ₹2,000.00.',
  normalizedDestinationPhone: '919822012345',
  whatsappDraftUrl: 'https://wa.me/919822012345?text=Namaste%20Anita',
  language: 'en',
  category: 'OVERDUE_PAYMENT',
  financialContext: {
    asOfDate: '2026-12-30',
    upcomingWindowDays: 3,
    draftAmountMinor: 200000,
    currentGrossOutstandingMinor: 350000,
    currentUnallocatedAdvanceMinor: 50000,
    earliestDueDate: '2026-11-20',
    maxDaysPastDue: 40,
    receivables: sampleEligibleReminder.receivables,
  },
  replayed: false,
};

function makeAuth(role: ShopRole, permissions: Permission[]): AuthContextValue {
  return {
    user: {
      id: 'usr_1',
      fullName: 'Actor',
      email: 'actor@example.com',
      phone: '9876500000',
      emailVerified: true,
      phoneVerified: true,
      preferredLanguage: 'en',
      status: 'ACTIVE',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    memberships: [
      {
        shopId: SHOP_A,
        shopName: 'Dukaan',
        shopSlug: 'dukaan',
        role,
        status: 'ACTIVE',
        permissions,
        onboardingComplete: true,
        businessType: 'KIRANA',
      },
    ],
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    getMembership: () => ({
      shopId: SHOP_A,
      shopName: 'Dukaan',
      shopSlug: 'dukaan',
      role,
      status: 'ACTIVE',
      permissions,
      onboardingComplete: true,
      businessType: 'KIRANA',
    }),
    hasPermission: (_sid, perm) => permissions.includes(perm),
  };
}

function renderRoutes(
  initialEntries: string[],
  opts?: { role?: ShopRole; permissions?: Permission[] },
) {
  const role = opts?.role ?? 'SHOP_OWNER';
  const permissions = opts?.permissions ?? OWNER_PERMS;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  const router = createMemoryRouter(
    [
      { path: '/app/:shopId/customers/khata-overview', element: <KhataOverviewPage /> },
      { path: '/app/:shopId/customers/aging', element: <ReceivableAgingPage /> },
      { path: '/app/:shopId/customers/insights', element: <CustomerInsightsPage /> },
      { path: '/app/:shopId/customers/reminders', element: <CustomerRemindersPage /> },
      { path: '/app/:shopId/customers/:customerId/statement', element: <CustomerStatementPage /> },
      { path: '/staff/:shopId/customers/aging', element: <ReceivableAgingPage /> },
      { path: '/staff/:shopId/customers/reminders', element: <CustomerRemindersPage /> },
      {
        path: '/staff/:shopId/customers/:customerId/statement',
        element: <CustomerStatementPage />,
      },
    ],
    { initialEntries },
  );

  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={makeAuth(role, permissions)}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('Phase 20D — Khata Overview, Aging, Insights, Statements & Reminders', () => {
  beforeAll(() => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await setAppLocale('en');
  });

  afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    await setAppLocale('en');
  });

  describe('KhataOverviewPage', () => {
    it('denies Cashier with zero API calls and renders backend KPIs separately for Manager', async () => {
      const ovSpy = vi
        .spyOn(customersApi, 'getCustomerOverviewReportApi')
        .mockResolvedValue(sampleOverview);

      const denied = renderRoutes([`/app/${SHOP_A}/customers/khata-overview`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });
      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      expect(ovSpy).not.toHaveBeenCalled();
      denied.unmount();

      renderRoutes([`/app/${SHOP_A}/customers/khata-overview`], {
        role: 'MANAGER',
        permissions: MANAGER_PERMS,
      });
      expect(await screen.findByText('₹12,500.50')).toBeInTheDocument();
      expect(screen.getByText('₹4,500.25')).toBeInTheDocument();
      expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
      expect(screen.getByText('₹8,000.25')).toBeInTheDocument();
    });
  });

  describe('ReceivableAgingPage', () => {
    it('renders backend buckets, overdue badge, drill-down link, and applies bucket filter', async () => {
      const agSpy = vi
        .spyOn(customersApi, 'getCustomerAgingReportApi')
        .mockResolvedValue(sampleAging);

      const user = userEvent.setup();
      renderRoutes([`/app/${SHOP_A}/customers/aging`]);

      expect((await screen.findAllByText('Anita Joshi')).length).toBeGreaterThan(0);
      expect(screen.getAllByText('40d overdue').length).toBeGreaterThan(0);
      await user.selectOptions(screen.getByLabelText(/Aging Bucket/i), '31_60');
      await waitFor(() => {
        expect(agSpy).toHaveBeenCalledWith(SHOP_A, expect.objectContaining({ bucket: '31_60' }));
      });
    });

    it('denies Cashier with zero API calls', async () => {
      const agSpy = vi.spyOn(customersApi, 'getCustomerAgingReportApi');
      renderRoutes([`/staff/${SHOP_A}/customers/aging`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });
      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      expect(agSpy).not.toHaveBeenCalled();
    });
  });

  describe('CustomerInsightsPage', () => {
    it('renders read-only rule-based insights and filters cleanly', async () => {
      vi.spyOn(customersApi, 'getCustomerInsightsApi').mockResolvedValue(sampleInsights);
      renderRoutes([`/app/${SHOP_A}/customers/insights`]);

      expect(await screen.findByText('Overdue balance for 40 days')).toBeInTheDocument();
      expect(screen.getByText(/strictly informational and read-only/i)).toBeInTheDocument();
      expect(screen.getByText(/Send a polite payment reminder/i)).toBeInTheDocument();
    });
  });

  describe('CustomerStatementPage & CSV export', () => {
    it('denies Cashier with zero API calls', async () => {
      const stSpy = vi.spyOn(customersApi, 'getCustomerStatementApi');
      renderRoutes([`/staff/${SHOP_A}/customers/cust_r1/statement`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });
      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      expect(stSpy).not.toHaveBeenCalled();
    });

    it('renders backend balances, truncation warning, and downloads CSV via dedicated endpoint', async () => {
      vi.spyOn(customersApi, 'getCustomerStatementApi').mockResolvedValue(sampleStatement);
      const csvSpy = vi
        .spyOn(customersApi, 'exportCustomerStatementCsvApi')
        .mockResolvedValue('Date (IST),Entry Type\n05/12/2026,CREDIT_SALE');
      const dlSpy = vi.spyOn(money, 'downloadCsvText').mockImplementation(() => {});

      const user = userEvent.setup();
      renderRoutes([`/app/${SHOP_A}/customers/cust_r1/statement`]);

      expect(await screen.findByText('₹1,000.00')).toBeInTheDocument();
      expect(screen.getByText('₹3,000.50')).toBeInTheDocument();
      expect(screen.getByText(/10,000-row export limit/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Download CSV/i }));
      await waitFor(() => {
        expect(csvSpy).toHaveBeenCalledWith(SHOP_A, 'cust_r1', {
          fromDate: undefined,
          toDate: undefined,
        });
        expect(dlSpy).toHaveBeenCalledWith(
          'statement_CUST-0201.csv',
          'Date (IST),Entry Type\n05/12/2026,CREDIT_SALE',
        );
      });
    });
  });

  describe('CustomerRemindersPage & WhatsAppDraftModal', () => {
    it('denies Cashier with zero API calls', async () => {
      const remSpy = vi.spyOn(customersApi, 'listEligibleRemindersApi');
      renderRoutes([`/staff/${SHOP_A}/customers/reminders`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });
      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      expect(remSpy).not.toHaveBeenCalled();
    });

    it('generates backend WhatsApp draft, enforces manual mark-sent confirmation, shows delivery unverified, and renders Hindi', async () => {
      vi.spyOn(customersApi, 'listEligibleRemindersApi').mockResolvedValue({
        category: 'OVERDUE_PAYMENT',
        asOfDate: '2026-12-30',
        upcomingWindowDays: 3,
        items: [sampleEligibleReminder],
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
      });
      vi.spyOn(customersApi, 'listCustomerRemindersApi').mockResolvedValue({
        items: [sampleHistoryItem],
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
      const draftSpy = vi
        .spyOn(customersApi, 'createCustomerReminderDraftApi')
        .mockResolvedValue(sampleDraftResponse);
      const sentSpy = vi.spyOn(customersApi, 'markCustomerReminderSentApi').mockResolvedValue({
        reminder: {
          ...sampleHistoryItem,
          eventType: 'MANUALLY_MARKED_SENT',
          status: 'MANUALLY_MARKED_SENT',
          manuallyMarkedSent: true,
          deliveryVerified: false,
        },
        replayed: false,
      });

      const user = userEvent.setup();
      renderRoutes([`/app/${SHOP_A}/customers/reminders`]);

      expect(await screen.findByText('Anita Joshi')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /History/i }));
      expect((await screen.findAllByText('Delivery not verified')).length).toBeGreaterThan(0);

      await user.click(screen.getByRole('button', { name: /Prepare WhatsApp Draft/i }));
      await user.click(await screen.findByRole('button', { name: /Generate Draft/i }));

      await waitFor(() => {
        expect(draftSpy).toHaveBeenCalledTimes(1);
      });

      const waLink = await screen.findByRole('link', { name: /Open WhatsApp Draft/i });
      expect(waLink).toHaveAttribute('href', sampleDraftResponse.whatsappDraftUrl);
      expect(waLink).toHaveAttribute('target', '_blank');
      expect(waLink).toHaveAttribute('rel', 'noopener noreferrer');

      await user.type(screen.getByLabelText(/Audit Note/i), 'Sent via mobile');
      await user.click(screen.getByLabelText(/I confirm I manually sent/i));
      await user.click(screen.getByRole('button', { name: /Mark Manually Sent/i }));

      await waitFor(() => {
        expect(sentSpy).toHaveBeenCalledTimes(1);
        expect(sentSpy).toHaveBeenCalledWith(
          SHOP_A,
          'cust_r1',
          'rem_1',
          { notes: 'Sent via mobile' },
          expect.stringMatching(/^rmsent_/),
        );
      });
      expect(await screen.findByText(/Recorded as manually marked sent/i)).toBeInTheDocument();

      cleanup();
      await setAppLocale('hi');
      renderRoutes([`/app/${SHOP_A}/customers/reminders`]);
      expect(await screen.findByText('भुगतान रिमाइंडर')).toBeInTheDocument();
    });
  });
});
