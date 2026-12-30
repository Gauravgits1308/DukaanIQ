# DukaanIQ — Phase 19 Architecture & Planning: Customers & Khata

> **Status:** Architecture & Business Decisions Approved — Ready for Final Doc Review Before Milestone 19A  
> **Base Commit:** `7e615db` (`feat: implement purchase and supplier management`, pushed on `origin/main`)  
> **Scope Guard:** Documentation update only. Zero application code, models, APIs, contracts, POS behavior, frontend screens, or `design_reference/` files have been modified. Nothing has been staged, committed, or pushed.

---

## 0. Approved Business Decisions (Baseline for Milestones 19A–19E)

| #   | Area                                  | Approved Decision                                                                                                                                                                                                                                                                            | Key Architectural Impact                                                                                                                                                  |
| --- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Standalone manual Udhaar**          | **Disabled by default** (`allowStandaloneManualUdhaar = false`). Only `SHOP_OWNER` can enable it in shop policy. Posting manual Udhaar is **`SHOP_OWNER` / `MANAGER` only** with mandatory reason and audit trail.                                                                           | Requires separate permission `customers.udhaar.manual` (NOT `customers.credit.sell`, which Cashiers hold).                                                                |
| 2   | **Credit-limit utilization**          | Use **gross outstanding receivables** (`SUM(CustomerReceivable.outstandingMinor)`). Unallocated advances do **not** automatically free up credit limit.                                                                                                                                      | Advances must be explicitly allocated to receivables before they reduce gross exposure.                                                                                   |
| 3   | **Default shop credit policy**        | `creditEnabledByDefault = false`, `defaultCreditLimitMinor = null`, `defaultCreditPeriodDays = 15`, `overdueGraceDays = 0`, `overdueAction = 'BLOCK'`, `limitExceededAction = 'REQUIRE_OVERRIDE'`. **`null` credit limit MUST NOT mean unlimited credit.**                                   | Effective limit `null` (or `0`) blocks non-override credit sales with `CREDIT_LIMIT_NOT_CONFIGURED` / `CREDIT_LIMIT_EXCEEDED`.                                            |
| 4   | **Returns on credit / split sales**   | **Reduce unpaid `CustomerReceivable` first** (`SALES_RETURN` / `KHATA_ADJUSTMENT`). Remaining eligible amount follows original payment refund (`CASH`/`UPI_MANUAL`/`CARD_MANUAL`) **or** explicit `CUSTOMER_ADVANCE` creation.                                                               | Prevents refunding cash on unpaid Udhaar bills and keeps ledger/refund records reconciled.                                                                                |
| 5   | **Payment allocation representation** | **Allocation events only** (`CustomerAllocationEvent`). **No** zero-delta `MEMO_NEUTRAL` row in `CustomerLedgerEntry`.                                                                                                                                                                       | Eliminates allocation clutter and double-counting in ledger; timeline joins allocation events separately.                                                                 |
| 6   | **Customer archival**                 | **Block archival** when gross `outstandingMinor > 0` **or** `unallocatedAdvanceMinor > 0`.                                                                                                                                                                                                   | Checked inside `runInStrictTransaction` under `Customer.creditGuardVersion` lock (`409 CUSTOMER_HAS_OPEN_BALANCE`).                                                       |
| 7   | **Cashier & Owner permissions**       | Cashiers: allow credit sales within approved limits (`customers.credit.sell`) and counter payment collection (`customers.payments.collect`). **Restrict** ledger reading, credit-limit management, overrides, and manual Udhaar. **Owner-only:** payment reversal and financial adjustments. | Owner-only policy toggle (`customers.policy.manage`) for shop-level defaults incl. `allowStandaloneManualUdhaar`.                                                         |
| 8   | **Aging anchor**                      | Primary aging bucket uses **`dueDate`**; **`invoiceAgeDays`** is computed and displayed separately.                                                                                                                                                                                          | Matches Phase 18 supplier dues aging convention (`Asia/Kolkata` date-only math).                                                                                          |
| 9   | **Opening balances**                  | Support **both** positive _Baaki_ (`DEBIT_RECEIVABLE > 0`) **and** negative _Jama_ (`CREDIT_RECEIVABLE < 0`) with explicit `openingBalanceDirection` and mandatory audit reason.                                                                                                             | Positive posts `CustomerReceivable`; negative posts opening-migration `CustomerPayment` (`OPENING_ADVANCE` / `OPENING_MIGRATION`, excluded from daily collection totals). |
| 10  | **Discounts & credit overrides**      | Cashier discount remains **`0%`** (Phase 17 rule). Credit-limit / overdue exceptions require `SHOP_OWNER` or `MANAGER` (`customers.credit.override`) with mandatory `overrideReason`.                                                                                                        | Cashier cannot self-approve overrides or apply discounts.                                                                                                                 |

---

## 1. Existing Architecture Audit (What Exists vs. What Is Proposed)

### 1.1 Existing Foundation Ready for Reuse

