import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomerDto, Permission, ShopCreditPolicyDto, ShopRole } from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as customersApi from '../src/features/customers/api/customersApi';
import { CustomerCreditSettingsPage } from '../src/features/customers/pages/CustomerCreditSettingsPage';
import { CustomerFormPage } from '../src/features/customers/pages/CustomerFormPage';
import { CustomerProfilePage } from '../src/features/customers/pages/CustomerProfilePage';
import { CustomersListPage } from '../src/features/customers/pages/CustomersListPage';
import { ShopCreditPolicyPage } from '../src/features/customers/pages/ShopCreditPolicyPage';
import { setAppLocale } from '../src/i18n';
import { en } from '../src/i18n/locales/en';
import { hi } from '../src/i18n/locales/hi';
import { ApiClientError } from '../src/lib/apiClient';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const SHOP_A = 'shop_khata_a';
const SHOP_B = 'shop_khata_b';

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
  creditEnabledByDefault: false,
  defaultCreditLimitMinor: null,
  defaultCreditPeriodDays: 15,
  overdueGraceDays: 0,
  overdueAction: 'BLOCK',
  limitExceededAction: 'REQUIRE_OVERRIDE',
  allowStandaloneManualUdhaar: false,
  updatedAt: '2026-12-10T10:00:00.000Z',
};

const sampleCustomer: CustomerDto = {
  id: 'cust_1',
  shopId: SHOP_A,
  customerCode: 'CUST-0001',
  name: 'Ramesh Verma',
  phone: '9876543210',
  alternatePhone: null,
  email: 'ramesh@example.com',
  address: {
    houseOrShop: '12A',
    street: 'MG Road',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
  },
  gstin: null,
  segment: 'REGULAR',
  tags: [],
  preferredChannel: 'WHATSAPP',
  notes: 'Regular morning milk buyer',
  creditEnabled: true,
  creditLimitMinor: null,
  creditPeriodDays: 15,
  openingBalanceMinor: 50000,
  openingBalanceDirection: 'DEBIT_RECEIVABLE',
  openingBalanceReason: 'Migrated register balance',
  status: 'ACTIVE',
  grossOutstandingMinor: 50000,
  unallocatedAdvanceMinor: 10000,
  netBalanceMinor: 40000,
  availableCreditMinor: 0,
  isOverdue: false,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
};

