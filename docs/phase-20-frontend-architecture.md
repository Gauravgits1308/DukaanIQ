# DukaanIQ — Phase 20A: Frontend Architecture & Backend Integration Plan

**Scope:** Customers & Khata UI + POS Credit/Split, Credit Returns & Payment Reporting Integration  
**Checkpoint Type:** Read-Only Inspection & Architecture Planning (zero application code modified)  
**Design Baseline:** 11 Stitch references in `design_reference/customers_khata_*` + existing `fatafat_bill_*` POS screens  
**Backend Baseline:** Phases 19A–19D.3 (21/21 server test files, 162/162 tests passing; 4/4 client test files, 22/22 tests passing)

---

## 1. Current Frontend Architecture Assessment

### 1.1 Existing Stack & Tooling (`client/package.json`)

- **Core:** React `19.1.0`, TypeScript `5.8.3`, Vite `6.3.5`, Tailwind CSS `4.1.4` (`@tailwindcss/vite`).
- **Routing:** `react-router` `8.5.5` via `createBrowserRouter` in [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx).
- **Server State:** `@tanstack/react-query` `5.108.10` (`useQuery`, `useMutation`, `useQueryClient`).
- **Forms & Validation:** `react-hook-form` `7.94.0` + `@hookform/resolvers` `7.0.29` + shared Zod 4 contracts (`@dukaaniq/contracts`).
- **Localization:** `i18next` `27.2.17` + `react-i18next` `18.0.5` with `en` and `hi` bundles ([index.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/index.ts)). Namespace `customers` is **already registered** in `I18N_NAMESPACES`.
- **Charts & Icons:** `recharts` `3.11.3`, `material-symbols` `0.51.0` (Outlined), self-hosted `@fontsource/inter`, `@fontsource/noto-sans-devanagari`, `@fontsource/jetbrains-mono`.
- **Testing:** `vitest` `5.1.2`, `@testing-library/react` `16.3.3`, `@testing-library/user-event` `14.6.15`, `jsdom` `29.1.1`.
- **No new dependencies required.** Do **not** add Redux, Zustand, or Axios.

### 1.2 Established Patterns to Reuse

| Concern                 | Existing Implementation                                                                                                                                                                                            | Reuse Strategy for Phase 20                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **HTTP & Auth Refresh** | [apiClient.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/lib/apiClient.ts) (`apiRequest`, `apiRequestText`, single-flight 401 refresh, `ApiClientError` with `status`, `code`, `requestId`, `details`) | Build `customersApi.ts` using `apiRequest` / `apiRequestText` and Zod parsing, matching `posApi.ts` and `purchasesApi.ts`.                       |
| **Shells & Route Base** | `AppShell` (`panel="owner"` / `panel="staff"`), `OWNER_NAV_ITEMS`, `STAFF_NAV_ITEMS` ([navigation.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/config/navigation.ts))                                 | Mount Customers & Khata under **both** `/app/:shopId/customers/*` and `/staff/:shopId/customers/*` using `useCustomersBasePath()`.               |
| **Auth & Permissions**  | `RequireShop` ([RouteGuards.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/guards/RouteGuards.tsx)), `useAuth().hasPermission(shopId, permission)`                                                 | Mirror `PurchasesAccessGuard` with `CustomersAccessGuard` accepting `permission: Permission`. Backend remains authoritative.                     |
| **Sub-Navigation**      | `PurchasesSubNav` ([PurchasesSubNav.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/components/PurchasesSubNav.tsx)), `PosSubNav`, `InventorySubNav`                                 | Create `CustomersSubNav` with horizontal scroll (`overflow-x-auto`) and pill links matching existing design language.                            |
| **Design Tokens**       | [index.css](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/index.css) (`--dq-*` source vars mapped in Tailwind v4; `#145A43`, `#E6A23C`, `#F8F6EF`, `#202923`, dark mode `.dark`)                           | Use semantic tokens (`bg-surface`, `text-on-surface`, `border-outline-variant`, `text-primary`, `bg-error-container`, etc.). No hardcoded hexes. |
| **Formatting**          | [format.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/lib/format.ts) (`formatInrFromPaise`, `formatIndianNumber`, `formatDateIST`, `formatDateTimeIST`, `formatPercent`, `formatQuantity`)             | Reuse across all Khata & POS views. Add strict string-based `parseRupeesToPaise(input)` (no floating-point `Math.round(Number(val) * 100)`).     |

### 1.3 Existing Frontend Gaps Identified During Inspection

1. **Customers route is currently a placeholder:** Both `/app/:shopId/customers/*` and `/staff/:shopId/customers/*` render `<ModuleShellPage titleKey="customers:title" icon="groups" />` in [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx).
2. **`PaymentModal.tsx` lacks `CREDIT` and `SPLIT + CREDIT`:** [PaymentModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/components/PaymentModal.tsx) defines `type UiMethod = 'CASH' | 'UPI' | 'CARD' | 'SPLIT'` with no `CREDIT` tab, no `SPLIT` with `CREDIT`, and no customer credit-eligibility display. Also uses floating-point `Math.round(Number(val) * 100)` for rupee-to-paise input parsing.
3. **`PosWorkspacePage.tsx` lacks a live Customer picker:** [PosWorkspacePage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/PosWorkspacePage.tsx) stores only a free-form `PosCustomerSnapshot` (`{ name: 'Walk-in Customer' }`) with no shop customer search, no `customer.id` binding, and no live credit eligibility/limit/overdue badge.
4. **`posApi.ts` drops additive `refunds[]`:** [posApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/api/posApi.ts) `createReturnApi` only parses `{ return, refund }`, dropping the additive `refunds[]` array introduced in Phase 19D.2 (required to display both `KHATA_ADJUSTMENT` and excess `UPI_MANUAL`/`CUSTOMER_ADVANCE` rows on split-sale returns).
5. **`ReturnsRefundsPage.tsx` lacks Khata return semantics:** [ReturnsRefundsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/ReturnsRefundsPage.tsx) always shows `refundMethod` starting at `'CASH'`, does not show whether the selected sale has a linked receivable / credit tender, does not offer `KHATA_ADJUSTMENT` or `CUSTOMER_ADVANCE` / `excessRefundSettlement`, and estimates refund using float `Math.round((lineTotal * qty) / soldQty)`.
6. **`PaymentHistoryPage.tsx` omits Phase 19D.3 summary separation:** [PaymentHistoryPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/PaymentHistoryPage.tsx) shows `totalSalesMinor` without distinguishing `collectedMinor` vs `creditMinor`, shows `refundsMinor` without splitting `refundPayoutsMinor`, `khataAdjustmentsMinor`, and `customerAdvancesMinor`, and omits `CREDIT` from the method filter.
7. **CSV filename & download helper:** `PaymentHistoryPage.tsx` handles blob CSV downloads inline; extract a small shared `downloadCsvText(filename, csv)` utility for reuse by both POS Payments CSV and Customer Statement CSV.
8. **Route naming discrepancy in `docs/screen-inventory.md`:** The Phase 13 inventory suggested `/app/:shopId/khata/*` for 6 sub-screens while `router.tsx` and `navigation.ts` mount the module at `/app/:shopId/customers/*` and `/staff/:shopId/customers/*`. **Decision:** Keep all routes unified under `customers/*` (matching `inventory/*`, `purchases/*`, and existing sidebar links).

---

## 2. Backend-to-Frontend API Mapping (Exact Implemented Routes)

### 2.1 Customers & Khata Base: `/api/v1/shops/:shopId/customers`

All routes enforce `authenticate → requireShopMembership → authorize(permission)`.