| Area                                       | Exact Existing File(s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Current State (Verified)                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Core Topology & Security**               | [architecture.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/architecture.md), [phase-15-authentication-onboarding.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-15-authentication-onboarding.md)                                                                                                                                                                                                                                                                                                                                                                                                               | Modular monolith (`server/src/modules/*`), mandatory `shopId`, `authenticate → requireShopMembership → authorize(permission)`, `SHOP_OWNER` / `MANAGER` / `CASHIER` roles.                                                                                                                                                                                                                                                                                                      |
| **Shop Model**                             | [shop.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/shops/shop.model.ts), [shop.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/shop.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                         | Has `state`, `taxConfig`, `currency: 'INR'`, `optionalGstinSchema`, `indianPhoneSchema`, `pincodeSchema`, `INDIAN_STATES`. **No** shop-level credit policy fields yet.                                                                                                                                                                                                                                                                                                          |
| **Existing Customer Permissions**          | [shop.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/shop.ts#L73-L74), [permissions.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/rbac/permissions.ts#L67-L78)                                                                                                                                                                                                                                                                                                                                                                                                                        | `customers.read` (Owner, Manager, Cashier) and `customers.manage` (Owner, Manager) **already exist**. Granular credit/ledger/collection/reversal permissions do **not** exist yet.                                                                                                                                                                                                                                                                                              |
| **Inventory Transactions**                 | [phase-16-inventory.md](file:///Users/gauravgupta/Desktop/DukaanIQ/docs/phase-16-inventory.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `runInStrictTransaction` (fails explicitly with `503 TRANSACTIONS_REQUIRED` on standalone MongoDB) and `applyStockMovementInSession` (integer `quantityMilli`, append-only `StockMovement`, non-negative `InventoryBalance`).                                                                                                                                                                                                                                                   |
| **POS Models & Service**                   | [sale.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/sale.model.ts), [payment.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/payment.model.ts), [invoice.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/invoice.model.ts), [return.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/return.model.ts), [refund.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/refund.model.ts), [pos.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts) | `Sale` already contains `customerId` (nullable `ObjectId`) and `customerSnapshot`. `Payment.method` already includes `'CREDIT'`. `Sale`, `Payment`, `Invoice`, `Return`, `Refund` block hard deletion. Completed `Sale` docs are **never mutated** for returns/refunds (derived dynamically). `checkoutSale` **explicitly rejects `CREDIT` tenders** at [pos.service.ts#L555-L561](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts#L555-L561). |
| **POS Contracts & UI**                     | [pos.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/pos.ts), [PaymentModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/components/PaymentModal.tsx)                                                                                                                                                                                                                                                                                                                                                                                                                           | `paymentMethodSchema` includes `'CREDIT'`, **but** `paymentSummaryModeSchema` is `['CASH', 'UPI', 'CARD', 'SPLIT']` (missing `'CREDIT'`). `PaymentModal` exposes only `CASH \| UPI \| CARD \| SPLIT`. `posCustomerSnapshotSchema` exists. `DEFAULT_CASHIER_MAX_DISCOUNT_BPS = 0`.                                                                                                                                                                                               |
| **POS Payment Ledger Summary**             | [pos.service.ts#L1711-L1740](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts#L1711-L1740)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `listPayments` currently adds non-pending/non-failed payments into `summary.totalSalesMinor` **and** `summary.creditMinor`. When `CREDIT` is enabled, UI must clearly distinguish _Total Billed (Sales)_ from _Cash/UPI/Card Collected_ vs. _Udhaar Extended (Receivable)_.                                                                                                                                                                                                     |
| **Phase 18 Ledger & Idempotency Patterns** | [supplierLedgerEntry.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/supplierLedgerEntry.model.ts), [advanceAllocationEvent.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/advanceAllocationEvent.model.ts), [immutability.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/immutability.ts)                                                                                                                                                                                                                                     | Reusable deep immutability helper (`findImmutableFieldViolation`, `findBulkWriteViolation`), append-only ledger pattern, unique `{ shopId, sourceDocType, sourceDocId, entryType }` double-post guard, durable `AdvanceAllocationEvent` pattern with canonical `requestHash` and `responseSnapshot`, formula-safe CSV escaping, and `useStableIdempotencyKey` on client.                                                                                                        |
| **Client Routes & Nav**                    | [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx#L145-L148), [navigation.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/config/navigation.ts#L37), [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts#L1061-L1069)                                                                                                                                                                                                                                                                                                                                     | Sidebar already has `Customers` in both `OWNER_NAV_ITEMS` and `STAFF_NAV_ITEMS`. Routes `customers/*` under `/app/:shopId` and `/staff/:shopId` currently render placeholder `ModuleShellPage`. `en.ts` has a 7-key placeholder `customers` namespace.                                                                                                                                                                                                                          |

### 1.2 Gaps That Must Be Added in Phase 19 (Proposed Only)

1. No `Customer`, `CustomerReceivable`, `CustomerPayment`, `CustomerAllocationEvent`, `CustomerLedgerEntry`, `CustomerCounter`, `ShopCreditPolicy`, or `CustomerReminderLog` models exist yet.
2. `Payment.verificationSource` enum (`['CASH_COUNTER', 'MANUAL_ENTRY', 'PROVIDER_WEBHOOK']`) lacks `'CREDIT_ACCOUNT'`.
3. `Payment.status` lacks `'RECORDED_CREDIT'` so credit tenders are never stored as `'SUCCEEDED'` cash or `'RECORDED_MANUAL'` bank transfers.
4. `Sale.paymentSummary` enum lacks `'CREDIT'`.
5. `Refund.method` enum (`['CASH', 'UPI_MANUAL', 'CARD_MANUAL', 'PROVIDER_REFUND']`) lacks `'KHATA_ADJUSTMENT'` and `'CUSTOMER_ADVANCE'` (for returns against unpaid credit sales and excess credited to Khata advance).
6. `packages/contracts/src/api.ts` needs Khata-specific error codes (`CUSTOMER_ARCHIVED`, `CUSTOMER_HAS_OPEN_BALANCE`, `CUSTOMER_REQUIRED_FOR_CREDIT`, `CREDIT_DISABLED`, `CREDIT_LIMIT_NOT_CONFIGURED`, `CREDIT_LIMIT_EXCEEDED`, `CUSTOMER_OVERDUE_BLOCKED`, `MANUAL_UDHAAR_DISABLED`, `INSUFFICIENT_ADVANCE`, `RECEIVABLE_HAS_ALLOCATIONS`, `OVERPAYMENT_NOT_ALLOWED`, `INVALID_OPENING_BALANCE`).
7. No automated WhatsApp Business / SMS gateway exists in the repository; reminders must remain honest manual `wa.me` drafts / printable receipts / call logs.

---

## 2. Stitch Design Reference Audit (`design_reference/customers_khata_*`)

An exhaustive inspection confirmed **11** Customers & Khata directories in `design_reference/` (each containing `code.html` and `screen.png`). All 11 screenshots were visually reviewed alongside HTML title, heading, table-header, label, and Devanagari text extraction.

| #   | Exact Directory (`design_reference/...`)  | HTML `<title>`                                 | Key UI Elements Observed                                                                                                                                                                                                                                                                                                                                                                                              | Devanagari Chars in HTML |
| --- | ----------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------: |
| 1   | `customers_khata_1._customer_overview`    | Customers & Khata — Customer Overview          | Quick actions (`Add Customer`, `Record Udhaar`, `Collect Payment (Jama)`, `View Khata`, `Send Reminder`); 6 KPI cards (`Total Customers`, `Active Customers`, `With Outstanding Dues`, `Total Udhaar (Baaki)`, `Collected This Month`, `Overdue Payments`); collection trend bar chart; `Highest Baaki Balances`; `Recent Customer Activity`; `Top Customers & Upcoming Reminders`.                                   |           `87`           |
| 2   | `customers_khata_2._all_customers`        | Customers & Khata — All Customers              | Search (`name or mobile`), type filter, sort; table (`Customer`, `Type`, `Total Purchases`, `Baaki (Outstanding)`, `Credit Limit`, `Last Purchase`, `Status`, `Actions`: `Profile`, `Khata`, `Archive`).                                                                                                                                                                                                              |           `0`            |
| 3   | `customers_khata_3._add_edit_customer`    | Customers & Khata — Add / Edit Customer        | 3 sections: (1) Basic Info (`Full Name*`, `Mobile Number*`, `Alternate Mobile`, `Email`), (2) Address (`House/Shop`, `Street/Locality`, `City`, `State`, `PIN`), (3) Classification & Khata Credit Config (`Customer Classification`, `Credit Limit ₹`, `Default Credit Period Days`, `Initial Balance ₹`, `Allow Udhaar (Credit) on Khata`, `Preferred Communication`, `Customer Status`, `Notes`).                  |           `0`            |
| 4   | `customers_khata_4._customer_profile`     | Customers & Khata — Customer Profile           | Header with initials, segment badge, overdue badge, `GSTIN`, actions (`Collect Payment (Jama)`, `Record Udhaar`, `Full Khata`, `Edit`); 4 KPI cards (`Current Udhaar`, `Total Lifetime Spend`, `Total Jama`, `Credit Terms & Loyalty`); `Recent Invoices & Khata Activity`; `Frequently Purchased Items`; `Owner Note` & `Add Follow-up Note`.                                                                        |           `76`           |
| 5   | `customers_khata_5._khata_udhaar_ledger`  | Customers & Khata — Khata / Udhaar Ledger      | Customer selector + `Total Baaki (Outstanding)` highlight + `Udhaar Given (+)` / `Jama Received (-)` / `Statement`; 3 summary KPIs (`Total Udhaar Given`, `Total Jama`, `Wapsi / Adjustments`); filter pills (`All Entries`, `Udhaar Given`, `Jama`, `Wapsi / Credit Note`) + date range; ledger table (`Date & Time`, `Entry Type`, `Details / Invoice`, `Mode / Staff`, `Udhaar (+)`, `Jama (-)`, `Running Baaki`). |           `64`           |
| 6   | `customers_khata_6._record_udhaar`        | Customers & Khata — Record Udhaar              | Warning banner (Udhaar is not counted as collected cash); form (`Customer`, `Udhaar Amount ₹`, `Linked POS Invoice (Optional)`, `Expected Repayment Date`, `Items / Notes`); red `Credit Limit Exceeded ... Owner override required` alert; `Balance Impact` sidebar.                                                                                                                                                 |           `48`           |
| 7   | `customers_khata_7._payment_collection`   | Customers & Khata — Payment Collection (Jama)  | `Customer`, `Settlement Type` (`Partial Payment`), `Payment Mode` (`Cash`/`UPI`/`Card`/`Bank`/`Other`), `Amount Received ₹`, `UPI UTR / Reference No.`, `Send WhatsApp / SMS Jama receipt` checkbox, `Confirm Jama Payment`; `Jama Summary` card.                                                                                                                                                                     |           `50`           |
| 8   | `customers_khata_8._outstanding_payments` | Customers & Khata — Outstanding Payments       | 4 aging bucket cards (`0–30 Days`, `31–60 Days`, `61–90 Days`, `90+ Days`); `Customer-Wise Outstanding (Baaki)` table (`Customer`, `Ageing Bucket`, `Due Date`, `Baaki Amount`, `Actions`: `Collect Jama`, `Remind`).                                                                                                                                                                                                 |           `47`           |
| 9   | `customers_khata_9._customer_statements`  | Customers & Khata — Customer Statements        | Customer + date range + `Share WhatsApp` / `PDF` / `CSV`; printable statement card (`Opening Balance`, `Total Udhaar (+)`, `Total Jama (-)`, `Closing Baaki Balance`, table `Date`, `Particulars`, `Udhaar (+)`, `Jama (-)`, `Balance`).                                                                                                                                                                              |           `44`           |
| 10  | `customers_khata_10._payment_reminders`   | Customers & Khata — Payment Reminders          | Template selector (`WhatsApp (Opens message draft)`, EN/HI toggle, editable message); list of due/overdue customers with `Send Reminder`, `Log Call`, `Send Again`.                                                                                                                                                                                                                                                   |           `63`           |
| 11  | `customers_khata_11._customer_insights`   | Customers & Khata — Customer Insights & Trends | 4 KPIs (`Repeat Customer Rate`, `New vs Returning (30d)`, `Avg Monthly Basket`, `Overdue Credit Risk`); `Top Spenders & Frequent Shoppers`; `Growing Spend vs Overdue Risk`.                                                                                                                                                                                                                                          |           `46`           |

### 2.1 Design Audit Gaps & Corrections Required

1. **Horizontal sub-nav clipping:** Every screenshot clips `Customer Statements` on the right. Build `CustomersSubNav` with `overflow-x-auto` (matching `InventorySubNav`, `PosSubNav`, and `PurchasesSubNav`).
2. **Duplicate sidebar entry:** Stitch shows both `Kharidari` and `Suppliers` in the left rail. Preserve existing [navigation.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/config/navigation.ts) (single `Kharidari` and single `Customers` item).
3. **Missing `GSTIN` input & opening-balance direction on Add/Edit form:** `4._customer_profile` displays `GSTIN`, but `3._add_edit_customer` omits it. Add optional nullable `gstin` input (`optionalGstinSchema`), plus explicit `Opening Balance Direction` (`Baaki / Receivable (+)` vs `Jama / Advance (-)`) and mandatory `Opening Balance Reason` when non-zero (Decision #9).
4. **Missing multi-invoice allocation & advance UI:** `7._payment_collection` only shows a single lump-sum amount. Add an invoice allocation table (`Receivable #`, `Due Date`, `Pending`, `Allocate ₹`) plus an explicit **Allocate Advance** flow (mirroring Kharidari Phase 18's `SupplierPaymentsPage`).
5. **Missing Credit Policy Settings screen:** No Stitch export exists for shop-level default credit policy (`creditEnabledByDefault`, `defaultCreditLimitMinor`, `defaultCreditPeriodDays`, `overdueGraceDays`, `overdueAction`, `limitExceededAction`, `allowStandaloneManualUdhaar`). Build using Phase 14/18 card/form tokens (Owner-managed).
6. **Out-of-scope Loyalty Points:** `4._customer_profile` displays `420 Loyalty Points (₹420)`. Loyalty accounting is **explicitly out of scope** for Phase 19 — omit fake points.
7. **Honest WhatsApp/SMS boundary:** Do **not** render fake "Confirmed sent via SMS" statuses (`10._payment_reminders`) or auto-send checkboxes (`7._payment_collection`) when no gateway exists. Offer a `wa.me` draft link (user manually taps send in WhatsApp), printable receipt/statement (`@media print`), and optional manual call/reminder log.
8. **Separation of Cash Sales vs. Khata Ledger:** `4._customer_profile` mixes `POS Cash` into Khata Activity. Separate **Purchase / Sales History** (all POS bills for the customer) from **Khata Ledger** (strictly receivable-affecting entries; allocation events displayed in a linked Allocation History section/panel, never as zero-delta ledger rows per Decision #5).
9. **Hindi translations:** `2._all_customers` and `3._add_edit_customer` have zero Devanagari characters, and the remaining 9 mainly include shared nav/toggle Hindi strings. Author a complete, natural Hindi `customers` namespace in `hi.ts` with 100% key parity against `en.ts`.
10. **Mobile layouts:** No dedicated mobile Stitch exports exist; implement responsive stacked cards and horizontal-scroll tables using existing Tailwind breakpoints.

---

## 3. Business Workflows

### 3.1 Customer Onboarding, Opening Balance & Archival

- Create customer with `name`, `phone` (10-digit Indian mobile), optional `alternatePhone`, `email`, structured `address` (`houseOrShop`, `street`, `city`, `state`, `pincode`), optional `gstin`, `segment` (`REGULAR`, `WHOLESALE`, `PREMIUM`, `VIP`), `tags[]`, `notes`, `preferredChannel` (`WHATSAPP`, `SMS`, `CALL`, `NONE`), `creditEnabled` (defaults from `shopPolicy.creditEnabledByDefault`, which is `false`), `creditLimitMinor` (nullable — see Section 3.2), `creditPeriodDays` (optional override of shop default `15`), and optional opening balance fields:
  - `openingBalanceMinor` (safe integer `>= 0`, default `0`)
  - `openingBalanceDirection` (`'DEBIT_RECEIVABLE' | 'CREDIT_RECEIVABLE'`, required when `openingBalanceMinor > 0`)
  - `openingBalanceReason` (mandatory non-empty string when `openingBalanceMinor > 0`)
- **Duplicate-contact warning (not strict phone uniqueness):** Mirror Phase 18 Supplier decision — families/joint shops often share a phone number. Return `duplicatePhoneMatches[]` warnings without hard-blocking.
- **GSTIN uniqueness:** Partial unique index `{ shopId, gstin }` where `gstin` is a non-empty string.
- **Opening balance posting (Decision #9, immutable once created):**
  - If `openingBalanceDirection === 'DEBIT_RECEIVABLE'` (**positive Baaki — customer owes shop**): create `CustomerReceivable` (`sourceType: 'OPENING_BALANCE'`, `principalMinor = openingBalanceMinor`, `dueDate = issueDate + effectiveCreditPeriodDays` or explicit opening due date) **and** `CustomerLedgerEntry` (`OPENING_BALANCE`, `DEBIT_RECEIVABLE`, `+openingBalanceMinor`).
  - If `openingBalanceDirection === 'CREDIT_RECEIVABLE'` (**negative Jama — shop holds customer advance**): create opening-migration `CustomerPayment` (`method: 'OPENING_ADVANCE'`, `verificationSource: 'OPENING_MIGRATION'`, `status: 'RECORDED'`, `amountMinor = openingBalanceMinor`, `allocatedTotalMinor = 0`, `unallocatedAdvanceMinor = openingBalanceMinor`, `allocations: []`) **and** `CustomerLedgerEntry` (`OPENING_BALANCE`, `CREDIT_RECEIVABLE`, `-openingBalanceMinor`). **Excluded** from daily cash/UPI collection trends and POS register totals!
  - Corrections after creation require an Owner-only `CREDIT_ADJUSTMENT` entry with mandatory reason.
- **Archival (Decision #6):** Customers with linked sales, payments, or receivables can never be hard-deleted. Soft-archival (`status: 'ARCHIVED'`) executes inside `runInStrictTransaction` with `Customer.creditGuardVersion` `$inc` lock and is **BLOCKED with `409 CUSTOMER_HAS_OPEN_BALANCE`** whenever gross `outstandingMinor > 0` **or** `unallocatedAdvanceMinor > 0`.

### 3.2 Credit Policy, Null Limit Semantics & Exception Overrides (Decisions #1, #2, #3, #10)

**Default `ShopCreditPolicy` (auto-created or resolved lazily per shop):**

| Field                         |       Default        | Semantics                                                                                                                      |
| ----------------------------- | :------------------: | ------------------------------------------------------------------------------------------------------------------------------ |
| `creditEnabledByDefault`      |       `false`        | New customers start with Khata credit disabled unless explicitly enabled.                                                      |
| `defaultCreditLimitMinor`     |        `null`        | **No default credit limit.** Must **NOT** be interpreted as unlimited credit.                                                  |
| `defaultCreditPeriodDays`     |         `15`         | Default repayment window (`dueDate = issueDate + creditPeriodDays`).                                                           |
| `overdueGraceDays`            |         `0`          | Days after `dueDate` before an unpaid receivable counts as overdue.                                                            |
| `overdueAction`               |      `'BLOCK'`       | `'BLOCK'` rejects credit checkout unless overridden; `'WARN'` surfaces warning and allows checkout within limit.               |
| `limitExceededAction`         | `'REQUIRE_OVERRIDE'` | `'REQUIRE_OVERRIDE'` allows Manager/Owner override with mandatory reason; `'BLOCK'` strictly rejects all over-limit checkouts. |
| `allowStandaloneManualUdhaar` |       `false`        | Owner-only toggle enabling non-POS manual Udhaar entries for Owner/Manager only.                                               |

**Exact Credit-Limit `null` Semantics (Decision #3):**

1. Resolve `effectiveCreditLimitMinor = customer.creditLimitMinor ?? shopPolicy.defaultCreditLimitMinor`.
2. **If `customer.creditEnabled !== true`** → Reject credit sale with `403 CREDIT_DISABLED`. (Not bypassed silently.)
3. **If `effectiveCreditLimitMinor === null`** → **`null` means NO limit configured — NOT unlimited credit!**
   - `availableCreditMinor = 0` (displayed in UI as `"Not configured — credit blocked"`).
   - Non-override checkout is **blocked** with `409 CREDIT_LIMIT_NOT_CONFIGURED`.
   - Even with `limitExceededAction = 'REQUIRE_OVERRIDE'`, an authorized `SHOP_OWNER`/`MANAGER` override (`customers.credit.override` + mandatory `overrideReason`) is explicitly required unless a concrete limit `> 0` is configured.
4. **If `effectiveCreditLimitMinor === 0`** → `availableCreditMinor = 0`; any credit amount `> 0` exceeds limit (`409 CREDIT_LIMIT_EXCEEDED`).
5. **If `effectiveCreditLimitMinor > 0`** (Decision #2 — **gross exposure, advances excluded**):
   - `grossOutstandingMinor = SUM(CustomerReceivable.outstandingMinor WHERE status IN ['OPEN', 'PARTIALLY_PAID'])`
   - `availableCreditMinor = Math.max(0, effectiveCreditLimitMinor - grossOutstandingMinor)`
   - **Unallocated advances (`CustomerPayment.unallocatedAdvanceMinor`) do NOT reduce `grossOutstandingMinor` and do NOT automatically free up credit limit.** To free limit, staff must explicitly allocate the advance to an open receivable.
   - If `grossOutstandingMinor + requestedCreditMinor > effectiveCreditLimitMinor`:
     - If `limitExceededAction === 'BLOCK'` → reject `409 CREDIT_LIMIT_EXCEEDED`.
     - If `limitExceededAction === 'REQUIRE_OVERRIDE'` → require `customers.credit.override` (`SHOP_OWNER` / `MANAGER`) + non-empty `overrideReason`.
6. **Overdue check:**
   - Any `OPEN` / `PARTIALLY_PAID` receivable where `dueDate + overdueGraceDays < todayIst` marks the account overdue.
   - If `overdueAction === 'BLOCK'` → require `customers.credit.override` (`SHOP_OWNER` / `MANAGER`) + non-empty `overrideReason`, else reject `409 CUSTOMER_OVERDUE_BLOCKED`.
7. **Cashier discount & override rule (Decision #10):**
   - `DEFAULT_CASHIER_MAX_DISCOUNT_BPS = 0` (unchanged from Phase 17).
   - Cashiers **cannot** self-approve credit-limit or overdue overrides (`overrideApprovedBy` is always derived from the authenticated `SHOP_OWNER`/`MANAGER` session, never from a client-supplied user ID).

### 3.3 Standalone Manual Udhaar (Decision #1)

- **Disabled by default** (`shopPolicy.allowStandaloneManualUdhaar === false` → `403 MANUAL_UDHAAR_DISABLED`).
- Only `SHOP_OWNER` may enable/disable `allowStandaloneManualUdhaar` via `PUT /customers/policy` (`customers.policy.manage`).
- Even when enabled, **only `SHOP_OWNER` and `MANAGER`** (`customers.udhaar.manual`) may post standalone manual Udhaar — **Cashiers are blocked**.
- Mandatory fields: `amountMinor > 0`, `dueDate` (or derived from `creditPeriodDays`), `reason` (mandatory audit trail), optional `referenceInvoiceNumber`, `notes`, and `Idempotency-Key`.
- Runs credit-limit & overdue checks inside `runInStrictTransaction` under `Customer.creditGuardVersion` lock.
- Creates `CustomerReceivable` (`sourceType: 'MANUAL_UDHAAR'`) and `CustomerLedgerEntry` (`CREDIT_SALE`, `DEBIT_RECEIVABLE`, `+amountMinor`). Does **not** affect inventory or generate a GST tax invoice.

### 3.4 POS Full Credit & Split Credit Checkout

1. Cashier selects an **active, non-archived customer** (walk-in / anonymous credit sales **strictly blocked** with `400 CUSTOMER_REQUIRED_FOR_CREDIT`).
2. Payment modal supports:
   - Full `CREDIT` (`tenders: [{ method: 'CREDIT', amountMinor: grandTotalMinor }]`)
   - `SPLIT` combining any of `CASH`, `UPI`, `CARD`, and **at most one `CREDIT` tender** (e.g., `CASH + CREDIT`, `UPI + CREDIT`, `CASH + UPI + CREDIT`).
3. Server executes all validation, stock deduction, invoice numbering, receivable creation, credit-limit check, and ledger entry inside **one strict MongoDB transaction** (Section 6).

### 3.5 Customer Collections, Multi-Invoice Allocation & Advances

- Record manual collection (`CASH`, `UPI`, `CARD`, `BANK_TRANSFER`, `CHEQUE`, `OTHER`) with optional external reference / UTR / cheque # (duplicate-protected per `{ shopId, method, normalizedReferenceNo }`).
- **Three allocation modes:**
  1. **Manual Allocation:** Explicit `{ receivableId, amountMinor }` array.
  2. **Auto-FIFO Allocation:** Opt-in helper allocating oldest-due `OPEN`/`PARTIALLY_PAID` receivables first (previewed before confirming).
  3. **Unallocated Advance:** Leftover `totalReceivedMinor - allocatedSumMinor > 0` stored as `unallocatedAdvanceMinor` on `CustomerPayment`.
- **Subsequent Advance Allocation (Decision #5):** Separate endpoint writing append-only `CustomerAllocationEvent` (durable idempotency, exact Phase 18C.1 pattern). Updates `CustomerReceivable` and `CustomerPayment.unallocatedAdvanceMinor`. **Writes zero rows to `CustomerLedgerEntry`!**
- **Zero-double-count ledger posting at collection:** Post `CUSTOMER_PAYMENT` (`-allocatedAtReceiptMinor`, if `> 0`) and/or `CUSTOMER_ADVANCE` (`-unallocatedAtReceiptMinor`, if `> 0`). Net ledger delta always equals `-totalReceivedMinor`.

### 3.6 Returns Against Full or Split Credit Sales — Return Allocation Priority (Decision #4)

Original `Sale` stays untouched (Phase 17 rule). When returning value `totalReturnMinor` on a sale containing a `CREDIT` tender:

```text
1. Compute eligible unpaid credit exposure on the linked CustomerReceivable:
   creditReductionMinor = Math.min(totalReturnMinor, linkedReceivable.outstandingMinor)

2. Apply creditReductionMinor FIRST (if > 0):
   - linkedReceivable.returnedMinor += creditReductionMinor
   - Recompute linkedReceivable.outstandingMinor & status
   - Insert CustomerLedgerEntry (SALES_RETURN, CREDIT_RECEIVABLE, -creditReductionMinor)
   - Insert Refund (method: 'KHATA_ADJUSTMENT', status: 'APPLIED_TO_KHATA', amountMinor: creditReductionMinor)

3. Compute remaining eligible return value:
   remainingMinor = totalReturnMinor - creditReductionMinor

4. If remainingMinor > 0 (must not exceed net cash/UPI/card/collected amounts already paid on this sale minus prior non-Khata refunds):
   Actor explicitly selects settlement choice:
   - Option A (Original payment refund): CASH / UPI_MANUAL / CARD_MANUAL
     -> Insert Refund (method: selected, amountMinor: remainingMinor)
     -> Zero CustomerLedgerEntry (money went back to customer, not held in Khata)
   - Option B (Explicit Customer Advance): CUSTOMER_ADVANCE
     -> Insert Refund (method: 'CUSTOMER_ADVANCE', status: 'APPLIED_TO_KHATA', amountMinor: remainingMinor)
     -> Insert CustomerPayment (method: 'RETURN_CREDIT_ADVANCE', verificationSource: 'RETURN_SETTLEMENT',
          status: 'RECORDED', amountMinor: remainingMinor, allocatedTotalMinor: 0,
          unallocatedAdvanceMinor: remainingMinor)
     -> Insert CustomerLedgerEntry (CUSTOMER_ADVANCE, CREDIT_RECEIVABLE, -remainingMinor)
```

**Worked example (split sale):**

- `Sale = ₹1,000` (`CASH ₹400` + `CREDIT ₹600`).
- Customer later pays `₹200` _Jama_ toward the receivable → `linkedReceivable.outstandingMinor = ₹400`.
- Customer returns `₹550` worth of sellable goods:
  - Step 1–2: First **`₹400`** reduces `linkedReceivable.outstandingMinor` to `₹0` (`SETTLED`), posting `SALES_RETURN (-₹400)` and `Refund(KHATA_ADJUSTMENT, ₹400)`.
  - Step 3–4: Remaining **`₹150`** is explicitly refunded via `CASH` (or `UPI_MANUAL`/`CARD_MANUAL`) **or** explicitly credited as a `₹150` `CUSTOMER_ADVANCE` (`+₹150` unallocated advance, `-₹150` ledger credit).
- Cash is **never** refunded for unpaid _Udhaar_, and the reconciliation invariant stays exact in both Option A and Option B!

### 3.7 Owner-Only Collection Reversal & Financial Adjustments (Decision #7)

- **Payment reversal (`customers.payments.reverse` — `SHOP_OWNER` only):** Handles bounced cheques or erroneous collections. Requires mandatory `reversalReason`. Marks `CustomerPayment.status = 'REVERSED'`, decrements `CustomerReceivable.paidMinor` (recomputing `outstandingMinor` and reopening `OPEN`/`PARTIALLY_PAID`), zeroes `unallocatedAdvanceMinor`, and appends compensating `PAYMENT_REVERSAL` (`DEBIT_RECEIVABLE`, `+amountMinor`) in `CustomerLedgerEntry`. Note: opening-advance migration entries or return-credit advances also carry explicit reversal guards (e.g., reject reversal of `RETURN_CREDIT_ADVANCE` via payment reversal; reverse via return audit if ever needed).
- **Financial credit adjustment (`customers.adjustments.create` — `SHOP_OWNER` only):** Bad-debt write-off, rounding dispute, or opening-balance correction. Mandatory `adjustmentReason` and `Idempotency-Key`.

### 3.8 Customer Statement, Reminders & Aging (Decision #8)

- **Aging:** Primary aging bucket uses **`dueDate`** (`0–30`, `31–60`, `61–90`, `90+` days past/until due, consistent with Phase 18's IST date-only `calculateInvoiceAgingMetrics` — e.g., `daysPastDue = todayIst - dueDate`). **`invoiceAgeDays`** (`todayIst - issueDate`) is returned and displayed in a separate column for full transparency.
- **Statement:** Printable A4 (`@media print`) + formula-safe CSV export showing `Opening Balance Brought Forward`, ledger entries (`Udhaar (+)` / `Jama (-)`), `Closing Baaki Balance`, and a separate **Allocation Events** appendix (from `CustomerAllocationEvent`, never zero-delta ledger rows).
- **Reminders:** Honest EN/HI `wa.me` draft links + printable statement + optional manual call/draft log (`CustomerReminderLog`).

---

## 4. Customer Ledger Accounting Conventions

### 4.1 Core Principles

1. **Strictly Append-Only:** `CustomerLedgerEntry` forbids `save` (updates), `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `findOneAndReplace`, `deleteOne`, `deleteMany`, `findOneAndDelete`, and mutating `bulkWrite` (reusing [immutability.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/immutability.ts)).
2. **NO Separately Mutable Customer Balance:** `Customer` does **NOT** store `currentBalanceMinor`, `outstandingMinor`, or `totalUdhaarMinor`. Every balance shown in UI/API and enforced in credit checks is computed authoritatively inside the transaction.
3. **Receivable-Centric Sign Convention** (mirrors Stitch's `Udhaar (+)` / `Jama (-)` / `Running Baaki` and is the exact inverse of Phase 18's payable-centric supplier ledger):
   - **`DEBIT_RECEIVABLE`** → `signedAmountMinor > 0` (**increases** what the customer owes the shop — _Udhaar / Baaki increases_).
   - **`CREDIT_RECEIVABLE`** → `signedAmountMinor < 0` (**decreases** what the customer owes the shop — _Jama / Wapsi / Advance reduces Baaki_).
   - **No zero-delta `MEMO_NEUTRAL` rows allowed** (`signedAmountMinor !== 0` enforced in `pre('validate')`!).

### 4.2 Exact `CustomerLedgerEntry` Event-Type Table (Decision #5)

| `entryType`         | `direction`                               | `signedAmountMinor`                                           | Trigger / Source Doc                               | Effect on Baaki                                                         |
| ------------------- | ----------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------- |
| `OPENING_BALANCE`   | `DEBIT_RECEIVABLE` or `CREDIT_RECEIVABLE` | `> 0` (_Baaki_) or `< 0` (_Jama_)                             | `CUSTOMER` (once at creation, mandatory reason)    | Sets initial carried balance from paper khata                           |
| `CREDIT_SALE`       | `DEBIT_RECEIVABLE`                        | `> 0` (`creditTender.amountMinor` **only**, or manual Udhaar) | `SALE` or `CUSTOMER_RECEIVABLE` (`MANUAL_UDHAAR`)  | Increases receivable by unpaid credit portion only                      |
| `CUSTOMER_PAYMENT`  | `CREDIT_RECEIVABLE`                       | `< 0` (`-allocatedAtReceiptMinor`)                            | `CUSTOMER_PAYMENT`                                 | Decreases receivable by payment allocated at collection                 |
| `CUSTOMER_ADVANCE`  | `CREDIT_RECEIVABLE`                       | `< 0` (`-unallocatedAtReceiptMinor`)                          | `CUSTOMER_PAYMENT` (incl. `RETURN_CREDIT_ADVANCE`) | Credits customer account immediately for excess/advance received        |
| `SALES_RETURN`      | `CREDIT_RECEIVABLE`                       | `< 0` (`-creditReductionMinor`)                               | `RETURN`                                           | Reduces receivable on credit sale return (never duplicates cash refund) |
| `PAYMENT_REVERSAL`  | `DEBIT_RECEIVABLE`                        | `> 0` (`+reversedPayment.amountMinor`)                        | `CUSTOMER_PAYMENT`                                 | Owner-only compensating entry restoring receivable / reversing advance  |
| `CREDIT_ADJUSTMENT` | `DEBIT_RECEIVABLE` or `CREDIT_RECEIVABLE` | `> 0` or `< 0`                                                | `CUSTOMER_ADJUSTMENT`                              | Owner-only audited write-off, dispute, or opening correction            |

> **Allocations are NOT ledger entries (Decision #5):** When an existing unallocated advance is allocated to an open receivable, only an append-only **`CustomerAllocationEvent`** document is inserted (plus transactional updates to `CustomerReceivable` and `CustomerPayment.unallocatedAdvanceMinor`). **Zero** `CustomerLedgerEntry` rows are written, eliminating both double-counting and zero-delta clutter.

### 4.3 Source-of-Truth Separation & Universal Reconciliation Invariants

| Concern                                                   | Authoritative Source of Truth                   | Never Duplicated In                                       |
| --------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------- |
| Commercial sale, GST, HSN, items, discounts               | `Sale` + `Invoice` (Phase 17)                   | `CustomerLedgerEntry`                                     |
| Cash / UPI / Card tender receipts at POS                  | `Payment` (Phase 17)                            | `CustomerLedgerEntry` (only `CREDIT` slice enters Khata!) |
| Stock movements & sellable balances                       | `StockMovement` + `InventoryBalance` (Phase 16) | `Customer` / `CustomerReceivable`                         |
| Unpaid obligation & due-date aging per bill               | `CustomerReceivable`                            | `Customer`                                                |
| Collection receipt, opening advance & return advance pool | `CustomerPayment`                               | `Customer`                                                |
| Advance-to-receivable allocation audit & idempotency      | `CustomerAllocationEvent`                       | `CustomerLedgerEntry`                                     |
| Historical running customer balance & audit trail         | `CustomerLedgerEntry` (append-only)             | Any mutable balance field on `Customer`                   |

**Invariant 1 — Universal Ledger-to-Subledger Reconciliation:**

$$\sum \text{CustomerLedgerEntry.signedAmountMinor} \;\equiv\; \sum \text{CustomerReceivable.outstandingMinor} \;-\; \sum_{\text{status} \neq \text{REVERSED}} \text{CustomerPayment.unallocatedAdvanceMinor}$$

**Invariant 2 — Per-Receivable Conservation:**

$$\text{outstandingMinor} = \text{principalMinor} - \text{paidMinor} - \text{returnedMinor} - \text{adjustedDownMinor}, \quad 0 \le \text{outstandingMinor} \le \text{principalMinor}$$

**Invariant 3 — Per-Payment Conservation (non-reversed):**

$$\text{allocatedTotalMinor} + \text{unallocatedAdvanceMinor} \equiv \text{amountMinor}, \quad \text{both } \ge 0$$

**Invariant 4 — Gross Credit Exposure (Decision #2):**

$$\text{grossOutstandingMinor} = \sum_{\text{status} \in \{\text{OPEN}, \text{PARTIALLY\_PAID}\}} \text{CustomerReceivable.outstandingMinor}$$

$$\text{availableCreditMinor} = \begin{cases} 0 & \text{if } \text{effectiveCreditLimitMinor} = \text{null} \\ \max(0,\; \text{effectiveCreditLimitMinor} - \text{grossOutstandingMinor}) & \text{otherwise} \end{cases}$$

**Invariant 5 — Archival Eligibility (Decision #6):**

$$\text{canArchive} \iff (\text{grossOutstandingMinor} = 0) \land (\text{unallocatedAdvanceMinor} = 0)$$

---

## 5. POS Credit Integration Design (Non-Breaking Extension of Phase 17)

### 5.1 Minimal Additive Changes to Existing Phase 17 Files

| File                                                                                                               | Planned Change (Milestones 19A–19D)                                                                                                                                                                                                                                                                                                                                                                                                 | Backwards Compatibility                                         |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [packages/contracts/src/pos.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/pos.ts)          | Add `'CREDIT'` to `paymentSummaryModeSchema`; `'CREDIT_ACCOUNT'` to `paymentVerificationSourceSchema`; `'RECORDED_CREDIT'` to `paymentStatusSchema`; `'KHATA_ADJUSTMENT'` and `'CUSTOMER_ADVANCE'` to `refundMethodSchema`; `'APPLIED_TO_KHATA'` to `refundStatusSchema`; optional `creditOverrideReason` on `checkoutRequestSchema`; optional `excessRefundSettlement: 'ORIGINAL_METHOD' \| 'CUSTOMER_ADVANCE'` on return request. | All existing `CASH`/`UPI`/`CARD`/`SPLIT` payloads remain valid. |
| [sale.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/sale.model.ts)                   | Add `'CREDIT'` to `paymentSummary` enum; add index `{ shopId: 1, customerId: 1, completedAt: -1 }`.                                                                                                                                                                                                                                                                                                                                 | Zero schema break for walk-in sales (`customerId: null`).       |
| [payment.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/payment.model.ts)             | Add `'CREDIT_ACCOUNT'` to `verificationSource` and `'RECORDED_CREDIT'` to `status`. Validate: `method === 'CREDIT'` requires `verificationSource === 'CREDIT_ACCOUNT'` and `status === 'RECORDED_CREDIT'`.                                                                                                                                                                                                                          | Cash/UPI/Card rules unchanged.                                  |
| [refund.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/refund.model.ts)               | Add `'KHATA_ADJUSTMENT'` and `'CUSTOMER_ADVANCE'` to `method`; add `'APPLIED_TO_KHATA'` to `status`.                                                                                                                                                                                                                                                                                                                                | Existing return/refund docs untouched.                          |
| [pos.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts)                 | Replace blanket `CREDIT` rejection with full customer/credit validation + transactional receivable & ledger creation; implement Decision #4 return allocation priority inside `createReturn`; separate collected cash/UPI/card from `RECORDED_CREDIT` in `listPayments` summary & CSV export.                                                                                                                                       | Zero behavior change for non-credit checkouts.                  |
| [PaymentModal.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/pos/components/PaymentModal.tsx) | Add `CREDIT` tab and optional `CREDIT` part in `SPLIT` mode (max 1 credit tender), showing selected customer's `grossOutstandingMinor`, `creditLimitMinor` (or _"Not configured"_), `availableCreditMinor`, overdue badge, and override reason field visible **only** to `SHOP_OWNER`/`MANAGER`.                                                                                                                                    | Existing non-credit UX preserved.                               |

### 5.2 Split Payment & Credit Rules at Checkout

- Maximum **1** `CREDIT` tender per checkout.
- Anonymous / walk-in customer (`customer.id` missing or not owned by shop) → **`400 CUSTOMER_REQUIRED_FOR_CREDIT`**.
- `tenders` with `CREDIT` require `customers.credit.sell`.
- Over-limit / null-limit / overdue exceptions require `customers.credit.override` (`SHOP_OWNER` / `MANAGER`) + non-empty `creditOverrideReason`.
- `sale.paymentSummary`: `'CREDIT'` (single credit tender) or `'SPLIT'` (2+ tenders incl. credit).
- `sale.paymentStatus`: `'PENDING'` (full credit) or `'PARTIAL'` (split with credit).
- `Payment` row for `CREDIT` slice: `verificationSource: 'CREDIT_ACCOUNT'`, `status: 'RECORDED_CREDIT'` — **never** counted as collected cash in daily register summaries!

### 5.3 Concurrency Protection Against Parallel Credit-Limit Bypass

Maintain a strictly non-financial **lock version counter** `creditGuardVersion: number` on `CustomerModel`. Inside **every** credit-mutating transaction (`checkoutSale` w/ `CREDIT`, manual Udhaar, `recordCustomerPayment`, `allocateCustomerAdvance`, `createReturn` on credit sale, `reverseCustomerPayment`, `createCreditAdjustment`, `archiveCustomer`):

1. Run `CustomerModel.findOneAndUpdate({ _id: customerId, shopId }, { $inc: { creditGuardVersion: 1 } }, { session, returnDocument: 'after' })` **before** reading receivables/payments/ledger balances.
2. MongoDB acquires a document-level write lock on that `Customer` doc, serializing concurrent operations on the **same customer** with zero contention across different customers.
3. On `WriteConflict` (`TransientTransactionError`), `session.withTransaction(...)` retries cleanly, sees the winner's committed receivable/ledger entry, and rejects over-limit or invalid archival accurately.

---

## 6. Database Models, Indexes & Transaction Boundaries

### 6.1 Proposed Collections (All Shop-Scoped, Leading `shopId` Indexes)

| Model / Collection                                           | Key Fields (All Money = Integer Paise)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Required Indexes                                                                                                                                                                                                                                                                                                                                                       | Immutability / Guards                                                                                                                               |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`Customer`** (`customers`)                                 | `shopId`, `customerCode` (`CUST-00001`), `name`, `phone`, `alternatePhone`, `email`, `address`, `gstin` (nullable uppercase), `segment`, `tags[]`, `notes`, `preferredChannel`, `creditEnabled`, `creditLimitMinor` (nullable; `null` = **not configured**, never unlimited), `creditPeriodDays` (nullable), `openingBalanceMinor`, `openingBalanceDirection` (nullable if 0), `openingBalanceReason` (nullable if 0), `status` (`ACTIVE \| ON_HOLD \| ARCHIVED`), **`creditGuardVersion`** (lock only — NOT a balance), `createdBy`, `updatedBy`. **No mutable balance field.**                                                        | `{ shopId: 1, customerCode: 1 }` unique; `{ shopId: 1, gstin: 1 }` partial unique (`gstin: { $type: 'string' }`); `{ shopId: 1, phone: 1 }` non-unique (duplicate warning); `{ shopId: 1, status: 1, name: 1 }`.                                                                                                                                                       | `openingBalanceMinor`, `openingBalanceDirection`, `openingBalanceReason` immutable; block hard deletes; archival blocked if open balance/advance.   |
| **`ShopCreditPolicy`** (`shopCreditPolicies`)                | `shopId`, `creditEnabledByDefault` (`false`), `defaultCreditLimitMinor` (`null`), `defaultCreditPeriodDays` (`15`), `overdueGraceDays` (`0`), `overdueAction` (`'BLOCK'`), `limitExceededAction` (`'REQUIRE_OVERRIDE'`), `allowStandaloneManualUdhaar` (`false`), `updatedBy`.                                                                                                                                                                                                                                                                                                                                                          | `{ shopId: 1 }` unique.                                                                                                                                                                                                                                                                                                                                                | Owner-only updates (`customers.policy.manage`).                                                                                                     |
| **`CustomerReceivable`** (`customerReceivables`)             | `shopId`, `customerId`, `receivableNumber` (`REC-2627-000001`), `sourceType` (`SALE \| OPENING_BALANCE \| MANUAL_UDHAAR \| CREDIT_ADJUSTMENT`), `sourceDocId` (nullable), `invoiceNumber` (nullable), `issueDate` (`YYYY-MM-DD`), `dueDate` (`YYYY-MM-DD`), `principalMinor` (`>= 1`), `paidMinor`, `returnedMinor`, `adjustedDownMinor`, `outstandingMinor`, `status` (`OPEN \| PARTIALLY_PAID \| SETTLED \| WRITTEN_OFF`), `overrideApprovedBy`, `overrideReason`, `reason` (mandatory for manual/opening/adjustment), `idempotencyKey`, `requestHash`, `notes`, `createdBy`.                                                         | `{ shopId: 1, receivableNumber: 1 }` unique; `{ shopId: 1, idempotencyKey: 1 }` unique; `{ shopId: 1, sourceType: 1, sourceDocId: 1 }` partial unique (where `sourceDocId` is ObjectId); `{ shopId: 1, customerId: 1, status: 1, dueDate: 1 }`; `{ shopId: 1, status: 1, dueDate: 1 }`.                                                                                | `principalMinor`, `sourceType`, `sourceDocId`, `customerId`, `issueDate` immutable; Invariant 2 enforced; block delete.                             |
| **`CustomerPayment`** (`customerPayments`)                   | `shopId`, `customerId`, `receiptNumber` (`RCP-2627-000001`), `paymentDate` (`YYYY-MM-DD`), `method` (`CASH \| UPI \| CARD \| BANK_TRANSFER \| CHEQUE \| OTHER \| OPENING_ADVANCE \| RETURN_CREDIT_ADVANCE`), `verificationSource` (`CASH_COUNTER \| MANUAL_ENTRY \| OPENING_MIGRATION \| RETURN_SETTLEMENT`), `status` (`RECORDED \| RECORDED_MANUAL \| REVERSED`), `amountMinor` (`>= 1`), `allocatedTotalMinor`, `unallocatedAdvanceMinor`, `allocations[]`, `referenceNo`, `normalizedReferenceNo`, `chequeDate`, `bankName`, `notes`, `reversedAt`, `reversedBy`, `reversalReason`, `idempotencyKey`, `requestHash`, `collectedBy`. | `{ shopId: 1, receiptNumber: 1 }` unique; `{ shopId: 1, idempotencyKey: 1 }` unique; `{ shopId: 1, method: 1, normalizedReferenceNo: 1 }` partial unique (`normalizedReferenceNo: { $type: 'string' }`, `status: { $in: ['RECORDED', 'RECORDED_MANUAL'] }`); `{ shopId: 1, customerId: 1, paymentDate: -1 }`; `{ shopId: 1, verificationSource: 1, paymentDate: -1 }`. | Immutable financial header; Invariant 3 enforced; block delete; `OPENING_ADVANCE` & `RETURN_CREDIT_ADVANCE` excluded from cash-collected reporting! |
| **`CustomerAllocationEvent`** (`customerAllocationEvents`)   | Mirror of Phase 18C.1 `AdvanceAllocationEvent`: `shopId`, `paymentId`, `customerId`, `idempotencyKey`, `requestHash`, `allocations[]`, `allocatedTotalMinor`, `resultingAllocatedTotalMinor`, `resultingUnallocatedAdvanceMinor`, `responseSnapshot`, `allocatedBy`.                                                                                                                                                                                                                                                                                                                                                                    | `{ shopId: 1, paymentId: 1, idempotencyKey: 1 }` unique; `{ shopId: 1, paymentId: 1, createdAt: -1 }`.                                                                                                                                                                                                                                                                 | Strictly append-only (all mutations & `bulkWrite` blocked). **Only** record of advance allocations (Decision #5).                                   |
| **`CustomerLedgerEntry`** (`customerLedgerEntries`)          | `shopId`, `customerId`, `entryType` (Section 4.2 — **no** `PAYMENT_ALLOCATION`), `direction` (`DEBIT_RECEIVABLE \| CREDIT_RECEIVABLE` — **no** `MEMO_NEUTRAL`), `signedAmountMinor` (non-zero safe integer paise), `currency: 'INR'`, `entryDate` (`YYYY-MM-DD`), `sourceDocType` (`CUSTOMER \| SALE \| CUSTOMER_RECEIVABLE \| CUSTOMER_PAYMENT \| RETURN \| CUSTOMER_ADJUSTMENT`), `sourceDocId`, `sourceDocRef`, `notes`, `createdBy`.                                                                                                                                                                                                | `{ shopId: 1, customerId: 1, entryDate: -1, createdAt: -1 }`; `{ shopId: 1, entryType: 1, entryDate: -1 }`; `{ shopId: 1, sourceDocType: 1, sourceDocId: 1, entryType: 1 }` unique.                                                                                                                                                                                    | Strictly append-only (`immutability.ts`). `pre('validate')` rejects `0` or mismatched sign.                                                         |
| **`CustomerCounter`** (`customerCounters`)                   | `shopId`, `financialYear` (`2627` or `GLOBAL`), `prefix` (`CUST \| REC \| RCP \| ADJ`), `seq`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `{ shopId: 1, financialYear: 1, prefix: 1 }` unique.                                                                                                                                                                                                                                                                                                                   | Separate from POS `InvoiceCounter` & Kharidari `ProcurementCounter`.                                                                                |
| **`CustomerReminderLog`** (`customerReminderLogs`)           | `shopId`, `customerId`, `channel` (`WHATSAPP_DRAFT_OPENED \| MANUAL_CALL \| PRINTED_STATEMENT`), `messageSnapshot`, `amountDueSnapshotMinor`, `notes`, `loggedBy`, `loggedAt`.                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `{ shopId: 1, customerId: 1, loggedAt: -1 }`.                                                                                                                                                                                                                                                                                                                          | Honest manual tracking only — never claims SMS/WhatsApp delivery.                                                                                   |
| **`CustomerCreditLimitEvent`** (`customerCreditLimitEvents`) | `shopId`, `customerId`, `previousLimitMinor`, `newLimitMinor`, `previousCreditEnabled`, `newCreditEnabled`, `previousCreditPeriodDays`, `newCreditPeriodDays`, `reason` (mandatory 3–300 chars), `changedBy`, `createdAt`.                                                                                                                                                                                                                                                                                                                                                                                                              | `{ shopId: 1, customerId: 1, createdAt: -1 }`; `{ shopId: 1, createdAt: -1 }`.                                                                                                                                                                                                                                                                                         | Strictly append-only (`save`, `update*`, `findOneAnd*`, `replace*`, `delete*`, `bulkWrite` blocked). Added during 19C.1 review.                     |
| **`CustomerCreditLimitEvent`** (`customerCreditLimitEvents`) | `shopId`, `customerId`, `previousLimitMinor`, `newLimitMinor`, `previousCreditEnabled`, `newCreditEnabled`, `previousCreditPeriodDays`, `newCreditPeriodDays`, `reason` (mandatory 3–300 chars), `changedBy`, `createdAt`.                                                                                                                                                                                                                                                                                                                                                                                                              | `{ shopId: 1, customerId: 1, createdAt: -1 }`; `{ shopId: 1, createdAt: -1 }`.                                                                                                                                                                                                                                                                                         | Strictly append-only (`save`, `update*`, `findOneAnd*`, `replace*`, `delete*`, `bulkWrite` blocked). Added during 19C.1 review.                     |

> **MongoDB 8.0 Partial Index Note:** Use `$in` filters (never `$ne`) on all partial unique index expressions.

### 6.2 Strict Transaction Boundaries (`runInStrictTransaction`)

| Operation                                | Single Atomic ACID Transaction Contents                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Create Customer (w/ opening balance)** | Insert `Customer` (+ `CUST` counter) → if `openingBalanceMinor > 0`: **if `DEBIT_RECEIVABLE`**: insert `CustomerReceivable` (`OPENING_BALANCE`) + `CustomerLedgerEntry` (`OPENING_BALANCE`, `+amount`); **if `CREDIT_RECEIVABLE`**: insert `CustomerPayment` (`OPENING_ADVANCE` / `OPENING_MIGRATION`) + `CustomerLedgerEntry` (`OPENING_BALANCE`, `-amount`).                                                                     |
| **Archive Customer**                     | Lock `Customer` (`$inc creditGuardVersion`) → Compute `grossOutstandingMinor` & `unallocatedAdvanceMinor` → Reject `409 CUSTOMER_HAS_OPEN_BALANCE` if either `> 0` → Set `status = 'ARCHIVED'`.                                                                                                                                                                                                                                    |
| **POS Credit / Split Checkout**          | Check `Sale` idempotency → Lock `Customer` (`$inc creditGuardVersion`) → Verify active, `creditEnabled`, `effectiveCreditLimitMinor !== null` (else override), gross limit check (Decision #2), overdue check → Atomic `INV`/`SAL`/`REC` counters → Insert `Sale` + `Payment`(s) + `Invoice` → Deduct `InventoryBalance` + append `SALE` `StockMovement`(s) → Insert `CustomerReceivable` + `CustomerLedgerEntry` (`CREDIT_SALE`). |
| **Standalone Manual Udhaar**             | Verify `shopPolicy.allowStandaloneManualUdhaar === true` & Owner/Manager role & mandatory reason → Check idempotency → Lock `Customer` → Credit limit/overdue checks → Atomic `REC` counter → Insert `CustomerReceivable` (`MANUAL_UDHAAR`) + `CustomerLedgerEntry` (`CREDIT_SALE`).                                                                                                                                               |
| **Record Collection**                    | Check `CustomerPayment` idempotency → Lock `Customer` → Validate owned open `CustomerReceivable` docs & bounds → Atomic `RCP` counter → Update allocated `CustomerReceivable`(s) → Insert `CustomerPayment` → Insert `CustomerLedgerEntry` (`CUSTOMER_PAYMENT` and/or `CUSTOMER_ADVANCE`).                                                                                                                                         |
| **Allocate Unallocated Advance**         | Check `CustomerAllocationEvent` (`{ shopId, paymentId, idempotencyKey }`) → Lock `Customer` → Verify `payment` not `REVERSED` & `allocSum <= unallocatedAdvanceMinor` → Update `CustomerReceivable`(s) + `CustomerPayment` → Insert append-only `CustomerAllocationEvent` (w/ `responseSnapshot`). **Zero `CustomerLedgerEntry` rows written.**                                                                                    |
| **Return Against Credit Sale**           | Check `Return` idempotency → Lock `Customer` → Validate returnable qty → Restock eligible items (`CUSTOMER_RETURN`) → Insert `Return` → Apply Decision #4 priority (`KHATA_ADJUSTMENT` first up to `outstandingMinor`, then original refund payout OR `CUSTOMER_ADVANCE` payment+ledger entry).                                                                                                                                    |
| **Owner-Only Payment Reversal**          | Verify `SHOP_OWNER` & idempotency & mandatory reason → Lock `Customer` → Verify payment not `REVERSED` (and eligible) → Reopen allocated `CustomerReceivable`(s) → Mark `CustomerPayment` `REVERSED` (`unallocatedAdvanceMinor = 0`) → Append compensating `PAYMENT_REVERSAL` (`+amountMinor`) ledger entry.                                                                                                                       |
| **Owner-Only Credit Adjustment**         | Verify `SHOP_OWNER` & idempotency & mandatory reason → Lock `Customer` → Update targeted receivable (`adjustedDownMinor`) or insert adjustment receivable (`+debit`) → Insert `CREDIT_ADJUSTMENT` ledger entry.                                                                                                                                                                                                                    |

---

## 7. API Endpoint Inventory

Base paths: `/api/v1/shops/:shopId/customers` (and extensions to `/api/v1/shops/:shopId/pos`). Middleware on every route: `authenticate → requireShopMembership → authorize(permission)`.

### 7.1 Customers, Policy & Reporting

| Method  | Path                                  | Permission                               |                   Idempotency                   | Purpose                                                                                                                                             |
| ------- | ------------------------------------- | ---------------------------------------- | :---------------------------------------------: | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/customers/overview`                 | `customers.read`                         |                        —                        | KPIs (total, active, with dues, total Baaki, collected this month excluding migrations/return advances, overdue), trend, top Baaki, recent activity |
| `GET`   | `/customers/policy`                   | `customers.read`                         |                        —                        | Fetch shop default credit policy                                                                                                                    |
| `PUT`   | `/customers/policy`                   | `customers.policy.manage` _(Owner-only)_ |                        —                        | Update shop default credit policy (incl. `allowStandaloneManualUdhaar`)                                                                             |
| `GET`   | `/customers`                          | `customers.read`                         |                        —                        | Search, filter (`segment`, `status`, `hasDues`, `overdue`), sort, paginate (balances derived live)                                                  |
| `POST`  | `/customers`                          | `customers.manage`                       | Recommended (required if opening balance `> 0`) | Create customer (+ duplicate-phone warnings + positive/negative opening balance w/ mandatory reason)                                                |
| `GET`   | `/customers/:customerId`              | `customers.read`                         |                        —                        | Profile, live derived gross outstanding/advance/available credit, credit policy, overdue summary                                                    |
| `PATCH` | `/customers/:customerId`              | `customers.manage`                       |                        —                        | Edit contact/address/tags/notes (modifying `creditEnabled`, `creditLimitMinor`, `creditPeriodDays` also requires `customers.credit.limit.manage`)   |
| `POST`  | `/customers/:customerId/archive`      | `customers.manage`                       |                        —                        | Soft-archive customer (blocked with `409 CUSTOMER_HAS_OPEN_BALANCE` if non-zero receivable or advance)                                              |
| `GET`   | `/customers/:customerId/sales`        | `sales.read`                             |                        —                        | Customer POS purchase history (separated from Khata ledger; Cashiers see own sales only)                                                            |
| `GET`   | `/customers/receivables/aging`        | `customers.ledger.read`                  |                        —                        | Aging buckets (`0–30`, `31–60`, `61–90`, `90+`) anchored on **`dueDate`**, plus separate `invoiceAgeDays`                                           |
| `GET`   | `/customers/receivables/aging/export` | `customers.statements.export`            |                        —                        | Formula-safe CSV export of outstanding receivables                                                                                                  |
| `GET`   | `/customers/insights`                 | `reports.read`                           |                        —                        | Top customers by sales, top by outstanding credit, repeat rate, overdue risk                                                                        |

### 7.2 Khata Ledger, Receivables, Collections & Statements

| Method | Path                                      | Permission                                                             | Idempotency  | Purpose                                                                                                                          |
| ------ | ----------------------------------------- | ---------------------------------------------------------------------- | :----------: | -------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/customers/:customerId/ledger`           | `customers.ledger.read`                                                |      —       | Append-only ledger entries, running Baaki, totals, reconciliation status, and linked allocation events list                      |
| `GET`  | `/customers/:customerId/receivables`      | `customers.ledger.read`                                                |      —       | Open/partially-paid/settled receivables for allocation & aging                                                                   |
| `GET`  | `/customers/:customerId/statement`        | `customers.ledger.read`                                                |      —       | Date-range statement (`openingBroughtForward`, entries, `closingBaaki`, allocation appendix)                                     |
| `GET`  | `/customers/:customerId/statement/export` | `customers.statements.export`                                          |      —       | Formula-safe CSV statement export                                                                                                |
| `POST` | `/customers/:customerId/udhaar`           | `customers.udhaar.manual` _(Owner/Manager only; gated by policy flag)_ | **Required** | Standalone manual Udhaar entry (mandatory reason + audit)                                                                        |
| `POST` | `/customers/:customerId/adjustments`      | `customers.adjustments.create` _(Owner-only)_                          | **Required** | Audited debit/credit adjustment with mandatory reason                                                                            |
| `GET`  | `/customers/payments`                     | `customers.ledger.read`                                                |      —       | Shop-wide collection history (filters by `verificationSource` so migrations/return advances stay distinct from cash collections) |
| `POST` | `/customers/:customerId/payments`         | `customers.payments.collect`                                           | **Required** | Record collection, multi-invoice allocation, and/or unallocated advance                                                          |
| `GET`  | `/customers/payments/:paymentId`          | `customers.ledger.read`                                                |      —       | Collection receipt details & allocation events                                                                                   |
| `POST` | `/customers/payments/:paymentId/allocate` | `customers.payments.collect`                                           | **Required** | Durable idempotent advance allocation (`CustomerAllocationEvent` only)                                                           |
| `POST` | `/customers/payments/:paymentId/reverse`  | `customers.payments.reverse` _(Owner-only)_                            | **Required** | Owner-only reversal reopening receivables + compensating ledger entry                                                            |
| `POST` | `/customers/:customerId/reminders/log`    | `customers.read`                                                       |      —       | Log manual WhatsApp draft launch / phone call follow-up                                                                          |

### 7.3 POS Extensions (Reusing `/api/v1/shops/:shopId/pos`)

- `POST /pos/checkout`: accepts `CREDIT` or split with `CREDIT`, enforces customer validation, null-limit rule, gross credit-limit check, overdue policy, and atomic `CustomerReceivable` + `CustomerLedgerEntry`.
- `POST /pos/sales/:saleId/returns`: applies Decision #4 return allocation priority (`KHATA_ADJUSTMENT` first, then original refund method or explicit `CUSTOMER_ADVANCE`).
- `GET /pos/payments` & `/pos/payments/export`: cleanly separates collected Cash/UPI/Card from `CREDIT_ACCOUNT` (`RECORDED_CREDIT`).

---

## 8. Final RBAC Permission Matrix (Decision #7 & #10)

| Permission                         |  Status  | `SHOP_OWNER` | `MANAGER` |   `CASHIER`   | Notes                                                                                                                                     |
| ---------------------------------- | :------: | :----------: | :-------: | :-----------: | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `customers.read`                   | Existing |     Yes      |    Yes    |      Yes      | Search/select customers in POS; view basic profile & POS credit eligibility summary                                                       |
| `customers.manage`                 | Existing |     Yes      |    Yes    |      No       | Add/edit/archive customer contact details (archival blocked if open balance/advance)                                                      |
| `customers.policy.manage`          | **New**  |   **Yes**    |  **No**   |    **No**     | **Owner-only** — shop-level default credit policy & `allowStandaloneManualUdhaar` toggle                                                  |
| `customers.credit.limit.manage`    | **New**  |   **Yes**    |  **Yes**  |    **No**     | Manage per-customer `creditEnabled`, `creditLimitMinor`, `creditPeriodDays` (`SHOP_OWNER` & `MANAGER`; `CASHIER` denied)                  |
| `customers.ledger.read`            | **New**  |     Yes      |    Yes    |    **No**     | Full Khata ledger, aging, collection history, receivables _(Cashier sees only live POS eligibility / available credit badge at checkout)_ |
| `customers.credit.sell`            | **New**  |     Yes      |    Yes    |    **Yes**    | Process credit/split POS sales strictly **within** approved customer limit (not overdue, non-null limit)                                  |
| `customers.udhaar.manual`          | **New**  |     Yes      |    Yes    |    **No**     | Standalone non-POS Udhaar (requires `shopPolicy.allowStandaloneManualUdhaar === true` + mandatory reason)                                 |
| `customers.credit.override`        | **New**  |     Yes      |    Yes    |    **No**     | Approve over-limit / null-limit / overdue credit exceptions with mandatory `overrideReason`                                               |
| `customers.payments.collect`       | **New**  |     Yes      |    Yes    |    **Yes**    | Record Cash/UPI/Card/Bank/Cheque _Jama_ collections & advance allocations                                                                 |
| `customers.payments.reverse`       | **New**  |   **Yes**    |  **No**   |    **No**     | **Owner-only** — reverses collections and reopens receivables                                                                             |
| `customers.adjustments.create`     | **New**  |   **Yes**    |  **No**   |    **No**     | **Owner-only** — bad-debt write-offs, dispute adjustments, opening balance corrections                                                    |
| `customers.opening_advance.create` | **New**  |   **Yes**    |  **No**   |    **No**     | **Owner-only** — create negative opening _Jama_ advance (`OPENING_ADVANCE`) that grants spendable Khata credit immediately                |
| `customers.statements.export`      | **New**  |     Yes      |    Yes    |    **No**     | Formula-safe CSV export of statements & aging                                                                                             |
| `pos.discount.apply`               | Existing |     Yes      |    Yes    | **No** (`0%`) | Preserves Phase 17's `DEFAULT_CASHIER_MAX_DISCOUNT_BPS = 0`                                                                               |

_All checks are enforced authoritatively server-side on every endpoint and reflected cleanly in UI route guards._

---

## 9. Frontend Screen Inventory & Route Map

Mounted under **both** `/app/:shopId/customers*` and `/staff/:shopId/customers*` via `useCustomersBasePath()` (matching Phases 16–18).

| Stitch Ref                  | Screen / View                                                                         | Route (relative to `/app/:shopId` & `/staff/:shopId`) | Primary Permission           |
| --------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------- |
| `customers_khata_1`         | Customer Overview                                                                     | `customers`                                           | `customers.read`             |
| `customers_khata_2`         | Customer Directory                                                                    | `customers/directory`                                 | `customers.read`             |
| `customers_khata_3`         | Add / Edit Customer (+ optional GSTIN + opening balance direction/reason)             | `customers/new`, `customers/:customerId/edit`         | `customers.manage`           |
| `customers_khata_4`         | Customer Profile (Sales tab separated from Khata tab; no fake loyalty pts)            | `customers/:customerId`                               | `customers.read`             |
| `customers_khata_5`         | Customer Khata Ledger (+ linked Allocation Events panel)                              | `customers/:customerId/ledger`                        | `customers.ledger.read`      |
| `customers_khata_6`         | Record Udhaar (hidden/disabled unless `allowStandaloneManualUdhaar === true`)         | `customers/udhaar/new`                                | `customers.udhaar.manual`    |
| `customers_khata_7` + _Gap_ | Collect Payment (_Jama_) + Multi-Invoice Allocation + Advance Allocation              | `customers/payments`                                  | `customers.payments.collect` |
| `customers_khata_8`         | Receivables & Aging (`0–30`, `31–60`, `61–90`, `90+` by `dueDate` + `invoiceAgeDays`) | `customers/aging`                                     | `customers.ledger.read`      |
| `customers_khata_9`         | Printable Customer Statement (`@media print` + CSV + allocation appendix)             | `customers/:customerId/statement`                     | `customers.ledger.read`      |
| `customers_khata_10`        | Payment Reminders (`wa.me` drafts + manual call logs)                                 | `customers/reminders`                                 | `customers.read`             |
| `customers_khata_11`        | Customer Insights & Trends                                                            | `customers/insights`                                  | `reports.read`               |
| _Gap fill_                  | Shop Credit Policy Settings (Owner-only)                                              | `customers/settings`                                  | `customers.policy.manage`    |

**Sub-nav (`CustomersSubNav`, `overflow-x-auto`):** `Overview`, `Directory`, `Payments`, `Aging`, `Reminders`, `Insights`, `Policy` (customer-specific `Profile`, `Khata`, `Statement`, and policy-gated `Record Udhaar` linked from context buttons).

**POS Frontend Integration:** Real `GET /customers` search inside `PosWorkspacePage` (keeping `Walk-in Customer` default) + `CREDIT` and `SPLIT + CREDIT` in `PaymentModal` showing gross outstanding, effective limit (or _"Not configured"_), available credit, overdue badge, and Owner/Manager-only override reason input.

---

## 10. Comprehensive Test Strategy

### 10.1 Pure Calculation Unit Tests (`server/tests/customers-calculations.test.ts`)

- Receivable balance & running-Baaki derivation across all 7 `CustomerLedgerEntry` types (confirming no zero-delta rows).
- Gross credit-limit math: `null` limit → `0` available & blocked; `0` limit → blocked; unallocated advances do **not** increase available credit.
- Positive & negative opening balance math (excluding `OPENING_MIGRATION` and `RETURN_SETTLEMENT` from cash collection KPIs).
- Multi-invoice FIFO and manual allocation math; partial payments & remainder advances.
- Split return allocation priority (unpaid receivable reduced first → remaining eligible amount refunded or converted to `CUSTOMER_ADVANCE`).
- Aging buckets (`0–30`, `31–60`, `61–90`, `90+` days) anchored on `dueDate` + separate `invoiceAgeDays` in `Asia/Kolkata`.
- CSV formula-injection escaping and Zod 4 validation.

### 10.2 Model, Index, Immutability & RBAC Tests (`server/tests/customers-models-rbac.test.ts`)

- Schema validators for all 8 collections; `CustomerLedgerEntry` rejects `signedAmountMinor === 0`, `PAYMENT_ALLOCATION`, and `MEMO_NEUTRAL`.
- Shop-scoped unique/partial indexes (duplicate GSTIN, duplicate payment ref, duplicate source-doc ledger posting, `$in`-based partial filters).
- Deep immutability hooks (`immutability.ts`) across dot-notation, update operators, aggregation pipelines, `replaceOne`, `delete*`, `bulkWrite`.
- Full RBAC matrix verification for `SHOP_OWNER`, `MANAGER`, `CASHIER` (including Owner-only policy/reversal/adjustments, Cashier blocked from ledger/limits/overrides/manual Udhaar/discounts).

### 10.3 Replica-Set Integration Tests (`server/tests/customers.test.ts` & `pos.test.ts` extensions)

1. **Credit checkout:** Full `CREDIT` sale creates `Sale`, `Invoice`, `Payment(RECORDED_CREDIT)`, `SALE` `StockMovement`, `CustomerReceivable`, and `CustomerLedgerEntry(CREDIT_SALE)` atomically; rejects anonymous credit sale, `creditEnabled: false`, and `creditLimitMinor: null` (without override).
2. **Split payments:** `CASH + UPI + CREDIT` splits cleanly; only `CREDIT` slice creates receivable & ledger entry.
3. **Concurrent credit-limit enforcement:** Two parallel checkouts against one customer's remaining limit (`creditGuardVersion` lock) — strictly one succeeds, the other gets `409 CREDIT_LIMIT_EXCEEDED`.
4. **Gross exposure rule:** Customer with ₹5,000 limit, ₹5,000 open receivable, and ₹3,000 unallocated advance is **still blocked** until advance is explicitly allocated.
5. **Standalone manual Udhaar:** Blocked by default (`403 MANUAL_UDHAAR_DISABLED`); blocked for Cashier even when enabled; succeeds for Owner/Manager with mandatory reason when Owner enables policy.
6. **Opening balances:** Positive _Baaki_ and negative _Jama_ opening balances with mandatory reason; negative _Jama_ excluded from collection KPIs.
7. **Archival guard:** Blocked (`409 CUSTOMER_HAS_OPEN_BALANCE`) when either `grossOutstandingMinor > 0` or `unallocatedAdvanceMinor > 0` (including concurrent checkout race!).
8. **Duplicate checkout retries:** Identical key replays cleanly (`200`, `Idempotent-Replayed: true`); changed payload returns `409 IDEMPOTENCY_KEY_REUSED`.
9. **Durable advance allocation:** Identical retry replays `responseSnapshot`, changed payload conflicts `409`, concurrent duplicates apply once, zero `CustomerLedgerEntry` rows added.
10. **Duplicate UTR/reference:** Rejected per `{ shopId, method, normalizedReferenceNo }`.
11. **Returns against credit/split sales:** Unpaid receivable reduced first (`KHATA_ADJUSTMENT`); excess refunded via original payment **or** converted to `CUSTOMER_ADVANCE` (`RETURN_SETTLEMENT`).
12. **Owner-only payment reversal & financial adjustments:** Owner reverses payment and reopens receivables; Manager/Cashier get `403`.
13. **Tenant isolation & RBAC:** Cross-shop IDs rejected (`404`); unauthorized actions rejected (`403`).
14. **Universal invariants & rollback:** Invariants 1–5 asserted after every sequence; simulated mid-transaction failures leave zero orphan rows.

### 10.4 Frontend RTL & Live `rs0` Smoke Tests

- `client/tests/customers.test.tsx`: EN/HI parity, overview/directory/ledger/collection/aging/statement/policy states, Cashier guard, Owner-only policy/reversal/adjustment visibility, `null` credit limit display, POS `CREDIT` & `SPLIT + CREDIT` modal behavior, manual WhatsApp disclaimer.
- Live Docker `mongo:8.0` `rs0` end-to-end smoke test (with strict synthetic-data cleanup) and browser verification (or honest environment limitation note).

---

## 11. Risks & Edge Cases

| Risk / Edge Case                                                               | Mitigation                                                                                                                                              |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Parallel checkouts or archival racing credit limit / balance**               | `Customer.creditGuardVersion` `$inc` write lock inside `runInStrictTransaction` serializes per customer without a mutable balance.                      |
| **Treating `null` credit limit as unlimited**                                  | Explicit check blocks credit sales when `effectiveCreditLimitMinor === null` (requires limit config or authorized override).                            |
| **Double-counting `CREDIT` in POS cash register**                              | `verificationSource = 'CREDIT_ACCOUNT'`, `status = 'RECORDED_CREDIT'`; UI separates _Sales Billed_, _Collected Cash/UPI/Card_, and _Udhaar Receivable_. |
| **Double-counting `OPENING_ADVANCE` / `RETURN_CREDIT_ADVANCE` as collections** | Distinct `verificationSource` values (`OPENING_MIGRATION`, `RETURN_SETTLEMENT`) excluded from collection trend KPIs.                                    |
| **Double-counting advance allocations in ledger**                              | Allocations create `CustomerAllocationEvent` only — zero `CustomerLedgerEntry` rows (Decision #5).                                                      |
| **Cash refund on unpaid credit sale**                                          | Returns reduce unpaid `CustomerReceivable` first (`KHATA_ADJUSTMENT`) before any cash/UPI payout or advance creation (Decision #4).                     |
| **Cashier triggering manual Udhaar**                                           | Separate `customers.udhaar.manual` permission (Owner/Manager only) + shop policy flag disabled by default (Decision #1).                                |
| **Archived customer hiding open dues or advance**                              | Archival strictly blocked when `grossOutstandingMinor > 0` or `unallocatedAdvanceMinor > 0` (Decision #6).                                              |
| **Bounced cheque after subsequent allocations**                                | Owner-only `PAYMENT_REVERSAL` reopens specifically allocated receivables and restores debit on ledger.                                                  |
| **Stale held bill resumed for blocked/overdue customer**                       | Credit limit, null-limit, and overdue checks re-run authoritatively at `checkoutSale`.                                                                  |
| **Duplicate phone numbers across family members**                              | Non-unique `{ shopId, phone }` index + soft warning list on create/edit.                                                                                |
| **Automated WhatsApp / SMS claims**                                            | Explicitly deferred until a provider is integrated; manual `wa.me` draft links + call logging only.                                                     |

---

## 12. Implementation Milestones

| Milestone | Scope                                                                                                                                                                                                             | Exit Criteria                                                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **19A**   | Shared Zod 4 contracts (`packages/contracts/src/customers.ts` + additive `pos.ts` / `api.ts` error codes) & pure calculation helpers (`calculations.ts`)                                                          | Unit tests passing, `format:check`, `typecheck`, `lint`, `build`.                                                                     |
| **19B**   | Database models (8 collections), indexes, deep immutability guards, RBAC permissions & model tests                                                                                                                | Replica-set model/index/RBAC tests passing, zero POS behavior changes yet.                                                            |
| **19C**   | Customer, Policy, Receivable, Collection, Advance Allocation, Manual Udhaar, Adjustment, Statement, Aging, Reminder & Insight backend APIs + **POS `CREDIT` / `SPLIT` checkout & credit-sale return integration** | All server unit + replica-set integration tests passing (incl. concurrent credit-limit, null-limit, archival guard & rollback tests). |
| **19D**   | Customers & Khata frontend (`client/src/features/customers/*`), EN/HI translations, **POS `PaymentModal` & customer selector integration**, RTL tests                                                             | All client + server tests, `format:check`, `typecheck`, `lint`, `build` passing.                                                      |
| **19E**   | Live `rs0` end-to-end smoke test, security/reconciliation audit, browser audit (or honest environment limitation note), docs update                                                                               | All checks green, clean synthetic-data cleanup, ready for Phase 19 commit review.                                                     |

---

## 13. Finalized Supplementary Decisions & Safeguards

All 10 primary business decisions (Section 0), the final 3 governance decisions, and 2 additional financial safeguards are now locked:

### Final Three Governance Decisions

1. **Per-customer credit limits (`customers.credit.limit.manage`):** **`SHOP_OWNER` & `MANAGER`** (`CASHIER` denied). Shop-level `customers.policy.manage` remains **Owner-only** (`SHOP_OWNER`). Both `SHOP_OWNER` and `MANAGER` may approve one-time credit exceptions via `customers.credit.override` with mandatory `overrideReason`.
2. **Negative opening balance (`Jama < 0`):** **Owner-only** (`customers.opening_advance.create`), because an opening advance creates immediate spendable credit without an underlying cash/bank receipt. Positive opening _Baaki_ (`DEBIT_RECEIVABLE > 0`) remains allowed for `SHOP_OWNER` / `MANAGER` with mandatory reason.
3. **Reversal of non-collection advances:** `PAYMENT_REVERSAL` applies strictly to real collection payments (`CASH`/`UPI`/`CARD`/`BANK_TRANSFER`/`CHEQUE`/`OTHER`). Mistaken `OPENING_ADVANCE` rows must be corrected via Owner-only `CREDIT_ADJUSTMENT`; reversing a `RETURN_CREDIT_ADVANCE` must go through return audit (`409 PAYMENT_REVERSAL_NOT_ALLOWED`).

### Two Additional Financial Safeguards

1. **Return-advance boundary & exact last-paisa conservation:** Proportional return allocations across multiple return lines or split tenders use exact `BigInt` arithmetic with final-unit remainder absorption so cumulative returns sum **strictly** to original line totals. Any `CUSTOMER_ADVANCE` generated from a credit/split sale return cannot exceed `totalReturnMinor - unpaidReceivableReductionMinor` **and** cannot exceed net collected non-credit amounts minus prior non-Khata refunds.
2. **Strict non-unlimited credit & collection KPI isolation:** Both `effectiveCreditLimitMinor === null` and `effectiveCreditLimitMinor === 0` strictly block non-override credit sales (`availableCreditMinor = 0`). Both `OPENING_MIGRATION` and `RETURN_SETTLEMENT` `CustomerPayment` records are permanently excluded from daily cash/UPI collection registers and trend charts.

---

## 14. Milestone 19A Implementation Details (Shared Contracts & Pure Calculations)

Implemented strictly without Mongoose models, database indexes, APIs, POS checkout behavior changes, or frontend screens:

- **Error codes:** [api.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/api.ts) — added 12 codes: `CUSTOMER_ARCHIVED`, `CUSTOMER_HAS_OPEN_BALANCE`, `CUSTOMER_REQUIRED_FOR_CREDIT`, `CREDIT_DISABLED`, `CREDIT_LIMIT_NOT_CONFIGURED`, `CREDIT_LIMIT_EXCEEDED`, `CUSTOMER_OVERDUE_BLOCKED`, `MANUAL_UDHAAR_DISABLED`, `INSUFFICIENT_ADVANCE`, `RECEIVABLE_HAS_ALLOCATIONS`, `INVALID_OPENING_BALANCE`, `PAYMENT_REVERSAL_NOT_ALLOWED`.
- **RBAC permission definitions:** [shop.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/shop.ts) and [permissions.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/rbac/permissions.ts) — registered 11 granular Khata permissions (`customers.policy.manage`, `customers.opening_advance.create`, `customers.payments.reverse`, `customers.adjustments.create` **Owner-only**; `customers.credit.limit.manage`, `customers.ledger.read`, `customers.udhaar.manual`, `customers.credit.override`, `customers.statements.export` Owner+Manager; `customers.credit.sell`, `customers.payments.collect` Owner+Manager+Cashier).
- **Additive POS schema extensions:** [pos.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/pos.ts) — added `'CREDIT'` (`paymentSummaryModeSchema`), `'CREDIT_ACCOUNT'` (`paymentVerificationSourceSchema`), `'RECORDED_CREDIT'` (`paymentStatusSchema`), optional `creditOverrideReason` (`checkoutRequestSchema`), and optional `excessRefundSettlement` (`createReturnRequestSchema`). Zero runtime changes to `pos.service.ts`. Extended `khataRefundMethodSchema` (`'KHATA_ADJUSTMENT'`, `'CUSTOMER_ADVANCE'`) and `khataRefundStatusSchema` (`'APPLIED_TO_KHATA'`) live in [customers.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/customers.ts) until Milestone 19B updates `RefundModel` (preventing widening existing Phase 17 `RefundModel.create` inputs before 19B/19C).
- **Shared Zod 4 contracts:** [customers.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/customers.ts), re-exported from [index.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/index.ts) — `ShopCreditPolicy`, `Customer`, `CustomerReceivable`, `CreateManualUdhaar`, `CustomerPayment`, `AllocateCustomerAdvance`, `ReverseCustomerPayment`, `CustomerAllocationEvent`, `CreateCustomerAdjustment`, `CustomerLedgerEntry` (7 entry types, zero `PAYMENT_ALLOCATION`/`MEMO_NEUTRAL`, non-zero integer paise enforced), `CustomerStatement`, `CreditReturnAllocationResult`, `CustomerAging`, `CustomerOverview`, and `CustomerReminderLog`.
- **Pure calculation engine:** [calculations.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/calculations.ts) — `BigInt` integer-paise helpers for doc numbering, reference normalization, opening _Baaki_/_Jama_ posting, receivable-centric ledger sign/running balance, receivable & payment conservation, `dueDate` aging + `overdueGraceDays` + separate `invoiceAgeDays`, gross credit exposure & `null`/`0` limit blocking, archival guard, FIFO/manual payment allocation, advance allocation, universal reconciliation, last-paisa proportional return allocation, and Decision #4 credit-sale return priority.
- **Unit test suite:** [customers-calculations.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/customers-calculations.test.ts).

---

## 15. Milestone 19B Implementation Details (Mongoose Models, Indexes & Persistence Integrity)

Implemented strictly without Customer/Khata APIs, services, frontend screens, or POS checkout behavior changes:

- **8 New Customer/Khata Models (`server/src/modules/customers/`):**
  - [customer.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customer.model.ts) (`customers`) — no mutable balance; `creditGuardVersion` concurrency lock only; immutable opening balance metadata; unique `{ shopId, customerCode }`, partial unique `{ shopId, gstin }`, non-unique `{ shopId, phone }`, `{ shopId, status, name }`.
  - [shopCreditPolicy.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/shopCreditPolicy.model.ts) (`shopCreditPolicies`) — unique `{ shopId }`, defaults matching Decision #3 (`creditEnabledByDefault: false`, `defaultCreditLimitMinor: null`, `allowStandaloneManualUdhaar: false`).
  - [customerReceivable.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerReceivable.model.ts) (`customerReceivables`) — unique `{ shopId, receivableNumber }`, `{ shopId, idempotencyKey }`, partial unique `{ shopId, sourceType, sourceDocId }`, `{ shopId, customerId, status, dueDate }`, `{ shopId, status, dueDate }`; Invariant 2 enforced.
  - [customerPayment.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerPayment.model.ts) (`customerPayments`) — unique `{ shopId, receiptNumber }`, `{ shopId, idempotencyKey }`, partial unique `{ shopId, method, normalizedReferenceNo }` (`status: { $in: ['RECORDED', 'RECORDED_MANUAL'] }`); Invariant 3 & source pairing enforced.
  - [customerAllocationEvent.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerAllocationEvent.model.ts) (`customerAllocationEvents`) — unique `{ shopId, paymentId, idempotencyKey }`; strictly append-only.
  - [customerLedgerEntry.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerLedgerEntry.model.ts) (`customerLedgerEntries`) — 7 entry types only, 2 directions only, non-zero sign validator, unique `{ shopId, sourceDocType, sourceDocId, entryType }`; strictly append-only.
  - [customerCounter.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerCounter.model.ts) (`customerCounters`) — unique `{ shopId, financialYear, prefix }`, separate from POS & Kharidari counters.
  - [customerReminderLog.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerReminderLog.model.ts) (`customerReminderLogs`) — strictly append-only manual reminder logs.
- **Persistence Integrity Helper:** [integrity.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/integrity.ts) — `lockCustomerInSession`, `nextCustomerDocNumber`, `assertReceivablesOwnedByCustomer`, `assertCustomerPaymentOwnedByCustomer`, `findDuplicateCustomerPhoneMatches`, reusing Phase 18's `assertSameShopDocument` and `immutability.ts` without duplication.
- **Additive POS Model Extensions:**
  - [sale.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/sale.model.ts) — added `'CREDIT'` to `paymentSummary` and index `{ shopId: 1, customerId: 1, completedAt: -1 }`.
  - [payment.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/payment.model.ts) — added `'CREDIT_ACCOUNT'` (`verificationSource`), `'RECORDED_CREDIT'` (`status`), and strict bidirectional pairing validation.
  - [refund.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/refund.model.ts) — added `'KHATA_ADJUSTMENT'`, `'CUSTOMER_ADVANCE'` (`method`), and `'APPLIED_TO_KHATA'` (`status`).
- **Replica-set Test Suite:** [customers-models-rbac.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/customers-models-rbac.test.ts).
- **19C.1 Review Extension:** Added append-only [customerCreditLimitEvent.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerCreditLimitEvent.model.ts) (`customerCreditLimitEvents`) with `{ shopId, customerId, createdAt: -1 }` and `{ shopId, createdAt: -1 }` indexes and full mutation/deletion/`bulkWrite` guards (expanding Milestone 19B from 8 to 9 customer/Khata collections).

---

## 16. Checkpoint 19C.4 Implementation Details (Owner-Only Customer Payment Reversals)

Implemented strictly as an isolated backend vertical slice without manual credit/debit adjustments, ledger/statement APIs, aging/reminders, POS `CREDIT`/`SPLIT` checkout, return/refund Khata integration, frontend screens, or payment gateways:

- **Endpoint & Authorization:**
  - `POST /api/v1/shops/:shopId/customers/:customerId/payments/:paymentId/reverse`
  - Permission: `customers.payments.reverse` (**`SHOP_OWNER` only**; `MANAGER` and `CASHIER` denied `403` at route level **and** defense-in-depth `roleHasPermission` check inside `reverseCustomerPayment`).
- **Reversal Eligibility (Never inferred from method alone):**
  - Payment must belong strictly to `(shopId, customerId)` (cross-shop/cross-customer returns `404 NOT_FOUND`).
  - `status` must be `'RECORDED'` or `'RECORDED_MANUAL'` (already `'REVERSED'` returns `409 CONFLICT`).
  - `method` must be in `['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']` **and** `verificationSource` must be in `['CASH_COUNTER', 'MANUAL_ENTRY']`.
  - `OPENING_ADVANCE` (`OPENING_MIGRATION`) and `RETURN_CREDIT_ADVANCE` (`RETURN_SETTLEMENT`) are explicitly rejected with `409 PAYMENT_REVERSAL_NOT_ALLOWED`.
  - Mandatory normalized non-empty `reason` (`minlength: 3`, `maxlength: 300`) and required `idempotencyKey`.
- **Append-Only Reversal Event Model (expands customer/Khata collections to 10):**
  - [customerPaymentReversalEvent.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerPaymentReversalEvent.model.ts) (`customerPaymentReversalEvents`)
  - Unique shop-scoped indexes: `{ shopId, paymentId }`, `{ shopId, idempotencyKey }`, `{ shopId, reversalNumber }` (`REV-<receiptNumber>`), plus `{ shopId, customerId, createdAt: -1 }`.
  - Deep immutability guards across `save`, `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `findOneAndReplace`, `deleteOne`, `deleteMany`, `findOneAndDelete`, and `bulkWrite`.
  - Validation invariants: `reversedAllocatedMinor + reversedUnallocatedAdvanceMinor === reversedAmountMinor`, `SUM(restoredAllocations[].restoredMinor) === reversedAllocatedMinor`, and per-item `resultingOutstandingMinor === previousOutstandingMinor + restoredMinor`.
- **Compensating Receivable, Advance & Ledger Accounting:**
  - Embedded `payment.allocations` are aggregated per `receivableId` using exact `BigInt` sums (correctly handling multiple allocation events targeting the same receivable).
  - Affected receivables are restored via conditional atomic updates (`paidMinor: { $gte: restoreMinor }`, `$inc: { paidMinor: -restoreMinor, outstandingMinor: +restoreMinor }`, recalculated `status` `'OPEN'`/`'PARTIALLY_PAID'`), preserving `principalMinor`, `returnedMinor`, and `adjustedDownMinor`.
  - Active unallocated advance is eliminated (`unallocatedAdvanceMinor: 0` on `REVERSED` payment) while preserving original `amountMinor`, `allocatedTotalMinor`, `payment.allocations`, and `CustomerAllocationEvent` documents untouched.
  - One compensating `CustomerLedgerEntry` is appended: `entryType: 'PAYMENT_REVERSAL'`, `direction: 'DEBIT_RECEIVABLE'`, `signedAmountMinor: +payment.amountMinor`, `sourceDocType: 'CUSTOMER_PAYMENT'`, `sourceDocId: payment._id`, `sourceDocRef: reversalNumber`. Zero historical entries deleted or modified.
  - Universal reconciliation invariant holds identically before and after reversal: `SUM(CustomerLedgerEntry.signedAmountMinor) === SUM(open/partial CustomerReceivable.outstandingMinor) - SUM(active CustomerPayment.unallocatedAdvanceMinor)`.
- **Transactions, Locking & Idempotency:**
  - Executed inside `runInStrictTransaction` with `lockCustomerInSession` acquired first.
  - Identical retry replays `responseSnapshot` with `200` + `Idempotent-Replayed: true`; same key with changed payload/payment/customer returns `409 IDEMPOTENCY_KEY_REUSED`; different key on an already-reversed payment returns `409 CONFLICT` (enforced by unique `{ shopId, paymentId }` index).
  - Concurrent `E11000` collisions recover and replay strictly **outside** the aborted transaction.
- **Deferred to Subsequent Checkpoints:** Manual credit/debit adjustments, customer ledger/statement endpoints, aging & reminder APIs, POS `CREDIT`/`SPLIT` checkout, return/refund Khata integration, credit exception/override approval, frontend UI, payment gateway integration, and ML features.

---

## 17. Checkpoint 19C.5 Implementation Details (Owner-Only Manual Credit/Debit Adjustments)

Implemented strictly as an isolated backend vertical slice without modifying existing customer service behavior, POS checkout, returns, ledger/statement exports, aging/reminders, frontend screens, or payment gateways:

- **Endpoints & Authorization:**
  - `POST /api/v1/shops/:shopId/customers/:customerId/adjustments` — permission `customers.adjustments.create` (**`SHOP_OWNER` only**; `MANAGER` and `CASHIER` denied `403` at route level **and** defense-in-depth `roleHasPermission` check inside `createCustomerAdjustment`). Returns `{ adjustment, replayed }` (`201`, or `200` + `Idempotent-Replayed: true` on replay).
  - `GET /api/v1/shops/:shopId/customers/:customerId/adjustments` — permission `customers.ledger.read` (`SHOP_OWNER` & `MANAGER` allowed; `CASHIER` denied `403`). Paginated newest-first with optional `direction` filter.
- **Debit & Credit Accounting Behavior (No fabricated Sales, Payments, or Refunds):**
  - `DEBIT_RECEIVABLE` (`+amountMinor`, increases _Baaki_): creates an adjustment-backed `CustomerReceivable` (`sourceType: 'CREDIT_ADJUSTMENT'`, `sourceDocId: adjustment._id`, `status: 'OPEN'`) **plus** a positive `CustomerLedgerEntry` (`entryType: 'CREDIT_ADJUSTMENT'`, `direction: 'DEBIT_RECEIVABLE'`, `signedAmountMinor: +amountMinor`, `sourceDocType: 'CUSTOMER_ADJUSTMENT'`, `sourceDocId: adjustment._id`, `sourceDocRef: adjustmentNumber`). Never fabricates a `Sale`, `Invoice`, `CustomerPayment`, or `Refund`.
  - `CREDIT_RECEIVABLE` (`-amountMinor`, reduces _Baaki_): reduces eligible open/partially-paid receivables via `adjustedDownMinor` (never touching `paidMinor` or `returnedMinor`) **plus** a negative `CustomerLedgerEntry` (`entryType: 'CREDIT_ADJUSTMENT'`, `direction: 'CREDIT_RECEIVABLE'`, `signedAmountMinor: -amountMinor`, `sourceDocType: 'CUSTOMER_ADJUSTMENT'`, `sourceDocId: adjustment._id`, `sourceDocRef: adjustmentNumber`).
  - **Allocation policy:** Supports optional explicit `targetReceivableId` (preserving the existing contract) or deterministic FIFO (`dueDate ASC`, `issueDate ASC`, `_id ASC`). Rejects any amount exceeding eligible outstanding balance with `409 OVERPAYMENT_NOT_ALLOWED` — never creates negative receivables or silent unallocated advances.
  - Existing unallocated advances, payment records, allocation events, and reversal events remain completely untouched.
- **Append-Only Persistence Model (expands customer/Khata collections to 11):**
  - [customerAdjustment.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerAdjustment.model.ts) (`customerAdjustments`), using existing `CustomerCounter` prefix `'ADJ'` (`ADJ-xxxx-xxxxxx`).
  - Shop-scoped unique indexes: `{ shopId, adjustmentNumber }`, `{ shopId, idempotencyKey }`, plus `{ shopId, customerId, createdAt: -1 }`.
  - Validation enforces non-empty reason (`3..300` chars), positive integer paise, `SUM(affectedReceivables[].appliedMinor) === amountMinor`, and direction-specific `createdReceivableId` / outstanding-delta consistency.
  - Deep immutability guards across `save`, `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `findOneAndReplace`, `deleteOne`, `deleteMany`, `findOneAndDelete`, and `bulkWrite`.
- **Transactions, Locking & Idempotency:**
  - `ensureShopCreditPolicy` runs outside the transaction; mutations execute atomically inside `runInStrictTransaction` under `lockCustomerInSession`.
  - Archived customers are rejected with `409 CUSTOMER_ARCHIVED`; cross-shop and cross-customer references return `404 NOT_FOUND`.
  - Identical retry replays `responseSnapshot` (`200` + `Idempotent-Replayed: true`); changed payload/customer with same key returns `409 IDEMPOTENCY_KEY_REUSED`. Concurrent `E11000` collisions recover strictly **outside** the aborted transaction.
- **Reconciliation Invariant:** `SUM(CustomerLedgerEntry.signedAmountMinor) === SUM(open/partial CustomerReceivable.outstandingMinor) - SUM(active CustomerPayment.unallocatedAdvanceMinor)` holds identically after debit adjustments, credit adjustments, concurrent operations, and rollbacks.
- **Deferred to Subsequent Checkpoints:** Customer ledger/statement APIs, printable statements & CSV exports, aging buckets & reminder logs, POS `CREDIT`/`SPLIT` checkout, return/refund Khata integration, credit exception/override workflow, frontend UI, payment gateway integration, and ML features.

---

## 18. Checkpoint 19C.6 Implementation Details (Unified Customer Ledger, Statements & CSV Export)

Implemented strictly as a read-only backend reporting vertical slice reusing a single projection engine (`buildCustomerLedgerProjection` in [customers-ledger.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customers-ledger.service.ts)) without mutating any existing financial posting behavior:

- **Endpoints & Authorization:**
  - `GET /api/v1/shops/:shopId/customers/:customerId/ledger` — permission `customers.ledger.read` (`SHOP_OWNER`, `MANAGER`; `CASHIER` denied `403`). Filters: `fromDate`, `toDate`, `entryType`, `direction`, `page`, `limit` (default `50`, max `100`).
  - `GET /api/v1/shops/:shopId/customers/:customerId/statement` — permission `customers.statements.export` (`SHOP_OWNER`, `MANAGER`; `CASHIER` denied `403`). Filters: `fromDate`, `toDate`. Structured JSON capped at `10,000` rows with explicit `truncated` flag.
  - `GET /api/v1/shops/:shopId/customers/:customerId/statement.csv` — permission `customers.statements.export` (`SHOP_OWNER`, `MANAGER`; `CASHIER` denied `403`). Returns UTF-8 RFC 4180 CSV (`Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="customer-statement-<customerCode>.csv"`).
- **Deterministic Ordering & Exact Running Balance:**
  - Canonical ordering: **`entryDate ASC → createdAt ASC → _id ASC`** (`{ entryDate: 1, createdAt: 1, _id: 1 }` in both `$sort` and `$setWindowFields.sortBy`).
    - `entryDate` (business-effective IST `YYYY-MM-DD` date) is the primary chronological key (handles backdated/future-dated entries consistently with opening balance, period filters, and closing balance).
    - `createdAt` (wall-clock insertion timestamp) is the secondary tie-breaker.
    - `_id` provides the final deterministic tie-breaker when both `entryDate` and `createdAt` match.
  - Computed server-side inside MongoDB via **`$setWindowFields`** with **64-bit integer `$toLong`** summation over `['unbounded', 'current']` in this canonical order **before** applying `entryDate`, `entryType`, `direction`, `$skip`, and `$limit`.
  - Bounded memory: only the requested page (`<= 100` rows for ledger) enters Node.js memory, and running balances remain identical regardless of pagination or type/direction filters. All values are converted via `BigInt` safe-integer checks.
- **Date-Range Opening & Closing Semantics (IST `Asia/Kolkata`):**
  - `fromDate` and `toDate` validate as exact `YYYY-MM-DD` calendar dates (`fromDate <= toDate`).
  - `openingBalanceMinor` = exact `$toLong` sum of all entries with `entryDate < fromDate` (`0` when unfiltered).
  - `periodDebitMinor` / `periodCreditMinor` = non-negative totals of positive / negative entries matching the selected range and filters.
  - `closingBalanceMinor` = `openingBalanceMinor + periodDebitMinor - periodCreditMinor` (historical period close).
  - `displayDate` formats `entryDate` as Indian `DD/MM/YYYY` without timezone drift.
- **Summary Separation & Enrichment:**
  - Distinctly separates **historical period metrics** (`openingBalanceMinor`, `periodDebitMinor`, `periodCreditMinor`, `closingBalanceMinor`) from **current live position** (`currentGrossOutstandingMinor`, `currentUnallocatedAdvanceMinor`, `currentNetBalanceMinor`, and `reconciliation`).
  - Batched enrichment queries (zero N+1, strictly scoped to `shopId` + `customerId`) attach `receiptNumber`, `reversalNumber` (from `CustomerPaymentReversalEvent`), `adjustmentNumber` (from `CustomerAdjustment`), `receivableNumber` (from `CustomerReceivable`), and `createdByName` (from `UserModel`). Missing optional references remain `null`.
  - Advance allocations (`CustomerAllocationEvent`) that create no ledger entry are **not** injected as artificial debit/credit ledger rows.
- **Formula-Safe CSV Export:**
  - Neutralizes any user-controlled text cell matching `/^[\s\u0000-\u001F\u007F]*[=+\-@]|^[\t\r]/` by prefixing `'`, covering shop names, customer names, descriptions/narrations, reasons, references, and actor names.
  - RFC 4180 double-quoting handles commas, quotes, newlines, and Unicode cleanly.
  - Numeric financial columns remain exact integer paise or `BigInt`-formatted decimal INR strings (`formatPaiseAsDecimalInr`) with zero floating-point conversion.
- **Read-Consistency Guarantees & Limitations:**
  - Read-only queries execute against the primary replica-set member in parallel without write locks, snapshot transactions, or mutating records.
  - In addition to summary aggregations (`openingAgg`, `periodAgg`, `fullLedgerBalanceAgg`, `openRecAgg`, `activeAdvAgg`, `windowRows`), `getCustomerById` performs separate receivable and payment reads (and `getCustomerStatement` queries `ShopModel.findById` in parallel).
  - Under concurrent financial writes, this multi-query read implementation does **not** guarantee a single point-in-time snapshot across all returned fields (for example, `customer` balance fields, `summary`, `reconciliation.reconciled`, and `entries` could transiently observe slightly different states). No mutable balance or running-balance cache is ever stored.
- **Deferred to Subsequent Checkpoints:** Aging buckets & overview KPIs, customer insights, manual reminder logs, PDF generation, POS `CREDIT`/`SPLIT` checkout, return/refund Khata integration, credit exception/override approval, frontend UI, payment gateway integration, and ML features.

---

## 19. Checkpoint 19C.7 Implementation Details (Customer Aging, Overview KPIs & Rule-Based Insights)

Implemented strictly as a read-only, tenant-scoped backend reporting slice in [customers-aging.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customers-aging.service.ts) with shared contracts in [customers.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/customers.ts). No financial records, balances, credit policies, or counters are mutated, and no ML/AI/predictive scores or automated reminder actions are introduced.

- **Endpoints & Authorization (all registered before `/:customerId`):**
  - `GET /api/v1/shops/:shopId/customers/aging` — permission `customers.ledger.read` (`SHOP_OWNER`, `MANAGER`; `CASHIER` denied `403`). Query params: `asOfDate` (optional IST `YYYY-MM-DD`, defaults to today IST), `search` (name/code/phone), `overdueOnly` (`true`/`false`), `bucket` (`NOT_DUE` | `1_30` | `31_60` | `61_90` | `90_PLUS`), `page`, `limit` (default `20`, max `100`).
  - `GET /api/v1/shops/:shopId/customers/overview` — permission `customers.ledger.read` (`SHOP_OWNER`, `MANAGER`; `CASHIER` denied `403`). Query param: `asOfDate`.
  - `GET /api/v1/shops/:shopId/customers/insights` — permission `customers.ledger.read` (`SHOP_OWNER`, `MANAGER`; `CASHIER` denied `403`). Query params: `asOfDate`, `severity` (`INFO` | `WARNING` | `CRITICAL`), `type`, `limit` (default `50`, max `100`).
- **Receivable Aging Anchor & Inclusive IST Boundaries:**
  - Anchored strictly on `dueDate` (never `issueDate` or `createdAt`) over `status: { $in: ['OPEN', 'PARTIALLY_PAID'] }` and `outstandingMinor > 0`. Settled/written-off/reversed-away zero-balance receivables are excluded.
  - Disjoint, exhaustive inclusive calendar-date buckets relative to `asOfDate`:
    - `NOT_DUE`: `dueDate >= asOfDate` (`0` days past due; due today is `NOT_DUE`).
    - `1_30`: `asOfDate - 30 <= dueDate <= asOfDate - 1`.
    - `31_60`: `asOfDate - 60 <= dueDate <= asOfDate - 31`.
    - `61_90`: `asOfDate - 90 <= dueDate <= asOfDate - 61`.
    - `90_PLUS`: `dueDate <= asOfDate - 91`.
  - Partial payments, returns, and `CREDIT_RECEIVABLE` adjustments naturally reflect remaining `outstandingMinor`. Reversed payments reopen receivables via restoring `outstandingMinor`, so aging immediately reflects reopened dues. Opening _Baaki_, manual Udhaar, and `DEBIT_RECEIVABLE` adjustments are all included.
  - **Gross exposure vs advances:** Unallocated advances (`CustomerPayment` with `status: 'RECORDED' | 'RECORDED_MANUAL'` and `unallocatedAdvanceMinor > 0`) are returned separately and **never** subtracted from gross receivable totals, bucket amounts, or credit exposure.
- **Shop-Level Overview KPIs (`/overview`):**
  - Customer status counts (`totalCustomers`, `activeCustomers`, `onHoldCustomers`, `archivedCustomers`, `creditEnabledCustomersCount`).
  - Receivable totals (`customersWithDuesCount`, `customersWithOverdueCount`, `totalGrossOutstandingMinor`, `totalOverdueMinor`, `totalNotDueMinor`, `totalOpenReceivablesCount`, and `buckets`).
  - Separate advance totals (`totalUnallocatedAdvanceMinor`, `customersWithAdvancesCount`).
  - Policy-aware flags:
    - `customersExceedingCreditLimitCount`: non-archived, `creditEnabled === true` customers whose `grossOutstandingMinor > effectiveCreditLimitMinor` (where `effectiveCreditLimitMinor = customer.creditLimitMinor ?? policy.defaultCreditLimitMinor`; if `null`, does **not** count as exceeding or unlimited).
    - `customersBlockedDueToOverdueCount`: non-archived, `creditEnabled === true` customers with at least one open receivable strictly older than `asOfDate - policy.overdueGraceDays` when `policy.overdueAction === 'BLOCK'`.
- **Deterministic Rule-Based Insights (`/insights`, Non-ML):**
  - Transparent, explainable, read-only accounting rules (explicitly **not** ML predictions or risk scores), deduplicated by `${type}:${customerId}` and sorted deterministically by `CRITICAL → WARNING → INFO`, `amountMinor DESC`, `customerId ASC`, `type ASC`.
  - Documented thresholds (`CUSTOMER_INSIGHT_THRESHOLDS`):
    - `SIGNIFICANT_OVERDUE_BALANCE`: `WARNING` at `>= 31` days past due, `CRITICAL` at `>= 61` days past due.
    - `CREDIT_LIMIT_EXCEEDED` (`CRITICAL`): `gross > effectiveLimit` when `creditEnabled` and `effectiveLimit > 0` (mutually exclusive with `CREDIT_LIMIT_APPROACHING`).
    - `CREDIT_LIMIT_APPROACHING` (`WARNING`): `>= 80%` (`8,000` bps) utilization of `effectiveLimit` when `<= 100%`.
    - `HIGH_OUTSTANDING_EXPOSURE` (`WARNING`): `gross >= 500,000` paise (₹5,000).
    - `MULTIPLE_OVERDUE_RECEIVABLES` (`WARNING`): `>= 2` open overdue receivables.
    - `UNALLOCATED_ADVANCE_AVAILABLE` (`INFO`): customer holds `unallocatedAdvanceMinor > 0` alongside open receivables (`gross > 0`).
    - `HIGH_OVERDUE_PROPORTION` (`WARNING`): overdue share `>= 60%` (`6,000` bps) of `gross`.
  - Archived customers are excluded from insights; `suggestedAction` values are informational text only.
- **Aggregation Performance & Exact Integer Arithmetic:**
  - All monetary sums use MongoDB 64-bit integer `$toLong` followed by `BigInt` safe-integer conversion in Node.js — zero floating-point monetary arithmetic.
  - Reuses existing shop-scoped compound indexes (`{ shopId: 1, status: 1, dueDate: 1 }`, `{ shopId: 1, customerId: 1, status: 1, dueDate: 1 }`, `{ shopId: 1, status: 1, name: 1 }`); no new indexes required.
  - Per-page batched `$in` lookup for unallocated advances avoids N+1 queries and never loads all customers into Node.js memory.
- **Read-Consistency Guarantees & Limitations:**
  - All queries run read-only against the primary replica-set member without write locks or snapshot transactions.
  - In `/aging`, shop-wide bucket totals, paginated rows, and batched page-level advances execute as separate queries (and `/overview` and `/insights` similarly run parallel aggregations alongside a strictly read-only `readShopCreditPolicyOrDefaults` lookup that uses `DEFAULT_SHOP_CREDIT_POLICY` in memory when no policy document exists — zero lazy policy writes).
  - Under concurrent financial writes, returned fields are **not** guaranteed to reflect a single point-in-time snapshot across separate aggregations. Reporting endpoints never write to any collection.
- **Deferred to Subsequent Checkpoints:** Manual reminder logs / WhatsApp / `wa.me` links, PDF generation, POS `CREDIT`/`SPLIT` checkout, return/refund Khata integration, credit exception/override approval, frontend UI, payment gateway integration, and ML/AI forecasting features.

---

## 20. Checkpoint 19C.8 Implementation Details (Customer Reminders & WhatsApp Draft Workflows)

Implemented strictly as a manual, append-only backend reminder and WhatsApp draft workflow in [customers-reminders.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customers-reminders.service.ts) reusing the existing Phase 19B [customerReminderLog.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customerReminderLog.model.ts). No external WhatsApp API, automated delivery, SMS/email, cron scheduling, payment links, or ML features are introduced.

- **Reused Append-Only Model (Zero Duplicate Reminder Collection):**
  - Preserved all existing Phase 19B fields, enum values, validation, and strict append-only immutability (`save` update block, `updateOne`/`updateMany`/`findOneAndUpdate`/`replaceOne`/`findOneAndReplace`/`deleteOne`/`deleteMany`/`findOneAndDelete`, and `bulkWrite` all remain blocked).
  - Added minimal optional/defaulted fields: `eventType` (`DRAFT_GENERATED` | `MANUALLY_MARKED_SENT`, default `DRAFT_GENERATED`), `status` (matches `eventType`), `deliveryVerified` (always `false`), `sourceDraftId` (links `MANUALLY_MARKED_SENT` to its originating draft), `category` (`OVERDUE_PAYMENT` | `UPCOMING_DUE` | `null`), `language` (`en` | `hi` | `null`), `asOfDate`, `earliestDueDate`, `maxDaysPastDue`, `destinationPhone`, `whatsappDraftUrl`, `unallocatedAdvanceSnapshotMinor`, `receivables[]` snapshot, `idempotencyKey`, and `requestHash`.
  - Added two MongoDB 8.0-safe partial unique indexes leading with `shopId`:
    - `{ shopId: 1, idempotencyKey: 1 }` (`idempotencyKey: { $type: 'string' }`)
    - `{ shopId: 1, sourceDraftId: 1 }` (`sourceDraftId: { $type: 'objectId' }`)
- **Eligibility Rules (`GET /reminders/eligible`):**
  - Categories anchored strictly on IST `dueDate` (reusing `resolveAsOfDate`, `shiftIsoDateOnlyUtc`, `daysBetweenIsoDates` from [customers-aging.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customers-aging.service.ts)):
    - `OVERDUE_PAYMENT`: `OPEN` / `PARTIALLY_PAID`, `outstandingMinor > 0`, `dueDate < asOfDate`.
    - `UPCOMING_DUE`: `OPEN` / `PARTIALLY_PAID`, `outstandingMinor > 0`, `asOfDate <= dueDate <= asOfDate + upcomingWindowDays` (default `3`, range `0..30`; due today is `UPCOMING_DUE`, matching Phase 19C.7 `NOT_DUE`).
  - Excludes settled/zero-balance receivables, `ARCHIVED` customers, and missing/invalid Indian phone numbers. Unallocated advances are fetched in a single page-scoped batch and returned separately (never subtracted from `eligibleOutstandingMinor`).
  - Pushed into MongoDB aggregation without fetching the entire customer collection into Node.js memory and strictly read-only.
- **WhatsApp Draft Generation & URL Safety (`POST /:customerId/reminders/draft`):**
  - Polite, professional English (`en`) and Hindi (`hi`) templates using exact `BigInt`-backed Indian-grouped INR formatting (`formatInrGroupedFromPaise`, reusing `formatPaiseAsDecimalInr` and `formatIsoDateToIndian`).
  - Excludes internal ObjectIds, threats, payment links, and misleading delivery claims; capped safely to `<= 1000` UTF-16 code units.
  - `normalizeIndianWhatsAppPhone` strictly normalizes valid Indian mobile numbers to `91XXXXXXXXXX` (handling `+91`, `0091`, leading `91`/`0`, spaces/dashes/parens) and returns `null` for missing/malformed inputs — never invents or pads numbers.
  - Draft URL uses `https://wa.me/${normalizedDestinationPhone}?text=${encodeURIComponent(messageText)}` with RFC 3986 encoding.
  - Generating a draft **never** marks a message as sent, delivered, or read (`deliveryVerified: false`).
- **Reminder Lifecycle & Honest Limitations of `wa.me` Links:**
  - Opening a `wa.me` link does **not** prove WhatsApp opened, that a message was sent, or that it was received.
  - Manual user-reported sending (`POST /:customerId/reminders/:reminderId/mark-sent`) appends a **separate immutable** `MANUALLY_MARKED_SENT` row referencing `sourceDraftId` with mandatory audit `notes` (`3..300` chars) and `deliveryVerified: false`. The original draft row is never mutated.
- **Duplicate Prevention & Idempotency:**
  - Draft generation and `mark-sent` require a shop-scoped `Idempotency-Key` (`min 8`, `max 128`) hashed with SHA-256 `requestHash`.
  - Identical retries replay `200` with `Idempotent-Replayed: true` (and `financialContext` distinguishes the immutable `draftAmountMinor` snapshot from live `currentGrossOutstandingMinor` / `currentUnallocatedAdvanceMinor`).
  - Reusing the same key with a different payload/customer returns `409 IDEMPOTENCY_KEY_REUSED`.
  - Deliberate future reminders with a new key are allowed cleanly.
  - Unique partial index `{ shopId: 1, sourceDraftId: 1 }` prevents marking the same draft as sent more than once (even under concurrency) with `409 CONFLICT`.
  - Concurrent `E11000` collisions recover and replay strictly outside the aborted transaction.
- **API Endpoints & RBAC (existing permission `customers.ledger.read`; `SHOP_OWNER` & `MANAGER` allowed, `CASHIER` denied `403`, zero new permissions):**
  - `GET /api/v1/shops/:shopId/customers/reminders/eligible` (registered before `/:customerId`)
  - `GET /api/v1/shops/:shopId/customers/:customerId/reminders`
  - `POST /api/v1/shops/:shopId/customers/:customerId/reminders/draft`
  - `POST /api/v1/shops/:shopId/customers/:customerId/reminders/:reminderId/mark-sent`
- **Financial Immutability Guarantees:**
  - Reminder workflows never modify `customers`, `customerReceivables`, `customerPayments`, `customerAllocationEvents`, `customerLedgerEntries`, `customerCounters`, or `shopCreditPolicies`. Amounts are always derived server-side from eligible receivables (client-provided amounts are ignored).
- **Test Coverage:** [customers-reminders.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/customers-reminders.test.ts) — covers eligibility (all categories, boundaries, exclusions, advances separation), phone normalization & URL safety, EN/HI formatting & exact INR paise, draft idempotency & concurrent duplicates, legitimate subsequent reminders, append-only `mark-sent` lifecycle, RBAC & cross-shop isolation, reminder-log immutability, and full collection snapshot immutability.

---

## 21. Checkpoint 19D.1 Implementation Details (Policy-Safe POS Credit Checkout & Split Payments)

Implemented strictly as a backend-only checkpoint integrating POS checkout with existing Customers & Khata primitives without duplicating financial calculations, credit evaluation, or ledger posting logic.

- **Approved Architectural Scope & Exclusions:**
  - **Implemented:** Full `CREDIT` checkout, `SPLIT` checkout (immediate `CASH`/`UPI`/`CARD` + max 1 `CREDIT` tender), customer-linked immediate-payment ownership validation, `Return` `requestHash` idempotency, and aligned POS refund contract enums (`KHATA_ADJUSTMENT`, `CUSTOMER_ADVANCE`, `APPLIED_TO_KHATA`).
  - **Intentionally NOT implemented in 19D.1:** Credit override execution (`customers.credit.override` remains inactive and all override attempts are blocked even when `creditOverrideReason` is supplied), sale void/cancellation, return/refund Khata allocation (19D.2), payment summary/CSV enhancements (19D.3), and frontend changes.
- **Contracts & Model Updates:**
  - [pos.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/pos.ts): aligned `refundMethodSchema` (`KHATA_ADJUSTMENT`, `CUSTOMER_ADVANCE`) and `refundStatusSchema` (`APPLIED_TO_KHATA`) with `RefundModel`.
  - [return.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/return.model.ts): added optional nullable `requestHash` (backward-compatible with pre-19D.1 `Return` records).
- **Checkout Accounting Semantics ([pos.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts)):**
  - Full `CREDIT`: `Sale.paymentSummary = 'CREDIT'`, `Sale.paymentStatus = 'PENDING'`, 1 `Payment` (`method: 'CREDIT'`, `verificationSource: 'CREDIT_ACCOUNT'`, `status: 'RECORDED_CREDIT'`), 1 `CustomerReceivable` (`sourceType: 'SALE'`, `sourceDocId: sale._id`, `principalMinor = grandTotal`), and 1 append-only `CustomerLedgerEntry` (`CREDIT_SALE`, `DEBIT_RECEIVABLE`, `+grandTotal`). Zero fake cash/UPI/card collection records.
  - `SPLIT` (immediate + `CREDIT`): `Sale.paymentSummary = 'SPLIT'`, `Sale.paymentStatus = 'PARTIAL'`, immediate tender(s) recorded using existing semantics, `CustomerReceivable` and `CREDIT_SALE` ledger entry created for the **credit portion only**.
  - Customer-linked immediate payment: verifies `shopId` ownership (non-leaking `404` for cross-shop/invalid IDs) and creates **zero** receivables.
- **Policy Enforcement, RBAC & Lock Ordering:**
  - Enforces `customers.credit.sell` on any checkout with a `CREDIT` tender, rejects walk-in / missing customer with `400 CUSTOMER_REQUIRED_FOR_CREDIT`, rejects `> 1` `CREDIT` tender with `400 VALIDATION_ERROR`, and preserves existing cashier discount restrictions.
  - Reads `ShopCreditPolicy` inside the transaction or falls back to in-memory `DEFAULT_SHOP_CREDIT_POLICY` (zero lazy policy writes inside transactions).
  - Strict lock order inside `runInStrictTransaction`: idempotency lookup → validate shop/products/units/GST/tenders/permissions → read policy → `lockCustomerInSession` + `evaluateCustomerCreditInSession` (strict, no overrides) → `INV`/`BOS`/`SAL` counters → `applyStockMovementInSession` (sorted by `productId ASC`) → `Sale`/`Payment`/`Invoice` → `createReceivableWithLedgerInSession`.
  - `E11000` idempotency races recover strictly outside the aborted transaction.
  - Checkout `requestHash` includes normalized `customer.id`, all tenders, lines, discounts, GST mode, `enableRoundOff`, and `creditOverrideReason`.
- **Tests:** [pos-credit.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/pos-credit.test.ts) — covers full credit, split (`CASH`/`UPI`/`CARD` + `CREDIT`), customer-linked cash, cross-shop/invalid customer `404`, walk-in/multi-credit `400`, all policy restrictions (`ARCHIVED`, `ON_HOLD`, `CREDIT_DISABLED`, `null`/`0`/exceeded limit with separate advance, overdue+grace), blocked override attempts, cashier discount enforcement, competing concurrent credit checkouts serialized by customer lock, idempotency replay & `IDEMPOTENCY_KEY_REUSED`, `Return` `requestHash` idempotency, transaction rollback across POS + inventory + Khata, and Universal Reconciliation.

---

## 22. Checkpoint 19D.2 Implementation Details (Credit-Sale Returns, Refund Allocation & Excess Customer Advances)

Implemented strictly as a backend-only checkpoint integrating POS returns and standalone refunds with Customers & Khata under approved Decision #4 and Safeguard #1.

- **Approved Return Allocation Priority ([pos.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts)):**
  1. **Priority 1 — Khata Receivable Reduction:** `khataAdjustmentMinor = min(totalReturnMinor, receivable.outstandingMinor)`. Updates `CustomerReceivable.returnedMinor`, decrements `outstandingMinor`, recalculates `status` (`PARTIALLY_PAID` / `SETTLED`), records `Refund` (`KHATA_ADJUSTMENT` / `APPLIED_TO_KHATA`), and appends an immutable `CustomerLedgerEntry` (`SALES_RETURN`, `CREDIT_RECEIVABLE`, `-khataAdjustmentMinor`, `sourceDocType: 'RETURN'`, `sourceDocId: return._id`). Zero fake `CustomerPayment` records are created.
  2. **Priority 2 — Excess Settlement:** Bounded strictly by `totalCollectedPaidMinor - priorNonKhataRefundedMinor` (where `totalCollectedPaidMinor` = non-`CREDIT` checkout `Payment` rows + `receivable.paidMinor`). Supports either original-method refund (`CASH`/`UPI_MANUAL`/`CARD_MANUAL`/`PROVIDER_REFUND`) or explicit `CUSTOMER_ADVANCE` (`excessRefundSettlement: 'CUSTOMER_ADVANCE'` or `refundMethod: 'CUSTOMER_ADVANCE'`).
- **Return Credit Advance Primitive ([customers-payments.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customers-payments.service.ts)):**
  - Exported `createReturnAdvancePaymentInSession`: creates immutable `CustomerPayment` (`method: 'RETURN_CREDIT_ADVANCE'`, `verificationSource: 'RETURN_SETTLEMENT'`, `status: 'RECORDED'`, `unallocatedAdvanceMinor = amountMinor`) paired with a negative `SALES_RETURN` `CustomerLedgerEntry` using `sourceDocType: 'CUSTOMER_PAYMENT'` and `sourceDocId: payment._id` — avoiding any unique-index collision with the sibling `'RETURN'` ledger row. Excluded from cash collection KPIs via `computeCollectionSummary`.
- **Exact Rounding & Standalone Refund Guards:**
  - Replaced independent per-line `roundDivHalfUp` in `createReturn` with `computeProportionalReturnMinor` (tracking cumulative qty, line minor, and tax minor across prior returns and earlier items in the same request) so repeated partial returns conserve every paisa down to the final unit.
  - Standalone `createRefund` acquires `lockCustomerInSession`, enforces Priority 1 (blocks non-Khata refunds/advances while `receivable.outstandingMinor > 0`), enforces the net collected non-credit bound, supports `KHATA_ADJUSTMENT` and `CUSTOMER_ADVANCE`, and validates idempotency replay payload equality (`returnId`, `method`, `amountMinor`, `externalRef`).
- **Permission Separation & Lock Ordering:**
  - Khata-only return adjustments require only `pos.returns.create` (`pos.refunds.process` is not required when no payout or advance is created).
  - Original-method payouts and `CUSTOMER_ADVANCE` creation require `pos.refunds.process` (enforced in both [pos.controller.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.controller.ts) and [pos.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts)).
  - Lock ordering inside `runInStrictTransaction`: idempotency + `requestHash` validation → load `Sale` → `lockCustomerInSession` → re-read `CustomerReceivable` / returns / payments / refunds → validate `calculateCreditReturnAllocation` & permissions → increment `RET` counter & create `Return` → `applyStockMovementInSession` (sorted by `productId ASC`) → apply Khata adjustment / return advance / refund docs.
- **Intentionally Deferred:** `listPayments` summary separation (`collectedMinor` vs `creditMinor`, Khata vs cash refunds) and `BigInt` CSV export formatting (Phase 19D.3), sale void/cancellation, credit overrides, and frontend UI.
- **Tests:** [pos-credit-returns.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/pos-credit-returns.test.ts) — covers partial/full returns on full-credit sales, split-sale ₹800 return (`₹600` Khata + `₹200` `UPI_MANUAL` or `CUSTOMER_ADVANCE`), standalone `/refunds` priority & collected-bound guards, `RETURN_CREDIT_ADVANCE` exclusion from collection KPIs, distinct dual `SALES_RETURN` ledger rows, 1-paisa rounding conservation (`933 + 933 + 934 = 2,800`), concurrent return + collection race safety, RBAC, and Universal Reconciliation.

---

## 23. Checkpoint 19D.3 Implementation Details (Payment Summary Accuracy, CSV Export & End-to-End Regression)

Final backend checkpoint of Phase 19D. Read-only reporting changes only — zero financial posting behavior altered.

- **Payment Ledger Summary Contract ([pos.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/pos.ts)):**
  - Extended `paymentLedgerSummarySchema` additively (preserving all existing fields):
    - `collectedMinor`: genuine immediate POS tenders only (`CASH` + `UPI` + `CARD`; excludes `CREDIT`, `FAILED`, `CANCELLED`, `INITIATED`, and `PENDING`).
    - `creditMinor`: credit extended via `CREDIT` / `CREDIT_ACCOUNT` / `RECORDED_CREDIT` tenders (never merged into `collectedMinor`).
    - `totalSalesMinor`: `collectedMinor + creditMinor`.
    - `refundPayoutsMinor`: actual money refunded (`CASH` / `UPI_MANUAL` / `CARD_MANUAL` / `PROVIDER_REFUND`).
    - `khataAdjustmentsMinor`: non-cash receivable reductions (`KHATA_ADJUSTMENT`).
    - `customerAdvancesMinor`: non-cash excess return advances (`CUSTOMER_ADVANCE`).
    - `refundsMinor`: `refundPayoutsMinor + khataAdjustmentsMinor + customerAdvancesMinor`.
- **`listPayments` Calculation ([pos.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/pos.service.ts)):**
  - Switched all summary totals to exact `BigInt` accumulation with safe-integer bounds (`toSafeNumberFromBigInt`).
  - Scoped `CASHIER` refund summary totals to `processedByUserId: actorUserId` (matching `recordedByUserId` scoping on `payments`).
  - Customer collections (`POST /customers/:id/payments`) and `RETURN_CREDIT_ADVANCE` payments remain cleanly separated in `/customers/payments` (`collectedTotalMinor` vs `excludedReturnSettlementMinor`).
- **Exact CSV Monetary Formatting (`exportPaymentsCsv`):**
  - Replaced floating-point `(p.amountMinor / 100).toFixed(2)` with `formatPaiseAsDecimalInr(p.amountMinor)` (exact `BigInt` formatting, zero float drift).
  - Reused `escapeCsvTextCell` from [customers-ledger.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/customers/customers-ledger.service.ts) for RFC 4180 quoting, UTF-8 preservation, and hardened formula-injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`, and leading whitespace/control chars) across all text columns while keeping the numeric `Amount (INR)` column unquoted/exact.
- **Regression Coverage:** [pos-payments-reporting.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/pos-payments-reporting.test.ts) — covers `CASH`, `UPI`, `CARD`, `CREDIT`, `SPLIT` (`CASH + CREDIT`, `UPI + CREDIT`), partial/full customer collections, `KHATA_ADJUSTMENT`, `CUSTOMER_ADVANCE`, actual cash/UPI refunds in the same period, CSV exactness (`0`, `1` paisa, `MAX_SAFE_INTEGER`, negative values via helper, RFC 4180 escaping, formula-injection neutralization, UTF-8 Devanagari), RBAC & cross-shop isolation, read-only snapshots, and Universal Reconciliation.
- **Remaining Limitations:** Sale void/cancellation and credit overrides remain excluded by decision; frontend UI screens and deployment are not part of Phase 19D; `exportPaymentsCsv` caps output at 5,000 rows matching existing behavior.

---

_End of Phase 19 Architecture & Planning Document._
