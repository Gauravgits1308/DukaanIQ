# DukaanIQ — Phase 22D: Real Business Intelligence Backend Architecture

**Checkpoint:** Phase 22D (Fourth checkpoint of Phase 22)
**Status:** Design Grounded in Actual Codebase — Ready for Implementation
**Scope:** Read-only unified dashboard BI endpoint (`GET /api/v1/shops/:shopId/reports/dashboard`), shared Zod contracts, justified additive indexes, BigInt stock valuation upgrade, RBAC-scoped Owner/Manager vs Cashier responses, tests, and documentation. _(No Phase 22E UI, ML forecasting, billing, or write-path changes.)_

---

## 1. Reused Existing Services (Zero Duplicate Financial Math)

| Section                                              | Reused Service / Source                                                                                                                                                                                   | Key Output Reused Verbatim                                                                                                                                                                                                                               | Notes / Limits                                                                                                                                                                                                                                                        |
| :--------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Date Validation**                                  | `resolveAccountabilityPeriod` ([staff-accountability.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staff-accountability.service.ts))                                    | Strict IST `YYYY-MM-DD`, inclusive start / exclusive end, max `366` days                                                                                                                                                                                 | Extended with preset resolution (`today`, `yesterday`, `last7`, `last30`, `thisMonth`, `previousMonth`, `custom`) + equal-length previous period.                                                                                                                     |
| **Profitability & Net Line Sales**                   | `getCogsSummary` ([cogs.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/reports/cogs.service.ts))                                                                               | `grossSalesMinor`, `returnedSalesMinor`, `netSalesMinor`, `netTaxableRevenueMinor`, `netKnownCogsMinor`, `knownGrossProfitMinor`, `knownGrossMarginPercent`, `costCoveragePercent`, `unknownCostSalesMinor`, `hasUnknownCosts`                           | Reused for **both** current and previous periods — zero duplicated COGS logic!                                                                                                                                                                                        |
| **Sales Operational & Collections + Staff Overview** | `getCashierAccountabilitySummary` ([staff-accountability.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staff-accountability.service.ts))                                | `completedSalesCount`, `averageTransactionMinor`, `collectedMinor`, `cashMinor`, `upiMinor`, `cardMinor`, `creditMinor`, `pendingMinor`, `refundPayoutsMinor`, `khataAdjustmentsMinor`, `customerAdvancesMinor`, `cashiers[]`, `hasUnattributedActivity` | Reused verbatim (strict status allowlists, independent actor attribution).                                                                                                                                                                                            |
| **Inventory Health**                                 | `getInventoryOverview` ([inventory.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/inventory.service.ts))                                                             | `totalProducts`, `totalStockUnits`, `totalCostValueMinor`, `totalRetailValueMinor`, `lowStockCount`, `outOfStockCount`, `lowStockItems` (top 10), `categoryDistribution`                                                                                 | Upgrading internal valuation accumulator to `BigInt` half-up (`roundDivHalfUp`) while keeping contract identical. Explicitly labelled `"Current Product Purchase-Price Valuation"`.                                                                                   |
| **Purchases Overview**                               | `getPurchasesOverview` ([purchases.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases.service.ts))                                                             | `financialYear`, `totalPurchasesMinor`, `outstandingDuesMinor` (from `SupplierLedgerEntry`), `pendingPoCount`, `awaitingDeliveryCount`, `topSuppliers`                                                                                                   | Exact uncapped `overdueInvoiceCount` computed via `PurchaseInvoiceModel.countDocuments` (`{ shopId, status: 'POSTED', outstandingMinor: { $gt: 0 }, dueDate: { $lt: todayIst } }`), plus period-scoped posted `PurchaseInvoice` total & daily trend via `Decimal128`. |
| **Customers & Khata**                                | `getCustomerOverview`, `getCustomerAgingReport`, `getCustomerInsights` ([customers-aging.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customers-aging.service.ts)) | Total/active/credit customers, gross outstanding receivables, overdue totals & counts, aging buckets, unallocated advances, top rule-based insights                                                                                                      | All strictly read-only (no lazy policy writes). Supplemented with indexed `CustomerModel.countDocuments` for period `newCustomersCount`.                                                                                                                              |

---

## 2. Additive Read-Only Queries (Justified Only Where No Service Exists)

