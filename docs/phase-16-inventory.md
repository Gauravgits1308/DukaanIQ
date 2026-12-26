# Phase 16: Mera Stock — Inventory & Product Catalogue

## 1. Overview

Phase 16 implements **Mera Stock**, DukaanIQ's multi-tenant Inventory and Product Catalogue module, as a full-stack vertical slice across `packages/contracts`, `server/`, and `client/`.

Every mutation is scoped to an authenticated shop tenant, guarded by centralized RBAC (`inventory.read` / `inventory.manage`), validated with Zod 4 shared contracts, priced strictly in integer **paise**, quantified strictly in integer **milli-units** (scale `1000`), and recorded atomically inside strict MongoDB replica-set ACID transactions.

---

## 2. Google Stitch Design Reference Mapping

| Stitch Reference Directory             | Purpose                                                                          | Route(s)                                                               | Status                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `mera_stock_1._inventory_overview`     | Inventory KPIs, category distribution chart, low-stock summary, recent movements | `/app/:shopId/inventory`, `/staff/:shopId/inventory`                   | Implemented                                                                         |
| `mera_stock_2._product_catalogue`      | Searchable, filterable, paginated product catalogue                              | `.../inventory/products`                                               | Implemented                                                                         |
| `mera_stock_3._add_product`            | Add/Edit product form with pricing, GST, variants, opening stock                 | `.../inventory/products/new`, `.../inventory/products/:productId/edit` | Implemented                                                                         |
| `mera_stock_4._product_details`        | Product details, pricing, stock summary, recent ledger movements                 | `.../inventory/products/:productId`                                    | Implemented                                                                         |
| `mera_stock_5._stock_adjustment`       | Guided adjustment workflow with live impact preview and confirmation modal       | `.../inventory/adjustments`                                            | Implemented                                                                         |
| `mera_stock_6._stock_movement_history` | Immutable paginated movement ledger with type filters                            | `.../inventory/movements`                                              | Implemented                                                                         |
| `mera_stock_7._low_stock_management`   | Low-stock and out-of-stock alert console                                         | `.../inventory/low-stock`                                              | Implemented                                                                         |
| `mera_stock_8._expiry_management`      | Expiry & batch tracking                                                          | —                                                                      | Deferred (`ProductBatch` out of Phase 16 scope; `expiringSoonCount` returns `null`) |
| `mera_stock_9._categories_units`       | Category/subcategory and standard + custom retail unit management                | `.../inventory/categories`                                             | Implemented                                                                         |
| `mera_stock_10._bulk_product_import`   | CSV bulk import                                                                  | —                                                                      | Deferred (out of Phase 16 scope)                                                    |

---

## 3. Architecture Decisions & Precision Rules

### Monetary Precision (Integer Paise)

- All monetary fields (`mrpMinor`, `sellingPriceMinor`, `purchasePriceMinor`, `totalCostValueMinor`, `totalRetailValueMinor`, `inventoryValueMinor`) are stored as safe integers representing **paise** (`₹100.50 = 10050`).
- `paiseSchema` enforces `Number.isInteger`, `>= 0`, and `<= Number.MAX_SAFE_INTEGER`.
- Frontend converts user-entered rupee strings to integer paise at submission time and renders with `formatInrFromPaise`.

### Quantity Precision (Integer Milli-Units)

- `server/src/shared/quantity.ts` defines `QUANTITY_SCALE = 1000`.
- Quantities are stored in MongoDB as integer **milli-units** (`*Milli`, e.g., `1.250 kg = 1250`), avoiding IEEE-754 floating-point drift across repeated additions/removals.
- `quantitySchema` permits at most 3 decimal places.
- `assertUnitQuantityAllowed` rejects fractional quantities on whole-unit SKUs (`pc`, `pkt`, `doz`, `box`, `ctn`).

### Strict Replica-Set ACID Transactions

- Stock mutations (`createProduct` with opening stock, `recordOpeningStock`, `adjustStock`) execute inside `runInStrictTransaction` using `session.withTransaction(...)`.
- Unlike Phase 15's standalone compensating fallback for shop creation, Phase 16 **never silently downgrades** inventory ledger mutations to non-transactional writes.
- If run against a standalone MongoDB deployment without replica-set support, stock mutations fail explicitly with HTTP `503` and error code `TRANSACTIONS_REQUIRED`.

---

## 4. Database Models & Relationships

All collections are tenant-scoped with `shopId` as the leading key of compound indexes.

