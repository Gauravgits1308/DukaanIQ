import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  AuthSessionResponse,
  AuthUserDto,
  CreateShopResponse,
  LoginRequest,
  Permission,
  RegisterRequest,
  ShopMembershipSummary,
} from '@dukaaniq/contracts';
import { configureApiAuth } from '../../../lib/apiClient';
import { loginApi, logoutApi, refreshApi, registerApi } from '../api/authApi';
import { AuthContext, type AuthStatus } from './authContext';

export function AuthProvider({ children }: { children: ReactNode }) {
  // Access token is kept strictly in memory (never localStorage/sessionStorage).
  const queryClient = useQueryClient();
  const accessTokenRef = useRef<string | null>(null);
  const inflightRefreshRef = useRef<Promise<string | null> | null>(null);
  const didBootstrapRef = useRef(false);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [memberships, setMemberships] = useState<ShopMembershipSummary[]>([]);
  const [verificationDeliveryConfigured, setVerificationDeliveryConfigured] = useState(false);

  const clearAuth = useCallback(() => {
    accessTokenRef.current = null;
    queryClient.clear();
    setUser(null);
    setMemberships([]);
    setStatus('unauthenticated');
  }, [queryClient]);

  const applySession = useCallback((session: AuthSessionResponse) => {
    accessTokenRef.current = session.accessToken;
    setUser(session.user);
    setMemberships(session.memberships);
    setVerificationDeliveryConfigured(session.verificationDeliveryConfigured);
    setStatus('authenticated');
  }, []);

  const refreshSession = useCallback(async (): Promise<string | null> => {
    if (inflightRefreshRef.current) {
      return inflightRefreshRef.current;
    }
    const promise = (async () => {
      try {
        const session = await refreshApi();
        applySession(session);
        return session.accessToken;
      } catch {
        clearAuth();
        return null;
      } finally {
        inflightRefreshRef.current = null;
      }
    })();
    inflightRefreshRef.current = promise;
    return promise;
  }, [applySession, clearAuth]);

  useEffect(() => {
    configureApiAuth({
      getAccessToken: () => accessTokenRef.current,
      onRefreshToken: refreshSession,
    });
    // Guard against React StrictMode double-mount firing two rotating refreshes.
    if (!didBootstrapRef.current) {
      didBootstrapRef.current = true;
      void refreshSession();
    }
  }, [refreshSession]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      const session = await loginApi(payload);
      applySession(session);
      return session;
    },
    [applySession],
  );

  const register = useCallback(
    async (payload: RegisterRequest) => {
      const session = await registerApi(payload);
      applySession(session);
      return session;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } finally {
      clearAuth();
    }
  }, [clearAuth]);

  const addCreatedShop = useCallback((created: CreateShopResponse) => {
    const summary: ShopMembershipSummary = {
      membershipId: created.membership.id,
      shopId: created.shop.id,
      role: created.membership.role,
      status: created.membership.status,
      permissions: created.membership.permissions,
      shop: created.shop,
    };
    setMemberships((prev) => {
      const withoutDup = prev.filter((item) => item.shopId !== summary.shopId);
      return [...withoutDup, summary];
    });
  }, []);

  const getMembershipForShop = useCallback(
    (shopId: string | undefined) => {
      if (!shopId) return undefined;
      return memberships.find((m) => m.shopId === shopId && m.status === 'ACTIVE');
    },
    [memberships],
  );

  const hasPermission = useCallback(
    (shopId: string | undefined, permission: Permission) => {
      const membership = getMembershipForShop(shopId);
      return membership ? membership.permissions.includes(permission) : false;
    },
    [getMembershipForShop],
  );

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        memberships,
        verificationDeliveryConfigured,
        login,
        register,
        logout,
        refreshSession,
        addCreatedShop,
        getMembershipForShop,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
