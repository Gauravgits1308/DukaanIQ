# DukaanIQ — Frontend Architecture Plan

> **Purpose:** Blueprint for integrating the 97 Google Stitch screens into our existing Phase 1 React 19 + TypeScript + Vite + Tailwind CSS v4 monorepo.  
> **Important:** No dependencies are installed and no code is created in Phase 13.

---

## 1. Guiding Principles

1. **Preserve Phase 1 foundations:** Reuse `client/src/theme/`, `client/src/config/env.ts`, `client/src/lib/apiClient.ts`, `client/src/lib/format.ts`, and `@dukaaniq/contracts`.
2. **Feature-based modularity:** Organize screens and domain logic by business module (`features/<module>/`) instead of flat `pages/` dumps.
3. **One identity & authorization shell, role-adapted UX:** Owner, Staff, and Super Admin share one auth system and route guards; layouts change navigation and density based on backend-provided permissions (never trusting client state for security).
4. **Contract-first API integration:** All request/response shapes come from `@dukaaniq/contracts` (Zod 4 schemas + inferred types).
5. **Bilingual & theme-first:** Zero hardcoded display text; all copy flows through centralized `en` / `hi` namespaces; all colors use semantic CSS custom properties mapped to Tailwind v4 tokens.

---

## 2. Proposed `client/src/` Folder Structure

```text
client/src/
├── main.tsx                        # React entry (mounts AppProviders + Router)
├── index.css                       # Tailwind v4 @theme tokens aligned to Stitch master spec
├── vite-env.d.ts
│
├── app/                            # Application shell & bootstrapping
│   ├── AppProviders.tsx            # ThemeProvider, LocaleProvider, QueryClientProvider, AuthProvider, ShopProvider
│   ├── router.tsx                  # Route tree (public, onboarding, /app/:shopId, /admin, system pages)
│   └── guards/
│       ├── RequireAuth.tsx         # Redirects unauthenticated users to /auth/login
│       ├── RequireShop.tsx         # Ensures active shop membership context
│       ├── RequirePermission.tsx   # Checks RBAC permission (UI convenience only)
│       └── RequireSuperAdmin.tsx   # Guards /admin/* routes
│
├── config/
│   ├── env.ts                      # (preserve) Validated Vite env vars
│   └── navigation.ts               # Role-filtered sidebar & mobile bottom-nav configs
│
├── assets/
│   └── brand/                      # Cropped official logo assets (no full logo sheet!)
│       ├── logo-lockup-light.png
│       ├── logo-lockup-dark.png
│       ├── logo-monogram-light.png
│       ├── logo-monogram-dark.png
│       └── logo-monochrome.png
│
├── theme/                          # (preserve from Phase 1)
│   ├── ThemeProvider.tsx           # Light / Dark / System + localStorage + matchMedia
│   └── themeContext.ts
│
├── i18n/                           # Evolve from Phase 1 single file -> namespaced JSON
│   ├── index.ts                    # Provider/hook & locale persistence (en | hi)
│   └── locales/
│       ├── en/                     # common.json, nav.json, auth.json, dashboard.json, pos.json, ...
│       └── hi/                     # Exact key-parity Hindi translations (natural Indian terminology)
│
├── lib/                            # Pure utilities & infrastructure wrappers
│   ├── apiClient.ts                # (preserve + extend) Auth header, requestId, 401 refresh hook
│   ├── format.ts                   # (preserve + extend) INR paise, Indian grouping, DD/MM/YYYY IST
│   ├── queryClient.ts              # TanStack Query defaults & error handling
│   └── health.ts                   # (preserve) Health check API call
│
├── hooks/                          # Shared React hooks
│   ├── useMediaQuery.ts            # Responsive helpers (desktop / tablet / mobile)
│   ├── useDebounce.ts              # Fast POS/catalogue search
│   ├── usePermission.ts            # Permission check helper
│   └── useEntitlement.ts           # Plan feature-gate helper
│
├── components/                     # Shared design-system & layout components
│   ├── ui/                         # Primitives: Button, Input, Select, Card, Badge, Modal, Drawer, Tabs, Toast, Tooltip, Switch, Skeleton
│   ├── data/                       # DataTable (responsive card fallback), Pagination, StatCard, SearchBar, FilterBar, DateRangePicker
│   ├── feedback/                   # LoadingState, EmptyState, ErrorState, ConfirmDialog, PermissionDenied, SampleDataBanner
│   ├── brand/                      # BrandLogo (selects lockup/monogram by variant + theme)
│   ├── charts/                     # Reusable themed wrappers (BarTrendChart, ForecastLineChart, DistributionBar)
│   └── layout/
│       ├── AuthLayout.tsx          # Split/centered branding shell for welcome/auth/onboarding
│       ├── AppShell.tsx            # Owner/Staff shell (collapsible 248/72px sidebar, 64px top bar, mobile bottom nav + More sheet)
│       ├── AdminShell.tsx          # Super Admin platform control shell
│       ├── Sidebar.tsx
│       ├── TopBar.tsx              # Search, quick Fatafat Bill CTA, Locale switcher, Theme switcher, Profile menu
│       └── MobileBottomNav.tsx     # Top 4 actions + "More" drawer sheet
│
└── features/                       # Feature-based business modules (lazy-loaded routes)
    ├── auth/                       # Welcome, register, verify, login, reset password
    ├── onboarding/                 # Shop creation, business setup, complete
    ├── dashboard/                  # Dukaan Darshan (desktop/tablet/mobile responsive)
    ├── pos/                        # Fatafat Bill (workspace, invoice success, receipt print, returns, history)
    ├── inventory/                  # Mera Stock (overview, catalogue, add/detail, adjustments, movements, low stock, expiry, categories, import)
    ├── purchases/                  # Kharidari (overview, suppliers, PO, GRN, invoices, payments, dues, returns, history)
    ├── customers/                  # Customers & Khata (future post-core release)
    ├── insights/                   # Smart Andaza & Reports (analytics, forecasts, reorder, stockout, dead stock, exports)
    ├── staff/                      # Meri Team (members, invites, roles/permissions, activity log)
    ├── billing/                    # Mera Plan (overview, compare, checkout, billing, invoices, payments, usage)
    ├── settings/                   # Shop, GST, invoice, inventory, payment, notifications, appearance, security, export, support
    └── admin/                      # Super Admin (12 platform screens)
```

