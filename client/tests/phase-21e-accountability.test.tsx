import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CashierAccountabilitySummaryResponse,
  MemberAccountabilityResponse,
  Permission,
  SafeStaffMembershipSummaryDto,
  ShopRole,
} from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as staffApi from '../src/features/staff/api/staffApi';
import { StaffDetailPage } from '../src/features/staff/pages/StaffDetailPage';
import { TeamOverviewPage } from '../src/features/staff/pages/TeamOverviewPage';
import { setAppLocale } from '../src/i18n';
import * as moneyLib from '../src/lib/money';

const SHOP_ID = 'shop_21e_1';
const OWNER_PERMS: Permission[] = [
  'dashboard.read',
  'shop.read',
  'staff.read',
  'staff.manage',
  'reports.read',
];
const MANAGER_PERMS: Permission[] = ['dashboard.read', 'shop.read', 'staff.read', 'reports.read'];
const CASHIER_PERMS: Permission[] = ['dashboard.read', 'shop.read', 'pos.read', 'pos.sell'];

const sampleMembers: SafeStaffMembershipSummaryDto[] = [
  {
    membershipId: 'mem_owner',
    shopId: SHOP_ID,
    userId: 'usr_owner',
    name: 'Rajesh Owner',
    email: 'owner@example.com',
    phone: '9876543210',
    role: 'SHOP_OWNER',
    status: 'ACTIVE',
    permissions: OWNER_PERMS,
    revokedAt: null,
    revokedBy: null,
    createdAt: '2026-12-01T05:00:00.000Z',
    updatedAt: '2026-12-01T05:00:00.000Z',
  },
  {
    membershipId: 'mem_cash',
    shopId: SHOP_ID,
    userId: 'usr_cash',
    name: 'Asha Cashier',
    email: 'asha@example.com',
    phone: '9876543212',
    role: 'CASHIER',
    status: 'ACTIVE',
    permissions: CASHIER_PERMS,
    revokedAt: null,
    revokedBy: null,
    createdAt: '2026-12-10T05:00:00.000Z',
    updatedAt: '2026-12-10T05:00:00.000Z',
  },
];

const sampleSummary: CashierAccountabilitySummaryResponse = {
  period: {
    fromDate: '2026-12-24',
    toDate: '2026-12-30',
    timezone: 'Asia/Kolkata',
    startInclusiveIso: '2026-12-23T18:30:00.000Z',
    endExclusiveIso: '2026-12-30T18:30:00.000Z',
  },
  totals: {
    sales: {
      completedSalesCount: 12,
      partiallyReturnedSalesCount: 1,
      returnedSalesCount: 0,
      voidedSalesCount: 1,
      otherStatusSalesCount: 0,
      splitSalesCount: 2,
      grossSalesMinor: 250050,
      averageTransactionMinor: 20838,
      firstSaleAt: '2026-12-24T04:00:00.000Z',
      lastSaleAt: '2026-12-30T11:00:00.000Z',
    },
    payments: {
      collectedMinor: 210050,
      cashMinor: 110000,
      upiMinor: 75050,
      cardMinor: 25000,
      creditMinor: 40000,
      recordedTenderMinor: 250050,
      pendingMinor: 1000,
    },
    returnsAndRefunds: {
      returnsCount: 2,
      returnsValueMinor: 15000,
      refundsMinor: 15000,
      refundPayoutsMinor: 5000,
      khataAdjustmentsMinor: 6000,
      customerAdvancesMinor: 4000,
      pendingRefundsMinor: 2500,
    },
  },
  cashiers: [
    {
      userId: 'usr_cash',
      membershipId: 'mem_cash',
      displayName: 'Asha Cashier',
      role: 'CASHIER',
      membershipStatus: 'ACTIVE',
      isUnattributed: false,
      sales: {
        completedSalesCount: 11,
        partiallyReturnedSalesCount: 1,
        returnedSalesCount: 0,
        voidedSalesCount: 1,
        otherStatusSalesCount: 0,
        splitSalesCount: 2,
        grossSalesMinor: 230050,
        averageTransactionMinor: 20914,
        firstSaleAt: '2026-12-24T04:00:00.000Z',
        lastSaleAt: '2026-12-30T11:00:00.000Z',
      },
      payments: {
        collectedMinor: 190050,
        cashMinor: 90000,
        upiMinor: 75050,
        cardMinor: 25000,
        creditMinor: 40000,
        recordedTenderMinor: 230050,
        pendingMinor: 1000,
      },
      returnsAndRefunds: {
        returnsCount: 2,
        returnsValueMinor: 15000,
        refundsMinor: 15000,
        refundPayoutsMinor: 5000,
        khataAdjustmentsMinor: 6000,
        customerAdvancesMinor: 4000,
        pendingRefundsMinor: 2500,
      },
    },
    {
      userId: null,
      membershipId: null,
      displayName: 'Unattributed',
      role: null,
      membershipStatus: null,
      isUnattributed: true,
      sales: {
        completedSalesCount: 1,
        partiallyReturnedSalesCount: 0,
        returnedSalesCount: 0,
        voidedSalesCount: 0,
        otherStatusSalesCount: 0,
        splitSalesCount: 0,
        grossSalesMinor: 20000,
        averageTransactionMinor: 20000,
        firstSaleAt: '2026-12-25T05:00:00.000Z',
        lastSaleAt: '2026-12-25T05:00:00.000Z',
      },
      payments: {
        collectedMinor: 20000,
        cashMinor: 20000,
        upiMinor: 0,
        cardMinor: 0,
        creditMinor: 0,
        recordedTenderMinor: 20000,
        pendingMinor: 0,
      },
      returnsAndRefunds: {
        returnsCount: 0,
        returnsValueMinor: 0,
        refundsMinor: 0,
        refundPayoutsMinor: 0,
        khataAdjustmentsMinor: 0,
        customerAdvancesMinor: 0,
        pendingRefundsMinor: 0,
      },
    },
  ],
  hasUnattributedActivity: true,
  attributionNote: {
    salesField: 'Sale.cashierUserId',
    paymentsField: 'Payment.recordedByUserId',
    returnsField: 'Return.processedByUserId',
    refundsField: 'Refund.processedByUserId',
  },
  generatedAt: '2026-12-30T12:00:00.000Z',
};