```text
Shop (1) ──< Category (shopId + case-insensitive unique name)
Shop (1) ──< Unit (shopId + unique code; 9 Indian defaults auto-seeded per shop)
Shop (1) ──< Product (shopId + unique sku; partial unique shopId + barcode; optional embedded variants[])
               ├── categoryId -> Category._id
               └── unitId     -> Unit._id
Shop (1) ──< InventoryBalance (unique { shopId, productId, variantId }; quantityMilli >= 0)
Shop (1) ──< StockMovement (immutable ledger; createdAt only, updatedAt disabled)
```

Key compound indexes:

- **Category:** `{ shopId: 1, name: 1 }` (unique, collation strength `2` for case-insensitive uniqueness)
- **Unit:** `{ shopId: 1, code: 1 }` (unique)
- **Product:** `{ shopId: 1, sku: 1 }` (unique), `{ shopId: 1, barcode: 1 }` (partial unique where `barcode` is a non-empty string), `{ shopId: 1, isActive: 1, name: 1 }`
- **InventoryBalance:** `{ shopId: 1, productId: 1, variantId: 1 }` (unique)
- **StockMovement:** `{ shopId: 1, productId: 1, createdAt: -1 }`, `{ shopId: 1, createdAt: -1 }`, `{ shopId: 1, movementType: 1, createdAt: -1 }`

### Standard Indian Retail Units (Auto-Seeded)

`pc` (Piece), `pkt` (Packet), `kg` (Kilogram → `1000 g`), `g` (Gram), `L` (Litre → `1000 ml`), `ml` (Millilitre), `doz` (Dozen → `12 pc`), `box` (Box), `ctn` (Carton).

---

## 5. Immutable Stock Movement Ledger

`StockMovement` stores append-only records (`timestamps: { createdAt: true, updatedAt: false }`).

- **Supported movement types (contract & model):** `OPENING_BALANCE`, `PURCHASE_RECEIPT`, `SALE`, `DAMAGE_EXPIRY`, `STOCK_ADJUSTMENT`, `CUSTOMER_RETURN`, `SUPPLIER_RETURN`.
- **Active in Phase 16:** `OPENING_BALANCE` and `STOCK_ADJUSTMENT`.
- **Recorded fields:** `shopId`, `productId`, `variantId`, `movementType`, `reasonCode` (`OPENING_STOCK`, `PHYSICAL_COUNT`, `DAMAGED`, `EXPIRED`, `MISSING`, `OTHER`), `quantityDeltaMilli`, `previousBalanceMilli`, `resultingBalanceMilli`, `referenceId`, `notes`, `createdByUserId`, `createdAt`.
- **Negative stock policy:** Blocked at both contract/service validation and Mongoose schema level (`min: 0` on `InventoryBalance.quantityMilli`).

---

## 6. API Endpoints

Base path: `/api/v1/shops/:shopId/inventory`

Middleware chain on every route: `authenticate → requireShopMembership → authorize(permission)`.

| Method   | Path                                 | Permission         | Purpose                                                                     |
| -------- | ------------------------------------ | ------------------ | --------------------------------------------------------------------------- |
| `GET`    | `/overview`                          | `inventory.read`   | Live KPIs, category value distribution, low-stock summary, recent movements |
| `GET`    | `/low-stock`                         | `inventory.read`   | Active products at/below `minStockThreshold` or out of stock                |
| `GET`    | `/movements`                         | `inventory.read`   | Paginated shop-wide stock movement ledger                                   |
| `GET`    | `/categories`                        | `inventory.read`   | List categories with active product counts                                  |
| `POST`   | `/categories`                        | `inventory.manage` | Create category                                                             |
| `PATCH`  | `/categories/:categoryId`            | `inventory.manage` | Update or restore category                                                  |
| `DELETE` | `/categories/:categoryId`            | `inventory.manage` | Archive category (blocked with `CATEGORY_IN_USE` if products reference it)  |
| `GET`    | `/units`                             | `inventory.read`   | List standard + custom units (auto-seeds defaults on first access)          |
| `POST`   | `/units`                             | `inventory.manage` | Create custom unit with optional base conversion                            |
| `PATCH`  | `/units/:unitId`                     | `inventory.manage` | Update custom unit metadata / archive status                                |
| `GET`    | `/products`                          | `inventory.read`   | Paginated catalogue with search, category, status, sort filters             |
| `POST`   | `/products`                          | `inventory.manage` | Create product (+ optional atomic `OPENING_BALANCE` stock)                  |
| `GET`    | `/products/:productId`               | `inventory.read`   | Get product details with current balance                                    |
| `PATCH`  | `/products/:productId`               | `inventory.manage` | Update product metadata, pricing, GST, thresholds, variants                 |
| `DELETE` | `/products/:productId`               | `inventory.manage` | Soft-archive product (preserves ledger history)                             |
| `GET`    | `/products/:productId/balance`       | `inventory.read`   | Get current stock balance                                                   |
| `POST`   | `/products/:productId/opening-stock` | `inventory.manage` | Record opening stock (allowed once per product/variant)                     |
| `POST`   | `/products/:productId/adjustments`   | `inventory.manage` | Apply `ADD`, `REMOVE`, or `SET_COUNT` adjustment atomically                 |
| `GET`    | `/products/:productId/movements`     | `inventory.read`   | Paginated movement ledger for a single product                              |

