import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CustomerAdjustmentDto,
  CustomerDto,
  CustomerLedgerEntryDto,
  CustomerPaymentDto,
  CustomerPaymentReversalEventDto,
  CustomerReceivableDto,
  Permission,
  ShopCreditPolicyDto,
  ShopRole,
} from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as customersApi from '../src/features/customers/api/customersApi';
import { CustomerPicker } from '../src/features/customers/components/CustomerPicker';
import { CustomerLedgerPage } from '../src/features/customers/pages/CustomerLedgerPage';
import { CustomerProfilePage } from '../src/features/customers/pages/CustomerProfilePage';
import { OpeningJamaPage } from '../src/features/customers/pages/OpeningJamaPage';
import { PaymentCollectionPage } from '../src/features/customers/pages/PaymentCollectionPage';
import { RecordUdhaarPage } from '../src/features/customers/pages/RecordUdhaarPage';
import { setAppLocale } from '../src/i18n';
import { ApiClientError } from '../src/lib/apiClient';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const SHOP_A = 'shop_khata_ops_a';
const SHOP_B = 'shop_khata_ops_b';

const OWNER_PERMS: Permission[] = [
  'customers.read',
  'customers.manage',
  'customers.policy.manage',
  'customers.credit.limit.manage',
  'customers.opening_advance.create',
  'customers.ledger.read',
  'customers.udhaar.manual',
  'customers.payments.collect',
  'customers.payments.reverse',
  'customers.adjustments.create',
  'customers.statements.export',
];

const MANAGER_PERMS: Permission[] = [
  'customers.read',
  'customers.manage',
  'customers.credit.limit.manage',
  'customers.ledger.read',
  'customers.udhaar.manual',
  'customers.payments.collect',
  'customers.statements.export',
];

const CASHIER_PERMS: Permission[] = ['customers.read', 'customers.payments.collect'];

const samplePolicy: ShopCreditPolicyDto = {
  shopId: SHOP_A,
  creditEnabledByDefault: true,
  defaultCreditLimitMinor: 1000000,
  defaultCreditPeriodDays: 15,
  overdueGraceDays: 0,
  overdueAction: 'BLOCK',
  limitExceededAction: 'BLOCK',
  allowStandaloneManualUdhaar: true,
  updatedAt: '2026-12-10T10:00:00.000Z',
};

