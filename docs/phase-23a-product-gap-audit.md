# DukaanIQ — Phase 23A: Product, Engineering & Feature Gap Audit

**Document Type:** Read-Only Audit Report (Checkpoint 23A)
**Date:** 2026-12-31
**Repository State:** Branch `main...origin/main`, HEAD `193dfaa` (`Phase 22 : Completed`), clean working tree prior to creating the three Phase 23A audit docs.
**Implementation Scope:** **Zero** application code, schemas, dependencies, or Git state modified.

---

## 1. Repository Baseline & Monorepo Structure

- **Recent commit history:**
  - `193dfaa` (`HEAD -> main, origin/main`) — `Phase 22 : Completed`
  - `9f4365e` — `Phase 22E : Completed`
  - `9ebca70` — `Phase 22E : Completed` _(actual diff contained Phase 22A–22D)_
  - `d5fff93` — `Phase 21 : Completed`
  - `f967fe5` — `Phase 20 : Completed`
  - `7e615db` — `feat: implement purchase and supplier management`
- **Workspaces & Services:**
  - `client/` — React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query 5, React Hook Form, Zod 4, Recharts, react-i18next. (`12` feature directories under `client/src/features/`: `auth`, `customers`, `dashboard`, `inventory`, `onboarding`, `pos`, `purchases`, `settings`, `shops`, `staff`.)
  - `server/` — Node.js, Express 5, TypeScript, MongoDB 8.0 / Mongoose (`13` modules under `server/src/modules/`: `auth`, `customers`, `health`, `inventory`, `pos`, `purchases`, `rbac`, `reports`, `shops`, `staff`, `users`).
  - `packages/contracts/` — Shared Zod 4 schemas & DTOs.
  - `ml-service/` — Python FastAPI skeleton (`/health` only; `pandas`, `numpy`, `scikit-learn` listed in [requirements.txt](file:///Users/gauravgupta/Desktop/DukaanIQ/ml-service/requirements.txt), zero models or prediction endpoints in [main.py](file:///Users/gauravgupta/Desktop/DukaanIQ/ml-service/app/main.py)).
- **Test suites present on disk:**
  - `server/tests/`: `28` test files (`200/200` tests reported passing in [phase-22f-final-verification.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-22f-final-verification.md)).
  - `client/tests/`: `15` test files (`88/88` tests reported passing in [phase-22f-final-verification.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-22f-final-verification.md)).
- **Documentation present:** `30` prior markdown docs in `docs/` (`architecture.md`, `phase-1` through `phase-22f-final-verification.md`).

### Documentation vs Implementation Discrepancies Found

1. **Commit title vs contents:** `9ebca70` is titled `Phase 22E : Completed` while actually containing Phase 22A–22D; the real Phase 22E frontend landed in `9f4365e` and Phase 22F in `193dfaa`.
2. **Pre-existing formatting drift:** `npx prettier --check server/src/modules/customers/customers-aging.service.ts` still reports Prettier warnings (untouched across Phases 20–22).
3. **Unused `staff.manage` permission at route level:** [permissions.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/rbac/permissions.ts#L8) defines `'staff.manage'` (Owner-only), while [staff.routes.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staff.routes.ts#L37-L79) gates invitation/role/revoke routes with `authorize('staff.read')` and enforces the Owner/Manager hierarchy in [staff.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staff.service.ts#L215) via `canManageStaffRole(actorRole, targetRole)`. Authorization is secure, but the permission registry naming is confusing.
4. **Unused `FoundationShowcasePage.tsx`:** Still present at `client/src/pages/FoundationShowcasePage.tsx` after Phase 22E removed its route import from [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx).

---

## 2. Module-by-Module Implementation Audit

| Module                                           | Status                                             | Evidence & Verified Strengths                                                                                                                                                                                                                                                                                                               | Concrete Gaps / Limitations                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :----------------------------------------------- | :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Authentication & Onboarding**               | **Implemented, missing external delivery**         | JWT access + rotating HttpOnly refresh cookies, session revocation on logout & staff revoke, rate limiting ([rateLimit.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/middleware/rateLimit.ts)), shop creation, `requireShopMembership` (`SHOP_SUSPENDED` & cross-tenant `403`), invitation acceptance with URL token stripping. | `emailDeliveryConfigured` and `phoneOtpConfigured` are hardcoded `false` in [env.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/config/env.ts#L132-L133). No real email delivery for verification / forgot-password; no Google OAuth or phone OTP.                                                                                                                                                                                                                                                                                 |
| **B. Inventory & Product Catalogue**             | **Fully implemented & verified (core)**            | Products, categories, units (`kg`/`pc`/fractional via `quantityMilli`), append-only stock ledger, idempotent adjustments, low-stock alerts, archive protection, `BigInt` purchase-price valuation ([inventory.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/inventory.service.ts#L1255-L1350)).       | No `ProductBatch` shelf-stock expiry ledger (GRN metadata hints only). No bulk CSV/Excel product import or barcode label printing. No `PRODUCT_VARIANT` primary stock selling path (`variantId: null`).                                                                                                                                                                                                                                                                                                                                       |
| **C. POS & Sales (`Fatafat Bill`)**              | **Implemented, 2 workflow gaps**                   | Atomic checkout transaction, server-side GST engine (`NON_GST`, `GST_REGULAR`, `GST_COMPOSITION`, CGST/SGST odd-paisa split, IGST), barcode lookup, held bills, cash/UPI/card/credit/split tenders, FY invoice counters, immutable `SaleLine.unitCostSnapshotMinor`, returns & split refunds, idempotency, cashier attribution.             | **No `voidSale` endpoint** (`VOIDED` exists in `SaleModel.status` and `voidSaleRequestSchema`, but no route/service in [pos.routes.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.routes.ts)). **Invoice presentation preferences** (`showGstinOnInvoice`, `showPhoneOnInvoice`, `invoiceFooter`, `invoiceDisplayName`) are saved in Settings but **not** snapshotted in [invoice.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/invoice.model.ts#L15-L30). No offline billing queue. |
| **D. Purchases & Suppliers (`Kharidari`)**       | **Fully implemented & verified (core)**            | Suppliers (duplicate phone warnings), PO lifecycle (`DRAFT` → `CONFIRMED`), direct & PO-linked GRNs, purchase invoices, variance approval, append-only `SupplierLedgerEntry`, advance allocation with durable idempotency, purchase returns, aging/dues.                                                                                    | No supplier invoice PDF/photo upload (deferred pending object storage). `getPurchasesOverview` caps `openInvoices` at 10 rows (fixed inside BI dashboard only; standalone overview still shows capped count). No automated distributor bill OCR.                                                                                                                                                                                                                                                                                              |
| **E. Customers & Khata**                         | **Fully implemented & verified (core)**            | Customers, shop credit policy (safe closed default), credit-limit audit events (`CustomerCreditLimitEvent`), Opening Baaki/Jama, manual Udhaar, collections, payment reversals, manual adjustments, chronological IST ledger, statements & formula-safe CSV, aging, insights, WhatsApp draft URL builder (never auto-sent).                 | WhatsApp reminders are manual `wa.me` drafts only (`deliveryVerified: false`). No automated SMS/WhatsApp Business API sending. Pre-existing Prettier drift in `customers-aging.service.ts`.                                                                                                                                                                                                                                                                                                                                                   |
| **F. Meri Team (Staff & Accountability)**        | **Implemented, 1 audit gap**                       | Staff directory, invitations with hashed tokens & expiry, role changes, immediate shop-specific session revocation, transactional `AuditLog`, cashier operational accountability + CSV export (`reports.read`), unattributed record handling.                                                                                               | **No `AuditLog` read API / UI** (events are written transactionally but Owners have no screen to browse security/settings audit history). No shift/cash-drawer open/close workflow.                                                                                                                                                                                                                                                                                                                                                           |
| **G. Shop Settings**                             | **Implemented, invoice snapshot pending**          | Persistent profile, regional (`INR`, `Asia/Kolkata`, `DD/MM/YYYY`, `en-IN`, `defaultLanguage`), billing/GST (read-only `INV/BOS/SAL/RET` prefixes, tax confirmation modal, `SHOP_TAX_CONFIG_UPDATED` audit), inventory defaults (read-only negative-stock policy). Owner editable; Manager/Cashier read-only.                               | `showGstinOnInvoice`, `showPhoneOnInvoice`, `invoiceFooter`, and `invoiceDisplayName` do not yet snapshot onto newly issued invoices. Minor Phase 22F UX wording items remain.                                                                                                                                                                                                                                                                                                                                                                |
| **H. Dashboard & BI (`Dukaan Darshan`)**         | **Implemented, partial live browser verification** | Real-data `OwnerDashboardPage` (`FULL`) and `CashierDashboardPage` (`CASHIER_LIMITED`), Phase 22C exact `Decimal128` + `BigInt` COGS & telescoping cross-period partial returns, Phase 22D uncapped overdue count, exact `totalActiveProducts`, `shopId`-scoped `placeholderData`, EN/HI parity (`1,891/1,891`).                            | Populated charts/KPIs, Settings mobile viewports (`768/390/360`), and Manager/Cashier screens not verified in live Chrome (`localhost:5173` dropped mid-session in Phase 22F, active shop had 0 sales).                                                                                                                                                                                                                                                                                                                                       |
| **I. Insights, Subscription & Admin Navigation** | **Placeholder only**                               | Routes exist in [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx).                                                                                                                                                                                                                                         | `/app/:shopId/insights/*` ([router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx#L189)), `/app/:shopId/plan/*` ([router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx#L198)), and all `12` `/admin/*` routes ([router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx#L273-L383)) render `<ModuleShellPage />` stubs. Zero subscription/billing or Super Admin backend modules exist.                                                                       |

---

## 3. End-to-End Real-World Kirana Workflow Audit

| #   | Kirana Workflow                                           | Readiness             | Friction / Missing Step                                                                                                                                                                          |
| :-- | :-------------------------------------------------------- | :-------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Onboarding & initial shop setup                           | Ready                 | Email verification / forgot-password delivery unavailable (`emailDeliveryConfigured: false`).                                                                                                    |
| 2   | Adding products & opening stock                           | Ready (slow at scale) | No bulk CSV/Excel import; adding 500–2,000 SKUs one-by-one is high friction for real kiranas.                                                                                                    |
| 3   | Purchasing goods from suppliers                           | Ready                 | No supplier invoice photo/PDF attachment storage.                                                                                                                                                |
| 4   | Receiving & verifying stock                               | Ready                 | Batch/expiry stored as GRN metadata hints only; no shelf-stock batch depletion.                                                                                                                  |
| 5   | Selling through POS                                       | Ready (online only)   | No offline billing queue for unstable internet; no `voidSale` flow for immediate billing mistakes (must use returns).                                                                            |
| 6   | Returns & refunds                                         | Ready                 | Solid exact last-paisa conservation + Khata priority + advance conversion.                                                                                                                       |
| 7   | Managing customers & Udhaar                               | Ready                 | Strong credit policies, aging, and reconciliation.                                                                                                                                               |
| 8   | Collecting customer payments                              | Ready                 | Manual UPI ref recording works; no verified UPI gateway/QR auto-reconciliation.                                                                                                                  |
| 9   | Paying suppliers                                          | Ready                 | Ledger, advances, allocations, and reversals complete.                                                                                                                                           |
| 10  | Managing staff & cashier accountability                   | Ready                 | No `AuditLog` viewer; no formal shift start/end.                                                                                                                                                 |
| 11  | Monitoring daily business performance                     | Ready                 | Live BI dashboard complete; `/app/:shopId/insights/*` analytics deep-dive still placeholder.                                                                                                     |
| 12  | Identifying replenishment needs                           | Partial               | Low-stock page & alerts work, but **no reorder suggestion engine** (sales-velocity × lead-time) or one-click PO draft from low stock.                                                            |
| 13  | **Closing the business day & cash drawer reconciliation** | **Missing**           | **Major daily kirana gap:** No Day Close / Cash Register / Shift Reconciliation workflow (opening cash float + cash sales − cash refunds − cash expenses vs counted drawer cash → variance log). |
| 14  | Exporting / accessing business records                    | Partial               | CSV exports exist for Khata statements, payments, and cashier accountability; **no GSTR-1/GSTR-3B summary export, full shop data export/backup, or shop expense tracking.**                      |

---

## 4. Financial, Security & Data-Integrity Audit

### Verified Strong Invariants (No Violations Found)

- **Integer paise & `BigInt` math:** All monetary values use safe integer paise; Phase 22C COGS (`Decimal128` + `BigInt` telescoping partial returns) and Phase 22D inventory valuation (`BigInt` half-up) prevent floating-point drift.
- **Scale & transactions:** Consistent `quantityMilli` (`1000`); strict MongoDB multi-document transactions across inventory, POS checkout/returns, purchases, and Khata.
- **Tenant isolation & RBAC:** `requireShopMembership` enforces active membership & `SHOP_SUSPENDED` centrally; `CASHIER_LIMITED` dashboard enforces `.strict()` runtime Zod parsing and ignores forged query user IDs; `useDashboardQuery` prevents cross-shop `placeholderData` leaks.
- **Immutability & idempotency:** Stock movements, returns, Khata ledger entries, allocation events, GRNs, supplier ledger, and `AuditLog` are append-only; checkout, stock adjustments, returns, and allocations enforce shop-scoped idempotency.

### Confirmed Risks / Hardening Items

1. **No `voidSale` implementation:** Cashiers/Owners cannot cleanly void an accidental erroneous invoice; schema enum & contract exist without handler.
2. **In-memory rate limiting only:** `express-rate-limit` ([rateLimit.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/middleware/rateLimit.ts)) uses default memory store — works for single instance, breaks distributed enforcement when horizontally scaled (requires Redis store in production).
3. **Structured logging & error monitoring absent:** [errorHandler.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/middleware/errorHandler.ts#L27) uses raw `console.error`; no Pino/structured JSON logs, Sentry/error tracking, or metrics endpoint.
4. **No CI/CD or production container manifests:** No `.github/` workflows and no production `Dockerfile`s found (`compose.yaml` is local MongoDB `rs0` dev only).
5. **No automated backup/restore or DB migration runner:** No scripted MongoDB backup/restore procedure or schema migration framework exists.
6. **Pre-existing formatting drift:** `customers-aging.service.ts` fails Prettier check.
7. **Unused `staff.manage` permission constant:** Creates minor audit ambiguity in `permissions.ts` vs `staff.routes.ts`.

---

## 5. AI/ML & Automation Opportunity Audit

**Current `ml-service/` Reality:** [main.py](file:///Users/gauravgupta/Desktop/DukaanIQ/ml-service/app/main.py) implements **only `GET /health`**. Zero training pipelines, feature stores, model artifacts, or Node→FastAPI client calls exist.

| Opportunity                                  | Data Ready Today?                                                            | Recommended Approach First                                                                    | Minimum Real Data Before ML                                                                                       | Business Value      |
| :------------------------------------------- | :--------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :------------------ |
| **Replenishment & Reorder Suggestions**      | **Yes** (`Sale.items`, `InventoryBalance`, `Product.minStockThresholdMilli`) | **Rule-based first** (7/30-day sales velocity + days-of-cover + draft PO shortcut)            | N/A (rules work on day 7)                                                                                         | **High**            |
| **Slow-Moving & Dead-Stock Detection**       | **Yes** (`Sale.items`, `InventoryBalance`, `StockMovement`)                  | **Rule-based first** (0 sales in 30/60/90 days + tied-up purchase value)                      | 30–90 days of real sales                                                                                          | **High**            |
| **Sales & Margin Analytics (`/insights/*`)** | **Yes** (Phase 22C `SaleLine.unitCostSnapshotMinor`)                         | **Deterministic MongoDB aggregations** (top/bottom SKUs, category margin, peak hours)         | 14–30 days of post-21A sales                                                                                      | **High**            |
| **Demand Forecasting**                       | **Partial** (schema ready, zero production history yet)                      | **Defer ML until real data exists**; start with moving-average/seasonal baseline in Phase 25+ | **≥ 90–180 days** daily clean sales per active SKU (≥ 12 months for Indian festival seasonality like Diwali/Holi) | Medium-High (later) |
| **Abnormal Sales / Return Spike Detection**  | **Partial**                                                                  | **Rule-based thresholds** (e.g., return rate > 2× shop average)                               | 30–60 days                                                                                                        | Medium              |
| **Purchase Bill OCR / Auto-Entry**           | No (no object storage yet)                                                   | External OCR/VLM API after S3/object storage is configured                                    | None (API-backed)                                                                                                 | High (later)        |
| **Natural-Language Business Queries**        | Yes (read-only APIs)                                                         | Defer until core insights & production stability exist                                        | Real BI schemas stabilized                                                                                        | Low-Medium (later)  |

**Critical rule:** Do **not** train or demo ML models on fabricated synthetic data as production forecasting.

---

## 6. Payment & External Integration Readiness

| Integration                                        | Current State                             | Evidence / Dependency                                                                                                                                    |
| :------------------------------------------------- | :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Razorpay / Subscription Billing**                | **Not implemented (placeholder UI only)** | `/app/:shopId/plan/*` is `ModuleShellPage`; no billing backend module. Note: subscription payments differ completely from in-store POS tender recording. |
| **Verified UPI / Dynamic QR Auto-Reconciliation**  | **Not implemented**                       | POS records manual UPI reference strings (`RECORDED_MANUAL`) only.                                                                                       |
| **Email Delivery (Verification / Password Reset)** | **Not implemented (`false`)**             | `env.emailDeliveryConfigured = false` in [env.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/config/env.ts#L132).                             |
| **Phone / Email OTP**                              | **Not implemented (`false`)**             | `env.phoneOtpConfigured = false` in [env.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/config/env.ts#L133).                                  |
| **Google OAuth**                                   | **Not implemented**                       | Not present in `auth` module.                                                                                                                            |
| **WhatsApp Business API**                          | **Deferred intentionally**                | `wa.me` manual drafts work (`deliveryVerified: false`); automated delivery requires Meta BSP approval + opt-in compliance.                               |
| **Object Storage (S3 / R2)**                       | **Not implemented**                       | Blocks supplier invoice PDF/photo uploads and product image hosting.                                                                                     |
| **GST Filing Export (GSTR-1 / 3B)**                | **Not implemented**                       | Tax breakdowns exist on `Sale`/`Invoice` (`hsnCode`, `cgst`/`sgst`/`igst`); export builder not yet built.                                                |
| **Accounting / Tally Export & Full Backup**        | **Not implemented**                       | Only CSV exports for Khata statements, payments, and accountability exist.                                                                               |

---

## 7. UX, Responsiveness & Browser Verification Gaps

### Confirmed Phase 22F Polish Items Still Open

1. Mobile bottom nav truncates `"Dukaan Darshan"` to `"Dukaan Da..."` (390px) / `"Dukaan D..."` (360px).
2. Sidebar displays raw enum `"SHOP_OWNER"` instead of localized role name in Hindi mode ([AppShell.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/components/layout/AppShell.tsx#L50-L52)).
3. Settings **Inventory Preferences** overview card joins threshold and negative-stock policy with `•` without labelling the second clause ([GeneralSettingsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/settings/pages/GeneralSettingsPage.tsx#L127-L135)).
4. Regional language label mixes scripts in Hindi mode (`"अंग्रेज़ी (India)"`).
5. Minor double space after `+91` before contact number on Settings overview.

### Unverified Live Browser Items (from Phase 22F)

- Populated dashboard charts/KPIs (live shop had zero sales/returns/purchases).
- Settings at `768px`, `390px`, `360px`, Settings sub-pages, and Dark/HI logo (`localhost:5173` dropped mid-session).
- Manager, Cashier, and Auth/Onboarding live browser sessions.

---

## 8. Production Readiness & Competitive Market Benchmark

### Production Blockers (Must Fix Before Real Paid Merchants)

1. **No email/OTP delivery** for password reset & account verification.
2. **No production deployment manifests or CI** (no `Dockerfile`, no `.github/workflows/`, no Redis-backed rate limiter).
3. **No structured logging, error monitoring, or alerting** (only `console.error`).
4. **No automated MongoDB backup/restore runbook or migration runner.**
5. **No GSTR-1 / full data export** (essential trust factor for Indian GST shops).

### Competitive Market Expectations (Verified Indian Kirana Benchmarks)

Based on market comparison across Vyapar, myBillBook, and Khatabook:

- **Vyapar** emphasizes fast counter billing, hardware/camera barcode scanning, GST/GSTR reports, batch/expiry tracking, and **strong offline billing** ([vyaparapp.in](https://vyaparapp.in), [google.com](https://play.google.com)).
- **myBillBook** emphasizes cloud invoicing, multi-device sync, GST reports, barcode scanning, **automated purchase bill OCR**, and WhatsApp reminders ([billingfast.com](https://billingfast.com), [distiqoai.com](https://distiqoai.com)).
- **Khatabook** anchors on frictionless digital **Udhaar Khata** with one-tap WhatsApp payment reminders ([hisabkitab.co](https://hisabkitab.co)).

**DukaanIQ's real differentiator today:** Strong multi-tenant RBAC, exact integer-paise/BigInt financial ledgers, unified POS + Inventory + Purchases + Khata + Team + Cost-Snapshot Gross Profit in one clean web app (EN/HI, light/dark). Its **biggest real-world market gaps** vs Vyapar/myBillBook are: **day-close/cash-drawer & expenses**, **bulk product import**, **GSTR-1/GST reports**, **invoice presentation snapshots**, **actionable insights (`/insights/*`)**, **production ops/email/backups**, and **offline/PWA resilience**.

---

## 9. Evidence Summary & Audit Limitations

- **Verified directly from disk:** All file paths, line references, routes, schemas, permissions, `ml-service/` contents, `env.ts`, `compose.yaml`, Prettier check on `customers-aging.service.ts`, and `git log`/`git status`.
- **Reused verified results (not re-executed in read-only audit):** Server (`28/28`, `200/200`) and Client (`15/15`, `88/88`) test counts and Phase 22F Chrome DevTools findings from [phase-22f-final-verification.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-22f-final-verification.md).
- **Not verified:** Live production infrastructure (none exists in repo).
