# DukaanIQ — Reusable Component Inventory

> Derived from inspecting all 97 Stitch HTML screens and `dukaaniq_master_design_system.md`.  
> **Important audit finding:** The master spec references `@components/*.html` sticker sheets, which are **not present** in `design_reference/`. The inventory below reconstructs the canonical component list directly from the exported screens.

---

## 1. Core UI Primitives (`components/ui/`)

| Component                       | Variants / Props Needed                                                                                                                    | Used Across Modules                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `Button`                        | `primary` (Forest Green), `secondary` (outlined), `ghost`, `danger`, `accent` (Saffron), `icon`; sizes `sm/md/lg`; `loading` spinner state | All 12 modules                                       |
| `Input` / `NumberInput`         | Leading/trailing icon, prefix (`₹`, `+91`), monospace variant (SKU/GSTIN), validation error & hint text                                    | Auth, POS, Inventory, Purchases, Customers, Settings |
| `Select` / `Combobox`           | Searchable dropdown for products, suppliers, categories, units, shops                                                                      | POS, Inventory, Purchases, Customers, Filters        |
| `Textarea`                      | Multi-line notes, address, return reasons, support tickets                                                                                 | Purchases, Returns, Customers, Settings, Support     |
| `Checkbox` / `Radio` / `Switch` | Accessible form controls, bulk-selection rows, feature toggles                                                                             | Tables, Roles/Permissions, Settings                  |
| `Badge` / `StatusPill`          | `success`, `warning`, `error`, `info`, `neutral`, `ai` (Saffron _Smart Andaza_), numeric count badge, dot status                           | All modules (stock, payment, invoice, plan status)   |
| `Card`                          | `elevated`, `outlined`, `interactive`, `attention` (Saffron/Warning accent)                                                                | Dashboard, Analytics, Overview screens               |
| `Tabs` / `SegmentedControl`     | Horizontal tabs (with scroll fade on mobile), segmented filters (`Today / 7D / 30D`, `EN / हिं`, `Light / Dark / System`)                   | Dashboard, POS sub-nav, Settings, Super Admin        |
| `Modal` / `Dialog`              | Accessible focus-trapped dialog with header, body, footer actions                                                                          | Confirmations, Quick Add, Stock Adjustment, Checkout |
| `Drawer` / `Sheet`              | Slide-over panel (desktop detail/edit) and bottom sheet (mobile "More" menu & filters)                                                     | Mobile nav, POS customer picker, Table details       |
| `DropdownMenu`                  | Account switcher, shop switcher, row actions (`...`)                                                                                       | Top bar, Sidebar footer, Tables                      |
| `Toast` / `Snackbar`            | Success, error, warning, info notifications (seen referenced in 35 Stitch screens)                                                         | Global feedback                                      |
| `Tooltip`                       | Icon-only collapsed sidebar labels, metric definitions, truncated IDs                                                                      | Sidebar, Charts, Reports                             |
| `Skeleton`                      | Text line, card, KPI, table-row placeholders (**missing from Stitch — must design**)                                                       | All async views                                      |
| `Avatar`                        | Initials fallback (`RS`, `VM`), circular shop/staff badges                                                                                 | Top bar, Staff, Customers, Super Admin               |

---

## 2. Data Display & Input Patterns (`components/data/`)

