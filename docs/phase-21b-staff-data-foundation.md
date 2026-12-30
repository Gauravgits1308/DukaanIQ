# DukaanIQ — Phase 21B: Staff Models, Indexes, Invitation Security & AuditLog Foundation

**Checkpoint:** Phase 21B (Second checkpoint of Phase 21 — `Meri Team`)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Baseline:** `main` @ `f967fe5` + approved Phase 21A working tree
**Scope:** Persistence models, token security helpers, append-only `AuditLog`, shared contracts, indexes, replica-set model tests, and documentation. _(No staff APIs, invitation endpoints, shifts, or frontend screens.)_

---

## 1. Existing Architecture Discovered

- Identity and membership already exist via `UserModel` (`server/src/modules/users/user.model.ts`) and `ShopMembershipModel` (`server/src/modules/shops/shopMembership.model.ts`).
- `ShopMembershipModel` already supports `userId`, `shopId`, `role` (`SHOP_OWNER | MANAGER | CASHIER`), `status` (`ACTIVE | REVOKED`), timestamps, unique `{ userId: 1, shopId: 1 }`, and `{ shopId: 1, status: 1, role: 1 }`.
- Opaque CSPRNG token generation and SHA-256 deterministic lookup hashing already exist in [tokens.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/shared/security/tokens.ts) (`generateOpaqueToken`, `hashOpaqueToken`).
- Bulk-write immutability inspection already exists in [immutability.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/immutability.ts) (`findBulkWriteViolation`).
- No `StaffInvitation` or centralized `AuditLog` model existed prior to Phase 21B.

No parallel identity or membership system was created; `ShopMembershipModel` was extended additively.

---

## 2. `ShopMembership` Lifecycle Design

Extended [shopMembership.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/shops/shopMembership.model.ts) additively with:

- `revokedAt: Date | null` (default `null`)
- `revokedBy: ObjectId | null` (`ref: 'User'`, default `null`)

Invariants enforced:

- `ACTIVE` memberships cannot carry `revokedAt` or `revokedBy` metadata (`pre('validate')`).
- Existing unique index `{ userId: 1, shopId: 1 }` prevents duplicate memberships for the same user+shop across role changes, revocations, or reactivations while allowing multi-shop membership.
- Hard deletion (`deleteOne`, `deleteMany`, `findOneAndDelete`) is blocked so access history is retained by setting `status: 'REVOKED'`.

---

## 3. `StaffInvitation` Model & Statuses

Created [staffInvitation.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staffInvitation.model.ts) (`staffInvitations` collection):

- **Fields:** `shopId`, normalized lowercase `email`, `role` (`MANAGER | CASHIER` only — `SHOP_OWNER` is rejected at both schema and contract layers), `tokenHash` (`select: false`, 64-char lowercase hex), `status` (`PENDING | ACCEPTED | REVOKED | EXPIRED`), `expiresAt`, `invitedBy`, `acceptedBy`, `acceptedAt`, `revokedBy`, `revokedAt`, `timestamps: true`.
- **Lifecycle validation:** `PENDING` cannot hold `acceptedAt`/`revokedAt`; `ACCEPTED` requires `acceptedBy`+`acceptedAt`; `REVOKED` requires `revokedBy`+`revokedAt`.
- **Deletion protection:** `deleteOne`, `deleteMany`, and `findOneAndDelete` throw errors so invitation history is preserved.

---

## 4. Token Generation & Hashing

Created [invitationToken.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/invitationToken.ts) reusing existing `tokens.ts`:

- `generateStaffInvitationToken()` generates a 256-bit CSPRNG `base64url` opaque token (`rawToken`) and its deterministic SHA-256 hex digest (`tokenHash`).
- Slow password hashes (bcrypt/scrypt/argon2) are **not** used for invitation lookup.
- Only `tokenHash` is persisted; `tokenHash` has `select: false` and is stripped in `toJSON`.
- Raw tokens are never persisted, logged, included in audit metadata, or exposed in DTO schemas.

---

## 5. Expiration & Single-Use Design

- `isStaffInvitationCurrentlyValid(invitation, now)` requires **both** `status === 'PENDING'` **and** `expiresAt.getTime() > now.getTime()`.
- Phase 21C acceptance must atomically transition `status: 'PENDING' → 'ACCEPTED'` inside a strict MongoDB transaction with a conditional filter `{ _id, status: 'PENDING', expiresAt: { $gt: now } }` to guarantee single-use semantics under concurrent requests.

---

## 6. Uniqueness & Concurrency Assumptions

