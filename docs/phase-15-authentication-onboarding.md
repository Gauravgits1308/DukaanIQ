# DukaanIQ — Phase 15: Authentication & Onboarding (Full-Stack)

> **Status:** Complete vertical slice implemented & verified  
> **Date:** 26/12/2026 (IST)  
> **Scope strictly respected:** No inventory, POS, purchases, Customer Khata, Razorpay, forecasting, Super Admin dashboard, Google OAuth, or phone OTP implemented.

---

## 1. Stitch Screen-to-Route Mapping

Inspected all 8 Auth & Onboarding references (`design_reference/1.*` through `8.*`) and corresponding `screen.png` previews:

| Stitch Reference                    | Route                                            | React Component                                       | Guard                     |
| ----------------------------------- | ------------------------------------------------ | ----------------------------------------------------- | ------------------------- |
| `1._welcome_dukaaniq`               | `/welcome`                                       | `WelcomePage`                                         | Public                    |
| `2._registration_dukaaniq`          | `/auth/register`                                 | `RegisterPage`                                        | `RedirectIfAuthenticated` |
| `3._verification_otp_dukaaniq`      | `/auth/verify`                                   | `VerifyPage` _(honest dev notice; no fake OTP/email)_ | `RequireAuth`             |
| `4._sign_in_dukaaniq`               | `/auth/login`                                    | `LoginPage` _(no fake Google OAuth button)_           | `RedirectIfAuthenticated` |
| `5._forgot_reset_password_dukaaniq` | `/auth/forgot-password` & `/auth/reset-password` | `ForgotPasswordPage`, `ResetPasswordPage`             | Public                    |
| `6._shop_creation_dukaaniq`         | `/onboarding/shop`                               | `ShopCreationPage`                                    | `RequireAuth`             |
| `7._business_setup_dukaaniq`        | `/onboarding/business-setup`                     | `BusinessSetupPage`                                   | `RequireAuth`             |
| `8._onboarding_complete_dukaaniq`   | `/onboarding/complete`                           | `OnboardingCompletePage`                              | `RequireAuth`             |

---

## 2. Database Models & Relationships (Mongoose 9)

1. **`User` (`users`):** `name`, `email` (unique lowercase), `phone` (optional, unique partial index when string), `passwordHash` (`select: false`, stripped in `toJSON`), `accountStatus` (`ACTIVE | SUSPENDED`), `emailVerifiedAt`, `phoneVerifiedAt`, timestamps.
2. **`Shop` (`shops`):** `name`, `slug` (unique), `ownerUserId` (ref `User`, indexed), `shopType`, `businessCategory`, `contactPhone`, `contactEmail`, `address`, `city`, `state`, `pincode` (6-digit regex), `gstin` (optional), `billingPreference`, `taxConfig`, `currency` (`INR`), `openingHours`, `weeklySchedule`, `onboardingStatus` (`INCOMPLETE | COMPLETED`), `status` (`ACTIVE | SUSPENDED`), timestamps.
3. **`ShopMembership` (`shopMemberships`):** `userId`, `shopId`, `role` (`SHOP_OWNER | MANAGER | CASHIER`), `status` (`ACTIVE | REVOKED`), unique compound index `{ userId: 1, shopId: 1 }`, lookup index `{ shopId: 1, status: 1, role: 1 }`.
4. **`AuthSession` (`authSessions`):** `userId`, `tokenHash` (unique SHA-256), `tokenFamilyId` (indexed), `expiresAt` (TTL index), `revokedAt`, `replacedBySessionId`, `rememberMe`, `userAgent`, `ipAddress`.
5. **`PasswordResetToken` (`passwordResetTokens`):** `userId`, `tokenHash` (unique SHA-256), `expiresAt` (TTL index), `usedAt`.

One user may belong to multiple shops through `ShopMembership`. Ownership is never inferred from client payloads.

---

## 3. Authentication Strategy & Flow