1. **Daily Sales Trend** (`SaleModel.aggregate` + `ReturnModel.aggregate` grouped by IST `YYYY-MM-DD`, using `Decimal128` integer paise).
2. **Period Purchase Total & Trend** (`PurchaseInvoiceModel.aggregate` with `status: 'POSTED'`, `invoiceDate ∈ [fromDate, toDate]`, using `Decimal128`).
3. **New Customers Count** (`CustomerModel.countDocuments` on `{ shopId, createdAt: { $gte, $lt } }`).
4. **Recorded GRN Expiry Hints** (`GoodsReceiptModel.aggregate` matching `items.expiryDate` string, using `Shop.inventorySettings.expiryHintLeadDays` default `30`, top 10 ordered by `expiryDate ASC`). Explicitly labelled `"Recorded GRN expiry hints (not verified shelf-stock expiry)"`.
5. **Cashier Own-Sales Snapshot** (only when `!hasPermission('reports.read')`): strictly scoped to `cashierUserId === actorUserId` / `recordedByUserId === actorUserId`, **never** touching COGS, unit cost, wholesale cost, purchases, Khata balances, or staff accountability.

---

## 3. Date-Range & Previous-Period Semantics (`Asia/Kolkata`)

- All presets resolve strictly to IST (`+05:30`, no DST) inclusive `fromDate..toDate`, then convert via `resolveAccountabilityPeriod` (`startInclusive = T00:00:00.000+05:30`, `endExclusive = nextDay T00:00:00.000+05:30`, max `366` days).
- **Previous-period comparison rules:**
  - `today`: yesterday vs today (1 day each).
  - `yesterday`: day before yesterday vs yesterday (1 day each).
  - `last7` (default): preceding 7 days vs selected 7 days.
  - `last30`: preceding 30 days vs selected 30 days.
  - `thisMonth`: **same elapsed day count in previous calendar month** (e.g., `Dec 1..15` vs `Nov 1..15`, capped at previous month's last day if shorter, e.g. `Mar 1..31` vs `Feb 1..28`).
  - `previousMonth`: full calendar month immediately before previous month.
  - `custom` (or explicit `fromDate`/`toDate`): immediately preceding equal-length window (`spanDays`).
- **Comparison math:**
  - `absoluteDiff = current - previous` _(exact signed integer)_
  - `percentDiff = previous === 0n ? null : Number(roundDivHalfUpSigned((current - previous) * 10000n, abs(previous))) / 100` _(never `Infinity` or invented `100%`)_.

---

## 4. RBAC & Strict Backend Response Shaping

- Endpoint: `GET /api/v1/shops/:shopId/reports/dashboard?preset=&fromDate=&toDate=`
- Middleware: `authenticate` → `requireShopMembership` (`403 MEMBERSHIP_REQUIRED` / `403 SHOP_SUSPENDED`) → `authorize('dashboard.read')`.
- **Two strict response tiers (separate Zod schemas, zero leaked keys):**
  - **`FULL` (`SHOP_OWNER` & `MANAGER`, holds `reports.read`):** `sales` (incl. `previousPeriodComparison`, `dailyTrend`), `profitability`, `inventory` (labelled purchase-price valuation), `purchases`, `customers`, `staff`, `expiryHints`, `alerts`.
  - **`CASHIER_LIMITED` (`CASHIER`, lacks `reports.read`):** Validated at runtime with `dashboardCashierResponseSchema.parse(...)` (`.strict()`). Returns `ownSales` (strictly scoped to authenticated `req.auth.userId`, ignoring any client-supplied user IDs), `inventoryStatus` (`totalActiveProducts` matching `FULL` `{ isArchived: false, isActive: true }`, low/out-of-stock counts only — **no** unit cost or valuation), and `alerts` (`LOW_STOCK` / `OUT_OF_STOCK` only). Sensitive keys (`profitability`, `purchases`, `customers`, `staff`, `expiryHints`, `cogs`, `margin`, `purchasePrice`, `wholesale`) are **omitted from JSON completely**.

---

## 5. Performance & Justified Additive Indexes

- Parallel execution via `Promise.all` with zero full-collection loads of transactional tables and zero N+1 loops.
- No speculative cache (avoids stale financial dashboards).
- **3 additive indexes justified directly by dashboard queries:**
  1. `CustomerModel`: `{ shopId: 1, createdAt: -1 }`
  2. `PurchaseInvoiceModel`: `{ shopId: 1, status: 1, invoiceDate: 1 }`
  3. `GoodsReceiptModel`: `{ shopId: 1, 'items.expiryDate': 1 }` (partial filter `{ 'items.expiryDate': { $type: 'string' } }`)

---

## 6. Known Data Limitations

- **Single COGS cost basis:** Sale-time `Product.purchasePriceMinor` snapshot only; pre-21A lines remain `UNKNOWN`.
- **Inventory valuation:** `"Current Product Purchase-Price Valuation"` (not FIFO/LIFO/WAC).
- **Expiry hints:** Optional GRN metadata only — no `ProductBatch` stock-quantity ledger exists. `acceptedQtyMilli` reflects original receipt quantity, not verified remaining shelf stock.
- **No ML forecasting:** Pure historical persisted MongoDB data only.
