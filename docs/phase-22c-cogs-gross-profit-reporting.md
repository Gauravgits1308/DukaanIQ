# DukaanIQ — Phase 22C: Historical COGS & Gross Profit Reporting

**Checkpoint:** Phase 22C (Third checkpoint of Phase 22)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Scope:** Shared Zod contracts, exact `Decimal128` + `BigInt` historical COGS & gross-profit reporting service, `GET /api/v1/shops/:shopId/reports/cogs-summary` endpoint (`reports.read`), regression test suite, and accounting documentation. _(No Phase 22D BI dashboard, UI changes, ML forecasting, or checkout/refund/ledger write changes.)_

> **Important:** DukaanIQ reports historical COGS strictly from **sale-time unit purchase-cost snapshots** (`SaleLine.unitCostSnapshotMinor`). It does **not** implement FIFO, LIFO, or weighted-average inventory costing.

---

## 1. Accounting Definitions & Source Fields

Full field-by-field audit documented in [phase-22c-cogs-accounting-definitions.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-22c-cogs-accounting-definitions.md).

- **Authoritative read sources:** `SaleModel` (`sales`) and `ReturnModel` (`returns`) **only**.
- **Never used for gross-profit calculation:** `ProductModel.purchasePriceMinor` (mutable current cost), `PaymentModel` (cash/credit tender timing), `RefundModel` (payout / Khata adjustment / customer advance settlement records).
- **Eligible sale status allowlist:** `['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED']`. `VOIDED` and unknown-status sales — along with any returns linked to them — are excluded.
- **No historical mutation:** Existing POS checkout, return, refund, invoice, and customer-ledger write paths are untouched.

---

## 2. Exact Formulas (Integer Paise, `BigInt`, `Decimal128`)

### 2.1 Revenue Basis (Tax-Exclusive Gross Profit)

- **Tax-inclusive line sales (separate from gross profit):**
  - `grossSalesMinor = Σ saleLine.lineTotalMinor`
  - `returnedSalesMinor = Σ returnLine.refundLineTotalMinor`
  - `netSalesMinor = grossSalesMinor - returnedSalesMinor` _(signed)_
  - Separate reconciliation fields: `roundOffMinor` (`Σ sale.roundOffMinor`) and `grandTotalSalesMinor` (`Σ sale.grandTotalMinor === grossSalesMinor + roundOffMinor`).
- **Tax-exclusive revenue (GST excluded):**
  - `taxableSalesMinor = Σ saleLine.taxableMinor`
  - `returnedTaxableMinor = Σ (returnLine.refundLineTotalMinor - returnLine.refundTaxMinor)`
  - `netTaxableRevenueMinor = taxableSalesMinor - returnedTaxableMinor` _(signed)_
- **GST metrics (informational, excluded from profit):** `totalTaxMinor`, `returnedTaxMinor`, `netTaxMinor`.

### 2.2 Historical COGS & Partial-Return Conservation

- **Sale line COGS** (only when `unitCostSnapshotMinor` is a non-negative safe integer):
  - `saleLineCogsMinor = trunc((qtyMilli * unitCostSnapshotMinor + 500) / 1000)` via MongoDB `Decimal128` (exact 34-digit decimal arithmetic), parsed into `BigInt`.
- **Return line COGS** (strictly using parent `SaleLine.unitCostSnapshotMinor`):
  - Returns for touched `saleId`s up to `endExclusive` are ordered deterministically by `(createdAt ASC, _id ASC)`.
  - Telescoping formula per return line:
    - `returnedLineCogsMinor = roundDivHalfUp(nextQtyMilli * cost, 1000n) - roundDivHalfUp(prevQtyMilli * cost, 1000n)`
  - Guarantees **exact last-paisa conservation** across ANY sequence of partial returns summing to original `qtyMilli` (eliminating multi-step rounding leaks).
- **Net known COGS:** `netKnownCogsMinor = knownSaleCogsMinor - knownReturnedCogsMinor` _(signed)_.

### 2.3 Unknown-Cost Handling & Coverage

- Lines without a valid non-negative safe integer `unitCostSnapshotMinor` are classified **`UNKNOWN`**.
- **Never** substituted with `0` or current `Product.purchasePriceMinor`.
- Excluded from `knownSaleCogsMinor`, `knownReturnedCogsMinor`, `knownTaxableSalesMinor`, `knownReturnedTaxableMinor`, and `knownGrossProfitMinor`.
- Reported separately: `unknownCostSalesMinor`, `unknownCostTaxableSalesMinor`, `unknownCostReturnedSalesMinor`, `unknownCostReturnedTaxableMinor`, `unknownCostLineCount`, `unknownCostReturnLineCount`, and `hasUnknownCosts`.
- **Cost coverage percentage:**
  - Line-count basis: `totalEligibleSaleLineCount = knownCostLineCount + unknownCostLineCount`.
  - `costCoverageBps = totalEligibleSaleLineCount === 0 ? null : roundDivHalfUp(knownCostLineCount * 10000n, totalEligibleSaleLineCount)`.
  - `costCoveragePercent = costCoverageBps === null ? null : costCoverageBps / 100` (bounded `[0, 100]`, 2 dp).
  - Also exposes `revenueCostCoveragePercent` (`knownTaxableSalesMinor / taxableSalesMinor`, `null` when `taxableSalesMinor === 0`).