const sampleCustomer: CustomerDto = {
  id: 'cust_ops_1',
  shopId: SHOP_A,
  customerCode: 'CUST-0101',
  name: 'Ramesh Patel',
  phone: '9823011402',
  alternatePhone: null,
  email: null,
  address: {
    houseOrShop: '5',
    street: 'Station Road',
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
  creditLimitMinor: 1000000,
  creditPeriodDays: 15,
  openingBalanceMinor: 0,
  openingBalanceDirection: null,
  openingBalanceReason: null,
  status: 'ACTIVE',
  grossOutstandingMinor: 250000,
  unallocatedAdvanceMinor: 50000,
  netBalanceMinor: 200000,
  availableCreditMinor: 750000,
  isOverdue: false,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
};

const sampleReceivable: CustomerReceivableDto = {
  id: 'rec_1',
  shopId: SHOP_A,
  customerId: 'cust_ops_1',
  receivableNumber: 'REC-2627-000001',
  sourceType: 'MANUAL_UDHAAR',
  sourceDocId: null,
  invoiceNumber: 'INV-100',
  issueDate: '2026-12-10',
  dueDate: '2026-12-25',
  principalMinor: 250000,
  paidMinor: 0,
  returnedMinor: 0,
  adjustedDownMinor: 0,
  outstandingMinor: 250000,
  status: 'OPEN',
  overrideApprovedByName: null,
  overrideReason: null,
  reason: 'Monthly ration',
  notes: null,
  daysPastDue: 0,
  invoiceAgeDays: 5,
  createdAt: '2026-12-10T10:00:00.000Z',
};

const samplePayment: CustomerPaymentDto = {
  id: 'pay_1',
  shopId: SHOP_A,
  customerId: 'cust_ops_1',
  receiptNumber: 'RCPT-2627-000001',
  paymentDate: '2026-12-15',
  method: 'CASH',
  verificationSource: 'CASH_COUNTER',
  status: 'RECORDED',
  amountMinor: 100050,
  allocatedTotalMinor: 100050,
  unallocatedAdvanceMinor: 0,
  allocations: [
    {
      receivableId: 'rec_1',
      receivableNumber: 'REC-2627-000001',
      allocatedMinor: 100050,
      allocatedAt: '2026-12-15T10:00:00.000Z',
    },
  ],
  referenceNo: null,
  chequeDate: null,
  bankName: null,
  notes: null,
  reversedAt: null,
  reversedByName: null,
  reversalReason: null,
  collectedByName: 'Owner',
  createdAt: '2026-12-15T10:00:00.000Z',
};

const sampleLedgerEntry1: CustomerLedgerEntryDto = {
  id: 'led_1',
  shopId: SHOP_A,
  customerId: 'cust_ops_1',
  entryType: 'CREDIT_SALE',
  direction: 'DEBIT_RECEIVABLE',
  signedAmountMinor: 250000,
  runningBalanceMinor: 250000,
  currency: 'INR',
  entryDate: '2026-12-10',
  sourceDocType: 'CUSTOMER_RECEIVABLE',
  sourceDocId: 'rec_1',
  sourceDocRef: 'REC-2627-000001',
  receivableNumber: 'REC-2627-000001',
  notes: 'Monthly ration',
  createdByName: 'Owner',
  createdAt: '2026-12-10T10:00:00.000Z',
};

const sampleLedgerEntry2: CustomerLedgerEntryDto = {
  id: 'led_2',
  shopId: SHOP_A,
  customerId: 'cust_ops_1',
  entryType: 'CUSTOMER_PAYMENT',
  direction: 'CREDIT_RECEIVABLE',
  signedAmountMinor: -100050,
  runningBalanceMinor: 149950,
  currency: 'INR',
  entryDate: '2026-12-15',
  sourceDocType: 'CUSTOMER_PAYMENT',
  sourceDocId: 'pay_1',
  sourceDocRef: 'RCPT-2627-000001',
  receiptNumber: 'RCPT-2627-000001',
  notes: 'Partial cash',
  createdByName: 'Owner',
  createdAt: '2026-12-15T10:00:00.000Z',
};

const sampleAdjustment: CustomerAdjustmentDto = {
  id: 'adj_1',
  shopId: SHOP_A,
  customerId: 'cust_ops_1',
  adjustmentNumber: 'ADJ-2627-000001',
  adjustmentDate: '2026-12-16',
  direction: 'CREDIT_RECEIVABLE',
  amountMinor: 5000,
  reason: 'Damaged packet rebate',
  notes: null,
  createdReceivableId: null,
  affectedReceivables: [],
  ledgerEntryId: 'led_3',
  createdByName: 'Owner',
  createdAt: '2026-12-16T10:00:00.000Z',
};

const sampleReversal: CustomerPaymentReversalEventDto = {
  id: 'rev_1',
  shopId: SHOP_A,
  customerId: 'cust_ops_1',
  paymentId: 'pay_1',
  paymentReceiptNumber: 'RCPT-2627-000001',
  reversalNumber: 'REV-2627-000001',
  reversalDate: '2026-12-16',
  reversedAmountMinor: 100050,
  reversedAllocatedMinor: 100050,
  reversedUnallocatedAdvanceMinor: 0,
  restoredAllocations: [],
  ledgerEntryId: 'led_4',
  reason: 'Wrong customer selected',
  reversedByName: 'Owner',
  createdAt: '2026-12-16T11:00:00.000Z',
};

function makeAuthValue(role: ShopRole, permissions: Permission[]): AuthContextValue {
  return {
    user: {
      id: 'usr_ops',
      fullName: 'Test Actor',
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
        shopName: 'Alpha',
        shopSlug: 'alpha',
        role,
        status: 'ACTIVE',
        permissions,
        onboardingComplete: true,
        businessType: 'KIRANA',
      },
      {
        shopId: SHOP_B,
        shopName: 'Beta',
        shopSlug: 'beta',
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
    getMembership: (sid) => ({
      shopId: sid,
      shopName: sid,
      shopSlug: sid,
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
  opts?: { role?: ShopRole; permissions?: Permission[]; queryClient?: QueryClient },
) {
  const role = opts?.role ?? 'SHOP_OWNER';
  const permissions = opts?.permissions ?? OWNER_PERMS;
  const queryClient =
    opts?.queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

  const router = createMemoryRouter(
    [
      { path: '/app/:shopId/customers', element: <div>Directory</div> },
      { path: '/app/:shopId/customers/record-credit', element: <RecordUdhaarPage /> },
      { path: '/app/:shopId/customers/collect', element: <PaymentCollectionPage /> },
      { path: '/app/:shopId/customers/opening-jama', element: <OpeningJamaPage /> },
      { path: '/app/:shopId/customers/:customerId', element: <CustomerProfilePage /> },
      { path: '/app/:shopId/customers/:customerId/ledger', element: <CustomerLedgerPage /> },
      { path: '/staff/:shopId/customers/collect', element: <PaymentCollectionPage /> },
      { path: '/staff/:shopId/customers/:customerId/ledger', element: <CustomerLedgerPage /> },
    ],
    { initialEntries },
  );

  return {
    queryClient,
    router,
    ...render(
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthContext.Provider value={makeAuthValue(role, permissions)}>
            <RouterProvider router={router} />
          </AuthContext.Provider>
        </QueryClientProvider>
      </ThemeProvider>,
    ),
  };
}

describe('Phase 20C — Khata Operations & Payment Collection', () => {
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

  describe('CustomerPicker', () => {
    it('supports search, empty, error retry, selection, and shop-scoped query key isolation', async () => {
      let callCount = 0;
      const listSpy = vi
        .spyOn(customersApi, 'listCustomersApi')
        .mockImplementation(async (sid, params) => {
          callCount += 1;
          if (callCount === 1) {
            throw new Error('Search unavailable');
          }
          if (sid === SHOP_B) {
            return {
              items: [
                { ...sampleCustomer, id: 'cust_b_1', shopId: SHOP_B, name: 'Shop B Customer' },
              ],
              page: 1,
              limit: 8,
              total: 1,
              totalPages: 1,
            };
          }
          if (params?.search?.trim() === 'Ramesh') {
            return {
              items: [sampleCustomer],
              page: 1,
              limit: 8,
              total: 1,
              totalPages: 1,
            };
          }
          return { items: [], page: 1, limit: 8, total: 0, totalPages: 1 };
        });

      const onSelect = vi.fn();
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      const { rerender } = render(
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <CustomerPicker shopId={SHOP_A} selectedCustomer={null} onSelect={onSelect} />
          </QueryClientProvider>
        </ThemeProvider>,
      );

      expect(await screen.findByText('Search unavailable')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
      expect(await screen.findByText('No matching customers found.')).toBeInTheDocument();

      await userEvent.type(screen.getByPlaceholderText(/Search customer/i), 'Ramesh');
      expect(await screen.findByText('Ramesh Patel')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('option', { name: /Ramesh Patel/i }));
      expect(onSelect).toHaveBeenCalledWith(sampleCustomer);

      rerender(
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <CustomerPicker shopId={SHOP_B} selectedCustomer={null} onSelect={onSelect} />
          </QueryClientProvider>
        </ThemeProvider>,
      );

      await waitFor(() => {
        expect(listSpy).toHaveBeenCalledWith(SHOP_B, expect.objectContaining({ limit: 8 }));
      });
    });
  });

  describe('Manual Udhaar', () => {
    it('blocks Cashier, explains disabled policy, validates fields, and posts exact paise with confirmation', async () => {
      const denied = renderRoutes([`/app/${SHOP_A}/customers/record-credit`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });
      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      denied.unmount();

      vi.spyOn(customersApi, 'getShopCreditPolicyApi').mockResolvedValueOnce({
        ...samplePolicy,
        allowStandaloneManualUdhaar: false,
      });
      const disabledView = renderRoutes([`/app/${SHOP_A}/customers/record-credit`]);
      expect(
        await screen.findByText(/Standalone manual Udhaar is disabled in Shop Credit Policy/i),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Review & Record Udhaar/i })).toBeDisabled();
      disabledView.unmount();

      vi.spyOn(customersApi, 'getShopCreditPolicyApi').mockResolvedValue(samplePolicy);
      vi.spyOn(customersApi, 'listCustomersApi').mockResolvedValue({
        items: [sampleCustomer],
        page: 1,
        limit: 8,
        total: 1,
        totalPages: 1,
      });
      const udhaarSpy = vi.spyOn(customersApi, 'createManualUdhaarApi').mockResolvedValue({
        receivable: sampleReceivable,
        ledgerEntry: sampleLedgerEntry1,
        credit: {
          creditEnabled: true,
          effectiveCreditLimitMinor: 1000000,
          effectiveCreditPeriodDays: 15,
          grossOutstandingMinor: 350050,
          unallocatedAdvanceMinor: 50000,
          netBalanceMinor: 300050,
          availableCreditMinor: 649950,
          isOverdue: false,
          overdueCount: 0,
          overdueAmountMinor: 0,
          canExtendCreditWithoutOverride: true,
        },
        replayed: false,
      });

      const user = userEvent.setup();
      renderRoutes([`/app/${SHOP_A}/customers/record-credit`], {
        role: 'MANAGER',
        permissions: MANAGER_PERMS,
      });

      await user.click(await screen.findByRole('option', { name: /Ramesh Patel/i }));
      await user.type(screen.getByLabelText(/Udhaar Amount/i), '1000.50');
      await user.type(screen.getByLabelText(/Audit Reason/i), 'No');
      await user.click(screen.getByRole('button', { name: /Review & Record Udhaar/i }));
      expect(
        await screen.findByText('Provide a reason of at least 3 characters.'),
      ).toBeInTheDocument();

      await user.clear(screen.getByLabelText(/Audit Reason/i));
      await user.type(screen.getByLabelText(/Audit Reason/i), 'Weekly kirana credit');
      await user.click(screen.getByRole('button', { name: /Review & Record Udhaar/i }));
      await user.click(await screen.findByRole('button', { name: /Confirm Udhaar/i }));

      await waitFor(() => {
        expect(udhaarSpy).toHaveBeenCalledTimes(1);
        expect(udhaarSpy).toHaveBeenCalledWith(
          SHOP_A,
          'cust_ops_1',
          expect.objectContaining({
            amountMinor: 100050,
            reason: 'Weekly kirana credit',
          }),
          expect.stringMatching(/^udhaar_/),
        );
      });
      expect(await screen.findByText('Manual Udhaar Recorded')).toBeInTheDocument();
    });
  });

  describe('Payment Collection (Jama)', () => {
    it('restricts Cashier strictly: never queries receivables/ledger and omits explicit allocation', async () => {
      vi.spyOn(customersApi, 'listCustomersApi').mockResolvedValue({
        items: [sampleCustomer],
        page: 1,
        limit: 8,
        total: 1,
        totalPages: 1,
      });
      const recSpy = vi.spyOn(customersApi, 'listCustomerReceivablesApi');
      const ledgerSpy = vi.spyOn(customersApi, 'getCustomerLedgerApi');
      const paySpy = vi.spyOn(customersApi, 'recordCustomerPaymentApi').mockResolvedValue({
        payment: samplePayment,
        allocationEvent: null,
        replayed: false,
      });

      const user = userEvent.setup();
      renderRoutes([`/staff/${SHOP_A}/customers/collect`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });

      expect(
        await screen.findByText(/Cashier access supports automatic FIFO/i),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('option', { name: /Select specific open bills/i }),
      ).not.toBeInTheDocument();

      await user.click(await screen.findByRole('option', { name: /Ramesh Patel/i }));
      await user.type(screen.getByLabelText(/Payment Amount/i), '1000.50');
      await user.click(screen.getByRole('button', { name: /Review & Collect Payment/i }));
      await user.click(await screen.findByRole('button', { name: /Confirm Jama Payment/i }));

      await waitFor(() => {
        expect(paySpy).toHaveBeenCalledWith(
          SHOP_A,
          'cust_ops_1',
          expect.objectContaining({
            amountMinor: 100050,
            method: 'CASH',
            autoAllocateFifo: true,
            allocations: [],
          }),
          expect.stringMatching(/^pay_/),
        );
      });
      expect(recSpy).not.toHaveBeenCalled();
      expect(ledgerSpy).not.toHaveBeenCalled();
      expect(await screen.findByText('Payment Recorded')).toBeInTheDocument();
    });

    it('allows explicit bill allocation for Owner and enforces cheque reference validation', async () => {
      vi.spyOn(customersApi, 'listCustomersApi').mockResolvedValue({
        items: [sampleCustomer],
        page: 1,
        limit: 8,
        total: 1,
        totalPages: 1,
      });
      vi.spyOn(customersApi, 'listCustomerReceivablesApi').mockResolvedValue({
        items: [sampleReceivable],
        page: 1,
        limit: 50,
        total: 1,
        totalPages: 1,
      });
      const paySpy = vi.spyOn(customersApi, 'recordCustomerPaymentApi').mockResolvedValue({
        payment: { ...samplePayment, method: 'CHEQUE', referenceNo: 'CHQ-101' },
        allocationEvent: null,
        replayed: false,
      });

      const user = userEvent.setup();
      renderRoutes([`/app/${SHOP_A}/customers/collect`]);

      await user.click(await screen.findByRole('option', { name: /Ramesh Patel/i }));
      await user.type(screen.getByLabelText(/Payment Amount/i), '1000.50');
      await user.click(screen.getByRole('button', { name: /^Cheque$/i }));
      await user.click(screen.getByRole('button', { name: /Review & Collect Payment/i }));
      expect(
        await screen.findByText('Cheque number is required for cheque payments.'),
      ).toBeInTheDocument();

      await user.type(screen.getByLabelText(/Cheque Number/i), 'CHQ-101');
      await user.selectOptions(screen.getByLabelText(/Allocation Mode/i), 'EXPLICIT');
      const allocInput = await screen.findByLabelText(/Allocate \(INR\)/i);
      await user.type(allocInput, '1000.50');
      await user.click(screen.getByRole('button', { name: /Review & Collect Payment/i }));
      await user.click(await screen.findByRole('button', { name: /Confirm Jama Payment/i }));

      await waitFor(() => {
        expect(paySpy).toHaveBeenCalledWith(
          SHOP_A,
          'cust_ops_1',
          expect.objectContaining({
            amountMinor: 100050,
            method: 'CHEQUE',
            referenceNo: 'CHQ-101',
            autoAllocateFifo: false,
            allocations: [{ receivableId: 'rec_1', amountMinor: 100050 }],
          }),
          expect.stringMatching(/^pay_/),
        );
      });
    });

    it('renders PaymentCollectionPage in Hindi locale', async () => {
      await setAppLocale('hi');
      vi.spyOn(customersApi, 'listCustomersApi').mockResolvedValue({
        items: [],
        page: 1,
        limit: 8,
        total: 0,
        totalPages: 1,
      });

      renderRoutes([`/app/${SHOP_A}/customers/collect`]);
      expect(await screen.findByText('ग्राहक भुगतान लें (जमा)')).toBeInTheDocument();
    });
  });

  describe('Opening Jama', () => {
    it('denies Manager and Cashier, and allows Owner with exact paise and non-collection notice', async () => {
      const mgr = renderRoutes([`/app/${SHOP_A}/customers/opening-jama`], {
        role: 'MANAGER',
        permissions: MANAGER_PERMS,
      });
      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      mgr.unmount();

      const csh = renderRoutes([`/app/${SHOP_A}/customers/opening-jama`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });
      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      csh.unmount();

      vi.spyOn(customersApi, 'listCustomersApi').mockResolvedValue({
        items: [sampleCustomer],
        page: 1,
        limit: 8,
        total: 1,
        totalPages: 1,
      });
      const ojSpy = vi.spyOn(customersApi, 'createOpeningJamaApi').mockResolvedValue({
        payment: {
          ...samplePayment,
          method: 'OPENING_ADVANCE',
          verificationSource: 'OPENING_MIGRATION',
          amountMinor: 50025,
        },
        replayed: false,
      });

      const user = userEvent.setup();
      renderRoutes([`/app/${SHOP_A}/customers/opening-jama`]);
      expect(
        await screen.findByText(/NOT counted in daily cash collection totals/i),
      ).toBeInTheDocument();

      await user.click(await screen.findByRole('option', { name: /Ramesh Patel/i }));
      await user.type(screen.getByLabelText(/Opening Advance Amount/i), '500.25');
      await user.type(screen.getByLabelText(/Audit Reason/i), 'Paper register opening advance');
      await user.click(screen.getByRole('button', { name: /Review & Record Opening Jama/i }));
      await user.click(await screen.findByRole('button', { name: /Confirm Opening Jama/i }));

      await waitFor(() => {
        expect(ojSpy).toHaveBeenCalledWith(
          SHOP_A,
          'cust_ops_1',
          expect.objectContaining({
            amountMinor: 50025,
            reason: 'Paper register opening advance',
          }),
          expect.stringMatching(/^ojama_/),
        );
      });
      expect(await screen.findByText('Opening Jama Recorded')).toBeInTheDocument();
    });
  });

  describe('Customer Ledger, Payment Reversal & Manual Adjustments', () => {
    it('blocks Cashier with zero unauthorized API calls', async () => {
      const ledgerSpy = vi.spyOn(customersApi, 'getCustomerLedgerApi');
      const paySpy = vi.spyOn(customersApi, 'listCustomerPaymentsApi');
      const adjSpy = vi.spyOn(customersApi, 'listCustomerAdjustmentsApi');

      renderRoutes([`/staff/${SHOP_A}/customers/cust_ops_1/ledger`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });

      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      expect(ledgerSpy).not.toHaveBeenCalled();
      expect(paySpy).not.toHaveBeenCalled();
      expect(adjSpy).not.toHaveBeenCalled();
    });

    it('renders ledger entries with exact signs, hides Owner actions for Manager, and executes reversal + adjustment for Owner', async () => {
      vi.spyOn(customersApi, 'getCustomerLedgerApi').mockResolvedValue({
        customer: sampleCustomer,
        entries: [sampleLedgerEntry1, sampleLedgerEntry2],
        summary: {
          fromDate: null,
          toDate: null,
          openingBalanceMinor: 0,
          periodDebitMinor: 250000,
          periodCreditMinor: 100050,
          closingBalanceMinor: 149950,
          totalTransactionCount: 2,
          currentGrossOutstandingMinor: 250000,
          currentUnallocatedAdvanceMinor: 50000,
          currentNetBalanceMinor: 200000,
          reconciliation: {
            reconciled: true,
            ledgerBalanceMinor: 200000,
            grossOutstandingMinor: 250000,
            unallocatedAdvanceMinor: 50000,
            subledgerBalanceMinor: 200000,
            discrepancyMinor: 0,
          },
        },
        page: 1,
        limit: 50,
        total: 2,
        totalPages: 1,
      });
      vi.spyOn(customersApi, 'listCustomerPaymentsApi').mockResolvedValue({
        items: [samplePayment],
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
      vi.spyOn(customersApi, 'listCustomerAdjustmentsApi').mockResolvedValue({
        items: [],
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 1,
      });

      // Manager can read ledger but must NOT see Reverse Payment or Manual Adjustment controls
      const mgrView = renderRoutes([`/app/${SHOP_A}/customers/cust_ops_1/ledger`], {
        role: 'MANAGER',
        permissions: MANAGER_PERMS,
      });
      expect((await screen.findAllByText('+₹2,500.00')).length).toBeGreaterThan(0);
      expect(screen.getAllByText('-₹1,000.50').length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: /Reverse Payment/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Manual Adjustment/i })).not.toBeInTheDocument();
      mgrView.unmount();

      const revSpy = vi
        .spyOn(customersApi, 'reverseCustomerPaymentApi')
        .mockRejectedValueOnce(new ApiClientError('Conflict on reversal', 409, 'CONFLICT'))
        .mockResolvedValueOnce({
          payment: { ...samplePayment, status: 'REVERSED' },
          reversal: sampleReversal,
          replayed: false,
        });
      const adjSpy = vi.spyOn(customersApi, 'createCustomerAdjustmentApi').mockResolvedValue({
        adjustment: sampleAdjustment,
        replayed: false,
      });

      const user = userEvent.setup();
      renderRoutes([`/app/${SHOP_A}/customers/cust_ops_1/ledger`]);

      // Reverse payment workflow (error then success)
      await user.click(await screen.findByRole('button', { name: /Reverse Payment/i }));
      await user.type(screen.getByLabelText(/Reversal Reason/i), 'Wrong customer');
      await user.click(screen.getByLabelText(/I understand this creates a permanent/i));
      await user.click(screen.getByRole('button', { name: /Confirm Reversal/i }));
      expect(await screen.findByText('Conflict on reversal')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Confirm Reversal/i }));
      await waitFor(() => {
        expect(revSpy).toHaveBeenCalledTimes(2);
      });

      // Manual adjustment workflow
      await user.click(screen.getByRole('button', { name: /Manual Adjustment/i }));
      await user.type(screen.getByLabelText(/Adjustment Amount/i), '50.00');
      await user.type(screen.getByLabelText(/Audit Reason/i), 'Damaged packet rebate');
      await user.click(screen.getByLabelText(/I confirm this manual adjustment/i));
      await user.click(screen.getByRole('button', { name: /Confirm Adjustment/i }));

      await waitFor(() => {
        expect(adjSpy).toHaveBeenCalledWith(
          SHOP_A,
          'cust_ops_1',
          expect.objectContaining({
            direction: 'CREDIT_RECEIVABLE',
            amountMinor: 5000,
            reason: 'Damaged packet rebate',
          }),
          expect.stringMatching(/^adj_/),
        );
      });
    });
  });

  describe('CustomerProfilePage Cashier restriction', () => {
    it('never calls listCustomerPaymentsApi for Cashier on profile view', async () => {
      vi.spyOn(customersApi, 'getCustomerApi').mockResolvedValue({
        customer: sampleCustomer,
        duplicatePhoneMatches: [],
      });
      const paySpy = vi.spyOn(customersApi, 'listCustomerPaymentsApi');

      renderRoutes([`/app/${SHOP_A}/customers/cust_ops_1`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });

      expect(await screen.findByText('Ramesh Patel')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /View Ledger/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Record Udhaar/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Opening Jama/i })).not.toBeInTheDocument();
      expect(paySpy).not.toHaveBeenCalled();
    });
  });
});
