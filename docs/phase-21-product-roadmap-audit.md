# DukaanIQ — Phase 21 Product Architecture Review & Implementation Roadmap

**Document Type:** Read-Only Architecture Audit & Planning Blueprint
**Status:** Draft — Awaiting Manual Review & Approval
**Date:** 2026-12-30
**Git Baseline:** Branch `main`, commit `f967fe5` (`Phase 20 : Completed`), clean working tree
**Constraint:** Read-only planning checkpoint. No application code, database models, dependencies, or Git state were modified.

---

## Executive Summary

DukaanIQ has completed its **core retail transaction engine** across Phases 15–20 (Auth/Onboarding, Inventory/Mera Stock, POS/Fatafat Bill, Purchases/Kharidari, Customers/Khata, and full frontend integration). The backend is well-disciplined: strict MongoDB replica-set transactions, integer-paise money, `quantityMilli` quantities, shop-scoped indexes, append-only financial ledgers, idempotency keys, and 42 centralized RBAC permissions backed by 37 Mongoose models, 21 server test suites, and 11 client test suites.

However, four major gaps prevent DukaanIQ from operating as a complete multi-user, monetizable SaaS product:

1. **Multi-user operations cannot actually be used:** RBAC defines `SHOP_OWNER`, `MANAGER`, and `CASHIER` across 42 permissions, and the entire `/staff/:shopId/*` portal exists — yet **no backend API or UI exists to invite, add, update roles, or deactivate staff**.
2. **Real business dashboards, settings, and true COGS profit are missing:** `/app/:shopId/dashboard` still renders `FoundationShowcasePage`, `/app/:shopId/settings/*` is a placeholder, and `SaleModel.items` **does not snapshot `unitCostMinor` (COGS)**, so historical gross profit cannot be calculated accurately yet.
3. **No background job runner, structured logger, audit log, or notification engine exists:** Reminders are strictly manual (`CustomerReminderLog`, `deliveryVerified: false`), `emailDeliveryConfigured` and `phoneOtpConfigured` are hardcoded `false`, and `ml-service/` is still an empty `GET /health` Phase 1 shell.
4. **No SaaS billing, entitlement enforcement, or production Super Admin exists:** `Shop.status === 'SUSPENDED'` is not even checked in `requireShopMembership.ts`, and `/admin/*` is a dev-only preview shell with no MFA or backend authorization.

> ### Single Recommended Next Implementation Module
>
> **Phase 21: `Meri Team` — Staff Management, Access Lifecycle, Audit Log Foundation & Cashier Accountability**
>
> **Why first?** It has the highest ratio of immediate customer value to technical risk, requires zero external vendors or ML training data, unlocks the entire existing `/staff/:shopId/*` portal and Cashier permission model built in Phases 15–20, introduces the reusable shop-scoped append-only `AuditLog` needed by Billing/Admin, and enables real multi-cashier operational history that feeds downstream BI (Phase 22) and forecasting (Phase 25).

---

## 1. Current Architecture Assessment (Verified from Code)

### 1.1 Monorepo & Runtime Topology

