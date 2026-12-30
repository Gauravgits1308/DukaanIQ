# DukaanIQ — Phase 21C: Staff Lifecycle APIs, Invitations & Immediate Session Revocation

**Checkpoint:** Phase 21C (Third checkpoint of Phase 21 — `Meri Team`)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Scope:** Staff listing/detail, invitation create/list/preview/accept/revoke, role changes, access revocation, immediate shop-specific session invalidation, `AuditLog` integration, integration tests, and documentation. _(No frontend screens, shifts, cash drawers, email/SMS/OTP delivery, billing, or Super Admin.)_

---

## 1. API Route Inventory

Mounted in [app.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/app.ts):

### Shop-Scoped Staff Router (`/api/v1/shops/:shopId/staff`)

All routes pass through `authenticate` → `requireShopMembership` (enforcing live membership and Phase 21A `SHOP_SUSPENDED` blocking) → `authorize('staff.read')` + centralized `canManageStaffRole(actorRole, targetRole)`.

| Method  | Path                                | Access                                                | Purpose                                                                                                           |
| :------ | :---------------------------------- | :---------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/`                                 | Owner, Manager                                        | Paginated staff directory (`status?: ACTIVE\|REVOKED`, batch-fetched safe user projection, zero N+1).             |
| `GET`   | `/:membershipId`                    | Owner, Manager                                        | Safe single membership summary (non-leaking `404` for cross-shop IDs).                                            |
| `GET`   | `/invitations`                      | Owner, Manager                                        | Paginated invitation list (expired `PENDING` rows surfaced as `EXPIRED`; never exposes `tokenHash` or raw token). |
| `POST`  | `/invitations`                      | Owner (`MANAGER`/`CASHIER`), Manager (`CASHIER` only) | Creates 7-day invitation, returns one-time `inviteUrl` with `manualShareOnly: true`.                              |
| `POST`  | `/invitations/:invitationId/revoke` | Owner (`MANAGER`/`CASHIER`), Manager (`CASHIER` only) | Revokes valid `PENDING` invite (transitions expired `PENDING` to `EXPIRED`); idempotent no-op on repeat.          |
| `PATCH` | `/:membershipId/role`               | Owner (`MANAGER`/`CASHIER`), Manager (`CASHIER` only) | Updates active membership role (protects `SHOP_OWNER`, blocks self-change & revoked memberships).                 |
| `POST`  | `/:membershipId/revoke`             | Owner (`MANAGER`/`CASHIER`), Manager (`CASHIER` only) | Revokes active membership (`status: 'REVOKED'`, sets `revokedAt`/`revokedBy`); idempotent no-op on repeat.        |

### Public Preview & Authenticated Acceptance Router (`/api/v1/staff-invitations`)

Both routes are rate-limited with `createAuthRateLimiter()`.

| Method | Path       | Access                             | Purpose                                                                                                                                                                                                                                                                                                                                                                                             |
| :----- | :--------- | :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/preview` | Public                             | Safe minimal preview accepting `{ token }` in request body (`shopName`, `role`, `maskedEmail`, `status: 'PENDING'`, `expiresAt`). Query-string `GET /preview?token=...` is **not** supported (`404`) so raw tokens never leak into access logs, browser history, or referrers. Returns consistent `400 STAFF_INVITATION_INVALID` for invalid, expired, revoked, accepted, or suspended-shop tokens. |
| `POST` | `/accept`  | Authenticated + **verified email** | Atomically claims `PENDING`, non-expired token, verifies `user.emailVerifiedAt` and email match, creates or reactivates `ShopMembership`, and logs `STAFF_INVITATION_ACCEPTED`.                                                                                                                                                                                                                     |

---

## 2. RBAC Enforcement Matrix

`staff.manage` remains Owner-only (preserving `auth-shop-rbac.test.ts`). Role-scoped lifecycle rules are enforced centrally via `canManageStaffRole(actorRole, targetRole)` in [permissions.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/rbac/permissions.ts):

- **`SHOP_OWNER`:** View team/detail/invitations; invite, revoke, and change role between `MANAGER` and `CASHIER`. Cannot modify/revoke own membership or any `SHOP_OWNER`, and cannot invite a second `SHOP_OWNER`.
- **`MANAGER`:** View team/detail/invitations; invite, revoke, and act on `CASHIER` only. Cannot invite, promote to, modify, or revoke `MANAGER` or `SHOP_OWNER`, and cannot revoke self.
- **`CASHIER`:** Denied `403` on every `/api/v1/shops/:shopId/staff/*` endpoint.

---

## 3. Invitation Lifecycle, Expiry & Token Security

