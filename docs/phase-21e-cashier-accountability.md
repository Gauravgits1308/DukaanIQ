# DukaanIQ — Phase 21E: Cashier Accountability & Operational Summaries

**Checkpoint:** Phase 21E (Fifth checkpoint of Phase 21 — `Meri Team`)
**Status:** Implemented & Verified (awaiting manual review & Git approval)
**Scope:** Factual cashier-level operational reporting, payment/refund classifications, DB-side POS activity timeline, formula-safe CSV export, and Meri Team UI integration. _(Excludes shifts, attendance, cash drawers, payroll, gross-profit/COGS rankings, performance scores, notifications, background jobs, billing, Super Admin, and Phase 21F.)_

---

## 1. Existing Canonical Attribution Fields Discovered

| Model          | Collection | Canonical Actor Field                               | Timestamp Field |
| :------------- | :--------- | :-------------------------------------------------- | :-------------- |
| `SaleModel`    | `sales`    | `cashierUserId` (ObjectId ref `User`, required)     | `completedAt`   |
| `PaymentModel` | `payments` | `recordedByUserId` (ObjectId ref `User`, required)  | `paidAt`        |
| `ReturnModel`  | `returns`  | `processedByUserId` (ObjectId ref `User`, required) | `createdAt`     |
| `RefundModel`  | `refunds`  | `processedByUserId` (ObjectId ref `User`, required) | `processedAt`   |

Each operation is attributed strictly to its own canonical processor field. Collections and returns are **never** reassigned to the original sale creator.

---

## 2. Reporting Metric Definitions (Integer Paise Only)

- **Sales Activity** (attributed to `Sale.cashierUserId`, filtered on `completedAt`):
  - **Actual `SaleModel.status` enum:** `['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED', 'VOIDED']` (no `PENDING`, `DRAFT`, `INITIATED`, or `FAILED` status exists). `PARTIALLY_RETURNED` and `RETURNED` are derived from originally completed sales after returns (`pos.service.ts` lines 245–250).
  - `completedSalesCount`: Explicit allowlist count where `status ∈ ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED']` (never `status !== 'VOIDED'`, so unexpected/incomplete statuses are excluded).
  - `partiallyReturnedSalesCount`: Count where `status === 'PARTIALLY_RETURNED'`.
  - `returnedSalesCount`: Count where `status === 'RETURNED'`.
  - `voidedSalesCount`: Count where `status === 'VOIDED'`.
  - `otherStatusSalesCount`: Count where `status ∉ ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED', 'VOIDED']`.
  - `splitSalesCount`: Count of allowlisted completed sales where `paymentSummary === 'SPLIT'`.
  - `grossSalesMinor`: Exact integer sum of `grandTotalMinor` across allowlisted completed sales.
  - `averageTransactionMinor`: BigInt half-up integer division `(grossSalesBig + count / 2n) / count`; `null` when `completedSalesCount === 0`.
  - `firstSaleAt` / `lastSaleAt`: Earliest and latest `completedAt` across allowlisted completed sales in period.
- **Payment Collections & Credit** (attributed to `Payment.recordedByUserId`, filtered on `paidAt`):
  - `FAILED` and `CANCELLED` payments are excluded from all totals.
  - `pendingMinor`: Sum of `amountMinor` where `status` is `PENDING` or `INITIATED`.
  - Settled/recorded statuses (`SUCCEEDED`, `RECORDED_MANUAL`, `RECORDED_CREDIT`, `PARTIALLY_REFUNDED`, `REFUNDED`):
    - `cashMinor`: `method === 'CASH'`
    - `upiMinor`: `method === 'UPI'`
    - `cardMinor`: `method === 'CARD'`
    - `creditMinor`: `method === 'CREDIT'` (Udhaar — **never** included in `collectedMinor`).
    - `collectedMinor`: `cashMinor + upiMinor + cardMinor` (actual immediate non-credit collections).
    - `recordedTenderMinor`: `collectedMinor + creditMinor` (matches `PaymentLedgerSummaryDto.totalSalesMinor`).
