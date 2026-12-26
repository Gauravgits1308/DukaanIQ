# DukaanIQ — Design Reference Audit

> **Phase:** 13 — Design Reference Audit & Frontend Planning (Read-Only Analysis)  
> **Source Inspected:** `design_reference/` (Google Stitch export)  
> **Date:** 25/12/2026 (IST)  
> **Status:** Audit complete — awaiting user approval before frontend implementation.

---

## 1. Executive Summary

The Google Stitch export in `design_reference/` contains **197 files** across **98 subdirectories** and **1 root Markdown specification**:

| File Type                   | Count | Notes                                                                                                                                                             |
| --------------------------- | ----: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.html`                     |    97 | Complete interactive Stitch mockups (`code.html`), each using inline Tailwind CDN + inline config                                                                 |
| `.png`                      |    99 | 97 `screen.png` previews + 1 logo sheet (`product_logo_0280d8.png/screen.png`) + 1 embedded copy (`dukaaniq_interactive_master_design_system/images/image_1.png`) |
| `.md`                       |     1 | `dukaaniq_master_design_system.md` (canonical token & voice specification)                                                                                        |
| `.svg` (standalone)         |     0 | No standalone `.svg` files; 83 inline `<svg>` elements exist inside 81 HTML files                                                                                 |
| `.css` / `.js` (standalone) |     0 | All styling and demo scripts are embedded inline inside each `code.html`                                                                                          |

The export defines **11 product/panel modules (96 screens)** plus **1 interactive master design system HTML reference** (**97 HTML screens total**). The visual identity is cohesive across panels and strongly matches DukaanIQ's approved palette: Forest Green (`#145A43`), Saffron (`#E6A23C`), Warm Ivory (`#F8F6EF`), and Charcoal (`#202923`).

---

## 2. Design System Extraction

### 2.1 Color Palette (Verified Across All 97 HTML Screens)

All 97 HTML exports embed the exact token set from `dukaaniq_master_design_system.md`:

| Role                                   | Brand / Light Mode                                         | Dark Mode                         |
| -------------------------------------- | ---------------------------------------------------------- | --------------------------------- |
| Primary                                | `#145A43` (Forest Green)                                   | `#63B995`                         |
| On Primary                             | `#FFFFFF`                                                  | `#002B1D`                         |
| Primary Container                      | `#E3EFEA`                                                  | `#145A43`                         |
| On Primary Container                   | `#0B3B2B`                                                  | `#D2F4E5`                         |
| Secondary / Accent                     | `#835500` (button/text) / `#E6A23C` (Saffron brand accent) | `#E6A23C`                         |
| Secondary Container                    | `#FDF1DC`                                                  | `#4A320C`                         |
| On Secondary Container                 | `#5A3A00`                                                  | `#FFE0B2`                         |
| Canvas Background                      | `#F8F6EF` (Warm Ivory)                                     | `#131915`                         |
| Surface (Cards/Tables)                 | `#FFFFFF`                                                  | `#1A221D`                         |
| Surface Dim                            | `#EFECE3`                                                  | `#0F1411`                         |
| Surface Container Low / Default / High | `#FBF9F4` / `#F4F1E8` / `#EAE6DC`                          | `#1E2721` / `#242E28` / `#2C3831` |
| Text Primary                           | `#202923` (Charcoal)                                       | `#E6ECE8`                         |
| Text Secondary                         | `#4A554E`                                                  | `#A8B3AC`                         |
| Outline / Outline Variant (borders)    | `#727D76` / `#D6D3C9`                                      | `#6E7A73` / `#2F3A33`             |
| Success / Container / On-Container     | `#15803D` / `#DCFCE7` / `#14532D`                          | `#5EBF74` / `#0E3B1D` / `#BBF7D0` |
| Warning / Container / On-Container     | `#904D00` / `#FEF3C7` / `#78350F`                          | `#F5B04C` / `#452A06` / `#FDE68A` |
| Error / Container / On-Container       | `#BA1A1A` / `#FEE2E2` / `#7F1D1D`                          | `#F87171` / `#5C1414` / `#FECACA` |

**Design usage rules preserved from the master spec:**

- Reserve **Saffron (`#E6A23C`)** for selective highlights, _Smart Andaza_ AI insights, and attention badges.
- Dark mode uses deep Charcoal-tinted surfaces (`#131915` / `#1A221D`), never inverted light tones.
- Avoid glassmorphism, heavy gradients, tricolour/flag motifs, or card-wrapping every element.

### 2.2 Typography

Fonts loaded via Google Fonts across the export:

- **English / UI:** `Inter` (`400`, `500`, `600`, `700`) — 97/97 screens.
- **Hindi (Devanagari):** `Noto Sans Devanagari` (`400`, `500`, `600`, `700`) — 97/97 screens.
- **Monospace (SKUs, GSTINs, invoice numbers, tabular data):** `JetBrains Mono` (`400–700`) — 96/97 screens (89 use `400;500;600;700`, 5 use `500;600`, 2 use `500`).
- **Icons:** `Material Symbols Outlined` (`wght 100..700, FILL 0..1`) — 97/97 screens (**131 unique icon glyphs** referenced).

Key type rules:

- Display: `36px / 44px` desktop (`28px / 36px` mobile), bold, tight tracking.
- Headlines: `24px / 32px` (`headline-lg`), `20px / 28px` (`headline-md`), `16px / 24px` (`title-md`).
- Body: `15px / 24px` (`body-lg`), `14px / 22px` (`body-md`), `12px / 18px` (`body-sm`).
- Hindi variants: `1.5–1.6` line-height (`hindi-headline: 22px / 32px`, `hindi-body: 14px / 24px`) so Devanagari matras never clip.
- Financial figures, quantities, and dates must use `tabular-nums`.

### 2.3 Spacing, Radii, Elevation & Motion

- **Base unit:** `4px` (`xs=4`, `sm=8`, `md=12`, `lg=16`, `xl=24`, `2xl=32`, `3xl=48`).
- **Master spec shell dimensions:** `sidebar-width: 248px` (collapsed `72px`), `header-height: 64px`, max content width `1440px`.
- **Border radius:** `6px` (`sm`), `8px` (`DEFAULT` for inputs/buttons/rows), `12px` (`md`) to `16px` (`lg` for cards/modals), `9999px` (`full` for pills/switchers).
- **Elevation:** Tonal surfaces + `1px` `outline-variant` borders; subtle card shadow (`0 1px 2px rgba(32,41,35,0.04)`) and diffused overlay shadow (`0 12px 32px -4px rgba(32,41,35,0.12)` light / `rgba(0,0,0,0.45)` dark).
- **Motion:** `state-change: 120ms`, `surface-enter: 200ms`, `surface-exit: 150ms` (`cubic-bezier(0.2, 0, 0, 1)`).

### 2.4 Charts & Data Visualizations

- **No charting library is used** in the Stitch export (`Chart.js`, `Recharts`, `ApexCharts`, and `<canvas>` are all `0`).
- **Visualizations are mocked using:**
  - Inline `<svg>` (e.g., `smart_andaza_2._demand_forecasting` contains a `680×220` forecast SVG chart).
  - Percentage-height HTML/CSS `<div>` bar charts (e.g., `smart_andaza_6._sales_analytics`, `dukaan_darshan_desktop_dashboard`, `super_admin_8._platform_analytics`).
  - Note: 80+ HTML files include a `1440×900` decorative background `<svg>` pattern (not a chart).
- **Recommendation:** Adopt a real React charting library (e.g., `recharts`) when building analytics and forecasting screens so tooltips, responsiveness, accessibility, and dynamic data binding work reliably.

---

## 3. Language, Theme & Indian Localization Audit

### 3.1 Theme Coverage

- **100% (`97/97`)** of exported HTML screens include `dark:` utility classes and `Light / Dark / System` switcher icons (`light_mode`, `dark_mode`, `desktop_windows`).
- **Phase 1 gap vs. Stitch tokens:** Current `client/src/index.css` uses slightly different dark-mode surfaces (`#111815` / `#18221e` / `#202d27` / `#2b3a33` / `#f2f0e8`) than Stitch's canonical dark tokens (`#131915` / `#1A221D` / `#242E28` / `#2F3A33` / `#E6ECE8`). Align these CSS variables during frontend foundation implementation.

### 3.2 Language & Bilingual Coverage

- **84/97** HTML screens contain Devanagari Hindi text in their visible body.
- **13/97** screens contain **no Hindi text in the body** (English/Hinglish only):
  - `customers_khata_2._all_customers`
  - `customers_khata_3._add_edit_customer`
  - `fatafat_bill_3._printable_receipt_preview`
  - `fatafat_bill_5._returns_refunds`
  - `fatafat_bill_6._payment_sales_history`
  - `kharidari_3._add_edit_supplier`
  - `kharidari_4._create_purchase_order`
  - `kharidari_5._goods_received_grn`
  - `kharidari_6._purchase_invoice_management`
  - `kharidari_7._supplier_payments`
  - `kharidari_8._outstanding_dues`
  - `kharidari_9._purchase_returns`
  - `kharidari_10._purchase_history`
