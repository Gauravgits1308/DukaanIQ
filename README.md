# DukaanIQ

Production-oriented, multi-tenant SaaS platform for Indian kirana stores and small retailers.

DukaanIQ combines daily retail operations (inventory, POS billing, purchases, suppliers, staff, subscriptions) with analytics and explainable AI-based demand forecasting.

> **Current status:** Phase 1 — Project Foundation. Only the monorepo skeleton, development tooling, typed configuration, theme/i18n/currency foundations, and live health-check communication are implemented. Authentication, RBAC enforcement, inventory, POS billing, Razorpay payments, and ML models are intentionally deferred to later phases.

## Existing Brand & Blueprint Assets

- `DukaanIQ_Product_Architecture_Blueprint_v1.pdf` — full product and architecture blueprint (preserved at repository root).
- `Product_Logo.png` — official brand board and palette (`#145A43` Forest Green, `#E6A23C` Saffron, `#F8F6EF` Warm Ivory, `#202923` Charcoal).

## Repository Structure

```text
DukaanIQ/
├── client/        # React + TypeScript + Vite + Tailwind CSS frontend
├── server/        # Node.js + Express + TypeScript backend (modular monolith)
├── ml-service/    # Python + FastAPI service foundation (Pandas, NumPy, scikit-learn)
├── docs/          # Architecture decisions, trade-offs, and phase checklists
├── eslint.config.mjs
├── .prettierrc.json
└── package.json   # npm workspaces (`client`, `server`) and root scripts
```

## Prerequisites

- Node.js `>= 20.0.0` and npm `>= 10.0.0`
- Python `>= 3.11` (for `ml-service/`)
- MongoDB (optional in Phase 1; required starting in Phase 2)

## Environment Setup

Copy each service's `.env.example` template to `.env`:

```bash
cp client/.env.example client/.env
cp server/.env.example server/.env
cp ml-service/.env.example ml-service/.env
```

Never commit real `.env` files or secrets.

## Running Locally

### 1. Install JavaScript workspace dependencies

```bash
npm install
```

### 2. Start frontend and backend together

```bash
npm run dev
```

- Frontend: `http://localhost:5173` (proxies `/api` requests to the backend during development)
- Backend health check: `http://localhost:4000/api/v1/health`

You can also run them independently:

```bash
npm run dev:client
npm run dev:server
```

### 3. Optional: Run the ML service skeleton

See [ml-service/README.md](ml-service/README.md) for Python virtual environment setup and running `uvicorn` on `http://localhost:8000/health`.

## Useful Root Scripts

| Script                 | Purpose                                                        |
| ---------------------- | -------------------------------------------------------------- |
| `npm run dev`          | Run `client` and `server` dev servers concurrently             |
| `npm run dev:client`   | Run only the Vite frontend dev server                          |
| `npm run dev:server`   | Run only the Express backend dev server (watch mode via `tsx`) |
| `npm run build`        | Type-check/compile `server` and build `client` for production  |
| `npm run typecheck`    | Run `tsc --noEmit` across `server` and `client`                |
| `npm run lint`         | Run ESLint across `client` and `server`                        |
| `npm run lint:fix`     | Run ESLint with auto-fix                                       |
| `npm run format`       | Format repository files with Prettier                          |
| `npm run format:check` | Verify formatting without modifying files                      |

## Documentation

- [docs/architecture.md](docs/architecture.md) — modular monolith rationale, tenancy design, money/i18n/theme foundations, and future MongoDB/ML integration.
- [docs/phase-1-checklist.md](docs/phase-1-checklist.md) — Phase 1 scope boundaries and verification checklist.
