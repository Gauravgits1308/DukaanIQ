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
├── packages/
│   └── contracts/ # Shared Zod 4 API contracts and inferred TypeScript types
├── client/        # React + TypeScript + Vite + Tailwind CSS frontend
├── server/        # Node.js + Express + TypeScript backend (modular monolith)
├── ml-service/    # Python + FastAPI service foundation (Pandas, NumPy, scikit-learn)
├── docs/          # Architecture decisions, trade-offs, and phase checklists
├── eslint.config.mjs
├── .prettierrc.json
└── package.json   # npm workspaces (`packages/*`, `client`, `server`) and root scripts
```

## Prerequisites

- Node.js `>= 20.19.0` and npm `>= 10.0.0`
- Python `3.13` (recommended for `ml-service/`; `pyproject.toml` supports `>= 3.11`)
- MongoDB (optional in Phase 1 development; required when `NODE_ENV=production` and starting in Phase 2)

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

### 3. Running the compiled backend directly

After running `npm run build`, start the compiled backend using the npm workspace script (recommended — npm sets the working directory to `server/`, so `dotenv/config` reads `server/.env`):

```bash
npm start -w @dukaaniq/server
```

If you invoke `node` directly, run it from inside `server/` (because `dotenv/config` looks for `.env` in the current working directory):

```bash
cd server && node dist/server.js
```

> **Production note:** When `NODE_ENV=production`, both `MONGODB_URI` and `CLIENT_ORIGIN` are strictly required at startup (no localhost fallback is allowed).

### 4. Optional: Run the ML service skeleton

See [ml-service/README.md](ml-service/README.md) for isolated Python 3.13 virtual environment setup and running `uvicorn` on `http://127.0.0.1:8000/health`.

## Useful Root Scripts

| Script                 | Purpose                                                                        |
| ---------------------- | ------------------------------------------------------------------------------ |
| `npm run dev`          | Build `@dukaaniq/contracts`, then run `client` and `server` dev servers        |
| `npm run dev:client`   | Build `@dukaaniq/contracts`, then run only the Vite frontend dev server        |
| `npm run dev:server`   | Build `@dukaaniq/contracts`, then run only the Express backend dev server      |
| `npm run build`        | Build `@dukaaniq/contracts`, compile `server`, and build `client`              |
| `npm run typecheck`    | Build `@dukaaniq/contracts` and run `tsc --noEmit` across all JS/TS workspaces |
| `npm run lint`         | Run ESLint across `packages`, `client`, and `server`                           |
| `npm run lint:fix`     | Run ESLint with auto-fix                                                       |
| `npm run format`       | Format repository files with Prettier                                          |
| `npm run format:check` | Verify formatting without modifying files                                      |

## Documentation

- [docs/architecture.md](docs/architecture.md) — modular monolith rationale, tenancy design, money/i18n/theme foundations, and future MongoDB/ML integration.
- [docs/phase-1-checklist.md](docs/phase-1-checklist.md) — Phase 1 scope boundaries and verification checklist.
