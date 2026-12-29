# DukaanIQ — Phase 18 Architecture & Planning: Kharidari (Purchase & Supplier Management)

> **Status:** Phase 18 Complete (Milestones 18A–18E Verified — Ready for Final Review & Git Commit)  
> **Base Commit:** `d10e429` (`feat: implement POS billing and sales management`, pushed on `origin/main`)  
> **Scope:** Complete Kharidari full-stack module (shared Zod 4 contracts, pure integer-paise GST/procurement calculations, 9 Mongoose models including append-only ledger and durable advance-allocation events, granular RBAC, strict-transaction backend APIs, 11 React/TypeScript screens with EN/HI localization, unit/replica-set/RTL tests, and live Docker MongoDB 8.0 `rs0` smoke test).

---

## 1. Stitch Design Reference Inventory

All Kharidari design assets live under `design_reference/`. An exhaustive directory scan confirmed **10** procurement-related Stitch exports (plus unrelated `mera_plan_3._plan_purchase_checkout` which belongs to subscription billing).

| #   | Directory (`design_reference/...`)         | Screen Title (HTML)                         | Screenshot & HTML         | Key UI Elements & Actions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Hindi Body Text            |
| --- | ------------------------------------------ | ------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| 1   | `kharidari_1._purchase_overview`           | Purchase Overview                           | `screen.png`, `code.html` | 6 KPI cards (`Total Purchases (FY)`, `Purchases This Month`, `Outstanding Dues`, `Pending Purchase Orders`, `Orders Awaiting Delivery`, `Payments Due (7 Days)`), `Quick Purchase Actions`, `Monthly Purchase Trend` bar chart (Saffron highlights festival peak), `Payment Reminders`, `Pending Purchase Orders`, `Frequently Purchased Products` (with Reorder), `Recent Purchases`, `Top Suppliers (This Month)`                                                                                                                                                                                                                                                            | Toggle label only (`हिंदी`) |
| 2   | `kharidari_2._supplier_directory`          | Supplier Directory                          | `screen.png`, `code.html` | Search (`supplier, GSTIN, mobile`), payment status filter (`All`/`Settled`/`Due Soon`/`Overdue`/`Archived`), sort (`Name A–Z`, `Highest Balance`, `Total Purchases`), `Add Supplier`, table (`Supplier & Address`, `Contact Person`, `GSTIN`, `Total Purchases`, `Outstanding`, `Status`, `Actions`: `View`, `Edit`, `Archive`)                                                                                                                                                                                                                                                                                                                                                | Toggle label only (`हिंदी`) |
| 3   | `kharidari_3._add_edit_supplier`           | Add / Edit Supplier                         | `screen.png`, `code.html` | 4-section form: (1) Basic Details (`Business Name*`, `Contact Person*`, `Mobile*`, `Alternate Phone`, `Email`), (2) Business & Tax (`GSTIN`, `Address`, `City`, `State`, `PIN`), (3) Financial & Credit Terms (`Opening Balance ₹`, `Payment Terms`: Credit/COD/Advance, `Credit Period Days`, `Credit Limit ₹`), (4) Bank Details & Status (`Bank Account / IFSC`, `Status`: Active/On Hold, `Notes`)                                                                                                                                                                                                                                                                         | None                       |
| 4   | `kharidari_4._create_purchase_order`       | Create Purchase Order (`#PO-2026-095`)      | `screen.png`, `code.html` | Draft PO banner (`"Creating a Purchase Order reserves expected stock only. Inventory increases only after Goods Received (GRN) confirmation."`), Step 1 Select Supplier (shows Contact, GSTIN, Intra-State vs Inter-State, Outstanding Balance), Step 2 Add Products from Mera Stock (`Qty`, `Rate ₹`, `GST %`, `Disc ₹`, `Line Total`, `Remove`), Step 4 Delivery Details (`Expected Delivery Date`, `Freight / Other Charges ₹`, `Delivery Address`, `Supplier Notes`), Step 3 Purchase Summary (`Subtotal`, `Discounts`, `Taxable Amount`, `CGST`, `SGST`, `IGST`, `Other Charges`, `Grand Total`), Step 5 (`Save Draft`, `Print PO`, `Share PO`, `Confirm Purchase Order`) | None                       |
| 5   | `kharidari_5._goods_received_grn`          | Goods Received Note (`#GRN-2026-148`)       | `screen.png`, `code.html` | PO reference selector, Supplier, `Delivery Mode` (`Partial Delivery` badge), Receipt Date, inspection table (`Ordered`, `Received`, `Accepted`, `Damaged / Rejected`, `Missing`, `Batch #`, `Mfg / Expiry`), `Inventory & Stock Movement Impact` panel (`+sellable`, `Not added to stock`, `Pending/Missing Backorder`), `Confirm Goods Receipt`                                                                                                                                                                                                                                                                                                                               | None                       |
| 6   | `kharidari_6._purchase_invoice_management` | Purchase Invoice Management                 | `screen.png`, `code.html` | Explainer (`"Supplier invoices are separate from Purchase Orders and matched against GRN receipts."`), `Upload Invoice PDF/Photo` button, `Enter Supplier Invoice` modal (`Supplier`, `Supplier Invoice Number`, `Invoice Amount (₹)`), table (`Supplier Invoice #`, `Internal Ref / GRN` + `3-Way Matched` badge, `Supplier`, `Invoice / Due Date`, `Amount`, `Paid`, `Outstanding`, `Status`: `Paid`/`Partial`/`Unpaid`/`Overdue`, `Actions`: `View`, `Download`, `Pay`)                                                                                                                                                                                                     | None                       |
| 7   | `kharidari_7._supplier_payments`           | Supplier Payments (`Voucher #PAY-2026-884`) | `screen.png`, `code.html` | `Record Supplier Payment` form (`Supplier`, `Payment Type`: Partial/Full/Advance, `Payment Amount ₹`, `Payment Date`, `Payment Method`: `UPI`/`Cash`/`Bank Transfer`/`Cheque`/`Other`, `Transaction Reference / UTR / Cheque #`), `Allocate Payment Against Invoices` table (`Invoice #`, `Due Date`, `Pending`, `Allocate ₹`), `Balance Summary` panel, `Confirm Payment`                                                                                                                                                                                                                                                                                                     | None                       |
| 8   | `kharidari_8._outstanding_dues`            | Outstanding Supplier Dues                   | `screen.png`, `code.html` | Aging summary cards (`0–30 Days`, `31–60 Days`, `61–90 Days`, `Above 90 Days`), filter pills (`All Dues`, `Overdue`, `Due Soon`, `Not Due`), `Export Statement` button, table (`Supplier`, `Group`, `Oldest Unpaid Invoice`, `Due Date`, `Current Dues`, `Overdue`, `Total Outstanding`, `Actions`: `Record Payment`, `Invoices`, `Supplier`)                                                                                                                                                                                                                                                                                                                                  | None                       |
| 9   | `kharidari_9._purchase_returns`            | Purchase Returns & Debit Notes              | `screen.png`, `code.html` | Step 1 Select Supplier, Step 2 Original Purchase / GRN, Step 4 Return Reason (`Damaged Goods`, `Expired Goods`, `Incorrect Product`, `Excess Quantity`, `Quality Issue`, `Other`), Step 3 Product & Return Quantities table (`Purchased Qty`, `Rate ₹`, `Return Qty`, `Return Value`, `Partial Return`/`Select Full Return`), Step 5 `Credit Note & Impact` (`Total Return Value`, `Inventory Impact`, `Supplier Balance Reduction`, `Supplier Credit Note / Refund Ref`), `Confirm Purchase Return`                                                                                                                                                                           | None                       |
| 10  | `kharidari_10._purchase_history`           | Purchase History                            | `screen.png`, `code.html` | Filters (`Last 30 Days`/`Last 90 Days`/`FY 2026–27`, `All Suppliers (incl. Archived)`, `All Received Status`, `All Payment Status`), table (`Purchase Ref`, `Supplier`, `Date`, `Products`, `Total Amount`, `Received`, `Payment`, `Created By`, `Actions`: `Details`, `Print`, `Invoice`)                                                                                                                                                                                                                                                                                                                                                                                     | None                       |

### Design Audit Findings & Gaps (Must Address During Implementation)

1. **Missing dedicated screens (gaps in Stitch export):**
   - **Supplier Profile & Immutable Ledger View:** Triggered by `View` in `kharidari_2` and `Supplier` in `kharidari_8`, but no standalone HTML export exists. Build using Phase 14/16 card + table conventions showing supplier profile, credit limit utilization, linked POs/invoices/payments/returns, and running ledger entries.
   - **Purchase Order List / Detail / Print View:** The `Purchase Orders` sub-nav pill exists in all 10 headers, and `Print PO` / `Share PO` appear in `kharidari_4`, but only _Create PO_ was exported. Build a clean PO list + detail view with print stylesheet (A4) alongside _Create/Edit PO_.
   - **Purchase Invoice Detail & Full Entry Form:** The modal in `kharidari_6` only captures 3 quick fields (`Supplier`, `Invoice #`, `Amount`), which is insufficient for GST/HSN/line-level 3-way matching. Use a dedicated form/drawer for full invoice entry (PO/GRN linkage, supplier invoice date, due date, line-level taxable/GST/freight, and variance review).
   - **Purchase Return Detail / Debit Note Print View:** Needed for `Details` / `Print` actions on historical returns.
   - **Mobile-specific layouts:** No dedicated mobile Stitch exports exist for Kharidari; implement responsive card lists / horizontal-scroll tables using existing Tailwind breakpoints.
2. **Sub-nav horizontal clipping:** Across all 10 Stitch screenshots, the 9-pill horizontal sub-nav clips `Purchase Returns` and hides `Purchase History` at desktop widths. Our `PurchasesSubNav` component must use `overflow-x-auto` with compact padding and clear active scroll positioning, matching `InventorySubNav` and `PosSubNav`.
3. **Hindi localization gap:** Literally **0 of 10** Stitch exports contain translated Hindi body text (only the `हिंदी` language switcher label appears in `kharidari_1` and `kharidari_2`). Full natural Indian Hindi translations must be authored in `client/src/i18n/locales/hi.ts` under the `purchases` namespace (keeping 100% parity with `en.ts`).
4. **Debit Note vs. Credit Note terminology (`kharidari_9`):** The page title says _"Purchase Returns & Debit Notes"_ while Step 5 says _"Credit Note & Impact"_ and asks for `Supplier Credit Note / Refund Ref` (`CN-MD-2026-019`). In Indian GST/accounting practice, **both** documents exist in the same return flow:
   - **Buyer's Debit Note** (`PRET` / `DN`, issued by the shop to the supplier reducing payable).
   - **Supplier's Credit Note** (optional external reference `supplierCreditNoteNo`, issued later by the supplier acknowledging the return).
     We will model both explicitly to remove ambiguity.
