# DukaanIQ — Phase 21D: Staff Frontend (`Meri Team`), Invitations & Role Management

**Checkpoint:** Phase 21D (Fourth checkpoint of Phase 21 — `Meri Team`)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Scope:** Staff management frontend built strictly against the approved Phase 21C APIs (including body-validated `POST /api/v1/staff-invitations/preview`), sidebar RBAC visibility, EN/HI localization, tests, and documentation. _(No shifts, cash drawers, attendance, payroll, backend endpoints, notifications, or billing.)_

---

## 1. Frontend Route Inventory

Integrated into existing [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx) under the existing `/app/:shopId/staff` prefix (no conflicting route tree) plus the public acceptance path matching backend `buildInviteUrl`:

| Path                               | Component              | Access                                                       |
| :--------------------------------- | :--------------------- | :----------------------------------------------------------- |
| `/app/:shopId/staff`               | `TeamOverviewPage`     | `staff.read` (Owner, Manager)                                |
| `/app/:shopId/staff/members`       | `StaffDirectoryPage`   | `staff.read` (Owner, Manager)                                |
| `/app/:shopId/staff/invitations`   | `StaffInvitationsPage` | `staff.read` (Owner, Manager)                                |
| `/app/:shopId/staff/activity`      | `StaffActivityPage`    | `staff.read` (Owner, Manager) — **honest API-gap notice**    |
| `/app/:shopId/staff/:membershipId` | `StaffDetailPage`      | `staff.read` (Owner, Manager)                                |
| `/invite`                          | `InvitationAcceptPage` | Token-free post-redirect route (safe on refresh)             |
| `/invite/:token`                   | `InvitationAcceptPage` | Public preview (`POST` body) / Authenticated verified accept |

---

## 2. Navigation & RBAC Visibility

- Added optional `permission?: Permission` to `NavItemConfig` in [navigation.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/config/navigation.ts) and gated the `staff` (`Meri Team`) link with `permission: 'staff.read'`.
- [AppShell.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/components/layout/AppShell.tsx) filters `visibleNavItems` via `hasPermission(activeShopId, item.permission)`, hiding `Meri Team` from `CASHIER`.
- `StaffAccessGuard` blocks direct navigation to `/app/:shopId/staff/*` for roles lacking `staff.read`. Backend authorization remains authoritative.

---

## 3. Team Overview, Directory, Detail & Invitations

- **Team Overview ([TeamOverviewPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/pages/TeamOverviewPage.tsx)):** Displays `Active Staff`, `Managers`, `Cashiers` (computed strictly only when `totalPages === 1` so partial server pages never fabricate counts), `Pending Invites`, revoked count, recent members, pending invitations, and permission-gated `Invite Staff` CTA.
- **Staff Directory ([StaffDirectoryPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/pages/StaffDirectoryPage.tsx)):** Server-paginated `DataTable` (automatic mobile card layout below `md:`), `ALL / ACTIVE / REVOKED` filter bar (matching backend query support), role/status badges with dots (not color-only), IST dates, error retry, and empty state.
- **Staff Invitations ([StaffInvitationsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/pages/StaffInvitationsPage.tsx)):** Server-paginated table with `ALL / PENDING / ACCEPTED / REVOKED / EXPIRED` filters, `InviteStaffModal`, and role-gated revoke confirmation dialog (Managers may revoke `CASHIER` invitations only).
- **One-Time Invite Link Security ([InviteStaffModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/components/InviteStaffModal.tsx)):** Validates via `createStaffInvitationRequestSchema`, displays the returned `inviteUrl` with a `Copy Link` button, states clearly that links are shown only once and must be shared manually (no email/SMS delivery), holds the URL solely in transient local state (never TanStack Query cache, `localStorage`, or `sessionStorage`), and clears it on close and unmount.
- **Staff Detail ([StaffDetailPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/pages/StaffDetailPage.tsx)), Role Change ([ChangeStaffRoleModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/components/ChangeStaffRoleModal.tsx)) & Revocation ([RevokeStaffAccessModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/components/RevokeStaffAccessModal.tsx)):** Explicit confirmation checkboxes, clear immediate-effect and shop-scoped notices (does not delete `UserModel` or affect other shops), and strict UI hiding for Owner targets, self-actions, revoked members, and Manager-on-Manager actions.

