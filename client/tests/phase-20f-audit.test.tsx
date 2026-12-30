import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/features/auth/api/authApi';
import { AuthProvider } from '../src/features/auth/context/AuthProvider';
import { useAuth } from '../src/features/auth/context/authContext';
import { en } from '../src/i18n/locales/en';
import { hi } from '../src/i18n/locales/hi';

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

function LogoutProbe() {
  const { status, logout } = useAuth();
  return (
    <div>
      <span data-testid="auth-status">{status}</span>
      <button type="button" onClick={() => void logout()}>
        Logout
      </button>
    </div>
  );
}

describe('Phase 20F — Final Audit Regressions', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('maintains 100% EN/HI translation key parity across the entire application', () => {
    const enKeys = flattenKeys(en as unknown as Record<string, unknown>);
    const hiKeys = flattenKeys(hi as unknown as Record<string, unknown>);
    expect(hiKeys).toEqual(enKeys);
  });

  it('clears TanStack Query cache on logout to prevent cross-user financial data leaks', async () => {
    vi.spyOn(authApi, 'refreshApi').mockResolvedValue({
      accessToken: 'tok_1',
      expiresInSeconds: 900,
      user: {
        id: 'usr_1',
        name: 'Owner',
        email: 'owner@example.com',
        phone: '9876543210',
        isEmailVerified: true,
        isPhoneVerified: true,
        status: 'ACTIVE',
        preferredLanguage: 'en',
        preferredTheme: 'light',
        createdAt: '2026-12-01T00:00:00.000Z',
      },
      memberships: [],
      verificationDeliveryConfigured: false,
    });
    vi.spyOn(authApi, 'logoutApi').mockResolvedValue(undefined);

    const queryClient = new QueryClient();
    queryClient.setQueryData(['customers', 'shop_1', 'ledger', 'cust_1'], { secret: 12345 });
    expect(queryClient.getQueryData(['customers', 'shop_1', 'ledger', 'cust_1'])).toBeDefined();

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LogoutProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    });

    await userEvent.click(screen.getByRole('button', { name: 'Logout' }));

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    });
    expect(queryClient.getQueryData(['customers', 'shop_1', 'ledger', 'cust_1'])).toBeUndefined();
  });

  it('clears TanStack Query cache when session refresh fails (expired/invalid session)', async () => {
    vi.spyOn(authApi, 'refreshApi').mockRejectedValue(new Error('Refresh expired'));

    const queryClient = new QueryClient();
    queryClient.setQueryData(['pos', 'shop_1', 'payments'], { totalSalesMinor: 999999 });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LogoutProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    });
    expect(queryClient.getQueryData(['pos', 'shop_1', 'payments'])).toBeUndefined();
  });
});