- **Requirement for implementation:** Zero hardcoded UI copy in React components. Centralize all strings under `en` and `hi` translation namespaces using natural Indian retail terms (_Fatafat Bill / फटाफट बिल_, _Mera Stock / मेरा स्टॉक_, _Kharidari / खरीदारी_, _Grahak & Khata / ग्राहक और खाता_, _Smart Andaza / स्मार्ट अंदाज़ा_, _Meri Team / मेरी टीम_, _Mera Plan / मेरा प्लान_).

### 3.3 Indian Localization Consistency

- **INR currency (`₹`):** Present in `97/97` screens. Production code must store/calculate in integer **paise** and format via `Intl.NumberFormat('en-IN' | 'hi-IN')` (already established in `client/src/lib/format.ts`).
- **Date formatting — inconsistent across export:**
  - `22` files use `DD/MM/YYYY` (approved standard).
  - `28` files use `DD Mon`.
  - **`29` files use US-style `Mon DD`** (must be normalized to `DD/MM/YYYY` or localized Indian format).
  - **`8` files use ISO `YYYY-MM-DD`** (must be formatted for UI display while kept ISO on API/wire).
- **Timezone:** Must consistently display dates/times in `Asia/Kolkata` (IST). Current `client/src/lib/format.ts` does not yet include date/time formatters (`DD/MM/YYYY`, `Asia/Kolkata`).

---

## 4. Responsive Design Audit

| Breakpoint Class     | Occurrences Across 97 Files | Notes                                |
| -------------------- | --------------------------: | ------------------------------------ |
| `sm:` (`>= 640px`)   |                         586 | Widely used                          |
| `md:` (`>= 768px`)   |                         715 | Widely used                          |
| `lg:` (`>= 1024px`)  |                         728 | Primary desktop layout switch        |
| `xl:` (`>= 1280px`)  |                         106 | Lightly used                         |
| `2xl:` (`>= 1536px`) |                           0 | Unused; workspace capped at `1440px` |

- **Dedicated responsive exports exist ONLY for `Dukaan Darshan` (Dashboard):** desktop, tablet, and mobile.
- All other app modules (`87` files with `<aside>`, `86` files with `fixed bottom-0`) are desktop-first mockups with partial responsive classes.
- **Intended responsive behavior (to implement deliberately rather than shrinking desktop):**
  - **Desktop (`>= 1280px`):** Collapsible left sidebar (`248px` expanded / `72px` collapsed), `64px` top utility bar, 12-column grid (`24px` gutters, max-width `1440px`).
  - **Tablet (`768px–1279px`):** Compact icon-rail or slide-over drawer navigation, 8-column grid (`16px` gutters), horizontally scrollable tables with sticky primary column.
  - **Mobile (`< 768px`):** Bottom nav with top 4 actions + **"More" sheet**, 4-column grid (`12px` gutters), `>= 44px` touch targets, stacked card-rows replacing dense tables, thumb-friendly _Fatafat Bill_ action bar.

---

## 5. Existing Phase 1 Architecture Assessment

Inspected `client/`, `server/`, `packages/contracts/`, `ml-service/`, and root configs:

| Area                          | Current State                                                                                     | Fit for Stitch Design Integration                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `client/package.json`         | React 19, Vite 6, TypeScript 5.8, Tailwind CSS v4, `@dukaaniq/contracts`                          | Clean baseline. Will eventually need routing, server-state caching, forms, icons, i18n, and charts (not installed in Phase 13). |
| `client/index.html`           | Minimal HTML, no Google Fonts, no favicon                                                         | Needs `Inter`, `Noto Sans Devanagari`, `JetBrains Mono` (self-hosted or Google Fonts) and cropped favicon assets.               |
| `client/src/index.css`        | Tailwind v4 `@custom-variant dark` + Phase 1 brand CSS vars                                       | Align dark-mode surface tokens with Stitch master spec and add semantic status/typography tokens.                               |
| `client/src/theme/`           | Working `ThemeProvider` + `themeContext` (`light \| dark \| system`, `localStorage`, OS listener) | **Preserve and reuse as-is.** Consider adding an inline pre-paint script in `index.html` later to avoid FOUC on dark mode.      |
| `client/src/i18n/index.ts`    | Zero-dependency `en`/`hi` dictionary                                                              | Works for small shell; will need namespaced JSON dictionaries (or `i18next`) to scale cleanly across ~96 screens.               |
| `client/src/lib/format.ts`    | `formatInrFromPaise`, `formatIndianNumber`                                                        | **Preserve and extend** with `formatDateIST` (`DD/MM/YYYY`), `formatDateTimeIST`, and relative/compact currency helpers.        |
| `client/src/lib/apiClient.ts` | Typed `fetch` wrapper with Zod error parsing                                                      | **Preserve and extend** in auth phase with in-memory access token attachment, request IDs, and single-flight 401 refresh.       |
| `packages/contracts/`         | Shared Zod 4 schemas + inferred types (`@dukaaniq/contracts`)                                     | Strong foundation for contract-first integration across all future modules.                                                     |
| `server/`                     | Hardened Express 5 + Mongoose 9 + Zod 4 + graceful shutdown                                       | Ready for Phase 2 modules; zero frontend coupling.                                                                              |
| `ml-service/`                 | Isolated Python 3.13 FastAPI skeleton                                                             | Ready for future _Smart Andaza_ endpoints; UI must handle unavailable/insufficient-data states gracefully.                      |

