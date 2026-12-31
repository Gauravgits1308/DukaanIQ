# DukaanIQ — Phase 22A: Persistent Shop Settings Backend

**Checkpoint:** Phase 22A (First implementation checkpoint of Phase 22)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Scope:** Shared Zod contracts, additive `ShopModel` preference sub-objects, `AuditLog` extension (`SHOP` target + settings/tax actions), `GET` / `PATCH /api/v1/shops/:shopId/settings`, transactional auditing, replica-set integration tests, and documentation. _(No frontend UI, dashboard, COGS reporting, or BI endpoints.)_

---

## 1. Schema Changes (Preserving Existing `ShopModel`)

Reused all existing authoritative fields in [shop.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/shops/shop.model.ts) (`name`, `slug`, `ownerUserId`, `shopType`, `businessCategory`, `contactPhone`, `contactEmail`, `address`, `city`, `state`, `pincode`, `gstin`, `billingPreference`, `taxConfig`, `currency`, `openingHours`, `weeklySchedule`, `onboardingStatus`, `status`).

Added only 3 embedded sub-objects (`_id: false`) with safe defaults so legacy pre-22A shop documents continue working without migration:

| Sub-object          | Field                           | Type / Bounds               | Default |
| :------------------ | :------------------------------ | :-------------------------- | :------ |
| `regionalSettings`  | `defaultLanguage`               | `'en' \| 'hi'`              | `'en'`  |
| `billingSettings`   | `invoiceDisplayName`            | `string \| null` (max 120)  | `null`  |
| `billingSettings`   | `invoiceFooter`                 | `string \| null` (max 240)  | `null`  |
| `billingSettings`   | `showGstinOnInvoice`            | `boolean`                   | `true`  |
| `billingSettings`   | `showPhoneOnInvoice`            | `boolean`                   | `true`  |
| `inventorySettings` | `defaultLowStockThresholdMilli` | safe int `0..1_000_000_000` | `5000`  |
| `inventorySettings` | `expiryTrackingEnabled`         | `boolean`                   | `false` |
| `inventorySettings` | `expiryHintLeadDays`            | safe int `1..365`           | `30`    |

**Explicit non-goals preserved:**

- No negative-stock setting added (`InventoryBalance.quantityMilli >= 0` remains enforced).
- No editable invoice counter prefix added (`InvoiceCounterModel.prefix` remains strictly `INV | BOS | SAL | RET`).
- `currency` (`INR`), `timezone` (`Asia/Kolkata`), `dateFormat` (`DD/MM/YYYY`), and `numberFormat` (`en-IN`) remain fixed read-only constants.

---

## 2. API Contracts

Mounted on existing `shopRouter` ([shop.routes.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/shops/shop.routes.ts)) behind `authenticate` + `requireShopMembership` (including Phase 21A `SHOP_SUSPENDED` blocking):

| Method & Path                          | Permission                                            | Response                                          |
| :------------------------------------- | :---------------------------------------------------- | :------------------------------------------------ |
| `GET /api/v1/shops/:shopId/settings`   | `shop.read` (Owner, Manager, Cashier)                 | `{ settings: ShopSettingsDto }`                   |
| `PATCH /api/v1/shops/:shopId/settings` | `shop.update` (**Owner only**; Manager/Cashier `403`) | `{ settings: ShopSettingsDto, changed: boolean }` |

`ShopSettingsDto` includes `id`, `slug`, `profile`, `regionalSettings`, `billingPreferences`, `inventorySettings`, `constraints` (`invoicePrefixes`, `negativeStockAllowed: false`, `currency`, `timezone`, `dateFormat`), and `updatedAt`.

---

## 3. Validation & Mass-Assignment Protection

`updateShopSettingsRequestSchema` ([shop.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/shop.ts)) enforces `.strict()` on the root object **and** on every nested sub-object (`regionalSettings`, `billingSettings`, `inventorySettings`):

- Rejects protected/immutable/unknown fields (`status`, `ownerUserId`, `slug`, `onboardingStatus`, `currency`, `timezone`, `dateFormat`, `numberFormat`, `invoicePrefixes`, `invoicePrefix`, `negativeStockAllowed`).
- Validates Indian mobile numbers (`indianPhoneSchema`), 6-digit PIN codes (`pincodeSchema`), 15-char GSTIN (nullable to clear), emails (nullable to clear), and integer bounds for inventory thresholds.
- Partial updates construct dotted `$set` paths strictly for provided fields that actually differ from current state, preserving all omitted sibling fields.
- No-op PATCH returns `{ settings, changed: false }` without writing noise to `AuditLog`.

---

## 4. AuditLog Extension & Transaction Safety

- Extended [staff.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/staff.ts) and [auditLog.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/auditLog.model.ts):
  - Added `'SHOP'` to `auditTargetTypeSchema` / `targetType` enum.
  - Added `'SHOP_SETTINGS_UPDATED'` and `'SHOP_TAX_CONFIG_UPDATED'` to `AUDIT_ACTIONS`.
- Inside `runInStrictTransaction` ([shop.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/shops/shop.service.ts)):
  - Ordinary changes emit `SHOP_SETTINGS_UPDATED` with allowlisted `{ changedFields, updatedSections }`.
  - Tax/GST changes (`taxConfig` or `gstin`) emit `SHOP_TAX_CONFIG_UPDATED` with allowlisted `{ changedFields, previousTaxConfig, newTaxConfig, gstinChanged }`.
  - Mixed updates emit both distinct events atomically in the same transaction.
  - All existing append-only hooks and recursive sensitive-key denylist protections remain active.

---

## 5. Compatibility Considerations

- Legacy shops missing `regionalSettings`, `billingSettings`, or `inventorySettings` hydrate cleanly to safe defaults via `toShopSettingsDto` ([shop.mapper.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/shops/shop.mapper.ts)).
- Existing `/api/v1/shops/:shopId`, `/onboarding`, and `/membership` responses remain backward-compatible.

---

## 6. Verification

- New replica-set test suite: [phase-22a-shop-settings.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-22a-shop-settings.test.ts) (`3/3` test blocks covering Owner access, Manager/Cashier `403`, cross-shop `403`, suspended shop `403 SHOP_SUSPENDED`, legacy unset docs, invalid inputs, forbidden/protected fields, partial updates without clobbering, no-op handling, separate general vs tax `AuditLog` events, sensitive-key check, and atomic rollback on `AuditLog` failure).
- `npm test -w @dukaaniq/server`: **26/26 test files, 190/190 tests passed** (`61.17s`).
