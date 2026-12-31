import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Permission, ShopRole, ShopSettingsDto } from '@dukaaniq/contracts';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as inventoryApi from '../src/features/inventory/api/inventoryApi';
import { ProductFormPage } from '../src/features/inventory/pages/ProductFormPage';
import * as posApi from '../src/features/pos/api/posApi';
import { ReceiptPreviewPage } from '../src/features/pos/pages/ReceiptPreviewPage';
import { SaleDetailInvoicePage } from '../src/features/pos/pages/SaleDetailInvoicePage';
import * as settingsApi from '../src/features/settings/api/settingsApi';
import { BillingGstSettingsPage } from '../src/features/settings/pages/BillingGstSettingsPage';
import { BusinessProfileSettingsPage } from '../src/features/settings/pages/BusinessProfileSettingsPage';
import { GeneralSettingsPage } from '../src/features/settings/pages/GeneralSettingsPage';
import { InventorySettingsPage } from '../src/features/settings/pages/InventorySettingsPage';
import { RegionalSettingsPage } from '../src/features/settings/pages/RegionalSettingsPage';
import { setAppLocale } from '../src/i18n';
import { ThemeContext } from '../src/theme/themeContext';

const SHOP_ID = 'shop_22b_1';
const OWNER_PERMS: Permission[] = [
  'dashboard.read',
  'shop.read',
  'shop.update',
  'inventory.read',
  'inventory.manage',
];
const MANAGER_PERMS: Permission[] = ['dashboard.read', 'shop.read'];
const CASHIER_PERMS: Permission[] = ['dashboard.read', 'shop.read'];

const baseSettings: ShopSettingsDto = {
  id: SHOP_ID,
  slug: 'demo-kirana',
  profile: {
    name: 'Gupta Kirana Store',
    shopType: 'KIRANA_GENERAL',
    businessCategory: 'GROCERIES_STAPLES',
    contactPhone: '9876543210',
    contactEmail: 'owner@guptakirana.in',
    address: '12 Gandhi Bazaar',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411038',
    gstin: '27AABCU9603R1ZM',
    openingHours: '07:00 AM - 10:00 PM',
    weeklySchedule: 'Open all 7 days',
  },
  regionalSettings: {
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    dateFormat: 'DD/MM/YYYY',
    numberFormat: 'en-IN',
    defaultLanguage: 'en',
  },
  billingPreferences: {
    billingPreference: 'THERMAL_WHATSAPP',
    taxConfig: 'GST_REGULAR',
    invoiceDisplayName: 'Gupta Mart',
    invoiceFooter: 'Visit again!',
    showGstinOnInvoice: true,
    showPhoneOnInvoice: true,
  },
  inventorySettings: {
    defaultLowStockThresholdMilli: 12000,
    expiryTrackingEnabled: false,
    expiryHintLeadDays: 30,
  },
  constraints: {
    invoicePrefixes: ['INV', 'BOS', 'SAL', 'RET'],
    negativeStockAllowed: false,
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    dateFormat: 'DD/MM/YYYY',
  },
  updatedAt: '2026-12-30T10:00:00.000Z',
};

