# DukaanIQ — Phase 21A: Shared Contracts, COGS Snapshot & Shop Suspension Enforcement

**Checkpoint:** Phase 21A (First implementation checkpoint of Phase 21 — `Meri Team`)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Baseline:** `main` @ `f967fe5` (`Phase 20 : Completed`)
**Scope:** Strictly additive `SaleLine` / `ReturnLine` COGS snapshot (`unitCostSnapshotMinor`), centralized `shop.status === 'SUSPENDED'` enforcement in `requireShopMembership.ts`, regression tests, and documentation. _(No staff management, invitations, shifts, billing routes, or frontend UI changes.)_

---

## 1. Cost Architecture Investigation & Authoritative Source Selected

Inspection of the actual codebase confirmed:

- `ProductModel.purchasePriceMinor` (integer paise, `required: true`, `min: 0`) is the **single authoritative unit cost** field in DukaanIQ.
- `InventoryOverview` (`server/src/modules/inventory/inventory.service.ts:1271`) values inventory using `product.purchasePriceMinor * qtyMilli / 1000`.
- `GoodsReceipt` (`server/src/modules/purchases/purchases.service.ts:958–975`) optionally updates `product.purchasePriceMinor` when the GRN owner/manager explicitly checks `updateProductPurchasePrice` (default `false`).
- **No** weighted-average cost ledger, FIFO lot valuation engine, or `ProductBatch` inventory table exists in the repository.

**Selected Source:** `source.product.purchasePriceMinor` (validated strictly as a non-negative safe integer in paise at checkout time — never selling price, never coerced to `0`, and never invented).

---

## 2. Additive `SaleLine` COGS Snapshot Semantics

- **Persistence ([sale.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/sale.model.ts)):** Added optional `unitCostSnapshotMinor` to `saleLineSchema` with `default: undefined` and a strict validator requiring either `undefined` (historical pre-21A records) or a safe integer `>= 0` (rejecting negative numbers, floats, `NaN`, and `null`).
- **Checkout ([pos.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts)):** Inside the **existing** single `checkoutSale` MongoDB transaction (zero second sale path; covers `CASH`, `UPI`, `CARD`, `CREDIT`, and `SPLIT + CREDIT` identically), `source.product.purchasePriceMinor` is verified as a non-negative safe integer (else `409 CONFLICT` aborts the transaction cleanly) and persisted as `unitCostSnapshotMinor` on every new `SaleLine`.
- **Immutability:** Updating `Product.purchasePriceMinor` later through Inventory or GRN never alters historical `SaleLine.unitCostSnapshotMinor` values.
- **No financial rule changes:** Selling price, GST, discount allocation, round-off, payment tenders, and inventory movement logic remain untouched.

---

## 3. Historical Record Compatibility

- Existing pre-21A `SaleLine` documents lack `unitCostSnapshotMinor`.
- **No backfill** was performed, and missing snapshots are **never** interpreted as `0` or recomputed from mutable `Product.purchasePriceMinor`.
- When converting persisted documents to DTOs, the key is **omitted entirely** (`undefined`, not present in JSON) when missing.

---

## 4. Return Compatibility

- **Persistence ([return.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/return.model.ts)):** Added optional `unitCostSnapshotMinor` to `returnLineSchema` with the same `default: undefined` + safe-integer `>= 0` validator.
- **Behavior ([pos.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts)):** In `createReturn`, when building each return line, `unitCostSnapshotMinor` is copied **only from the matched original `saleLine.unitCostSnapshotMinor`** if present (`typeof === 'number'`). If the original sale predates Phase 21A and has no snapshot, the return line also omits `unitCostSnapshotMinor` (never backfilled from current product cost).
- Refund calculations, Khata adjustment priority, restock behavior, and `CUSTOMER_ADVANCE` handling are completely unchanged.

---

## 5. Shared Contract Changes & Role Visibility

