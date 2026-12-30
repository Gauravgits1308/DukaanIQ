# DukaanIQ — Phase 22 Architecture Audit: Shop Settings, COGS Snapshot & Real BI Dashboard

**Document Type:** Read-Only Architecture Audit & Implementation Blueprint
**Status:** Complete — Awaiting Manual Review & Approval (No Phase 22 code implemented)
**Date:** 2026-12-30
**Git Baseline:** Branch `main`, HEAD `f967fe5` (`Phase 20 : Completed`), uncommitted Phase 21A–21F changes preserved, nothing staged.

---

## 1. Current Repository State & Existing Reusable Implementation

### 1.1 Workspace & Routes

- **Monorepo:** `client/` (React 19, Vite, Tailwind CSS v4, Recharts, TanStack Query 5, React Hook Form, Zod 4, i18next), `server/` (Node.js, Express 5, Mongoose), `packages/contracts/` (Zod 4 shared DTOs), `ml-service/` (Phase 1 `/health` skeleton only — unused in Phase 22).
- **Placeholder routes to replace in Phase 22:**
  - `/app/:shopId/dashboard` → currently renders `FoundationShowcasePage` ([router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx#L139)).
  - `/staff/:shopId/dashboard` → currently renders `ModuleShellPage` stub ([router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx#L212)).
  - `/app/:shopId/settings/*` → currently renders `ModuleShellPage` stub ([router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx#L196)).
  - `/app/:shopId/insights/*` → currently renders `ModuleShellPage` stub ([router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx#L183)).
- **Existing Stitch design references found (read-only, untouched):**
  - Dashboards: `design_reference/dukaan_darshan_{desktop,mobile,tablet}_dashboard`.
  - Settings: `shopprofile.html`, `businessgstdetails.html`, `billinginvoicesettings.html`, `inventorypreferences.html`, `languageappearance.html`, `notificationspreferences.html`, `paymentsettings.html`, `gstinvoices.html`.
  - Analytics: `smart_andaza_6._sales_analytics`, `smart_andaza_7._product_performance`.
- **Reusable frontend components:** `BaseChart`, `BarChart`, `LineChart`, `PieChart` (Recharts), `StatCard`, `DataTable`, `FilterBar`, `DateRangePresetBar`, `Card`, `Badge`, `Button`, `Alert`, `EmptyState`, `ErrorState`, `LoadingState`, `formatInrFromPaise`, `formatIndianNumber`, `formatDateIST`, `formatDateTimeIST`, `downloadCsvText`.

### 1.2 Existing Backend Models & Reusable Reporting Services

| Domain                     | Existing Model / Service                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Reusable Capabilities                                                                                                                                                                                                                                                         | Gaps Identified                                                                                                                                                                                                                                                                                                                                                                           |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shop & Settings**        | [shop.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/shops/shop.model.ts), [shop.routes.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/shops/shop.routes.ts), [shop.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/shop.ts)                                                                                                                                                                                                                                                                | Persists `name`, `slug`, `ownerUserId`, `shopType`, `businessCategory`, `contactPhone`, `contactEmail`, `address`, `city`, `state`, `pincode`, `gstin`, `billingPreference`, `taxConfig`, `currency` (`INR`), `openingHours`, `weeklySchedule`, `onboardingStatus`, `status`. | **No `PATCH /api/v1/shops/:shopId` settings endpoint.** Missing regional display prefs (`dateFormat`, `numberFormat`, `timezone`, `defaultLanguage`), invoice display prefs (`invoiceDisplayName`, `invoiceFooter`, `roundOffEnabled` — check existing POS shop config), and inventory display defaults (`defaultLowStockThresholdMilli`, `expiryHintLeadDays`, `expiryTrackingEnabled`). |
| **POS & COGS**             | [sale.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/sale.model.ts), [return.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/return.model.ts), [payment.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/payment.model.ts), [refund.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/refund.model.ts), [invoiceCounter.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/invoiceCounter.model.ts)                    | Phase 21A persists optional `unitCostSnapshotMinor` (`Product.purchasePriceMinor` at checkout) on `SaleLine` and copies it to `ReturnLine` only when present on original `SaleLine`. `listPayments` & Phase 21E accountability use strict allowlists.                         | No historical COGS/gross-profit aggregation API yet. `InvoiceCounterModel.prefix` is strictly enum `['INV', 'BOS', 'SAL', 'RET']` (cannot accept free-text prefixes safely without coordinated counter migration).                                                                                                                                                                        |
| **Inventory**              | [product.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/product.model.ts), [inventoryBalance.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/inventoryBalance.model.ts), [inventory.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/inventory.service.ts) (`getInventoryOverview`)                                                                                                                                                                   | Returns active product count, low-stock/out-of-stock counts, cost/retail stock value, category distribution, recent movements.                                                                                                                                                | `getInventoryOverview` uses `Math.round((purchasePriceMinor * qtyMilli) / 1000)` (floating point; upgrade BI path to BigInt). **No negative stock** (`quantityMilli min: 0`). **No `ProductBatch` stock ledger** (only GRN string hints).                                                                                                                                                 |
| **Purchases**              | [goodsReceipt.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/goodsReceipt.model.ts), [purchaseInvoice.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchaseInvoice.model.ts), [purchases.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases.service.ts) (`getPurchasesOverview`), [purchases-finance.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases-finance.service.ts) (`getSupplierDues`) | FY purchase totals, pending/awaiting POs, overdue invoices, top suppliers, net supplier payables from `SupplierLedgerEntry`.                                                                                                                                                  | `getPurchasesOverview` is scoped to current FY only (not arbitrary IST date ranges) and lacks daily/period purchase trend series or purchase-vs-sales comparison.                                                                                                                                                                                                                         |
| **Customers & Khata**      | `customers-aging.service.ts` (`getCustomerOverview`, `getCustomerAgingReport`, `getCustomerInsights`)                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Complete read-only Khata metrics, receivables aging, overdue counts, insights.                                                                                                                                                                                                | Reuse directly in BI dashboard — do **not** duplicate Khata math.                                                                                                                                                                                                                                                                                                                         |
| **Staff & Accountability** | [staff-accountability.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staff-accountability.service.ts)                                                                                                                                                                                                                                                                                                                                                                                                                        | IST date-bounded sales, collected/credit/pending payments, confirmed refund payouts/Khata/advances/pending refunds, unattributed handling.                                                                                                                                    | Reuse directly inside BI dashboard (`reports.read`).                                                                                                                                                                                                                                                                                                                                      |
| **AuditLog**               | [auditLog.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/auditLog.model.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Append-only, recursive sensitive-key denylist, transactional writes.                                                                                                                                                                                                          | `AUDIT_ACTIONS` and `targetType` currently cover only staff (`SHOP_MEMBERSHIP`, `STAFF_INVITATION`). Need additive `'SHOP'` target type and settings audit actions in 22A.                                                                                                                                                                                                                |

---

## 2. Data Availability & Honest Limitations

| Capability                       | Authoritative Source                                                  | Status                      | Limitation / Rule                                                                                                                                                                                                                    |
| :------------------------------- | :-------------------------------------------------------------------- | :-------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Historical COGS**              | `SaleLine.unitCostSnapshotMinor` / `ReturnLine.unitCostSnapshotMinor` | **Partial (post-21A only)** | Single cost basis (`Product.purchasePriceMinor` at sale time). **No FIFO or weighted-average costing.** Pre-21A lines remain `UNKNOWN` (never `0`, never current product price).                                                     |
| **Inventory Valuation**          | `InventoryBalance.quantityMilli` × `Product.purchasePriceMinor`       | **Available**               | Label explicitly as **current product purchase-price valuation** (not formal FIFO/WAC accounting valuation).                                                                                                                         |
| **Expiry / Expired Alerts**      | `GoodsReceipt.items.{batchNo, mfgDate, expiryDate}`                   | **Hint only**               | **No `ProductBatch` stock-quantity ledger exists.** Surface GRN received-batch expiry hints only — never claim exact remaining shelf quantity per batch.                                                                             |
| **Negative Stock Policy**        | `InventoryBalance.quantityMilli min: 0`                               | **Blocked by design**       | Do **not** add an active negative-stock toggle in 22A; keep read-only `"Disabled (enforced)"` notice to avoid contradicting Phase 16 ledger rules.                                                                                   |
| **Invoice Prefix Customization** | `InvoiceCounterModel.prefix` (`INV \| BOS \| SAL \| RET`)             | **Restricted**              | Do **not** accept arbitrary free-text prefixes in 22A that would break atomic FY counters. Support `invoiceDisplayName` and `invoiceFooter` safely; keep counter prefix read-only unless a counter migration is explicitly approved. |
| **ML Forecasting**               | `ml-service/`                                                         | **Out of scope**            | Phase 22 uses real historical MongoDB aggregations only (Phase 25 handles forecasting).                                                                                                                                              |

---

## 3. Financial Calculation Definitions (Proposed for Approval)

All money uses **integer paise** with **BigInt** arithmetic and half-up integer division. Zero floating-point math.

### 3.1 Historical COGS & Gross Profit (Checkpoint 22C)

- **Eligible sales:** Explicit allowlist `Sale.status ∈ ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED']` (excludes `VOIDED` and unknown statuses).
- **Line COGS (milli-unit scaled):**
  - `saleLineCogsMinor = halfUpDiv(BigInt(line.qtyMilli) * BigInt(line.unitCostSnapshotMinor), 1000n)`
  - `returnLineCogsMinor = halfUpDiv(BigInt(retLine.qtyMilli) * BigInt(retLine.unitCostSnapshotMinor), 1000n)` (using original `SaleLine` snapshot only; never recomputed from current `Product.purchasePriceMinor`).
- **Missing Cost Rule:** If `unitCostSnapshotMinor === undefined`:
  - Exclude line from `knownCogsMinor` and `knownGrossProfitMinor`.
  - Add line revenue to `unknownCostSalesMinor` and increment `unknownCostLineCount`.
  - `costCoveragePercent` = `knownEligibleRevenueMinor / totalEligibleRevenueMinor` (basis points integer `0–10000` for exact precision; formatted as `%` in UI; `null` when revenue is `0`).
- **Revenue Basis — Decision Required Before 22C:**
  - In Indian GST retail accounting, **GST collected is a government pass-through liability, not revenue/profit**.
  - **Recommended default:**
    - Report `grossSalesMinor` (`lineTotalMinor`, incl. tax), `returnAdjustmentsMinor` (`Return.totalRefundMinor`, incl. tax), and `netSalesMinor` (`grossSalesMinor - returnAdjustmentsMinor`, incl. tax) separately as **cash-counter / invoice sales totals**.
    - Compute **`knownGrossProfitMinor` on tax-exclusive basis** (`netKnownTaxableRevenueMinor - netKnownCogsMinor`), where `taxableMinor` comes from `SaleLine.taxableMinor` minus reversed `taxable` portion of returns (`refundLineTotalMinor - refundTaxMinor`). For `NON_GST` / `GST_COMPOSITION` sales, tax is `0` so `taxableMinor === lineTotalMinor`.
  - Returns reduce revenue/COGS using **`Return.items`** (NOT `Refund` payout amount, so Khata adjustments, cash payouts, and customer advances never double-count or distort gross profit!).
- **Gross Margin %:** Computed **strictly from known-cost net revenue** (`knownGrossProfitMinor / netKnownRevenueMinor`), accompanied by `costCoverageBps` and an explicit `"Incomplete cost coverage"` banner whenever `unknownCostLineCount > 0`.

### 3.2 BI Dashboard Aggregations (Checkpoint 22D)

- **Date presets (`Asia/Kolkata`):** `today`, `yesterday`, `last7`, `last30`, `thisMonth`, `previousMonth`, `custom` (max `366` inclusive days). Exact UTC bounds `[T00:00:00.000+05:30, nextDay T00:00:00.000+05:30)`.
- **Previous-period comparison:** Automatically computes equal-length preceding IST window (or previous calendar month for `thisMonth`).
- **Sales analytics:** Total sales, net sales, completed sales count, average transaction value (BigInt half-up), payment method breakdown (`CASH`, `UPI`, `CARD`, `CREDIT`, `PENDING` — strict allowlists), daily trend series.
- **Profit analytics:** Reuses 22C COGS/gross-profit service verbatim.
- **Inventory analytics:** Active products, BigInt purchase-price valuation (labelled explicitly), low-stock & out-of-stock counts, GRN received-batch expiry hints (`expired`/`expiringSoon` count), movement trends by type.
- **Purchase analytics:** Period posted `PurchaseInvoice` total, trend series, active suppliers, purchase-vs-sales trend, and net supplier payables from `SupplierLedgerEntry`.
- **Customer analytics:** Directly delegates to existing `getCustomerOverview` / `getCustomerAgingReport` (zero duplicated Khata math) + period new-customer count.
- **Staff analytics:** Directly delegates to existing `getCashierAccountabilitySummary` (`reports.read`).

---

## 4. Proposed API Contracts & RBAC

### 4.1 Shop Settings (Checkpoint 22A)

Mount on existing `shopRouter` (`/api/v1/shops/:shopId`):

| Method & Path     | Permission                            | Purpose                                                                                                                                                                                                                                                                               |
| :---------------- | :------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /settings`   | `shop.read`                           | Returns safe shop profile + settings (never secrets, tokens, or internal flags).                                                                                                                                                                                                      |
| `PATCH /settings` | `shop.update` (**`SHOP_OWNER` only**) | Partial validated update of profile, regional display prefs, invoice display/footer, inventory defaults, and business operating details. Writes `AuditLog` (`SHOP_SETTINGS_UPDATED`, plus `SHOP_TAX_CONFIG_UPDATED` when `taxConfig` or `gstin` changes) inside a strict transaction. |

- **Protected/immutable fields rejected by `.strict()` Zod schema:** `_id`, `id`, `slug`, `ownerUserId`, `status`, `onboardingStatus`, `currency` (fixed `INR`), `timezone` (fixed `Asia/Kolkata`), `createdAt`, `updatedAt`.
- **Additive `ShopModel` fields:** `regionalSettings` (`dateFormat: 'DD/MM/YYYY'`, `numberFormat: 'en-IN'`, `timezone: 'Asia/Kolkata'`, `defaultLanguage: 'en' | 'hi'`), `billingSettings` (`invoiceDisplayName`, `invoiceFooter`, `showGstinOnInvoice`, `showPhoneOnInvoice`), `inventorySettings` (`defaultLowStockThresholdMilli`, `expiryTrackingEnabled`, `expiryHintLeadDays`).
- **Additive `AuditLog` extension:** add `'SHOP'` to `auditTargetTypeSchema` and `'SHOP_SETTINGS_UPDATED'`, `'SHOP_TAX_CONFIG_UPDATED'` to `AUDIT_ACTIONS`.

### 4.2 Historical COGS & Real BI (Checkpoints 22C & 22D)

Mount new read-only `reportsRouter` at `/api/v1/shops/:shopId/reports` (`authenticate` + `requireShopMembership` + `authorize('reports.read')` — **`SHOP_OWNER` & `MANAGER` only; `CASHIER` denied with `403`**):

| Method & Path                              | Checkpoint | Purpose                                                                                                                                                                                                                                                                         |
| :----------------------------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /cogs-summary?fromDate=&toDate=`      | 22C        | Gross/net sales, return adjustments, known COGS, known gross profit, unknown-cost sales & line count, cost coverage (bps), margin (bps).                                                                                                                                        |
| `GET /dashboard?fromDate=&toDate=&preset=` | 22D        | Unified shop BI payload: sales + prev-period comparison + daily trend, profit/COGS summary, inventory health + GRN expiry hints, purchase summary + trends + payables, customer/Khata summary (reused), staff summary (reused), recent operational activity, actionable alerts. |
| `GET /sales-analytics?fromDate=&toDate=`   | 22D        | Focused sales, payment breakdown, and daily trend endpoint for `/app/:shopId/insights/*`.                                                                                                                                                                                       |

- **Cashier Dashboard (`/staff/:shopId/dashboard`):** Uses existing safe non-cost endpoints (no wholesale cost, no COGS, no gross profit, no supplier payables, no restricted accountability).

---

## 5. Required Database Indexes (Verified Against Existing Models)

- **`ShopModel`:** existing `{ slug: 1 }` (unique), `{ ownerUserId: 1 }` — no new indexes needed.
- **`SaleModel`:** existing `{ shopId: 1, completedAt: -1 }`, `{ shopId: 1, status: 1, completedAt: -1 }`, `{ shopId: 1, cashierUserId: 1, completedAt: -1 }` — sufficient for 22C & 22D date-range aggregations!
- **`ReturnModel`:** existing `{ shopId: 1, createdAt: -1 }` (added in Phase 21E) — sufficient!
- **`PaymentModel`:** existing `{ shopId: 1, paidAt: -1 }`, `{ shopId: 1, method: 1, status: 1, paidAt: -1 }` — sufficient!
- **`PurchaseInvoiceModel`:** inspect/confirm `{ shopId: 1, status: 1, invoiceDate: 1 }` before 22D; add only if absent.
- **`GoodsReceiptModel`:** inspect/confirm `{ shopId: 1, 'items.expiryDate': 1 }` (partial where string) for 22D expiry-hint queries.
- **`StockMovementModel`:** inspect/confirm `{ shopId: 1, createdAt: -1 }` for movement trends.
- **`CustomerModel`:** inspect/confirm `{ shopId: 1, createdAt: -1 }` for new-customer counts.

---

## 6. Frontend Integration Plan (Checkpoints 22B & 22E)

- **Checkpoint 22B — Shop Settings (`client/src/features/settings/`):**
  - Replace `/app/:shopId/settings/*` placeholder with tabbed/sectioned settings (`General & Profile`, `Regional`, `Billing & GST`, `Inventory Preferences`, `Business Details`).
  - Gate editing strictly on `shop.update` (`SHOP_OWNER`); read-only view for `MANAGER` if granted `shop.read`.
  - React Hook Form + Zod, TanStack Query, unsaved-change warning, confirmation modal before changing `taxConfig` or `gstin`, EN/HI parity, Light/Dark themes, DukaanIQ tokens (`#145A43`, `#E6A23C`, `#F8F6EF`, `#202923`).
- **Checkpoint 22E — Real BI Dashboard (`client/src/features/dashboard/`):**
  - Replace `/app/:shopId/dashboard` (`FoundationShowcasePage`) with real BI dashboard (welcome + shop context, IST date preset selector, KPI cards, sales trend Recharts `LineChart`, payment breakdown `BarChart`, gross profit + cost coverage card with explicit incomplete-coverage banner, inventory health, purchase overview, Khata overview, recent operational activity, actionable alerts).
  - Replace `/staff/:shopId/dashboard` with role-appropriate staff quick-action landing page (no COGS, gross profit, or restricted BI!).
  - Honest empty states for new shops (zero fabricated metrics).

---

## 7. Known Limitations & Decisions Requested Before Starting 22A

1. **Revenue basis for Gross Profit (22C):** Confirm using **tax-exclusive** net revenue (`taxableMinor - returnedTaxableMinor`) minus `netKnownCogsMinor`, while separately displaying tax-inclusive `grossSalesMinor` / `netSalesMinor`.
2. **Invoice prefix customization (22A):** Confirm keeping atomic counter prefixes (`INV`, `BOS`, `SAL`, `RET`) read-only in 22A and offering `invoiceDisplayName` + `invoiceFooter` instead (avoiding `InvoiceCounter` migration risk).
3. **Negative stock toggle (22A):** Confirm displaying as read-only `"Disabled (enforced)"` so settings never contradict `InventoryBalance.quantityMilli >= 0`.
4. **Settings `AuditLog` extension (22A):** Confirm adding `'SHOP'` to `auditTargetTypeSchema` and `'SHOP_SETTINGS_UPDATED'` / `'SHOP_TAX_CONFIG_UPDATED'` to `AUDIT_ACTIONS`.
5. **Pre-existing unrelated Prettier drift:** `server/src/modules/customers/customers-aging.service.ts` remains untouched.
6. **Live browser verification:** Remains blocked by local Chrome DevTools MCP `403` unless remote debugging is re-enabled at `chrome://inspect/#remote-debugging`.