| Method  | Path                                           | Permission                                   | Contract / Body / Query                                                                                                | Frontend Consumer                             |
| ------- | ---------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `GET`   | `/policy`                                      | `customers.read`                             | → `{ policy: ShopCreditPolicyDto }`                                                                                    | Credit Policy panel, Customer Form defaults   |
| `PUT`   | `/policy`                                      | `customers.policy.manage` _(Owner)_          | `updateShopCreditPolicySchema` → `{ policy }`                                                                          | Credit Policy Settings Modal/Section          |
| `GET`   | `/`                                            | `customers.read`                             | `search`, `segment`, `status`, `includeArchived`, `hasDues`, `overdue`, `sort`, `page`, `limit`                        | All Customers, POS Customer Picker            |
| `POST`  | `/`                                            | `customers.manage`                           | `createCustomerSchema` + `Idempotency-Key` (req if opening > 0) → `{ customer, duplicatePhoneMatches }`                | Add Customer Form                             |
| `GET`   | `/:customerId`                                 | `customers.read`                             | → `{ customer, openReceivables, recentPayments, creditEligibility }`                                                   | Customer Profile, POS Credit Panel            |
| `GET`   | `/:customerId/summary`                         | `customers.read`                             | → `{ summary }`                                                                                                        | Customer Quick Summary                        |
| `GET`   | `/:customerId/credit-settings`                 | `customers.credit.limit.manage`              | → `{ settings }`                                                                                                       | Edit Credit Limit Modal                       |
| `PATCH` | `/:customerId`                                 | `customers.manage`                           | `updateCustomerSchema`                                                                                                 | Edit Customer Form                            |
| `PATCH` | `/:customerId/credit-limit`                    | `customers.credit.limit.manage`              | `updateCustomerCreditLimitSchema` (`reason` req)                                                                       | Edit Credit Limit Modal                       |
| `POST`  | `/:customerId/archive`                         | `customers.manage`                           | → blocks `409 CUSTOMER_HAS_OPEN_BALANCE`                                                                               | Archive Confirmation Modal                    |
| `GET`   | `/:customerId/receivables`                     | `customers.ledger.read`                      | `status`, `sourceType`, `page`, `limit`                                                                                | Receivables Tab, Collection Allocation Picker |
| `GET`   | `/:customerId/receivables/:receivableId`       | `customers.ledger.read`                      | → `{ receivable }`                                                                                                     | Receivable Detail Drawer/Modal                |
| `POST`  | `/:customerId/udhaar`                          | `customers.udhaar.manual`                    | `createManualUdhaarSchema` + `Idempotency-Key`                                                                         | Record Manual Udhaar Page                     |
| `POST`  | `/:customerId/opening-jama`                    | `customers.opening_advance.create` _(Owner)_ | `createOpeningJamaSchema` + `Idempotency-Key`                                                                          | Opening Jama Modal                            |
| `GET`   | `/payments`                                    | `customers.ledger.read`                      | `customerId`, `method`, `status`, `verificationSource`, `fromDate`, `toDate`, `excludeNonCollections`, `page`, `limit` | Shop Collections Register                     |
| `GET`   | `/:customerId/payments`                        | `customers.ledger.read`                      | same filters                                                                                                           | Customer Profile Payments Tab                 |
| `POST`  | `/:customerId/payments`                        | `customers.payments.collect`                 | `createCustomerPaymentSchema` + `Idempotency-Key`                                                                      | Payment Collection (Jama) Page                |
| `GET`   | `/:customerId/payments/:paymentId`             | `customers.ledger.read`                      | → payment + allocations                                                                                                | Payment Receipt Modal                         |
| `POST`  | `/:customerId/payments/:paymentId/allocate`    | `customers.payments.collect`                 | `allocateCustomerAdvanceSchema` + `Idempotency-Key`                                                                    | Allocate Advance Modal                        |
| `GET`   | `/:customerId/advances`                        | `customers.ledger.read`                      | → `{ advances, totalUnallocatedAdvanceMinor }`                                                                         | Advances Section & Allocation Picker          |
| `POST`  | `/:customerId/payments/:paymentId/reverse`     | `customers.payments.reverse` _(Owner)_       | `reverseCustomerPaymentSchema` + `Idempotency-Key`                                                                     | Payment Reversal Modal                        |
| `GET`   | `/:customerId/adjustments`                     | `customers.ledger.read`                      | `direction`, `page`, `limit`                                                                                           | Adjustments History Tab                       |
| `POST`  | `/:customerId/adjustments`                     | `customers.adjustments.create` _(Owner)_     | `createCustomerAdjustmentSchema` + `Idempotency-Key`                                                                   | Manual Debit/Credit Adjustment Modal          |
| `GET`   | `/:customerId/ledger`                          | `customers.ledger.read`                      | `fromDate`, `toDate`, `entryType`, `direction`, `page`, `limit`                                                        | Customer Khata Ledger Page                    |
| `GET`   | `/:customerId/statement`                       | `customers.statements.export`                | `fromDate`, `toDate`                                                                                                   | Customer Statement View (Printable)           |
| `GET`   | `/:customerId/statement.csv`                   | `customers.statements.export`                | `fromDate`, `toDate` → `text/csv`                                                                                      | Statement CSV Download                        |
| `GET`   | `/aging`                                       | `customers.ledger.read`                      | `asOfDate`, `search`, `overdueOnly`, `bucket`, `page`, `limit`                                                         | Outstanding & Aging Page                      |
| `GET`   | `/overview`                                    | `customers.ledger.read`                      | `asOfDate`                                                                                                             | Customer Overview Dashboard                   |
| `GET`   | `/insights`                                    | `customers.ledger.read`                      | `asOfDate`, `severity`, `type`, `limit`                                                                                | Customer Insights Page                        |
| `GET`   | `/reminders/eligible`                          | `customers.ledger.read`                      | `category`, `asOfDate`, `upcomingWindowDays`, `search`, `page`, `limit`                                                | Payment Reminders — Eligible List             |
| `GET`   | `/:customerId/reminders`                       | `customers.ledger.read`                      | `page`, `limit`                                                                                                        | Customer Reminder History                     |
| `POST`  | `/:customerId/reminders/draft`                 | `customers.ledger.read`                      | `createCustomerReminderDraftSchema` + `Idempotency-Key`                                                                | Generate EN/HI WhatsApp Draft Modal           |
| `POST`  | `/:customerId/reminders/:reminderId/mark-sent` | `customers.ledger.read`                      | `markCustomerReminderSentSchema` + `Idempotency-Key`                                                                   | Mark Manually Sent Modal                      |

### 2.2 POS Integration Endpoints: `/api/v1/shops/:shopId/pos`

