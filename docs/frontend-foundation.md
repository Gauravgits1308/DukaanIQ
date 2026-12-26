# DukaanIQ — Frontend Foundation & Design System (Phase 14)

> **Status:** Implemented & build-verified (module business logic deferred to later phases)  
> **Date:** 26/12/2026 (IST)  
> **Reference:** [design-reference-audit.md](design-reference-audit.md), [screen-inventory.md](screen-inventory.md), [frontend-architecture-plan.md](frontend-architecture-plan.md), [component-inventory.md](component-inventory.md), [asset-and-brand-mapping.md](asset-and-brand-mapping.md)

---

## 1. Implemented Design Tokens

All tokens live in [client/src/index.css](../client/src/index.css) using Tailwind CSS v4 (`@custom-variant dark` + `@theme inline`) mapped directly to the canonical Google Stitch master design system:

- **Brand anchors:** Forest Green `#145A43`, Saffron `#E6A23C`, Warm Ivory `#F8F6EF`, Charcoal `#202923`.
- **Light & dark semantic surfaces:**
  - Light: `--color-background: #F8F6EF`, `--color-surface: #FFFFFF`, `--color-surface-dim: #EFECE3`, `--color-surface-container-low/default/high: #FBF9F4 / #F4F1E8 / #EAE6DC`, `--color-outline-variant: #D6D3C9`.
  - Dark: `--color-background: #131915`, `--color-surface: #1A221D`, `--color-surface-dim: #0F1411`, `--color-surface-container-low/default/high: #1E2721 / #242E28 / #2C3831`, `--color-outline-variant: #2F3A33`.
- **Status tokens:** `success`, `warning`, `error` with matching `on-*` and `*-container` pairs for both themes.
- **Layout dimensions:** `--sidebar-expanded: 248px`, `--sidebar-collapsed: 72px`, `--header-height: 64px`, max content width `1440px`.
- **Radii & elevation:** `sm (6px)`, `md (8px)`, `lg (12px)`, `xl (16px)`, `full (9999px)`; `--shadow-card` and `--shadow-overlay`.
- **Motion:** `120ms` state changes, `200ms` surface enter, `150ms` surface exit (`cubic-bezier(0.2, 0, 0, 1)`).
- **Canonical module naming:** `Smart Andaza` (AI & analytics), `Mera Plan` (subscriptions & billing).

---

## 2. Brand Assets, Fonts & Icon System

### 2.1 Extracted Brand Assets (`client/src/assets/brand/` & `client/public/`)

Extracted directly from the 5 unique embedded PNGs inside `design_reference/` (never using the full logo sheet `Product_Logo.png` as an application logo):

| File                                                 | Dimensions |   Size | Purpose                                         |
| ---------------------------------------------------- | ---------- | -----: | ----------------------------------------------- |
| `logo-lockup-light.png`                              | `1105×250` | 279 KB | Expanded sidebar & auth header (light theme)    |
| `logo-lockup-dark.png`                               | `553×115`  |  45 KB | Expanded sidebar & auth header (dark theme)     |
| `logo-monogram-light.png`                            | `202×169`  |  40 KB | Collapsed sidebar & mobile header (light theme) |
| `logo-monogram-dark.png`                             | `131×115`  |  16 KB | Collapsed sidebar & mobile header (dark theme)  |
| `logo-app-icon.png`                                  | `203×187`  |  45 KB | Rounded Forest Green app icon                   |
| `public/favicon.png` & `public/apple-touch-icon.png` | `203×187`  |  45 KB | Browser tab favicon & touch icon                |

> **Audit correction:** The 5th embedded Stitch PNG (`203×187`) was visually verified to be the **App Icon** (rounded Forest Green tile), not a monochrome print logo. For `receipt` branding, `BrandLogo` / `BrandMark` apply CSS `grayscale contrast-200` on the clean light lockup/monogram until a dedicated single-color vector/PNG is exported.

### 2.2 Self-Hosted Fonts & Icons (Zero External CDN Requests)

