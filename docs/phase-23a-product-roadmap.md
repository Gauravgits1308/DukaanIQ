# DukaanIQ — Phase 23+ Product & Engineering Roadmap

**Date:** 2026-12-31 | **Based On:** [phase-23a-product-gap-audit.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-23a-product-gap-audit.md) & [phase-23a-prioritized-gap-register.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-23a-prioritized-gap-register.md)

> Phases are intentionally scoped small, strictly dependency-ordered, and grounded in real kirana business value. Nothing in this roadmap is implemented yet.

---

## Roadmap Overview

```mermaid
flowchart LR
  P23["Phase 23: Core Kirana Ops & Polish"] --> P24["Phase 24: Smart Andaza & GST Exports"]
  P24 --> P25["Phase 25: Production Ops & Email Delivery"]
  P25 --> P26["Phase 26: SaaS Billing & Super Admin"]
  P26 --> P27["Phase 27: Storage, OCR & Real ML Forecasting"]
```

| Category                        | Phase                                                               | Priority |
| :------------------------------ | :------------------------------------------------------------------ | :------- |
| **Core product completion**     | Phase 23 — Daily Kirana Ops, Invoice Snapshots & UX Polish          | P1 / P2  |
| **Core analytics & compliance** | Phase 24 — Smart Andaza (Rule-Based), GSTR Exports & Bulk Import    | P1       |
| **Production readiness**        | Phase 25 — CI/CD, Docker, Logging, Backups & Email Delivery         | P0       |
| **Monetization & platform**     | Phase 26 — Subscriptions (Razorpay) & Super Admin Console           | P1       |
| **Advanced & AI/ML**            | Phase 27 — Object Storage, PWA Offline Drafts & Real ML Forecasting | P2 / P3  |

_(Note: **Phase 25** can be pulled ahead of **Phase 24** if real pilot shop deployment starts before GSTR/Insights.)_

---

## Phase 23 — Daily Kirana Ops, Invoice Snapshots, Audit Viewer & Polish

- **Business objective:** Close daily counter-operation gaps so an Indian kirana owner can run opening-to-closing operations smoothly without paper fallbacks.
- **User problems solved:**
  - Settings invoice preferences don't affect newly issued bills (`GAP-04`).
  - No closing cash-drawer reconciliation or daily expense log (`GAP-05`).
  - No audited same-day bill void (`GAP-09`).
  - Owners cannot view security/settings `AuditLog` (`GAP-11`).
  - Minor Hindi/mobile polish issues & standalone overdue count cap (`GAP-14`, `GAP-16`).
- **Scope:**
  - **23B:** Additive optional presentation snapshot fields on `Invoice.shopSnapshot` (`showGstinOnInvoice`, `showPhoneOnInvoice`, `invoiceFooter`, `invoiceDisplayName`) for **new invoices only** (zero backfill).
  - **23C:** Owner/Manager audited same-day `voidSale` transaction (reversing stock, payments/receivables safely; rejecting returned or cross-FY sales).
  - **23D:** Day-Close / Shift Cash Reconciliation + lightweight Shop Expenses (append-only integer paise, IST day boundaries).
  - **23E:** Owner-only `GET /shops/:shopId/audit-logs` + UI tab under Meri Team; fix `getPurchasesOverview` overdue count cap; fix Phase 22F polish items & `customers-aging.service.ts` Prettier; complete seeded live browser verification across Owner, Manager, and Cashier (`GAP-13`).
- **Explicit exclusions:** No offline billing queue, no GSTR exports, no Razorpay, no ML models, no FIFO/LIFO/WAC.
- **Dependencies:** Phase 22 (`193dfaa`).
- **Shared contracts & DB:** Additive `invoiceDtoSchema.shopSnapshot` fields, `ShiftRecord` / `CashExpense` models & Zod schemas, `auditLogListResponseSchema`.
- **Testing & acceptance criteria:** Historical pre-23B invoices unchanged; void rollback atomicity verified; closing cash variance reconciles exactly in paise; Cashier denied on audit logs & expenses; seeded browser check covers 5 viewports × Light/Dark × EN/HI; all gates exit `0`.
- **Risks:** Reversing split credit/return sales on `voidSale` requires strict pre-checks (mitigation: block void once any `Return` exists).

---

## Phase 24 — Smart Andaza (Rule-Based Insights), GST Exports & Bulk Import

- **Business objective:** Replace the `/app/:shopId/insights/*` placeholder with actionable deterministic retail intelligence, CA-ready GST exports, and fast catalogue onboarding.
- **User problems solved:**
  - No SKU margin, dead-stock, or replenishment velocity reporting (`GAP-06`).
  - Slow manual entry for 500–2,000 SKUs (`GAP-07`).
  - No GSTR-1/HSN summary export (`GAP-08`).
- **Scope:**
  - Rule-based Smart Andaza endpoints & `/insights/*` pages: top/bottom margin SKUs (strictly respecting Phase 22C unknown-cost exclusions), slow-moving/dead stock (30/60/90 days), 7/30-day sales velocity + reorder suggestions + one-click Draft PO shortcut, peak billing hours.
  - Read-only GSTR-1 / HSN summary aggregation (`B2B`, `B2C`, `HSN`, tax-slab breakdown) + formula-safe CSV/JSON export.
  - Chunked transactional CSV/Excel product import with dry-run validation preview + printable barcode label view.
