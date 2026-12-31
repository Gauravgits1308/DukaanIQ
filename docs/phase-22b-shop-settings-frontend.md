# DukaanIQ — Phase 22B: Shop Settings Frontend & Application Integration

**Checkpoint:** Phase 22B (Second implementation checkpoint of Phase 22)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Scope:** Full Shop Settings UI (`General`, `Business Profile`, `Regional Preferences`, `Billing & GST`, `Inventory Preferences`), safe non-mutating receipt/invoice display integration, new-product default low-stock threshold integration, EN/HI localization, frontend tests, and documentation. _(No Phase 22C COGS reporting, BI dashboard, subscriptions, OAuth, or OTP.)_

---

## 1. Routes Implemented

Replaced the `/app/:shopId/settings/*` `ModuleShellPage` placeholder in [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx):

| Path                              | Component                     | Edit Access                 |
| :-------------------------------- | :---------------------------- | :-------------------------- |
| `/app/:shopId/settings`           | `GeneralSettingsPage`         | Summary (links to sections) |
| `/app/:shopId/settings/profile`   | `BusinessProfileSettingsPage` | `shop.update` (Owner only)  |
| `/app/:shopId/settings/regional`  | `RegionalSettingsPage`        | `shop.update` (Owner only)  |
| `/app/:shopId/settings/billing`   | `BillingGstSettingsPage`      | `shop.update` (Owner only)  |
| `/app/:shopId/settings/inventory` | `InventorySettingsPage`       | `shop.update` (Owner only)  |

---

## 2. Components & Hooks Created

Located under `client/src/features/settings/`:

- [settingsApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/api/settingsApi.ts) — Zod-validated `getShopSettingsApi` / `updateShopSettingsApi` and `shopId`-scoped `shopSettingsQueryKeys`.
- [useShopSettings.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/hooks/useShopSettings.ts) — `useShopSettingsQuery(shopId)` and `useUpdateShopSettingsMutation(shopId)` with immediate shop-scoped cache update and invalidation (existing logout `queryClient.clear()` isolates cross-user/shop data).
- [SettingsSubNav.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/components/SettingsSubNav.tsx) — scrollable pill sub-navigation matching existing module patterns.
- [SettingsPageShell.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/components/SettingsPageShell.tsx) — loading skeleton, error retry, `shop.read` access guard, and Owner-vs-Read-Only banner (`shop.update`).
- [ConfirmTaxChangeModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/components/ConfirmTaxChangeModal.tsx) — confirmation modal required before saving `taxConfig` or `gstin` changes (explicitly notes `SHOP_TAX_CONFIG_UPDATED` AuditLog creation and historical invoice immutability).
- Pages:
  - [GeneralSettingsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/pages/GeneralSettingsPage.tsx)
  - [BusinessProfileSettingsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/pages/BusinessProfileSettingsPage.tsx) (React Hook Form + Zod, `beforeunload` unsaved-change protection, calls `refreshSession()` after save)
  - [RegionalSettingsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/pages/RegionalSettingsPage.tsx) (fixed read-only `INR`, `Asia/Kolkata`, `DD/MM/YYYY`, `en-IN` + editable `defaultLanguage`)
  - [BillingGstSettingsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/pages/BillingGstSettingsPage.tsx) (read-only `INV`, `BOS`, `SAL`, `RET` prefixes; no editable prefix input; confirmation modal on GST/tax edits)
  - [InventorySettingsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/pages/InventorySettingsPage.tsx) (default low-stock threshold in units converted to milli-units, GRN expiry hint preference, and read-only `"Disabled — enforced by inventory system"` negative-stock notice with **no toggle**)

---

## 3. Invoice & Receipt Consistency (Historical Snapshot Preserved)

During the **Phase 22B Historical Invoice Consistency Review**, reading live shop settings (`useShopSettingsQuery`) inside [ReceiptPreviewPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/ReceiptPreviewPage.tsx) and [SaleDetailInvoicePage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/pages/SaleDetailInvoicePage.tsx) was confirmed to retroactively alter previously issued invoices whenever `showGstinOnInvoice`, `showPhoneOnInvoice`, or `invoiceFooter` changed.

- **Defect resolved:** Removed live `useShopSettingsQuery` overrides from both `ReceiptPreviewPage.tsx` and `SaleDetailInvoicePage.tsx`.
- **Current authoritative behavior:** Both views render **strictly** from immutable sale-time `invoice.shopSnapshot` (and the default translated receipt footer `t('receipt.thankYou')`). Historical invoices remain reproducible regardless of later shop settings edits.
- **Current schema limitation:** `InvoiceModel.shopSnapshot` ([invoice.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/invoice.model.ts#L15-L30)) currently stores only 8 fields: `name`, `address`, `city`, `state`, `pincode`, `phone`, `gstin`, and `taxConfig`. It does **not** store `showGstinOnInvoice`, `showPhoneOnInvoice`, `invoiceFooter`, or `invoiceDisplayName`.
- **Required future change for new invoices only:** To apply those 4 persisted presentation preferences to **newly issued invoices** without altering historical invoices, an approved follow-up checkpoint must add optional checkout-time snapshot fields to `InvoiceModel.shopSnapshot`, `invoiceDtoSchema.shopSnapshot`, and checkout invoice creation in `pos.service.ts` — never backfilling or rewriting historical snapshots, and falling back gracefully when older invoices omit them.

---

## 4. Inventory Defaults Integration

Integrated into [ProductFormPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/inventory/pages/ProductFormPage.tsx):

- For **brand-new products only** (`!isEdit`), pre-fills `minStock` from `settings.inventorySettings.defaultLowStockThresholdMilli / 1000` until the user edits the field (`minStockDirty`).
- Never overrides explicit user input, never modifies existing products, and never alters stock balances.
- `expiryTrackingEnabled` and `expiryHintLeadDays` have no product-level field in `ProductModel`, so they are kept as shop-level GRN expiry-hint preferences.

---

## 5. RBAC, Localization & Verification

- **RBAC:** Owners (`shop.update`) edit all 5 sections; Managers and Cashiers (`shop.read`) see a read-only banner with disabled inputs and no Save buttons. Backend authorization remains authoritative.
- **Localization:** Full `settings.*` EN/HI parity in [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts) and [hi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/hi.ts) (**`1,733 / 1,733`** keys, `0` missing).
- **Frontend tests:** [phase-22b-shop-settings.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/phase-22b-shop-settings.test.tsx) (`3/3` test blocks covering Owner editing, Manager read-only, error retry, read-only `INV/BOS/SAL/RET` prefixes, read-only negative-stock policy without toggle, tax/GST confirmation modal before PATCH, historical `ReceiptPreviewPage` and `SaleDetailInvoicePage` snapshot reproducibility after settings changes with zero `getShopSettingsApi` calls, new-product default `minStock`, and Hindi rendering).
- **Quality gates:**
  - `npm test -w @dukaaniq/client`: **14/14 test files, 81/81 tests passed**.
  - `npm test -w @dukaaniq/server`: **26/26 test files, 190/190 tests passed** (`59.66s`, after adding `Model.init()` in `beforeAll` of `phase-22a-shop-settings.test.ts` and `phase-21e-accountability.test.ts` to avoid cold-start `LockTimeout`).
  - `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check`: **all exit `0`**.
  - Prettier on all 6 files modified in this review: **passed**.
  - Live browser verification: not re-run in this checkpoint (previously blocked by Chrome DevTools MCP `403`).