| Workspace / Service                          | Stack Verified                                                                                                                | Current State                                                                                                                                                                |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts` (`@dukaaniq/contracts`) | TypeScript, Zod 4                                                                                                             | Active shared schemas: `api`, `auth`, `shop`, `inventory`, `pos`, `purchases`, `customers`.                                                                                  |
| `server/` (`@dukaaniq/server`)               | Node.js, Express 5, Mongoose 9, `jose`, `express-rate-limit`, `helmet`, `cors`, `zod`                                         | 8 API route groups mounted under `/api/v1/*`; **37 Mongoose models**; **21 test files**.                                                                                     |
| `client/` (`@dukaaniq/client`)               | React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router 8, TanStack Query 5, React Hook Form, Recharts 3, i18next (EN/HI) | 9 feature folders (`auth`, `onboarding`, `shops`, `inventory`, `pos`, `purchases`, `customers`); **11 test files**; 1,435 EN/HI translation keys at 100% parity.             |
| `ml-service/`                                | Python (3.13 recommended), FastAPI, Pydantic Settings, Pandas, NumPy, Scikit-learn                                            | **Phase 1 skeleton only:** `ml-service/app/main.py` exposes only `GET /health`. Description explicitly states: _"No ML models or prediction endpoints are implemented yet."_ |
| Infrastructure (`compose.yaml`)              | Docker Compose, `mongo:8.0` single-node replica set `rs0`                                                                     | Supports multi-document ACID transactions locally; no Redis, queue worker, object storage, or reverse-proxy config yet.                                                      |

### 1.2 Mounted Backend API Surface (`server/src/app.ts`)

| Base Path                         | Module      | Notes                                                                                                                                                                                                                                                          |
| :-------------------------------- | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/health`                  | `health`    | Basic server + MongoDB connection status.                                                                                                                                                                                                                      |
| `/api/v1/auth`                    | `auth`      | Register, login, refresh (httpOnly cookie), logout, password reset/verify flows (no live email/SMS delivery).                                                                                                                                                  |
| `/api/v1/shops`                   | `shops`     | `POST /`, `GET /`, `GET /:shopId`, `GET /:shopId/membership`, `PATCH /:shopId/onboarding`, plus 3 RBAC probe routes (`/permissions/reports`, `/permissions/staff-manage`, `/permissions/pos-sell`). **No `PATCH /:shopId` settings endpoint or staff routes.** |
| `/api/v1/shops/:shopId/inventory` | `inventory` | Categories, units, products, balances, adjustments, movements, low stock.                                                                                                                                                                                      |
| `/api/v1/shops/:shopId/pos`       | `pos`       | Search, barcode, preview, checkout (cash/UPI/card/credit/split), held bills, sales, receipts, returns/refunds, payments summary & CSV.                                                                                                                         |
| `/api/v1/shops/:shopId/suppliers` | `purchases` | Supplier CRUD, duplicate-phone warnings, supplier ledger.                                                                                                                                                                                                      |
| `/api/v1/shops/:shopId/purchases` | `purchases` | PO (`DRAFT → CONFIRMED`), GRN (PO & direct), purchase invoices, payments & advance allocation, purchase returns, procurement counters.                                                                                                                         |
| `/api/v1/shops/:shopId/customers` | `customers` | Profiles, shop credit policy, credit limits + audit events, receivables, manual Udhaar, opening Baaki/Jama, collections, advance reallocation, reversals, adjustments, ledger, statements/CSV, overview, aging, insights, reminders/WhatsApp drafts.           |

_Note:_ `ML_SERVICE_URL` is declared in `server/src/config/env.ts` (line 26), but **zero code in `server/src/` references or calls it**.

### 1.3 Verified Database Model Inventory (37 Models)

| Domain      | Count  | Models                                                                                                                                                                                                                                                |
| :---------- | :----: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`      |   2    | `AuthSession`, `PasswordResetToken`                                                                                                                                                                                                                   |
| `users`     |   1    | `User`                                                                                                                                                                                                                                                |
| `shops`     |   2    | `Shop`, `ShopMembership`                                                                                                                                                                                                                              |
| `inventory` |   5    | `Category`, `Unit`, `Product`, `InventoryBalance`, `StockMovement`                                                                                                                                                                                    |
| `pos`       |   7    | `Sale`, `Payment`, `Invoice`, `InvoiceCounter`, `HeldBill`, `Return`, `Refund`                                                                                                                                                                        |
| `purchases` |   9    | `Supplier`, `PurchaseOrder`, `GoodsReceipt`, `PurchaseInvoice`, `SupplierPayment`, `PurchaseReturn`, `SupplierLedgerEntry`, `AdvanceAllocationEvent`, `ProcurementCounter`                                                                            |
| `customers` |   11   | `Customer`, `CustomerCounter`, `ShopCreditPolicy`, `CustomerCreditLimitEvent`, `CustomerReceivable`, `CustomerPayment`, `CustomerAllocationEvent`, `CustomerPaymentReversalEvent`, `CustomerAdjustment`, `CustomerLedgerEntry`, `CustomerReminderLog` |
| **Total**   | **37** | **Missing:** `StaffInvitation`, `StaffShift` / `CashDrawerSession`, `AuditLog`, `Notification`, `BackgroundJob` / `OutboxEvent`, `Subscription`, `SubscriptionPlan`, `SubscriptionInvoice`, `BillingWebhookEvent`, `ForecastSnapshot`.                |

---

## 2. Existing Feature Inventory vs Placeholder Routes

Verified directly in `client/src/app/router.tsx` and `client/src/config/navigation.ts`:

| Surface / Route                                                            | Status            | Actual Component / Reality                                                             |
| :------------------------------------------------------------------------- | :---------------- | :------------------------------------------------------------------------------------- |
| `/welcome`, `/auth/*`, `/onboarding/*`                                     | **Implemented**   | Complete full-stack flows (live email/OTP delivery disabled).                          |
| `/app/:shopId/inventory/*`, `/staff/:shopId/inventory/*`                   | **Implemented**   | Full Mera Stock vertical slice (primary-product stock only; no `ProductBatch` ledger). |
| `/app/:shopId/pos`, `/held-bills`, `/sales/*`, `/returns` (and `/staff/*`) | **Implemented**   | Full Fatafat Bill + Phase 20E Credit/Split integration.                                |
| `/app/:shopId/purchases/*` (and `/staff/*`)                                | **Implemented**   | Full Kharidari vertical slice (no invoice PDF/photo upload; no object storage).        |
| `/app/:shopId/customers/*` (and `/staff/*`)                                | **Implemented**   | Full Customers & Khata vertical slice (manual reminders only).                         |
| `/app/:shopId/dashboard`                                                   | **Placeholder**   | Renders `FoundationShowcasePage` (Phase 14 showcase, not real KPIs).                   |
| `/staff/:shopId/dashboard`                                                 | **Placeholder**   | Renders `ModuleShellPage` stub.                                                        |
| `/app/:shopId/insights/*` (`Smart Andaza`)                                 | **Placeholder**   | Renders `ModuleShellPage` stub.                                                        |
| `/app/:shopId/staff/*` (`Meri Team`)                                       | **Placeholder**   | Renders `ModuleShellPage` stub.                                                        |
| `/app/:shopId/plan/*` (`Mera Plan`)                                        | **Placeholder**   | Renders `ModuleShellPage` stub.                                                        |
| `/app/:shopId/settings/*`                                                  | **Placeholder**   | Renders `ModuleShellPage` stub.                                                        |
| `/admin/*` (12 routes)                                                     | **Dev-only Stub** | Gated behind `import.meta.env.DEV`; no backend routes, no MFA, no `SUPER_ADMIN` role.  |

---

## 3. Missing Product Capabilities (Domain-by-Domain Audit)

### A. Staff Management (`Meri Team`)

- **Already exists:** `UserModel` (`name`, `email`, `phone`, `accountStatus`), `ShopMembershipModel` (`userId`, `shopId`, `role: SHOP_OWNER|MANAGER|CASHIER`, `status: ACTIVE|REVOKED`), `AuthSessionModel`, `staff.read` / `staff.manage` permissions, `SaleModel.cashierUserId`, Cashier-scoped sales/payments views.
- **Missing:**
  - Staff directory API & UI (`GET /staff`).
  - Staff onboarding / invitation workflow (invite by email/phone + secure token OR owner-created account; no live email/SMS yet so copyable invite link fallback is needed).
  - Role change & permission management (including guardrail: cannot demote/revoke the last active `SHOP_OWNER`).
  - Staff deactivation / revocation **with immediate active-session invalidation**.
  - Centralized shop-scoped append-only `AuditLog` (sensitive mutations across POS, Khata, Inventory, Staff).
  - Cashier accountability: per-cashier sales, returns, discounts, collections summary.
  - Shifts & cash drawer reconciliation (opening float, cash sales/collections/refunds, expected vs counted cash, variance notes).
  - Attendance tracking (optional — defer to Phase 21.5 or later if not needed immediately for counter-based kiranas).

### B. AI Demand Forecasting (`Smart Andaza`)

- **Already exists:** FastAPI skeleton (`GET /health`), `Product.minStockThresholdMilli` / `reorderQuantityMilli`, `StockMovement` append-only ledger (7 types), `Sale.items` with `qtyMilli`/`returnedQtyMilli`/`completedAt`, `GoodsReceipt.items` with `receivedDate` and optional `expiryDate`.
- **Missing:**
  - Any forecasting endpoint, feature pipeline, model training/evaluation pipeline, or authenticated Node ↔ FastAPI internal client.
  - Explicit stockout-day tracking (cannot distinguish _"0 demand"_ from _"0 stock available"_ without daily stock-availability snapshots).
  - Supplier lead-time field on `Supplier` or `Product` (required for accurate reorder point `leadTime × dailyDemand + safetyStock`).
  - Historical data density (production shops are new — see Section 5).
  - Rule-based statistical baseline (moving average, days-of-cover, reorder suggestions) to deliver immediate value before ML is viable.
  - Forecast confidence intervals, backtesting metrics, and plain-language explainability.
  - `ProductBatch` quantity ledger (currently only optional `batchNo`/`mfgDate`/`expiryDate` strings on `GoodsReceipt` lines, so exact remaining qty per expiry batch is unknown).

### C. Business Intelligence & Real Dashboard

- **Already exists:** Per-module summaries (`InventoryOverview`, `PaymentHistory` Phase 19D.3 summary cards, `KhataOverview` & `ReceivableAging`, `CustomerInsights`, CSV exports).
- **Missing:**
  - Real Shop Dashboard (`/app/:shopId/dashboard`) & Staff Dashboard (`/staff/:shopId/dashboard`).
  - **CRITICAL DATA GAP — COGS snapshot:** `SaleModel.items` (`saleLineSchema`) stores `unitPriceMinor`, `mrpMinor`, `taxableMinor`, and GST — **it does NOT store `unitCostMinor` (purchase cost at time of sale)**.
    - **Actual metrics computable today:** Revenue (net/gross), GST collected, payment method split, credit extended, collections, refunds, Khata adjustments, purchase spend, current stock valuation (`currentStock × Product.purchasePriceMinor`), slow/dead stock by last `SALE` timestamp, receivables aging.
    - **Estimated-only metrics until COGS snapshot is added:** Historical gross profit, gross margin %, and product profitability (would rely on mutable current `Product.purchasePriceMinor` or latest GRN `unitCostMinor`).
  - Inventory turnover ratio (requires average inventory value over period).
  - Cross-module cashflow view (inflows from POS + Khata collections vs outflows from POS cash refunds + supplier payments).
  - Purchase trends & supplier price variance trends.

### D. SaaS Subscription & Billing (`Mera Plan`)

- **Already exists:** `subscription.read` / `subscription.manage` permissions, `Shop.status` (`ACTIVE|SUSPENDED`), `/app/:shopId/plan/*` route stub, `/admin/subscriptions`, `/admin/plans`, `/admin/revenue` dev stubs.
- **Missing:**
  - `SubscriptionPlan`, `Subscription`, `SubscriptionInvoice`, and `BillingWebhookEvent` models.
  - Server-side feature entitlement middleware & plan-limit checks (e.g., max staff, max shops, max SKUs, AI/BI access).
  - Trial period lifecycle (`TRIALING → ACTIVE → PAST_DUE → GRACE → READ_ONLY/EXPIRED → CANCELLED`).
  - Payment gateway integration (Razorpay recommended for Indian INR/UPI Autopay/cards/mandates).
  - Cryptographic webhook signature verification (HMAC-SHA256 on raw request body!), event-ID idempotency, out-of-order event handling, and reconciliation job.
  - GST-compliant SaaS tax invoices for platform revenue (distinct from shop retail invoices).
  - Prorated plan upgrades/downgrades, grace-period UX, and **data-export safety guarantee** (lapsed shops must still be able to read/export their own data and pay to renew).
  - Real `Shop.status === 'SUSPENDED'` enforcement in `requireShopMembership.ts`.

### E. Notifications & Automation

- **Already exists:** `CustomerReminderLog` (append-only, `deliveryVerified: false`, manual WhatsApp draft URLs), `Inventory` low-stock query page, `GoodsReceipt` optional `expiryDate`, Header bell icon in `AppShell.tsx` (currently static, no dropdown or API).
- **Missing:**
  - In-app `Notification` model + bell dropdown + mark-read APIs.
  - Background job / scheduler infrastructure (currently **zero** cron, queue, worker, or outbox code).
  - Low-stock event triggers, GRN `expiryDate` horizon alerts (clearly scoped as _"received batch expiry hint — verify physical shelf stock"_), supplier payment due reminders, staff invite/role-change notices.
  - Unified delivery-attempt log with retry/backoff, dead-letter visibility, and provider adapter interfaces (WhatsApp Business API / SMS / Email — `emailDeliveryConfigured` and `phoneOtpConfigured` are currently `false`).
  - **Anti-duplication rule:** Keep `CustomerReminderLog` as the customer-facing manual reminder ledger and unify automated/in-app alerts inside one `Notification` + `OutboxJob` subsystem rather than creating separate alert tables per module.

---

## 4. Technical Debt & Cross-Cutting Architectural Risks

| Area                                           | Verified Finding / Risk                                                                                                                                                                                                                 |     Severity      | Remediation Timing                                                                          |
| :--------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------: | :------------------------------------------------------------------------------------------ |
| **Tenant suspension gap**                      | `requireShopMembership.ts` (lines 28–31) verifies `!shop` and active membership, **but never checks `shop.status === 'SUSPENDED'`**.                                                                                                    |      **P1**       | Phase 21A (before multi-user/SaaS rollout)                                                  |
| **No `unitCostMinor` on `SaleLine`**           | `sale.model.ts` omits purchase cost at sale time; true historical gross profit cannot be computed.                                                                                                                                      |  **P1 (for BI)**  | Phase 22A (additive nullable field on future sales; label pre-migration sales as Estimated) |
| **No centralized `AuditLog`**                  | Financial models are immutable, and `CustomerCreditLimitEvent` exists, but no cross-module audit trail exists for staff role changes, logins, revocations, exports, or shop settings changes.                                           |      **P2**       | Phase 21A                                                                                   |
| **In-memory rate limiting**                    | `rateLimit.ts` uses `express-rate-limit`'s default memory store (not shared across multiple Node instances); repeated reloads during Phase 20F browser audit triggered `429` on `/auth/refresh`.                                        |      **P2**       | Phase 21/26 (separate refresh vs login limiter; Redis store before horizontal scaling)      |
| **No structured logging / observability**      | Server uses raw `console.info`/`console.warn`/`console.error` (`server.ts`, `errorHandler.ts`). No JSON logs, error-tracking hook, latency metrics, or alerting.                                                                        |      **P2**       | Phase 22–26                                                                                 |
| **No background worker / outbox**              | No scheduler or durable job queue exists; reminders, expiry scans, webhook retries, and ML sync cannot run safely.                                                                                                                      |      **P2**       | Phase 23 (Mongo-backed leased job queue before introducing Redis)                           |
| **Cross-module helper coupling**               | `customers/customerReminderLog.model.ts` imports `findBulkWriteViolation` from `../purchases/immutability.ts`.                                                                                                                          |      **P3**       | Opportunistic move to `server/src/shared/`                                                  |
| **Missing `shopId` in Phase 18 invalidations** | Phase 18 `GoodsReceiptPage`, `PurchaseReturnsPage`, and `SupplierPaymentsPage` invalidate `['inventory']` and `['purchases']` without `shopId` (safe over-invalidation only).                                                           |      **P3**       | Phase 22/26 cleanup                                                                         |
| **Prettier drift**                             | `server/src/modules/customers/customers-aging.service.ts` lines `489–508` & `1087` have 2-space indentation drift (flagged by global `format:check`).                                                                                   |      **P3**       | Separate formatting PR                                                                      |
| **Frontend bundle size**                       | Single JS chunk ~1.74 MB (Vite >500 kB warning) — no route-level `React.lazy` code splitting yet.                                                                                                                                       |      **P3**       | Phase 22/26 performance pass                                                                |
| **Dev-only UI polish**                         | `/auth/register` mentions Phase 15, `/dashboard` mentions Phase 14, raw enums in sidebar/onboarding/ledger, `"Walk-in Customer"` untranslated in Hindi POS, `GST Mode` select truncated slightly at `1366×768`.                         |      **P3**       | Phase 21/22                                                                                 |
| **No backups / DR runbook**                    | Only a local Docker volume (`dukaaniq_mongo_data`) exists. Production needs automated point-in-time MongoDB backups, tested restore drills, and documented retention policies.                                                          | **P1 (pre-prod)** | Phase 26 (before public launch)                                                             |
| **Session revocation on role/staff change**    | Verify `AuthSession` revocation immediately invalidates refresh cookies AND short-lived access tokens (`ACCESS_TOKEN_TTL_SECONDS=900`) check live membership on every protected request (already enforced by `requireShopMembership`!). | **Good baseline** | Strengthen in Phase 21B by revoking `AuthSession` docs on deactivation                      |
| **File/object storage missing**                | Supplier invoice uploads and product images (`Product.imageUrl`) have no S3/R2/GCS integration.                                                                                                                                         |      **P3**       | Defer until needed                                                                          |
| **API versioning**                             | Consistently `/api/v1/*` across all routes — good baseline.                                                                                                                                                                             |   **Low risk**    | Maintain                                                                                    |

---

## 5. Data Readiness Assessment for ML (`Smart Andaza`)

**Verdict: NOT ready for ML model training today.** Do **not** train ML models on synthetic data and present them to kirana owners as AI forecasts.

| Data Input                        |             Present in Schema?             | Quality / Completeness                                                              | Blocker for ML?                                                   |
| :-------------------------------- | :----------------------------------------: | :---------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| Daily SKU sale quantities         | Yes (`Sale.items.qtyMilli`, `completedAt`) | Clean integer milli-units; returns tracked via `returnedQtyMilli`                   | Needs **≥60–90 real active selling days** per SKU/shop            |
| Stock-level / stockout intervals  |      Partial (`StockMovement` deltas)      | Can reconstruct balance transitions, **not** fast daily OOS flags                   | Needs daily end-of-day stock snapshot job to mask zero-stock days |
| Purchase / supplier cost history  |  Yes (`GoodsReceipt`, `PurchaseInvoice`)   | Clean `unitCostMinor` snapshots                                                     | Missing **supplier lead time (days)**                             |
| COGS / margin per sale            |                   **No**                   | `SaleLine` lacks `unitCostMinor` snapshot                                           | Required for profit-weighted ABC/reorder ranking                  |
| Product batch / expiry quantities |                   **No**                   | Optional `batchNo`/`expiryDate` strings on GRN only; no `ProductBatch` stock ledger | Prevents exact expiry-risk quantity forecasting                   |
| External seasonality / festivals  |                   **No**                   | Indian festival calendar (Diwali, Holi, Navratri, local holidays) not ingested      | Needed for seasonal models                                        |
| Real training dataset size        |          **Zero production data**          | Development/test databases only                                                     | Hard blocker for genuine ML validation/backtesting                |

**Recommended ML Gate Strategy:**

1. **First (Phase 25A):** Ship a transparent, deterministic **statistical reorder engine** (7/14/30-day weighted moving average, net of returns, masked for OOS days once daily snapshots run, days-of-cover, suggested PO qty) — clearly labeled _"Based on recent sales"_ (never misleadingly marketed as deep AI).
2. **Second (Phase 25B):** Activate `ml-service/` `scikit-learn` / `statsmodels` forecasting **only per shop/SKU that clears measurable readiness gates**: ≥60 active days, ≥20 non-zero sale days, <30% missing/stockout days, and holdout **WMAPE/MAE strictly beating** the seasonal-naive & moving-average baseline. Enforce private authenticated Node ↔ FastAPI communication; `ml-service/` never connects directly to MongoDB writes.

---

## 6. Module Prioritization Matrix

| Module                                               |  Customer Value   |    Business Impact     | Tech Complexity |                      Dependency Readiness                      |      Data Readiness      |           Security Risk           | Effort |     Priority      |
| :--------------------------------------------------- | :---------------: | :--------------------: | :-------------: | :------------------------------------------------------------: | :----------------------: | :-------------------------------: | :----: | :---------------: |
| **Meri Team (Staff, Invites, Audit Log & Shifts)**   |       High        |          High          |     Low–Med     |                         **Ready now**                          |        **Ready**         |          Med (auth/RBAC)          |   M    | **#1 (Phase 21)** |
| **Shop Settings, COGS Snapshot & Real BI Dashboard** |       High        |          High          |       Med       |                     Needs COGS hook early                      | Partial (actual vs est.) |                Low                |  M–L   | **#2 (Phase 22)** |
| **Notifications, Expiry Hints & Job Runner**         |     Med–High      |        Med–High        |       Med       |                     Needs Staff + Settings                     |      Ready (in-app)      |        Med (webhooks/PII)         |   M    | **#3 (Phase 23)** |
| **Mera Plan (SaaS Billing, Entitlements, Razorpay)** | Low (direct user) | **Critical (revenue)** |      High       |   Needs `SUSPENDED` guard, AuditLog, Job runner, value prop    |           N/A            | **Critical (financial/webhooks)** |   L    | **#4 (Phase 24)** |
| **Smart Andaza (Statistical Baseline → Gated ML)**   |   High (later)    | High (differentiator)  |      High       | Needs COGS, daily stock snapshots, lead time, **real history** |   **Not ready for ML**   |      Low–Med (internal auth)      |   L    | **#5 (Phase 25)** |
| **Production Hardening, DR & Super Admin**           |     Indirect      | Critical (pre-launch)  |    Med–High     |                       Spans Phases 21–24                       |           N/A            |      **Critical (MFA/ops)**       |  M–L   | **#6 (Phase 26)** |

---

## 7. Proposed Phase 21+ Roadmap

| Phase  | Module                                            | Objective & Business Problem                                                                                      | Key Backend / DB / Contract / RBAC Work                                                                                                                                                                                                                                                                      | Key Frontend Work                                                                                                                                                                                                 | Verification & Key Risks                                                                                                                                                        |
| :----- | :------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **21** | **Meri Team** (Staff, Audit Log & Cashier Shifts) | Let owners actually invite, manage, revoke staff, audit actions, and reconcile cash drawers.                      | `StaffInvitation`, `AuditLog`, optional `CashDrawerShift`; `staff.*` routes; `shop.status === 'SUSPENDED'` check in `requireShopMembership`; revoke `AuthSession` on deactivation; owner-protection rules; `staff.read`/`staff.manage`.                                                                      | `/app/:shopId/staff/*` directory, invite modal/link, role/status edit, activity log, cashier summary, shift open/close; real `/staff/:shopId/dashboard` shell.                                                    | Replica-set RBAC & last-owner tests, cross-shop isolation, session revocation test, EN/HI + mobile `360px` check. **Risk:** privilege escalation & stale sessions.              |
| **22** | **Settings, COGS & Real BI**                      | Replace placeholder dashboard/settings; give owners truthful revenue, cashflow, dead stock, and margin insights.  | Additive nullable `unitCostSnapshotMinor` on `SaleLine` (+ fallback clearly flagged as Estimated); `PATCH /shops/:shopId`; `/reports/*` aggregation endpoints (`reports.read`); CSV exports; daily stock-availability snapshot hook.                                                                         | Real `/app/:shopId/dashboard` & `/staff/:shopId/dashboard`, `/app/:shopId/settings/*`, `/app/:shopId/insights/analytics` (revenue, margin actual vs est., turnover, dead stock, purchase trends, Khata exposure). | Exact paise reconciliation vs POS/Khata/Purchase ledgers; test pre- vs post-COGS labeling. **Risk:** slow aggregations (add compound indexes / date bounds).                    |
| **23** | **Notifications & Automation**                    | Replace static bell icon & manual-only scanning with unified alerts and a durable Mongo-backed job runner.        | `Notification`, `OutboxJob` (lease-locked, idempotent, retry/backoff); low-stock, GRN `expiryDate` hint, supplier due, overdue digest jobs; adapter interfaces for WhatsApp Business / Email / SMS (no fake delivery verification).                                                                          | Working header bell dropdown, `/app/:shopId/notifications` inbox, shop alert preferences in Settings; honest `"Expiry hint from GRN"` wording.                                                                    | Job idempotency, crash/lease recovery, duplicate-alert suppression, tenant scoping. **Risk:** alert fatigue & accidental unverified messaging claims.                           |
| **24** | **Mera Plan** (SaaS Billing & Entitlements)       | Enable sustainable SaaS monetization with strict financial security and zero data lock-in.                        | `SubscriptionPlan`, `Subscription`, `SubscriptionInvoice`, `BillingWebhookEvent`; Razorpay adapter; raw-body HMAC-SHA256 webhook verification; idempotent event ledger; server-side entitlement middleware; grace + read-only export mode (`subscription.read`/`subscription.manage`).                       | `/app/:shopId/plan/*` pricing, trial status, upgrade/downgrade, invoices, grace banner, billing contact.                                                                                                          | Duplicate/out-of-order/forged webhook tests, concurrency tests, lapse read-only export test, GST invoice math tests. **Risk:** payment/webhook bugs & locking paying shops out. |
| **25** | **Smart Andaza** (Forecasting & Reorder)          | Deliver trustworthy reorder recommendations — statistical baseline first, ML only when data passes quality gates. | `Supplier`/`Product` lead-time fields; **25A:** deterministic reorder API (Node); **25B:** `ForecastSnapshot`, authenticated private Node ↔ FastAPI endpoints, stockout-aware masking, backtest harness (`WMAPE`/`MAE` vs naive).                                                                            | `/app/:shopId/insights/*` demand outlook, reorder suggestions → one-click Draft PO (`purchases.manage`), confidence & `"Why this suggestion"` explainability.                                                     | Backtesting tests proving ML beats naive baseline; auth boundary test ensuring ML cannot touch MongoDB. **Risk:** poor forecasts on sparse/noisy kirana data.                   |
| **26** | **Hardening, Observability & Super Admin**        | Prepare for multi-tenant production launch and operational reliability.                                           | Structured JSON logging (`pino`), metrics/tracing, Redis-backed rate limiting, separate refresh limiter, automated MongoDB backups + restore drill, retention policy, real `SUPER_ADMIN` role + MFA + `/api/v1/admin/*`, route code-splitting (`React.lazy`), clean up Phase 18 query keys & Prettier drift. | Production `/admin/*` behind MFA, operational dashboards, polish Phase 14/15 copy & `1366×768` POS select truncation.                                                                                             | Load test, backup/restore dry-run, security/tenant-isolation pen test, Lighthouse/bundle audit.                                                                                 |

---

## 8. Detailed Phase 21 Scope (`Meri Team`)

### 8.1 Checkpoints

- **Phase 21A — Contracts, Models, Security Guards & Audit Foundation**
  - Add `packages/contracts/src/staff.ts` (Zod 4 DTOs/schemas for staff list, invite, accept, update role, revoke, audit log query, cashier summary, shift open/close).
  - Add `StaffInvitationModel` (hashed token, `shopId`, `email`/`phone`, `role: MANAGER|CASHIER`, `status: PENDING|ACCEPTED|REVOKED|EXPIRED`, `expiresAt`, unique partial index on pending invite per shop+email).
  - Add append-only `AuditLogModel` (`shopId`, `actorUserId`, `action`, `targetType`, `targetId`, `metadata`, `requestId`, `createdAt`; reuse shared immutability helper moved to `server/src/shared/immutability.ts`).
  - Optional (21D): `CashDrawerShiftModel` (`shopId`, `cashierUserId`, `status: OPEN|CLOSED`, opening/expected/counted/variance integer paise, timestamps).
  - **Fix `requireShopMembership.ts`:** enforce `shop.status !== 'SUSPENDED'` (returning `403 SHOP_SUSPENDED` for non-read/billing routes when suspension arrives).

- **Phase 21B — Backend APIs & Strict RBAC**
  - `GET /api/v1/shops/:shopId/staff` (`staff.read`) — active & revoked members with safe user projection (never `passwordHash`).
  - `POST /api/v1/shops/:shopId/staff/invitations` (`staff.manage`) — create time-limited invitation (returns one-time token/link for manual sharing while email/SMS delivery is unconfigured).
  - `POST /api/v1/auth/invitations/accept` (authenticated) — accept token atomically in strict transaction, create/reactivate `ShopMembership`, mark invitation `ACCEPTED`.
  - `PATCH /api/v1/shops/:shopId/staff/:membershipId/role` (`staff.manage`) — owner-only for granting/revoking `SHOP_OWNER`; cannot leave shop with 0 active `SHOP_OWNER`.
  - `POST /api/v1/shops/:shopId/staff/:membershipId/revoke` (`staff.manage`) — sets `status: REVOKED`, revokes active `AuthSession` records for that user (or scoped refresh flag), writes `AuditLog`, blocks revoking last active `SHOP_OWNER`.
  - `GET /api/v1/shops/:shopId/staff/audit-logs` (`staff.manage`) — paginated, filterable append-only activity log.
  - `GET /api/v1/shops/:shopId/staff/:userId/summary` (`staff.read`) — date-bounded cashier sales/returns/discounts/collections read directly from existing `Sale`, `Return`, and `CustomerPayment` collections.
  - `POST/GET /api/v1/shops/:shopId/staff/shifts/*` (`21D`) — open/close shift, server-computed expected cash drawer balance in integer paise.

- **Phase 21C — Frontend (`Meri Team`)**
  - Replace `/app/:shopId/staff/*` placeholder with:
    - Team Directory (role/status badges, search, revoke/role dialogs).
    - Invite Staff modal (role picker, copyable invite link + clear note that automated email/SMS isn't active yet).
    - Invite Acceptance route (`/invite/:token`).
    - Cashier Accountability tab (sales, returns, discounts, cash/UPI collections per cashier).
    - Activity Audit Log tab (action filter, actor, timestamp in IST).
    - Shift / Cash Drawer reconciliation screen (if 21D included in Phase 21).
  - Full EN/HI translation parity, light/dark themes, mobile-responsive (`360px` through `1440px`), `shopId`-scoped TanStack Query keys.

### 8.2 Phase 21 Test Strategy & Acceptance Criteria

- **Backend (replica-set integration):**
  - Manager (`staff.read` only) receives `403` on invite, role change, revoke, and audit-log endpoints; Cashier receives `403` on all `staff.*` endpoints.
  - Cross-shop isolation: owner of Shop A cannot read/modify Shop B members or accept mismatched invites.
  - Cannot revoke or demote the **last active `SHOP_OWNER`**.
  - Expired/revoked/reused invite tokens rejected; concurrent accept yields exactly one membership.
  - Revoked member immediately loses access on next API call and refresh.
  - `AuditLog` rejects updates/deletes/bulk mutations.
  - Cashier summary matches `Sale`/`Return`/`CustomerPayment` sums in exact integer paise.
- **Frontend (RTL + live browser):**
  - Owner creates invite, accepts in second synthetic user account, logs in as Cashier/Manager, verifies scoped nav & POS, revokes member, verifies immediate access denial.
  - EN/HI parity verified; zero horizontal overflow across `360×800`, `390×844`, `768×1024`, `1366×768`, `1440×900`; Light & Dark themes readable.
- **Quality gates:** `typecheck`, `lint`, `format:check` (scoped + repo), `build`, server & client test suites, `git diff --check`.

---

## 9. Module Dependency Map

```mermaid
flowchart TD
    P15_20["Phases 15–20 (Completed: Auth, RBAC, Inventory, POS, Purchases, Khata)"]
    P21["Phase 21: Meri Team (Staff, Invites, AuditLog, Shifts)"]
    P22["Phase 22: Shop Settings, COGS Snapshot & Real BI Dashboard"]
    P23["Phase 23: Notifications, Expiry Hints & Mongo Job Runner"]
    P24["Phase 24: Mera Plan (Subscriptions, Entitlements, Razorpay)"]
    P25A["Phase 25A: Statistical Reorder Baseline (Rule-Based)"]
    P25B["Phase 25B: Smart Andaza ML Forecasting (Data-Gated)"]
    P26["Phase 26: Hardening, Observability, DR & MFA Super Admin"]

    P15_20 --> P21
    P21 --> P22
    P21 --> P23
    P21 --> P24
    P22 --> P24
    P22 --> P25A
    P23 --> P24
    P23 --> P25A
    P25A --> P25B
    P21 --> P26
    P22 --> P26
    P23 --> P26
    P24 --> P26
```

---

## 10. Decisions Requested Before Starting Phase 21 Implementation

1. **Approve Phase 21 (`Meri Team`)** as the next implementation module.
2. **Invite delivery mode (no live email/SMS yet):** Confirm copyable one-time invite link generated by Owner/Manager (with optional direct password creation disabled or explicitly opt-in).
3. **Shift / Cash Drawer Reconciliation (`21D`):** Include as the final checkpoint of Phase 21, or defer to Phase 22?
4. **COGS snapshot (`unitCostSnapshotMinor` on `SaleLine`):** Keep in Phase 22A, or pull just the 1-field additive write into Phase 21A so every new sale starts recording real cost immediately? _(Recommended: pull the 1-field additive write forward only if approved, to stop accumulating cost-less sales history.)_
5. **Suspension guard (`shop.status === 'SUSPENDED'`):** Confirm blocking suspended shops in `requireShopMembership.ts` while allowing read/export/billing routes once Phase 24 arrives.