| Method | Path                         | Permission                                                                   | Phase 19D Integration Notes                                                                                                                                                             |
| ------ | ---------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/checkout`                  | `pos.sell` (+ `customers.credit.sell` if `CREDIT`)                           | Supports `CREDIT` (full) & `SPLIT` (`CASH`/`UPI`/`CARD` + max 1 `CREDIT`). Always validates `customer.id` ownership (`404`). Credit overrides remain **blocked**.                       |
| `POST` | `/sales/:saleId/returns`     | `pos.returns.create` (+ `pos.refunds.process` for payout/`CUSTOMER_ADVANCE`) | Returns `{ return, refund, refunds[] }`. Decision #4 priority: `KHATA_ADJUSTMENT` first, then `ORIGINAL_METHOD` or `CUSTOMER_ADVANCE`.                                                  |
| `POST` | `/returns/:returnId/refunds` | `pos.refunds.process`                                                        | Standalone refund; enforces Priority 1 (blocked while receivable open) and net collected non-credit bound.                                                                              |
| `GET`  | `/payments`                  | `sales.read`                                                                 | Returns additive `summary`: `collectedMinor`, `creditMinor`, `totalSalesMinor`, `refundPayoutsMinor`, `khataAdjustmentsMinor`, `customerAdvancesMinor`, `refundsMinor`, `pendingMinor`. |
| `GET`  | `/payments/export`           | `reports.read`                                                               | BigInt-exact `Amount (INR)` CSV with formula-injection neutralization and UTF-8.                                                                                                        |

---

## 3. Screen Inventory, Design References & Route Map

All routes are mounted under **both** `/app/:shopId/customers*` and `/staff/:shopId/customers*` via `useCustomersBasePath()` (with RBAC guards hiding/denying restricted pages cleanly).

| #   | Stitch Reference (`design_reference/`)         | Screen                                                                           | Route (`:base` = `/app/:shopId` or `/staff/:shopId`)      | Primary Permission                                         | Primary APIs                                                                                                                         |
| --- | ---------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `customers_khata_1._customer_overview`         | Customer Overview                                                                | `:base/customers`                                         | `customers.ledger.read` _(fallback to list for Cashier)_   | `GET /overview`, `GET /aging?limit=5`, `GET /insights?limit=5`                                                                       |
| 2   | `customers_khata_2._all_customers`             | All Customers                                                                    | `:base/customers/list`                                    | `customers.read`                                           | `GET /`, `POST /:id/archive`                                                                                                         |
| 3   | `customers_khata_3._add_edit_customer`         | Add / Edit Customer                                                              | `:base/customers/new`, `:base/customers/:customerId/edit` | `customers.manage`                                         | `POST /`, `PATCH /:id`, `GET /policy`                                                                                                |
| 4   | `customers_khata_4._customer_profile`          | Customer Profile (+ Credit Limit, Policy, Opening Jama, Adjustments tabs/modals) | `:base/customers/:customerId`                             | `customers.read` _(tabs gated by `customers.ledger.read`)_ | `GET /:id`, `PATCH /:id/credit-limit`, `POST /:id/opening-jama`, `POST /:id/adjustments`, `GET /:id/reminders`                       |
| 5   | `customers_khata_5._khata_udhaar_ledger`       | Khata / Udhaar Ledger                                                            | `:base/customers/:customerId/ledger`                      | `customers.ledger.read`                                    | `GET /:id/ledger`, `GET /:id/receivables`, `POST /:id/payments/:paymentId/reverse`                                                   |
| 6   | `customers_khata_6._record_udhaar`             | Record Manual Udhaar                                                             | `:base/customers/record-credit`                           | `customers.udhaar.manual`                                  | `GET /policy`, `GET /`, `POST /:id/udhaar`                                                                                           |
| 7   | `customers_khata_7._payment_collection`        | Payment Collection (Jama) & Advance Allocation                                   | `:base/customers/collect`                                 | `customers.payments.collect`                               | `GET /`, `GET /:id/receivables` _(see Risk #1)_, `POST /:id/payments`, `GET /:id/advances`, `POST /:id/payments/:paymentId/allocate` |
| 8   | `customers_khata_8._outstanding_payments`      | Outstanding & Aging                                                              | `:base/customers/outstanding`                             | `customers.ledger.read`                                    | `GET /aging`                                                                                                                         |
| 9   | `customers_khata_9._customer_statements`       | Customer Statements                                                              | `:base/customers/statements`                              | `customers.statements.export`                              | `GET /:id/statement`, `GET /:id/statement.csv`                                                                                       |
| 10  | `customers_khata_10._payment_reminders`        | Payment Reminders (WhatsApp Drafts)                                              | `:base/customers/reminders`                               | `customers.ledger.read`                                    | `GET /reminders/eligible`, `GET /:id/reminders`, `POST /:id/reminders/draft`, `POST /:id/reminders/:reminderId/mark-sent`            |
| 11  | `customers_khata_11._customer_insights`        | Customer Insights (Rule-Based)                                                   | `:base/customers/insights`                                | `customers.ledger.read`                                    | `GET /insights`                                                                                                                      |
| 12  | _Settings drawer/modal on Overview or Profile_ | Shop Credit Policy Settings                                                      | `:base/customers/policy` (or modal from Overview)         | `customers.policy.manage` _(Owner edit; read for all)_     | `GET /policy`, `PUT /policy`                                                                                                         |
| 13  | _Existing `fatafat_bill_1` POS_                | POS Workspace + `PaymentModal`                                                   | `:base/pos`                                               | `pos.sell` (+ `customers.credit.sell`)                     | `GET /customers`, `GET /customers/:id`, `POST /pos/checkout`                                                                         |
| 14  | _Existing `fatafat_bill_5` POS_                | Returns & Refunds                                                                | `:base/returns`                                           | `pos.returns.create` (+ `pos.refunds.process`)             | `POST /pos/sales/:id/returns`, `POST /pos/returns/:id/refunds`                                                                       |
| 15  | _Existing `fatafat_bill_6` POS_                | Payment History & CSV                                                            | `:base/sales/payments`                                    | `sales.read` (+ `reports.read` for CSV)                    | `GET /pos/payments`, `GET /pos/payments/export`                                                                                      |

> **Note on `CustomersSubNav`:** Include tabs `Overview`, `Customers`, `Record Udhaar` (if `customers.udhaar.manual`), `Collect (Jama)` (if `customers.payments.collect`), `Outstanding`, `Statements` (if `customers.statements.export`), `Reminders` (if `customers.ledger.read`), `Insights` (if `customers.ledger.read`), `Credit Policy` (Owner edit / read).

---

## 4. Component Reuse & New Component Inventory

### Reuse Existing Shared Components (Zero Duplication)

- `StatCard`, `DataTable`, `FilterBar`, `SearchBar`, `StatusIndicator`
- `Card`, `CardHeader`, `CardTitle`, `Button`, `Badge`, `Input`, `Select`, `Checkbox`, `Switch`, `Modal`, `Tabs`, `Pagination`, `Icon`, `Tooltip`, `Dropdown`
- `Alert`, `EmptyState`, `ErrorState`, `LoadingState`, `Skeleton`, `Toast`
- `BarChart`, `PieChart`, `BaseChart` (Recharts — aging distribution bar chart on Overview/Outstanding!)

### New Components (`client/src/features/customers/components/` & shared utils)

1. **`client/src/lib/money.ts`** (tiny pure helper): `parseRupeesToPaise(raw: string): number | null` (strict regex decimal parser using integer arithmetic — zero float `num * 100` drift!) and `downloadCsvText(filename, csv)`.
2. **`CustomersAccessGuard.tsx`** — mirrors `PurchasesAccessGuard.tsx` (`hasPermission(shopId, permission)`).
3. **`CustomersSubNav.tsx`** — horizontal pill tabs with `overflow-x-auto` and permission-aware visibility.
4. **`CustomerPicker.tsx`** — debounced search-as-you-type combobox/modal querying `GET /customers?search=...`, showing name, code, phone, status badge (`ACTIVE`/`ON_HOLD`/`ARCHIVED`), and optional credit summary. **Reused across** `PosWorkspacePage`, `RecordUdhaarPage`, `PaymentCollectionPage`, and `CustomerStatementsPage`!
5. **`CreditEligibilityCard.tsx`** — displays `creditEnabled`, `effectiveCreditLimitMinor` (or _"Not configured — blocks credit"_ when `null`), `grossOutstandingMinor`, separate `unallocatedAdvanceMinor`, `availableCreditMinor`, `overdueAmountMinor`, and exact block reason badges.
6. **`ConfirmFinancialActionModal.tsx`** — reusable confirmation modal requiring explicit checkbox/confirmation + mandatory `reason` (`min 3` chars) for **Archive**, **Credit Limit Change**, **Manual Debit/Credit Adjustment**, **Payment Reversal**, **Opening Jama**, and **Mark Reminder Sent**.
7. **`WhatsAppDraftModal.tsx`** — language toggle (`en` / `hi`), live preview of generated message + normalized `wa.me` link, honest notice (_"Opening WhatsApp does NOT prove message delivery"_), copy text button, external `target="_blank" rel="noopener noreferrer"` launch button, and separate manual **"Mark as Sent (User-Reported)"** action.
8. **`CreditReturnBreakdown.tsx`** — displayed inside `ReturnsRefundsPage` for credit-funded/split sales, showing `totalReturn`, `Priority 1: Khata Adjustment`, `Priority 2: Eligible Excess (Original Method vs Customer Advance)`, and `Collected non-credit cap`.

---

## 5. RBAC Permission Matrix (Frontend Visibility Matching Backend)

| Capability / Screen                                | `SHOP_OWNER` |  `MANAGER`   |  `CASHIER`   | Permission Checked                           |
| -------------------------------------------------- | :----------: | :----------: | :----------: | -------------------------------------------- |
| Customer Overview / Aging / Insights               |     Yes      |     Yes      |    **No**    | `customers.ledger.read`                      |
| All Customers list & basic profile                 |     Yes      |     Yes      |     Yes      | `customers.read`                             |
| Add / Edit / Archive Customer                      |     Yes      |     Yes      |    **No**    | `customers.manage`                           |
| Shop Credit Policy (view / edit)                   |  Yes / Yes   | Yes / **No** | Yes / **No** | `customers.read` / `customers.policy.manage` |
| Manage per-customer Credit Limit                   |     Yes      |     Yes      |    **No**    | `customers.credit.limit.manage`              |
| Khata Ledger, Receivables & Collections Register   |     Yes      |     Yes      |    **No**    | `customers.ledger.read`                      |
| Record Standalone Manual Udhaar                    |     Yes      |     Yes      |    **No**    | `customers.udhaar.manual`                    |
| Collect Customer Payment (Jama) & Allocate Advance |     Yes      |     Yes      |     Yes      | `customers.payments.collect`                 |
| Create Opening Jama (`OPENING_ADVANCE`)            |     Yes      |    **No**    |    **No**    | `customers.opening_advance.create`           |
| Reverse Customer Payment                           |     Yes      |    **No**    |    **No**    | `customers.payments.reverse`                 |
| Manual Debit/Credit Adjustment                     |     Yes      |    **No**    |    **No**    | `customers.adjustments.create`               |
| Customer Statement & CSV Export                    |     Yes      |     Yes      |    **No**    | `customers.statements.export`                |
| Reminders (Eligible, Drafts, History, Mark Sent)   |     Yes      |     Yes      |    **No**    | `customers.ledger.read`                      |
| POS Credit / Split Checkout (within policy)        |     Yes      |     Yes      |     Yes      | `pos.sell` + `customers.credit.sell`         |
| POS Credit Override                                | **Blocked**  | **Blocked**  | **Blocked**  | Inactive per approved Phase 19D decision     |
| POS Khata-Only Return Adjustment                   |     Yes      |     Yes      |    **No**    | `pos.returns.create`                         |
| POS Refund Payout / Customer Advance Return        |     Yes      |     Yes      |    **No**    | `pos.refunds.process`                        |
| POS Payments CSV Export                            |     Yes      |     Yes      |    **No**    | `reports.read`                               |

---

## 6. Financial UX Safeguards

1. **Never conflate credit with cash collected:** POS `PaymentHistoryPage` shows `Collected (Cash/UPI/Card)` separately from `Credit Extended (Udhaar)`.
2. **Gross exposure vs unallocated advances:** Every Khata KPI, Customer Profile, Aging row, and POS `CreditEligibilityCard` displays `Gross Outstanding (Baaki)` and `Unallocated Advance (Jama)` as separate values — never silently netted in limit checks.
3. **`null` credit limit honesty:** Label `null` explicitly as **"Not configured (credit blocked)"**, never _"Unlimited"_.
4. **No override input:** Do **not** render a `creditOverrideReason` input in `PaymentModal` or `RecordUdhaarPage`. Display exact backend block explanations (`CUSTOMER_OVERDUE_BLOCKED`, `CREDIT_LIMIT_NOT_CONFIGURED`, `CREDIT_LIMIT_EXCEEDED`, `CREDIT_DISABLED`, `CUSTOMER_ARCHIVED`).
5. **Dual-line return clarity:** Show `KHATA_ADJUSTMENT` (Priority 1, ₹0 cash out) separately from `Refund Payout` or `Customer Advance` (Priority 2, bounded by collected non-credit amount).
6. **Reversal & adjustment visual separation:** Render `PAYMENT_REVERSAL` and `CREDIT_ADJUSTMENT` rows with distinct warning/error badges, immutable tags, and mandatory audit reasons.
7. **Honest WhatsApp draft status:** Never display "Delivered", "Read", or green delivery checkmarks. Label draft rows `Draft generated (not sent)` and manual child events `Manually marked sent (unverified)`.
8. **Idempotency key reuse on retry:** Hold a single `pendingKeyRef` per form submission fingerprint (matching `PosWorkspacePage.tsx` and `ReturnsRefundsPage.tsx`) so network retries never double-post payments, Udhaar, adjustments, reversals, or drafts.
9. **No mock/fake production data:** Every KPI, chart, table, and badge binds strictly to real backend responses with proper loading, empty, error+retry, and success states.

---

## 7. Technical Architecture & Feature Folder Structure

```text
client/src/
  lib/
    money.ts                          # parseRupeesToPaise (no float drift), downloadCsvText
  features/customers/
    api/customersApi.ts               # Zod-validated apiRequest/apiRequestText wrappers
    hooks/useCustomersBasePath.ts     # /app/:shopId/customers vs /staff/:shopId/customers
    components/
      CustomersAccessGuard.tsx
      CustomersSubNav.tsx
      CustomerPicker.tsx              # Reused by POS checkout & Khata forms
      CreditEligibilityCard.tsx
      ConfirmFinancialActionModal.tsx
      WhatsAppDraftModal.tsx
    pages/
      CustomerOverviewPage.tsx
      CustomersListPage.tsx
      CustomerFormPage.tsx
      CustomerProfilePage.tsx
      CustomerLedgerPage.tsx
      RecordUdhaarPage.tsx
      PaymentCollectionPage.tsx
      OutstandingAgingPage.tsx
      CustomerStatementsPage.tsx
      PaymentRemindersPage.tsx
      CustomerInsightsPage.tsx
      ShopCreditPolicyPage.tsx
