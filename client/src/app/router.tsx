import { createBrowserRouter, Navigate } from 'react-router';
import { AdminShell } from '../components/layout/AdminShell';
import { AppShell } from '../components/layout/AppShell';
import { AuthLayout } from '../components/layout/AuthLayout';
import { OWNER_NAV_ITEMS, STAFF_NAV_ITEMS } from '../config/navigation';
import { AuthLandingPage } from '../pages/AuthLandingPage';
import { FoundationShowcasePage } from '../pages/FoundationShowcasePage';
import { ModuleShellPage } from '../pages/ModuleShellPage';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Navigate to="/app/demo/dashboard" replace />,
  },
  // Auth & Onboarding Route Group
  {
    element: <AuthLayout />,
    children: [
      { path: '/welcome', element: <AuthLandingPage headingKey="auth:title" /> },
      { path: '/auth/login', element: <AuthLandingPage headingKey="auth:signIn" /> },
      { path: '/auth/register', element: <AuthLandingPage headingKey="auth:register" /> },
      { path: '/auth/verify', element: <AuthLandingPage headingKey="auth:verify" /> },
      {
        path: '/auth/forgot-password',
        element: <AuthLandingPage headingKey="auth:forgotPassword" />,
      },
      { path: '/onboarding/shop', element: <AuthLandingPage headingKey="auth:onboardingShop" /> },
      {
        path: '/onboarding/business-setup',
        element: <AuthLandingPage headingKey="auth:onboardingSetup" />,
      },
      {
        path: '/onboarding/complete',
        element: <AuthLandingPage headingKey="auth:onboardingComplete" />,
      },
    ],
  },
  // Shop Owner Route Group (auth/membership guards to be wired in identity phase)
  {
    path: '/app/:shopId',
    element: <AppShell panel="owner" navItems={OWNER_NAV_ITEMS} />,
    children: [
      { index: true, element: <Navigate to="dashboard" replace /> },
      { path: 'dashboard', element: <FoundationShowcasePage /> },
      {
        path: 'inventory/*',
        element: <ModuleShellPage titleKey="inventory:title" icon="inventory_2" />,
      },
      { path: 'pos/*', element: <ModuleShellPage titleKey="pos:title" icon="point_of_sale" /> },
      {
        path: 'purchases/*',
        element: <ModuleShellPage titleKey="purchases:title" icon="shopping_cart" />,
      },
      {
        path: 'customers/*',
        element: <ModuleShellPage titleKey="customers:title" icon="groups" />,
      },
      {
        path: 'insights/*',
        element: <ModuleShellPage titleKey="analytics:title" icon="auto_awesome" />,
      },
      { path: 'staff/*', element: <ModuleShellPage titleKey="staff:title" icon="badge" /> },
      {
        path: 'plan/*',
        element: <ModuleShellPage titleKey="subscription:title" icon="workspace_premium" />,
      },
      {
        path: 'settings/*',
        element: <ModuleShellPage titleKey="settings:title" icon="settings" />,
      },
    ],
  },
  // Staff Route Group
  {
    path: '/staff/:shopId',
    element: <AppShell panel="staff" navItems={STAFF_NAV_ITEMS} />,
    children: [
      { index: true, element: <Navigate to="dashboard" replace /> },
      {
        path: 'dashboard',
        element: <ModuleShellPage titleKey="dashboard:title" icon="dashboard" />,
      },
      { path: 'pos/*', element: <ModuleShellPage titleKey="pos:title" icon="point_of_sale" /> },
      {
        path: 'inventory/*',
        element: <ModuleShellPage titleKey="inventory:title" icon="inventory_2" />,
      },
      {
        path: 'customers/*',
        element: <ModuleShellPage titleKey="customers:title" icon="groups" />,
      },
      {
        path: 'purchases/*',
        element: <ModuleShellPage titleKey="purchases:title" icon="shopping_cart" />,
      },
    ],
  },
  // Super Admin Route Group — dev-only preview shell; NOT exposed in production builds
  // until real MFA + Super Admin authorization guards are implemented.
  ...(import.meta.env.DEV
    ? [
        {
          path: '/admin',
          element: <AdminShell />,
          children: [
            {
              index: true,
              element: (
                <ModuleShellPage
                  titleKey="admin:overview"
                  icon="space_dashboard"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'shops',
              element: (
                <ModuleShellPage
                  titleKey="admin:shops"
                  icon="storefront"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'users',
              element: (
                <ModuleShellPage
                  titleKey="admin:users"
                  icon="group"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'subscriptions',
              element: (
                <ModuleShellPage
                  titleKey="admin:subscriptions"
                  icon="workspace_premium"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'plans',
              element: (
                <ModuleShellPage
                  titleKey="admin:plans"
                  icon="sell"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'revenue',
              element: (
                <ModuleShellPage
                  titleKey="admin:revenue"
                  icon="payments"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'support',
              element: (
                <ModuleShellPage
                  titleKey="admin:support"
                  icon="support_agent"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'analytics',
              element: (
                <ModuleShellPage
                  titleKey="admin:analytics"
                  icon="monitoring"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'announcements',
              element: (
                <ModuleShellPage
                  titleKey="admin:announcements"
                  icon="campaign"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'system-health',
              element: (
                <ModuleShellPage
                  titleKey="admin:systemHealth"
                  icon="health_and_safety"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'audit-logs',
              element: (
                <ModuleShellPage
                  titleKey="admin:auditLogs"
                  icon="history"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
            {
              path: 'settings',
              element: (
                <ModuleShellPage
                  titleKey="admin:settings"
                  icon="admin_panel_settings"
                  restrictedWarningKey="admin:restrictedNotice"
                />
              ),
            },
          ],
        },
      ]
    : []),
  {
    path: '*',
    element: <Navigate to="/app/demo/dashboard" replace />,
  },
]);