### Shared Error Codes Added (`packages/contracts/src/api.ts`)

`CATEGORY_IN_USE`, `DUPLICATE_SKU`, `DUPLICATE_BARCODE`, `INSUFFICIENT_STOCK`, `INVALID_CONVERSION`, `OPENING_STOCK_EXISTS`, `TRANSACTIONS_REQUIRED`.

---

## 7. RBAC Behavior

| Role         | `inventory.read` | `inventory.manage`       |
| ------------ | ---------------- | ------------------------ |
| `SHOP_OWNER` | Allowed          | Allowed                  |
| `MANAGER`    | Allowed          | Allowed                  |
| `CASHIER`    | Allowed          | Denied (`403 Forbidden`) |

Frontend navigation uses `useInventoryBasePath()` so both Owner (`/app/:shopId/inventory/*`) and Staff (`/staff/:shopId/inventory/*`) routes remain scoped to their active shell, hiding mutating controls when `inventory.manage` is absent (backend always enforces permissions independently).

---

## 8. Frontend Implementation

Located under `client/src/features/inventory/`:

- `api/inventoryApi.ts` — typed API client wrappers using `@dukaaniq/contracts`.
- `hooks/useInventoryBasePath.ts` — panel-aware route prefix helper (`/app/:shopId` vs `/staff/:shopId`).
- `components/InventorySubNav.tsx` — responsive horizontal tab bar for active Phase 16 screens (omits deferred Expiry & Bulk Import).
- Pages: `InventoryOverviewPage`, `ProductCataloguePage`, `ProductFormPage`, `ProductDetailsPage`, `StockAdjustmentPage`, `StockMovementHistoryPage`, `LowStockPage`, `CategoriesUnitsPage`.
- Full English (`en`) and Hindi (`hi`) localization parity (438 keys each) in `client/src/i18n/locales/{en,hi}.ts`.

---

## 9. Testing & Verification

- **Backend (`server/tests/inventory.test.ts`):** Uses `MongoMemoryReplSet` (`count: 1`) to test real replica-set ACID transactions across categories (including `PATCH { isArchived: true }` guard), unit conversions (case-insensitive `baseUnitCode`), SKU/barcode uniqueness & intra-product variant uniqueness, cross-shop isolation, opening stock, stock adjustments, idempotent replays (body, `Idempotency-Key` header, concurrent race, cross-product key reuse rejection), append-only ledger immutability guards, simulated transaction rollback, negative stock blocking, cashier authorization (`403`), cross-tenant access blocking, 10x concurrent `ADD`/`REMOVE` adjustments reconciling `InventoryBalance.quantityMilli === sum(quantityDeltaMilli)`, archived products preserving balance while blocking mutations, and invalid monetary values.
- **Frontend (`client/tests/inventory.test.tsx`):** Tests catalogue rendering, search & category filters, error retry recovery, product form validation (required fields, selling price > MRP, opening stock conversion to paise), stock adjustment confirmation modal + idempotency key forwarding + negative stock blocking, and Hindi localization.
- Verification commands executed after final edits (see delivery report for exact output).

---

## 10. Final Audit Findings & Hardening (Pre-Commit)

1. **Idempotency implemented (shop-scoped):**
   - Added optional `idempotencyKey` (`idempotencyKeySchema`: 8–128 chars, `[a-zA-Z0-9._:-]+`) to `openingStockRequestSchema` and `stockAdjustmentRequestSchema`, also accepted via the `Idempotency-Key` HTTP header.
   - Persisted `StockMovement.idempotencyKey` with partial unique index `{ shopId: 1, idempotencyKey: 1 }` (`idempotencyKey: { $type: 'string' }`).
   - Replaying the same key for the same `productId`, `variantId`, and `movementType` returns HTTP `200` with header `Idempotent-Replayed: true` and the original movement without altering stock balance. Reusing the key on a different target returns `409 IDEMPOTENCY_KEY_REUSED`.
   - `StockAdjustmentPage` generates a UUID per pending payload, preserves it across retries, and clears it on success or input change.
