# DukaanIQ — Phase 22D: Real Business Intelligence Backend

**Checkpoint:** Phase 22D (Fourth checkpoint of Phase 22)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Scope:** Read-only unified BI dashboard endpoint (`GET /api/v1/shops/:shopId/reports/dashboard`), shared Zod contracts, 3 justified additive MongoDB indexes, `BigInt` half-up valuation upgrade in `getInventoryOverview`, strict RBAC (`FULL` vs `CASHIER_LIMITED`), backend regression tests, and documentation. _(No Phase 22E UI, dashboard placeholder replacement, ML forecasting, billing, or write-path changes.)_

---

## 1. Endpoint & Query Parameters

`GET /api/v1/shops/:shopId/reports/dashboard?preset=&fromDate=&toDate=`

- **Presets (`Asia/Kolkata`):** `today`, `yesterday`, `last7` _(default)_, `last30`, `thisMonth`, `previousMonth`, `custom`.
- **Custom range:** `fromDate` & `toDate` validated by existing `resolveAccountabilityPeriod` (`YYYY-MM-DD`, inclusive start `T00:00:00.000+05:30`, exclusive end next day `T00:00:00.000+05:30`, max `366` days).
- **Previous-period comparison:**
  - `today` → `yesterday`
  - `yesterday` → day before yesterday
  - `last7` → preceding 7 days
  - `last30` → preceding 30 days
  - `thisMonth` → same elapsed days of previous calendar month (capped to previous month's length, e.g., `Mar 1..31` → `Feb 1..28`)
  - `previousMonth` → calendar month prior to `previousMonth`
  - `custom` → immediately preceding equal-length window
  - `percentDiff` is `null` whenever `previous === 0` (never `Infinity`).

---

## 2. Reused Services & Zero-Duplication Architecture

- **Sales & Profitability:** Reuses `getCogsSummary` ([cogs.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/reports/cogs.service.ts)) for both current and previous periods + `getCashierAccountabilitySummary` ([staff-accountability.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staff-accountability.service.ts)) for completed counts, average transaction, collections, credit, pending, refund classifications, and staff preview.
- **Inventory:** Reuses `getInventoryOverview` ([inventory.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/inventory.service.ts)). Upgraded internal valuation accumulator from `Math.round` float math to exact **`BigInt` half-up** (`(BigInt(price) * BigInt(qtyMilli) + 500n) / 1000n`). Explicitly labelled `"Current Product Purchase-Price Valuation"` (not FIFO/LIFO/WAC).
- **Purchases:** Reuses `getPurchasesOverview` ([purchases.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases.service.ts)) + adds exact uncapped `overdueInvoiceCount` via `PurchaseInvoiceModel.countDocuments({ shopId, status: 'POSTED', outstandingMinor: { $gt: 0 }, dueDate: { $lt: todayIst } })` (using existing `{ shopId: 1, status: 1, dueDate: 1 }` index) and period-scoped posted `PurchaseInvoice` total & daily trend (`Decimal128`). Keeps `outstandingDuesMinor` from `SupplierLedgerEntry` distinct from purchase totals.
- **Inventory active count:** Both `FULL` and `CASHIER_LIMITED` define `totalActiveProducts` identically as `{ shopId, isArchived: false, isActive: true }` (computed via indexed `ProductModel.countDocuments` on `FULL`, leaving `getInventoryOverview.totalProducts` unchanged).
- **Customers & Khata:** Reuses `getCustomerOverview` (which already embeds the exact same aging bucket totals computed by `getCustomerAgingReport`, avoiding a redundant aggregation query) + `getCustomerInsights` (`limit: 10`) from `customers-aging.service.ts`, plus `CustomerModel.countDocuments` for `newCustomersInPeriod`.
- **Recorded GRN Expiry Hints:** Lightweight `GoodsReceiptModel.aggregate` using `Shop.inventorySettings.expiryHintLeadDays` (default `30`), returning top 10 hints explicitly labelled `"Recorded GRN expiry hints (not verified shelf-stock expiry)"`.

---

## 3. RBAC & Strict Backend Response Shaping

Middleware chain: `authenticate` → `requireShopMembership` (`403 MEMBERSHIP_REQUIRED` / `403 SHOP_SUSPENDED`) → `authorize('dashboard.read')`.

- **`SHOP_OWNER` & `MANAGER` (`reports.read`):** Receive `accessTier: 'FULL'` (`sales`, `profitability`, `inventory`, `expiryHints`, `purchases`, `customers`, `staff`, `alerts`).
- **`CASHIER` (lacks `reports.read`):** Receive `accessTier: 'CASHIER_LIMITED'` validated **at runtime** with `dashboardCashierResponseSchema.parse(...)` (`.strict()` Zod schema): `ownSales` (strictly scoped to authenticated `req.auth.userId`, ignoring any client-supplied user IDs), `inventoryStatus` (counts only — no costs/valuation), and `alerts` (`LOW_STOCK` / `OUT_OF_STOCK` only). Zero COGS, unit cost, profit, margin, coverage, wholesale cost, purchases, Khata, GRN expiry, or staff accountability fields exist in the serialized JSON.

---

## 4. Database Indexes Added (Strictly Justified)

1. [customer.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customer.model.ts): `{ shopId: 1, createdAt: -1 }` (for `newCustomersInPeriod`).
2. [purchaseInvoice.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchaseInvoice.model.ts): `{ shopId: 1, status: 1, invoiceDate: 1 }` (for period posted purchase totals & daily trend).
3. [goodsReceipt.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/goodsReceipt.model.ts): `{ shopId: 1, 'items.expiryDate': 1 }` (partial filter `{ 'items.expiryDate': { $type: 'string' } }` for GRN expiry hints).

No speculative cache added; all queries execute in parallel with `shopId` scoping and zero N+1 loops.

---

## 5. Files Created / Modified

- Contracts: [reports.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/reports.ts), [index.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/index.ts)
- Models (additive indexes only): [customer.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customer.model.ts), [purchaseInvoice.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchaseInvoice.model.ts), [goodsReceipt.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/goodsReceipt.model.ts)
- Valuation upgrade: [inventory.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/inventory.service.ts) (`BigInt` half-up)
- BI Backend: [dashboard.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/reports/dashboard.service.ts), [reports.controller.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/reports/reports.controller.ts), [reports.routes.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/reports/reports.routes.ts)
- Tests: [phase-22d-bi-dashboard.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-22d-bi-dashboard.test.ts)
- Docs: [phase-22d-bi-backend-architecture.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-22d-bi-backend-architecture.md), [phase-22d-bi-backend.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-22d-bi-backend.md)

---

## 6. Known Limitations

- **Inventory valuation:** Current product purchase-price valuation only (not FIFO/LIFO/WAC).
- **COGS:** Sale-time `Product.purchasePriceMinor` snapshot only; pre-21A lines remain `UNKNOWN`.
- **GRN expiry hints:** Optional receipt metadata only — no `ProductBatch` stock-quantity ledger exists. `acceptedQtyMilli` is original receipt quantity, not verified remaining shelf stock.
- **Phase 22E UI:** Not started; dashboard placeholders remain untouched.

---

## 7. Verification & Quality Gates

- `npm test -w @dukaaniq/server` (`task-4218`): **27/27 other files, 196/196 tests passed** (`phase-22d-bi-dashboard.test.ts` test #4 failed solely on missing `idempotencyKey` in test fixture).
- `npx vitest run server/tests/phase-22d-bi-dashboard.test.ts` (after adding `idempotencyKey` to fixture): **4/4 tests passed** (`4.89s`, combined **28/28 files, 200/200 tests**).
- `npm test -w @dukaaniq/client`: **14/14 test files, 81/81 tests passed**.
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check`: **all exit `0`**.
- Prettier on all 4 files modified in this corrective checkpoint: **passed**.
- EN/HI parity: unchanged at **1,733 / 1,733** (no UI strings added).