### 2.4 Gross Profit & Margin

- `knownGrossProfitMinor = knownNetTaxableRevenueMinor - netKnownCogsMinor` _(signed)_.
  - When all lines have known cost, `knownNetTaxableRevenueMinor === netTaxableRevenueMinor` strictly.
  - When unknown-cost lines exist, their revenue is excluded so they are never counted as 100% profit.
- `knownGrossMarginBps` / `knownGrossMarginPercent`:
  - `null` when no known-cost activity exists or `knownNetTaxableRevenueMinor <= 0`.
  - Otherwise symmetric half-away-from-zero `roundDivHalfUpSigned(knownGrossProfitMinor * 10000n, knownNetTaxableRevenueMinor)`.

### 2.5 Date-Range Boundaries (`Asia/Kolkata`)

- Reuses `resolveAccountabilityPeriod` from [staff-accountability.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staff-accountability.service.ts).
- Strict `YYYY-MM-DD` validation, inclusive start `T00:00:00.000+05:30`, exclusive end next day `T00:00:00.000+05:30`, default last 7 IST days, max `366` days (`MAX_REPORTS_RANGE_DAYS`).

---

## 3. Shared Contracts & API Endpoint

- **Contracts:** [reports.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/reports.ts), re-exported from [index.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/index.ts).
- **Endpoint:** `GET /api/v1/shops/:shopId/reports/cogs-summary?fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD`
  - Service: [cogs.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/reports/cogs.service.ts)
  - Controller: [reports.controller.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/reports/reports.controller.ts)
  - Router: [reports.routes.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/reports/reports.routes.ts), mounted in [app.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/app.ts).

---

## 4. RBAC & Security

- Middleware chain: `authenticate` → `requireShopMembership` (cross-tenant `403 MEMBERSHIP_REQUIRED`, suspended shop `403 SHOP_SUSPENDED`) → `authorize('reports.read')`.
- **`SHOP_OWNER` & `MANAGER`:** Allowed (`200`).
- **`CASHIER`:** Strictly denied at backend (`403 INSUFFICIENT_PERMISSION`). No unit costs, COGS, gross profit, or coverage metrics exposed.

---

## 5. Query Performance & Indexing

No new indexes required; existing compound indexes satisfy every query:

- `SaleModel`: `{ shopId: 1, completedAt: -1 }`, `{ shopId: 1, status: 1, completedAt: -1 }`.
- `ReturnModel`: `{ shopId: 1, createdAt: -1 }`, `{ shopId: 1, saleId: 1, createdAt: -1 }`.
- Sales metrics execute in **2 parallel MongoDB aggregations** with strict `$project` field limits (zero full-collection loads into Node.js).
- Return lookups short-circuit immediately when no returns exist in the period; otherwise touched `saleId`s are queried in bounded batches of `500` with minimal `.select()` projections.

---

## 6. Verification & Quality Gates

- **Cross-period partial return audit (verified):**
  - Return records for every touched `saleId` up to `endExclusive` are queried with `createdAt: { $lt: endExclusive }` (no lower bound), sorted deterministically by `(createdAt ASC, _id ASC)`.
  - Cumulative `prevQtyMilli` accumulates all earlier eligible returns (including returns strictly before `fromDate`) **before** the `inPeriod` check skips their own period contribution.
  - Returns at or after `endExclusive` are excluded completely.
  - Returns linked to `VOIDED` or unknown-status sales are excluded completely.
  - Incremental adjustment matches `roundHalfUp(nextQtyMilli * originalCost / 1000) - roundHalfUp(prevQtyMilli * originalCost / 1000)`, making period-specific returned COGS identical regardless of selected window and conserving exact original sale-line COGS across splits (`334 + 335 + 335 = 1004`).
- **Focused suite:** [phase-22c-cogs-reporting.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-22c-cogs-reporting.test.ts) (**6/6 tests passed** on real MongoDB 8.0 replica set, including cross-period partial returns `Dec 5` → `Dec 12` → `Dec 20`, combined/full-span reconciliation, and same-millisecond `_id ASC` tie-breaking).
- Full quality gates:
  - `npm test -w @dukaaniq/server`: **27/27 test files, 196/196 tests passed** (`55.58s`).
  - `npm run typecheck`, `npm run lint`, `git diff --check`: **all exit `0`**.
  - Prettier on modified files: **passed**.

---

## 7. Known Limitations

- Single sale-time purchase-price cost basis only (no FIFO, LIFO, weighted-average costing, or batch cost ledger).
- Pre-21A historical sales and their returns lack `unitCostSnapshotMinor` and remain `UNKNOWN` permanently (never fabricated or backfilled).
- Period-activity attribution matches `Sale.completedAt` and `Return.createdAt` separately; a return processed in a later period than its sale produces negative net revenue/COGS/profit and `null` margin on that return period alone.
- No `voidSale` write endpoint exists yet in `pos.service.ts`, though `VOIDED` filtering is active for both sales and returns.
- No frontend UI introduced in Phase 22C (deferred to Phase 22D).
