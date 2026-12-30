import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CustomerAllocationEventDto,
  CustomerPaymentDto,
  CustomerReceivableDto,
  Permission,
  ShopRole,
} from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as customersApi from '../src/features/customers/api/customersApi';
import { CustomerAdvanceAllocationPanel } from '../src/features/customers/components/CustomerAdvanceAllocationPanel';
import { setAppLocale } from '../src/i18n';
import { ApiClientError } from '../src/lib/apiClient';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const SHOP_ID = 'shop_adv_1';
const CUSTOMER_ID = 'cust_adv_1';

const OWNER_PERMS: Permission[] = [
  'customers.read',
  'customers.ledger.read',
  'customers.payments.collect',
  'customers.payments.reverse',
  'customers.adjustments.create',
];
const MANAGER_PERMS: Permission[] = [
  'customers.read',
  'customers.ledger.read',
  'customers.payments.collect',
];
const CASHIER_PERMS: Permission[] = ['customers.read', 'customers.payments.collect'];

const sampleAdvance: CustomerPaymentDto = {
  id: 'pay_adv_1',
  shopId: SHOP_ID,
  customerId: CUSTOMER_ID,
  receiptNumber: 'RCPT-2627-000010',
  paymentDate: '2026-12-12',
  method: 'UPI',
  verificationSource: 'MANUAL_ENTRY',
  status: 'RECORDED_MANUAL',
  amountMinor: 100000,
  allocatedTotalMinor: 25000,
  unallocatedAdvanceMinor: 75000,
  allocations: [],
  referenceNo: 'UTR123456',
  chequeDate: null,
  bankName: null,
  notes: null,
  reversedAt: null,
  reversedByName: null,
  reversalReason: null,
  collectedByName: 'Owner',
  createdAt: '2026-12-12T10:00:00.000Z',
};

const sampleOpenReceivable: CustomerReceivableDto = {
  id: 'rec_open_1',
  shopId: SHOP_ID,
  customerId: CUSTOMER_ID,
  receivableNumber: 'REC-2627-000020',
  sourceType: 'SALE',
  sourceDocId: 'sale_1',
  invoiceNumber: 'INV-2627-0020',
  issueDate: '2026-12-10',
  dueDate: '2026-12-25',
  principalMinor: 60000,
  paidMinor: 0,
  returnedMinor: 0,
  adjustedDownMinor: 0,
  outstandingMinor: 60000,
  status: 'OPEN',
  overrideApprovedByName: null,
  overrideReason: null,
  reason: null,
  notes: null,
  daysPastDue: 2,
  invoiceAgeDays: 17,
  createdAt: '2026-12-10T10:00:00.000Z',
};

const sampleSettledReceivable: CustomerReceivableDto = {
  ...sampleOpenReceivable,
  id: 'rec_settled_1',
  receivableNumber: 'REC-2627-000019',
  paidMinor: 60000,
  outstandingMinor: 0,
  status: 'SETTLED',
  daysPastDue: 0,
};