- **Password hashing:** Built-in Node.js `crypto.scrypt` with random 16-byte salt and constant-time `crypto.timingSafeEqual` (zero native C++ addon compilation friction; formatted as `scrypt$<saltHex>$<hashHex>` for future algorithm migration).
- **Access token:** Short-lived HS256 JWT (`jose`, default `15m`) carrying **only `{ sub, sid }`** — zero roles or `shopId` embedded, so revocations and role changes take effect immediately. Stored strictly **in memory** inside `AuthProvider`.
- **Refresh token:** 32-byte cryptographically random opaque token stored **only as SHA-256 hash** in `authSessions` and delivered via `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` (production) cookie (`dukaaniq_rt`).
- **Rotation & replay defense:** Every `POST /api/v1/auth/refresh` revokes the used session and creates a replacement in the same `tokenFamilyId`. Replaying an already-revoked token **revokes the entire token family immediately**.
- **Password reset:** Non-enumerating `forgot-password` endpoint persists a hashed 30-minute token only for active accounts; `reset-password` updates the password hash and revokes all active user sessions.

---

## 4. API Endpoints

### Auth (`/api/v1/auth`)

- `POST /register` — Create user, open session, set refresh cookie (`201`). Rate-limited.
- `POST /login` — Verify credentials (generic `401` to prevent enumeration), check suspension (`403`). Rate-limited.
- `POST /refresh` — Rotate refresh token cookie + issue fresh access JWT (`200` / `401`). Rate-limited.
- `POST /logout` — Revoke current session and clear cookie (`200`).
- `GET /me` — Authenticated user profile + active shop memberships (`200`).
- `POST /forgot-password` — Non-enumerating reset-token creation; explicitly returns `emailDeliveryConfigured: false`.
- `POST /reset-password` — Validate hashed token, update password, revoke all sessions (`200`).

### Shops & RBAC (`/api/v1/shops`)

- `POST /` — Atomically create `Shop` + `SHOP_OWNER` `ShopMembership` (MongoDB multi-document transaction on replica sets; compensating rollback fallback on standalone MongoDB).
- `GET /` — List all active shops & memberships for the authenticated user.
- `GET /:shopId` — Verified via `requireShopMembership` + `authorize('shop.read')`.
- `GET /:shopId/membership` — Returns caller's resolved role & permissions for `:shopId`.
- `PATCH /:shopId/onboarding` — Update onboarding status (`authorize('shop.update')`).
- `GET /:shopId/permissions/{reports,staff-manage,pos-sell}` — RBAC verification probe endpoints.

---

## 5. RBAC Permission Matrix

| Permission            | `SHOP_OWNER` | `MANAGER` | `CASHIER` |
| --------------------- | :----------: | :-------: | :-------: |
| `dashboard.read`      |     Yes      |    Yes    |    Yes    |
| `shop.read`           |     Yes      |    Yes    |    Yes    |
| `shop.update`         |     Yes      |    No     |    No     |
| `staff.read`          |     Yes      |    Yes    |    No     |
| `staff.manage`        |     Yes      |    No     |    No     |
| `inventory.read`      |     Yes      |    Yes    |    Yes    |
| `inventory.manage`    |     Yes      |    Yes    |    No     |
| `purchases.read`      |     Yes      |    Yes    |    No     |
| `purchases.manage`    |     Yes      |    Yes    |    No     |
| `pos.read`            |     Yes      |    Yes    |    Yes    |
| `pos.sell`            |     Yes      |    Yes    |    Yes    |
| `sales.read`          |     Yes      |    Yes    |    Yes    |
| `customers.read`      |     Yes      |    Yes    |    Yes    |
| `customers.manage`    |     Yes      |    Yes    |    No     |
| `reports.read`        |     Yes      |    Yes    |    No     |
| `subscription.read`   |     Yes      |    Yes    |    No     |
| `subscription.manage` |     Yes      |    No     |    No     |

Super Admin remains a separate platform-level boundary (never modeled as a shop role).

---

## 6. Tenant Isolation Strategy

Every `/api/v1/shops/:shopId/*` endpoint passes through:
`authenticate` → `requireShopMembership` → `authorize(permission)`.

1. Validates JWT + active DB session + non-suspended user.
2. Validates `shopId` ObjectId and existence.
3. Loads `{ userId, shopId, status: 'ACTIVE' }` directly from `shopMemberships`.
4. Attaches `req.tenant` (`shopId`, `membershipId`, `role`, `permissions`).