---

## 4. Activity History — Reported Backend Gap

Per Phase 21D Section 10, inspection of `server/src/modules/staff/staff.routes.ts` confirmed that **no read-only `GET` AuditLog listing endpoint exists in Phase 21C**.

- No new unreviewed backend endpoint was invented.
- [StaffActivityPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/pages/StaffActivityPage.tsx) renders an honest status banner explaining that server-side immutable `AuditLog` persistence is active for all 5 lifecycle events (listed with EN/HI translated labels), while the read-only feed API is pending a backend checkpoint. Zero mock activity rows are rendered.

---

## 5. Invitation Acceptance Flow (`/invite` & `/invite/:token`)

[InvitationAcceptPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/pages/InvitationAcceptPage.tsx):

- Extracts `:token` strictly from the route path (never query parameters) into transient in-memory state and **immediately replaces the browser URL with token-free `/invite`** via React Router `navigate('/invite', { replace: true })`.
- Enforces `referrerPolicy: 'no-referrer'` on preview and accept `fetch` calls and sets `<meta name="referrer" content="no-referrer">` while mounted (restored/removed on unmount).
- Calls `previewStaffInvitationApi(token)` → **`POST /api/v1/staff-invitations/preview`** with `{ token }` in the JSON body **only after** the URL has been replaced with `/invite`.
- Never stores the token in query cache, `localStorage`, `sessionStorage`, logs, or navigation state (`state.from` uses `/invite`); clears transient token state on acceptance, preview/accept invalidation (`STAFF_INVITATION_INVALID`), and unmount (ref cleared cleanly with StrictMode compatibility).
- Refreshing the token-free `/invite` page makes **no** preview API request and displays clean guidance to reopen the full invitation link.
- Displays `shopName`, `role`, `maskedEmail`, and IST `expiresAt`; guides unauthenticated visitors to sign in / register and clearly explains the `emailVerified` requirement without weakening backend security.

---

## 6. API Client, Query Keys & Localization

- [staffApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/api/staffApi.ts) reuses `apiRequest`, parses every response with shared `@dukaaniq/contracts` Zod schemas, and exposes centralized `shopId`-scoped `staffQueryKeys`.
- Mutations invalidate `staffQueryKeys.all(shopId)`. Existing logout/refresh `queryClient.clear()` behavior remains intact.
- Full EN/HI translation parity added under `staff.*` in [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts) and [hi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/hi.ts) (enforced by `phase-20f-audit.test.tsx`).

---

## 7. Known Limitations

- **Activity log feed API missing** in Phase 21C (`StaffActivityPage` displays an honest backend-gap notice until a read-only endpoint is approved and implemented).
- Backend staff list endpoint does not accept `search` or `role` query params, so the directory exposes only the supported `status` filter and server pagination.
- Automated email verification and invitation email/SMS delivery are not configured (`manualShareOnly: true`).
- Pre-existing unrelated Prettier drift remains untouched in `server/src/modules/customers/customers-aging.service.ts`.

---

## 8. Verification Summary

- Test suite: [staff.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/staff.test.tsx) (`10` comprehensive test cases).
- **Quality gates (verified):**
  - `npm test -w @dukaaniq/client`: **12/12 test files, 75/75 tests passed** (`10.00s`), including [staff.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/staff.test.tsx) (`10/10`).
  - `npm test -w @dukaaniq/server`: **24/24 test files, 182/182 tests passed** (`45.59s`).
  - EN/HI translation key parity: **`1,562 / 1,562`** (`0` missing in either direction; enforced by `phase-20f-audit.test.tsx`).
  - `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check`: **all exit `0`**.
  - Prettier on all Phase 21D modified files: **passed**.
  - Global `npm run format:check`: **exit `1`** solely due to untouched pre-existing indentation drift in `server/src/modules/customers/customers-aging.service.ts` (lines `489–508` and `1087`).
- **Live browser verification:** **Blocked / Unverified** in this run — Chrome DevTools MCP `list_pages` returned `Unexpected server response: 403` (remote debugging session disconnected or awaiting re-approval at `chrome://inspect/#remote-debugging`). Re-run manually or after re-enabling remote debugging.