- **[api.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/api.ts):** Added `'SHOP_SUSPENDED'` to `apiErrorCodeSchema`.
- **[pos.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/pos.ts):** Added optional `unitCostSnapshotMinor: paiseSchema.optional()` to `saleLineDtoSchema` and `returnLineDtoSchema`.
- **Wholesale-cost visibility guard:** In `toSaleDto` / `toReturnDto`, `unitCostSnapshotMinor` is serialized **only when the caller holds `reports.read`** (`SHOP_OWNER` and `MANAGER`) AND the document actually has a snapshot. `CASHIER` responses never expose wholesale unit purchase cost even though the backend persists it on checkout. _(Updated `listReturnsHandler` in [pos.controller.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.controller.ts) to pass `role` to `listReturns`.)_

---

## 6. Suspended-Shop Enforcement

Updated centralized middleware [requireShopMembership.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/middleware/requireShopMembership.ts). Every shop-scoped router (`inventory`, `pos`, `suppliers`, `purchases`, `customers`, and all `:shopId` routes on `shopRouter`) already passes through `authenticate` → `requireShopMembership`.

**Strict Authorization Order:**

1. `authenticate` → `401 UNAUTHENTICATED` if unauthenticated.
2. Validate `:shopId` ObjectId format → `404 SHOP_NOT_FOUND`.
3. Look up `Shop` in MongoDB → `404 SHOP_NOT_FOUND` if missing.
4. Verify `ACTIVE` `ShopMembership` for `(req.auth.userId, shopId)` → `403 MEMBERSHIP_REQUIRED` _(prevents non-members from probing whether another tenant's shop is suspended)_.
5. Verify `shop.status !== 'SUSPENDED'` → `403 SHOP_SUSPENDED` _(blocks existing access tokens, refreshed tokens, direct API calls, and URL `:shopId` manipulation uniformly)_.
6. Attach `req.tenant` and invoke route-level `authorize(permission)` RBAC.

**Billing / Reactivation Exemptions Decision:** Zero exemptions added in Phase 21A. No subscription/billing or reactivation endpoints exist yet; Phase 24 will define narrowly scoped, explicitly documented billing/export exemptions rather than broad route-name bypasses.

---

## 7. Known Limitations

- **Single cost basis:** Snapshot captures `Product.purchasePriceMinor` at sale time (no weighted-average or FIFO lot costing exists yet).
- **Variant cost:** Consistent with existing Phase 16/17 primary-product-only stock, `variantId` remains `null` on POS sales.
- **Pre-21A history:** Sales created prior to Phase 21A remain without `unitCostSnapshotMinor` and must be explicitly labeled as missing/estimated in future Phase 22 BI reports.
- **Pre-existing unrelated formatting drift:** `server/src/modules/customers/customers-aging.service.ts` (lines `489–508` and `1087`) remains untouched from prior work and still triggers global `npm run format:check`.

---

## 8. Verification Summary

- **New integration test suite:** `server/tests/phase-21a-foundation.test.ts` (covering CASH/CREDIT/SPLIT COGS capture, Cashier cost omission, Manager visibility, post-sale cost changes, independent multi-sale snapshots, returns preserving original sale cost, historical missing snapshots never becoming `0`, contract + Mongoose + checkout rejection of invalid/negative cost, transaction rollback safety, suspended-shop blocking across all modules/methods/refreshed tokens, non-leaking `MEMBERSHIP_REQUIRED`, active sibling shop isolation, and `401`/`404` middleware order).
- **Quality gates (verified):**
  - `server/tests/phase-21a-foundation.test.ts`: **1/1 file, 6/6 tests passed** (`4.71s`).
  - Existing `npm test -w @dukaaniq/server` run (same session, all 21 prior suites unchanged): **21/21 prior files, 162/162 tests passed** (combined **22/22 files, 168/168 tests**).
  - `npm test -w @dukaaniq/client`: **11/11 files, 65/65 tests passed** (`3.00s`).
  - `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check`: **all exit `0`**.
  - Prettier check on all 9 Phase 21A files: **passed** (`All matched files use Prettier code style!`).
  - Global `npm run format:check`: **exit `1`** solely due to untouched pre-existing indentation drift in `server/src/modules/customers/customers-aging.service.ts` (lines `489–508` and `1087`).