---

## 6. Design Inconsistencies, Gaps & Visual Defects Found

### 6.1 Missing Exported Artifacts

- `dukaaniq_master_design_system.md` references a `components/` directory (`@components/badge.html`, `button.html`, `card.html`, `input-field.html`, `table.html`, `typography.html`), **but no `components/` folder exists in `design_reference/`**.
- `dukaaniq_master_design_system.md` references `uploads/product_logo-0280d8.png`, whereas the export stores it at `design_reference/product_logo_0280d8.png/screen.png`.

### 6.2 Visual Defects Verified in Screenshots

1. **`dukaan_darshan_desktop_dashboard/screen.png`:** The bottom payment-method summary (`UPI Payments`, `Cash Counter`, `Customer Udhaar`) **overlaps** the `Sat Sun Mon Tue Wed Thu Today` x-axis labels of the _7-Day Sales Trend_ chart.
2. **`dukaan_darshan_mobile_dashboard/screen.png`:** The bottom navigation bar overlaps row `#INV-2047` mid-scroll and displays only 4 tabs (`Darshan`, `Stock`, `Fatafat`, `Andaza`) with **no "More" sheet trigger** (contradicts the master spec).
3. **`fatafat_bill_1._main_pos_billing_workspace/screen.png`:**
   - Category pills row cuts off `"Home..."` horizontally without clear scroll affordance.
   - Contains mock simulator buttons (`Simulate: Amul Milk | Out of Stock | Not Found`) — **must be stripped in production**.
4. **`super_admin_1._platform_overview/screen.png`:** Displays mock `"Sample Demo Data"` indicator — reminds engineering never to ship placeholder metrics pretending to be live.

### 6.3 Structural & Terminology Inconsistencies

- **Misleading directory names:** 4 `Mera Plan` screens live in flat `.html`-suffixed root directories (`billingpayments.html/`, `gstinvoices.html/`, `paymenthistory.html/`, `usagelimits.html/`) instead of `mera_plan_*`. Similarly, 10 `Settings` screens use flat `.html`-suffixed folder names.
- **Naming drift:**
  - Sidebar says `"My Plan"` while screen titles say `"Mera Plan"`.
  - Sidebar shows `"Dukaan Insights"` separately from `"Smart Andaza"` (mapped to analytics sub-pages of _Smart Andaza_ — confirm whether they should be one collapsible section).
  - Sidebar says `"Customers"` while module titles say `"Customers & Khata"` / `"Grahak"`.
- **Sidebar width drift:** `86` screens use `w-64` (`256px`), `10` use `w-60` (`240px`), `1` uses `w-20` (`80px`), while the master spec specifies **`248px` expanded / `72px` collapsed**.
- **Font-size drift:** `JetBrains Mono` font weights vary across 8 files; `2` files use sub-`12px` text (`text-[10px]` / `text-[11px]`).
- **Missing product/error states:** Across all 97 body HTMLs, `animate-pulse`/`skeleton` appears in **0 files**, explicit empty states in **2 files**, explicit error states in **1 file**, and retry UI in **5 files** (`toast` appears in 35 files). Engineering must design reusable loading, empty, error, retry, offline, and permission-denied states.
- **No dedicated mobile/tablet exports** for POS, Inventory, Purchases, Customers & Khata, Smart Andaza, Meri Team, Mera Plan, Settings, or Super Admin.
- **No dedicated standalone error/system pages:** Missing `404 Not Found`, `403 Access Denied`, `Session Expired`, `Maintenance`, and `Offline POS` screens.

### 6.4 Mockup-vs-Blueprint Scope Caution

Do **not** assume a feature is approved for MVP just because a Stitch screen exists. Comparing `design_reference/` against `DukaanIQ_Product_Architecture_Blueprint_v1.pdf`:

- **Customers & Khata (11 screens)**, **Attendance & Shifts (`meri_team_6`)**, **Staff Performance (`meri_team_8`)**, **AI Business Assistant (`smart_andaza_9`)**, and **Seasonal/Festival Insights (`smart_andaza_8`)** extend beyond the blueprint's strict Release 1 scope and should be phased explicitly after core operational loops are reliable.