Each feature folder (`features/<module>/`) follows one consistent internal convention:

- `api/` — API calls using `apiClient` + `@dukaaniq/contracts` validation
- `components/` — feature-specific UI pieces
- `hooks/` — TanStack Query hooks (`useProducts`, `useCreateSale`, etc.)
- `pages/` — route-level screen components
- `types/` — local UI-only types (never duplicate API contracts)

---

## 3. Recommended Dependencies to Add _When Implementation Starts_

> **None installed during Phase 13.** Confirm before Phase 2/14 installation:

| Need                  | Recommended Library                                | Rationale                                                                              |
| --------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Routing               | `react-router`                                     | Nested layouts, route groups (`/auth`, `/app/:shopId`, `/admin`), lazy routes          |
| Server state          | `@tanstack/react-query`                            | Caching, invalidation, loading/error states, prevents duplicating API state in Context |
| Forms & validation    | `react-hook-form` + `@hookform/resolvers`          | Matches Blueprint; integrates directly with `@dukaaniq/contracts` Zod 4 schemas        |
| Icons                 | `lucide-react` **or** self-hosted Material Symbols | Decision required (see Section 6)                                                      |
| Charts                | `recharts`                                         | Declarative React charts replacing Stitch's static SVG/CSS mock bars                   |
| i18n (when >150 keys) | `i18next` + `react-i18next`                        | Namespaces, lazy-loaded locale bundles, pluralization, interpolation                   |
| Testing               | `vitest`, `@testing-library/react`, `playwright`   | Unit, component, and E2E flows matching Blueprint Section 18                           |

---

## 4. State Management Boundaries

| State Kind          | Owner                                               | Examples                                                          |
| ------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| Server/API data     | TanStack Query                                      | Products, stock ledger, sales, suppliers, staff, forecasts        |
| Auth session        | `AuthProvider` (access token **in memory only**)    | Current user, memberships, bootstrap status                       |
| Active shop context | URL (`:shopId`) + `ShopProvider`                    | Active shop metadata & resolved permissions (UI convenience only) |
| Theme & Locale      | `ThemeProvider` & `LocaleProvider` (`localStorage`) | `light \| dark \| system`, `en \| hi`                             |
| Form drafts         | React Hook Form                                     | Add Product, Shop Setup, Record Udhaar                            |
| Ephemeral UI state  | Local `useState` / URL query params                 | Modals, table filters, sort order, pagination, POS cart draft     |

---

## 5. Recommended Implementation Sequence

1. **Design Tokens & Brand Assets (Foundation):** Align `client/src/index.css` to Stitch's canonical light/dark tokens; add cropped brand logo files & favicon; configure fonts (`Inter`, `Noto Sans Devanagari`, `JetBrains Mono`); add `DD/MM/YYYY` + `Asia/Kolkata` helpers to `format.ts`.
2. **Core UI Kit & Shells:** Build `components/ui/`, `components/data/`, `components/feedback/`, `BrandLogo`, `AuthLayout`, `AppShell` (collapsible sidebar, top bar, mobile bottom nav + More sheet), and `AdminShell`.
3. **Auth & Onboarding (8 screens)** — paired with backend Phase 2 identity & shop membership APIs.
4. **Dukaan Darshan Dashboard** — single responsive layout fixing desktop chart x-axis overlap and mobile bottom-nav overlap.
5. **Mera Stock (Inventory & Catalogue, core 8–10 screens)** — products, categories, stock ledger, adjustments, low stock, expiry, bulk import.
6. **Kharidari (core purchases & suppliers)** + **Fatafat Bill (POS Billing, 6 screens)**.
7. **Meri Team (core staff, invites, roles/permissions, activity log)** & **Settings (10 screens)**.
8. **Reports & Exports** + **Mera Plan (Razorpay subscriptions, 7 screens)**.
9. **Super Admin Panel (12 screens)** — behind MFA & separate route boundary.
10. **Smart Andaza AI Forecasting** (after sufficient sales history + FastAPI pipeline).
11. **Post-Core Extensions:** Customers & Khata (11 screens), Attendance/Shifts, Staff Performance, Seasonal Insights, AI Business Assistant.

---

## 6. Key Decisions Needed Before Coding

1. **Icon library:** `lucide-react` (tiny tree-shaken SVGs, works offline) vs. `Material Symbols Outlined` (exact Stitch match, heavier font file).
2. **Font loading:** Self-hosted `@fontsource` packages (works reliably on slow Indian store Wi-Fi/offline) vs. Google Fonts CDN.
3. **Sidebar & naming standardization:** Lock `248px` / `72px` sidebar widths and pick canonical labels (`Mera Plan` vs `My Plan`, merging `Dukaan Insights` under `Smart Andaza`).
4. **Shared contracts vs. i18n scaling:** Keep lightweight `i18n` until auth+dashboard, or introduce `react-i18next` right before building multi-module screens?
5. **Charting library:** Approve `recharts` for replacing Stitch's static SVG/CSS bar charts.
6. **Post-core scope timing:** Confirm whether _Customers & Khata_ (11 screens) waits until after the core inventory + POS loop is live.