| Component                   | Key Features                                                                                                                                             | Primary Modules                                                                                    |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `DataTable`                 | Sortable columns, sticky primary column, row selection, pagination, **mobile stacked-card fallback**, tabular numerals (`tabular-nums`), CSV export hook | Used in **53** Stitch HTML screens (Inventory, Sales, Purchases, Customers, Staff, Billing, Admin) |
| `StatCard` (KPI Card)       | Title, `tabular-nums` INR/count value, delta pill (`+12.4% vs yesterday`), optional icon, loading skeleton                                               | Dashboard, All `* Overview` screens, Super Admin                                                   |
| `SearchBar`                 | Global command-style search (top bar) and barcode/SKU scanner input (POS)                                                                                | Top bar, POS, Catalogue, Suppliers, Admin                                                          |
| `FilterBar`                 | Chip filters, status dropdowns, date-range picker, reset button                                                                                          | Catalogue, History, Ledger, Reports, Audit Logs                                                    |
| `Pagination`                | Cursor or page/limit controls with page-size cap                                                                                                         | All table screens                                                                                  |
| `MoneyDisplay`              | Renders integer **paise** via `formatInrFromPaise(paise, locale)` with `tabular-nums`                                                                    | POS, Dashboard, Inventory, Purchases, Khata, Billing                                               |
| `DateDisplay`               | Renders UTC ISO timestamps as `DD/MM/YYYY` in `Asia/Kolkata`                                                                                             | All tables, invoices, receipts, logs                                                               |
| `FileDropzone`              | Drag-and-drop CSV/image upload with row-validation preview                                                                                               | Bulk Product Import, Add Product, GST/Data Export                                                  |
| `Timeline` / `ActivityFeed` | Chronological audit/movement/payment entries                                                                                                             | Stock Movements, Staff Activity, Admin Audit Logs                                                  |
| `ReceiptPreview`            | Print-formatted thermal/A4 invoice (`@media print`) with monochrome logo                                                                                 | Fatafat Bill (`bill_success`, `printable_receipt`), GST Invoices                                   |

---

## 3. Navigation & Layout Components (`components/layout/`)

