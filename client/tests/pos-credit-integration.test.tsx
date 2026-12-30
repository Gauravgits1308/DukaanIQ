import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Permission, RefundDto, SaleDto, ShopRole } from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as customersApi from '../src/features/customers/api/customersApi';
import * as posApi from '../src/features/pos/api/posApi';
import { PaymentModal } from '../src/features/pos/components/PaymentModal';
import { POSCreditEligibilityPanel } from '../src/features/pos/components/POSCreditEligibilityPanel';
import { PaymentHistoryPage } from '../src/features/pos/pages/PaymentHistoryPage';
import { ReturnsRefundsPage } from '../src/features/pos/pages/ReturnsRefundsPage';
import { setAppLocale } from '../src/i18n';
import * as money from '../src/lib/money';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const SHOP_ID = 'shop_pos_e';
const CUST_ID = 'cust_pos_1';

const OWNER_PERMS: Permission[] = [
  'pos.sell',
  'pos.returns.create',
  'pos.refunds.process',
  'sales.read',
  'reports.read',
  'customers.read',
  'customers.credit.sell',
];

const RETURN_ONLY_PERMS: Permission[] = ['pos.returns.create', 'sales.read', 'customers.read'];

const CASHIER_PERMS: Permission[] = [
  'pos.sell',
  'sales.read',
  'customers.read',
  'customers.credit.sell',
];

const sampleSummaryEligible: customersApi.CustomerSummaryResponse = {
  id: CUST_ID,
  customerCode: 'CUST-0301',
  name: 'Ramesh Patel',
  phone: '9823011402',
  status: 'ACTIVE',
  credit: {
    creditEnabled: true,
    effectiveCreditLimitMinor: 1000000,
    effectiveCreditPeriodDays: 15,
    grossOutstandingMinor: 200000,
    unallocatedAdvanceMinor: 50000,
    netBalanceMinor: 150000,
    availableCreditMinor: 800000,
    isOverdue: false,
    overdueCount: 0,
    overdueAmountMinor: 0,
    canExtendCreditWithoutOverride: true,
  },
};

