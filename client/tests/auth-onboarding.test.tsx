import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import { LoginPage } from '../src/features/auth/pages/LoginPage';
import { RegisterPage } from '../src/features/auth/pages/RegisterPage';
import { OnboardingProvider } from '../src/features/onboarding/context/OnboardingProvider';
import { BusinessSetupPage } from '../src/features/onboarding/pages/BusinessSetupPage';
import { OnboardingCompletePage } from '../src/features/onboarding/pages/OnboardingCompletePage';
import { ShopCreationPage } from '../src/features/onboarding/pages/ShopCreationPage';
import { ApiClientError } from '../src/lib/apiClient';
import * as shopApi from '../src/features/shops/api/shopApi';

function makeAuthValue(overrides?: Partial<AuthContextValue>): AuthContextValue {
  return {
    status: 'unauthenticated',
    user: null,
    memberships: [],
    verificationDeliveryConfigured: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    addCreatedShop: vi.fn(),
    getMembershipForShop: () => undefined,
    hasPermission: () => false,
    ...overrides,
  };
}

describe('Authentication & Onboarding UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows validation errors on RegisterPage when fields are empty or passwords mismatch', async () => {
    const user = userEvent.setup();
    const authValue = makeAuthValue();
    const router = createMemoryRouter([{ path: '/auth/register', element: <RegisterPage /> }], {
      initialEntries: ['/auth/register'],
    });

    render(
      <AuthContext.Provider value={authValue}>
        <RouterProvider router={router} />
      </AuthContext.Provider>,
    );

    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText(/full name must be at least 2 characters/i)).toBeInTheDocument();
    expect(await screen.findByText(/valid email/i)).toBeInTheDocument();
    expect(authValue.register).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/full name/i), 'Rajesh Sharma');
    await user.type(screen.getByLabelText(/email address/i), 'rajesh@example.com');
    await user.type(screen.getByLabelText(/^password \*/i), 'StrongPass1');
    await user.type(screen.getByLabelText(/confirm password/i), 'DifferentPass2');
    await user.click(screen.getByLabelText(/terms of service/i));
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText(/passwords do not match/i)).toBeInTheDocument();
    expect(authValue.register).not.toHaveBeenCalled();
  });

  it('displays API error messages on LoginPage when credentials fail', async () => {
    const user = userEvent.setup();
    const loginMock = vi
      .fn()
      .mockRejectedValue(
        new ApiClientError('Invalid email or password.', 401, 'INVALID_CREDENTIALS'),
      );
    const authValue = makeAuthValue({ login: loginMock });

    const router = createMemoryRouter([{ path: '/auth/login', element: <LoginPage /> }], {
      initialEntries: ['/auth/login'],
    });

    render(
      <AuthContext.Provider value={authValue}>
        <RouterProvider router={router} />
      </AuthContext.Provider>,
    );

    await user.type(screen.getByLabelText(/email address/i), 'wrong@example.com');
    await user.type(screen.getByLabelText(/^password \*/i), 'WrongPass1');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
  });

  it('preserves onboarding state across steps and redirects to completion only after final submit', async () => {
    const user = userEvent.setup();
    const createdShopResponse = {
      shop: {
        id: 'shop_123',
        name: 'Gupta Kirana Store',
        slug: 'gupta-kirana-store-abc123',
        ownerUserId: 'user_1',
        shopType: 'KIRANA_GENERAL' as const,
        businessCategory: 'GROCERIES_STAPLES' as const,
        contactPhone: '9876543210',
        contactEmail: 'gupta@example.com',
        address: 'Shop 12, Main Road',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411038',
        gstin: null,
        billingPreference: 'THERMAL_WHATSAPP' as const,
        taxConfig: 'NON_GST' as const,
        currency: 'INR' as const,
        openingHours: '07:00 AM - 10:00 PM',
        weeklySchedule: 'Open all 7 days',
        onboardingStatus: 'COMPLETED' as const,
        status: 'ACTIVE' as const,
        createdAt: '2026-12-26T06:00:00.000Z',
        updatedAt: '2026-12-26T06:00:00.000Z',
      },
      membership: {
        id: 'mem_1',
        userId: 'user_1',
        shopId: 'shop_123',
        role: 'SHOP_OWNER' as const,
        status: 'ACTIVE' as const,
        permissions: ['dashboard.read' as const, 'shop.read' as const],
      },
    };
    const createSpy = vi.spyOn(shopApi, 'createShopApi').mockResolvedValue(createdShopResponse);
    const addCreatedShop = vi.fn();

    const authValue = makeAuthValue({
      status: 'authenticated',
      user: {
        id: 'user_1',
        name: 'Amit Gupta',
        email: 'gupta@example.com',
        phone: '9876543210',
        accountStatus: 'ACTIVE',
        emailVerified: false,
        phoneVerified: false,
        createdAt: '2026-12-26T06:00:00.000Z',
        updatedAt: '2026-12-26T06:00:00.000Z',
      },
      addCreatedShop,
    });

    const router = createMemoryRouter(
      [
        { path: '/onboarding/shop', element: <ShopCreationPage /> },
        { path: '/onboarding/business-setup', element: <BusinessSetupPage /> },
        { path: '/onboarding/complete', element: <OnboardingCompletePage /> },
      ],
      { initialEntries: ['/onboarding/shop'] },
    );

    render(
      <AuthContext.Provider value={authValue}>
        <OnboardingProvider>
          <RouterProvider router={router} />
        </OnboardingProvider>
      </AuthContext.Provider>,
    );

    await user.type(screen.getByLabelText(/shop name/i), 'Gupta Kirana Store');
    await user.type(screen.getByLabelText(/shop address/i), 'Shop 12, Main Road');
    await user.type(screen.getByLabelText(/city/i), 'Pune');
    await user.type(screen.getByLabelText(/pin code/i), '411038');
    await user.click(screen.getByRole('button', { name: /continue to setup/i }));

    // Shop must NOT be created before final submission
    expect(createSpy).not.toHaveBeenCalled();
    expect(await screen.findByText(/configure billing & store preferences/i)).toBeInTheDocument();
    expect(screen.getByText('Gupta Kirana Store')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /complete setup & create shop/i }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(addCreatedShop).toHaveBeenCalledWith(createdShopResponse);
    expect(await screen.findByText(/your shop is ready on dukaaniq/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to dashboard/i })).toHaveAttribute(
      'href',
      '/app/shop_123/dashboard',
    );
  });
});