2. **Append-only ledger hardened:**
   - Added Mongoose `pre` hooks blocking `updateOne`, `updateMany`, `findOneAndUpdate`, `deleteOne`, `deleteMany`, and `findOneAndDelete` on `StockMovementModel`.
3. **Inventory valuation method documented accurately:**
   - `totalCostValueMinor` and category chart `inventoryValueMinor` use `Math.round((purchasePriceMinor * qtyMilli) / 1000)` — **current catalog cost valuation** (labelled `"Inventory Value (Cost)"` / `"स्टॉक मूल्य (खरीद)"`).
   - `totalRetailValueMinor` uses `Math.round((sellingPriceMinor * qtyMilli) / 1000)` (labelled `"Retail Value"` / `"बिक्री मूल्य"`).
   - No historical FIFO/LIFO or weighted-average batch valuation is fabricated.
   - Aligned `getInventoryOverview` low-stock/out-of-stock alert counts to `isActive: true` products so `/overview` and `/low-stock` always agree.
4. **Additional defects fixed:**
   - Blocked `PATCH /categories/:categoryId { isArchived: true }` when active products reference the category (`409 CATEGORY_IN_USE`).
   - Blocked `POST /products/:productId/opening-stock` on archived products (`isArchived: false`).
   - Validated intra-product SKU and barcode uniqueness across parent product and `variants[]` (`409 DUPLICATE_SKU` / `409 DUPLICATE_BARCODE`).
   - Validated `variantId` format and existence on `product.variants` in `recordOpeningStock` and `adjustProductStock`.
   - Made `createUnit` `baseUnitCode` lookup case-insensitive and persisted the canonical unit code.
   - Guarded `updateProduct` against switching a product with fractional stock balance to a non-fractional unit.
   - Fixed `client/tests/inventory.test.tsx` mock return shape for `adjustStockApi` to match the real API (`StockMovementDto`).
5. **Authentication & live registration regression finding:**
   - Note: No screen recording file was attached to the audit prompt.
   - Live probe against the running dev servers (`:5173` → `:4000`) confirmed `GET /api/v1/health` returns `database: { status: "not_configured" }` because `server/.env` does not exist and no local `mongod` is installed.
   - `POST /api/v1/auth/register` through the Vite proxy consequently timed out after 10s returning HTTP `500 INTERNAL_SERVER_ERROR`: `Operation users.findOne() buffering timed out after 10000ms` (real error preserved; no fake success added).
   - Against a real MongoDB replica set (`MongoMemoryReplSet` in `auth-shop-rbac.test.ts`), all 14/14 auth, registration, login, refresh rotation, session restoration, logout, shop, and RBAC tests pass.
6. **Live browser verification status:**
   - Chrome DevTools MCP could not connect because `/Users/gauravgupta/Library/Application Support/Google/Chrome/DevToolsActivePort` was absent (`ENOENT`). Visual browser inspection was not performed; only automated jsdom (Vitest/RTL) and HTTP/API checks ran.

---

## 11. Known Limitations & Next-Phase Dependencies

- **Deferred features:** `ProductBatch` / expiry tracking UI (`overview.expiringSoonCount` intentionally returns `null`) and CSV bulk product import.
- **Primary-product-only stock tracking:** Product model and `InventoryBalance` support `variantId`, while Phase 16 UI tracks stock balances on the primary product SKU (`variantId: null`) only. Cross-product uniqueness between one product's `variants[].sku` and another product's `sku` is not yet globally indexed.
- **MongoDB deployment requirement:** Local dev and production environments require a MongoDB replica set URI in `server/.env` (`MONGODB_URI`) for auth persistence and strict ACID inventory transactions.
- **Upcoming module hooks (Phase 17 — Fatafat Bill / POS):**
  - Deduct stock using movement type `SALE` inside the checkout ACID transaction with shop-scoped `idempotencyKey` (e.g., bill ID + line item).
  - Enforce `pos.read` / `pos.sell` RBAC permissions independently of `inventory.manage`.
  - Capture GST invoices in integer paise and integrate future `PURCHASE_RECEIPT` (Kharidari) and `StockMovement` time-series (Smart Andaza ML).