const sampleSplitSale: SaleDto = {
  id: 'sale_split_1',
  shopId: SHOP_ID,
  saleNumber: 'SL-2627-0001',
  invoiceId: 'inv_1',
  invoiceNumber: 'INV-2627-0001',
  cashierUserId: 'usr_1',
  cashierName: 'Owner',
  customerSnapshot: {
    name: 'Ramesh Patel',
    phone: '9823011402',
    state: 'Maharashtra',
    gstin: null,
  },
  gstMode: 'INCLUSIVE',
  taxConfigSnapshot: {
    scheme: 'REGULAR',
    gstRegistered: true,
    defaultGstPercent: 5,
    compositionRateBps: 0,
    enableRoundOff: false,
  },
  placeOfSupplyState: 'Maharashtra',
  items: [
    {
      lineId: 'line_1',
      productId: 'prod_1',
      variantId: null,
      name: 'Basmati Rice 10kg',
      sku: 'RICE-10',
      hsnCode: null,
      unitCode: 'bag',
      quantity: 1,
      returnedQuantity: 0,
      unitPriceMinor: 100000,
      mrpMinor: 100000,
      gstPercent: 5,
      taxInclusive: true,
      lineGrossMinor: 100000,
      lineDiscountMinor: 0,
      allocatedBillDiscountMinor: 0,
      taxableMinor: 95238,
      cgstMinor: 2381,
      sgstMinor: 2381,
      igstMinor: 0,
      lineTotalMinor: 100000,
    },
  ],
  subtotalMinor: 100000,
  totalDiscountMinor: 0,
  totalTaxableMinor: 95238,
  totalCgstMinor: 2381,
  totalSgstMinor: 2381,
  totalIgstMinor: 0,
  totalTaxMinor: 4762,
  roundOffMinor: 0,
  grandTotalMinor: 100000,
  paymentSummary: 'SPLIT',
  paymentStatus: 'PARTIAL',
  status: 'COMPLETED',
  notes: null,
  voidReason: null,
  completedAt: '2026-12-20T10:00:00.000Z',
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
    getMembershipForShop: () => ({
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

function renderWithRouter(
  element: React.ReactElement,
  routePath: string,
  initialEntry: string,
  opts?: { role?: ShopRole; permissions?: Permission[] },
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter([{ path: routePath, element }], {
    initialEntries: [initialEntry],
  });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider
          value={makeAuth(opts?.role ?? 'SHOP_OWNER', opts?.permissions ?? OWNER_PERMS)}
        >
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('Phase 20E — POS Credit Integration Frontend', () => {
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

  describe('POSCreditEligibilityPanel', () => {
    it('displays null credit limit honestly and separates gross outstanding from advance', async () => {
      vi.spyOn(customersApi, 'getCustomerSummaryApi').mockResolvedValue({
        ...sampleSummaryEligible,
        credit: {
          ...sampleSummaryEligible.credit,
          effectiveCreditLimitMinor: null,
          availableCreditMinor: 0,
          isOverdue: true,
          overdueCount: 2,
          overdueAmountMinor: 150000,
          canExtendCreditWithoutOverride: false,
        },
      });

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <ThemeProvider>
          <QueryClientProvider client={qc}>
            <POSCreditEligibilityPanel shopId={SHOP_ID} customerId={CUST_ID} />
          </QueryClientProvider>
        </ThemeProvider>,
      );

      expect(await screen.findByText('Not configured')).toBeInTheDocument();
      expect(screen.queryByText(/unlimited/i)).not.toBeInTheDocument();
      expect(screen.getByText('Credit Blocked')).toBeInTheDocument();
      expect(screen.getByText('₹2,000.00')).toBeInTheDocument();
      expect(screen.getByText('₹500.00')).toBeInTheDocument();
      expect(screen.getByText(/Credit overrides are inactive/i)).toBeInTheDocument();
    });
  });

  describe('PaymentModal (CREDIT & SPLIT + CREDIT)', () => {
    it('blocks CREDIT without linked customer and hides CREDIT tab without permission', async () => {
      const onConfirm = vi.fn();
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      const noPerm = render(
        <ThemeProvider>
          <QueryClientProvider client={qc}>
            <PaymentModal
              open
              onClose={vi.fn()}
              grandTotalMinor={100000}
              customerName="Walk-in Customer"
              canSellCredit={false}
              submitting={false}
              errorMessage={null}
              onConfirm={onConfirm}
            />
          </QueryClientProvider>
        </ThemeProvider>,
      );
      expect(screen.queryByRole('button', { name: /Credit \/ Udhaar/i })).not.toBeInTheDocument();
      noPerm.unmount();

      render(
        <ThemeProvider>
          <QueryClientProvider client={qc}>
            <PaymentModal
              open
              onClose={vi.fn()}
              grandTotalMinor={100000}
              customerName="Walk-in Customer"
              shopId={SHOP_ID}
              selectedCustomerId={null}
              canSellCredit
              submitting={false}
              errorMessage={null}
              onConfirm={onConfirm}
            />
          </QueryClientProvider>
        </ThemeProvider>,
      );

      await userEvent.click(screen.getByRole('button', { name: /Credit \/ Udhaar/i }));
      expect(
        screen.getByText(/Select a saved shop customer before recording/i),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Confirm & Generate Bill/i })).toBeDisabled();
    });

    it('submits exact paise for full CREDIT and SPLIT + CREDIT with confirmation', async () => {
      vi.spyOn(customersApi, 'getCustomerSummaryApi').mockResolvedValue(sampleSummaryEligible);
      const onConfirm = vi.fn();
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const user = userEvent.setup();

      const view = render(
        <ThemeProvider>
          <QueryClientProvider client={qc}>
            <PaymentModal
              open
              onClose={vi.fn()}
              grandTotalMinor={100000}
              customerName="Ramesh Patel"
              shopId={SHOP_ID}
              selectedCustomerId={CUST_ID}
              canSellCredit
              submitting={false}
              errorMessage={null}
              onConfirm={onConfirm}
            />
          </QueryClientProvider>
        </ThemeProvider>,
      );

      await user.click(screen.getByRole('button', { name: /Credit \/ Udhaar/i }));
      expect(await screen.findByText('Eligible')).toBeInTheDocument();
      await user.click(screen.getByLabelText(/I confirm this Credit \/ Udhaar sale/i));
      await user.click(screen.getByRole('button', { name: /Confirm & Generate Bill/i }));
      expect(onConfirm).toHaveBeenCalledWith([{ method: 'CREDIT', amountMinor: 100000 }]);

      await user.click(screen.getByRole('button', { name: /^Split$/i }));
      const creditButtons = screen.getAllByRole('button', { name: /Credit \/ Udhaar/i });
      await user.click(creditButtons[creditButtons.length - 1]!);
      const firstInput = screen.getByLabelText(/First Payment Part/i);
      await user.clear(firstInput);
      await user.type(firstInput, '400.25');
      await user.click(screen.getByLabelText(/I confirm this Credit \/ Udhaar sale/i));
      await user.click(screen.getByRole('button', { name: /Confirm & Generate Bill/i }));

      expect(onConfirm).toHaveBeenLastCalledWith([
        { method: 'CASH', amountMinor: 40025, tenderedMinor: 40025 },
        { method: 'CREDIT', amountMinor: 59975 },
      ]);
      view.unmount();
    });
  });

  describe('ReturnsRefundsPage (Credit & Split-Sale Returns)', () => {
    it('enforces pos.refunds.process separation and renders dual server-confirmed settlements', async () => {
      vi.spyOn(posApi, 'listSalesApi').mockResolvedValue({
        items: [sampleSplitSale],
        page: 1,
        limit: 50,
        total: 1,
        totalPages: 1,
      });
      vi.spyOn(posApi, 'getSaleDetailsApi').mockResolvedValue({
        sale: sampleSplitSale,
        invoice: null,
        payments: [
          {
            id: 'p_upi',
            shopId: SHOP_ID,
            saleId: sampleSplitSale.id,
            invoiceNumber: sampleSplitSale.invoiceNumber,
            method: 'UPI',
            verificationSource: 'MANUAL_ENTRY',
            status: 'RECORDED_MANUAL',
            amountMinor: 40000,
            tenderedMinor: null,
            changeDueMinor: 0,
            refundedAmountMinor: 0,
            reference: 'UTR1',
            recordedByName: 'Owner',
            paidAt: '2026-12-20T10:00:00.000Z',
          },
          {
            id: 'p_cr',
            shopId: SHOP_ID,
            saleId: sampleSplitSale.id,
            invoiceNumber: sampleSplitSale.invoiceNumber,
            method: 'CREDIT',
            verificationSource: 'CREDIT_ACCOUNT',
            status: 'RECORDED_CREDIT',
            amountMinor: 60000,
            tenderedMinor: null,
            changeDueMinor: 0,
            refundedAmountMinor: 0,
            reference: null,
            recordedByName: 'Owner',
            paidAt: '2026-12-20T10:00:00.000Z',
          },
        ],
        returns: [],
        refunds: [],
      });

      const retRefunds: RefundDto[] = [
        {
          id: 'ref_kh',
          shopId: SHOP_ID,
          saleId: sampleSplitSale.id,
          returnId: 'ret_1',
          paymentId: null,
          refundReference: 'RF-KH-1',
          method: 'KHATA_ADJUSTMENT',
          status: 'APPLIED_TO_KHATA',
          amountMinor: 60000,
          externalRef: null,
          processedByName: 'Owner',
          processedAt: '2026-12-21T10:00:00.000Z',
        },
        {
          id: 'ref_adv',
          shopId: SHOP_ID,
          saleId: sampleSplitSale.id,
          returnId: 'ret_1',
          paymentId: null,
          refundReference: 'RF-ADV-1',
          method: 'CUSTOMER_ADVANCE',
          status: 'SUCCEEDED',
          amountMinor: 40000,
          externalRef: null,
          processedByName: 'Owner',
          processedAt: '2026-12-21T10:00:00.000Z',
        },
      ];
      const retSpy = vi.spyOn(posApi, 'createReturnApi').mockResolvedValue({
        returnRecord: {
          id: 'ret_1',
          shopId: SHOP_ID,
          saleId: sampleSplitSale.id,
          invoiceId: 'inv_1',
          returnNumber: 'RET-2627-0001',
          items: [],
          reasonCode: 'CUSTOMER_RETURN',
          notes: null,
          totalRefundMinor: 100000,
          totalTaxReversalMinor: 4762,
          processedByName: 'Owner',
          createdAt: '2026-12-21T10:00:00.000Z',
        },
        refundRecord: retRefunds[0]!,
        refunds: retRefunds,
        replayed: false,
      });

      const user = userEvent.setup();
      // Manager with pos.returns.create ONLY cannot pick payout or CUSTOMER_ADVANCE
      const restricted = renderWithRouter(
        <ReturnsRefundsPage />,
        '/app/:shopId/returns',
        `/app/${SHOP_ID}/returns?saleId=${sampleSplitSale.id}`,
        { role: 'MANAGER', permissions: RETURN_ONLY_PERMS },
      );
      expect(
        await screen.findByText(/Your role can apply Khata-only return adjustments/i),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/Excess Return Settlement/i)).not.toBeInTheDocument();
      restricted.unmount();

      // Owner with pos.refunds.process picks CUSTOMER_ADVANCE and sees dual refunds[]
      renderWithRouter(
        <ReturnsRefundsPage />,
        '/app/:shopId/returns',
        `/app/${SHOP_ID}/returns?saleId=${sampleSplitSale.id}`,
      );
      expect(
        await screen.findByText(/Priority 1: Outstanding Khata receivable/i),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Select Full Return/i }));
      await user.selectOptions(
        screen.getByLabelText(/Excess Return Settlement/i),
        'CUSTOMER_ADVANCE',
      );
      await user.click(screen.getByLabelText(/I confirm the selected return items/i));
      await user.click(screen.getByRole('button', { name: /Confirm Return/i }));

      await waitFor(() => {
        expect(retSpy).toHaveBeenCalledWith(
          SHOP_ID,
          sampleSplitSale.id,
          expect.objectContaining({
            refundMethod: 'CUSTOMER_ADVANCE',
            excessRefundSettlement: 'CUSTOMER_ADVANCE',
          }),
          expect.stringMatching(/^ret_/),
        );
      });
      expect(await screen.findByText('Server-Confirmed Return Settlements')).toBeInTheDocument();
      expect(screen.getByText('RF-KH-1')).toBeInTheDocument();
      expect(screen.getByText('RF-ADV-1')).toBeInTheDocument();
    });
  });

  describe('PaymentHistoryPage (Phase 19D.3 summary separation & CREDIT filter)', () => {
    it('displays separate collected/credit/refund/Khata/advance totals, CREDIT filter, and Cashier scope', async () => {
      const listSpy = vi.spyOn(posApi, 'listPaymentsApi').mockResolvedValue({
        items: [],
        summary: {
          totalSalesMinor: 100000,
          collectedMinor: 40000,
          cashMinor: 10000,
          upiMinor: 30000,
          cardMinor: 0,
          creditMinor: 60000,
          refundsMinor: 25000,
          refundPayoutsMinor: 5000,
          khataAdjustmentsMinor: 15000,
          customerAdvancesMinor: 5000,
          pendingMinor: 60000,
        },
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      });
      const csvSpy = vi
        .spyOn(posApi, 'exportPaymentsCsvApi')
        .mockResolvedValue('Invoice,Amount (INR)\nINV-1,400.00');
      const dlSpy = vi.spyOn(money, 'downloadCsvText').mockImplementation(() => {});

      const user = userEvent.setup();
      renderWithRouter(
        <PaymentHistoryPage />,
        '/app/:shopId/sales/payments',
        `/app/${SHOP_ID}/sales/payments`,
      );

      expect(await screen.findByText('₹1,000.00')).toBeInTheDocument();
      expect(screen.getByText('₹400.00')).toBeInTheDocument();
      expect(screen.getAllByText('₹600.00').length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText('₹150.00')).toBeInTheDocument();
      expect(screen.getAllByText('₹50.00').length).toBeGreaterThanOrEqual(2);

      await user.click(screen.getByRole('button', { name: /Credit \/ Udhaar/i }));
      await waitFor(() => {
        expect(listSpy).toHaveBeenCalledWith(
          SHOP_ID,
          expect.objectContaining({ method: 'CREDIT' }),
        );
      });

      await user.click(screen.getByRole('button', { name: /Export Ledger/i }));
      await waitFor(() => {
        expect(csvSpy).toHaveBeenCalledWith(SHOP_ID);
        expect(dlSpy).toHaveBeenCalled();
      });

      cleanup();
      renderWithRouter(
        <PaymentHistoryPage />,
        '/app/:shopId/sales/payments',
        `/app/${SHOP_ID}/sales/payments`,
        { role: 'CASHIER', permissions: CASHIER_PERMS },
      );
      expect(
        await screen.findByText(/refund totals reflect only refunds processed by your account/i),
      ).toBeInTheDocument();
    });
  });
});