const sampleMemberReport: MemberAccountabilityResponse = {
  period: sampleSummary.period,
  member: {
    membershipId: 'mem_cash',
    userId: 'usr_cash',
    name: 'Asha Cashier',
    role: 'CASHIER',
    status: 'ACTIVE',
  },
  summary: sampleSummary.cashiers[0]!,
  activity: {
    items: [
      {
        id: 'act_1',
        type: 'SALE',
        occurredAt: '2026-12-30T10:00:00.000Z',
        referenceNumber: 'INV-2627-000042',
        actorUserId: 'usr_cash',
        actorName: 'Asha Cashier',
        isUnattributed: false,
        amountMinor: 12500,
        method: 'UPI',
        status: 'COMPLETED',
        isCredit: false,
        isNonCashAdjustment: false,
      },
    ],
    page: 1,
    limit: 10,
    total: 1,
    totalPages: 1,
  },
  generatedAt: '2026-12-30T12:00:00.000Z',
};

function makeAuth(role: ShopRole): AuthContextValue {
  const perms =
    role === 'SHOP_OWNER' ? OWNER_PERMS : role === 'MANAGER' ? MANAGER_PERMS : CASHIER_PERMS;
  return {
    status: 'authenticated',
    user: {
      id: role === 'SHOP_OWNER' ? 'usr_owner' : role === 'MANAGER' ? 'usr_mgr' : 'usr_cash',
      name: 'Test Actor',
      email: 'actor@example.com',
      phone: '9876543210',
      accountStatus: 'ACTIVE',
      emailVerified: true,
      phoneVerified: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    memberships: [],
    verificationDeliveryConfigured: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn().mockResolvedValue('tok'),
    addCreatedShop: vi.fn(),
    getMembershipForShop: () => undefined,
    hasPermission: (sid, perm) => sid === SHOP_ID && perms.includes(perm),
  };
}

function renderPage(initialPath: string, auth: AuthContextValue) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/app/:shopId/staff" element={<TeamOverviewPage />} />
            <Route path="/app/:shopId/staff/:membershipId" element={<StaffDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

describe('Phase 21E — Cashier Accountability Frontend', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await setAppLocale('en');
    vi.spyOn(staffApi, 'listShopStaffApi').mockResolvedValue({
      items: sampleMembers,
      page: 1,
      limit: 100,
      total: 2,
      totalPages: 1,
    });
    vi.spyOn(staffApi, 'listShopInvitationsApi').mockResolvedValue({
      items: [],
      page: 1,
      limit: 5,
      total: 0,
      totalPages: 1,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders Team Overview accountability summary, unattributed warning, comparison table, date range refresh, and CSV export', async () => {
    const summarySpy = vi
      .spyOn(staffApi, 'getCashierAccountabilitySummaryApi')
      .mockResolvedValue(sampleSummary);
    vi.spyOn(staffApi, 'getOperationalActivityApi').mockResolvedValue({
      period: sampleSummary.period,
      items: sampleMemberReport.activity.items,
      page: 1,
      limit: 8,
      total: 1,
      totalPages: 1,
    });
    const exportSpy = vi
      .spyOn(staffApi, 'exportCashierAccountabilityCsvApi')
      .mockResolvedValue('Report,DukaanIQ Cashier Operational Summary');
    const downloadSpy = vi.spyOn(moneyLib, 'downloadCsvText').mockImplementation(() => {});

    renderPage(`/app/${SHOP_ID}/staff`, makeAuth('SHOP_OWNER'));

    expect(await screen.findByText('Cashier Operational Summary')).toBeInTheDocument();
    expect(
      await screen.findByText('Unattributed historical activity detected'),
    ).toBeInTheDocument();
    expect((await screen.findAllByText('Asha Cashier')).length).toBeGreaterThan(0);
    expect(screen.getByText('₹2,100.50')).toBeInTheDocument();
    expect(screen.getAllByText('₹400.00').length).toBeGreaterThan(0);
    expect(screen.getByText('₹50.00')).toBeInTheDocument(); // payouts
    expect(screen.getByText('₹60.00')).toBeInTheDocument(); // khata
    expect(screen.getByText('₹40.00')).toBeInTheDocument(); // advances
    expect(screen.getByText('₹25.00')).toBeInTheDocument(); // pending initiated refunds
    expect(screen.getByText('Pending Refunds (Initiated)')).toBeInTheDocument();
    // No gross profit / COGS / performance score text
    expect(screen.queryByText(/gross profit/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/cogs/i)).not.toBeInTheDocument();

    // Changing preset refreshes query
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => {
      expect(summarySpy).toHaveBeenCalledTimes(2);
    });

    // CSV export triggers download
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledTimes(1);
      expect(downloadSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('shows empty and error retry states cleanly and blocks Cashier access', async () => {
    vi.spyOn(staffApi, 'getCashierAccountabilitySummaryApi')
      .mockRejectedValueOnce(new Error('Boom'))
      .mockResolvedValueOnce({
        ...sampleSummary,
        hasUnattributedActivity: false,
        cashiers: [],
        totals: {
          sales: {
            completedSalesCount: 0,
            partiallyReturnedSalesCount: 0,
            returnedSalesCount: 0,
            voidedSalesCount: 0,
            otherStatusSalesCount: 0,
            splitSalesCount: 0,
            grossSalesMinor: 0,
            averageTransactionMinor: null,
            firstSaleAt: null,
            lastSaleAt: null,
          },
          payments: {
            collectedMinor: 0,
            cashMinor: 0,
            upiMinor: 0,
            cardMinor: 0,
            creditMinor: 0,
            recordedTenderMinor: 0,
            pendingMinor: 0,
          },
          returnsAndRefunds: {
            returnsCount: 0,
            returnsValueMinor: 0,
            refundsMinor: 0,
            refundPayoutsMinor: 0,
            khataAdjustmentsMinor: 0,
            customerAdvancesMinor: 0,
            pendingRefundsMinor: 0,
          },
        },
      });
    vi.spyOn(staffApi, 'getOperationalActivityApi').mockResolvedValue({
      period: sampleSummary.period,
      items: [],
      page: 1,
      limit: 8,
      total: 0,
      totalPages: 1,
    });

    renderPage(`/app/${SHOP_ID}/staff`, makeAuth('MANAGER'));
    expect(
      await screen.findByText('Could not load operational summaries. Please try again.'),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByText('No POS activity in this period')).toBeInTheDocument();

    cleanup();

    renderPage(`/app/${SHOP_ID}/staff`, makeAuth('CASHIER'));
    expect(await screen.findByText('Team access restricted')).toBeInTheDocument();
    expect(screen.queryByText('Cashier Operational Summary')).not.toBeInTheDocument();
  });

  it('renders StaffDetailPage role-aware operational reports (expanded for Cashier, collapsed notice for Owner) and Hindi localization', async () => {
    vi.spyOn(staffApi, 'getShopStaffDetailApi').mockResolvedValue({
      membership: sampleMembers[1]!, // CASHIER
    });
    const memberSpy = vi
      .spyOn(staffApi, 'getStaffMemberAccountabilityApi')
      .mockResolvedValue(sampleMemberReport);

    renderPage(`/app/${SHOP_ID}/staff/mem_cash`, makeAuth('SHOP_OWNER'));
    expect(await screen.findByText('Cashier Operational Report')).toBeInTheDocument();
    expect(await screen.findByText('INV-2627-000042')).toBeInTheDocument();
    expect(memberSpy).toHaveBeenCalledTimes(1);

    cleanup();

    // Owner profile does not present Owner as cashier by default
    vi.spyOn(staffApi, 'getShopStaffDetailApi').mockResolvedValue({
      membership: sampleMembers[0]!, // SHOP_OWNER
    });
    memberSpy.mockClear();
    renderPage(`/app/${SHOP_ID}/staff/mem_owner`, makeAuth('SHOP_OWNER'));
    expect(
      await screen.findByText(/Owners and Managers are not presented as cashiers/i),
    ).toBeInTheDocument();
    expect(memberSpy).not.toHaveBeenCalled();

    // Optional toggle fetches factual processed activity
    await userEvent.click(screen.getByRole('button', { name: 'View POS activity' }));
    await waitFor(() => {
      expect(memberSpy).toHaveBeenCalledTimes(1);
    });

    cleanup();

    // Hindi localization parity check
    await setAppLocale('hi');
    vi.spyOn(staffApi, 'getCashierAccountabilitySummaryApi').mockResolvedValue(sampleSummary);
    vi.spyOn(staffApi, 'getOperationalActivityApi').mockResolvedValue({
      period: sampleSummary.period,
      items: [],
      page: 1,
      limit: 8,
      total: 0,
      totalPages: 1,
    });
    renderPage(`/app/${SHOP_ID}/staff`, makeAuth('SHOP_OWNER'));
    expect(await screen.findByText('कैशियर परिचालन सारांश')).toBeInTheDocument();
  });
});