Client-supplied `role`, `ownerUserId`, or unverified `shopId` values are never trusted.

---

## 7. Required Environment Variables (`server/.env.example`)

- `MONGODB_URI` — required in production and to use Auth/Shop APIs.
- `CLIENT_ORIGIN` — required in production (no wildcard `*`).
- `JWT_ACCESS_SECRET` — min 32 chars, required in production (ephemeral per-boot secret in dev only, never hardcoded).
- `ACCESS_TOKEN_TTL_SECONDS` (`900`), `REFRESH_TOKEN_TTL_DAYS` (`7`), `REMEMBER_ME_REFRESH_TTL_DAYS` (`30`), `COOKIE_DOMAIN` (optional), `RATE_LIMIT_WINDOW_MS` (`900000`), `RATE_LIMIT_MAX_AUTH` (`30`).

---

## 8. Test & Verification Results

- **Backend integration tests (`server/tests/auth-shop-rbac.test.ts`, real MongoDB via `mongodb-memory-server`):** **10/10 passed** (registration, cookie flags, duplicate email, login + non-enumeration, suspended login, logout revocation, refresh rotation + family replay revocation, expired sessions, atomic multi-shop creation + onboarding status update, cross-tenant denial + invalid `shopId` + revoked membership, and `SHOP_OWNER`/`MANAGER`/`CASHIER` RBAC enforcement).
- **Frontend tests (`client/tests/auth-onboarding.test.tsx`, Vitest + React Testing Library):** Verified in final completion output.
- **Security audit (`npm audit`):** **`0 vulnerabilities`**.
- **Static checks (`typecheck`, `lint`, `format:check`, `build`):** Verified in final completion output.

---

## 9. Known Limitations & Next Phase

- **Email / OTP delivery not yet configured:** `emailDeliveryConfigured` and `phoneOtpConfigured` are explicitly `false`; verification & reset flows honestly communicate this instead of simulating delivery.
- **No Google OAuth / Phone OTP** in Phase 15 (deferred intentionally).
- **Standalone MongoDB warning:** Multi-document transactions require a replica set (Atlas or local replica set); standalone deployments automatically use the compensating rollback path in `shop.service.ts`.
- **Interactive browser click-through** requires Chrome DevTools remote debugging (`chrome://inspect/#remote-debugging`) to be enabled on this machine.
- **Recommended next phase:** **Phase 16 — Core Inventory & Product Catalogue (`Mera Stock`)** vertical slice (products, categories, units, opening stock, immutable stock movement ledger, balances, and low-stock management).

---

## 10. Visual Design Correction, Quality Audit & Git Commit Readiness

### 10.1 Exact Root Cause of Welcome Page Background Discrepancy

- In `client/src/index.css`, `:root` previously defined `--color-background: #f8f6ef;` (and all semantic `--color-*` variables), and Tailwind v4's `@theme inline` block also declared `--color-background: var(--color-background);`.
- In compiled CSS, Tailwind v4 emitted **self-referential CSS custom properties** (`--color-background: var(--color-background)`), creating a CSS Variables dependency cycle. Per CSS Variables Level 1, cyclic custom properties become **invalid at computed-value time**, turning `bg-background`, `bg-surface`, `bg-primary`, `bg-primary-container`, `bg-secondary-container`, `border-outline-variant`, `text-on-surface`, and status colors transparent/invalid!
- **Fix applied:** Renamed all source variables in `:root` and `.dark` to `--dq-*` (`--dq-background: #f8f6ef` / `#131915`, `--dq-surface: #ffffff` / `#1a221d`, etc.) and mapped `@theme inline` `--color-*` tokens to `var(--dq-*)`. Verified in compiled `client/dist/assets/index-*.css`:
  - `.bg-background { background-color: var(--dq-background) }` (`#f8f6ef` light / `#131915` dark)
  - `.bg-surface { background-color: var(--dq-surface) }` (`#fff` light / `#1a221d` dark)
  - `.bg-primary { background-color: var(--dq-primary) }` (`#145a43` light / `#63b995` dark)
  - Zero circular custom properties remain.

