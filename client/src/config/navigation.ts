import type { Permission } from '@dukaaniq/contracts';

export interface NavItemConfig {
  id: string;
  to: string;
  icon: string;
  labelKey: string;
  badgeKey?: string;
  end?: boolean;
  permission?: Permission;
}

export const OWNER_NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    to: '/app/demo/dashboard',
    icon: 'dashboard',
    labelKey: 'dashboard:navLabel',
    end: true,
  },
  {
    id: 'inventory',
    to: '/app/demo/inventory',
    icon: 'inventory_2',
    labelKey: 'inventory:navLabel',
  },
  {
    id: 'pos',
    to: '/app/demo/pos',
    icon: 'point_of_sale',
    labelKey: 'pos:navLabel',
    badgeKey: 'pos:badge',
  },
  {
    id: 'purchases',
    to: '/app/demo/purchases',
    icon: 'shopping_cart',
    labelKey: 'purchases:navLabel',
  },
  { id: 'customers', to: '/app/demo/customers', icon: 'groups', labelKey: 'customers:navLabel' },
  {
    id: 'analytics',
    to: '/app/demo/insights',
    icon: 'auto_awesome',
    labelKey: 'analytics:navLabel',
  },
  {
    id: 'staff',
    to: '/app/demo/staff',
    icon: 'badge',
    labelKey: 'staff:navLabel',
    permission: 'staff.read',
  },
  {
    id: 'subscription',
    to: '/app/demo/plan',
    icon: 'workspace_premium',
    labelKey: 'subscription:navLabel',
  },
  { id: 'settings', to: '/app/demo/settings', icon: 'settings', labelKey: 'settings:navLabel' },
];

export const STAFF_NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    to: '/staff/demo/dashboard',
    icon: 'dashboard',
    labelKey: 'dashboard:navLabel',
    end: true,
  },
  {
    id: 'pos',
    to: '/staff/demo/pos',
    icon: 'point_of_sale',
    labelKey: 'pos:navLabel',
    badgeKey: 'pos:badge',
  },
  {
    id: 'inventory',
    to: '/staff/demo/inventory',
    icon: 'inventory_2',
    labelKey: 'inventory:navLabel',
  },
  { id: 'customers', to: '/staff/demo/customers', icon: 'groups', labelKey: 'customers:navLabel' },
  {
    id: 'purchases',
    to: '/staff/demo/purchases',
    icon: 'shopping_cart',
    labelKey: 'purchases:navLabel',
  },
];

export const ADMIN_NAV_ITEMS: NavItemConfig[] = [
  { id: 'overview', to: '/admin', icon: 'space_dashboard', labelKey: 'admin:overview', end: true },
  { id: 'shops', to: '/admin/shops', icon: 'storefront', labelKey: 'admin:shops' },
  { id: 'users', to: '/admin/users', icon: 'group', labelKey: 'admin:users' },
  {
    id: 'subscriptions',
    to: '/admin/subscriptions',
    icon: 'workspace_premium',
    labelKey: 'admin:subscriptions',
  },
  { id: 'plans', to: '/admin/plans', icon: 'sell', labelKey: 'admin:plans' },
  { id: 'revenue', to: '/admin/revenue', icon: 'payments', labelKey: 'admin:revenue' },
  { id: 'support', to: '/admin/support', icon: 'support_agent', labelKey: 'admin:support' },
  { id: 'analytics', to: '/admin/analytics', icon: 'monitoring', labelKey: 'admin:analytics' },
  {
    id: 'announcements',
    to: '/admin/announcements',
    icon: 'campaign',
    labelKey: 'admin:announcements',
  },
  {
    id: 'system-health',
    to: '/admin/system-health',
    icon: 'health_and_safety',
    labelKey: 'admin:systemHealth',
  },
  { id: 'audit-logs', to: '/admin/audit-logs', icon: 'history', labelKey: 'admin:auditLogs' },
  {
    id: 'settings',
    to: '/admin/settings',
    icon: 'admin_panel_settings',
    labelKey: 'admin:settings',
  },
];
