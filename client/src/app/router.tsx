import { createBrowserRouter, Navigate } from 'react-router';
import { AdminShell } from '../components/layout/AdminShell';
import { AppShell } from '../components/layout/AppShell';
import { AuthLayout } from '../components/layout/AuthLayout';
import { OWNER_NAV_ITEMS, STAFF_NAV_ITEMS } from '../config/navigation';
import { ForgotPasswordPage } from '../features/auth/pages/ForgotPasswordPage';
import { LoginPage } from '../features/auth/pages/LoginPage';
import { RegisterPage } from '../features/auth/pages/RegisterPage';
import { ResetPasswordPage } from '../features/auth/pages/ResetPasswordPage';
import { VerifyPage } from '../features/auth/pages/VerifyPage';
import { WelcomePage } from '../features/auth/pages/WelcomePage';
import { CustomerCreditSettingsPage } from '../features/customers/pages/CustomerCreditSettingsPage';
import { CustomerFormPage } from '../features/customers/pages/CustomerFormPage';
import { CustomerInsightsPage } from '../features/customers/pages/CustomerInsightsPage';
import { CustomerLedgerPage } from '../features/customers/pages/CustomerLedgerPage';
import { CustomerProfilePage } from '../features/customers/pages/CustomerProfilePage';
import { CustomerRemindersPage } from '../features/customers/pages/CustomerRemindersPage';
import { CustomersListPage } from '../features/customers/pages/CustomersListPage';
import { CustomerStatementPage } from '../features/customers/pages/CustomerStatementPage';
import { KhataOverviewPage } from '../features/customers/pages/KhataOverviewPage';
import { OpeningJamaPage } from '../features/customers/pages/OpeningJamaPage';
import { PaymentCollectionPage } from '../features/customers/pages/PaymentCollectionPage';
import { ReceivableAgingPage } from '../features/customers/pages/ReceivableAgingPage';
import { RecordUdhaarPage } from '../features/customers/pages/RecordUdhaarPage';
import { ShopCreditPolicyPage } from '../features/customers/pages/ShopCreditPolicyPage';
import { CategoriesUnitsPage } from '../features/inventory/pages/CategoriesUnitsPage';
import { InventoryOverviewPage } from '../features/inventory/pages/InventoryOverviewPage';
import { LowStockPage } from '../features/inventory/pages/LowStockPage';
import { ProductCataloguePage } from '../features/inventory/pages/ProductCataloguePage';
import { ProductDetailsPage } from '../features/inventory/pages/ProductDetailsPage';
import { ProductFormPage } from '../features/inventory/pages/ProductFormPage';
import { StockAdjustmentPage } from '../features/inventory/pages/StockAdjustmentPage';
import { StockMovementHistoryPage } from '../features/inventory/pages/StockMovementHistoryPage';
import { HeldBillsPage } from '../features/pos/pages/HeldBillsPage';
import { PaymentHistoryPage } from '../features/pos/pages/PaymentHistoryPage';
import { PosWorkspacePage } from '../features/pos/pages/PosWorkspacePage';
import { ReceiptPreviewPage } from '../features/pos/pages/ReceiptPreviewPage';
import { ReturnsRefundsPage } from '../features/pos/pages/ReturnsRefundsPage';
import { SaleDetailInvoicePage } from '../features/pos/pages/SaleDetailInvoicePage';
import { SalesListPage } from '../features/pos/pages/SalesListPage';
import { GoodsReceiptPage } from '../features/purchases/pages/GoodsReceiptPage';
import { PurchaseHistoryPage } from '../features/purchases/pages/PurchaseHistoryPage';
import { PurchaseInvoicesPage } from '../features/purchases/pages/PurchaseInvoicesPage';
import { PurchaseOrderDetailPage } from '../features/purchases/pages/PurchaseOrderDetailPage';
import { PurchaseOrderFormPage } from '../features/purchases/pages/PurchaseOrderFormPage';
import { PurchaseOrdersListPage } from '../features/purchases/pages/PurchaseOrdersListPage';
import { PurchaseOverviewPage } from '../features/purchases/pages/PurchaseOverviewPage';
import { PurchaseReturnsPage } from '../features/purchases/pages/PurchaseReturnsPage';
import { SupplierLedgerPage } from '../features/purchases/pages/SupplierLedgerPage';
import { SupplierPaymentsPage } from '../features/purchases/pages/SupplierPaymentsPage';
import { SuppliersPage } from '../features/purchases/pages/SuppliersPage';
import { BusinessSetupPage } from '../features/onboarding/pages/BusinessSetupPage';
import { OnboardingCompletePage } from '../features/onboarding/pages/OnboardingCompletePage';
import { ShopCreationPage } from '../features/onboarding/pages/ShopCreationPage';
import { BillingGstSettingsPage } from '../features/settings/pages/BillingGstSettingsPage';
import { BusinessProfileSettingsPage } from '../features/settings/pages/BusinessProfileSettingsPage';
import { GeneralSettingsPage } from '../features/settings/pages/GeneralSettingsPage';
import { InventorySettingsPage } from '../features/settings/pages/InventorySettingsPage';
import { RegionalSettingsPage } from '../features/settings/pages/RegionalSettingsPage';
import { InvitationAcceptPage } from '../features/staff/pages/InvitationAcceptPage';
import { StaffActivityPage } from '../features/staff/pages/StaffActivityPage';
import { StaffDetailPage } from '../features/staff/pages/StaffDetailPage';
import { StaffDirectoryPage } from '../features/staff/pages/StaffDirectoryPage';
import { StaffInvitationsPage } from '../features/staff/pages/StaffInvitationsPage';
import { TeamOverviewPage } from '../features/staff/pages/TeamOverviewPage';
import { FoundationShowcasePage } from '../pages/FoundationShowcasePage';
import { ModuleShellPage } from '../pages/ModuleShellPage';
import { RedirectIfAuthenticated, RequireAuth, RequireShop } from './guards/RouteGuards';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Navigate to="/welcome" replace />,
  },
  // Public Auth & Onboarding Route Group
  {
    element: <AuthLayout />,
    children: [
      { path: '/welcome', element: <WelcomePage /> },
      {
        path: '/auth/login',
        element: (
          <RedirectIfAuthenticated>
            <LoginPage />
          </RedirectIfAuthenticated>
        ),
      },
      {
        path: '/auth/register',
        element: (
          <RedirectIfAuthenticated>
            <RegisterPage />
          </RedirectIfAuthenticated>
        ),
      },
      {
        path: '/auth/verify',
        element: (
          <RequireAuth>
            <VerifyPage />
          </RequireAuth>
        ),
      },
      { path: '/auth/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/auth/reset-password', element: <ResetPasswordPage /> },
      { path: '/invite', element: <InvitationAcceptPage /> },
      { path: '/invite/:token', element: <InvitationAcceptPage /> },
      {
        path: '/onboarding/shop',
        element: (
          <RequireAuth>
            <ShopCreationPage />
          </RequireAuth>
        ),
      },
      {
        path: '/onboarding/business-setup',
        element: (
          <RequireAuth>
            <BusinessSetupPage />
          </RequireAuth>
        ),
      },
      {
        path: '/onboarding/complete',
        element: (
          <RequireAuth>
            <OnboardingCompletePage />
          </RequireAuth>
        ),
      },
    ],
  },
  // Protected Shop Owner Route Group (verified auth + active membership)
  {
    path: '/app/:shopId',
    element: (
      <RequireShop>
        <AppShell panel="owner" navItems={OWNER_NAV_ITEMS} />
      </RequireShop>
    ),
    children: [
      { index: true, element: <Navigate to="dashboard" replace /> },
      { path: 'dashboard', element: <FoundationShowcasePage /> },
      { path: 'inventory', element: <InventoryOverviewPage /> },
      { path: 'inventory/products', element: <ProductCataloguePage /> },
      { path: 'inventory/products/new', element: <ProductFormPage /> },
      { path: 'inventory/products/:productId', element: <ProductDetailsPage /> },
      { path: 'inventory/products/:productId/edit', element: <ProductFormPage /> },
      { path: 'inventory/categories', element: <CategoriesUnitsPage /> },
      { path: 'inventory/adjustments', element: <StockAdjustmentPage /> },
      { path: 'inventory/movements', element: <StockMovementHistoryPage /> },
      { path: 'inventory/low-stock', element: <LowStockPage /> },
      { path: 'pos', element: <PosWorkspacePage /> },
      { path: 'held-bills', element: <HeldBillsPage /> },
      { path: 'sales', element: <SalesListPage /> },
      { path: 'sales/payments', element: <PaymentHistoryPage /> },
      { path: 'sales/:saleId', element: <SaleDetailInvoicePage /> },
      { path: 'sales/:saleId/receipt', element: <ReceiptPreviewPage /> },
      { path: 'returns', element: <ReturnsRefundsPage /> },
      { path: 'purchases', element: <PurchaseOverviewPage /> },
      { path: 'purchases/suppliers', element: <SuppliersPage /> },
      { path: 'purchases/suppliers/:supplierId/ledger', element: <SupplierLedgerPage /> },
      { path: 'purchases/orders', element: <PurchaseOrdersListPage /> },
      { path: 'purchases/orders/new', element: <PurchaseOrderFormPage /> },
      { path: 'purchases/orders/:poId', element: <PurchaseOrderDetailPage /> },
      { path: 'purchases/grn/new', element: <GoodsReceiptPage /> },
      { path: 'purchases/invoices/new', element: <PurchaseInvoicesPage /> },
      { path: 'purchases/payments', element: <SupplierPaymentsPage /> },
      { path: 'purchases/returns', element: <PurchaseReturnsPage /> },
      { path: 'purchases/history', element: <PurchaseHistoryPage /> },
      { path: 'customers', element: <CustomersListPage /> },
      { path: 'customers/khata-overview', element: <KhataOverviewPage /> },
      { path: 'customers/aging', element: <ReceivableAgingPage /> },
      { path: 'customers/insights', element: <CustomerInsightsPage /> },
      { path: 'customers/reminders', element: <CustomerRemindersPage /> },
      { path: 'customers/new', element: <CustomerFormPage /> },
      { path: 'customers/policy', element: <ShopCreditPolicyPage /> },
      { path: 'customers/record-credit', element: <RecordUdhaarPage /> },
      { path: 'customers/collect', element: <PaymentCollectionPage /> },
      { path: 'customers/opening-jama', element: <OpeningJamaPage /> },
      { path: 'customers/:customerId', element: <CustomerProfilePage /> },
      { path: 'customers/:customerId/edit', element: <CustomerFormPage /> },
      { path: 'customers/:customerId/credit', element: <CustomerCreditSettingsPage /> },
      { path: 'customers/:customerId/ledger', element: <CustomerLedgerPage /> },
      { path: 'customers/:customerId/statement', element: <CustomerStatementPage /> },
      {
        path: 'insights/*',
        element: <ModuleShellPage titleKey="analytics:title" icon="auto_awesome" />,
      },
      { path: 'staff', element: <TeamOverviewPage /> },
      { path: 'staff/members', element: <StaffDirectoryPage /> },
      { path: 'staff/invitations', element: <StaffInvitationsPage /> },
      { path: 'staff/activity', element: <StaffActivityPage /> },
      { path: 'staff/:membershipId', element: <StaffDetailPage /> },
      {
        path: 'plan/*',
        element: <ModuleShellPage titleKey="subscription:title" icon="workspace_premium" />,
      },
      { path: 'settings', element: <GeneralSettingsPage /> },
      { path: 'settings/profile', element: <BusinessProfileSettingsPage /> },
      { path: 'settings/regional', element: <RegionalSettingsPage /> },
      { path: 'settings/billing', element: <BillingGstSettingsPage /> },
      { path: 'settings/inventory', element: <InventorySettingsPage /> },
    ],
  },
  // Protected Staff Route Group
  {
    path: '/staff/:shopId',
    element: (
      <RequireShop>
        <AppShell panel="staff" navItems={STAFF_NAV_ITEMS} />
      </RequireShop>
    ),
    children: [
      { index: true, element: <Navigate to="dashboard" replace /> },
      {
        path: 'dashboard',
        element: <ModuleShellPage titleKey="dashboard:title" icon="dashboard" />,
      },
      { path: 'pos', element: <PosWorkspacePage /> },
      { path: 'held-bills', element: <HeldBillsPage /> },
      { path: 'sales', element: <SalesListPage /> },
      { path: 'sales/payments', element: <PaymentHistoryPage /> },
      { path: 'sales/:saleId', element: <SaleDetailInvoicePage /> },
      { path: 'sales/:saleId/receipt', element: <ReceiptPreviewPage /> },
      { path: 'returns', element: <ReturnsRefundsPage /> },
      { path: 'inventory', element: <InventoryOverviewPage /> },
      { path: 'inventory/products', element: <ProductCataloguePage /> },
      { path: 'inventory/products/new', element: <ProductFormPage /> },
      { path: 'inventory/products/:productId', element: <ProductDetailsPage /> },
      { path: 'inventory/products/:productId/edit', element: <ProductFormPage /> },
      { path: 'inventory/categories', element: <CategoriesUnitsPage /> },
      { path: 'inventory/adjustments', element: <StockAdjustmentPage /> },
      { path: 'inventory/movements', element: <StockMovementHistoryPage /> },
      { path: 'inventory/low-stock', element: <LowStockPage /> },
      { path: 'customers', element: <CustomersListPage /> },
      { path: 'customers/khata-overview', element: <KhataOverviewPage /> },
      { path: 'customers/aging', element: <ReceivableAgingPage /> },
      { path: 'customers/insights', element: <CustomerInsightsPage /> },
      { path: 'customers/reminders', element: <CustomerRemindersPage /> },
      { path: 'customers/new', element: <CustomerFormPage /> },
      { path: 'customers/policy', element: <ShopCreditPolicyPage /> },
      { path: 'customers/record-credit', element: <RecordUdhaarPage /> },
      { path: 'customers/collect', element: <PaymentCollectionPage /> },
      { path: 'customers/opening-jama', element: <OpeningJamaPage /> },
      { path: 'customers/:customerId', element: <CustomerProfilePage /> },
      { path: 'customers/:customerId/edit', element: <CustomerFormPage /> },
      { path: 'customers/:customerId/credit', element: <CustomerCreditSettingsPage /> },
      { path: 'customers/:customerId/ledger', element: <CustomerLedgerPage /> },
      { path: 'customers/:customerId/statement', element: <CustomerStatementPage /> },
      { path: 'purchases', element: <PurchaseOverviewPage /> },
      { path: 'purchases/suppliers', element: <SuppliersPage /> },
      { path: 'purchases/suppliers/:supplierId/ledger', element: <SupplierLedgerPage /> },
      { path: 'purchases/orders', element: <PurchaseOrdersListPage /> },
      { path: 'purchases/orders/new', element: <PurchaseOrderFormPage /> },
      { path: 'purchases/orders/:poId', element: <PurchaseOrderDetailPage /> },
      { path: 'purchases/grn/new', element: <GoodsReceiptPage /> },
      { path: 'purchases/invoices/new', element: <PurchaseInvoicesPage /> },
      { path: 'purchases/payments', element: <SupplierPaymentsPage /> },
      { path: 'purchases/returns', element: <PurchaseReturnsPage /> },
      { path: 'purchases/history', element: <PurchaseHistoryPage /> },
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
    element: <Navigate to="/welcome" replace />,
  },
]);
