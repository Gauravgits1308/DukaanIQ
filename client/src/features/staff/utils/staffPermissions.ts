import type {
  InvitableStaffRole,
  MembershipStatus,
  ShopRole,
  StaffInvitationStatus,
} from '@dukaaniq/contracts';
import type { BadgeVariant } from '../../../components/ui/Badge';

/**
 * Client-side UX mirror of backend `canManageStaffRole` in `server/src/modules/rbac/permissions.ts`.
 * Hiding controls is strictly for UX; backend authorization remains authoritative.
 */
export function canManageStaffRole(actorRole: ShopRole | undefined, targetRole: ShopRole): boolean {
  if (!actorRole || targetRole === 'SHOP_OWNER') {
    return false;
  }
  if (actorRole === 'SHOP_OWNER') {
    return targetRole === 'MANAGER' || targetRole === 'CASHIER';
  }
  if (actorRole === 'MANAGER') {
    return targetRole === 'CASHIER';
  }
  return false;
}

export function getInvitableRolesForActor(actorRole: ShopRole | undefined): InvitableStaffRole[] {
  if (actorRole === 'SHOP_OWNER') {
    return ['MANAGER', 'CASHIER'];
  }
  if (actorRole === 'MANAGER') {
    return ['CASHIER'];
  }
  return [];
}

export function getRoleBadgeVariant(role: ShopRole | InvitableStaffRole): BadgeVariant {
  if (role === 'SHOP_OWNER') return 'primary';
  if (role === 'MANAGER') return 'accent';
  return 'default';
}

export function getMembershipStatusVariant(status: MembershipStatus): BadgeVariant {
  return status === 'ACTIVE' ? 'success' : 'error';
}

export function getInvitationStatusVariant(status: StaffInvitationStatus): BadgeVariant {
  if (status === 'PENDING') return 'warning';
  if (status === 'ACCEPTED') return 'success';
  if (status === 'REVOKED') return 'error';
  return 'default';
}