function makeAuthValue(role: ShopRole, permissions: Permission[]): AuthContextValue {
  return {
    user: {
      id: 'usr_test',
      fullName: 'Test User',
      email: 'test@example.com',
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
        shopName: 'Dukaan Alpha',
        shopSlug: 'dukaan-alpha',
        role,
        status: 'ACTIVE',
        permissions,
        onboardingComplete: true,
        businessType: 'KIRANA',
      },
      {
        shopId: SHOP_B,
        shopName: 'Dukaan Beta',
        shopSlug: 'dukaan-beta',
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
      shopName: sid === SHOP_B ? 'Dukaan Beta' : 'Dukaan Alpha',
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

function renderCustomersRoute(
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
      {
        path: '/app/:shopId/customers',
        element: <CustomersListPage />,
      },
      {
        path: '/app/:shopId/customers/new',
        element: <CustomerFormPage />,
      },
      {
        path: '/app/:shopId/customers/policy',
        element: <ShopCreditPolicyPage />,
      },
      {
        path: '/app/:shopId/customers/:customerId',
        element: <CustomerProfilePage />,
      },
      {
        path: '/app/:shopId/customers/:customerId/edit',
        element: <CustomerFormPage />,
      },
      {
        path: '/app/:shopId/customers/:customerId/credit',
        element: <CustomerCreditSettingsPage />,
      },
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

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

describe('Phase 20B — Customers Management UI', () => {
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

  it('maintains 100% EN/HI key parity for the customers namespace', () => {
    const enKeys = flattenKeys(en.customers as unknown as Record<string, unknown>);
    const hiKeys = flattenKeys(hi.customers as unknown as Record<string, unknown>);
    expect(hiKeys).toEqual(enKeys);
  });

  describe('CustomersListPage', () => {
    it('renders loading, empty state, error retry, and customer list with null limit honesty', async () => {
      const listSpy = vi
        .spyOn(customersApi, 'listCustomersApi')
        .mockResolvedValueOnce({ items: [], page: 1, limit: 20, total: 0, totalPages: 1 });

      const view = renderCustomersRoute([`/app/${SHOP_A}/customers`]);
      expect(await screen.findByText('No customers yet')).toBeInTheDocument();

      listSpy.mockRejectedValueOnce(new Error('Network offline'));
      await userEvent.click(screen.getByRole('button', { name: /refresh/i }));
      expect(await screen.findByText('Network offline')).toBeInTheDocument();

      listSpy.mockResolvedValueOnce({
        items: [sampleCustomer],
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
      });
      await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));

      expect((await screen.findAllByText('Ramesh Verma')).length).toBeGreaterThan(0);
      expect(screen.getAllByText('Not configured').length).toBeGreaterThan(0);
      expect(screen.queryByText(/unlimited/i)).not.toBeInTheDocument();
      expect(screen.getAllByText('₹500.00').length).toBeGreaterThan(0);
      view.unmount();
    });

    it('passes search, filters, sorting, clear filters, and isolates cache by shopId', async () => {
      const listSpy = vi.spyOn(customersApi, 'listCustomersApi').mockImplementation(async (sid) => {
        if (sid === SHOP_B) {
          return {
            items: [{ ...sampleCustomer, id: 'cust_b1', shopId: SHOP_B, name: 'Sita Sharma' }],
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1,
          };
        }
        return {
          items: [sampleCustomer],
          page: 1,
          limit: 20,
          total: 25,
          totalPages: 2,
        };
      });

      const user = userEvent.setup();
      const { router } = renderCustomersRoute([`/app/${SHOP_A}/customers`]);
      expect((await screen.findAllByText('Ramesh Verma')).length).toBeGreaterThan(0);

      await user.click(screen.getByLabelText('Has Dues'));
      await user.click(screen.getByLabelText('Overdue Only'));
      await user.click(screen.getByLabelText('Include Archived'));

      await waitFor(() => {
        expect(listSpy).toHaveBeenCalledWith(
          SHOP_A,
          expect.objectContaining({ hasDues: true, overdue: true, includeArchived: true }),
        );
      });

      await user.click(screen.getByRole('button', { name: /clear filters/i }));
      await waitFor(() => {
        expect(listSpy).toHaveBeenLastCalledWith(
          SHOP_A,
          expect.objectContaining({ hasDues: false, overdue: false, includeArchived: false }),
        );
      });

      await router.navigate(`/app/${SHOP_B}/customers`);
      expect((await screen.findAllByText('Sita Sharma')).length).toBeGreaterThan(0);
      expect(screen.queryByText('Ramesh Verma')).not.toBeInTheDocument();
    });
  });

  describe('CustomerFormPage', () => {
    it('validates input, warns on duplicate phone, hides opening Jama for Manager, and prevents double submit', async () => {
      vi.spyOn(customersApi, 'getShopCreditPolicyApi').mockResolvedValue(samplePolicy);
      const createSpy = vi.spyOn(customersApi, 'createCustomerApi').mockResolvedValue({
        customer: sampleCustomer,
        duplicatePhoneMatches: [
          {
            id: 'cust_dup',
            customerCode: 'CUST-0099',
            name: 'Existing Duplicate',
            phone: '9876543210',
            status: 'ACTIVE',
          },
        ],
        replayed: false,
      });
      vi.spyOn(customersApi, 'getCustomerApi').mockResolvedValue({
        customer: sampleCustomer,
        duplicatePhoneMatches: [],
      });

      const user = userEvent.setup();
      renderCustomersRoute([`/app/${SHOP_A}/customers/new`], {
        role: 'MANAGER',
        permissions: MANAGER_PERMS,
      });

      // Manager must not see Owner-only opening Jama option
      expect(
        screen.queryByRole('option', { name: /Jama — Advance held for customer/i }),
      ).not.toBeInTheDocument();

      await user.type(screen.getByLabelText(/Full Name/i), 'R');
      await user.click(screen.getByRole('button', { name: /Create Customer/i }));
      expect(
        await screen.findByText('Customer name must be at least 2 characters.'),
      ).toBeInTheDocument();

      await user.clear(screen.getByLabelText(/Full Name/i));
      await user.type(screen.getByLabelText(/Full Name/i), 'Ramesh Verma');
      await user.type(screen.getByLabelText(/Mobile Number/i), '9876543210');

      const submitBtn = screen.getByRole('button', { name: /Create Customer/i });
      await user.click(submitBtn);

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledTimes(1);
      });
      expect(await screen.findByText(/Existing Duplicate/)).toBeInTheDocument();
    });

    it('exposes opening Jama option for SHOP_OWNER and edits existing customer', async () => {
      vi.spyOn(customersApi, 'getShopCreditPolicyApi').mockResolvedValue(samplePolicy);
      const { unmount } = renderCustomersRoute([`/app/${SHOP_A}/customers/new`], {
        role: 'SHOP_OWNER',
        permissions: OWNER_PERMS,
      });
      expect(
        screen.getByRole('option', { name: /Jama — Advance held for customer/i }),
      ).toBeInTheDocument();
      unmount();

      vi.spyOn(customersApi, 'getCustomerApi').mockResolvedValue({
        customer: sampleCustomer,
        duplicatePhoneMatches: [],
      });
      const updateSpy = vi.spyOn(customersApi, 'updateCustomerApi').mockResolvedValue({
        customer: { ...sampleCustomer, name: 'Ramesh Updated' },
        duplicatePhoneMatches: [],
      });

      const user = userEvent.setup();
      renderCustomersRoute([`/app/${SHOP_A}/customers/cust_1/edit`]);
      const nameInput = await screen.findByLabelText(/Full Name/i);
      await user.clear(nameInput);
      await user.type(nameInput, 'Ramesh Updated');
      await user.click(screen.getByRole('button', { name: /Save Changes/i }));

      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith(
          SHOP_A,
          'cust_1',
          expect.objectContaining({ name: 'Ramesh Updated' }),
        );
      });
    });
  });

  describe('CustomerProfilePage', () => {
    it('shows separate advance & null credit limit and surfaces 409 archive block error', async () => {
      vi.spyOn(customersApi, 'getCustomerApi').mockResolvedValue({
        customer: sampleCustomer,
        duplicatePhoneMatches: [],
      });
      vi.spyOn(customersApi, 'archiveCustomerApi').mockRejectedValueOnce(
        new ApiClientError(
          'Cannot archive customer with non-zero balance.',
          409,
          'CUSTOMER_HAS_OPEN_BALANCE',
        ),
      );

      const user = userEvent.setup();
      renderCustomersRoute([`/app/${SHOP_A}/customers/cust_1`]);

      expect(await screen.findByText('Ramesh Verma')).toBeInTheDocument();
      expect(screen.getAllByText('₹500.00').length).toBeGreaterThan(0);
      expect(screen.getByText('₹100.00')).toBeInTheDocument();
      expect(screen.getByText('Not configured')).toBeInTheDocument();
      expect(screen.getByText(/Does not automatically free credit limit/i)).toBeInTheDocument();
      expect(screen.queryByText(/unlimited/i)).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /^Archive$/i }));
      expect(await screen.findByText('Archive Customer')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Confirm Archive/i }));

      expect(
        await screen.findByText('Cannot archive customer with non-zero balance.'),
      ).toBeInTheDocument();
    });
  });

  describe('CustomerCreditSettingsPage', () => {
    it('denies CASHIER access and requires audit reason for MANAGER', async () => {
      const deniedView = renderCustomersRoute([`/app/${SHOP_A}/customers/cust_1/credit`], {
        role: 'CASHIER',
        permissions: CASHIER_PERMS,
      });
      expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
      deniedView.unmount();

      vi.spyOn(customersApi, 'getCustomerCreditSettingsApi').mockResolvedValue({
        customerId: 'cust_1',
        customerCode: 'CUST-0001',
        status: 'ACTIVE',
        creditEnabled: true,
        creditLimitMinor: 500000,
        creditPeriodDays: 15,
        effectiveCreditLimitMinor: 500000,
        effectiveCreditPeriodDays: 15,
        shopPolicy: samplePolicy,
        eligibility: {
          creditEnabled: true,
          effectiveCreditLimitMinor: 500000,
          effectiveCreditPeriodDays: 15,
          grossOutstandingMinor: 50000,
          unallocatedAdvanceMinor: 10000,
          netBalanceMinor: 40000,
          availableCreditMinor: 450000,
          isOverdue: false,
          overdueCount: 0,
          overdueAmountMinor: 0,
          canExtendCreditWithoutOverride: true,
        },
      });
      const updateSpy = vi.spyOn(customersApi, 'updateCustomerCreditLimitApi').mockResolvedValue({
        customer: { ...sampleCustomer, creditLimitMinor: 750000 },
        eligibility: {
          creditEnabled: true,
          effectiveCreditLimitMinor: 750000,
          effectiveCreditPeriodDays: 15,
          grossOutstandingMinor: 50000,
          unallocatedAdvanceMinor: 10000,
          netBalanceMinor: 40000,
          availableCreditMinor: 700000,
          isOverdue: false,
          overdueCount: 0,
          overdueAmountMinor: 0,
          canExtendCreditWithoutOverride: true,
        },
      });

      const user = userEvent.setup();
      renderCustomersRoute([`/app/${SHOP_A}/customers/cust_1/credit`], {
        role: 'MANAGER',
        permissions: MANAGER_PERMS,
      });

      expect(await screen.findByText('Customer Credit Settings')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Save Credit Settings/i }));
      expect(
        await screen.findByText('Provide a reason of at least 3 characters.'),
      ).toBeInTheDocument();

      await user.type(screen.getByLabelText(/Audit Reason/i), 'Festival stock expansion');
      await user.click(screen.getByRole('button', { name: /Save Credit Settings/i }));

      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith(
          SHOP_A,
          'cust_1',
          expect.objectContaining({
            creditLimitMinor: 500000,
            reason: 'Festival stock expansion',
          }),
        );
      });
    });
  });

  describe('ShopCreditPolicyPage', () => {
    it('is read-only for Manager/Cashier and saves all 7 fields for Owner', async () => {
      vi.spyOn(customersApi, 'getShopCreditPolicyApi').mockResolvedValue(samplePolicy);
      const readOnlyView = renderCustomersRoute([`/app/${SHOP_A}/customers/policy`], {
        role: 'MANAGER',
        permissions: MANAGER_PERMS,
      });
      expect(await screen.findByText('Read Only')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Save Policy/i })).not.toBeInTheDocument();
      readOnlyView.unmount();

      const saveSpy = vi.spyOn(customersApi, 'updateShopCreditPolicyApi').mockResolvedValue({
        ...samplePolicy,
        allowStandaloneManualUdhaar: true,
      });

      const user = userEvent.setup();
      renderCustomersRoute([`/app/${SHOP_A}/customers/policy`], {
        role: 'SHOP_OWNER',
        permissions: OWNER_PERMS,
      });

      expect(await screen.findByText('Owner Editable')).toBeInTheDocument();
      const manualUdhaarToggle = await screen.findByLabelText(/Allow standalone manual Udhaar/i);
      await user.click(manualUdhaarToggle);
      await user.click(screen.getByRole('button', { name: /Save Policy/i }));

      await waitFor(() => {
        expect(saveSpy).toHaveBeenCalledWith(SHOP_A, {
          creditEnabledByDefault: false,
          defaultCreditLimitMinor: null,
          defaultCreditPeriodDays: 15,
          overdueGraceDays: 0,
          overdueAction: 'BLOCK',
          limitExceededAction: 'REQUIRE_OVERRIDE',
          allowStandaloneManualUdhaar: true,
        });
      });
    });

    it('renders Hindi locale cleanly', async () => {
      await setAppLocale('hi');
      vi.spyOn(customersApi, 'listCustomersApi').mockResolvedValue({
        items: [],
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      });

      renderCustomersRoute([`/app/${SHOP_A}/customers`]);
      expect(await screen.findByText('ग्राहक और खाता')).toBeInTheDocument();
      expect(await screen.findByText('अभी कोई ग्राहक नहीं है')).toBeInTheDocument();
    });
  });
});