- **`@fontsource/inter`** (`400`, `500`, `600`, `700`) — Latin UI typography.
- **`@fontsource/noto-sans-devanagari`** (`400`, `500`, `600`, `700`) — Hindi UI typography with increased line-height (`1.55`) under `html[lang='hi']` to protect Devanagari matras.
- **`@fontsource/jetbrains-mono`** (`400`, `500`, `600`, `700`) — SKUs, GSTINs, invoice numbers, and request IDs.
- **`material-symbols/outlined.css`** — self-hosted variable icon font wrapped by `client/src/components/ui/Icon.tsx` (consistent sizing, weight, alignment, and `aria-label` / `aria-hidden` handling).

---

## 3. Theme & Internationalization Architecture

### 3.1 Theme System (`light | dark | system`)

- Extended existing [ThemeProvider.tsx](../client/src/theme/ThemeProvider.tsx) and [themeContext.ts](../client/src/theme/themeContext.ts) with `try/catch` storage guards.
- Added an inline pre-paint script in [client/index.html](../client/index.html) that resolves `localStorage('dukaaniq-theme')` or `prefers-color-scheme: dark` **before** React mounts, preventing theme flash (FOUC).
- Controlled via reusable `ThemeSwitcher` (`light_mode`, `dark_mode`, `desktop_windows`).

### 3.2 Internationalization (`react-i18next`)

- Configured in [client/src/i18n/index.ts](../client/src/i18n/index.ts) with **12 namespaces** across both `en` and `hi` (`190` keys each, verified **100% key parity**):
  `common`, `auth`, `dashboard`, `inventory`, `pos`, `purchases`, `customers`, `analytics`, `staff`, `subscription`, `settings`, `admin`.
- Selected locale persists in `localStorage('dukaaniq-locale')`, updates `document.documentElement.lang`, and switches the entire interface live without reloading.
- Controlled via reusable `LanguageSwitcher` (`EN | हिंदी`).

---

## 4. Indian Localization Utilities

Extended [client/src/lib/format.ts](../client/src/lib/format.ts) (preserving existing `formatInrFromPaise` and `formatIndianNumber`):

- `addPaise(...amounts)` / `multiplyPaise(unitPaise, qty)` — integer minor-unit arithmetic enforcing `Number.isSafeInteger` (rejects floats to prevent billing rounding bugs).
- `formatInrFromPaise(amountPaise, locale, options?)` — INR with Indian lakh/crore grouping (`₹1,23,456.50`).
- `formatIndianNumber(value, locale)` — Indian digit grouping (`12,34,567`).
- `formatDateIST(input, locale)` — strict `DD/MM/YYYY` in `Asia/Kolkata`.
- `formatDateTimeIST(input, locale)` — `DD/MM/YYYY, HH:MM am/pm IST` in `Asia/Kolkata`.
- `formatPercent(value, locale, options?)` — localized percentage (`18.6%`).
- `formatQuantity(value, unit, locale)` — supports `kg`, `g`, `litre`, `ml`, `piece`, `dozen`, `packet`, `carton`, `box` in English and Hindi.

---

## 5. Component Architecture

- **Brand (`components/brand/`):** `BrandLogo` (context-aware: `sidebar-expanded`, `sidebar-collapsed`, `mobile`, `auth`, `receipt`), `BrandMark` (`monogram`, `app-icon`, `receipt`).
- **UI Primitives (`components/ui/`):** `Icon`, `Button`, `Input`, `Select`, `Checkbox`, `Switch`, `Badge`, `Avatar`, `Card`, `Tooltip`, `Dropdown`, `Tabs`, `Modal`, `Table`, `Pagination`.
- **Feedback (`components/feedback/`):** `Toast`, `Alert`, `EmptyState`, `LoadingState` (spinner & skeleton), `ErrorState` (with `requestId` & retry), `Skeleton`.
- **Data (`components/data/`):** `StatCard`, `DataTable` (desktop table + mobile stacked cards), `StatusIndicator`, `SearchBar`, `FilterBar`.
- **Charts (`components/charts/`):** `BaseChart` (Recharts `ResponsiveContainer`, loading/empty states), `LineChart`, `BarChart`, `PieChart`.
- **Layouts (`components/layout/`):**
  - `AuthLayout` — centered auth/onboarding shell with lockup logo, `LanguageSwitcher`, `ThemeSwitcher`.
  - `AppShell` — shared Owner/Staff shell with sticky collapsible sidebar (`248px` expanded / `72px` collapsed, persisted in `localStorage`), `64px` top bar, quick _Fatafat Bill_ action, notifications button, profile menu, and mobile bottom nav (`4` primary items + `"More"` drawer, `pb-24` content clearance).
  - `AdminShell` — separate Super Admin shell with `Platform Control Layer` badge.

