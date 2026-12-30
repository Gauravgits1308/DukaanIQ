import type { Permission, ShopRole } from '@dukaaniq/contracts';

export const ALL_PERMISSIONS: readonly Permission[] = [
  'dashboard.read',
  'shop.read',
  'shop.update',
  'staff.read',
  'staff.manage',
  'inventory.read',
  'inventory.manage',
  'purchases.read',
  'purchases.manage',
  'suppliers.manage',
  'purchases.approve',
  'purchases.receive',
  'purchases.invoice.manage',
  'purchases.invoice.void',
  'purchases.payments.record',
  'purchases.payments.reverse',
  'purchases.returns.create',
  'purchases.ledger.read',
  'pos.read',
  'pos.sell',
  'pos.discount.apply',
  'pos.bill.hold',
  'pos.bill.cancel',
  'pos.returns.create',
  'pos.refunds.process',
  'sales.read',
  'customers.read',
  'customers.manage',
  'customers.policy.manage',
  'customers.credit.limit.manage',
  'customers.ledger.read',
  'customers.credit.sell',
  'customers.udhaar.manual',
  'customers.credit.override',
  'customers.opening_advance.create',
  'customers.payments.collect',
  'customers.payments.reverse',
  'customers.adjustments.create',
  'customers.statements.export',
  'reports.read',
  'subscription.read',
  'subscription.manage',
] as const;

export const ROLE_PERMISSIONS: Record<ShopRole, readonly Permission[]> = {
  SHOP_OWNER: [...ALL_PERMISSIONS],
  MANAGER: [
    'dashboard.read',
    'shop.read',
    'staff.read',
    'inventory.read',
    'inventory.manage',
    'purchases.read',
    'purchases.manage',
    'suppliers.manage',
    'purchases.approve',
    'purchases.receive',
    'purchases.invoice.manage',
    'purchases.payments.record',
    'purchases.returns.create',
    'purchases.ledger.read',
    'pos.read',
    'pos.sell',
    'pos.discount.apply',
    'pos.bill.hold',
    'pos.bill.cancel',
    'pos.returns.create',
    'pos.refunds.process',
    'sales.read',
    'customers.read',
    'customers.manage',
    'customers.credit.limit.manage',
    'customers.ledger.read',
    'customers.credit.sell',
    'customers.udhaar.manual',
    'customers.credit.override',
    'customers.payments.collect',
    'customers.statements.export',
    'reports.read',
    'subscription.read',
  ],
  CASHIER: [
    'dashboard.read',
    'shop.read',
    'inventory.read',
    'pos.read',
    'pos.sell',
    'pos.bill.hold',
    'sales.read',
    'customers.read',
    'customers.credit.sell',
    'customers.payments.collect',
  ],
};

export function getPermissionsForRole(role: ShopRole): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function roleHasPermission(role: ShopRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * Centralized Phase 21C role-hierarchy helper for staff lifecycle mutations.
 * - SHOP_OWNER may manage MANAGER and CASHIER (never SHOP_OWNER).
 * - MANAGER may manage CASHIER only (never MANAGER or SHOP_OWNER).
 * - CASHIER may not manage any staff role.
 */
export function canManageStaffRole(actorRole: ShopRole, targetRole: ShopRole): boolean {
  if (targetRole === 'SHOP_OWNER') {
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