- **Returns & Refunds** (returns attributed to `Return.processedByUserId` on `createdAt`; refunds attributed to `Refund.processedByUserId` on `processedAt`):
  - **Actual `RefundModel.status` enum:** `['INITIATED', 'SUCCEEDED', 'RECORDED_MANUAL', 'APPLIED_TO_KHATA', 'FAILED']` (no `CANCELLED` status exists). Confirmed write semantics in `pos.service.ts`: `CASH` → `SUCCEEDED`, `UPI_MANUAL`/`CARD_MANUAL`/`PROVIDER_REFUND` → `RECORDED_MANUAL`, `KHATA_ADJUSTMENT` & `CUSTOMER_ADVANCE` → `APPLIED_TO_KHATA`.
  - `returnsCount`: Count of `Return` records processed.
  - `returnsValueMinor`: Sum of `Return.totalRefundMinor`.
  - `refundPayoutsMinor`: Sum where `method ∈ ['CASH', 'UPI_MANUAL', 'CARD_MANUAL', 'PROVIDER_REFUND']` **and** `status ∈ ['SUCCEEDED', 'RECORDED_MANUAL']` (excludes `INITIATED`, `FAILED`, mismatched, and unknown statuses).
  - `khataAdjustmentsMinor`: Sum where `method === 'KHATA_ADJUSTMENT'` **and** `status === 'APPLIED_TO_KHATA'`.
  - `customerAdvancesMinor`: Sum where `method === 'CUSTOMER_ADVANCE'` **and** `status === 'APPLIED_TO_KHATA'`.
  - `pendingRefundsMinor`: Sum where `status === 'INITIATED'` (tracked separately; **never** included in `refundPayoutsMinor` or `refundsMinor`).
  - `refundsMinor`: `refundPayoutsMinor + khataAdjustmentsMinor + customerAdvancesMinor` (total confirmed/applied refunds only; `FAILED` and unexpected/cancelled statuses are excluded).
- **Excluded Metrics:** Historical COGS, gross-profit margins, arbitrary performance scores, and sales-volume rankings are intentionally excluded (Phase 22 handles BI reporting and COGS completeness).

---

## 3. Payment & Return Classification Semantics

Reuses the exact financial classification semantics of `pos.service.ts` (`listPayments`):

- `PaymentModel.method` supports `CASH`, `UPI`, `CARD`, and `CREDIT` (no `OTHER` method exists in the schema, so none is fabricated).
- Refunds are **never** counted as positive collections.
- Non-cash reductions (`KHATA_ADJUSTMENT`) and excess return pools (`CUSTOMER_ADVANCE`) remain separated from actual cash/manual payouts (`refundPayoutsMinor`).

---

## 4. Date-Range & `Asia/Kolkata` (IST) Handling

- Shop timezone is strictly `Asia/Kolkata` (`+05:30`, no DST).
- Query parameters `fromDate` and `toDate` use strict calendar `YYYY-MM-DD` validation (`isValidIsoDateOnly`).
- Inclusive start / exclusive end UTC conversion prevents off-by-one midnight bugs:
  - `startInclusive = new Date("${fromDate}T00:00:00.000+05:30")`
  - `endExclusive = new Date(new Date("${toDate}T00:00:00.000+05:30").getTime() + 86_400_000)`
- Default window when omitted: last 7 IST days inclusive ending today.
- Maximum allowed reporting span: **`366` days** (`MAX_ACCOUNTABILITY_RANGE_DAYS`).
- Invalid format, `fromDate > toDate`, or span > `366` days returns `400 VALIDATION_ERROR`.

---

## 5. Unattributed Historical Records & Revoked Members

- Grouping keys inspect `{ $eq: [{ $type: '$<field>' }, 'objectId'] }`; missing/null/invalid actor IDs map explicitly to `__UNATTRIBUTED__` (`userId: null`, `isUnattributed: true`, `displayName: 'Unattributed'`) and are never silently assigned to an Owner or Manager.
- Records referencing a deleted user keep their `userId` and display `'Unknown User'`.
- Records belonging to `REVOKED` shop members preserve accurate historical attribution with `membershipStatus: 'REVOKED'`.

---

## 6. Backend API Route Inventory

Mounted on existing `staffRouter` at `/api/v1/shops/:shopId/staff` (registered before `/:membershipId`):

| Method & Path                       | Permission     | Purpose                                                   |
| :---------------------------------- | :------------- | :-------------------------------------------------------- |
| `GET /accountability/summary`       | `reports.read` | Per-actor summaries, shop totals, unattributed flag       |
| `GET /accountability/activity`      | `reports.read` | Paginated DB-side `$unionWith` POS operational timeline   |
| `GET /accountability/export.csv`    | `reports.read` | Formula-safe UTF-8 CSV export                             |
| `GET /:membershipId/accountability` | `reports.read` | Individual shop-scoped member report & paginated activity |

All routes inherit `authenticate` and `requireShopMembership` (including Phase 21A `SHOP_SUSPENDED` blocking).

---

## 7. Aggregation & Performance Approach

