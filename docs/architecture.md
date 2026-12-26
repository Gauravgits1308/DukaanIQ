# DukaanIQ Architecture (Phase 1 Foundation)

This document summarizes the initial architectural decisions from `DukaanIQ_Product_Architecture_Blueprint_v1.pdf` and explains why this Phase 1 structure is designed to grow safely into a multi-tenant SaaS platform.

## 1. High-Level Topology

```text
Browser (React + TS + Tailwind)
        │  HTTPS / REST (/api/v1/*)
        ▼
Node.js + Express + TS API (Modular Monolith)
   │                    │
   ▼                    ▼  (future internal HTTP, service-authenticated)
MongoDB (Mongoose)   Python + FastAPI ML Service
(System of Record)   (Forecasting & Recommendations Only)
```

- **System of record:** MongoDB + Express remain the sole authority for shops, memberships, products, stock movements, sales, and subscriptions.
- **ML isolation:** The Python service never connects directly to MongoDB to mutate business records; it only returns predictions/recommendations to the backend.

## 2. Why a Modular Monolith + Separate ML Service?

| Decision                                                  | Trade-off                                                                        | Why it fits DukaanIQ                                                                                                                            |
| --------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Modular monolith (`server/`)** instead of microservices | Shares a single deployment unit and runtime memory pool                          | Eliminates distributed transactions, network hops, and DevOps overhead while keeping clean module boundaries (`modules/<domain>`)               |
| **Separate `ml-service/` (Python + FastAPI)**             | Adds a second language/runtime and HTTP contract                                 | Uses the strongest ML ecosystem (`pandas`, `numpy`, `scikit-learn`) and allows independent CPU/memory scaling later                             |
| **npm workspaces (`packages/*`, `client`, `server`)**     | Slightly slower first install than pnpm in very large repos                      | Built into npm with zero extra tooling; keeps one lockfile, shared `@dukaaniq/contracts` schemas, shared lint/format rules, and easy onboarding |
| **Mongoose over native MongoDB driver**                   | Minor abstraction overhead                                                       | Strong schema definition, validation hooks, and clear TypeScript models; do not mix Mongoose and raw driver casually                            |
| **Vite dev proxy (`/api` → `localhost:4000`)**            | Only active in local dev (production uses reverse proxy / explicit CORS origins) | Avoids CORS friction locally and mirrors a clean same-origin `/api` production topology                                                         |

## 3. Multi-Tenant & RBAC Readiness (Planned — Not Yet Implemented)

When Phase 2 begins, DukaanIQ will use:

- **Shared database, shared collections, mandatory `shopId`** on every shop-owned document.
- **Global `users` + `shopMemberships` (`userId`, `shopId`, `roleId`, `status`)** so one user can belong to multiple shops without hard-coding a 1:1 link.
- **Server-side authorization pipeline:** authenticate → resolve shop context → verify active membership → check RBAC permission → check subscription entitlement → execute tenant-scoped repository query → record audit log.
- **Backend module convention:** each future module inside `server/src/modules/<name>/` will separate routes, controller, validation schema, service, repository, and tests.

Planned backend modules (not created as empty stubs in Phase 1):

`auth`, `users`, `shops`, `memberships`, `roles`, `products`, `categories`, `inventory`, `suppliers`, `purchases`, `sales`, `reports`, `forecasting`, `subscriptions`, `payments`, `staff`, `notifications`, `audit`.

## 4. Product Foundations Included in Phase 1

- **Currency & Indian number formatting (`client/src/lib/format.ts`):** Uses `Intl.NumberFormat('en-IN')` / `'hi-IN'` and converts **integer minor units (paise)** to rupees to avoid floating-point rounding bugs (e.g., `0.1 + 0.2 !== 0.3`).
- **Internationalization (`client/src/i18n/index.ts`):** Lightweight typed English (`en`) and Hindi (`hi`) dictionary scaffold with zero extra dependencies. Can migrate cleanly to `i18next` when pluralization, namespaces, and lazy-loaded locale bundles are needed.
- **Theming (`client/src/theme/ThemeProvider.tsx`):** Light, dark, and system themes using Tailwind v4 CSS variables anchored to the official DukaanIQ brand palette (`#145A43`, `#E6A23C`, `#F8F6EF`, `#202923`).
- **MongoDB helper (`server/src/infrastructure/database/mongoose.ts`):** Real connection/disconnect/status helper that is optional in Phase 1 when `MONGODB_URI` is unset. `/api/v1/health` reports the real connection state honestly (`not_configured`, `disconnected`, `connecting`, `connected`, or `disconnecting`).

## 5. Security Baseline Rules

- Never commit `.env` files or hard-code secrets.
- Validate environment variables at startup (`zod` v4 in `server/src/config/env.ts`), requiring `MONGODB_URI` and explicit non-wildcard `CLIENT_ORIGIN` in production, and never logging raw secret values.
- Validate shared HTTP response and error contracts on both server and client via `@dukaaniq/contracts`.
- Gracefully stop accepting HTTP connections on `SIGINT`/`SIGTERM`, let in-flight requests finish, close MongoDB afterward, and force exit after `SHUTDOWN_TIMEOUT_MS` if stuck.
- Attach `X-Request-Id` to every response and include it in error payloads for tracing.
- Apply `helmet` security headers and explicit CORS allow-lists (`CLIENT_ORIGIN`, never `*` with credentials).
- Return safe, structured error JSON (`{ error: { code, message, requestId, details } }`) without leaking stack traces in production.