---

## 6. Routing Foundation

Configured in [client/src/app/router.tsx](../client/src/app/router.tsx) using `react-router`:

- **Auth & Onboarding:** `/welcome`, `/auth/login`, `/auth/register`, `/auth/verify`, `/auth/forgot-password`, `/onboarding/shop`, `/onboarding/business-setup`, `/onboarding/complete`.
- **Shop Owner:** `/app/:shopId/{dashboard,inventory/*,pos/*,purchases/*,customers/*,insights/*,staff/*,plan/*,settings/*}`.
- **Staff:** `/staff/:shopId/{dashboard,pos/*,inventory/*,customers/*,purchases/*}`.
- **Super Admin (`import.meta.env.DEV` only):** `/admin/{,shops,users,subscriptions,plans,revenue,support,analytics,announcements,system-health,audit-logs,settings}`. **Excluded from production builds** until real MFA + Super Admin authorization guards exist.

---

## 7. Verification Summary

| Check                            | Result                                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`              | Passed (`@dukaaniq/contracts`, `server`, `client`)                                                                                              |
| `npm run lint`                   | Passed (0 errors, 0 warnings)                                                                                                                   |
| `npm run format:check`           | Passed                                                                                                                                          |
| `npm run build`                  | Passed cleanly in `3.18s` (zero errors)                                                                                                         |
| `npm audit`                      | Checked below (see completion report)                                                                                                           |
| `format.ts` runtime tests        | Passed (`addPaise`, `multiplyPaise`, `₹1,23,456.50`, `12,34,567`, UTC→IST `26/12/2026`, `01:30 am IST`, `18.6%`, `25 पैकेट`, rejects float paise) |
| i18n key parity (`en` vs `hi`)   | **190 / 190 keys**, zero missing keys                                                                                                           |
| Prod bundle `/admin` exclusion   | Confirmed — `/admin/audit-logs` absent from `client/dist/assets/*.js`                                                                           |
| Interactive browser verification | Pending Chrome DevTools remote debugging (reported in completion summary)                                                                       |

---

## 8. Known Optimization & Remaining Work

1. **Bundle size optimization (later phase):**
   - `material-symbols-outlined.woff2` is `~4.0 MB` self-hosted (full variable glyph set). Consider subsetting to the ~131 glyphs used by DukaanIQ before production launch.
   - `client/dist/assets/index-*.js` is `1.04 MB` (`310 kB` gzip) because all routes and `recharts`/`zod` load eagerly. Add route-level `lazy()` code-splitting and Vite `manualChunks` when implementing feature modules.
   - `logo-lockup-light.png` (`279 KB`, `1105×250`) can be compressed to WebP/optimized PNG (`< 40 KB`) without visual loss.
2. **Hardcoded minor demo strings in `FoundationShowcasePage.tsx`:** A few demo labels (`Lockup`, `Monogram`, `App Icon`, `Receipt Print`, `Dairy`, `Staples`, `Snacks`, sample product names) exist inside the foundation showcase page and will be replaced/localized when real dashboard modules are built.
3. **Interactive visual verification:** Re-run browser checks once Chrome DevTools remote debugging (`chrome://inspect/#remote-debugging`) is enabled, verifying light/dark/system themes, Hindi/English switch, `248px`/`72px` sidebar collapse, mobile bottom nav, and route switching visually.
4. **Next phase (after approval):** Implement Phase 2 backend identity/tenancy/RBAC (or dedicated Auth & Onboarding frontend module wired to real APIs).