- `{ tokenHash: 1 }` (`unique: true`): fast deterministic lookup and collision prevention.
- `{ shopId: 1, email: 1 }` (`unique: true`, `partialFilterExpression: { status: 'PENDING' }`): prevents duplicate pending invitations per shop + normalized email while allowing re-invitation after `ACCEPTED`, `REVOKED`, or `EXPIRED`.
- `{ shopId: 1, status: 1, expiresAt: 1 }`: supports shop-scoped listing and expiry queries.
- **No TTL indexes** are configured so security and operational history is never purged automatically.

---

## 7. Append-Only `AuditLog` Schema & Protections

Created [auditLog.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/auditLog.model.ts) (`auditLogs` collection):

- **Fields:** `shopId`, `actorUserId`, `action` (enum `AUDIT_ACTIONS`), `targetType` (`SHOP_MEMBERSHIP | STAFF_INVITATION`), `targetId`, `metadata` (plain object, validated against recursive sensitive-key denylist), `requestId`, `createdAt` (`updatedAt: false`).
- **Prepared action identifiers:** `STAFF_INVITATION_CREATED`, `STAFF_INVITATION_REVOKED`, `STAFF_INVITATION_ACCEPTED`, `STAFF_ROLE_CHANGED`, `STAFF_ACCESS_REVOKED`.
- **Application-level immutability:** `pre('save')` rejects updates to existing documents; `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `findOneAndReplace`, `deleteOne`, `deleteMany`, `findOneAndDelete`, and `bulkWrite` are all blocked (reusing `findBulkWriteViolation`). _Note: application-level guards do not defend against privileged direct database-admin access._
- **Sensitive-data exclusion:** `findSensitiveAuditMetadataKey()` recursively rejects keys matching `/password|token|secret|hash|cookie|otp|authorization|credential|apikey|api_key/i`.

---

## 8. Shared Contracts

Created [staff.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/staff.ts) and re-exported from [index.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/index.ts):

- Reuses `shopRoleSchema`, `membershipStatusSchema`, and `permissionSchema` from `shop.ts` (zero duplicate enums).
- Exports `invitableStaffRoleSchema`, `staffInvitationStatusSchema`, `AUDIT_ACTIONS`, `auditActionSchema`, `auditTargetTypeSchema`, `safeStaffMembershipSummarySchema`, `safeStaffInvitationSummarySchema` (explicitly omits `tokenHash`/raw token), and `auditLogEntryDtoSchema`.

---

## 9. Transaction & RBAC Policy Readiness for Phase 21C

- **Required Phase 21C strict transaction boundaries** (via existing `runInStrictTransaction`, no silent standalone fallback):
  - Invitation creation + `STAFF_INVITATION_CREATED` audit entry.
  - Invitation revocation + `STAFF_INVITATION_REVOKED` audit entry.
  - Invitation acceptance + `ShopMembership` upsert/reactivation + `STAFF_INVITATION_ACCEPTED` audit entry.
  - Role change + `STAFF_ROLE_CHANGED` audit entry.
  - Access revocation + `AuthSession` revocation + `STAFF_ACCESS_REVOKED` audit entry.
- **Intended Phase 21C RBAC policy** (using existing `staff.read` / `staff.manage` — no permission changes made in 21B):
  - `SHOP_OWNER`: view team, invite/change/revoke `MANAGER` & `CASHIER`; cannot revoke own Owner access or leave shop with 0 active Owners.
  - `MANAGER`: view team, invite/change/revoke `CASHIER` only; cannot invite, modify, or revoke `MANAGER` or `SHOP_OWNER`.
  - `CASHIER`: no team-management access.
  - Suspended shops remain blocked by Phase 21A `requireShopMembership.ts`.

---

## 10. Known Limitations

- Application-level Mongoose hooks cannot prevent privileged direct MongoDB shell/driver mutations on `auditLogs`, `staffInvitations`, or `shopMemberships`.
- No automated email/SMS delivery exists; Phase 21C will return copyable one-time invite links.
- Pre-existing unrelated Prettier drift remains untouched in `server/src/modules/customers/customers-aging.service.ts`.

---

## 11. Verification Summary

- Test suite: [phase-21b-staff-models.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-21b-staff-models.test.ts).
- **Quality gates (verified):**
  - `npm test -w @dukaaniq/server`: **23/23 test files, 175/175 tests passed** (`37.51s`), including [phase-21b-staff-models.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-21b-staff-models.test.ts) (`7/7` passed) and [phase-21a-foundation.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-21a-foundation.test.ts) (`6/6` passed).
  - `npm test -w @dukaaniq/client`: **11/11 test files, 65/65 tests passed** (`2.98s`).
  - `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check`: **all exit `0`**.
  - Prettier on all 8 Phase 21B files: **passed**.
  - Global `npm run format:check`: **exit `1`** solely due to untouched pre-existing indentation drift in `server/src/modules/customers/customers-aging.service.ts` (lines `489–508` and `1087`).
