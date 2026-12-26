import type { Permission, ShopRole } from '@dukaaniq/contracts';

export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
}

export interface TenantContext {
  shopId: string;
  membershipId: string;
  role: ShopRole;
  permissions: Permission[];
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      tenant?: TenantContext;
    }
  }
}

export {};
