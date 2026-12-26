# Phase 1 — Project Foundation Checklist

## In Scope (Implemented)

- [x] Preserve existing root assets (`DukaanIQ_Product_Architecture_Blueprint_v1.pdf`, `Product_Logo.png`)
- [x] Root npm workspace configuration (`packages/*`, `client`, `server`) + root scripts
- [x] Shared `@dukaaniq/contracts` package using Zod 4 schemas and inferred TypeScript types
- [x] Patched Mongoose 9 (`mongodb` 7.9.x) and Zod 4 (`0` npm audit advisories)
- [x] Consistent linting and formatting (`.editorconfig`, `.prettierrc.json`, `eslint.config.mjs`, `ml-service/pyproject.toml`)
- [x] Root and service-level `.gitignore` and `.env.example` templates
- [x] Express + TypeScript backend skeleton with hardened env validation (production requirements, empty optional URL handling), `helmet`, explicit `cors`, request IDs, centralized error handler, and timeout-bounded graceful shutdown
- [x] Real `GET /api/v1/health` endpoint reporting uptime, environment, version, and honest MongoDB connection state
- [x] React + TypeScript + Vite + Tailwind CSS frontend skeleton using DukaanIQ brand palette
- [x] Frontend → backend communication via typed fetch client and Vite `/api` proxy
- [x] Working foundations for Light/Dark/System themes, English/Hindi UI dictionary, and INR/Indian number formatting from integer paise
- [x] FastAPI ML service skeleton with Pydantic settings and `GET /health`
- [x] Architecture documentation and setup README

## Explicitly Out of Scope (Deferred)

- [ ] Authentication, sessions, JWTs, password hashing (Phase 2)
- [ ] Shop onboarding, multi-tenant middleware, RBAC permissions (Phase 2)
- [ ] MongoDB schemas for products, categories, suppliers, stock ledger, sales (Phase 3+)
- [ ] POS billing, purchases, invoices, returns/voids (Phase 4)
- [ ] Razorpay subscriptions and webhook handlers (Phase 5)
- [ ] Demand forecasting ML models and backtesting pipelines (Phase 6)