5. **Batch & Expiry fields (`kharidari_5`):** `kharidari_5` shows `Batch #` and `Mfg / Expiry` columns, whereas Phase 16 deferred the `ProductBatch` collection (`docs/phase-16-inventory.md`). See Section 15 (Open Decision #1) for whether to store nullable batch metadata on GRN lines now for forward compatibility without creating a full batch ledger yet.
6. **File upload button (`kharidari_6`):** `Upload Invoice PDF/Photo` has no object-storage service configured in the monorepo yet (no S3/GCS/Cloudinary). Do **not** fake uploads or store large binaries in MongoDB; keep invoice file attachments deferred until object storage is chosen (Open Decision #2).
7. **Step order quirk (`kharidari_4`):** Step 4 (`Delivery Details`) appears to the left of Step 3 (`Purchase Summary`). Preserve the balanced two-column layout but label step numbers sequentially (3 → 4) so keyboard tab order and visual flow agree.
8. **Duplicate sidebar entry:** Stitch shows both `Kharidari` and `Suppliers` in the left sidebar. Keep the existing `client/src/config/navigation.ts` structure (single `Kharidari` entry pointing to `/app/:shopId/purchases`, with `Suppliers` as a top tab inside `PurchasesSubNav`) unless product decides to promote `Suppliers` to top-level nav.

---

## 2. Screen-to-Route Mapping

Both owner (`/app/:shopId/...`) and staff (`/staff/:shopId/...`) panels currently map `purchases/*` to placeholder `ModuleShellPage` in [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx). Mirror Phase 16 (`useInventoryBasePath`) and Phase 17 (`usePosBasePath`) with a `usePurchasesBasePath()` hook so all Kharidari routes work under both prefixes and enforce permission-aware visibility.

| Stitch Ref     | Screen / View                        | Route (relative to `/app/:shopId` & `/staff/:shopId`) | Primary Permission                      | Notes                                    |
| -------------- | ------------------------------------ | ----------------------------------------------------- | --------------------------------------- | ---------------------------------------- |
| `kharidari_1`  | Purchase Overview                    | `purchases`                                           | `purchases.read`                        | Default landing tab                      |
| `kharidari_2`  | Supplier Directory                   | `purchases/suppliers`                                 | `purchases.read`                        | Includes archive filter                  |
| `kharidari_3`  | Add Supplier                         | `purchases/suppliers/new`                             | `purchases.manage` / `suppliers.manage` | Same form component                      |
| `kharidari_3`  | Edit Supplier                        | `purchases/suppliers/:supplierId/edit`                | `purchases.manage` / `suppliers.manage` | Preserves immutable opening balance      |
| _Gap fill_     | Supplier Profile & Ledger            | `purchases/suppliers/:supplierId`                     | `purchases.ledger.read`                 | Statement, aging, linked docs            |
| _Gap fill_     | Purchase Orders List                 | `purchases/orders`                                    | `purchases.read`                        | Filter by status (`DRAFT`–`CLOSED`)      |
| `kharidari_4`  | Create / Edit PO                     | `purchases/orders/new`, `purchases/orders/:poId/edit` | `purchases.manage`                      | Only `DRAFT` POs are editable            |
| _Gap fill_     | PO Detail & Print                    | `purchases/orders/:poId`                              | `purchases.read`                        | A4 print view, status actions            |
| `kharidari_5`  | Goods Received Notes (List & Create) | `purchases/grn`, `purchases/grn/new`                  | `purchases.receive`                     | Supports `?poId=...` prefill             |
| _Gap fill_     | GRN Detail                           | `purchases/grn/:grnId`                                | `purchases.read`                        | Read-only inspection snapshot            |
| `kharidari_6`  | Purchase Invoices & 3-Way Match      | `purchases/invoices`, `purchases/invoices/new`        | `purchases.invoice.manage`              | Full GST & GRN match form                |
| _Gap fill_     | Purchase Invoice Detail              | `purchases/invoices/:invoiceId`                       | `purchases.read`                        | Linked PO, GRNs, payments, returns       |
| `kharidari_7`  | Supplier Payments & Record Payment   | `purchases/payments`, `purchases/payments/new`        | `purchases.payments.record`             | Supports `?supplierId=...&invoiceId=...` |
| `kharidari_8`  | Outstanding Dues & Aging             | `purchases/dues`                                      | `purchases.ledger.read`                 | Aging buckets + safe CSV export          |
| `kharidari_9`  | Purchase Returns & Debit Notes       | `purchases/returns`, `purchases/returns/new`          | `purchases.returns.create`              | Partial/full return against GRN/invoice  |
| `kharidari_10` | Purchase History                     | `purchases/history`                                   | `purchases.read`                        | Unified procurement register             |

> **Sub-nav note:** Keep `PurchasesSubNav` tabs concise: `Overview`, `Suppliers`, `Purchase Orders`, `Goods Received`, `Invoices`, `Payments`, `Dues`, `Returns`, `History`.

---

## 3. Procurement Business Workflows

```mermaid
flowchart LR
    S["A. Supplier Onboarded"] --> PO["B. Purchase Order (DRAFT -> CONFIRMED)"]
    PO --> GRN["C. Goods Receipt (GRN)"]
    GRN -- "Accepted Qty" --> INV["InventoryBalance + PURCHASE_RECEIPT"]
    GRN -- "Damaged / Rejected" --> REJ["Not Added to Sellable Stock"]
    GRN -- "Missing Qty" --> BACK["PO Status: PARTIALLY_RECEIVED"]
    GRN --> PINV["D. Purchase Invoice (3-Way Match)"]
    PO -. "Ref & Price" .-> PINV
    PINV --> LED["SupplierLedgerEntry (Credit Payable)"]
    PINV --> PAY["E. Supplier Payment (Cash/UPI/Bank/Cheque)"]
    PAY --> LED2["SupplierLedgerEntry (Debit Payable)"]
    GRN --> RET["F. Purchase Return / Debit Note"]
    RET -- "Sellable Return" --> INV2["InventoryBalance + SUPPLIER_RETURN"]
    RET --> LED3["SupplierLedgerEntry (Debit Payable)"]
```

### A. Supplier Onboarding & Management

- **Preconditions:** Authenticated user with active shop membership and `suppliers.manage` (or `purchases.manage`).
- **Business Rules:**
  - `businessName`, `contactPerson`, and 10-digit Indian `phone` are required; `gstin` is optional but validated against the existing 15-character regex (`optionalGstinSchema`).
  - `state` uses `INDIAN_STATES` so intra-state vs. inter-state GST can be determined deterministically against `shop.state`.
  - If `gstin` is supplied, verify its first 2 digits match the state code (warning or strict validation — see Section 15).
  - Duplicate active supplier prevention: shop-scoped unique partial index on normalized `gstin` (when present) and soft-warning/uniqueness on `phone`.
  - Suppliers with linked POs, invoices, payments, or non-zero ledger balance **cannot be hard-deleted**; they are archived (`isArchived: true`, `status: 'ARCHIVED'`). Archived suppliers remain visible in history/ledger filters but cannot receive new POs.
  - `openingBalanceMinor` is posted **once** at supplier creation as an immutable `OPENING_BALANCE` entry in `SupplierLedgerEntry` (cannot be silently overwritten on edit; corrections require an audited adjustment entry).
- **DB Operations:** Insert `Supplier` + (if `openingBalanceMinor > 0`) insert `SupplierLedgerEntry` inside `runInStrictTransaction`.
- **APIs:** `POST /suppliers`, `GET /suppliers`, `GET /suppliers/:supplierId`, `PATCH /suppliers/:supplierId`, `POST /suppliers/:supplierId/archive`.
- **Failure Cases:** `DUPLICATE_GSTIN`, `VALIDATION_ERROR`, `SUPPLIER_ARCHIVED`, `CONFLICT` (if opening balance edit attempted after posting).
- **Audit Requirements:** Record `createdBy`, `updatedBy`, timestamps, and ledger reference for opening balance.

### B. Purchase Order (PO) Creation & Lifecycle

- **States:** `DRAFT` → `PENDING_APPROVAL` _(optional; see Open Decision #3)_ → `CONFIRMED` (`ISSUED`) → `PARTIALLY_RECEIVED` → `RECEIVED` → `CLOSED` (or `CANCELLED` if zero GRNs exist).
- **Preconditions:** Active (non-archived, non-`ON_HOLD`) supplier; active (non-archived) Mera Stock products (`productId`, optional `variantId`).
- **Business Rules:**
  - **CRITICAL:** Creating or confirming a PO **NEVER** increases `InventoryBalance` or creates a `StockMovement`. It only tracks expected incoming stock (`orderedQtyMilli - receivedAcceptedQtyMilli`).
  - Line snapshots capture product name, SKU, unit code, HSN, `orderedQtyMilli`, agreed `unitCostMinor` (paise), `gstPercent`, `taxInclusive`, and line discount.
  - Server computes all line totals, discount allocations, CGST/SGST/IGST, freight/other charges, round-off, and `grandTotalMinor` using exact integer-paise BigInt arithmetic — **never trust client totals**.
  - Atomic FY-scoped PO number generated on creation/confirmation: `PO-2627-000001`.
  - Editing items is allowed **only** in `DRAFT`. Once `CONFIRMED`, changes require cancelling (if no GRNs) or issuing a new PO.
  - Closing a partially received PO (`short-close`) stops expecting remaining backorder items while keeping received quantities intact and requires a `closeReason`.
- **DB Operations:** Single `runInStrictTransaction` incrementing counter and inserting `PurchaseOrder` (with embedded `items[]`). Zero inventory writes.
- **APIs:** `POST /purchases/orders/preview`, `POST /purchases/orders`, `GET /purchases/orders`, `GET /purchases/orders/:poId`, `PATCH /purchases/orders/:poId`, `POST /purchases/orders/:poId/confirm`, `POST /purchases/orders/:poId/cancel`, `POST /purchases/orders/:poId/close`.
- **Failure Cases:** `SUPPLIER_ARCHIVED`, `PRODUCT_UNAVAILABLE`, `INVALID_PO_STATUS`, `IDEMPOTENCY_KEY_REUSED`, `TRANSACTIONS_REQUIRED`.
- **Audit Requirements:** Track `createdBy`, `confirmedBy`/`confirmedAt`, `cancelledBy`/`cancelledAt`/`cancelReason`, `closedBy`/`closeReason`.

### C. Goods Receipt Note (GRN) — Full, Partial, Damaged & Excess

- **Preconditions:** Confirmed or partially received PO (or optional direct GRN without PO if approved — see Open Decision #4); actor holds `purchases.receive`.
- **Business Rules:**
  - For each PO line, inspect physical quantities in `quantityMilli` (validated against unit `allowFractional`):
    - `receivedQtyMilli`: physically arrived at the gate.
    - `acceptedQtyMilli`: passed quality check → **ONLY this increases sellable `InventoryBalance`**.
    - `damagedRejectedQtyMilli`: damaged/expired/wrong item → **NEVER added to sellable stock**; recorded for supplier claim/replacement audit.
    - Invariant: `receivedQtyMilli === acceptedQtyMilli + damagedRejectedQtyMilli`.
    - `missingQtyMilli = max(0, remainingOrderedQtyMilli - receivedQtyMilli)` (remains open on PO unless short-closed).
    - **Excess quantity:** If `acceptedQtyMilli > remainingOrderedQtyMilli`, reject by default (`EXCESS_QTY_NOT_ALLOWED`) unless manager explicitly supplies an excess approval flag + reason (see Open Decision #5).
  - Update PO line cumulative `acceptedQtyMilli` & `damagedRejectedQtyMilli`, and derive PO status (`PARTIALLY_RECEIVED` or `RECEIVED`).
  - Sort lines by `(productId, variantId)` before calling `applyStockMovementInSession` to prevent MongoDB write-conflict deadlocks on concurrent GRNs.
  - Each line with `acceptedQtyMilli > 0` calls `applyStockMovementInSession` with:
    - `movementType: 'PURCHASE_RECEIPT'`
    - `mode: 'ADD'`
    - `quantityMilli: line.acceptedQtyMilli`
    - `referenceId: grn.grnNumber` (e.g., `GRN-2627-000001`)
    - `idempotencyKey: `${reqKey}:${grnLineIndex}`` (shop-scoped unique)
  - Optional: update `Product.purchasePriceMinor` to the latest received net cost **only** if explicitly opted in via a shop setting or checkbox (never silently overwrite historical cost basis mid-cycle without awareness).
- **DB Operations (Single Strict Transaction):**
  1. Validate idempotency key & PO status (re-read inside transaction).
  2. Increment atomic GRN counter (`GRN-2627-XXXXXX`).
  3. Create `GoodsReceipt` document (immutable once finalized).
  4. Apply `PURCHASE_RECEIPT` stock movements for accepted quantities only.
  5. Update `PurchaseOrder` cumulative received counters and derived status.
- **APIs:** `POST /purchases/grn`, `GET /purchases/grn`, `GET /purchases/grn/:grnId`.
- **Failure Cases:** `PO_NOT_RECEIVABLE`, `GRN_QTY_MISMATCH`, `EXCESS_QTY_NOT_ALLOWED`, `INVALID_CONVERSION`, `IDEMPOTENCY_KEY_REUSED`, transaction rollback on any failure (no orphan stock increase or orphan GRN).
- **Audit Requirements:** Immutable GRN snapshot with `receivedBy`, `receivedAt`, `vehicleOrChallanNo`, inspection notes, per-line `stockMovementId` link.

### D. Purchase Invoice Recording & 3-Way Match

- **Preconditions:** Existing supplier; optionally linked to one `PurchaseOrder` and one or more finalized `GoodsReceipt`s belonging to the **same shop and supplier**.
- **Business Rules:**
  - Supplier invoices are distinct from POs and GRNs (supports partial billing, consolidated billing across multiple GRNs, and direct non-PO utility/service/spot-purchase bills).
  - Uniqueness: `{ shopId, supplierId, normalizedSupplierInvoiceNo }` **unique** to prevent duplicate billing of the same vendor invoice (case/whitespace normalized).
  - Server recomputes line taxable, CGST/SGST/IGST, freight/other charges, round-off, and `grandTotalMinor` from submitted line quantities & unit prices.
  - **3-Way Match Evaluation (server-computed):**
    - `MATCHED`: Linked to PO + GRN(s), invoiced quantity ≤ accepted GRN quantity for every line, and unit price / total variance within shop tolerance (default ₹0; configurable, e.g., ±₹1 for supplier rounding).
    - `MISMATCH_QTY`: Invoiced quantity exceeds accepted GRN quantity (flags for review / prevents accidental overpayment).
    - `MISMATCH_PRICE`: Unit cost or freight differs from PO beyond tolerance.
    - `VARIANCE_APPROVED`: Manager/Owner explicitly records approval reason to override a mismatch and post payable.
    - `UNMATCHED` / `DIRECT_BILL`: No PO/GRN attached (e.g., spot purchase).
  - **Invoice Posting & Payable Creation:** Only when an invoice reaches `POSTED` (either auto-posted on `MATCHED` or explicitly approved on `VARIANCE_APPROVED`/`DIRECT_BILL`) does it insert a `PURCHASE_INVOICE` **credit** entry into `SupplierLedgerEntry` increasing supplier payable.
  - `dueDate` defaults to `invoiceDate + supplier.creditPeriodDays` (overridable on entry).
  - **Partial Invoicing:** A single GRN or PO can have multiple supplier invoices as long as cumulative invoiced qty per line does not exceed accepted GRN qty (unless variance override is approved).
- **DB Operations (Single Strict Transaction):** Verify duplicate invoice #, compute 3-way match, generate internal ref (`PINV-2627-XXXXXX`), insert `PurchaseInvoice`, post `SupplierLedgerEntry` (if `POSTED`). Zero inventory mutation (stock already moved on GRN).
- **APIs:** `POST /purchases/invoices/preview`, `POST /purchases/invoices`, `GET /purchases/invoices`, `GET /purchases/invoices/:invoiceId`, `POST /purchases/invoices/:invoiceId/approve-variance`, `POST /purchases/invoices/:invoiceId/void` _(only if zero payments/returns allocated)_.
- **Failure Cases:** `DUPLICATE_SUPPLIER_INVOICE`, `INVOICE_GRN_SUPPLIER_MISMATCH`, `INVOICE_QTY_EXCEEDS_GRN`, `INVALID_GST_SPLIT`, `INVOICE_HAS_ALLOCATIONS` (cannot void).
- **Audit Requirements:** `enteredBy`, `varianceApprovedBy`/`varianceReason`, `voidedBy`/`voidReason`, 3-way match snapshot JSON, immutable ledger entry link.

### E. Supplier Payment Recording & Allocation

- **Preconditions:** Active supplier (or archived supplier with existing due balance); actor holds `purchases.payments.record`.
- **Business Rules:**
  - Supported methods in Phase 18: `CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `OTHER`.
  - **Verification boundary (honest status):** Phase 18 has **no payout gateway integration** — all manually recorded payments carry `verificationSource: 'MANUAL'` and `status: 'RECORDED_MANUAL'` (for `CHEQUE`, optional `'PENDING_CLEARANCE'` → `'CLEARED'` / `'BOUNCED'` lifecycle; a bounced cheque posts a reversing ledger entry without deleting the original record!).
  - **Duplicate reference protection:** Shop-scoped partial unique index on `{ shopId, paymentMethod, normalizedReferenceNo }` when `referenceNo` is non-empty (prevents double-entering the same UTR / NEFT / cheque number).
  - **Allocation modes:**
    - `FULL_PAYMENT` / `PARTIAL_PAYMENT`: Sum of `allocations[].amountMinor` ≤ `payment.amountMinor`, each allocated amount ≤ target invoice's remaining `outstandingMinor`. Any unallocated remainder is held as supplier `ADVANCE_UNALLOCATED` (open credit on supplier ledger).
    - `ADVANCE_PAYMENT`: Zero invoice allocations initially; can be allocated later against future posted invoices via an allocation endpoint (`POST /purchases/payments/:paymentId/allocate`).
  - **No negative invoice balance / no overpayment of an invoice.**
  - Multiple payments may settle a single invoice; a single payment may settle multiple invoices (FIFO or manual selection).
- **DB Operations (Single Strict Transaction):** Validate idempotency & duplicate ref, re-read target invoices to check live `outstandingMinor`, increment voucher counter (`SPAY-2627-XXXXXX`), insert `SupplierPayment` (with `allocations[]`), update cached `paidMinor`/`paymentStatus` on each allocated `PurchaseInvoice`, insert `SUPPLIER_PAYMENT` **debit** entry in `SupplierLedgerEntry`.
- **APIs:** `POST /purchases/payments`, `POST /purchases/payments/:paymentId/allocate`, `POST /purchases/payments/:paymentId/mark-bounced` _(cheques/reversal)_, `GET /purchases/payments`, `GET /purchases/payments/:paymentId`, `GET /purchases/dues`, `GET /purchases/dues/export`.
- **Failure Cases:** `DUPLICATE_PAYMENT_REFERENCE`, `OVERPAYMENT_NOT_ALLOWED`, `INVOICE_NOT_POSTED`, `ALLOCATION_SUM_EXCEEDED`, `SUPPLIER_MISMATCH`.
- **Audit Requirements:** Immutable payment record, `recordedBy`, `reversedBy`/`reversalReason`, atomic voucher number, ledger link.

### F. Purchase Return & Debit Note / Supplier Credit Note

- **Preconditions:** Finalized `GoodsReceipt` (and optionally linked posted `PurchaseInvoice`); actor holds `purchases.returns.create`.
- **Business Rules:**
  - **Never mutate** the original finalized `GoodsReceipt` or `PurchaseInvoice` line snapshots.
  - Validate cumulative returned quantity per GRN line:
    `alreadyReturnedQtyMilli + returnQtyMilli <= acceptedQtyMilli` (for stock-affecting returns) OR `<= damagedRejectedQtyMilli` (if returning already-rejected dock goods — **does NOT deduct sellable stock**!).
  - Return item condition determines inventory impact:
    - `RESTOCK_DEDUCT` (accepted goods leaving the shelf back to supplier — e.g., excess, wrong item, expired/quality return from shelf): calls `applyStockMovementInSession` with `movementType: 'SUPPLIER_RETURN'`, `mode: 'REMOVE'`, checking available sellable balance so stock never goes negative.
    - `REJECTED_AT_DOCK` (already excluded from sellable stock at GRN): **no** `StockMovement` deduction!
  - Financial calculation: server computes taxable reversal + CGST/SGST/IGST reversal from the original GRN/invoice line rates & GST metadata (proportional integer-paise calculation using `roundDivHalfUp`).
  - **Internal Debit Note:** Generates atomic FY number `PRET-2627-XXXXXX` (or `DN-2627-XXXXXX`).
  - **Settlement type:**
    - `ADJUST_PAYABLE` (default): posts a `PURCHASE_RETURN` **debit** entry in `SupplierLedgerEntry` reducing supplier payable (and if linked to an invoice with remaining due, reduces invoice payable allocation up to `outstandingMinor`, with any excess remaining as unallocated supplier credit).
    - `SUPPLIER_REFUND`: tracks expected/received refund amount; recording refund receipt posts a `SUPPLIER_REFUND_RECEIVED` entry offsetting the return credit so the ledger balances cleanly.
  - Optional `supplierCreditNoteNo` and `supplierCreditNoteDate` can be recorded at creation or attached later via `PATCH /purchases/returns/:returnId/credit-note` without altering financial totals.
- **DB Operations (Single Strict Transaction):** Verify idempotency, validate remaining returnable qty & available stock, increment counter, insert `PurchaseReturn`, apply `SUPPLIER_RETURN` movements (only for `RESTOCK_DEDUCT` items, sorted by product ID), post `SupplierLedgerEntry` debit (reducing payable), update linked invoice credited/outstanding summary if applicable.
- **APIs:** `POST /purchases/returns`, `GET /purchases/returns`, `GET /purchases/returns/:returnId`, `PATCH /purchases/returns/:returnId/credit-note`.
- **Failure Cases:** `RETURN_QTY_EXCEEDED`, `INSUFFICIENT_STOCK` (cannot return shelf stock already sold at POS!), `GRN_NOT_FINALIZED`, `IDEMPOTENCY_KEY_REUSED`.
- **Audit Requirements:** Immutable return document, `createdBy`, `reason`, `condition`, linked `stockMovementId`s, ledger entry ID, `supplierCreditNoteNo` audit timestamp.

---

## 4. Database Architecture & ER Diagram

### Design Evaluation: Embedded Items vs. Separate Collections

| Entity                                                | Embedded vs. Separate                                     | Rationale                                                                                                                                                                          |
| ----------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PurchaseOrder` items                                 | **Embedded** (`items[]`)                                  | Typical kirana POs have 5–150 lines; keeps atomic single-document snapshot updates simple, stays far below MongoDB's 16 MB limit, matches `Sale.items[]` convention from Phase 17. |
| `GoodsReceipt` items                                  | **Embedded** (`items[]`)                                  | Always written once atomically and read together as a single inspection document.                                                                                                  |
| `PurchaseInvoice` items                               | **Embedded** (`items[]`)                                  | Immutable tax/GST snapshot matching Phase 17 `Invoice` design.                                                                                                                     |
| `PurchaseReturn` items                                | **Embedded** (`items[]`)                                  | Bounded by original GRN lines; immutable once posted.                                                                                                                              |
| `SupplierPayment` allocations                         | **Embedded** (`allocations[]`)                            | One payment typically settles 1–20 invoices; read atomically with payment voucher.                                                                                                 |
| `Supplier`                                            | **Separate** (`suppliers`)                                | Master entity referenced across all procurement collections and ML.                                                                                                                |
| `PurchaseOrder`                                       | **Separate** (`purchaseOrders`)                           | Distinct lifecycle (`DRAFT` → `RECEIVED`/`CLOSED`), multiple GRNs per PO.                                                                                                          |
| `GoodsReceipt`                                        | **Separate** (`goodsReceipts`)                            | Supports partial/multiple deliveries per PO and direct inventory link.                                                                                                             |
| `PurchaseInvoice`                                     | **Separate** (`purchaseInvoices`)                         | Separate tax/payable lifecycle & 3-way match against PO and GRNs.                                                                                                                  |
| `SupplierPayment`                                     | **Separate** (`supplierPayments`)                         | Supports partial, advance, and multi-invoice allocations + cheque lifecycle.                                                                                                       |
| `PurchaseReturn`                                      | **Separate** (`purchaseReturns`)                          | Preserves original GRN/invoice immutability; tracks debit/credit note refs.                                                                                                        |
| `SupplierLedgerEntry`                                 | **Separate, Append-Only** (`supplierLedgerEntries`)       | Immutable audit trail & single source of truth for supplier payable balance, aging, and reconciliation.                                                                            |
| `ProcurementCounter` _(or extended `InvoiceCounter`)_ | **Separate** (`procurementCounters` or `invoiceCounters`) | See Open Decision #7 — atomic FY sequencing per shop (`PO`, `GRN`, `PINV`, `SPAY`, `PRET`).                                                                                        |

> **Recommendation on counters:** Prefer **extending `InvoiceCounterModel`** prefix enum OR creating a dedicated `ProcurementCounterModel` (`procurementCounters`) with identical `{ shopId, financialYear, prefix }` unique index. A dedicated `procurementCounters` collection avoids touching Phase 17's tested `InvoiceCounterModel` schema/indexes while keeping the exact same atomic `$inc` pattern and `getIndianFinancialYearCode()`.

```mermaid
erDiagram
    SHOP ||--o{ SUPPLIER : "owns"
    SHOP ||--o{ PURCHASE_ORDER : "issues"
    SHOP ||--o{ GOODS_RECEIPT : "receives"
    SHOP ||--o{ PURCHASE_INVOICE : "records"
    SHOP ||--o{ SUPPLIER_PAYMENT : "pays"
    SHOP ||--o{ PURCHASE_RETURN : "returns"
    SHOP ||--o{ SUPPLIER_LEDGER_ENTRY : "tracks"
    SHOP ||--o{ PROCUREMENT_COUNTER : "sequences"

    SUPPLIER ||--o{ PURCHASE_ORDER : "fulfills"
    SUPPLIER ||--o{ GOODS_RECEIPT : "delivers"
    SUPPLIER ||--o{ PURCHASE_INVOICE : "bills"
    SUPPLIER ||--o{ SUPPLIER_PAYMENT : "receives_payment"
    SUPPLIER ||--o{ PURCHASE_RETURN : "receives_return"
    SUPPLIER ||--o{ SUPPLIER_LEDGER_ENTRY : "has_ledger"

    PURCHASE_ORDER ||--o{ GOODS_RECEIPT : "partially_or_fully_received_by"
    PURCHASE_ORDER ||--o{ PURCHASE_INVOICE : "matched_against"
    GOODS_RECEIPT }o--o{ PURCHASE_INVOICE : "billed_by"
    GOODS_RECEIPT ||--o{ PURCHASE_RETURN : "returned_from"
    GOODS_RECEIPT ||--o{ STOCK_MOVEMENT : "creates_PURCHASE_RECEIPT"
    PURCHASE_RETURN ||--o{ STOCK_MOVEMENT : "creates_SUPPLIER_RETURN"
    PURCHASE_INVOICE ||--o{ SUPPLIER_LEDGER_ENTRY : "credits_payable"
    SUPPLIER_PAYMENT ||--o{ SUPPLIER_LEDGER_ENTRY : "debits_payable"
    PURCHASE_RETURN ||--o{ SUPPLIER_LEDGER_ENTRY : "debits_payable"
    PRODUCT ||--o{ INVENTORY_BALANCE : "has_balance"
```

### Core Collection Fields & Indexes

All monetary values are **integer paise** (`*Minor`); all quantities are **integer milli-units** (`*Milli`). Every shop-owned collection **must** include `shopId` as the leading key in compound indexes.

1. **`suppliers`**
   - Fields: `shopId`, `businessName`, `contactPerson`, `phone`, `alternatePhone`, `email`, `gstin` (nullable, uppercase), `address`, `city`, `state`, `pincode`, `paymentTerms` (`CREDIT` | `COD` | `ADVANCE`), `creditPeriodDays` (0–365), `creditLimitMinor` (nullable), `openingBalanceMinor` (immutable after create), `bankAccountNumber` (masked on read), `bankIfsc`, `bankName`, `status` (`ACTIVE` | `ON_HOLD` | `ARCHIVED`), `isArchived`, `notes`, `createdBy`, `updatedBy`, timestamps.
   - Indexes:
     - `{ shopId: 1, businessName: 1 }`
     - `{ shopId: 1, isArchived: 1, status: 1, businessName: 1 }`
     - `{ shopId: 1, gstin: 1 }` unique partial (`gstin: { $type: 'string' }`)
     - `{ shopId: 1, phone: 1 }` (non-unique lookup or partial unique — confirm in Open Decisions)
2. **`purchaseOrders`**
   - Fields: `shopId`, `poNumber`, `financialYear`, `supplierId`, `supplierSnapshot` (`businessName`, `gstin`, `state`, `phone`), `status` (`DRAFT` | `CONFIRMED` | `PARTIALLY_RECEIVED` | `RECEIVED` | `CLOSED` | `CANCELLED`), `isInterState`, `orderDate`, `expectedDeliveryDate`, `deliveryAddress`, `freightChargeMinor`, `freightGstPercent`, `otherChargeMinor`, `items[]` (embedded: `lineIndex`, `productId`, `variantId`, `productName`, `sku`, `unitCode`, `hsnCode`, `orderedQtyMilli`, `receivedAcceptedQtyMilli`, `receivedDamagedQtyMilli`, `unitCostMinor`, `gstPercent`, `taxInclusive`, `lineDiscountMinor`, `allocatedBillDiscountMinor`, `taxableMinor`, `cgstMinor`, `sgstMinor`, `igstMinor`, `taxMinor`, `lineTotalMinor`), `billDiscountInput`, `subtotalMinor`, `totalDiscountMinor`, `totalTaxableMinor`, `totalCgstMinor`, `totalSgstMinor`, `totalIgstMinor`, `totalTaxMinor`, `roundOffMinor`, `grandTotalMinor`, `notes`, `idempotencyKey`, `requestHash`, `createdBy`, `confirmedBy`, `confirmedAt`, `cancelledBy`, `cancelledAt`, `cancelReason`, `closedBy`, `closeReason`, timestamps.
   - Indexes:
     - `{ shopId: 1, poNumber: 1 }` unique
     - `{ shopId: 1, supplierId: 1, createdAt: -1 }`
     - `{ shopId: 1, status: 1, expectedDeliveryDate: 1 }`
     - `{ shopId: 1, idempotencyKey: 1 }` unique partial (`idempotencyKey: { $type: 'string' }`)
3. **`goodsReceipts`**
   - Fields: `shopId`, `grnNumber`, `financialYear`, `poId`, `supplierId`, `receivedDate`, `deliveryMode` (`FULL` | `PARTIAL`), `challanNo`, `items[]` (`poLineIndex`, `productId`, `variantId`, `productName`, `sku`, `unitCode`, `hsnCode`, `orderedQtyMilli`, `receivedQtyMilli`, `acceptedQtyMilli`, `damagedRejectedQtyMilli`, `missingQtyMilli`, `unitCostMinor`, `gstPercent`, `taxInclusive`, `batchNo`, `mfgDate`, `expiryDate`, `returnedAcceptedQtyMilli`, `returnedDamagedQtyMilli`, `invoicedQtyMilli`, `stockMovementId`, `rejectionReason`), `totalAcceptedQtyMilli`, `totalDamagedQtyMilli`, `totalAcceptedValueMinor`, `notes`, `idempotencyKey`, `requestHash`, `receivedBy`, `createdAt` (immutable — block update/delete except internal counters `returned*QtyMilli`/`invoicedQtyMilli`? **Better:** keep GRN immutable and compute remaining returnable/invoiceable quantities by aggregating `PurchaseReturn` and `PurchaseInvoice` inside the transaction — zero mutation of finalized GRN!).
   - Indexes:
     - `{ shopId: 1, grnNumber: 1 }` unique
     - `{ shopId: 1, poId: 1, receivedDate: -1 }`
     - `{ shopId: 1, supplierId: 1, receivedDate: -1 }`
     - `{ shopId: 1, idempotencyKey: 1 }` unique partial
4. **`purchaseInvoices`**
   - Fields: `shopId`, `internalRef` (`PINV-2627-XXXXXX`), `supplierInvoiceNo`, `normalizedSupplierInvoiceNo`, `supplierId`, `supplierSnapshot`, `poId` (nullable), `grnIds[]`, `invoiceDate`, `dueDate`, `isInterState`, `matchStatus` (`MATCHED` | `MISMATCH_QTY` | `MISMATCH_PRICE` | `VARIANCE_APPROVED` | `DIRECT_BILL`), `matchNotes`, `varianceApprovedBy`, `varianceApprovedAt`, `varianceReason`, `status` (`DRAFT_PENDING_REVIEW` | `POSTED` | `VOIDED`), `paymentStatus` (`UNPAID` | `PARTIAL` | `PAID`), `items[]`, `freightChargeMinor`, `freightGstPercent`, `otherChargeMinor`, `subtotalMinor`, `totalDiscountMinor`, `totalTaxableMinor`, `totalCgstMinor`, `totalSgstMinor`, `totalIgstMinor`, `totalTaxMinor`, `roundOffMinor`, `grandTotalMinor`, `paidMinor` (maintained atomically in tx), `creditedMinor` (returns applied), `outstandingMinor` (derived/cached strictly in tx: `grandTotalMinor - paidMinor - creditedMinor`), `ledgerEntryId`, `idempotencyKey`, `requestHash`, `enteredBy`, `voidedBy`, `voidReason`, timestamps.
   - Indexes:
     - `{ shopId: 1, internalRef: 1 }` unique
     - `{ shopId: 1, supplierId: 1, normalizedSupplierInvoiceNo: 1 }` unique (partial filter: `status: { $in: ['DRAFT_PENDING_REVIEW', 'POSTED'] }`, allowing re-entry after voiding)
     - `{ shopId: 1, supplierId: 1, status: 1, paymentStatus: 1, dueDate: 1 }`
     - `{ shopId: 1, status: 1, dueDate: 1 }` (for Outstanding Dues & Payment Reminders)
     - `{ shopId: 1, idempotencyKey: 1 }` unique partial
5. **`supplierPayments`**
   - Fields: `shopId`, `voucherNumber` (`SPAY-2627-XXXXXX`), `supplierId`, `paymentType` (`FULL` | `PARTIAL` | `ADVANCE`), `paymentMethod` (`CASH` | `UPI` | `BANK_TRANSFER` | `CHEQUE` | `OTHER`), `verificationSource` (`'MANUAL'` | `'PROVIDER_VERIFIED'`), `status` (`RECORDED_MANUAL` | `PENDING_CLEARANCE` | `CLEARED` | `BOUNCED` | `REVERSED`), `amountMinor`, `allocatedTotalMinor`, `unallocatedAdvanceMinor`, `paymentDate`, `referenceNo` (nullable), `normalizedReferenceNo` (nullable), `bankOrChequeMeta` (`chequeDate`, `bankName`), `allocations[]` (`invoiceId`, `supplierInvoiceNo`, `allocatedMinor`, `allocatedAt`), `ledgerEntryId`, `reversalLedgerEntryId`, `notes`, `idempotencyKey`, `requestHash`, `recordedBy`, `reversedBy`, `reversalReason`, timestamps.
   - Indexes:
     - `{ shopId: 1, voucherNumber: 1 }` unique
     - `{ shopId: 1, supplierId: 1, paymentDate: -1 }`
     - `{ shopId: 1, paymentMethod: 1, normalizedReferenceNo: 1 }` unique partial (`normalizedReferenceNo: { $type: 'string' }`)
     - `{ shopId: 1, idempotencyKey: 1 }` unique partial
6. **`purchaseReturns`**
   - Fields: `shopId`, `returnNumber` (`PRET-2627-XXXXXX`), `supplierId`, `poId` (nullable), `grnId`, `invoiceId` (nullable), `returnDate`, `reason` (`DAMAGED` | `EXPIRED` | `INCORRECT_PRODUCT` | `EXCESS_QUANTITY` | `QUALITY_ISSUE` | `OTHER`), `settlementType` (`ADJUST_PAYABLE` | `SUPPLIER_REFUND`), `supplierCreditNoteNo` (nullable), `supplierCreditNoteDate` (nullable), `items[]` (`grnLineIndex`, `productId`, `variantId`, `productName`, `sku`, `unitCode`, `hsnCode`, `stockAction`: `'RESTOCK_DEDUCT'` | `'REJECTED_AT_DOCK'`, `returnQtyMilli`, `unitCostMinor`, `gstPercent`, `taxInclusive`, `taxableMinor`, `cgstMinor`, `sgstMinor`, `igstMinor`, `taxMinor`, `lineTotalMinor`, `stockMovementId`), `subtotalMinor`, `totalTaxableMinor`, `totalCgstMinor`, `totalSgstMinor`, `totalIgstMinor`, `totalTaxMinor`, `roundOffMinor`, `grandTotalMinor`, `ledgerEntryId`, `notes`, `idempotencyKey`, `requestHash`, `createdBy`, timestamps.
   - Indexes:
     - `{ shopId: 1, returnNumber: 1 }` unique
     - `{ shopId: 1, grnId: 1, createdAt: -1 }`
     - `{ shopId: 1, supplierId: 1, returnDate: -1 }`
     - `{ shopId: 1, idempotencyKey: 1 }` unique partial
7. **`supplierLedgerEntries`** _(Append-Only — Mongoose `pre` hooks block update/delete just like `StockMovementModel`!)_
   - Fields: `shopId`, `supplierId`, `entryType` (`OPENING_BALANCE` | `PURCHASE_INVOICE` | `SUPPLIER_PAYMENT` | `PURCHASE_RETURN` | `CREDIT_NOTE_ADJUSTMENT` | `SUPPLIER_REFUND_RECEIVED` | `PAYMENT_REVERSAL` | `INVOICE_VOID_REVERSAL`), `direction` (`CREDIT_PAYABLE` | `DEBIT_PAYABLE`), `signedAmountMinor` (`+` increases shop payable to supplier; `-` decreases shop payable to supplier), `currency: 'INR'`, `entryDate`, `sourceDocType` (`SUPPLIER` | `PURCHASE_INVOICE` | `SUPPLIER_PAYMENT` | `PURCHASE_RETURN`), `sourceDocId`, `sourceDocRef`, `notes`, `createdBy`, `createdAt` (no `updatedAt`).
   - Indexes:
     - `{ shopId: 1, supplierId: 1, entryDate: -1, createdAt: -1 }`
     - `{ shopId: 1, entryType: 1, entryDate: -1 }`
     - `{ shopId: 1, sourceDocType: 1, sourceDocId: 1, entryType: 1 }` unique (prevents double-posting any source doc to the ledger!)
8. **`procurementCounters`**
   - Same pattern as [invoiceCounter.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/invoiceCounter.model.ts): `{ shopId, financialYear: /^\d{4}$/, prefix: 'PO' | 'GRN' | 'PINV' | 'SPAY' | 'PRET', seq }`, unique on `{ shopId: 1, financialYear: 1, prefix: 1 }`.

> **Immutability note:** Like Phase 16's `StockMovementModel`, attach `pre('updateOne' | 'updateMany' | 'findOneAndUpdate' | 'deleteOne' | 'deleteMany' | 'findOneAndDelete')` blocking hooks to `supplierLedgerEntries`. Finalized `goodsReceipts` and `purchaseReturns` should also avoid line mutations (only optional `supplierCreditNoteNo` metadata update on `purchaseReturns` is permitted via an explicit service method).

---

## 5. Proposed API Endpoints

Base prefix: `/api/v1/shops/:shopId`  
Every route applies: `authenticate` → `requireShopMembership` → `authorize(permission)` → Zod validation → controller.

| Group               | Method & Path                                          | Permission                  | Purpose                                                                                  |
| ------------------- | ------------------------------------------------------ | --------------------------- | ---------------------------------------------------------------------------------------- |
| **Overview**        | `GET /purchases/overview`                              | `purchases.read`            | FY KPIs, monthly trend, payment reminders, pending POs, top suppliers, frequent products |
| **Suppliers**       | `GET /suppliers`                                       | `purchases.read`            | Search, status/payment filter, sort, pagination (includes computed `outstandingMinor`)   |
|                     | `POST /suppliers`                                      | `suppliers.manage`          | Create supplier (+ atomic opening balance ledger entry)                                  |
|                     | `GET /suppliers/:supplierId`                           | `purchases.read`            | Profile, credit utilization, summary stats                                               |
|                     | `PATCH /suppliers/:supplierId`                         | `suppliers.manage`          | Update details (cannot mutate `openingBalanceMinor`)                                     |
|                     | `POST /suppliers/:supplierId/archive`                  | `suppliers.manage`          | Soft-archive supplier                                                                    |
|                     | `GET /suppliers/:supplierId/ledger`                    | `purchases.ledger.read`     | Paginated immutable ledger with running payable balance                                  |
| **Purchase Orders** | `POST /purchases/orders/preview`                       | `purchases.manage`          | Pure server GST & total preview (zero DB writes)                                         |
|                     | `GET /purchases/orders`                                | `purchases.read`            | List/filter POs                                                                          |
|                     | `POST /purchases/orders`                               | `purchases.manage`          | Create PO (`DRAFT` or `CONFIRMED`), `Idempotency-Key`                                    |
|                     | `GET /purchases/orders/:poId`                          | `purchases.read`            | PO detail + linked GRNs + linked invoices                                                |
|                     | `PATCH /purchases/orders/:poId`                        | `purchases.manage`          | Edit `DRAFT` PO only                                                                     |
|                     | `POST /purchases/orders/:poId/confirm`                 | `purchases.approve`         | Transition `DRAFT` → `CONFIRMED`                                                         |
|                     | `POST /purchases/orders/:poId/cancel`                  | `purchases.approve`         | Cancel PO with zero GRNs                                                                 |
|                     | `POST /purchases/orders/:poId/close`                   | `purchases.approve`         | Short-close partially received PO with reason                                            |
| **Goods Receipts**  | `GET /purchases/grn`                                   | `purchases.read`            | List/filter GRNs                                                                         |
|                     | `POST /purchases/grn`                                  | `purchases.receive`         | Finalize GRN + atomic `PURCHASE_RECEIPT` stock moves, `Idempotency-Key`                  |
|                     | `GET /purchases/grn/:grnId`                            | `purchases.read`            | GRN detail + remaining returnable/invoiceable qtys                                       |
| **Invoices**        | `POST /purchases/invoices/preview`                     | `purchases.invoice.manage`  | Preview GST + 3-way match comparison                                                     |
|                     | `GET /purchases/invoices`                              | `purchases.read`            | List/filter invoices (`matchStatus`, `paymentStatus`, overdue)                           |
|                     | `POST /purchases/invoices`                             | `purchases.invoice.manage`  | Record supplier invoice + 3-way match + ledger posting, `Idempotency-Key`                |
|                     | `GET /purchases/invoices/:invoiceId`                   | `purchases.read`            | Invoice detail, match report, allocations, returns                                       |
|                     | `POST /purchases/invoices/:invoiceId/approve-variance` | `purchases.approve`         | Override mismatch with audit reason & post payable                                       |
|                     | `POST /purchases/invoices/:invoiceId/void`             | `purchases.approve`         | Void unpaid/unreturned invoice + reversing ledger entry                                  |
| **Payments & Dues** | `GET /purchases/payments`                              | `purchases.read`            | Payment register                                                                         |
|                     | `POST /purchases/payments`                             | `purchases.payments.record` | Record payment + invoice allocations + ledger debit, `Idempotency-Key`                   |
|                     | `POST /purchases/payments/:paymentId/allocate`         | `purchases.payments.record` | Allocate existing advance against posted invoice(s)                                      |
|                     | `POST /purchases/payments/:paymentId/reverse`          | `purchases.approve`         | Mark cheque bounced / reverse manual entry (reversing ledger entry)                      |
|                     | `GET /purchases/dues`                                  | `purchases.ledger.read`     | Supplier aging buckets (`0–30`, `31–60`, `61–90`, `90+`)                                 |
|                     | `GET /purchases/dues/export`                           | `purchases.ledger.read`     | CSV export with formula-injection escaping                                               |
| **Returns**         | `GET /purchases/returns`                               | `purchases.read`            | List/filter purchase returns                                                             |
|                     | `POST /purchases/returns`                              | `purchases.returns.create`  | Create return/debit note + `SUPPLIER_RETURN` move + ledger debit, `Idempotency-Key`      |
|                     | `GET /purchases/returns/:returnId`                     | `purchases.read`            | Return / debit note detail                                                               |
|                     | `PATCH /purchases/returns/:returnId/credit-note`       | `purchases.returns.create`  | Attach/update supplier credit note reference & date                                      |
| **History**         | `GET /purchases/history`                               | `purchases.read`            | Combined chronological procurement register (PO, GRN, Invoice, Payment, Return)          |

---

## 6. Inventory Integration (Reusing Phase 16 — Zero Duplication)

Inspection of Phase 16 confirms everything needed at the stock-ledger layer **already exists**:

- [stockMovement.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/stockMovement.model.ts) **already defines** `PURCHASE_RECEIPT` and `SUPPLIER_RETURN` in `movementType`, has append-only `pre` hooks, and enforces `{ shopId: 1, idempotencyKey: 1 }` partial uniqueness.
- [inventory.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/inventory.service.ts) **already exports** `runInStrictTransaction` and `applyStockMovementInSession(args: LedgerMutationArgs)` supporting `mode: 'ADD' | 'REMOVE' | 'SET_COUNT'`, `quantityMilli`, `referenceId`, `idempotencyKey`, and `session`.
- [product.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/product.model.ts) already contains `purchasePriceMinor`, `gstPercent`, `taxInclusive`, `hsnCode`, and `variants`.

**Strict Integration Rules:**

1. **No second inventory system:** Kharidari never writes directly to `InventoryBalanceModel` or `StockMovementModel`; it calls `applyStockMovementInSession` inside `runInStrictTransaction`.
2. **PO never touches stock:** Creating, editing, confirming, or cancelling a PO creates zero stock movements.
3. **GRN moves accepted stock only:**
   - `acceptedQtyMilli > 0` → `PURCHASE_RECEIPT` (`mode: 'ADD'`).
   - `damagedRejectedQtyMilli` → **0 movement** (never inflates sellable inventory).
   - `missingQtyMilli` → **0 movement** (stays open on PO until received or short-closed).
4. **Purchase Return moves shelf stock only:**
   - `stockAction === 'RESTOCK_DEDUCT'` → `SUPPLIER_RETURN` (`mode: 'REMOVE'`). Because `applyStockMovementInSession` rejects negative balances, returning stock that was already sold at POS safely fails with `INSUFFICIENT_STOCK` and rolls back the transaction.
   - `stockAction === 'REJECTED_AT_DOCK'` → **0 movement**.
5. **Deadlock avoidance:** Sort all GRN/return line items by `(productId, variantId ?? '')` before invoking `applyStockMovementInSession` inside a transaction.
6. **Batch/Expiry hook:** `ProductBatch` was deferred in Phase 16; store optional nullable `batchNo`, `mfgDate`, `expiryDate` on GRN lines (see Open Decision #1) so a future Phase 16B/Batch module can backfill batch balances cleanly without redesigning Kharidari.
7. **Inventory valuation note:** Phase 16 values stock at `Product.purchasePriceMinor` (current purchase rate). Updating `Product.purchasePriceMinor` on GRN must remain explicit/opt-in (not silent), and weighted-average cost (WAC) / FIFO valuation remains a future accounting upgrade.

---

## 7. GST & Financial Calculation Architecture

> **Disclaimer:** The calculation design implements standard Indian GST invoice arithmetic (integer paise) for operational retail bookkeeping. It does **not** constitute legal or chartered-accountancy tax advice; shops must validate ITC eligibility and GSTR-2B reconciliation with their CA/tax filing tool.

1. **Reuse Phase 17's pure BigInt engine ([gst.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/gst.ts)):**
   - Reuse `roundDivHalfUp`, `computeLineGrossMinor`, `resolveDiscountMinor`, `allocateBillDiscountLargestRemainder`, `getIndianFinancialYearCode`, and `formatInvoiceNumber` (extend prefix typing or add a shared helper `formatProcurementDocNumber(prefix, fy, seq)` in `server/src/shared/docNumber.ts`).
   - Notice `calculatePosBill` already handles `NON_GST` / `GST_COMPOSITION` / `GST_REGULAR`, `taxInclusive` vs. `taxExclusive`, intra-state **CGST + SGST** (odd paisa strictly to SGST), inter-state **IGST**, and optional half-up round-off!
   - **Important Purchase-Specific Nuance:** In POS sales, `shop.taxConfig` determines whether the shop charges GST. In **purchases**, a `NON_GST` or `GST_COMPOSITION` shop can still buy from a `GST_REGULAR` supplier whose invoice includes GST (for cost tracking, though the shop cannot claim Input Tax Credit!). Therefore, purchase tax mode should be determined by **whether the supplier charges GST** (e.g., supplier has GSTIN / line GST% > 0), while storing `isItcEligibleHint: shop.taxConfig === 'GST_REGULAR' && Boolean(supplier.gstin)` as **informational metadata only** (never legal ITC certification).
2. **Intra-state vs. Inter-state:** Compare `supplier.state` (case-insensitive trimmed) against `shop.state` — same state → CGST + SGST; different state → IGST.
3. **HSN & Supplier GSTIN:** Snapshot product `hsnCode` (nullable) and `supplier.gstin` (nullable) onto `PurchaseOrder`, `GoodsReceipt`, `PurchaseInvoice`, and `PurchaseReturn` so future product edits never rewrite historical tax docs.
4. **Freight & Other Charges:** Model `freightChargeMinor` and `otherChargeMinor` explicitly. Add an optional `freightGstPercent` (`0 | 5 | 12 | 18 | 28`, default `0` or user-specified per Open Decision #6) so GST on freight can be calculated cleanly inside integer-paise arithmetic.
5. **Discounts:** Support line-level (`FLAT` paise or `PERCENT` bps) and bill-level discounts allocated across lines via deterministic `allocateBillDiscountLargestRemainder` before tax extraction/addition.
6. **Returns / Debit Notes & Partial Invoices:** Recompute return tax from the **original** GRN/invoice line rate and `gstPercent` using proportional BigInt `roundDivHalfUp(originalTaxable * returnQtyMilli, originalQtyMilli)` so partial returns never drift by floating-point rounding. Track cumulative returned amount per line so the final unit absorbs any 1-paisa remainder and total returned never exceeds original billed total.
7. **Rounding:** Nearest-rupee round-off stays opt-in (matching Phase 17 Decision #5), storing exact signed `roundOffMinor` in range `[-49, +50]`.

---

## 8. Supplier Ledger Architecture

The **append-only `supplierLedgerEntries` collection** is the **single source of truth** for supplier payables. No arbitrary direct balance edit is ever allowed.

### Sign Convention (Payable-Centric: What the Shop Owes the Supplier)

| Entry Type                                        | Direction        | `signedAmountMinor` Sign        | Effect on Payable                                               |
| ------------------------------------------------- | ---------------- | ------------------------------- | --------------------------------------------------------------- |
| `OPENING_BALANCE`                                 | `CREDIT_PAYABLE` | `+` (or `-` if opening advance) | Sets initial balance                                            |
| `PURCHASE_INVOICE` (posted)                       | `CREDIT_PAYABLE` | `+` (`+grandTotalMinor`)        | Increases what shop owes                                        |
| `SUPPLIER_PAYMENT`                                | `DEBIT_PAYABLE`  | `-` (`-amountMinor`)            | Decreases what shop owes                                        |
| `PURCHASE_RETURN` / Debit Note (`ADJUST_PAYABLE`) | `DEBIT_PAYABLE`  | `-` (`-grandTotalMinor`)        | Decreases what shop owes                                        |
| `CREDIT_NOTE_ADJUSTMENT`                          | `DEBIT_PAYABLE`  | `-`                             | Extra price/rebate credit note                                  |
| `SUPPLIER_REFUND_RECEIVED`                        | `CREDIT_PAYABLE` | `+`                             | Offsets a previously debited return credit when cash comes back |
| `PAYMENT_REVERSAL` (bounced cheque)               | `CREDIT_PAYABLE` | `+`                             | Re-opens payable without deleting payment                       |
| `INVOICE_VOID_REVERSAL`                           | `DEBIT_PAYABLE`  | `-`                             | Reverses a voided posted invoice                                |

### Balance & Aging Computation

- **Supplier Outstanding Balance:** `SUM(signedAmountMinor)` for `{ shopId, supplierId }`. Positive = shop owes supplier; Negative = advance/credit held with supplier; Zero = settled.
- **Unallocated Advance / Credit:** Total payments/returns not allocated to specific invoices (visible separately on `kharidari_7` Balance Summary & Supplier Profile).
- **Aging Buckets (`kharidari_8`):** Computed strictly from **posted unpaid/partial `PurchaseInvoice` docs** using IST date difference `(todayIST - dueDateIST)` (or `invoiceDateIST` when no due date — confirm in Open Decision #8):
  - `0–30 Days` (includes not-yet-due current dues separated as `currentDueMinor` vs overdue)
  - `31–60 Days`
  - `61–90 Days`
  - `Above 90 Days`
- **Reconciliation Invariant:** For every supplier,
  `SUM(supplierLedgerEntries.signedAmountMinor) === SUM(postedInvoices.outstandingMinor) - totalUnallocatedAdvanceMinor`.
  Add a reconciliation test verifying this invariant holds after every combination of opening balance, invoices, partial payments, advances, returns, voiding, and bounced cheques.

---

## 9. Payment Architecture

- **Supported Methods (Phase 18):** `CASH`, `UPI`, `BANK_TRANSFER` (NEFT/RTGS/IMPS), `CHEQUE`, `OTHER`.
- **No Payout Gateway Yet:** Just like Phase 17 POS payments, **manual entries must never masquerade as provider-verified**. Every manual record persists `verificationSource: 'MANUAL'` and `status: 'RECORDED_MANUAL'` (or `'PENDING_CLEARANCE'` for cheques until cleared/bounced).
- **Duplicate Reference Protection:** Partial unique index on `{ shopId, paymentMethod, normalizedReferenceNo }` (for non-empty trimmed uppercase `referenceNo`) prevents accidentally double-recording the same UTR / NEFT ref / cheque number.
- **Partial & Multi-Invoice Payments:** One payment voucher can allocate across multiple open invoices; one invoice can be settled by multiple partial payments over time. Advance payments (`allocations: []`) remain unallocated until assigned via `POST /purchases/payments/:paymentId/allocate`.
- **Reversals (No Deletion):** Bounced cheques or mistaken entries are reversed via `POST /purchases/payments/:paymentId/reverse`, marking the original payment `BOUNCED`/`REVERSED`, reopening affected invoice `outstandingMinor`/`paymentStatus`, and appending a `PAYMENT_REVERSAL` ledger entry.

---

## 10. RBAC Permission Matrix

Phase 15 already defines `purchases.read` and `purchases.manage` in [permissions.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/rbac/permissions.ts) and [shop.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/shop.ts). To avoid over-granting sensitive financial/approval rights while preserving backward compatibility, propose adding granular permissions (exact assignments confirmed in Open Decision #9):

| Capability / Permission                                                                                           | `SHOP_OWNER` |                 `MANAGER`                  |   `CASHIER`    | Notes                                                        |
| ----------------------------------------------------------------------------------------------------------------- | :----------: | :----------------------------------------: | :------------: | ------------------------------------------------------------ |
| `purchases.read` _(existing)_ — View overview, suppliers, POs, GRNs, invoices, history                            |     Yes      |                    Yes                     | No _(confirm)_ | Staff cashiers normally shouldn't see supplier margins/costs |
| `purchases.manage` _(existing)_ — Create/edit suppliers & draft POs                                               |     Yes      |                    Yes                     |       No       |                                                              |
| `suppliers.manage` — Create, edit, archive suppliers                                                              |     Yes      |                    Yes                     |       No       |                                                              |
| `purchases.approve` — Confirm/cancel/short-close PO, override 3-way match variance, void invoice, reverse payment |     Yes      | Optional _(default: Yes for small shops?)_ |       No       | See Open Decision #3 & #9                                    |
| `purchases.receive` — Finalize GRN & add accepted stock                                                           |     Yes      |                    Yes                     | No _(confirm)_ | Some shops allow receiving clerk / cashier to log GRNs       |
| `purchases.invoice.manage` — Record supplier invoices & 3-way match                                               |     Yes      |                    Yes                     |       No       |                                                              |
| `purchases.payments.record` — Record supplier payments & allocate advances                                        |     Yes      |    Optional _(default: No or capped?)_     |       No       | Financial outflow control                                    |
| `purchases.returns.create` — Record purchase returns & attach credit notes                                        |     Yes      |                    Yes                     |       No       |                                                              |
| `purchases.ledger.read` — View supplier ledger, dues aging & export statement                                     |     Yes      |                    Yes                     |       No       | Sensitive payable/credit info                                |

> **Note:** Check every single API endpoint with `authenticate` → `requireShopMembership` → `authorize(permission)`. Never trust client-supplied role or permissions.

---

## 11. Idempotency & MongoDB Replica-Set Concurrency

Reusing `runInStrictTransaction` on the existing MongoDB 8.0 replica set `rs0`:

1. **Shop-scoped `Idempotency-Key`:** Required on `POST /purchases/orders`, `POST /purchases/grn`, `POST /purchases/invoices`, `POST /purchases/payments`, `POST /purchases/returns`. Store `idempotencyKey` + SHA-256 `requestHash` (canonical JSON payload).
   - Same key + same hash → replay original response with `Idempotent-Replayed: true` header.
   - Same key + different hash → `409 IDEMPOTENCY_KEY_REUSED`.
2. **Compound Stock Movement Keys:** For each GRN/return line inside a transaction, derive `${reqIdempotencyKey}:grn:${lineIndex}` / `${reqIdempotencyKey}:ret:${lineIndex}` so `StockMovementModel`'s existing partial unique index guarantees zero duplicate stock moves even on internal retries.
3. **Atomic FY Sequencing:** `ProcurementCounterModel.findOneAndUpdate({ shopId, financialYear, prefix }, { $inc: { seq: 1 } }, { upsert: true, new: true, session })`. Inside transactions, conflicts auto-retry cleanly via `session.withTransaction(...)`; call `Model.init()` upfront in tests to prevent cold-start `IX lock` / `WriteConflict` flakes (lesson from Phase 17E).
4. **Deadlock Prevention:** Sort line items by `(productId, variantId ?? '')` before calling `applyStockMovementInSession`.
5. **Multi-Doc Writes in Mongoose 9:** Always pass `{ session, ordered: true }` when inserting arrays of documents inside a transaction.
6. **Concurrent Guardrails (Verified inside Transaction):**
   - Concurrent GRNs on the same PO re-read the `PurchaseOrder` inside the transaction so cumulative `acceptedQtyMilli` can never exceed `orderedQtyMilli`.
   - Concurrent returns on the same GRN re-aggregate existing `PurchaseReturn` lines for that `grnId` inside the transaction so total returned never exceeds accepted/damaged quantity.
   - Concurrent payments against the same invoice re-read the `PurchaseInvoice` inside the transaction so `paidMinor + creditedMinor <= grandTotalMinor` strictly.
   - Unique `{ shopId, supplierId, normalizedSupplierInvoiceNo }` and `{ shopId, paymentMethod, normalizedReferenceNo }` indexes catch racing duplicates at the database layer (`E11000` → clean `409`).

---

## 12. Security Considerations

1. **Tenant Isolation:** Every query, aggregation, unique index, idempotency lookup, and cross-document reference check (`supplierId`, `poId`, `grnId`, `invoiceId`, `productId`, `variantId`) **must** include `shopId` from the verified route membership middleware — never from the request body.
2. **Zero Client Trust:** Recompute all PO, invoice, return, GST, 3-way match, and ledger totals server-side from validated DB records. Ignore client-submitted totals, `paidMinor`, `outstandingMinor`, `status`, `verificationSource`, or `createdBy`.
3. **Sensitive Data Minimization:** Mask `bankAccountNumber` in list/detail responses (e.g., show last 4 digits only unless owner requests edit view). Never log bank details, GSTIN-linked personal data, or auth tokens.
4. **Duplicate Abuse Prevention:** Enforce duplicate supplier invoice numbers and duplicate UPI/bank/cheque references at the MongoDB index layer.
5. **CSV Formula-Injection Escaping:** `GET /purchases/dues/export` must escape leading `=`, `+`, `-`, `@`, `\t`, `\r` characters using the exact same sanitizer built for Phase 17's `payments/export`.
6. **Audit & Immutability:** Append-only `supplierLedgerEntries`, immutable `goodsReceipts` / `stockMovements`, non-deletable suppliers/invoices with downstream links, explicit reason codes on short-close, variance override, void, and payment reversal.
7. **Input Validation:** Strict Zod 4 schemas in `packages/contracts/src/purchases.ts` rejecting unknown/negative amounts, invalid `ObjectId`s, non-finite numbers, invalid `gstPercent` slabs, malformed `GSTIN`/IFSC/PIN/phone, and fractional quantities for non-fractional units.

---

## 13. Testing Strategy

### Backend (`server/tests/purchases-*.test.ts` — Vitest + `MongoMemoryReplSet`)

Cover unit math/models/RBAC plus full replica-set integration tests for all **16 required scenarios**:

1. **Supplier creation & duplicate prevention** (valid GSTIN/phone, duplicate GSTIN `409`, opening balance ledger entry once, archive blocks new POs).
2. **PO creation without inventory mutation** (verify `InventoryBalance` & `StockMovement` count remain strictly zero after create & confirm).
3. **Full goods receipt** (`PURCHASE_RECEIPT` movement matches accepted qty, PO status → `RECEIVED`, idempotent retry).
4. **Partial goods receipt** (two sequential GRNs complete PO: `CONFIRMED` → `PARTIALLY_RECEIVED` → `RECEIVED`).
5. **Damaged / rejected goods exclusion** (damaged qty recorded on GRN, **0** increase to sellable `InventoryBalance`).
6. **Missing / excess quantity handling** (missing stays open on PO; excess rejected by default unless approved).
7. **Duplicate purchase invoice prevention** (same `{ shopId, supplierId, normalizedInvoiceNo }` returns `409`; same invoice # under different supplier or shop succeeds).
8. **3-way match verification** (`MATCHED` vs `MISMATCH_QTY` vs `MISMATCH_PRICE` vs manager `VARIANCE_APPROVED`).
9. **GST calculations (CGST/SGST/IGST & rounding)** (intra-state odd-paisa split, inter-state IGST, tax-inclusive vs exclusive, freight GST, discount allocation largest-remainder, non-GST shop buying from GST supplier).
10. **Supplier partial & multi-invoice payments** (cash/UPI/bank/cheque manual status, advance payment + later allocation, duplicate UTR/ref `409`, cheque bounce reversal).
11. **Supplier ledger reconciliation** (opening balance + invoices − payments − returns + reversals strictly equals live outstanding minus unallocated advance; immutability hook blocks update/delete).
12. **Purchase return & inventory deduction** (shelf return creates `SUPPLIER_RETURN` & deducts stock; rejected-at-dock return creates 0 stock move; returning already-sold stock fails with `INSUFFICIENT_STOCK`; cumulative return cannot exceed GRN qty).
13. **Idempotent duplicate retries** (identical `Idempotency-Key` replays with `Idempotent-Replayed: true`; mismatched body returns `409 IDEMPOTENCY_KEY_REUSED` across PO/GRN/invoice/payment/return).
14. **Concurrent receiving & concurrent payments** (`Promise.all` racing GRNs on same PO cannot exceed ordered qty; racing payments on same invoice cannot overpay; atomic FY counter produces zero duplicate numbers).
15. **Transaction rollback on failure** (inject failure after stock movement inside GRN/return tx; verify zero partial `GoodsReceipt`, zero orphan `StockMovement`, unchanged `InventoryBalance` and PO status).
16. **Cross-tenant isolation & RBAC enforcement** (Shop B cannot access/link Shop A supplier, PO, GRN, invoice, payment, or ledger; `CASHIER` denied on cost/payment/approval routes; CSV formula-injection test on `/dues/export`).

### Frontend (`client/tests/purchases.test.tsx` — Vitest + RTL)

- Overview KPI rendering, empty/loading/error states.
- Supplier directory search/filter/sort + Add/Edit form validation (phone, GSTIN, opening balance).
- Create PO: supplier intra/inter-state badge, product line add/remove, server preview GST breakdown, draft vs confirm.
- GRN inspection: accepted/damaged/missing live validation, clear sellable-stock impact preview.
- Invoice entry & 3-way match badges (`3-Way Matched`, mismatch alert, variance approval).
- Payment form: manual UPI/Cash/Bank/Cheque, allocation total guard, balance summary update.
- Dues aging buckets + CSV export invocation.
- Returns form: partial/full toggle, damaged-at-dock vs shelf deduction, debit/credit note refs.
- Permission-aware controls + EN/HI language parity check.

---

## 14. Future ML & Module Compatibility

Designing clean structured snapshots in Phase 18 unlocks future modules with zero schema rewrites:

1. **Smart Andaza (Demand Forecasting & Auto-Restock):**
   - **Supplier lead time:** `grn.receivedDate - po.confirmedAt` per `(shopId, supplierId, productId)` gives empirical lead-time distributions for safety-stock & reorder-point predictions.
   - **Incoming stock visibility:** Confirmed/partially received PO remaining quantities (`orderedQtyMilli - receivedAcceptedQtyMilli`) prevent duplicate auto-reorder alerts.
   - **Fill-rate & reliability:** `(acceptedQtyMilli / orderedQtyMilli)` and `(damagedRejectedQtyMilli / receivedQtyMilli)` per supplier.
2. **Purchase Price Trends & Margin Tracking:**
   - Every `GoodsReceipt` / `PurchaseInvoice` line stores timestamped `unitCostMinor` + `gstPercent` + `supplierId` + `productId` → enables cost-inflation alerts, supplier price comparison, and true gross-margin analytics vs. Phase 17 `Sale.items[]`.
3. **Customers & Khata (Phase 19+):**
   - The append-only `SupplierLedgerEntry` pattern directly mirrors the future customer Khata ledger (opposite receivable sign convention), allowing shared UI ledger components and reconciliation patterns.
4. **GST Reporting (GSTR-2B / ITC Reconciliation):**
   - Snapshot `supplier.gstin`, `supplierInvoiceNo`, `invoiceDate`, `hsnCode`, `taxableMinor`, `cgstMinor`, `sgstMinor`, `igstMinor`, and `isItcEligibleHint` on posted `PurchaseInvoice` and `PurchaseReturn` docs.

---

## 15. Approved Business Decisions

| #   | Decision Topic                                         | Approved Decision                                                                                                                                                                                                                                |
| --- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **`Batch #` & `Mfg / Expiry` on GRN (`kharidari_5`)**  | Optional nullable metadata (`batchNo`, `mfgDate`, `expiryDate`) on GRN lines. Do **not** implement `ProductBatch`.                                                                                                                               |
| 2   | **Supplier Invoice PDF/Photo Uploads (`kharidari_6`)** | Deferred until object storage is configured. Never fake uploads or store binaries in MongoDB.                                                                                                                                                    |
| 3   | **Purchase Order Workflow & Direct GRN**               | Two-step `DRAFT → CONFIRMED` workflow. Direct GRN without PO is supported using `poId: null`.                                                                                                                                                    |
| 4   | **Excess Delivery Handling on GRN**                    | Rejected by default (`EXCESS_QTY_NOT_ALLOWED`). Explicit Manager/Owner override with reason required (`allowExcessOverride: true`, `excessOverrideReason`).                                                                                      |
| 5   | **Freight GST**                                        | Configurable GST percentage (`gstSlabSchema`), default `0%`.                                                                                                                                                                                     |
| 6   | **Document Counters**                                  | Dedicated `procurementCounters` collection (`PO`, `GRN`, `PINV`, `SPAY`, `PRET`).                                                                                                                                                                |
| 7   | **RBAC**                                               | `MANAGER` can approve variances and record payments. Invoice voiding and payment reversal are `SHOP_OWNER`-only. `CASHIER` has no Kharidari permissions initially.                                                                               |
| 8   | **Product Purchase Price Update on GRN**               | Optional per-GRN update checkbox (`updateProductPurchasePrice`), unchecked (`false`) by default. Historical purchase snapshots must never be modified.                                                                                           |
| 9   | **Aging Bucket Anchor Date**                           | Primary aging anchor is `dueDate` (with separate `invoiceAgeDays` metric based on `invoiceDate`). If `dueDate` is absent, derive using `invoiceDate` + configured payment terms (`creditPeriodDays` for `CREDIT`; `0` days for `COD`/`ADVANCE`). |
| 10  | **Supplier Phone Uniqueness**                          | Do **not** enforce strict uniqueness on `phone`. Multiple suppliers may share phone numbers; surface duplicate-contact warnings via non-unique `{ shopId: 1, phone: 1 }` index and `findDuplicateSupplierPhoneMatches(...)`.                     |

---

## 16. Recommended Implementation Milestones

Follow the exact vertical-slice discipline proven in Phase 17 (`17A` → `17E`):

| Milestone                                                       | Scope                                                                                                                                                                                                                                                                                                                                             | Verification Gate                                                                                                                                               |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **18A — Shared Contracts & Pure Math Helpers**                  | `packages/contracts/src/purchases.ts`, new error codes in `api.ts`, shared doc-number formatter (`PO`/`GRN`/`PINV`/`SPAY`/`PRET`), purchase GST/GRN/3-way-match/payment/ledger/return pure helpers (reusing `server/src/modules/pos/gst.ts`).                                                                                                     | Unit tests for GST, freight, discounts, GRN, payments, ledger, partial returns, 3-way match math, Zod validation; `typecheck`, `lint`, `format:check`, `build`. |
| **18B — Database Models, Indexes & RBAC**                       | `Supplier`, `PurchaseOrder`, `GoodsReceipt`, `PurchaseInvoice`, `SupplierPayment`, `PurchaseReturn`, append-only `SupplierLedgerEntry`, `ProcurementCounter`, and permission additions in `shop.ts` & `permissions.ts`. Zero edits to Phase 16 inventory models.                                                                                  | Model validation, unique/partial index, immutability-hook, and RBAC matrix tests.                                                                               |
| **18C — Backend APIs, Strict Transactions & Replica-Set Tests** | `server/src/modules/purchases/` (`services`, `controllers`, `routes`), mounted under `/api/v1/shops/:shopId`, reusing `runInStrictTransaction` + `applyStockMovementInSession`, `Idempotency-Key` + `requestHash`, CSV formula escaping.                                                                                                          | All 16 replica-set integration scenarios + full server regression suite green.                                                                                  |
| **18D — Frontend UI, Localization & RTL Tests**                 | `client/src/features/purchases/` (overview, supplier directory/form/ledger, PO list/form/detail, GRN, invoices & 3-way match, payments & allocation, dues aging + CSV export, returns/debit notes, history), `PurchasesSubNav`, `usePurchasesBasePath`, full `en.ts`/`hi.ts` parity, light/dark themes, responsive desktop/tablet/mobile layouts. | `client/tests/purchases.test.tsx`, key-parity check, `typecheck`, `lint`, `format:check`, `build`.                                                              |
| **18E — End-to-End Audit, Live `rs0` Smoke Test & Final Docs**  | Live API workflow on Docker `mongo:8.0` `rs0` (synthetic test data, cleaned up afterward), concurrency/security review, browser visual audit (if browser tool available), `npm audit`, update this doc with final implementation status & known limitations.                                                                                      | All checks green; **no commit/push until explicitly approved**.                                                                                                 |

---

## 17. Milestone 18A Implementation Details

Implemented **only** shared Zod 4 contracts, pure integer-paise/BigInt calculation helpers, and unit tests (zero Mongoose models, zero APIs, zero inventory service edits, zero frontend edits, zero RBAC wiring edits):

- **Error codes** added to [api.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/api.ts): `SUPPLIER_ARCHIVED`, `DUPLICATE_GSTIN`, `OPENING_BALANCE_IMMUTABLE`, `INVALID_PO_STATUS`, `PO_NOT_RECEIVABLE`, `GRN_QTY_MISMATCH`, `EXCESS_QTY_NOT_ALLOWED`, `DUPLICATE_SUPPLIER_INVOICE`, `INVOICE_GRN_SUPPLIER_MISMATCH`, `INVOICE_QTY_EXCEEDS_GRN`, `INVOICE_HAS_ALLOCATIONS`, `INVOICE_NOT_POSTED`, `ALLOCATION_SUM_EXCEEDED`, `SUPPLIER_MISMATCH`, `GRN_NOT_FINALIZED`.
- **Shared Zod 4 contracts** created in [purchases.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/purchases.ts) and re-exported from [index.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/index.ts):
  - Shared primitives (`requiredIdempotencyKeySchema`, `signedPaiseSchema`, `quantityMilliSchema`, `nonNegativeQuantityMilliSchema`, `positiveQuantityMilliSchema`, `isoDateOnlySchema`, `optionalIfscSchema`, `optionalBankAccountSchema`, `optionalNullableGstinSchema`).
  - Procurement counter schemas (`PO`, `GRN`, `PINV`, `SPAY`, `PRET`).
  - Supplier create/update (`openingBalanceMinor` immutable and excluded from update schema), snapshot, and DTO schemas.
  - Purchase order & PO line schemas (`DRAFT → CONFIRMED`, configurable freight GST defaulting to `0%`).
  - Goods receipt & GRN line schemas (`poId: null` direct GRN, optional nullable `batchNo`/`mfgDate`/`expiryDate`, `allowExcessOverride` requiring `excessOverrideReason`, `updateProductPurchasePrice` defaulting to `false`).
  - Purchase invoice, 3-way match, variance approval, and void schemas.
  - Supplier payment (`CASH`/`UPI`/`BANK_TRANSFER`/`CHEQUE`/`OTHER`, manual vs provider-verified, duplicate invoice & over-allocation guards, `ADVANCE` creation guard) and dues/aging response schemas.
  - Purchase return / debit note & supplier credit note attachment schemas (`RESTOCK_DEDUCT` vs `REJECTED_AT_DOCK`).
  - Immutable supplier ledger entry schemas enforcing payable-centric sign consistency (`CREDIT_PAYABLE >= 0`, `DEBIT_PAYABLE <= 0`).
- **Pure calculation helpers** created in [calculations.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/calculations.ts), reusing `roundDivHalfUp`, `computeLineGrossMinor`, `resolveDiscountMinor`, `allocateBillDiscountLargestRemainder`, and `getIndianFinancialYearCode` from [gst.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/gst.ts):
  - `formatProcurementDocNumber`, `normalizeExternalRef`, `isInterStatePurchase`
  - `calculateFreightTax`, `calculatePurchaseDocument` (integer paise/BigInt, inclusive & exclusive GST, intra-state odd-paisa CGST/SGST split to SGST, inter-state IGST, supplier-charged GST tracked even for `NON_GST` shops with informational `isItcEligibleHint`, opt-in round-off)
  - `computeGoodsReceiptLineQuantities`, `derivePurchaseOrderStatusFromReceipts`
  - `evaluateThreeWayMatch`
  - `allocateSupplierPayment`, `calculateSupplierOutstandingFromLedger`, `reconcileSupplierPayable`
  - `calculatePurchaseReturnLine`, `calculatePurchaseReturnDocument` (exact proportional reversal with final-unit 1-paisa remainder absorption)
- **Unit tests** added in [purchases-calculations.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/purchases-calculations.test.ts).

---

## 18. Milestone 18B Implementation Details

Implemented **only** the 8 Mongoose models, shop-scoped indexes, mutation/immutability guards, tenant-ownership & duplicate-phone-warning helpers, due-date aging helpers, RBAC permission registration, and replica-set tests (zero APIs, zero frontend, zero inventory service edits):

- **RBAC permissions** added to [shop.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/packages/contracts/src/shop.ts) and [permissions.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/rbac/permissions.ts):
  - `suppliers.manage`, `purchases.approve`, `purchases.receive`, `purchases.invoice.manage`, `purchases.payments.record`, `purchases.returns.create`, `purchases.ledger.read` → `SHOP_OWNER` & `MANAGER`.
  - `purchases.invoice.void`, `purchases.payments.reverse` → **`SHOP_OWNER` only**.
  - `CASHIER` → **none** of the Kharidari permissions.
- **8 Mongoose models** under `server/src/modules/purchases/`:
  1. [supplier.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/supplier.model.ts) (`suppliers`) — no mutable cached balance field; `openingBalanceMinor` immutable; partial unique `{ shopId, gstin }`; non-unique `{ shopId, phone }` for duplicate-contact warnings; hard-delete blocked.
  2. [purchaseOrder.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchaseOrder.model.ts) (`purchaseOrders`) — unique `{ shopId, poNumber }`, `{ shopId, idempotencyKey }`, supplier snapshot match check, hard-delete blocked.
  3. [goodsReceipt.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/goodsReceipt.model.ts) (`goodsReceipts`) — `poId: null` direct GRN support, optional nullable `batchNo`/`mfgDate`/`expiryDate` (no `ProductBatch`), `accepted + damaged === received`, excess override check, `updateProductPurchasePrice` defaults to `false`, strictly immutable after creation.
  4. [purchaseInvoice.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchaseInvoice.model.ts) (`purchaseInvoices`) — partial unique `{ shopId, supplierId, normalizedSupplierInvoiceNo }` (excluding `VOIDED`), `dueDate >= invoiceDate`, `outstandingMinor === grandTotalMinor - paidMinor - creditedMinor`, immutable financial snapshot guard on both `save` and query updates, hard-delete blocked.
  5. [supplierPayment.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/supplierPayment.model.ts) (`supplierPayments`) — unique `{ shopId, voucherNumber }`, `{ shopId, idempotencyKey }`, partial unique `{ shopId, paymentMethod, normalizedReferenceNo }`, allocation sum & advance balance checks, hard-delete blocked.
  6. [purchaseReturn.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchaseReturn.model.ts) (`purchaseReturns`) — unique `{ shopId, returnNumber }`, `{ shopId, idempotencyKey }`, `REJECTED_AT_DOCK` forbids `stockMovementId`, financial fields immutable while optional `supplierCreditNoteNo`/`supplierCreditNoteDate` remain attachable, hard-delete blocked.
  7. [supplierLedgerEntry.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/supplierLedgerEntry.model.ts) (`supplierLedgerEntries`) — strictly append-only (`save`, `update*`, `findOneAnd*`, `delete*` all blocked), enforces `CREDIT_PAYABLE >= 0` & `DEBIT_PAYABLE <= 0`, unique `{ shopId, sourceDocType, sourceDocId, entryType }`.
  8. [procurementCounter.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/procurementCounter.model.ts) (`procurementCounters`) — dedicated FY counter separate from POS `InvoiceCounter`.
- **Integrity & aging helpers:**
  - [integrity.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/integrity.ts) — `assertSameShopDocument`, `assertSupplierAndProductsOwnedByShop`, `findDuplicateSupplierPhoneMatches`.
  - [calculations.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/calculations.ts) — added `deriveInvoiceDueDate` and `calculateInvoiceAgingMetrics`.
- **Replica-set tests:** [purchases-models-rbac.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/purchases-models-rbac.test.ts).

---

## 19. Milestone 18C Implementation Details

Implemented **only** the Kharidari backend APIs, strict-transaction services, hardened immutability guards, and replica-set integration tests (zero frontend, zero payment gateways, no `ProductBatch`, no object storage, no ML):

### Hardened Immutability Guards (Closing Milestone 18B Gap)

- Added [immutability.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/immutability.ts) (`findImmutableFieldViolation`, `findBulkWriteViolation`) guarding:
  - Top-level keys and **dot-notation nested paths** (e.g., `items.0.unitCostMinor`, `items.$[].qtyMilli`)
  - All MongoDB update operators (`$set`, `$setOnInsert`, `$unset`, `$inc`, `$mul`, `$min`, `$max`, `$rename`, `$push`, `$pop`, `$pull`, `$pullAll`, `$addToSet`, `$bit`, `$currentDate`)
  - **Aggregation-pipeline updates** (`[{ $set: ... }]` with `updatePipeline: true`, `$addFields`, `$unset`, `$project`, `$replaceRoot`, `$replaceWith`)
  - `replaceOne`, `findOneAndReplace`, and Mongoose 9 `bulkWrite` hooks (`function (ops)`).
- Wired into `PurchaseInvoiceModel`, `PurchaseReturnModel`, `GoodsReceiptModel`, `SupplierLedgerEntryModel`, and `SupplierModel`.

### Service Boundaries & Strict Transactions

- [purchases.helpers.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases.helpers.ts) — ObjectId guards, IST date helper, canonical SHA-256 `hashRequestPayload`, CSV formula-injection `escapeCsvCell`, bank account masking, atomic `nextProcurementNumber` (`procurementCounters`), `computeSupplierBalancesMap` (pure aggregation from immutable ledger + unallocated advances), and DTO mappers.
- [purchases.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases.service.ts) — Suppliers (CRUD, archive, duplicate-phone warnings, immutable opening balance ledger entry), Purchase Orders (`DRAFT → CONFIRMED`, edit `DRAFT` only, cancel only with zero GRNs, short-close), Goods Receipts (PO-linked & direct `poId: null`, `received = accepted + damaged`, excess override guard, deadlock-sorted `applyStockMovementInSession` with `PURCHASE_RECEIPT` inside `runInStrictTransaction`, opt-in `updateProductPurchasePrice` defaulting to `false`, concurrent idempotency winner replay), Overview & History.
- [purchases-finance.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases-finance.service.ts) — Purchase Invoices & 3-Way Match (`MATCHED`/`DIRECT_BILL` auto-post with ledger credit, `MISMATCH_QTY`/`MISMATCH_PRICE` saved as `DRAFT_PENDING_REVIEW`, `approve-variance`, Owner-only `void` with `INVOICE_VOID_REVERSAL`), Supplier Payments (`CASH`/`UPI`/`BANK_TRANSFER`/`CHEQUE`/`OTHER`, strictly `verificationSource: 'MANUAL'`, duplicate ref protection, multi-invoice allocation, unallocated advances, Owner-only `reverse` reopening invoices + `PAYMENT_REVERSAL`), Supplier Ledger (ascending running balance returned newest-first), Dues & Aging (`dueDate` primary anchor, separate `invoiceAgeDays`, derived from payment terms when absent), formula-safe CSV export, and Purchase Returns (`RESTOCK_DEDUCT` via `SUPPLIER_RETURN` vs `REJECTED_AT_DOCK` zero stock move, proportional BigInt reversal, optional `supplierCreditNoteNo`/`supplierCreditNoteDate` attachment).

### Mounted Routes ([purchases.routes.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases.routes.ts) & [app.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/app.ts))

- `/api/v1/shops/:shopId/suppliers` — `GET /`, `POST /`, `GET /:supplierId`, `PATCH /:supplierId`, `POST /:supplierId/archive`, `GET /:supplierId/ledger`
- `/api/v1/shops/:shopId/purchases` — `GET /overview`, `GET /history`, `POST /orders/preview`, `GET /orders`, `POST /orders`, `GET /orders/:poId`, `PATCH /orders/:poId`, `POST /orders/:poId/confirm`, `POST /orders/:poId/cancel`, `POST /orders/:poId/close`, `GET /grn`, `POST /grn`, `GET /grn/:grnId`, `POST /invoices/preview`, `GET /invoices`, `POST /invoices`, `GET /invoices/:invoiceId`, `POST /invoices/:invoiceId/approve-variance`, `POST /invoices/:invoiceId/void` _(Owner-only)_, `GET /payments`, `POST /payments`, `GET /payments/:paymentId`, `POST /payments/:paymentId/allocate`, `POST /payments/:paymentId/reverse` _(Owner-only)_, `GET /dues`, `GET /dues/export`, `GET /returns`, `POST /returns`, `GET /returns/:returnId`, `PATCH /returns/:returnId/credit-note`.

### Integration Tests & Known Limitations

- Added [purchases.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/purchases.test.ts) covering 6 end-to-end replica-set suites (supplier CRUD/duplicate GSTIN/phone warnings/archive/cross-tenant/Cashier 403/CSV formula escaping; PO lifecycle + partial/full/direct GRN + excess override + opt-in price update + concurrent duplicate GRN; atomic transaction rollback on failure; nested dot-notation/pipeline/`replaceOne`/`findOneAndReplace`/`bulkWrite` immutability guards; 3-way match `MATCHED`/`MISMATCH_QTY`/void/re-entry/aging/concurrent payments/duplicate UTR/Owner-only void & reverse/returns `RESTOCK_DEDUCT` vs `REJECTED_AT_DOCK`/credit-note attach/ledger reconciliation; `MISMATCH_PRICE` variance approval + advance allocation + `IDEMPOTENCY_KEY_REUSED`).
- **Known Limitations (Intentional Scope Boundaries):**
  - Manual payment verification only (`verificationSource: 'MANUAL'`); no payout gateway integration.
  - GRN `batchNo`, `mfgDate`, and `expiryDate` are stored as nullable metadata only — no `ProductBatch` or FEFO batch-level inventory tracking.
  - Supplier invoice PDF/photo uploads deferred until object storage is configured.
  - Frontend Kharidari UI is not yet implemented (scheduled for Milestone 18D).

---

## 20. Milestone 18C.1 — Durable Advance-Payment Allocation Idempotency

**Defect identified & fixed:** Previously, `allocateAdvancePayment` checked live `unallocatedAdvanceMinor` inside a transaction but did not persist an allocation-event idempotency record. Retrying an identical `POST /payments/:paymentId/allocate` request while sufficient unallocated advance remained could apply the same allocation twice.

- **New append-only model:** [advanceAllocationEvent.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/advanceAllocationEvent.model.ts) (`advanceAllocationEvents`)
  - Unique shop-scoped, payment-scoped index: `{ shopId: 1, paymentId: 1, idempotencyKey: 1 }`
  - Query index: `{ shopId: 1, paymentId: 1, createdAt: -1 }`
  - Stores canonical `requestHash`, allocation line items, resulting totals, and immutable `responseSnapshot` (`SupplierPaymentDto`).
  - Enforces strict append-only immutability (`save`, `update*`, `findOneAnd*`, `replace*`, `delete*`, `bulkWrite`).
- **Transactional service update:** [purchases-finance.service.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases-finance.service.ts) (`allocateAdvancePayment`) and [purchases.controller.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/purchases/purchases.controller.ts) (`allocateAdvancePaymentHandler`)
  - Checks/inserts `AdvanceAllocationEventModel` inside the same `runInStrictTransaction` as invoice & payment updates.
  - Identical `Idempotency-Key` + identical payload replays the exact original `responseSnapshot` with HTTP `200` and `Idempotent-Replayed: true`.
  - Identical `Idempotency-Key` + different payload returns `409 IDEMPOTENCY_KEY_REUSED`.
  - Concurrent identical requests catch `E11000` and replay the winning event without double-allocating.
  - Creates **zero** extra `SupplierLedgerEntry` rows (payable debit already occurred when the advance payment was recorded), preserving exact reconciliation (`SUM(ledger) === SUM(openInvoices) - unallocatedAdvance`).
- **Replica-set integration test suite:** Added `Milestone 18C.1 — Durable Advance Allocation Idempotency` to [purchases.test.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/tests/purchases.test.ts) covering concurrent duplicates, identical retry, changed-payload retry, insufficient advance balance, atomic rollback on event write failure, append-only immutability, and ledger reconciliation.

---

## 21. Milestone 18D Implementation Details (Frontend UI, EN/HI & RTL Tests)

Implemented the complete Kharidari frontend against the actual Phase 18C/18C.1 backend APIs and shared Zod contracts (zero mock production data, zero backend redesign):

### Feature Architecture (`client/src/features/purchases/`)

- **API Client:** [purchasesApi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/api/purchasesApi.ts) — typed wrappers validated with `@dukaaniq/contracts` Zod schemas, `Idempotency-Key` header forwarding, `Idempotent-Replayed` response detection, and CSV text export via `apiRequestText`.
- **Utilities & Hooks:**
  - [purchasesUtils.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/utils/purchasesUtils.ts) — `useStableIdempotencyKey` (retains one key per logical mutation across retries/timeouts, rotating only after confirmed success), string-based `parseRupeesToPaise` (zero float multiplication), `todayIstIsoDate`, and `describePurchaseError` (handles `401`, `403`, `503 TRANSACTIONS_REQUIRED`, and network timeout reconciliation warnings).
  - [usePurchasesBasePath.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/hooks/usePurchasesBasePath.ts) — keeps links inside `/app/:shopId/purchases` or `/staff/:shopId/purchases`.
- **Shared Components:**
  - [PurchasesSubNav.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/components/PurchasesSubNav.tsx) — horizontally scrollable pill bar (`overflow-x-auto`) preventing tab clipping on desktop, tablet, and mobile.
  - [PurchasesAccessGuard.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/components/PurchasesAccessGuard.tsx) — blocks unauthorized roles (e.g., `CASHIER` hitting a direct URL) while treating backend `403` as authoritative.

### Implemented Screens & Routes (Mounted under `/app/:shopId` and `/staff/:shopId` in [router.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/app/router.tsx))

| Screen                                             | Route                                    | Component                                                                                                                                 |
| -------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Purchase Overview                                  | `purchases`                              | [PurchaseOverviewPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseOverviewPage.tsx)       |
| Supplier Directory + Add/Edit/Archive              | `purchases/suppliers`                    | [SuppliersPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/SuppliersPage.tsx)                     |
| Supplier Ledger & Dues                             | `purchases/suppliers/:supplierId/ledger` | [SupplierLedgerPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/SupplierLedgerPage.tsx)           |
| Purchase Orders List                               | `purchases/orders`                       | [PurchaseOrdersListPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseOrdersListPage.tsx)   |
| Create Purchase Order                              | `purchases/orders/new`                   | [PurchaseOrderFormPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseOrderFormPage.tsx)     |
| Purchase Order Details                             | `purchases/orders/:poId`                 | [PurchaseOrderDetailPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseOrderDetailPage.tsx) |
| Goods Receipt / Stock Inward (GRN)                 | `purchases/grn/new`                      | [GoodsReceiptPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/GoodsReceiptPage.tsx)               |
| Purchase Invoices & 3-Way Match                    | `purchases/invoices/new`                 | [PurchaseInvoicesPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseInvoicesPage.tsx)       |
| Supplier Payments, Advance Allocation & Dues Aging | `purchases/payments`                     | [SupplierPaymentsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/SupplierPaymentsPage.tsx)       |
| Purchase Returns & Credit Notes                    | `purchases/returns`                      | [PurchaseReturnsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseReturnsPage.tsx)         |
| Purchase History & CSV Export                      | `purchases/history`                      | [PurchaseHistoryPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseHistoryPage.tsx)         |

### Localization, RBAC & Known Limitations

- **EN/HI Localization:** Expanded `purchases` namespace in [en.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/en.ts) and [hi.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/i18n/locales/hi.ts) with 100% key parity (verified by RTL unit test), natural Indian Hindi terminology, INR/Indian grouping, and `DD/MM/YYYY` IST formatting. Renamed legacy top-level `grn`/`history` strings to `grnLabel`/`historyLabel` to avoid collision with nested `grn`/`history` sections.
- **Permission Visibility:** `SHOP_OWNER` sees Void Invoice & Reverse Payment; `MANAGER` sees operational actions (suppliers, PO, GRN, invoices, variance approval, payments, advances, returns, ledger) without Void/Reverse; `CASHIER` receives an access-restricted state on direct URL navigation.
- **RTL Tests:** [purchases.test.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/tests/purchases.test.tsx) covers EN/HI parity, paise parser, overview populated/empty/error states, scrollable sub-nav, Hindi rendering, Cashier `403` guard, supplier duplicate-phone warning, ledger balances, PO confirm, GRN default-off price update checkbox, Owner-only void/reverse visibility, manual payment disclaimer, and `RESTOCK_DEDUCT` vs `REJECTED_AT_DOCK` alerts.
- **Known Limitations:**
  - Browser visual audit against a live running server/MongoDB (light/dark themes, long Hindi wrapping, desktop/tablet/mobile screenshots) has **not** yet been performed in this milestone (scheduled for Milestone 18E).
  - Draft PO editing (`purchases/orders/:poId/edit`) and multi-line invoice/return entry forms are kept single-screen/streamlined in 18D; editing an existing draft PO is already supported by the backend API.
  - Invoice PDF/photo upload remains deferred until object storage is configured.
  - Manual payments only (`NOT gateway-verified`); GRN batch/mfg/expiry are metadata only (no `ProductBatch`).

---

## 22. Milestone 18E — End-to-End Audit, Live `rs0` Smoke Test & Final Readiness

### Pre-Audit Workflow-to-Screen-to-API Matrix

All 10 Kharidari Stitch references plus Supplier Ledger and Payments/Dues map cleanly across:

- **Suppliers:** `purchases/suppliers` → `/suppliers` (`suppliers.manage`/`purchases.read`)
- **Supplier Ledger:** `purchases/suppliers/:supplierId/ledger` → `/suppliers/:id/ledger` (`purchases.ledger.read`)
- **Purchase Orders:** `purchases/orders`, `purchases/orders/new`, `purchases/orders/:poId` → `/purchases/orders*` (`purchases.manage`/`purchases.approve`)
- **Goods Receipts:** `purchases/grn/new` → `/purchases/grn` (`purchases.receive`)
- **Purchase Invoices & 3-Way Match:** `purchases/invoices/new` → `/purchases/invoices*` (`purchases.invoice.manage`/`purchases.approve`/`purchases.invoice.void` Owner-only)
- **Payments, Advance Allocation & Dues Aging:** `purchases/payments` → `/purchases/payments*`, `/purchases/dues`, `/purchases/dues/export` (`purchases.payments.record`/`purchases.payments.reverse` Owner-only/`purchases.ledger.read`)
- **Purchase Returns:** `purchases/returns` → `/purchases/returns*` (`purchases.returns.create`)
- **Purchase History:** `purchases/history` → `/purchases/history` (`purchases.read`)

### Live Backend Integration Smoke Test (Docker `mongo:8.0` `rs0`)

Executed isolated synthetic end-to-end journey against `http://127.0.0.1:4000` (`database.status = "connected"`):

- **Result: 29/29 checks passed** (Flows A–G: supplier CRUD/invalid GSTIN `400`/duplicate-phone warning/archive/cross-shop `404`; PO `DRAFT → CONFIRMED`/double-confirm `409`; concurrent duplicate PO GRN replay/damaged exclusion/excess reject `400`/direct GRN `poId: null`/opt-in purchase price update; `MISMATCH_PRICE` `DRAFT_PENDING_REVIEW`/duplicate supplier invoice `409`/variance approval posting; manual advance payment/concurrent duplicate advance allocation applied strictly once/changed-payload `409`; `RESTOCK_DEDUCT` vs `REJECTED_AT_DOCK` return stock math; immutable ledger reconciliation `-33850 === 110250 - 100000 - 44100`; live CSV formula-injection escaping `'=SUM(1`).
- **Cleanup:** Deleted strictly the 2 synthetic smoke-test shops, 2 synthetic users, and associated documents across 18 collections; zero genuine user data modified.

### Security Audit & Bugs Fixed During 18E

- **`npm audit`:** **`0 vulnerabilities`**.
- **Bug 1 fixed ([PurchaseInvoicesPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseInvoicesPage.tsx)):** `voidPurchaseInvoice` previously generated two separate UUIDs per submit (`body` vs `Idempotency-Key` header) and a new key on retry. Replaced with `useStableIdempotencyKey('void')`, rotating only on confirmed success.
- **Bug 2 fixed ([SupplierPaymentsPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/SupplierPaymentsPage.tsx)):** `reverseSupplierPayment` previously generated two separate UUIDs per submit. Replaced with `useStableIdempotencyKey('rev')`, rotating only on confirmed success.
- **Bug 3 fixed ([PurchaseInvoicesPage.tsx](file:///Users/gauravgupta/Desktop/DukaanIQ/client/src/features/purchases/pages/PurchaseInvoicesPage.tsx)):** Invoice entry previously hardcoded `grnLineIndex: 0` when linking a GRN; updated to match `selectedGrn.items` by `productId`.

### Browser Visual Audit Status (Honest Limitation)

- **Unavailable in this environment:** The `browser` verifier subagent attempted to connect via `chrome_devtools` MCP (`list_pages`) to `http://localhost:5173/welcome` and failed with `ENOENT: no such file or directory, open '/Users/gauravgupta/Library/Application Support/Google/Chrome/DevToolsActivePort'`.
- **Visual verification is NOT claimed.** Automated jsdom/RTL tests passed (`22/22`), including Hindi rendering and scrollable sub-nav class checks, but manual Chrome inspection across desktop/tablet/mobile viewports, light/dark themes, and long Hindi label wrapping should be performed before production release.

### Final Readiness Assessment

- **Ready for Phase 18 commit review** once approved: backend, contracts, strict transactions, immutability guards, durable advance-allocation idempotency, RBAC, frontend screens, EN/HI translations, live `rs0` smoke test (`29/29`), client tests (`22/22`), server tests (`82/82`), `format`/`format:check`/`typecheck`/`lint`/`build`, and `npm audit` (`0 vulnerabilities`) are all green.
- **Unrelated workspace file note:** `C_Program Code List .pdf` in the repo root is pre-existing/untracked and must NOT be staged in the Phase 18 commit.
- **Remaining intentional scope limits:** manual payment entry only (no gateway), nullable GRN batch/expiry metadata only (no `ProductBatch`), invoice PDF/photo uploads deferred (no object storage), no ML/Smart Andaza, and live browser visual inspection pending local Chrome remote debugging.

---

_End of Phase 18 Architecture & Planning Document._
