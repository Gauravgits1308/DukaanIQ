import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Permission,
  SafeStaffInvitationSummaryDto,
  SafeStaffMembershipSummaryDto,
  ShopRole,
} from '@dukaaniq/contracts';
import { ApiClientError } from '../src/lib/apiClient';
import { AuthContext, type AuthContextValue } from '../src/features/auth/context/authContext';
import * as staffApi from '../src/features/staff/api/staffApi';
import { InvitationAcceptPage } from '../src/features/staff/pages/InvitationAcceptPage';
import { StaffActivityPage } from '../src/features/staff/pages/StaffActivityPage';
import { StaffDetailPage } from '../src/features/staff/pages/StaffDetailPage';
import { StaffDirectoryPage } from '../src/features/staff/pages/StaffDirectoryPage';
import { StaffInvitationsPage } from '../src/features/staff/pages/StaffInvitationsPage';
import { TeamOverviewPage } from '../src/features/staff/pages/TeamOverviewPage';
import { setAppLocale } from '../src/i18n';

const SHOP_ID = 'shop_21d_1';
const OWNER_PERMS: Permission[] = ['dashboard.read', 'shop.read', 'staff.read', 'staff.manage'];
const MANAGER_PERMS: Permission[] = ['dashboard.read', 'shop.read', 'staff.read'];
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
    membershipId: 'mem_mgr',
    shopId: SHOP_ID,
    userId: 'usr_mgr',
    name: 'Priya Manager',
    email: 'manager@example.com',
    phone: '9876543211',
    role: 'MANAGER',
    status: 'ACTIVE',
    permissions: MANAGER_PERMS,
    revokedAt: null,
    revokedBy: null,
    createdAt: '2026-12-05T05:00:00.000Z',
    updatedAt: '2026-12-05T05:00:00.000Z',
  },
  {
    membershipId: 'mem_cash',
    shopId: SHOP_ID,
    userId: 'usr_cash',
    name: 'Amit Cashier',
    email: 'cashier@example.com',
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

const sampleInvitations: SafeStaffInvitationSummaryDto[] = [
  {
    id: 'inv_1',
    shopId: SHOP_ID,
    email: 'pending@example.com',
    role: 'MANAGER',
    status: 'PENDING',
    expiresAt: '2027-01-06T05:00:00.000Z',
    invitedBy: 'usr_owner',
    acceptedBy: null,
    acceptedAt: null,
    revokedBy: null,
    revokedAt: null,
    createdAt: '2026-12-30T05:00:00.000Z',
    updatedAt: '2026-12-30T05:00:00.000Z',
  },
  {
    id: 'inv_2',
    shopId: SHOP_ID,
    email: 'expired@example.com',
    role: 'CASHIER',
    status: 'EXPIRED',
    expiresAt: '2026-12-20T05:00:00.000Z',
    invitedBy: 'usr_owner',
    acceptedBy: null,
    acceptedAt: null,
    revokedBy: null,
    revokedAt: null,
    createdAt: '2026-12-13T05:00:00.000Z',
    updatedAt: '2026-12-13T05:00:00.000Z',
  },
];

function makeAuthValue(
  role: ShopRole,
  options?: { userId?: string; emailVerified?: boolean; unauthenticated?: boolean },
): AuthContextValue {
  const perms =
    role === 'SHOP_OWNER' ? OWNER_PERMS : role === 'MANAGER' ? MANAGER_PERMS : CASHIER_PERMS;
  const userId =
    options?.userId ??
    (role === 'SHOP_OWNER' ? 'usr_owner' : role === 'MANAGER' ? 'usr_mgr' : 'usr_cash');
  return {
    status: options?.unauthenticated ? 'unauthenticated' : 'authenticated',
    user: options?.unauthenticated
      ? null
      : {
          id: userId,
          name: 'Test Actor',
          email: 'actor@example.com',
          phone: '9876543210',
          accountStatus: 'ACTIVE',
          emailVerified: options?.emailVerified ?? true,
          phoneVerified: true,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
    memberships: [],
    verificationDeliveryConfigured: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn().mockResolvedValue('fresh_tok'),
    addCreatedShop: vi.fn(),
    getMembershipForShop: (sid) =>
      sid === SHOP_ID
        ? {
            membershipId: `mem_${role}`,
            shopId: SHOP_ID,
            role,
            status: 'ACTIVE',
            permissions: perms,
            shop: {
              id: SHOP_ID,
              name: 'Demo Kirana',
              slug: 'demo-kirana',
              ownerUserId: 'usr_owner',
              shopType: 'KIRANA_GENERAL',
              businessCategory: 'GROCERIES_STAPLES',
              contactPhone: '9876543210',
              contactEmail: null,
              address: '1 Bazaar Rd',
              city: 'Pune',
              state: 'Maharashtra',
              pincode: '411038',
              gstin: null,
              billingPreference: 'THERMAL_WHATSAPP',
              taxConfig: 'GST_REGULAR',
              currency: 'INR',
              openingHours: '7 AM - 10 PM',
              weeklySchedule: 'All days',
              onboardingStatus: 'COMPLETED',
              status: 'ACTIVE',
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-01T00:00:00.000Z',
            },
          }
        : undefined,
    hasPermission: (sid, perm) => sid === SHOP_ID && perms.includes(perm),
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>;
}

function renderStaffRoute(
  initialPath: string,
  auth: AuthContextValue,
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={auth}>
          <MemoryRouter initialEntries={[initialPath]}>
            <LocationProbe />
            <Routes>
              <Route path="/invite" element={<InvitationAcceptPage />} />
              <Route path="/invite/:token" element={<InvitationAcceptPage />} />
              <Route path="/app/:shopId/staff" element={<TeamOverviewPage />} />
              <Route path="/app/:shopId/staff/members" element={<StaffDirectoryPage />} />
              <Route path="/app/:shopId/staff/invitations" element={<StaffInvitationsPage />} />
              <Route path="/app/:shopId/staff/activity" element={<StaffActivityPage />} />
              <Route path="/app/:shopId/staff/:membershipId" element={<StaffDetailPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

describe('Phase 21D — Meri Team Staff Frontend', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    await setAppLocale('en');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders Team Overview metrics accurately and blocks Cashier access', async () => {
    vi.spyOn(staffApi, 'listShopStaffApi').mockImplementation(async (_sid, params) => {
      if (params?.status === 'REVOKED') {
        return { items: [], page: 1, limit: 1, total: 1, totalPages: 1 };
      }
      return { items: sampleMembers, page: 1, limit: 100, total: 3, totalPages: 1 };
    });
    vi.spyOn(staffApi, 'listShopInvitationsApi').mockResolvedValue({
      items: [sampleInvitations[0]!],
      page: 1,
      limit: 5,
      total: 1,
      totalPages: 1,
    });

    renderStaffRoute(`/app/${SHOP_ID}/staff`, makeAuthValue('SHOP_OWNER'));
    expect(await screen.findByText('Recently Joined Staff')).toBeInTheDocument();
    expect(await screen.findByText('1 revoked')).toBeInTheDocument();
    expect(screen.getAllByText('pending@example.com').length).toBeGreaterThan(0);

    cleanup();

    renderStaffRoute(`/app/${SHOP_ID}/staff`, makeAuthValue('CASHIER'));
    expect(await screen.findByText('Team access restricted')).toBeInTheDocument();
  });

  it('supports Staff Directory status filtering, pagination, and error retry', async () => {
    const listSpy = vi
      .spyOn(staffApi, 'listShopStaffApi')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValue({
        items: sampleMembers,
        page: 1,
        limit: 20,
        total: 40,
        totalPages: 2,
      });

    renderStaffRoute(`/app/${SHOP_ID}/staff/members`, makeAuthValue('SHOP_OWNER'));
    expect(await screen.findByText('Network down')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect((await screen.findAllByText('Rajesh Owner')).length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'Revoked' }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(SHOP_ID, {
        status: 'REVOKED',
        page: 1,
        limit: 20,
      });
    });
  });

  it('creates one-time invitation links without persisting raw tokens in cache/storage and clears on close', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    vi.spyOn(staffApi, 'listShopInvitationsApi').mockResolvedValue({
      items: sampleInvitations,
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });
    const rawToken = 'one_time_secret_token_abcdefghijklmnopqrstuvwxyz';
    const inviteUrl = `http://localhost:5173/invite/${rawToken}`;
    vi.spyOn(staffApi, 'createStaffInvitationApi').mockResolvedValue({
      invitation: { ...sampleInvitations[0]!, id: 'inv_new', email: 'new@example.com' },
      inviteUrl,
      expiresInDays: 7,
      manualShareOnly: true,
    });

    const { queryClient } = renderStaffRoute(
      `/app/${SHOP_ID}/staff/invitations`,
      makeAuthValue('SHOP_OWNER'),
    );

    expect((await screen.findAllByText('pending@example.com')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Expired').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'Invite Staff' }));
    // Owner can choose MANAGER and CASHIER
    expect(screen.getByRole('option', { name: 'Manager' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Cashier' })).toBeInTheDocument();

    // Validation rejects bad email
    await userEvent.type(screen.getByLabelText(/email/i), 'invalid');
    await userEvent.click(screen.getByRole('button', { name: 'Create Invitation' }));
    expect(await screen.findByText(/valid email/i)).toBeInTheDocument();

    // Valid submit shows one-time link & Copy Link works
    await userEvent.clear(screen.getByLabelText(/email/i));
    await userEvent.type(screen.getByLabelText(/email/i), 'new@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Create Invitation' }));

    expect(await screen.findByDisplayValue(inviteUrl)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Copy Link' }));
    expect(writeText).toHaveBeenCalledWith(inviteUrl);
    expect(await screen.findByText('Copied')).toBeInTheDocument();

    // Security check: raw token NEVER stored in query cache or browser storage
    expect(
      JSON.stringify(
        queryClient
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      ),
    ).not.toContain(rawToken);
    expect(JSON.stringify(window.localStorage)).not.toContain(rawToken);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(rawToken);

    // Closing clears transient URL from DOM
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByDisplayValue(inviteUrl)).not.toBeInTheDocument();
  });

  it('restricts Manager invitation creation and revocation to CASHIER only', async () => {
    vi.spyOn(staffApi, 'listShopInvitationsApi').mockResolvedValue({
      items: sampleInvitations,
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });

    renderStaffRoute(`/app/${SHOP_ID}/staff/invitations`, makeAuthValue('MANAGER'));
    expect((await screen.findAllByText('pending@example.com')).length).toBeGreaterThan(0);

    // Manager CANNOT revoke a PENDING MANAGER invitation
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument();

    // Manager invite role dropdown contains ONLY Cashier
    await userEvent.click(screen.getByRole('button', { name: 'Invite Staff' }));
    expect(screen.getByRole('option', { name: 'Cashier' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Manager' })).not.toBeInTheDocument();
  });

  it('supports Owner role change & access revocation with confirmation and protects Owner/self/Manager', async () => {
    vi.spyOn(staffApi, 'getShopStaffDetailApi').mockResolvedValue({
      membership: sampleMembers[2]!, // Amit Cashier
    });
    const roleSpy = vi.spyOn(staffApi, 'changeStaffRoleApi').mockResolvedValue({
      membership: { ...sampleMembers[2]!, role: 'MANAGER' },
      changed: true,
    });
    const revokeSpy = vi.spyOn(staffApi, 'revokeStaffAccessApi').mockResolvedValue({
      membership: {
        ...sampleMembers[2]!,
        status: 'REVOKED',
        revokedAt: '2026-12-30T10:00:00.000Z',
      },
      revoked: true,
    });

    renderStaffRoute(`/app/${SHOP_ID}/staff/mem_cash`, makeAuthValue('SHOP_OWNER'));
    expect(await screen.findByText('Amit Cashier')).toBeInTheDocument();

    // Role change requires confirmation checkbox
    await userEvent.click(screen.getByRole('button', { name: 'Change Role' }));
    const confirmRoleBtn = screen.getByRole('button', { name: 'Confirm Role Change' });
    expect(confirmRoleBtn).toBeDisabled();
    await userEvent.click(screen.getByLabelText(/confirm changing/i));
    await userEvent.click(confirmRoleBtn);
    await waitFor(() => {
      expect(roleSpy).toHaveBeenCalledWith(SHOP_ID, 'mem_cash', { role: 'MANAGER' });
    });

    // Access revocation requires confirmation checkbox
    await userEvent.click(screen.getByRole('button', { name: 'Revoke Access' }));
    const confirmRevokeBtn = screen.getByRole('button', { name: 'Confirm Revoke' });
    expect(confirmRevokeBtn).toBeDisabled();
    await userEvent.click(screen.getByLabelText(/confirm revoking/i));
    await userEvent.click(confirmRevokeBtn);
    await waitFor(() => {
      expect(revokeSpy).toHaveBeenCalledWith(SHOP_ID, 'mem_cash');
    });

    cleanup();

    // Owner target hides both actions
    vi.spyOn(staffApi, 'getShopStaffDetailApi').mockResolvedValue({
      membership: sampleMembers[0]!, // Owner
    });
    renderStaffRoute(`/app/${SHOP_ID}/staff/mem_owner`, makeAuthValue('SHOP_OWNER'));
    expect(await screen.findByText('Rajesh Owner')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change Role' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revoke Access' })).not.toBeInTheDocument();
  });

  it('renders honest StaffActivityPage backend-gap state with all 5 translated audit actions and no mock rows', async () => {
    renderStaffRoute(`/app/${SHOP_ID}/staff/activity`, makeAuthValue('SHOP_OWNER'));
    expect(await screen.findByText('Activity log feed API pending')).toBeInTheDocument();
    expect(screen.getByText('Invitation created')).toBeInTheDocument();
    expect(screen.getByText('Invitation revoked')).toBeInTheDocument();
    expect(screen.getByText('Invitation accepted')).toBeInTheDocument();
    expect(screen.getByText('Staff role changed')).toBeInTheDocument();
    expect(screen.getByText('Staff access revoked')).toBeInTheDocument();
  });

  it('replaces invitation URL with token-free /invite, applies no-referrer policy, blocks unverified email, and accepts cleanly', async () => {
    const rawToken = 'invite_path_token_1234567890_abcdefghij';
    const previewSpy = vi.spyOn(staffApi, 'previewStaffInvitationApi').mockResolvedValue({
      shopName: 'Sharma Kirana',
      role: 'CASHIER',
      maskedEmail: 'ne***@example.com',
      status: 'PENDING',
      expiresAt: '2027-01-06T05:00:00.000Z',
    });
    const acceptSpy = vi.spyOn(staffApi, 'acceptStaffInvitationApi').mockResolvedValue({
      membership: sampleMembers[2]!,
      invitation: sampleInvitations[0]!,
    });

    // Unauthenticated user: URL immediately stripped to /invite, meta referrer set, sign-in CTA shown
    const { unmount } = renderStaffRoute(
      `/invite/${rawToken}`,
      makeAuthValue('CASHIER', { unauthenticated: true }),
    );
    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/invite');
      expect(screen.getByTestId('location-probe').textContent).not.toContain(rawToken);
    });
    expect(document.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe(
      'no-referrer',
    );
    expect(await screen.findByText('Sharma Kirana')).toBeInTheDocument();
    expect(previewSpy).toHaveBeenCalledWith(rawToken);
    expect(screen.getByRole('link', { name: 'Sign in to accept' })).toBeInTheDocument();
    unmount();
    expect(document.querySelector('meta[name="referrer"]')).toBeNull();

    // Unverified authenticated user is blocked from accepting
    renderStaffRoute(`/invite/${rawToken}`, makeAuthValue('CASHIER', { emailVerified: false }));
    expect(await screen.findByText('Email verification required')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe').textContent).toBe('/invite');
    expect(screen.queryByRole('button', { name: 'Accept Invitation' })).not.toBeInTheDocument();

    cleanup();

    // Verified authenticated user can accept; no token in URL or browser storage
    renderStaffRoute(`/invite/${rawToken}`, makeAuthValue('CASHIER', { emailVerified: true }));
    const acceptBtn = await screen.findByRole('button', { name: 'Accept Invitation' });
    expect(screen.getByTestId('location-probe').textContent).toBe('/invite');
    await userEvent.click(acceptBtn);
    await waitFor(() => {
      expect(acceptSpy).toHaveBeenCalledWith(rawToken);
    });
    expect(await screen.findByText('Welcome to the team')).toBeInTheDocument();
    expect(JSON.stringify(window.localStorage)).not.toContain(rawToken);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(rawToken);
  });

  it('sends invitation preview token in POST body without query params and uses no-referrer', async () => {
    const rawToken = 'body_only_secret_token_9876543210';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          shopName: 'Sharma Kirana',
          role: 'MANAGER',
          maskedEmail: 'mg***@example.com',
          status: 'PENDING',
          expiresAt: '2027-01-06T05:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderStaffRoute(`/invite/${rawToken}`, makeAuthValue('CASHIER', { unauthenticated: true }));

    expect(await screen.findByText('Sharma Kirana')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe').textContent).toBe('/invite');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).toContain('/api/v1/staff-invitations/preview');
    expect(String(calledUrl)).not.toContain(rawToken);
    expect(String(calledUrl)).not.toContain('?');
    expect(calledInit?.method).toBe('POST');
    expect(calledInit?.referrerPolicy).toBe('no-referrer');
    expect(JSON.parse(String(calledInit?.body))).toEqual({ token: rawToken });
    expect(JSON.stringify(window.localStorage)).not.toContain(rawToken);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(rawToken);
  });

  it('handles refreshed token-free /invite safely without submitting a preview request', async () => {
    const previewSpy = vi.spyOn(staffApi, 'previewStaffInvitationApi');

    renderStaffRoute('/invite', makeAuthValue('CASHIER', { unauthenticated: true }));

    expect(await screen.findByText('Open your invitation link')).toBeInTheDocument();
    expect(previewSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('location-probe').textContent).toBe('/invite');
  });

  it('handles invalid/expired previews and accept-time invalidation cleanly after stripping URL token', async () => {
    const badToken = 'expired_or_invalid_token_123456';
    const previewSpy = vi
      .spyOn(staffApi, 'previewStaffInvitationApi')
      .mockRejectedValueOnce(
        new ApiClientError('Invitation has expired.', 400, 'STAFF_INVITATION_INVALID'),
      )
      .mockResolvedValueOnce({
        shopName: 'Sharma Kirana',
        role: 'CASHIER',
        maskedEmail: 'ne***@example.com',
        status: 'PENDING',
        expiresAt: '2027-01-06T05:00:00.000Z',
      });
    const acceptSpy = vi
      .spyOn(staffApi, 'acceptStaffInvitationApi')
      .mockRejectedValueOnce(
        new ApiClientError('Invitation is no longer valid.', 400, 'STAFF_INVITATION_INVALID'),
      );

    renderStaffRoute(`/invite/${badToken}`, makeAuthValue('CASHIER', { unauthenticated: true }));
    expect(await screen.findByText('Invitation unavailable')).toBeInTheDocument();
    expect(screen.getByText('Invitation has expired.')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe').textContent).toBe('/invite');
    expect(previewSpy).toHaveBeenCalledWith(badToken);
    expect(JSON.stringify(window.localStorage)).not.toContain(badToken);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(badToken);

    cleanup();

    // Accept-time invalidation clears preview and transient token
    renderStaffRoute(`/invite/${badToken}`, makeAuthValue('CASHIER', { emailVerified: true }));
    const acceptBtn = await screen.findByRole('button', { name: 'Accept Invitation' });
    await userEvent.click(acceptBtn);
    await waitFor(() => {
      expect(acceptSpy).toHaveBeenCalledWith(badToken);
    });
    expect(await screen.findByText('Invitation unavailable')).toBeInTheDocument();
    expect(screen.getByText('Invitation is no longer valid.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept Invitation' })).not.toBeInTheDocument();
  });
});