### 10.2 Additional Visual Corrections Applied

1. **`AuthBackdrop.tsx` (new):** Restored the exact subtle full-viewport Stitch ambient SVG background (dot grid matrix, soft Forest Green/Saffron curves, circular arcs, delicate kirana line-art motifs) shared by all 8 Auth & Onboarding screens.
2. **`AuthLayout.tsx`:** Removed extra bottom footer (not present in any of the 8 Stitch Auth/Onboarding references), constrained header inner container to `max-w-6xl mx-auto`, and matched `bg-surface/90 backdrop-blur-sm`.
3. **`WelcomeHeroIllustration.tsx` (new) & `WelcomePage.tsx`:** Added the exact Stitch editorial kirana-store SVG illustration (mapped to cycle-free semantic light/dark classes), added `auto_awesome` icon inside the Saffron badge, and aligned spacing/typography/feature cards to `1._welcome_dukaaniq`.
4. **Card padding conflict fixed across all 8 Auth & Onboarding pages:** Passed `padded={false}` on `<Card>` wherever custom `p-6 sm:p-8` / `p-3.5` padding was specified so `Card`'s default `p-5` cannot override custom padding in Tailwind v4.

### 10.3 Screens Reviewed Against Stitch References

All 8 screens inspected and aligned:

1. `1._welcome_dukaaniq` → `/welcome` (fixed background tokens, backdrop SVG, hero illustration, badge icon, removed footer, card padding)
2. `2._registration_dukaaniq` → `/auth/register` (fixed background tokens, backdrop SVG, card padding; keeps honest email+password auth)
3. `3._verification_otp_dukaaniq` → `/auth/verify` (fixed tokens, backdrop SVG, card padding; keeps honest dev notice — no fake OTP)
4. `4._sign_in_dukaaniq` → `/auth/login` (fixed tokens, backdrop SVG, card padding; no fake Google OAuth button)
5. `5._forgot_reset_password_dukaaniq` → `/auth/forgot-password` & `/auth/reset-password` (fixed tokens, backdrop SVG, card padding)
6. `6._shop_creation_dukaaniq` → `/onboarding/shop` (fixed tokens, backdrop SVG, card padding)
7. `7._business_setup_dukaaniq` → `/onboarding/business-setup` (fixed tokens, backdrop SVG, card padding)
8. `8._onboarding_complete_dukaaniq` → `/onboarding/complete` (fixed tokens, backdrop SVG, card padding)

### 10.4 Regression & Verification Results

- `npm run typecheck` — **passed** (`@dukaaniq/contracts`, `server`, `client`)
- `npm run lint` — **passed** (`0 errors, 0 warnings`)
- `npm run format:check` — **passed**
- `npm run build` — **passed** (`vite build` in `2.60s`)
- `npm audit` — **`found 0 vulnerabilities`**
- Backend tests (`server/tests/auth-shop-rbac.test.ts`) — **10/10 passed** (auth lifecycle, refresh rotation + family replay revocation, logout, suspended/expired sessions, atomic shop creation, multi-shop, cross-tenant denial, revoked membership, RBAC)
- Frontend tests (`client/tests/auth-onboarding.test.tsx`) — **3/3 passed** (registration validation, login API errors, multi-step onboarding state preservation & completion redirect)
- **Honest verification gap:** Live browser click-through across viewports (`1440px–360px`) was not executed here because Chrome DevTools remote debugging (`DevToolsActivePort`) is not enabled on this machine; compiled CSS tokens and responsive Tailwind classes were verified statically and via jsdom tests.

### 10.5 Git Commit Readiness Findings

- `git diff --check`: **clean** (zero whitespace/conflict markers).
- `.env` files: **none present** (only `.env.example` templates).
- Secrets scan: **no hardcoded keys, passwords, JWT secrets, or production DB URIs found**.
- Unrelated / generated files: `node_modules/`, `dist/`, `.venv/`, and local assets properly ignored. `design_reference/` remains untouched.
- **No `git add`, `git commit`, or `git push` executed** — awaiting user approval.