- **Explicit exclusions:** No ML predictions in `ml-service/`; no automated GST portal e-filing/IRP integration; no distributor bill OCR.
- **Dependencies:** Phase 22C COGS snapshots; Phase 23 recommended.
- **Shared contracts & DB:** `insights.ts` and `gstExport.ts` Zod schemas; existing `SaleModel` / `ReturnModel` indexes reused (verify explain plans before adding any index).
- **Testing & acceptance criteria:** Unknown-cost SKUs excluded from margin rankings; GSTR-1 totals reconcile to Phase 22C tax totals down to exact paise; CSV import handles partial validation errors cleanly without orphan records; Cashier strictly denied (`403`).
- **Risks:** Large imports (2,000+ rows) must be chunked with strict row/size limits and idempotency keys.

---

## Phase 25 — Production Readiness, CI/CD, Observability & Email Delivery

- **Business objective:** Make DukaanIQ deployable, observable, recoverable, and secure for real paying Indian kirana stores.
- **User problems solved:** `GAP-01`, `GAP-02`, `GAP-03`.
- **Scope:**
  - GitHub Actions CI (`typecheck`, `lint`, `format:check`, `test` server+client, `build`, `npm audit`).
  - Multi-stage production `Dockerfile`s (`server`, `client` nginx, `ml-service`) + deployment compose/config.
  - Structured Pino JSON logging with sensitive-field redaction + optional Sentry error-tracking hook.
  - Redis-backed rate-limit store adapter (keeping in-memory fallback for single-node/dev).
  - Transactional email adapter (`emailDeliveryConfigured = true` when configured) for verification, password reset, and staff invitations.
  - Documented automated MongoDB replica-set backup/restore drill & versioned migration script runner.
- **Explicit exclusions:** No SMS/WhatsApp BSP automation, no Google OAuth, no Razorpay yet.
- **Dependencies:** Target hosting & email provider decision.
- **Testing & acceptance criteria:** Successful restore drill from backup on staging replica set; CI green on clean runner; forgot-password & email verification end-to-end verified with sandbox email sink; rate limiter verified across >1 worker/Redis; zero leaked secrets.
- **Risks:** Single-node MongoDB replica set must not be used in production without managed Atlas/multi-member RS.

---

## Phase 26 — SaaS Monetization (Razorpay) & Super Admin Console

- **Business objective:** Replace `/app/:shopId/plan/*` and `/admin/*` placeholders to enable paid SaaS plans, trials, and platform operations.
- **User problems solved:** `GAP-10`.
- **Scope:**
  - Plan catalog, trial lifecycle, Razorpay subscription checkout + signature-verified idempotent webhooks, read-only billing/export exemptions for suspended shops (finalizing Phase 21A's deferred design).
  - Dedicated `SUPER_ADMIN` role & `/admin/*` console (shops, users, subscriptions, suspension/reactivation with audit trail, system health).
- **Explicit exclusions:** Never mix SaaS subscription payments with in-store POS tender payments.
- **Dependencies:** Phase 25 (production ops, email, CI).
- **Testing & acceptance criteria:** Webhook replay & tampered-signature rejection tests; suspended-shop exemptions limited strictly to billing/reactivation/data export; non-admin strictly blocked (`403`) on `/admin/*`.
- **Risks:** Billing state machine race conditions; mitigate with strict state transitions + idempotent webhook event ledger.

---

## Phase 27 — Storage, Offline Resilience, External Channels & Real ML Forecasting

- **Business objective:** Introduce high-leverage differentiators **only after** real pilot stores generate sufficient operational feedback and historical data.
- **Scope (selectable sub-phases):**
  - **27A — Object Storage & Purchase Bill OCR:** S3/R2 signed uploads for supplier invoice PDFs/photos (`GAP-12`) + optional OCR draft-entry assistant.
  - **27B — PWA Shell & Offline Draft-Bill Queue:** Read-only offline catalogue caching + draft offline bills that sync and receive authoritative FY invoice numbers strictly on server reconnect (`GAP-15`).
  - **27C — Real ML Demand Forecasting (`ml-service/`):** FastAPI forecasting endpoints trained **exclusively** on real pilot shop history (**≥ 90–180 days** per active SKU; ≥ 12 months for festival seasonality), benchmarked against the Phase 24 moving-average baseline before rolling out (`GAP-18`).
  - **27D — External Integrations (Optional):** WhatsApp Business API (automated opt-in reminders), phone OTP, Google OAuth, verified dynamic UPI QR auto-reconciliation, and `ProductBatch` shelf-stock FEFO ledger if customer demand justifies complexity (`GAP-17`, `GAP-19`).
- **Acceptance criteria:** Every ML forecast reports backtest MAE/MAPE vs naive baseline and confidence bands; zero fabricated predictions; offline sync never creates duplicate invoices or negative stock.