- **Expiry:** `STAFF_INVITATION_TTL_DAYS = 7` (not client-configurable).
- **Token generation:** Reuses `generateStaffInvitationToken()` / `hashStaffInvitationToken()` (256-bit CSPRNG `base64url` + SHA-256 hex digest).
- **One-time display:** `inviteUrl` uses `${env.allowedOrigins[0]}/invite/${rawToken}` (no hardcoded production domain) and is returned **only** in the `201` creation response. Raw tokens are never persisted, logged, audited, or re-exposed.
- **Duplicate/expired replacement:** Inside `runInStrictTransaction`, an existing valid `PENDING` invite returns `409 STAFF_INVITATION_EXISTS`. An expired `PENDING` invite is transitioned to `EXPIRED` (history retained) before inserting the replacement. `E11000` races map cleanly to `409 STAFF_INVITATION_EXISTS`.
- **Revoke on expired invite:** Transitions the expired `PENDING` invite to `EXPIRED` inside a committed transaction first, then returns `409 STAFF_INVITATION_INVALID` (never marks an expired invite `REVOKED`).

---

## 4. Acceptance Identity Verification & Membership Reactivation

- Checks `Boolean(user.emailVerifiedAt)` strictly from `UserModel` (`403 EMAIL_NOT_VERIFIED` if unverified).
- Checks `user.email.toLowerCase() === invitation.email.toLowerCase()` (`403 INVITATION_EMAIL_MISMATCH` otherwise).
- Atomically claims `{ _id, status: 'PENDING', expiresAt: { $gt: now } }` inside `runInStrictTransaction`, preventing concurrent double acceptance.
- If an `ACTIVE` membership exists, rejects with `409 MEMBERSHIP_ALREADY_ACTIVE` (never silently overwrites role).
- If a `REVOKED` membership exists, safely reactivates it with the newly invited role and clears `revokedAt`/`revokedBy`.

---

## 5. Immediate Shop-Specific Session Invalidation

No authentication redesign was needed because Phase 15 already uses minimal JWT claims (`sub`, `sid` — **no** `role`, `shopId`, or `permissions` embedded):

1. `authenticate.ts` validates `AuthSession` live on every request (rejecting revoked/expired sessions immediately).
2. `requireShopMembership.ts` queries `ShopMembershipModel.findOne({ userId, shopId, status: 'ACTIVE' })` and computes `permissions` fresh from MongoDB on every request.
3. Therefore:
   - **Access revocation** (`status: 'REVOKED'`) immediately blocks both **existing access tokens** and **refreshed sessions** from accessing that shop (`403 MEMBERSHIP_REQUIRED`), while keeping the same user's access to other active shops **100% intact** and removing the revoked shop from `/auth/refresh` and `/auth/me` payloads.
   - **Role changes** immediately apply the new role and permission set on the very next request with any previously issued access token.
4. `UserModel` records are never deleted.

---

## 6. AuditLog Integration & Error Codes

Every successful state transition writes **exactly one** append-only `AuditLog` entry inside the same `runInStrictTransaction` as the business mutation:

- `STAFF_INVITATION_CREATED` (`invitationId`, `invitedEmail`, `invitedRole`, `expiresAt`)
- `STAFF_INVITATION_REVOKED` (`invitationId`, `invitedEmail`, `invitedRole`)
- `STAFF_INVITATION_ACCEPTED` (`invitationId`, `membershipId`, `invitedRole`, `membershipAction`)
- `STAFF_ROLE_CHANGED` (`membershipId`, `previousRole`, `newRole`)
- `STAFF_ACCESS_REVOKED` (`membershipId`, `previousRole`, `previousStatus`, `newStatus`)

No raw token, token hash, password, cookie, OTP, or session token is ever included.

**Added API Error Codes ([api.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/api.ts)):**
`MEMBERSHIP_ALREADY_ACTIVE`, `STAFF_INVITATION_INVALID`, `STAFF_INVITATION_EXISTS`, `EMAIL_NOT_VERIFIED`, `INVITATION_EMAIL_MISMATCH`, `SELF_ACTION_NOT_ALLOWED`, `OWNER_PROTECTED`.

---

## 7. Known Limitations

- Automated email verification delivery is not configured (`emailDeliveryConfigured: false`), so newly registered accounts have `emailVerifiedAt: null` until verified through a future verification workflow. The acceptance check strictly enforces `emailVerifiedAt` rather than weakening security.
- Staff invite links are manually copyable (`manualShareOnly: true`); no email/SMS/WhatsApp delivery exists yet.
- Pre-existing unrelated Prettier drift remains untouched in `server/src/modules/customers/customers-aging.service.ts`.

---

## 8. Verification Summary

- Test suite: [phase-21c-staff-apis.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-21c-staff-apis.test.ts).
- **Quality gates (verified):**
  - `npm test -w @dukaaniq/server`: **24/24 test files, 182/182 tests passed** (`41.08s`), including [phase-21c-staff-apis.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-21c-staff-apis.test.ts) (`7/7`), [phase-21b-staff-models.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-21b-staff-models.test.ts) (`7/7`), and [phase-21a-foundation.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-21a-foundation.test.ts) (`6/6`).
  - `npm test -w @dukaaniq/client`: **11/11 test files, 65/65 tests passed** (`3.90s`).
  - `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check`: **all exit `0`**.
  - Prettier on all 10 Phase 21C files: **passed**.
  - Global `npm run format:check`: **exit `1`** solely due to untouched pre-existing indentation drift in `server/src/modules/customers/customers-aging.service.ts` (lines `489–508` and `1087`).