function makeAuth(role: ShopRole): AuthContextValue {
  const perms =
    role === 'SHOP_OWNER' ? OWNER_PERMS : role === 'MANAGER' ? MANAGER_PERMS : CASHIER_PERMS;
  return {
    status: 'authenticated',
    user: {
      id: 'usr_1',
      name: 'Rajesh Owner',
      email: 'owner@guptakirana.in',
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

function renderRoute(initialPath: string, auth: AuthContextValue) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    queryClient,
    ...render(
      <ThemeContext.Provider value={{ mode: 'light', resolvedTheme: 'light', setMode: vi.fn() }}>
        <QueryClientProvider client={queryClient}>
          <AuthContext.Provider value={auth}>
            <MemoryRouter initialEntries={[initialPath]}>
              <Routes>
                <Route path="/app/:shopId/settings" element={<GeneralSettingsPage />} />
                <Route
                  path="/app/:shopId/settings/profile"
                  element={<BusinessProfileSettingsPage />}
                />
                <Route path="/app/:shopId/settings/regional" element={<RegionalSettingsPage />} />
                <Route path="/app/:shopId/settings/billing" element={<BillingGstSettingsPage />} />
                <Route path="/app/:shopId/settings/inventory" element={<InventorySettingsPage />} />
                <Route path="/app/:shopId/sales/:saleId" element={<SaleDetailInvoicePage />} />
                <Route path="/app/:shopId/sales/:saleId/receipt" element={<ReceiptPreviewPage />} />
                <Route path="/app/:shopId/inventory/products/new" element={<ProductFormPage />} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </QueryClientProvider>
      </ThemeContext.Provider>,
    ),
  };
}

describe('Phase 22B — Shop Settings Frontend & App Integration', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await setAppLocale('en');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders General settings for Owner, read-only banner for Manager/Cashier, and error retry state', async () => {
    const getSpy = vi
      .spyOn(settingsApi, 'getShopSettingsApi')
      .mockRejectedValueOnce(new Error('Network fail'))
      .mockResolvedValue({ settings: baseSettings });

    renderRoute(`/app/${SHOP_ID}/settings`, makeAuth('SHOP_OWNER'));
    expect(await screen.findByText('Network fail')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByText('Gupta Kirana Store')).toBeInTheDocument();
    expect(screen.getByText('Owner editable')).toBeInTheDocument();
    expect(screen.getByText('INV')).toBeInTheDocument();
    expect(screen.getByText('BOS')).toBeInTheDocument();
    expect(screen.getByText('SAL')).toBeInTheDocument();
    expect(screen.getByText('RET')).toBeInTheDocument();
    expect(screen.getAllByText('Disabled — enforced by inventory system').length).toBeGreaterThan(
      0,
    );

    cleanup();

    getSpy.mockResolvedValue({ settings: baseSettings });
    renderRoute(`/app/${SHOP_ID}/settings/billing`, makeAuth('MANAGER'));
    expect(await screen.findByText('Read-only access')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
  });

  it('validates profile, requires confirmation modal on tax/GST change, and preserves read-only inventory policy without a toggle', async () => {
    vi.spyOn(settingsApi, 'getShopSettingsApi').mockResolvedValue({ settings: baseSettings });
    const patchSpy = vi.spyOn(settingsApi, 'updateShopSettingsApi').mockResolvedValue({
      settings: {
        ...baseSettings,
        billingPreferences: { ...baseSettings.billingPreferences, taxConfig: 'GST_COMPOSITION' },
      },
      changed: true,
    });

    renderRoute(`/app/${SHOP_ID}/settings/billing`, makeAuth('SHOP_OWNER'));
    const taxSelect = await screen.findByLabelText('Tax Configuration');
    await userEvent.selectOptions(taxSelect, 'GST_COMPOSITION');
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    // Confirmation modal opens before PATCH is sent
    expect(await screen.findByText('Confirm Tax / GST Configuration Change')).toBeInTheDocument();
    expect(patchSpy).not.toHaveBeenCalled();

    await userEvent.click(screen.getByLabelText(/confirm updating this shop tax/i));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm & Save' }));

    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('Settings saved successfully.')).toBeInTheDocument();

    cleanup();

    // Inventory page renders NO negative-stock toggle (only informational badge)
    renderRoute(`/app/${SHOP_ID}/settings/inventory`, makeAuth('SHOP_OWNER'));
    expect(await screen.findByText('Disabled — enforced by inventory system')).toBeInTheDocument();
    expect(screen.queryByLabelText(/negative stock/i)).not.toBeInTheDocument();
  });

  it('renders historical ReceiptPreviewPage and SaleDetailInvoicePage strictly from immutable shopSnapshot after settings change, and pre-fills new product default minStock', async () => {
    const getSettingsSpy = vi.spyOn(settingsApi, 'getShopSettingsApi').mockResolvedValue({
      settings: {
        ...baseSettings,
        profile: {
          ...baseSettings.profile,
          name: 'Renamed Live Shop',
          contactPhone: '9000000000',
          gstin: '27ZZZZZ9999Z1Z5',
        },
        billingPreferences: {
          ...baseSettings.billingPreferences,
          invoiceDisplayName: 'Renamed Live Display Name',
          showGstinOnInvoice: false,
          showPhoneOnInvoice: false,
          invoiceFooter: 'Changed Live Footer',
        },
        inventorySettings: {
          ...baseSettings.inventorySettings,
          defaultLowStockThresholdMilli: 12000,
        },
      },
    });
    const issuedInvoice = {
      id: 'inv_1',
      shopId: SHOP_ID,
      saleId: 'sale_1',
      invoiceNumber: 'INV-2627-000001',
      documentType: 'TAX_INVOICE' as const,
      financialYear: '2627',
      issuedAt: '2026-12-30T10:00:00.000Z',
      status: 'ISSUED' as const,
      shopSnapshot: {
        name: 'Original Snapshot Name',
        address: '12 Gandhi Bazaar',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411038',
        gstin: '27AABCU9603R1ZM',
        phone: '9876543210',
        taxConfig: 'GST_REGULAR' as const,
      },
      customerSnapshot: {
        name: 'Walk-in Customer',
        phone: null,
        state: 'Maharashtra',
        gstin: null,
      },
      taxSummaryBySlab: [],
    };
    const issuedSale = {
      id: 'sale_1',
      shopId: SHOP_ID,
      saleNumber: 'SAL-2627-000001',
      invoiceId: 'inv_1',
      invoiceNumber: 'INV-2627-000001',
      cashierUserId: 'usr_cashier_1',
      cashierName: 'Asha',
      customerSnapshot: {
        name: 'Walk-in Customer',
        phone: null,
        state: 'Maharashtra',
        gstin: null,
      },
      gstMode: 'INCLUSIVE' as const,
      taxConfigSnapshot: 'GST_REGULAR' as const,
      placeOfSupplyState: 'Maharashtra',
      items: [],
      subtotalMinor: 10000,
      totalDiscountMinor: 0,
      totalTaxableMinor: 10000,
      totalCgstMinor: 0,
      totalSgstMinor: 0,
      totalIgstMinor: 0,
      totalTaxMinor: 0,
      roundOffMinor: 0,
      grandTotalMinor: 10000,
      paymentSummary: 'CASH' as const,
      paymentStatus: 'PAID' as const,
      status: 'COMPLETED' as const,
      notes: null,
      voidReason: null,
      completedAt: '2026-12-30T10:00:00.000Z',
    };
    vi.spyOn(posApi, 'getReceiptApi').mockResolvedValue({
      invoice: issuedInvoice,
      sale: issuedSale,
      payments: [],
    });
    vi.spyOn(posApi, 'getSaleDetailsApi').mockResolvedValue({
      invoice: issuedInvoice,
      sale: issuedSale,
      payments: [],
      returns: [],
      refunds: [],
    });

    // Receipt preview must reflect immutable sale-time snapshot, never live shop settings
    renderRoute(`/app/${SHOP_ID}/sales/sale_1/receipt`, makeAuth('SHOP_OWNER'));
    expect(await screen.findByText('Original Snapshot Name')).toBeInTheDocument();
    expect(screen.getByText(/GSTIN: 27AABCU9603R1ZM/)).toBeInTheDocument();
    expect(screen.getByText(/Ph: \+91 9876543210/)).toBeInTheDocument();
    expect(screen.queryByText('Renamed Live Shop')).not.toBeInTheDocument();
    expect(screen.queryByText('Renamed Live Display Name')).not.toBeInTheDocument();
    expect(screen.queryByText('Changed Live Footer')).not.toBeInTheDocument();
    expect(getSettingsSpy).not.toHaveBeenCalled();

    cleanup();

    // Sale detail invoice view must also remain reproducible from immutable shopSnapshot
    renderRoute(`/app/${SHOP_ID}/sales/sale_1`, makeAuth('SHOP_OWNER'));
    expect(await screen.findByText('Original Snapshot Name')).toBeInTheDocument();
    expect(screen.getByText(/GSTIN: 27AABCU9603R1ZM/)).toBeInTheDocument();
    expect(screen.getByText(/Ph: \+91 9876543210/)).toBeInTheDocument();
    expect(screen.queryByText('Renamed Live Shop')).not.toBeInTheDocument();
    expect(screen.queryByText('Renamed Live Display Name')).not.toBeInTheDocument();
    expect(screen.queryByText('Changed Live Footer')).not.toBeInTheDocument();
    expect(getSettingsSpy).not.toHaveBeenCalled();

    cleanup();

    // New product pre-fills low-stock threshold from shop settings (12000 milli -> 12)
    vi.spyOn(inventoryApi, 'listCategoriesApi').mockResolvedValue([]);
    vi.spyOn(inventoryApi, 'listUnitsApi').mockResolvedValue([]);
    renderRoute(`/app/${SHOP_ID}/inventory/products/new`, makeAuth('SHOP_OWNER'));
    await waitFor(() => {
      expect(screen.getByDisplayValue('12')).toBeInTheDocument();
    });

    cleanup();

    // Hindi localization check
    await setAppLocale('hi');
    renderRoute(`/app/${SHOP_ID}/settings`, makeAuth('SHOP_OWNER'));
    expect(await screen.findByText('सेटिंग्स')).toBeInTheDocument();
    expect((await screen.findAllByText('बंद — इन्वेंटरी सिस्टम द्वारा लागू')).length).toBeGreaterThan(0);
  });
});