- **4 parallel MongoDB aggregation pipelines** (`SaleModel`, `PaymentModel`, `ReturnModel`, `RefundModel`) with shop-scoped `$match` filters — zero loading raw transactions into Node.js memory.
- **BigInt** arithmetic for all derived totals and half-up average calculation.
- Single batched `UserModel` + `ShopMembershipModel` lookup (zero N+1 queries).
- DB-side `$unionWith` + `$facet` pagination on the POS operational timeline with deterministic `{ occurredAt: -1, id: -1 }` sorting.
- **Additive reporting indexes added:**
  - `PaymentModel`: `{ shopId: 1, recordedByUserId: 1, paidAt: -1 }`
  - `ReturnModel`: `{ shopId: 1, createdAt: -1 }`, `{ shopId: 1, processedByUserId: 1, createdAt: -1 }`
  - `RefundModel`: `{ shopId: 1, processedAt: -1 }`, `{ shopId: 1, processedByUserId: 1, processedAt: -1 }`
  - `SaleModel` already had `{ shopId: 1, completedAt: -1 }` and `{ shopId: 1, cashierUserId: 1, completedAt: -1 }`.

---

## 8. RBAC & Tenant Isolation

- Reuses existing centralized `reports.read` permission (`SHOP_OWNER: Yes`, `MANAGER: Yes`, `CASHIER: No`), matching `pos.routes.ts` (`payments/export`).
- Cross-tenant shop access returns `403`.
- Cross-shop `membershipId` on `/:membershipId/accountability` returns `404`.
- Suspended shops return `403 SHOP_SUSPENDED`.
- Staff security `AuditLog` remains strictly separate from POS operational activity (no `AuditLog` read endpoint invented).

---

## 9. CSV Export

Implemented in [staff-accountability.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/staff/staff-accountability.service.ts), reusing existing `escapeCsvTextCell` and `formatPaiseAsDecimalInr` from `customers-ledger.service.ts`:

- UTF-8 (`text/csv; charset=utf-8`), formula-injection protected, IST timestamps and period label.
- Exact INR decimal and integer paise columns.
- Explicit `UNATTRIBUTED` attribution column when applicable.
- Excludes raw database IDs, authentication tokens, customer phone/PII, and COGS/gross profit.

---

## 10. Frontend Integration (`Meri Team`)

- **Shared API & Keys:** [staffApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/api/staffApi.ts) (Zod-parsed responses, `apiRequestText` for CSV).
- **Date Range Presets:** [DateRangePresetBar.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/components/DateRangePresetBar.tsx) & [datePresets.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/utils/datePresets.ts) (`Today`, `Yesterday`, `Last 7 days`, `Last 30 days`, `Custom` in IST with inline validation).
- **Team Overview:** [CashierAccountabilitySection.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/components/CashierAccountabilitySection.tsx) embedded in [TeamOverviewPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/pages/TeamOverviewPage.tsx) (`StatCard`s, Recharts `BarChart` separating Collected vs Credit, Refund classification card, alphabetically sorted `DataTable`, unattributed warning banner, recent POS activity, and CSV export button).
- **Staff Detail:** [MemberOperationalReportCard.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/components/MemberOperationalReportCard.tsx) embedded in [StaffDetailPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/staff/pages/StaffDetailPage.tsx) — expanded by default for `CASHIER`; collapsed role-aware optional disclosure for `SHOP_OWNER` / `MANAGER` so they are never presented as cashiers.
- **Localization:** Full `staff.accountability.*` EN/HI parity in [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts) and [hi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/hi.ts) (**`1,631 / 1,631`** keys, `0` missing).

---

## 11. Verification & Quality Gates

- `npm test -w @dukaaniq/server`: **25/25 test files, 186/186 tests passed** (`48.49s`), including [phase-21e-accountability.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/phase-21e-accountability.test.ts) (`4/4`).
- `npm test -w @dukaaniq/client`: **13/13 test files, 78/78 tests passed** (`6.77s`), including [phase-21e-accountability.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/phase-21e-accountability.test.tsx) (`3/3`).
- EN/HI translation key parity: **`1,631 / 1,631`** (`0` missing in either direction).
- `npm run typecheck`: **exit `0`**.
- `npm run lint`: **exit `0`**.
- `npm run build`: **exit `0`** (`1057` modules; pre-existing Vite >500 kB chunk warning unchanged).
- `git diff --check`: **exit `0`**.
- Prettier on all Phase 21E files: **passed**.
- Global `npm run format:check`: flagged **only** the untouched pre-existing file `server/src/modules/customers/customers-aging.service.ts`.

---

## 12. Known Limitations

- Staff security `AuditLog` read API remains absent (out of scope for Phase 21E; kept strictly distinct from POS operational activity).
- `PaymentModel` has no `OTHER` payment method; only `CASH`, `UPI`, `CARD`, and `CREDIT` exist in the schema.
- Historical COGS / gross-profit reporting is deferred to Phase 22.
- Live browser verification was not re-run in Phase 21E (previously blocked by Chrome DevTools MCP `403`).
- Pre-existing unrelated Prettier drift remains untouched in `server/src/modules/customers/customers-aging.service.ts`.