const sampleAllocationEvent: CustomerAllocationEventDto = {
  id: 'ae_1',
  shopId: SHOP_ID,
  paymentId: 'pay_adv_1',
  customerId: CUSTOMER_ID,
  idempotencyKey: 'advalloc_test',
  allocations: [
    {
      receivableId: 'rec_open_1',
      receivableNumber: 'REC-2627-000020',
      allocatedMinor: 50025,
      allocatedAt: '2026-12-15T10:00:00.000Z',
    },
  ],
  allocatedTotalMinor: 50025,
  resultingAllocatedTotalMinor: 75025,
  resultingUnallocatedAdvanceMinor: 24975,
  allocatedByName: 'Owner',
  createdAt: '2026-12-15T10:00:00.000Z',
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
        shopId: SHOP_ID,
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
      shopId: SHOP_ID,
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

function renderPanel(opts?: {
  role?: ShopRole;
  permissions?: Permission[];
  status?: 'ACTIVE' | 'ON_HOLD' | 'ARCHIVED';
  queryClient?: QueryClient;
}) {
  const role = opts?.role ?? 'SHOP_OWNER';
  const permissions = opts?.permissions ?? OWNER_PERMS;
  const queryClient =
    opts?.queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

  return {
    queryClient,
    ...render(
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthContext.Provider value={makeAuth(role, permissions)}>
            <CustomerAdvanceAllocationPanel
              shopId={SHOP_ID}
              customerId={CUSTOMER_ID}
              customerStatus={opts?.status ?? 'ACTIVE'}
            />
          </AuthContext.Provider>
        </QueryClientProvider>
      </ThemeProvider>,
    ),
  };
}

describe('Phase 20C Final Correction — CustomerAdvanceAllocationPanel', () => {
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

  it('denies Cashier and triggers ZERO restricted API calls', async () => {
    const advSpy = vi.spyOn(customersApi, 'getCustomerAdvancesApi');
    const recSpy = vi.spyOn(customersApi, 'listCustomerReceivablesApi');
    const allocSpy = vi.spyOn(customersApi, 'allocateCustomerAdvanceApi');

    const { container } = renderPanel({ role: 'CASHIER', permissions: CASHIER_PERMS });
    expect(container.firstChild).toBeNull();
    expect(advSpy).not.toHaveBeenCalled();
    expect(recSpy).not.toHaveBeenCalled();
    expect(allocSpy).not.toHaveBeenCalled();
  });

  it('handles loading, error retry, empty advances, and empty receivables states', async () => {
    const advSpy = vi
      .spyOn(customersApi, 'getCustomerAdvancesApi')
      .mockRejectedValueOnce(new Error('Advances fetch failed'))
      .mockResolvedValueOnce({
        customerId: CUSTOMER_ID,
        totalUnallocatedAdvanceMinor: 0,
        openingMigrationAdvanceMinor: 0,
        items: [],
      })
      .mockResolvedValueOnce({
        customerId: CUSTOMER_ID,
        totalUnallocatedAdvanceMinor: 75000,
        openingMigrationAdvanceMinor: 0,
        items: [sampleAdvance],
      });
    vi.spyOn(customersApi, 'listCustomerReceivablesApi').mockResolvedValue({
      items: [sampleSettledReceivable],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });

    const view = renderPanel();
    expect(await screen.findByText('Advances fetch failed')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(
      await screen.findByText('No eligible unallocated advances are available for this customer.'),
    ).toBeInTheDocument();
    view.unmount();

    renderPanel();
    expect(
      await screen.findByText(
        'No open receivables are available to allocate this advance against.',
      ),
    ).toBeInTheDocument();
    expect(advSpy).toHaveBeenCalledWith(SHOP_ID, CUSTOMER_ID);
  });

  it('validates amounts, executes explicit allocation with exact paise, invalidates caches, and shows backend result', async () => {
    vi.spyOn(customersApi, 'getCustomerAdvancesApi').mockResolvedValue({
      customerId: CUSTOMER_ID,
      totalUnallocatedAdvanceMinor: 75000,
      openingMigrationAdvanceMinor: 0,
      items: [sampleAdvance],
    });
    vi.spyOn(customersApi, 'listCustomerReceivablesApi').mockResolvedValue({
      items: [sampleOpenReceivable, sampleSettledReceivable],
      page: 1,
      limit: 100,
      total: 2,
      totalPages: 1,
    });
    const allocSpy = vi.spyOn(customersApi, 'allocateCustomerAdvanceApi').mockResolvedValue({
      payment: {
        ...sampleAdvance,
        allocatedTotalMinor: 75025,
        unallocatedAdvanceMinor: 24975,
      },
      allocationEvent: sampleAllocationEvent,
      replayed: false,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const user = userEvent.setup();
    renderPanel({ role: 'MANAGER', permissions: MANAGER_PERMS, queryClient });

    expect(await screen.findByText('RCPT-2627-000010')).toBeInTheDocument();
    expect(screen.queryByText('REC-2627-000019')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /RCPT-2627-000010/i }));
    await user.click(screen.getByRole('button', { name: /REC-2627-000020/i }));

    // Exceeds receivable ₹600.00
    await user.type(screen.getByLabelText(/Allocation Amount/i), '650.00');
    await user.click(screen.getByRole('button', { name: /Review & Allocate Advance/i }));
    expect(
      await screen.findByText(
        'Allocation amount cannot exceed the selected receivable outstanding balance.',
      ),
    ).toBeInTheDocument();

    // Valid exact paise ₹500.25 -> 50025
    await user.clear(screen.getByLabelText(/Allocation Amount/i));
    await user.type(screen.getByLabelText(/Allocation Amount/i), '500.25');
    await user.click(screen.getByRole('button', { name: /Review & Allocate Advance/i }));
    await user.click(await screen.findByRole('button', { name: /Confirm Allocation/i }));

    await waitFor(() => {
      expect(allocSpy).toHaveBeenCalledTimes(1);
      expect(allocSpy).toHaveBeenCalledWith(
        SHOP_ID,
        CUSTOMER_ID,
        'pay_adv_1',
        {
          autoAllocateFifo: false,
          allocations: [{ receivableId: 'rec_open_1', amountMinor: 50025 }],
        },
        expect.stringMatching(/^advalloc_/),
      );
    });

    expect(await screen.findByText('Advance Allocated')).toBeInTheDocument();
    expect(screen.getAllByText('₹500.25').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('₹249.75')).toBeInTheDocument();

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['customers', SHOP_ID, 'summary', CUSTOMER_ID],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['customers', SHOP_ID, 'advances', CUSTOMER_ID],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['customers', SHOP_ID, 'receivables', CUSTOMER_ID],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['customers', SHOP_ID, 'payments', CUSTOMER_ID],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['customers', SHOP_ID, 'ledger', CUSTOMER_ID],
    });
  });

  it('supports Auto-FIFO mode, surfaces idempotency conflict cleanly, and renders Hindi', async () => {
    vi.spyOn(customersApi, 'getCustomerAdvancesApi').mockResolvedValue({
      customerId: CUSTOMER_ID,
      totalUnallocatedAdvanceMinor: 75000,
      openingMigrationAdvanceMinor: 0,
      items: [sampleAdvance],
    });
    vi.spyOn(customersApi, 'listCustomerReceivablesApi').mockResolvedValue({
      items: [sampleOpenReceivable],
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    });
    const allocSpy = vi
      .spyOn(customersApi, 'allocateCustomerAdvanceApi')
      .mockRejectedValueOnce(
        new ApiClientError('Idempotency key reused', 409, 'IDEMPOTENCY_KEY_REUSED'),
      )
      .mockResolvedValueOnce({
        payment: sampleAdvance,
        allocationEvent: sampleAllocationEvent,
        replayed: false,
      });

    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole('button', { name: /RCPT-2627-000010/i }));
    await user.selectOptions(screen.getByLabelText(/Allocation Mode/i), 'AUTO_FIFO');
    await user.click(screen.getByRole('button', { name: /Review & Allocate Advance/i }));
    await user.click(await screen.findByRole('button', { name: /Confirm Allocation/i }));

    expect(await screen.findByText(/already used with different details/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Review & Allocate Advance/i }));
    await user.click(await screen.findByRole('button', { name: /Confirm Allocation/i }));

    await waitFor(() => {
      expect(allocSpy).toHaveBeenLastCalledWith(
        SHOP_ID,
        CUSTOMER_ID,
        'pay_adv_1',
        { autoAllocateFifo: true, allocations: [] },
        expect.stringMatching(/^advalloc_/),
      );
    });

    cleanup();
    await setAppLocale('hi');
    renderPanel();
    expect(await screen.findByText('असमायोजित अग्रिम समायोजित करें')).toBeInTheDocument();
  });
});