| Component         | Behavior / Specification                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AuthLayout`      | Centered/split card layout with light/dark lockup logo, `EN \| हिं` and theme switcher, no app sidebar                                                                             |
| `AppShell`        | Collapsible sidebar (`248px` expanded / `72px` collapsed), `64px` top bar, responsive `1440px` max-width content area                                                             |
| `AdminShell`      | Separate Super Admin navigation layer (`Platform Control Layer`), visually distinct context badge, never mixed with shop routes                                                   |
| `ShopSwitcher`    | Dropdown in sidebar displaying active shop name/city; switches `:shopId` route context (validated server-side)                                                                    |
| `TopBar`          | Global search, _Fatafat Bill_ quick-action button (optional), notification bell with count badge, `EN \| हिं` toggle, `Light / Dark / System` segmented toggle, user menu          |
| `MobileBottomNav` | Fixed bottom bar with top 4 actions (`Darshan`, `Stock`, `Fatafat`, `Andaza`) + **"More" sheet** button, `>= 44px` touch targets, `pb-safe` clearance so content is never covered |

---

## 4. Charts & Intelligence Components (`components/charts/`)

Stitch uses static SVG and CSS bars; implement as reusable themed React components (e.g., via `recharts`):

| Component             | Replaces Stitch Mockup In                            | Requirements                                                                                                               |
| --------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `SalesTrendBarChart`  | Dukaan Darshan, Sales Analytics, Super Admin Revenue | Responsive container, non-overlapping x-axis labels, INR tooltip, dark-mode tokens                                         |
| `DemandForecastChart` | Smart Andaza — Demand Forecasting                    | Historical line + predicted `p50` line + `p10–p90` confidence band, clear `dataCutoff` marker                              |
| `DistributionBarList` | Super Admin Plans Distribution, Payment Splits       | Horizontal progress bars with count + `%` and `tabular-nums`                                                               |
| `AgingBreakdownChart` | Khata Outstanding Payments, Expiry Risk              | Color-coded aging buckets (`0–7d`, `8–30d`, `30d+`)                                                                        |
| `RecommendationCard`  | Dashboard _Smart Andaza_ card, Smart Reorder         | Shows horizon, data-quality badge (`sufficient` / `insufficient history`), explanation bullets, and manual override action |

---

## 5. System & Feedback States (`components/feedback/`)

Stitch's interactive master design system doc mentions **9 system states**, though individual screens largely omit them. Every module must support:

1. **Loading / Skeleton** (`Skeleton`, `LoadingState`) — **0** Stitch screens include skeletons.
2. **Empty State** (`EmptyState`) — icon, concise bilingual message, primary CTA (e.g., _"Add your first product"_).
3. **Error State** (`ErrorState`) — safe message, `requestId` display for support, **Retry** button.
4. **Offline Banner** — crucial for kirana stores on spotty mobile data (never pretend writes succeeded offline).
5. **Permission Denied (403)** — clear explanation when role lacks permission (e.g., Cashier viewing profit).
6. **Plan Entitlement Gate** — upgrade cue when shop's plan excludes a feature (separate from RBAC).
7. **Insufficient Data State (AI)** — honest badge when product lacks sales history for forecasting.
8. **Destructive Confirmation (`ConfirmDialog`)** — required before void/refund, stock adjustment, staff deactivation, or plan cancellation.
9. **Success Toast / Inline Banner** — immediate feedback after save/create/payment.

---

## 6. Module-to-Component Mapping

| Module             | Core Shared Components Used                                                                | Feature-Specific Components to Build                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Auth & Onboarding  | `AuthLayout`, `BrandLogo`, `Input`, `Button`, `Toast`                                      | `OtpInput`, `OnboardingStepper`, `BusinessTypeSelector`                                                             |
| Dukaan Darshan     | `AppShell`, `StatCard`, `DataTable`, `SalesTrendBarChart`, `RecommendationCard`            | `AttentionQueueCard`, `QuickActionsStrip`, `ProductPerformanceList`                                                 |
| Fatafat Bill (POS) | `AppShell`, `SearchBar`, `Tabs`, `MoneyDisplay`, `Modal`, `ReceiptPreview`                 | `ProductQuickGrid`, `FastMovingChips`, `CartLineItem`, `DiscountGstSummary`, `HeldBillsDrawer`, `PaymentSplitModal` |
| Mera Stock         | `AppShell`, `DataTable`, `StatCard`, `FilterBar`, `Drawer`, `FileDropzone`                 | `StockLevelBar`, `MovementTypeBadge`, `BatchExpiryPill`, `CsvPreviewTable`, `AdjustmentReasonForm`                  |
| Kharidari          | `AppShell`, `DataTable`, `Select`, `DateDisplay`, `MoneyDisplay`                           | `PurchaseOrderLineEditor`, `GrnReceiveTable`, `SupplierDueCard`                                                     |
| Customers & Khata  | `AppShell`, `DataTable`, `Avatar`, `MoneyDisplay`, `Timeline`                              | `UdhaarEntryForm`, `KhataBalanceBadge`, `PaymentReminderComposer`                                                   |
| Smart Andaza       | `AppShell`, `DemandForecastChart`, `SalesTrendBarChart`, `RecommendationCard`, `DataTable` | `StockoutRiskBadge`, `ReorderQuantityEditor`, `DataQualityBanner`                                                   |
| Meri Team          | `AppShell`, `DataTable`, `Avatar`, `Badge`, `Modal`, `Switch`                              | `PermissionMatrixTable`, `InviteStaffModal`, `RolePresetCard`                                                       |
| Mera Plan          | `AppShell`, `Card`, `Badge`, `DataTable`, `ReceiptPreview`                                 | `PlanComparisonTable`, `UsageQuotaMeter`, `RazorpayCheckoutTrigger`                                                 |
| Settings           | `AppShell`, `Tabs`, `Input`, `Switch`, `FileDropzone`, `ConfirmDialog`                     | `ActiveSessionsList`, `InvoiceTemplatePreview`, `GstDetailsForm`                                                    |
| Super Admin        | `AdminShell`, `StatCard`, `DataTable`, `SalesTrendBarChart`, `DistributionBarList`         | `TenantStatusBadge`, `ServiceHealthCard`, `AuditDiffDrawer`                                                         |
