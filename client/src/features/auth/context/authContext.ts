import { createContext, useContext } from 'react';
import type {
  AuthSessionResponse,
  AuthUserDto,
  CreateShopResponse,
  LoginRequest,
  Permission,
  RegisterRequest,
  ShopMembershipSummary,
} from '@dukaaniq/contracts';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUserDto | null;
  memberships: ShopMembershipSummary[];
  verificationDeliveryConfigured: boolean;
  login: (payload: LoginRequest) => Promise<AuthSessionResponse>;
  register: (payload: RegisterRequest) => Promise<AuthSessionResponse>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<string | null>;
  addCreatedShop: (created: CreateShopResponse) => void;
  getMembershipForShop: (shopId: string | undefined) => ShopMembershipSummary | undefined;
  hasPermission: (shopId: string | undefined, permission: Permission) => boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
