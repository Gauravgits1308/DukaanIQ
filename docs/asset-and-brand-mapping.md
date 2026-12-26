# DukaanIQ — Asset & Brand Mapping

> **Source Assets Inspected:**
>
> - [Product_Logo.png](file:///Users/gauravgupta/Desktop/DukaanIQ/Product_Logo.png) (root, 1.5 MB — master brand board)
> - `design_reference/product_logo_0280d8.png/screen.png` (identical brand board inside Stitch export)
> - `design_reference/dukaaniq_interactive_master_design_system/images/image_1.png` (identical brand board copy)
> - **5 unique PNG assets** embedded as base64 `data:image/png;base64,...` **533 times** across the 97 HTML exports

---

## 1. Complete Logo Sheet Variants (Do NOT Use Full Sheet as a Single Logo)

The master brand board (`Product_Logo.png`) contains **5 distinct official lockups/marks**:

1. **Primary Horizontal Lockup (Light Background)** — Forest Green `D` monogram with Saffron/Ivory awning + `Dukaan` (Forest Green) + `IQ` (Saffron).
2. **Primary Horizontal Lockup (Dark Background)** — White `D` monogram with Saffron awning + `Dukaan` (White) + `IQ` (Saffron) on deep Forest Green / Charcoal.
3. **Brand Symbol (`D` Monogram)** — Standalone `D` + shop awning icon (light and dark variants).
4. **App Icon (`32×32` and up)** — `D` monogram centered inside a rounded Forest Green square container.
5. **Monochrome Version (Single Color)** — Charcoal single-color mark + wordmark for receipts, thermal printers, and watermarks.

---

## 2. Exact Embedded Base64 PNG Assets Found in Stitch HTML

| Embedded Asset | Dimensions   |   Approx. Base64 Size | Times Embedded | `alt` / Usage in Stitch            | Intended Real Variant                                                       |
| -------------- | ------------ | --------------------: | -------------: | ---------------------------------- | --------------------------------------------------------------------------- |
| PNG #1         | `1105 × 250` | ~381 KB (~285 KB raw) |             95 | `dark:hidden` (`h-7 sm:h-8`)       | Light-background horizontal lockup                                          |
| PNG #2         | `553 × 115`  |   ~62 KB (~46 KB raw) |             95 | `hidden dark:block` (`h-7 sm:h-8`) | Dark-background horizontal lockup                                           |
| PNG #3         | `202 × 169`  |   ~55 KB (~41 KB raw) |            171 | `dark:hidden` (`h-7`)              | Light-background `D` monogram                                               |
| PNG #4         | `131 × 115`  |   ~21 KB (~16 KB raw) |            170 | `hidden dark:block` (`h-7`)        | Dark-background `D` monogram                                                |
| PNG #5         | `203 × 187`  |   ~62 KB (~46 KB raw) |              2 | `alt="Logo"` (`h-7 w-7`)           | Receipt / invoice compact logo (`billinginvoicesettings`, `fatafat_bill_3`) |

> **Performance finding:** Embedding those PNGs inline inflated each Stitch HTML screen to `470 KB – 720 KB`! In React/Vite, extract and optimize each variant **once** into static files under `client/src/assets/brand/` (or `client/public/` for favicon/manifest icons) so browsers cache them across every page.

---

## 3. Logo Variant → UI Surface Mapping

| UI Surface                                        | Recommended Variant                                   | Theme Behavior                                                   | Notes                                                  |
| ------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| Desktop Expanded Sidebar (`248px`)                | Horizontal Lockup (`D` + `DukaanIQ`)                  | Light lockup on Light; Dark lockup on Dark                       | Keep generous clear space (`>= 12px`)                  |
| Desktop Collapsed Sidebar (`72px`)                | Brand Symbol (`D` Monogram)                           | Light monogram on Light; Dark monogram on Dark                   | Center inside `40×40` container; add tooltip           |
| Mobile Top Navigation Header                      | Brand Symbol (`D` Monogram)                           | Light/Dark monogram matching header surface                      | Matches `dukaan_darshan_mobile_dashboard`              |
| Welcome, Login, Register, Reset, Onboarding       | Primary Horizontal Lockup (larger)                    | Light/Dark lockup matching card/panel surface                    | Never stretch or distort aspect ratio                  |
| Super Admin Sidebar                               | Horizontal Lockup + `"Platform Control Layer"` badge  | Light/Dark lockup                                                | Clearly separate platform context from shop workspaces |
| Favicon (`16×16`, `32×32`, `180×180` Apple Touch) | App Icon (rounded Forest Green square + `D` monogram) | Always Forest Green tile (works on both light/dark browser tabs) | Export square PNGs + `.ico` into `client/public/`      |
| Thermal Receipts, GST Invoices, PDF Exports       | Monochrome Version (single color)                     | Single color (black/charcoal on white)                           | High print legibility on low-DPI thermal printers      |
| PWA / App Manifest Icons (`192×192`, `512×512`)   | App Icon                                              | Forest Green background `#145A43`                                | Future-ready for installable web app                   |

### Strict Brand Asset Rules

- **Do not** render `Product_Logo.png` directly inside UI headers or login screens (it is the full brand-board sheet with labels and borders).
- **Do not** redraw, recolor, apply drop-shadows/gradients, or distort the aspect ratio of the official logo lockups.
- **Keep** `Product_Logo.png` at repo root untouched as the source of truth.

---

## 4. Iconography Audit

- Stitch uses **`Material Symbols Outlined`** (`wght 100..700, FILL 0..1`) via Google Fonts across all 97 screens.
- Total **unique icon glyphs used:** **131**.
- **Top recurring icons:** `inventory_2` (155), `dashboard` (150), `point_of_sale` (144), `storefront` (99), `light_mode` (98), `settings` (98), `dark_mode` (97), `desktop_windows` (97), `auto_awesome` (95), `workspace_premium` (92), `dock_to_right` (86), `shopping_cart` (85), `groups` (85), `category` (84), `badge` (82), `local_shipping` (75), `bar_chart` (75), `logout` (73), `unfold_more` (60), `check` (58).
- **Implementation trade-off:**
  - _Option A — `lucide-react` (recommended for production perf):_ Tree-shakes to only the used icons as inline SVGs, works 100% offline/on slow store networks, no extra font download.
  - _Option B — Material Symbols font:_ Exact glyph parity with Stitch mockups, but requires subsetting or downloading a large variable icon font.

---

## 5. Font Assets

| Family                 | Weights Needed             | Purpose                                                 |
| ---------------------- | -------------------------- | ------------------------------------------------------- |
| `Inter`                | `400`, `500`, `600`, `700` | Primary Latin UI typography                             |
| `Noto Sans Devanagari` | `400`, `500`, `600`, `700` | Hindi UI typography (vertical clearance for matras)     |
| `JetBrains Mono`       | `400`, `500`, `600`, `700` | SKUs, GSTINs, invoice numbers, `tabular-nums` alignment |

> **Offline/India reliability tip:** Prefer bundling fonts via `@fontsource` (or self-hosted `.woff2` files) rather than relying solely on Google Fonts CDN, so kirana stores on slow or intermittent internet still render crisp Hindi and English typography.

---

## 6. Broken / Notable Asset References Found in Stitch

| File                                                  | Reference                         | Finding                                                                                                                                  |
| ----------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `dukaaniq_master_design_system.md`                    | `uploads/product_logo-0280d8.png` | Original upload path does not exist; actual file is `design_reference/product_logo_0280d8.png/screen.png` (and root `Product_Logo.png`). |
| `dukaaniq_master_design_system.md`                    | `@components/*.html`              | Referenced sticker-sheet directory does not exist in the export.                                                                         |
| `dukaaniq_interactive_master_design_system/code.html` | `images/image_1.png`              | Resolves correctly to `design_reference/dukaaniq_interactive_master_design_system/images/image_1.png` (duplicate of brand board).        |
| `mera_stock_3._add_product/code.html`                 | `${ev.target.result}`             | Valid JS template literal inside inline `FileReader` upload preview script (not a broken image).                                         |