```

- **Query key convention:** `['customers', shopId, ...]`. On any mutating action (collection, allocation, Udhaar, adjustment, reversal, credit-limit change, POS credit checkout, credit-sale return), invalidate `['customers', shopId]` and (where applicable) `['pos', shopId]` and `['inventory', shopId]`.
- **Error mapping:** Map `ApiClientError.code` (`CUSTOMER_REQUIRED_FOR_CREDIT`, `CREDIT_LIMIT_NOT_CONFIGURED`, `CREDIT_LIMIT_EXCEEDED`, `CUSTOMER_OVERDUE_BLOCKED`, `CUSTOMER_ARCHIVED`, `CUSTOMER_HAS_OPEN_BALANCE`, `MANUAL_UDHAAR_DISABLED`, `IDEMPOTENCY_KEY_REUSED`, `OVERPAYMENT_NOT_ALLOWED`, `REFUND_EXCEEDS_PAID`, `DUPLICATE_PAYMENT_REFERENCE`, `PAYMENT_REVERSAL_NOT_ALLOWED`) to clear localized EN/HI messages via `customers:errors.*` and `pos:errors.*`.
- **Localization:** Add complete `en` and `hi` keys under existing `customers` namespace plus additive keys under `pos` for credit/split checkout, credit-sale returns, and payment breakdown cards.
- **No external state library:** React Query + local form state (`react-hook-form` + `zodResolver` for multi-field forms) matches Inventory, POS, and Purchases.

---

## 8. Implementation Checkpoints & Testing Strategy

| Checkpoint | Deliverable                                                                                                                                                                                                                                                                                                                   | Key Tests                                                                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **20B**    | Foundation (`money.ts`, `customersApi.ts`, `CustomersAccessGuard`, `CustomersSubNav`, `CustomerPicker`, `CreditEligibilityCard`, `ConfirmFinancialActionModal`, EN/HI base keys, routes) + **Customers CRUD, Profile, Credit Limit & Shop Credit Policy**                                                                     | Unit tests for `parseRupeesToPaise`; RTL tests for list/search/filter, duplicate-phone warning, create/edit/archive blocked on open balance, credit limit audit reason, Owner-only policy toggle.                 |
| **20C**    | **Khata Operations:** Record Manual Udhaar, Payment Collection (Jama) & Advance Allocation, Opening Jama (Owner), Unified Ledger, Reversal (Owner), Manual Debit/Credit Adjustments (Owner)                                                                                                                                   | FIFO vs explicit allocation, idempotent retry reuse, `REVERSED` badge & compensating ledger entry, RBAC hiding/blocking for Manager vs Cashier vs Owner, Indian INR/IST formatting.                               |
| **20D**    | **Reporting & Reminders:** Customer Overview (with Recharts aging chart), Outstanding & Aging, Customer Statements (+ printable & CSV download), Rule-Based Insights, Payment Reminders + `WhatsAppDraftModal` (`en`/`hi`, honest `wa.me` status, manual mark-sent)                                                           | Aging bucket filters, truncated statement banner, formula-safe CSV trigger, EN/HI draft preview & manual mark-sent lifecycle (no "delivered" copy).                                                               |
| **20E**    | **POS Integration:** `CustomerPicker` + `CreditEligibilityCard` in `PosWorkspacePage`, `CREDIT` & `SPLIT + CREDIT` in `PaymentModal`, `createReturnApi` returning `refunds[]`, `CreditReturnBreakdown` in `ReturnsRefundsPage`, Phase 19D.3 summary cards & `CREDIT` filter in `PaymentHistoryPage`, shared `downloadCsvText` | Full credit & split checkout flows, walk-in blocked, `null`/over-limit/overdue blocked (zero override UI), split-sale return showing Khata + excess refund/advance separately, collected vs credit summary cards. |
| **20F**    | **E2E Verification, Responsive/Theme/Locale Audit & Regression**                                                                                                                                                                                                                                                              | Full `server` + `client` tests, `format:check`, `git diff --check`, `typecheck`, `lint`, `build`, plus browser check across desktop/tablet/mobile, light/dark, EN/HI.                                             |

---

## 9. Risks, Open Questions & Unresolved Backend Considerations

1. **Cashier receivable-selection gap on `Payment Collection`:** Currently `CASHIER` has `customers.payments.collect` (and `customers.read`) but **not** `customers.ledger.read`. Calling `GET /customers/:customerId/receivables` requires `customers.ledger.read`, so a Cashier on `PaymentCollectionPage` can record an **auto-FIFO** or **unallocated advance** payment cleanly, **but cannot list individual bills for explicit invoice picking** without either (a) restricting Cashier UI to auto-FIFO/unallocated collection (recommended — preserves Decision #7!), or (b) adding a narrow backend endpoint later.
2. **Duplicate-phone warning on customer create/edit:** `POST /customers` returns `duplicatePhoneMatches` in the response (not a blocking error); the UI should display a clear non-blocking warning banner with links to matching profiles.
3. **Policy lazy creation note:** Reading `GET /customers/policy` may lazily initialize the default policy document for a new shop; reporting endpoints (`/overview`, `/aging`, `/insights`) never write.
4. **No credit overrides or `voidSale`:** Explicitly excluded from Phase 20 until approved in a future phase.
5. **Unverified existing `pos.test.tsx` / `inventory.test.tsx` stderr warnings:** Existing client tests pass (`22/22`) with React `act(...)` warnings in `inventory.test.tsx`; do not refactor unrelated test files during Phase 20.
6. **CSV row cap:** `exportPaymentsCsv` caps at 5,000 rows and `GET /statement` caps at 10,000 rows (`truncated: true` badge must be shown when `truncated === true`).

---

_End of Phase 20A Frontend Architecture & Integration Plan._

---

## 10. Phase 20B Implementation Summary (Completed)

**Scope Delivered:** Shared customer frontend foundation + complete Customer Management, Credit Settings, and Shop Credit Policy UI wired under both `/app/:shopId/customers/*` and `/staff/:shopId/customers/*` (no parallel `/khata/*` routes).

### 10.1 Added & Modified Files

- **Shared money/CSV utility:** [money.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/lib/money.ts) — pure string/`BigInt` `parseRupeesToPaise`, `formatPaiseToRupees`, `formatPaiseForInput`, and `downloadCsvText` (zero floating-point math).
- **Feature API & hook:** [customersApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/api/customersApi.ts), [useCustomersBasePath.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/hooks/useCustomersBasePath.ts).
- **Shared customer components:** [CustomersAccessGuard.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CustomersAccessGuard.tsx), [CustomersSubNav.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CustomersSubNav.tsx), [CreditEligibilityCard.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CreditEligibilityCard.tsx), [ConfirmFinancialActionModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/ConfirmFinancialActionModal.tsx).
- **Pages:** [CustomersListPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomersListPage.tsx), [CustomerFormPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerFormPage.tsx), [CustomerProfilePage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerProfilePage.tsx), [CustomerCreditSettingsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerCreditSettingsPage.tsx), [ShopCreditPolicyPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/ShopCreditPolicyPage.tsx).
- **Routing & i18n:** [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx), [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts), [hi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/hi.ts) (100% EN/HI key parity).
- **Tests:** [money.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/money.test.ts), [customers.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/customers.test.tsx).

### 10.2 Route Table (Mounted Under `/app/:shopId` and `/staff/:shopId`)

- `customers` → `CustomersListPage`
- `customers/new` → `CustomerFormPage` (create mode; before `:customerId`)
- `customers/policy` → `ShopCreditPolicyPage` (before `:customerId`)
- `customers/:customerId` → `CustomerProfilePage`
- `customers/:customerId/edit` → `CustomerFormPage` (edit mode)
- `customers/:customerId/credit` → `CustomerCreditSettingsPage`

### 10.3 Noted Repository Alignment Details

- Router lives at `client/src/app/router.tsx` and navigation lives at `client/src/config/navigation.ts` (not root `client/src/router.tsx` / `client/src/navigation.ts`).
- `GET /customers` does not accept a `creditEnabled` query parameter, so `CustomersListPage` exposes only backend-supported filters (`search`, `status`, `segment`, `hasDues`, `overdue`, `includeArchived`, `sort`, `page`).
- `CustomerPicker.tsx` is deferred to Phase 20C/20E when Khata transaction forms and POS customer selection consume it.

### 10.4 Remaining Scope (Not Yet Implemented)

- **Phase 20C:** Manual Udhaar, Payment Collection (Jama), Advance Allocation, Opening Jama, Unified Ledger, Payment Reversal, Manual Adjustments.
- **Phase 20D:** Overview, Aging & Insights, Statements & CSV Export, Reminders & WhatsApp Drafts.
- **Phase 20E:** POS Customer Picker, `CREDIT` / `SPLIT + CREDIT` checkout, Credit-sale Returns (`refunds[]`), Payment History breakdown cards & `CREDIT` filter.
- **Phase 20F:** Final E2E browser, responsive, theme & locale audit.

---

## 11. Phase 20C Implementation Summary (Completed)

**Scope Delivered:** Complete Khata Operations & Payment Collection frontend integrated against the real Phase 19 backend endpoints under both `/app/:shopId/customers/*` and `/staff/:shopId/customers/*` (no parallel `/khata/*` routes, no backend modifications, no frontend balance math).

### 11.1 Added & Modified Files

- **API wrappers extended:** [customersApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/api/customersApi.ts) — added Zod-validated wrappers for summary, receivables listing, manual Udhaar, customer payments listing/detail/collection, advance listing/allocation, opening _Jama_, payment reversal, adjustments listing/creation, and unified ledger (`Idempotency-Key` header + body field on all mutations).
- **Shared components:**
  - [CustomerPicker.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CustomerPicker.tsx) — server-side searchable, paginated, shop-isolated customer picker.
  - [KhataBalanceSummary.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/KhataBalanceSummary.tsx) — reuses `CreditEligibilityCard` and renders backend period summary & reconciliation badge without local math.
  - [ManualUdhaarForm.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/ManualUdhaarForm.tsx) — standalone policy-gated manual Udhaar workflow (no fake POS sale/cash/override).
  - [PaymentCollectionForm.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/PaymentCollectionForm.tsx) — supports `CASH`, `UPI`, `CARD`, `BANK_TRANSFER`, `CHEQUE` (ref required), `OTHER`; auto-FIFO, unallocated advance, and Owner/Manager-only explicit receivable allocation.
  - [OpeningAdvanceForm.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/OpeningAdvanceForm.tsx) — Owner-only `OPENING_ADVANCE` workflow explicitly marked as excluded from daily cash collections.
  - [CustomerLedgerTable.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CustomerLedgerTable.tsx) — renders backend chronological order (`entryDate`, `createdAt`, `_id`) with exact signed INR values and _Baaki_/_Jama_ badges.
  - [PaymentReversalModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/PaymentReversalModal.tsx) — Owner-only immutable compensating reversal workflow.
  - [CustomerAdjustmentModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CustomerAdjustmentModal.tsx) — Owner-only `DEBIT_RECEIVABLE` / `CREDIT_RECEIVABLE` adjustment workflow.
- **Pages & profile enhancement:**
  - [RecordUdhaarPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/RecordUdhaarPage.tsx) (`customers/record-credit`)
  - [PaymentCollectionPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/PaymentCollectionPage.tsx) (`customers/collect`)
  - [OpeningJamaPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/OpeningJamaPage.tsx) (`customers/opening-jama`)
  - [CustomerLedgerPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerLedgerPage.tsx) (`customers/:customerId/ledger`)
  - [CustomerProfilePage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerProfilePage.tsx) — integrated `KhataBalanceSummary`, permission-gated quick actions, recent payments list (strictly hidden/unqueried for Cashiers), Owner-only reversal & adjustment modals.
- **Routing, nav & i18n:** [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx), [CustomersSubNav.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CustomersSubNav.tsx), [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts), [hi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/hi.ts) (100% EN/HI key parity).
- **Tests:** [customers-khata.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/customers-khata.test.tsx).

### 11.2 Cashier Permission Boundary Enforcement

- `PaymentCollectionForm` checks `hasPermission(shopId, 'customers.ledger.read')` **before** enabling any receivable query or exposing the explicit-allocation option.
- `CustomerLedgerPage` gates `ledger`, `payments`, and `adjustments` queries on `canReadLedger` inside `CustomersAccessGuard`.
- `CustomerProfilePage` gates `payments` query and ledger/Udhaar/Opening-Jama links on exact backend permissions.

### 11.3 Final Correction — Post-Collection Advance Reallocation UI (Completed)

- **Component:** [CustomerAdvanceAllocationPanel.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CustomerAdvanceAllocationPanel.tsx), integrated inside [CustomerLedgerPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerLedgerPage.tsx) immediately below `CustomerLedgerTable`.
- **Actual API Contract Used:**
  - `GET /api/v1/shops/:shopId/customers/:customerId/advances` (`getCustomerAdvancesApi`, requires `customers.ledger.read`)
  - `GET /api/v1/shops/:shopId/customers/:customerId/receivables` (`listCustomerReceivablesApi`, requires `customers.ledger.read`)
  - `POST /api/v1/shops/:shopId/customers/:customerId/payments/:paymentId/allocate` (`allocateCustomerAdvanceApi`, requires `customers.payments.collect`, accepts `autoAllocateFifo: true` OR non-empty `allocations[]`, `Idempotency-Key` header + body field)
- **Permission Enforcement:** Gated on **both** `customers.ledger.read` and `customers.payments.collect` (`SHOP_OWNER` and `MANAGER` allowed; `CASHIER` returns `null` with zero calls to `/advances`, `/receivables`, or `/allocate`).
- **Financial Handling & Query Invalidation:** Uses `parseRupeesToPaise` / `formatPaiseToRupees` from `client/src/lib/money.ts` with zero local balance/allocation math; treats backend `allocationEvent` response as authoritative; displays clear `409 IDEMPOTENCY_KEY_REUSED` message; invalidates `detail`, `summary`, `advances`, `receivables`, `payments`, `ledger` (customer-scoped), and `list` (shop-scoped) on success.
- **Tests:** [customer-advance-allocation.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/customer-advance-allocation.test.tsx).
- **Remaining Scope:** Single-target explicit allocation or Auto-FIFO per submission (multi-receivable split form for an advance is deferred; backend supports `allocations[]` up to 100 items). Phases **20D** (Overview, Aging, Insights, Statements/CSV, Reminders/WhatsApp), **20E** (POS Credit/Split/Returns/Payment Summary), and **20F** (E2E responsive/theme/locale audit) remain unimplemented.

---

## 12. Phase 20D Implementation Summary (Completed)

**Scope Delivered:** Read-only Khata Overview Dashboard, Receivable Aging Dashboard, Deterministic Rule-Based Customer Insights, Customer Statements & Dedicated CSV Export, and Manual Customer Reminders & WhatsApp Draft Workflows—integrated under both `/app/:shopId/customers/*` and `/staff/:shopId/customers/*`.

### 12.1 Screens & Routes Implemented

- `customers/khata-overview` → [KhataOverviewPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/KhataOverviewPage.tsx) (`customers.ledger.read`)
- `customers/aging` → [ReceivableAgingPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/ReceivableAgingPage.tsx) (`customers.ledger.read`)
- `customers/insights` → [CustomerInsightsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerInsightsPage.tsx) (`customers.ledger.read`)
- `customers/reminders` → [CustomerRemindersPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerRemindersPage.tsx) (`customers.ledger.read`)
- `customers/:customerId/statement` → [CustomerStatementPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/pages/CustomerStatementPage.tsx) (`customers.statements.export`)

### 12.2 Shared Components & API Wrappers

- [ReceivableAgingChart.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/ReceivableAgingChart.tsx) — wraps Recharts `BarChart` with exact integer paise bucket values returned by the backend.
- [WhatsAppDraftModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/WhatsAppDraftModal.tsx) — EN/HI draft generation, exact backend `whatsappDraftUrl`, copy text, explicit manual mark-sent event with mandatory audit note + checkbox + idempotency key, honest `Delivery not verified` badges.
- [ReminderHistoryList.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/ReminderHistoryList.tsx) — distinguishes `DRAFT_GENERATED` vs `MANUALLY_MARKED_SENT`, always displays `Delivery not verified`.
- API wrappers added in [customersApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/api/customersApi.ts): `getCustomerOverviewReportApi`, `getCustomerAgingReportApi`, `getCustomerInsightsApi`, `getCustomerStatementApi`, `exportCustomerStatementCsvApi` (uses `apiRequestText` + `downloadCsvText`), `listEligibleRemindersApi`, `listCustomerRemindersApi`, `createCustomerReminderDraftApi`, `markCustomerReminderSentApi`.

### 12.3 Verification Notes & Limitations

- `GET /overview` does not return monthly cash-collection totals; the dashboard displays only the exact backend-returned exposure, overdue, advance, and customer-count metrics without inventing or summing collection figures.
- Customer statements use the backend `10,000`-row cap (`MAX_STATEMENT_ROWS`) and show an explicit truncation warning when `statement.truncated === true`.
- Aging bucket query values verified against `customers-aging.service.ts`: `NOT_DUE`, `1_30`, `31_60`, `61_90`, `90_PLUS`.
- Phases **20E** (POS Credit/Split/Returns/Payment Summary) and **20F** (E2E responsive/theme/locale audit) remain unimplemented.

---

## 13. Phase 20E Implementation Summary (Completed)

**Scope Delivered:** Integrated the completed Customers & Khata and Phase 19D backend credit capabilities directly into the existing POS workspace, payment modal, returns/refunds page, and payment history page—without modifying backend code, activating credit overrides, or adding dependencies.

### 13.1 Added & Modified Files

- **New shared component:** [POSCreditEligibilityPanel.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/components/POSCreditEligibilityPanel.tsx) — fetches `GET /customers/:customerId/summary` (`customers.read`), displays gross outstanding separately from unallocated advance, labels `null` limit as **"Not configured"**, surfaces overdue warnings, and explicitly states credit overrides are inactive.
- **API wrapper extended:** [posApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/api/posApi.ts) — `createReturnApi` now parses additive `refunds[]` (preserving dual `KHATA_ADJUSTMENT` + `CUSTOMER_ADVANCE` / payout rows) while keeping backward compatibility with `{ return, refund }`.
- **Checkout & customer selection:**
  - [PosWorkspacePage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/PosWorkspacePage.tsx) — embeds existing `CustomerPicker` inside the customer modal (gated by `customers.read`), preserves Walk-in option, forwards `customer.id` to preview/checkout, passes `shopId`/`selectedCustomerId`/`canSellCredit` to `PaymentModal`, and invalidates `['customers', shopId]` after customer-linked checkout.
  - [PaymentModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/components/PaymentModal.tsx) — migrated all rupee-to-paise parsing to `parseRupeesToPaise` / `formatPaiseForInput` / `formatPaiseToRupees` (zero floating-point math); added **`CREDIT`** mode and **`SPLIT + CREDIT`** mode gated by `customers.credit.sell`; blocks credit without a linked shop customer; requires explicit confirmation checkbox; zero override input.
- **Returns & refunds:** [ReturnsRefundsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/ReturnsRefundsPage.tsx) — shows original sale `payments[]`, Priority 1 `KHATA_ADJUSTMENT` explanation on credit/split sales, `pos.refunds.process`-gated `excessRefundSettlement` (`ORIGINAL_METHOD` vs `CUSTOMER_ADVANCE`), `BigInt` display-only preview estimate, confirmation checkbox, duplicate-submit lock, and renders server-confirmed **`refunds[]`**.
- **Payment summaries & CSV:** [PaymentHistoryPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/PaymentHistoryPage.tsx) — renders separate `totalSalesMinor`, `collectedMinor`, `creditMinor`, `cashMinor`, `upiMinor`, `cardMinor`, `refundPayoutsMinor`, `khataAdjustmentsMinor`, `customerAdvancesMinor`, and `pendingMinor` cards; adds `CREDIT` filter; displays Cashier refund-scope notice; reuses `downloadCsvText`.
- **Tests & i18n:** [pos-credit-integration.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/pos-credit-integration.test.tsx), [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts), [hi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/hi.ts) (100% EN/HI key parity).

### 13.2 Remaining Scope

- **Phase 20F:** Final E2E browser, responsive, cross-theme, and full locale audit across all modules.
- Credit overrides and sale void/cancellation remain intentionally disabled.

---

## 14. Phase 20F Final End-to-End & Frontend Quality Audit (Completed)

**Verification Type Distinction:**

- **Automated Unit / Component / Integration Tests:** Full Vitest + React Testing Library client suite (`client/tests/`) and full MongoDB replica-set server integration suite (`server/tests/`).
- **Static Code Audit:** Automated scans covering floating-point money usage, hardcoded hex colors, query-key `shopId` scoping, mutation idempotency/locking, external-link `rel` attributes, XSS sinks (`dangerouslySetInnerHTML`), and full EN/HI key parity across all 1,430 keys.
- **Browser E2E Automation:** No Playwright/Cypress/E2E framework is installed in `package.json` (and none was added per Phase 20F rules). Interactive visual checks across the 6 viewport breakpoints (360×800 through 1440×900) and live light/dark browser screenshots remain manual post-audit checks.

### 14.1 Defects Discovered & Fixed

| #   | Severity | Area                                            | Root Cause                                                                                                                                                                                     | Fix Applied                                                                                                                                                                | Regression Test                                                                                                                               |
| --- | -------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **P0**   | Cache safety / logout & session expiry          | `AuthProvider.clearAuth()` cleared in-memory token and React state but did not call `queryClient.clear()`, leaving cached customer/POS financial data in TanStack Query on shared counter PCs. | Added `queryClient.clear()` inside `clearAuth()` in [AuthProvider.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/auth/context/AuthProvider.tsx).      | [phase-20f-audit.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/phase-20f-audit.test.tsx) (logout & expired-refresh tests) |
| 2   | **P2**   | Financial precision (pre-existing Phase 17)     | `PosWorkspacePage.tsx` still used `Math.round(Number(value) * 100)` and `(amountMinor / 100).toFixed(2)` for line/bill discount parsing and held-bill resume.                                  | Replaced all three with `parseRupeesToPaise` / `formatPaiseForInput` from [money.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/lib/money.ts).                  | Existing `pos.test.tsx` + `money.test.ts`                                                                                                     |
| 3   | **P3**   | External link hardening (pre-existing Phase 17) | `SaleDetailInvoicePage.tsx` WhatsApp share anchor used `rel="noreferrer"` instead of `rel="noopener noreferrer"`.                                                                              | Updated to `rel="noopener noreferrer"` in [SaleDetailInvoicePage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/SaleDetailInvoicePage.tsx). | Static scan                                                                                                                                   |

### 14.2 Audit Observations (Non-Blocking / Pre-Existing)

- **P3 Over-invalidation (Phase 18):** `GoodsReceiptPage.tsx`, `PurchaseReturnsPage.tsx`, and `SupplierPaymentsPage.tsx` invalidate `['inventory']` and `['purchases']` without `shopId`. Safe (no cross-tenant read leak), deferred from Phase 20F to avoid unrequested Phase 18 refactoring.
- **Bundle size warning:** Existing Vite chunk-size warning (>500 kB single JS chunk) remains unchanged and pre-existing.
- **Theme safety:** `0` hardcoded hex colors across `client/src/features/customers/` and `client/src/features/pos/`.
- **Query-key isolation:** `0` queries missing `shopId` across `client/src/features/customers/` and `client/src/features/pos/`.
- **Localization parity:** `1,435` EN keys and `1,435` HI keys (`0` missing in either direction; enforced by automated test).
- **XSS / external links:** `0` `dangerouslySetInnerHTML` usages; both `target="_blank"` anchors use `rel="noopener noreferrer"`.
- **RBAC & Idempotency:** All Phase 20B–20E financial mutations verified to use `Idempotency-Key` + submit lock; Cashiers remain strictly prevented from querying `/ledger`, `/receivables`, `/payments`, `/advances`, `/adjustments`, `/overview`, `/aging`, `/insights`, `/statement`, or `/reminders`.

### 14.3 Deferred / Known Limitations

- Multi-receivable manual split form inside `CustomerAdvanceAllocationPanel` (single target or Auto-FIFO per request).
- `GET /overview` omits monthly cash-collection totals (deliberately not invented client-side).
- Credit overrides and sale void/cancellation remain intentionally disabled.
- No automated Playwright/Cypress browser suite is configured in this repository.

### 14.4 Live Chrome Verification & Additional Fixes (Completed)

Executed against `http://localhost:5173/` (backend `http://localhost:4000`, MongoDB local replica set `rs0`) via Chrome DevTools MCP auto-connect using synthetic data only (`phase20f.verify@example.com`, `shopId: 6b34e661f324bbc582ce0585`).

- **Journeys J1–J8:** All 8 critical user journeys executed end-to-end (Auth/onboarding, inventory setup, cash/credit/split POS checkout, invoice verification, payment collection, ledger reconciliation, Khata overview/aging/insights/statement/CSV/reminders, credit-split return/refund & Payment History cards + `CREDIT` filter, Light/Dark & EN/HI checks with form-value preservation, and logout redirect/protected-route guard).
- **Additional Defects Fixed & Live Re-Verified:**
  - **DEF-01 (P1):** Wrapped `Button` (`Fatafat Bill`, hamburger menu) and `ThemeSwitcher` in visibility containers in [AppShell.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/components/layout/AppShell.tsx) so `inline-flex` cannot override `hidden` (since `cn()` does not run `tailwind-merge`); moved `ThemeSwitcher` into the mobile/tablet drawer footer; moved sticky sidebar breakpoint from `md:` to `lg:` (`1024px`) so portrait tablets (`768×1024`) get full width with drawer + bottom nav (`pb-24`). Live verified on `360×800`, `390×844`, `430×932`, `768×1024`, `1024×768`, and desktop (`1440×900` / `1920×1200`).
  - **DEF-02 (P2):** Replaced misleading `Total Paid` on credit/split invoices in [SaleDetailInvoicePage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/SaleDetailInvoicePage.tsx) with `Grand Total` plus `Paid Now` and `Credit / Udhaar` rows, and derived success banners from actual payment breakdown (`creditSuccessBanner`, `partialSuccessBanner`, `successBanner` in [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts) / [hi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/hi.ts)). Live verified on `INV-2627-000002` and `INV-2627-000003`.
  - **DEF-03 (P2):** Subscribed [PaymentCollectionForm.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/PaymentCollectionForm.tsx) to `getCustomerApi` (`customers.read` only) so the selected customer chip updates live after mutation invalidation. Live verified: `₹300.00` → `₹250.00` immediately after `RCP-2627-000002` without refresh.
  - **DEF-05 (P3):** Truncated header breadcrumb, prevented CTA wrapping in `AppShell.tsx`, and hid mobile pill scrollbars in [PosSubNav.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/components/PosSubNav.tsx) and [CustomersSubNav.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/customers/components/CustomersSubNav.tsx). Live verified.
  - **DEF-06 (P3):** Replaced `attach_money` (`$`) with `currency_rupee` (`₹`) on the Cash summary card in [PaymentHistoryPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/PaymentHistoryPage.tsx). Live verified.
  - **A11y polish (P3):** Added `role="presentation"` to `<li role="presentation">` inside `CustomerPicker` `role="listbox"`.
- **Remaining Non-Blocking / Pre-Existing Observations:**
  - `POST /api/v1/auth/refresh` returned `429` once after rapid post-logout reloads (backend rate limiter — not modified).
  - Pre-existing copy/enum polish in Phase 14/15 screens (`/auth/register` Phase 15 hint, `/onboarding/*` read-only asterisks & raw enums, `/dashboard` Phase 14 badge, sidebar `SHOP_OWNER`, ledger `SALE`/`CUSTOMER_PAYMENT`/`RECORDED`, `"Walk-in Customer"` in Hindi POS).
  - `Super Admin` menu entry in `AppShell.tsx` is confirmed dev-only (`import.meta.env.DEV`).
  - Minor unverified items: JS `scrollWidth` numeric dumps on smaller viewports (visually confirmed via `recording_3.mp4`), DOM `target`/`rel` check on the Reminders WhatsApp draft modal link, visual pixel check of the `Payment Modal` footer specifically inside `1366×768` height (DOM verified cleanly; screenshot caught reflow skeleton), and cross-session re-login cache check (skipped after `429`).
- **Final Acceptance Closure (Completed):**
  - `npm test -w @dukaaniq/client` rerun after final `AppShell.tsx` `lg:` breakpoint change: **`11/11` test files, `65/65` tests passed** (`3.38s`).
  - **Prettier investigation:** All **13** Phase 20F modified files pass `npx prettier --check`. Global `npm run format:check` flags only 2-space indentation drift in 2 blocks inside the untouched Phase 19C.7 file `server/src/modules/customers/customers-aging.service.ts` (lines `489–508` and line `1087`). Left unmodified.
  - **`1366 × 768` live viewport verification:** Header, expanded 248px sidebar, POS workspace, and Customers list / all 10 `CustomersSubNav` pills fit with zero clipping or horizontal overflow (minor P3 polish: `GST Mode` select shows `"Tax Inclusive (I"` slightly truncated in the compact right cart column, and `Proceed to Payment` sits slightly below the `768px` fold). Payment Modal opened cleanly via `F8` and was DOM-verified (`Cash Received: 400.00`, `Cancel`, `Confirm & Generate Bill`), though its inline `1366×768` screenshot caught the POS skeleton during CDP emulation reflow.
  - **Overpayment / unallocated advance (`Jama`) allocation workflow (synthetic data):** Collected `₹100.00` Cash unallocated (`RCP-2627-000003`) → confirmed `Baaki` remained `₹250.00`, `Jama` became `₹100.00`, `Available Credit` stayed `₹4,750.00`. Allocated `₹100.00` from `RCP-2627-000003` to `REC-2627-000001` via `CustomerAdvanceAllocationPanel` + confirmation modal → confirmed `Baaki: ₹150.00`, `Jama: ₹0.00`, `Available Credit: ₹4,850.00`, `Reconciled` ledger badge, closing balance `₹150.00`, and **exact ledger entry count stayed `6`** (zero-delta duplicate entry prevented).
  - **Console / warnings during acceptance checks:** `0` console errors / `0` warnings across all authenticated flows (expected `401` on initial expired session refresh probe).
- **Session recordings:** `recording.mp4`, `recording_2.mp4`, `recording_3.mp4` (and latest acceptance recording) stored in conversation artifacts (no screenshots or artifacts written inside the git repo).
