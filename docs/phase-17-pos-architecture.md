# Phase 17: Fatafat Bill — POS Billing & Sales Management Architecture

> **Status:** **Phase 17 COMPLETE (Milestones 17A–17E verified); ready for review and Git commit.**
> **Base commit:** `da3aaed` (`main`, Phase 16 pushed to `origin/main`).
> **Scope guard:** No payment gateway, Customers & Khata, ML, or `design_reference/` changes were made. Nothing has been staged, committed, or pushed.

---

## 1. Stitch Design Reference Inventory

All 6 POS-related directories inside `design_reference/` were inspected (both `code.html` and `screen.png`).

| #   | Exact Source Directory                         | HTML / Screenshot          | Actual Title (from `<title>`)                 | Key Visual Elements & Embedded Modals                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | HI in Export |
| --- | ---------------------------------------------- | -------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------: |
| 1   | `fatafat_bill_1._main_pos_billing_workspace`   | `code.html` / `screen.png` | Fatafat Bill — Main POS Billing Workspace     | 2-column counter layout (~65% catalogue / ~35% bill); search + barcode scan button; category pills; fast-moving row; 3-col product cards with stock badge & GST slab; bill header (`Hold`, `Held (n)`, `Clear`); customer selector; cart qty `−/+` & per-line `Disc ₹`; bill discount (`₹`/`%`); GST mode toggle; payable summary; **embedded modals:** `#payment-modal` (`#pay-panel-cash`, `#pay-panel-upi`, `#pay-panel-card`, `#pay-panel-udhaar`, `#pay-panel-split`), `#scanner-modal`, `#customer-modal`, `#clear-cart-modal`, `#held-bills-modal` |     Yes      |
| 2   | `fatafat_bill_2._bill_success_gst_invoice`     | `code.html` / `screen.png` | Fatafat Bill — Bill Success & GST Invoice     | Success banner (Invoice #, payment mode/ref, `Create New Bill`); action bar (`Print Bill / Thermal Preview`, `Share via WhatsApp`, `View All Transactions`); **TAX INVOICE** card (shop GSTIN/address/phone, invoice #, IST timestamp, cashier, Billed To, itemized table w/ HSN, GST summary by slab, Total Paid)                                                                                                                                                                                                                                        |     Yes      |
| 3   | `fatafat_bill_3._printable_receipt_preview`    | `code.html` / `screen.png` | Fatafat Bill — Printable Receipt Preview      | Paper format toggle (`58mm Thermal`, `80mm Thermal`, `A4 Tax Invoice`); `Back to Bill`, `Send to Printer`; centered thermal layout with monochrome DukaanIQ mark, itemized `QTY × RATE = AMT`, discount, CGST/SGST split, grand total, payment ref, return policy footer                                                                                                                                                                                                                                                                                  |      —       |
| 4   | `fatafat_bill_4._recent_transactions_invoices` | `code.html` / `screen.png` | Fatafat Bill — Recent Transactions & Invoices | Filters (search invoice/customer, payment method, payment status, cashier); table (Invoice # & time, Customer, Cashier, Method, Payment Status, Invoice Status, Amount, Actions: `View`, `Print`, `Share`, `Return`)                                                                                                                                                                                                                                                                                                                                      |     Yes      |
| 5   | `fatafat_bill_5._returns_refunds`              | `code.html` / `screen.png` | Fatafat Bill — Returns & Refunds              | 3-step layout: Step 1 lookup invoice; Step 2 selectable lines (`Eligible for Restock` vs `Not Restockable`), return qty input, `Select Full Return` / `Reset Qty`, Return Reason, Inventory Condition; Step 3 refund summary (`Returned Qty`, `Value`, `GST Reversal`, `Total Refund`, `Refund Method`, Stock Impact warning, `Confirm Return & Issue Refund`)                                                                                                                                                                                            |      —       |
| 6   | `fatafat_bill_6._payment_sales_history`        | `code.html` / `screen.png` | Fatafat Bill — Payment & Sales History        | 7 KPI cards (`Total Sales`, `Cash`, `UPI`, `Card / Bank`, `Udhaar`, `Refunds`, `Pending`); `Payment Transaction Ledger` table (`Payment Ref`, `Invoice #`, `Customer`, `Mode`, `Status`, `Amount`); `Export Ledger (CSV)`                                                                                                                                                                                                                                                                                                                                 |      —       |

### Design Audit Notes (Must Fix During Implementation)

1. **Strip mockup controls:** Remove the `Simulate: Amul Milk | Out of Stock | Not Found` bar from `fatafat_bill_1`.
2. **Provisional bill number:** `fatafat_bill_1` shows `#INV-2026-0418` in the live cart. In production, show a provisional label (e.g., `Draft Bill • Counter 1`). The official sequential invoice number must be generated **atomically on the server** only upon checkout commit.
3. **Sub-nav pill discrepancy:** `fatafat_bill_1`–`6` show `Sales History` and `Payment History` as separate pills (while `fatafat_bill_6` combines them). Standardize `PosSubNav` to: `New Bill`, `Held Bills`, `Sales & Invoices`, `Returns & Refunds`, `Payment History`.
4. **Stitch mockup GST arithmetic typo:** In `fatafat_bill_1`, `Subtotal = ₹434.00`, `Discounts = -₹15.00`, `Payable = ₹419.00`, and Surf Excel (`₹130.00` incl. 18% GST) correctly gives `GST = ₹19.83` (`CGST ₹9.91 + SGST ₹9.92`, `Taxable = ₹110.17`). However, the summary displays `Taxable Value = ₹399.17` instead of `₹409.17` (`₹299.00 + ₹110.17`)—it double-subtracted ₹10 of discount. Our server-side calculation engine is strictly authoritative.
5. **Missing `hsnCode` on Phase 16 Product model:** `fatafat_bill_2` displays HSN codes per line item. `ProductModel` currently has no `hsnCode` field (tracked in Section 16 Open Decisions).
6. **Hindi localization:** 3 of the 6 exports omit Devanagari body text (`fatafat_bill_3`, `5`, `6`). Add a complete `pos` namespace in both `en.ts` and `hi.ts` with 100% key parity.
7. **Missing dedicated mobile exports:** All 6 exports are desktop-width; build responsive mobile/tablet layouts (product grid collapses to 2-col/1-col, cart switches to a sticky bottom bar + slide-over drawer `< lg`).

---

## 2. Screen-to-Route Mapping

Supports both Owner (`/app/:shopId/*`) and Staff (`/staff/:shopId/*`) shells via a panel-aware `usePosBasePath()` helper (matching Phase 16's `useInventoryBasePath()`).

| Stitch Reference                               | Proposed Route (Owner / Staff)                                                                           | Components & Modals                                                                                                                                                                                                                                                                                 | States Required                                                                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fatafat_bill_1._main_pos_billing_workspace`   | `/app/:shopId/pos` & `/staff/:shopId/pos`                                                                | `PosWorkspacePage`, `PosSubNav`, `ProductSearchBar`, `CategoryFilterPills`, `FastMovingStrip`, `ProductTileGrid`, `BillCartPanel`, `DiscountControl`, `PaymentModal`, `HeldBillsModal`, `BarcodeScannerModal` (future camera hook; USB wedge scanner works via Enter immediately), `ClearCartModal` | Loading skeletons, empty catalogue, out-of-stock tile disabled, barcode-not-found toast, insufficient-stock conflict banner, payment pending/failed/success states |
| `fatafat_bill_1` (Held Bills view)             | `/app/:shopId/held-bills` & `/staff/:shopId/held-bills` (plus quick modal from POS)                      | `HeldBillsPage`, resume/discard confirmation modal                                                                                                                                                                                                                                                  | Empty held bills, expired/stale price warning on resume, discarded toast                                                                                           |
| `fatafat_bill_2._bill_success_gst_invoice`     | `/app/:shopId/sales/:saleId` & `/staff/:shopId/sales/:saleId` (with `?new=1` showing the success banner) | `SaleDetailInvoicePage`, `TaxInvoiceCard`, WhatsApp text-share launcher (`wa.me` link — no fake send claim)                                                                                                                                                                                         | Loading, 404/cross-tenant denied, paid/partial/manual-UPI-unverified badge, cancelled/returned badge                                                               |
| `fatafat_bill_3._printable_receipt_preview`    | `/app/:shopId/sales/:saleId/receipt` & `/staff/:shopId/sales/:saleId/receipt`                            | `ReceiptPreviewPage`, `ThermalReceipt58`, `ThermalReceipt80`, `A4TaxInvoice` (`@media print` CSS)                                                                                                                                                                                                   | Loading, print-format toggle, non-GST bill format vs regular GST tax invoice format                                                                                |
| `fatafat_bill_4._recent_transactions_invoices` | `/app/:shopId/sales` & `/staff/:shopId/sales`                                                            | `SalesListPage`, `DataTable`, filters (search, method, status, cashier, date range), pagination                                                                                                                                                                                                     | Loading, empty sales, error retry, cashier-scoped vs shop-wide view                                                                                                |
| `fatafat_bill_5._returns_refunds`              | `/app/:shopId/returns` & `/staff/:shopId/returns` (accepts `?saleId=...`)                                | `ReturnsRefundsPage`, invoice lookup, item return table, stock-condition selector, refund confirmation modal                                                                                                                                                                                        | Invoice not found, already fully returned, qty-exceeds-returnable error, damaged-vs-restock warning                                                                |
| `fatafat_bill_6._payment_sales_history`        | `/app/:shopId/sales/payments` (Owner / Manager; gated by `reports.read` or `pos.sales.read`)             | `PaymentHistoryPage`, 7 KPI `StatCard`s, ledger `DataTable`, CSV export                                                                                                                                                                                                                             | Loading, empty ledger, date range filter, error retry                                                                                                              |

> **Route alias note:** All routes work cleanly under both `/app/:shopId` and `/staff/:shopId`, strictly keeping links inside the active shell. Counter shortcuts (`F2` focus search, `F4` hold bill, `F8` proceed to payment, `Esc` close modal) avoid conflicting with browser defaults.

---

## 3. Retail POS Business Workflows

### 3.1 Standard Checkout Lifecycle

```mermaid
flowchart TD
    A["Open POS (/pos)"] --> B["Search or scan barcode (Enter)"]
    B --> C["Add item to cart (check live stock)"]
    C --> D["Update qty / remove line"]
    D --> E["Optional: Apply line or bill discount"]
    E --> F["Select customer (optional; walk-in default)"]
    F --> G["Review live preview (server recalculates on checkout)"]
    G --> H["Open Payment Modal (Cash / UPI / Card / Split)"]
    H --> I["Confirm Checkout with Idempotency-Key"]
    I --> J{"Server ACID Transaction (rs0)"}
    J -->|"Commit OK"| K["Sale + Payment + Invoice + InventoryBalance + StockMovement (SALE)"]
    J -->|"Conflict / Stock / Price Error"| L["Rollback all DB changes; show actionable error"]
    K --> M["Display Success & Tax Invoice (/sales/:saleId?new=1)"]
    M --> N["Print 58mm/80mm/A4 or Share"]
```

### 3.2 Complete Workflow Matrix

| Workflow                               | Preconditions                                                                         | Business Rules                                                                                                                                                                                                                                                                                                                             | Database Changes                                                                                                                                                                                                                                                                                         | Failure Handling                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Hold Bill**                          | Non-empty cart, `pos.bill.hold`                                                       | Cart snapshot saved without reserving stock or issuing invoice #. Optional label/note. Max 20 active held bills per shop (configurable).                                                                                                                                                                                                   | Insert `heldBills` (`status: 'ACTIVE'`). **Zero** stock deduction.                                                                                                                                                                                                                                       | Validation error if empty or limit exceeded.                                                                                 |
| **Resume Held Bill**                   | `ACTIVE` held bill in same shop                                                       | Reloads items into cart & marks held bill `RESUMED` (or restores after confirmation if current cart non-empty). Re-fetches live product price, GST, status, and stock! Flags changed prices or out-of-stock items.                                                                                                                         | Update `heldBills.status = 'RESUMED'` (or delete on discard).                                                                                                                                                                                                                                            | Warn if product archived/inactive/price changed since hold.                                                                  |
| **Cancel / Clear Draft Bill**          | Uncommitted cart or held bill                                                         | Discarding cart requires confirmation modal. Cancelling a held bill sets `status: 'CANCELLED'` (requires `pos.bill.cancel` if created by another user).                                                                                                                                                                                    | None for draft cart; `heldBills.status = 'CANCELLED'`.                                                                                                                                                                                                                                                   | No inventory or invoice impact.                                                                                              |
| **Insufficient Inventory**             | Cart qty > `InventoryBalance.quantityMilli`                                           | Checked client-side for UX **and** authoritatively inside the checkout transaction (`resultingBalanceMilli < 0` blocked).                                                                                                                                                                                                                  | Transaction aborts cleanly.                                                                                                                                                                                                                                                                              | HTTP `409 INSUFFICIENT_STOCK` returning offending product IDs & live available qty; cart stays intact for cashier to adjust. |
| **Product Became Inactive / Archived** | Product toggled inactive or archived before checkout                                  | Checkout transaction verifies `isActive: true && isArchived: false`.                                                                                                                                                                                                                                                                       | Transaction aborts cleanly.                                                                                                                                                                                                                                                                              | HTTP `409 PRODUCT_UNAVAILABLE`; cashier prompted to remove item.                                                             |
| **Price Changed During Checkout**      | Client `expectedUnitPriceMinor` != server `product.sellingPriceMinor`                 | Never trust client price. Server always charges DB price and rejects mismatch if `strictPriceCheck: true` (default) so cashier confirms new price with customer.                                                                                                                                                                           | Transaction aborts cleanly.                                                                                                                                                                                                                                                                              | HTTP `409 PRICE_CHANGED` with `{ productId, expectedMinor, currentMinor }`; UI updates cart and asks cashier to re-confirm.  |
| **Failed Payment**                     | Provider rejects capture or cashier cancels                                           | For cash/manual entry, no DB commit happens. For future gateway-backed payments, `Payment` stays `FAILED`; `Sale` is not finalized and stock is not deducted.                                                                                                                                                                              | Optional `payments` log (`FAILED`); no `SALE` movement.                                                                                                                                                                                                                                                  | Cart preserved so customer can retry or switch method.                                                                       |
| **Split Payment**                      | Sum of tender parts === `grandTotalMinor` (or partial if Credit/Udhaar enabled later) | Each tender part creates its own `Payment` document linked to `saleId`. Overpayment is rejected (except cash tendered > cash allocation, recorded as `cashTenderedMinor` + `changeDueMinor`).                                                                                                                                              | Multiple `payments` rows summing strictly to `grandTotalMinor`.                                                                                                                                                                                                                                          | HTTP `400 PAYMENT_MISMATCH` if sum != payable.                                                                               |
| **Duplicate Checkout Request**         | Same `shopId` + `idempotencyKey`                                                      | Returns existing committed `Sale` + `Invoice` + `Payments` (`200`, `Idempotent-Replayed: true`). Zero duplicate stock deductions.                                                                                                                                                                                                          | Read-only replay on match; `409 IDEMPOTENCY_KEY_REUSED` if cart hash differs.                                                                                                                                                                                                                            | Safe on double-click, browser retry, or dropped response.                                                                    |
| **Return (Full / Partial)**            | `COMPLETED` or `PARTIALLY_RETURNED` sale, `pos.returns.create`                        | Cannot return more than `soldQtyMilli - alreadyReturnedQtyMilli` per line. Original `Sale` is **never** edited to hide history; only status rolls to `PARTIALLY_RETURNED` / `RETURNED` and `returnedQtyMilli` accumulates atomically.                                                                                                      | Insert `returns` + `refunds`; update `sales` return counters/status; if `restockable`, increment `InventoryBalance` + append `StockMovement` (`CUSTOMER_RETURN`). If `damaged`, do **not** increment sellable stock (optionally log `DAMAGE_EXPIRY` write-off note only — never inflate sellable stock). | Transaction aborts on over-return (`409 RETURN_QTY_EXCEEDED`).                                                               |
| **Refund**                             | Return record approved, `pos.refunds.process`                                         | Supports `CASH`, `UPI_MANUAL`, `CARD_MANUAL` (provider refund hook deferred). Total refunded across all refunds for a sale cannot exceed `sale.grandTotalMinor`.                                                                                                                                                                           | Insert `refunds` (`idempotencyKey` unique); update `payments.refundedAmountMinor` & status (`PARTIALLY_REFUNDED` / `REFUNDED`).                                                                                                                                                                          | Duplicate refund blocked via idempotency key; overpayment blocked (`409 REFUND_EXCEEDS_PAID`).                               |
| **Cancelled / Voided Sale**            | Same-day owner/manager void (`pos.bill.cancel`)                                       | Preferred retail accounting: cancel only **before** settlement or process as a full **Return + Refund** after settlement. If voided, status becomes `VOIDED`, invoice marked `CANCELLED` (never deleted, preserves FY sequence gap-free audit trail), and sellable stock is restored via `CUSTOMER_RETURN` with `reasonCode: 'SALE_VOID'`. | Update `sales.status = 'VOIDED'`, `invoices.status = 'CANCELLED'`; append reversal `StockMovement`.                                                                                                                                                                                                      | Restricted to `SHOP_OWNER` / `MANAGER` with mandatory reason.                                                                |

---

## 4. Checkout Sequence Diagram

```mermaid
sequenceDiagram
    actor Cashier
    participant UI as POS Client (React)
    participant API as Express POS Route
    participant Auth as Auth + Membership + RBAC
    participant DB as MongoDB 8.0 (rs0 ACID Txn)

    Cashier->>UI: Click Confirm Payment (key = UUID)
    UI->>API: POST /api/v1/shops/:shopId/pos/checkout (Idempotency-Key + cart + expectedPrices + tenders)
    API->>Auth: authenticate -> requireShopMembership -> authorize('pos.sell')
    Auth-->>API: req.auth + req.tenant verified
    API->>API: Validate Zod schema (no client totals/GST/invoiceNo trusted)
    API->>DB: startSession().withTransaction(...)
    DB->>DB: Check existing Sale by { shopId, idempotencyKey }
    alt Replay found with matching requestHash
        DB-->>API: Return existing Sale + Invoice + Payments
        API-->>UI: 200 OK (Idempotent-Replayed: true)
    else New Checkout
        DB->>DB: Load Shop (taxConfig, state, gstin)
        DB->>DB: Load all Products & Units in shop (verify isActive && !isArchived)
        API->>API: Verify expectedUnitPriceMinor == product.sellingPriceMinor
        API->>API: Check discount permission (if discount > 0)
        API->>API: Recalculate line discounts, bill discount allocation, GST & round-off (integer paise)
        API->>API: Verify sum(tenders) == grandTotalMinor
        DB->>DB: Atomic $inc InvoiceCounter for (shopId, financialYear)
        DB->>DB: Insert Sale (immutable line snapshots)
        DB->>DB: Insert Payment(s) (status: RECORDED / VERIFIED_CASH / PENDING_MANUAL_REF)
        loop For each line item (sorted by productId for deadlock avoidance)
            DB->>DB: Decrement InventoryBalance (min: 0 check)
            DB->>DB: Append StockMovement (SALE, idempotencyKey = checkoutKey:lineIdx)
        end
        DB->>DB: Insert Invoice (server invoiceNumber + tax summary snapshot)
        DB-->>API: Commit Transaction
        API-->>UI: 201 Created { sale, invoice, payments }
        UI-->>Cashier: Navigate to /sales/:saleId?new=1
    end
```

---

## 5. Payment Architecture & State Machine

### 5.1 Supported Payment Methods (Phase 17)

- `CASH` — Immediate physical tender; records `cashTenderedMinor` & `changeDueMinor`.
- `UPI` — **Manual reference entry only in Phase 17** (`verificationSource: 'MANUAL_ENTRY'`, optional/required UTR ref). **Never** falsely labeled as gateway-verified!
- `CARD` — **Manual POS terminal reference** (`verificationSource: 'MANUAL_ENTRY'`, approval code/last 4 digits optional).
- `SPLIT` — Bill header mode when 2+ `Payment` rows (e.g., `CASH + UPI`) combine to equal `grandTotalMinor`.
- `CREDIT` (`UDHAAR`) — **Architecture reserved, disabled in Phase 17** until Customers & Khata module exists (do not fabricate fake customer credit balances).

### 5.2 Payment State Machine

```mermaid
stateDiagram-v2
    [*] --> INITIATED
    INITIATED --> PENDING : Gateway intent created OR manual ref awaiting confirmation
    INITIATED --> SUCCEEDED : Cash tendered & confirmed
    INITIATED --> FAILED : Validation / tender failure
    INITIATED --> CANCELLED : Cashier aborted
    PENDING --> SUCCEEDED : Provider webhook verified (future)
    PENDING --> RECORDED_MANUAL : Cashier recorded manual UPI/Card ref (UNVERIFIED by gateway)
    PENDING --> FAILED : Gateway declined / timeout
    PENDING --> CANCELLED : Expired / cancelled
    SUCCEEDED --> PARTIALLY_REFUNDED : Partial refund issued
    SUCCEEDED --> REFUNDED : Full refund issued
    RECORDED_MANUAL --> PARTIALLY_REFUNDED : Partial refund issued
    RECORDED_MANUAL --> REFUNDED : Full refund issued
    PARTIALLY_REFUNDED --> REFUNDED : Remaining amount refunded
```

### 5.3 Honest UPI Verification Boundary

- **Manual UPI Entry (`RECORDED_MANUAL`, `verificationSource: 'MANUAL_ENTRY'`):** Cashier visually checks soundbox/app and enters UTR reference (validated as 12-digit alphanumeric ref when provided). Badge in UI reads **"Paid (Manual Ref)"** / **"मैनुअल रेफ़रेंस"**, never "Gateway Verified".
- **Provider-Verified UPI (Future — e.g., Razorpay/PhonePe):** Abstracted behind a `PaymentProvider` interface (`createIntent`, `verifyWebhookSignature`, `fetchStatus`, `initiateRefund`). External HTTP calls **always** run _outside_ the MongoDB transaction; only verified webhook/status commits finalize a gateway-backed `Payment`.

### 5.4 Split Payment Rules

- `sum(part.amountMinor) === sale.grandTotalMinor` (strict equality in integer paise).
- Each split part has `amountMinor > 0`, max 4 parts per checkout.
- Overpayment across non-cash tenders is rejected (`400 OVERPAYMENT_NOT_ALLOWED`).
- Only a `CASH` part may carry `tenderedMinor > amountMinor`, returning `changeDueMinor = tenderedMinor - amountMinor`.

---

## 6. Indian GST & Integer-Paise Calculation Rules

> **Disclaimer:** These rules follow standard Indian retail GST arithmetic for software design. Shop owners remain responsible for confirming statutory compliance (HSN/SAC codes, composition limits, e-invoicing thresholds) with their chartered accountant.

### 6.1 Shop `taxConfig` Modes (from existing `ShopModel`)

| `shop.taxConfig`  | Invoice Heading                | Tax Charged?                                                      | CGST/SGST/IGST Breakdown                                                      |
| ----------------- | ------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `NON_GST`         | `BILL OF SUPPLY` / `CASH MEMO` | **No** (`taxMinor = 0`, `gstPercent = 0` forced on invoice lines) | None                                                                          |
| `GST_COMPOSITION` | `BILL OF SUPPLY`               | **No** tax collected separately from customer (`taxMinor = 0`)    | Note: _"Composition taxable person, not eligible to collect tax on supplies"_ |
| `GST_REGULAR`     | `TAX INVOICE`                  | **Yes**, using each product's `gstPercent` (`0, 5, 12, 18, 28`)   | Split into `CGST + SGST` (intra-state) or `IGST` (inter-state)                |

### 6.2 Intra-State vs Inter-State Determination

- Walk-in / counter retail sales default to **intra-state** (`placeOfSupplyState = shop.state`) → `CGST + SGST`.
- If a customer state is explicitly supplied and `customerState !== shop.state` → **inter-state** → `IGST`.

### 6.3 Exact Integer-Paise Formulas (Zero Floating Point)

Using `BigInt` or safe integer arithmetic with **half-up rounding** `roundDiv(n, d) = Math.floor((n + Math.floor(d / 2)) / d)` (or exact integer `BigInt` helper for `qtyMilli * unitPriceMinor`):

1. **Line Gross (paise):**
   `lineGrossMinor = roundDiv(unitPriceMinor * qtyMilli, 1000)`
   _(e.g., `₹27.00 × 2.000 pkt` → `2700 * 2000 / 1000 = 5400` paise)_
2. **Line Discount (paise):**
   - Flat: `lineDiscountMinor` (clamped `0 <= d <= lineGrossMinor`).
   - Percent (basis points `0..10000`, where `5.00% = 500 bps`): `roundDiv(lineGrossMinor * discountBps, 10000)`.
   - `afterLineDiscountMinor = lineGrossMinor - lineDiscountMinor`.
3. **Bill-Level Discount Allocation (Before Tax — Pro-Rata):**
   - Compute `eligibleSubtotalMinor = sum(afterLineDiscountMinor)`.
   - Allocate `billDiscountMinor` proportionally across lines using the **largest-remainder method** so `sum(allocatedBillDiscountMinor) === billDiscountMinor` **exactly** (never lose/gain 1 paisa!).
   - `lineNetMinor = afterLineDiscountMinor - allocatedBillDiscountMinor`.
4. **GST Extraction / Addition (`GST_REGULAR` only):**
   - **Tax-Inclusive** (`product.taxInclusive === true`, standard Indian MRP):
     - `taxableMinor = roundDiv(lineNetMinor * 100, 100 + gstPercent)`
     - `taxMinor = lineNetMinor - taxableMinor`
     - `lineTotalMinor = lineNetMinor`
   - **Tax-Exclusive** (`product.taxInclusive === false`):
     - `taxableMinor = lineNetMinor`
     - `taxMinor = roundDiv(lineNetMinor * gstPercent, 100)`
     - `lineTotalMinor = taxableMinor + taxMinor`
   - **CGST / SGST Split (Intra-State):**
     - `cgstMinor = Math.floor(taxMinor / 2)`
     - `sgstMinor = taxMinor - cgstMinor` _(guarantees `cgstMinor + sgstMinor === taxMinor` to the exact paisa, matching `1983 -> 991 + 992`!)_
     - `igstMinor = 0`
   - **IGST (Inter-State):**
     - `igstMinor = taxMinor`, `cgstMinor = 0`, `sgstMinor = 0`.
5. **Invoice Summary & Optional Round-Off:**
   - `subtotalMinor = sum(lineGrossMinor)`
   - `totalDiscountMinor = sum(lineDiscountMinor + allocatedBillDiscountMinor)`
   - `totalTaxableMinor = sum(taxableMinor)`
   - `totalTaxMinor = sum(taxMinor)`
   - `preRoundTotalMinor = sum(lineTotalMinor)`
   - Optional nearest-rupee round-off (only when enabled in shop settings; range `-49` to `+50` paise):
     `roundOffMinor = Math.round(preRoundTotalMinor / 100) * 100 - preRoundTotalMinor`
   - `grandTotalMinor = preRoundTotalMinor + roundOffMinor`.

---

## 7. Database Model Design

Every collection includes `shopId` as the leading key of compound indexes. Existing `Product` and `StockMovement` schemas remain backward-compatible (**no breaking migration required**).

```mermaid
erDiagram
    SHOP ||--o{ SALE : "owns"
    SHOP ||--o{ HELD_BILL : "owns"
    SHOP ||--o{ INVOICE_COUNTER : "sequences"
    SALE ||--o{ PAYMENT : "settled by"
    SALE ||--|| INVOICE : "issues"
    SALE ||--o{ RETURN : "reversed by"
    RETURN ||--o{ REFUND : "payouts"
    SALE }o--|| USER : "cashier"
    PRODUCT ||--o{ INVENTORY_BALANCE : "tracks"
    PRODUCT ||--o{ STOCK_MOVEMENT : "ledger"
```

### 7.1 `sales` Collection (Immutable line snapshots)

- `shopId` (ObjectId, ref `Shop`, required)
- `saleNumber` (string, server-generated e.g. `SAL-2627-000418`)
- `invoiceId` (ObjectId, ref `Invoice`, unique)
- `invoiceNumber` (string, denormalized for fast search)
- `cashierUserId` (ObjectId, ref `User`, required)
- `customerId` (ObjectId, ref `Customer`, default `null` — future Khata hook)
- `customerSnapshot` (`{ name, phone, state, gstin }`, default Walk-in)
- `gstMode` (`'INCLUSIVE' | 'EXCLUSIVE'`, per-bill override default `product.taxInclusive`)
- `taxConfigSnapshot` (`'NON_GST' | 'GST_REGULAR' | 'GST_COMPOSITION'`)
- `placeOfSupplyState` (string)
- `items[]` (embedded snapshot array — immutable after commit except `returnedQtyMilli`):
  - `lineId` (ObjectId), `productId`, `variantId` (null in Phase 17 UI), `name`, `sku`, `hsnCode` (nullable), `unitCode`, `qtyMilli`, `returnedQtyMilli` (default `0`), `unitPriceMinor`, `mrpMinor`, `gstPercent`, `taxInclusive`, `lineGrossMinor`, `lineDiscountMinor`, `allocatedBillDiscountMinor`, `taxableMinor`, `cgstMinor`, `sgstMinor`, `igstMinor`, `lineTotalMinor`
- `subtotalMinor`, `totalDiscountMinor`, `totalTaxableMinor`, `totalCgstMinor`, `totalSgstMinor`, `totalIgstMinor`, `totalTaxMinor`, `roundOffMinor`, `grandTotalMinor`
- `paymentSummary`: `'CASH' | 'UPI' | 'CARD' | 'SPLIT'`
- `paymentStatus`: `'PAID' | 'PAID_MANUAL_REF' | 'PARTIAL' | 'PENDING' | 'FAILED' | 'PARTIALLY_REFUNDED' | 'REFUNDED'`
- `status`: `'COMPLETED' | 'PARTIALLY_RETURNED' | 'RETURNED' | 'VOIDED'`
- `idempotencyKey` (string, required), `requestHash` (SHA-256 hex of canonical cart + tenders)
- `completedAt` (Date), `notes` (nullable), `voidReason` (nullable)
- **Indexes:**
  - `{ shopId: 1, saleNumber: 1 }` unique
  - `{ shopId: 1, idempotencyKey: 1 }` unique
  - `{ shopId: 1, completedAt: -1 }`
  - `{ shopId: 1, cashierUserId: 1, completedAt: -1 }`
  - `{ shopId: 1, status: 1, completedAt: -1 }`
  - `{ shopId: 1, 'items.productId': 1 }`

### 7.2 `payments` Collection (Separate collection for split payments & gateway lifecycle)

- `shopId`, `saleId`, `invoiceNumber`
- `method`: `'CASH' | 'UPI' | 'CARD' | 'CREDIT'`
- `verificationSource`: `'CASH_COUNTER' | 'MANUAL_ENTRY' | 'PROVIDER_WEBHOOK'`
- `status`: `'INITIATED' | 'PENDING' | 'SUCCEEDED' | 'RECORDED_MANUAL' | 'FAILED' | 'CANCELLED' | 'PARTIALLY_REFUNDED' | 'REFUNDED'`
- `amountMinor` (int > 0), `tenderedMinor` (nullable, cash only), `changeDueMinor` (default `0`), `refundedAmountMinor` (default `0`, `<= amountMinor`)
- `reference` (UTR / card auth ref, nullable), `providerName` (nullable), `providerPaymentId` (nullable)
- `recordedByUserId`, `paidAt` (Date)
- **Indexes:**
  - `{ shopId: 1, saleId: 1 }`
  - `{ shopId: 1, reference: 1 }` partial unique (where `method !== 'CASH'` and `reference` is non-empty string — prevents duplicate UTR reuse within a shop!)
  - `{ shopId: 1, paidAt: -1 }`
  - `{ shopId: 1, method: 1, status: 1, paidAt: -1 }`

### 7.3 `invoices` Collection (Immutable tax snapshot)

- `shopId`, `saleId` (unique), `invoiceNumber` (e.g. `INV-2627-000418`), `financialYear` (e.g. `'2627'` — Apr 1 to Mar 31 IST!)
- `documentType`: `'TAX_INVOICE' | 'BILL_OF_SUPPLY'`
- `status`: `'ISSUED' | 'CANCELLED'`
- `shopSnapshot`: `{ name, address, city, state, pincode, phone, gstin, taxConfig }`
- `customerSnapshot`, `taxSummaryBySlab[]`: `{ gstPercent, taxableMinor, cgstMinor, sgstMinor, igstMinor, totalTaxMinor }`
- `issuedAt` (Date)
- **Indexes:**
  - `{ shopId: 1, financialYear: 1, invoiceNumber: 1 }` unique
  - `{ shopId: 1, saleId: 1 }` unique
  - `{ shopId: 1, issuedAt: -1 }`

### 7.4 `invoiceCounters` Collection (Atomic FY sequencing)

- `shopId`, `financialYear` (`'2627'`), `prefix` (`'INV'` or `'BOS'` or `'SAL'`), `seq` (int)
- **Index:** `{ shopId: 1, financialYear: 1, prefix: 1 }` unique
- Updated inside the checkout MongoDB transaction via `findOneAndUpdate(..., { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session })`. On rollback, the counter increment rolls back automatically — **zero gap loss** on failed checkouts!

### 7.5 `heldBills` Collection

- `shopId`, `createdByUserId`, `label` (optional e.g. `"Red bag customer"`), `customerSnapshot`
- `items[]`: `{ productId, variantId, nameSnapshot, skuSnapshot, unitPriceSnapshotMinor, qtyMilli, lineDiscountMinor }`
- `billDiscountType` (`'FLAT' | 'PERCENT'`), `billDiscountValue`, `gstMode`, `notes`
- `status`: `'ACTIVE' | 'RESUMED' | 'CANCELLED'`, `expiresAt` (optional TTL e.g. 7 days)
- **Indexes:** `{ shopId: 1, status: 1, createdAt: -1 }`, `{ expiresAt: 1 }` (TTL)

### 7.6 `returns` Collection

- `shopId`, `saleId`, `invoiceId`, `returnNumber` (`RET-2627-000012`), `processedByUserId`
- `items[]`: `{ saleLineId, productId, variantId, qtyMilli, refundLineTotalMinor, refundTaxMinor, restockable: boolean, condition: 'SELLABLE' | 'DAMAGED' }`
- `reasonCode`: `'CUSTOMER_RETURN' | 'DAMAGED' | 'EXPIRED' | 'WRONG_ITEM' | 'QUALITY_ISSUE' | 'OTHER'`, `notes`
- `totalRefundMinor`, `totalTaxReversalMinor`, `idempotencyKey`
- **Indexes:** `{ shopId: 1, returnNumber: 1 }` unique, `{ shopId: 1, saleId: 1 }`, `{ shopId: 1, idempotencyKey: 1 }` unique

### 7.7 `refunds` Collection

- `shopId`, `saleId`, `returnId`, `paymentId` (nullable for cash-drawer payout on split), `refundReference`
- `method`: `'CASH' | 'UPI_MANUAL' | 'CARD_MANUAL' | 'PROVIDER_REFUND'`
- `status`: `'INITIATED' | 'SUCCEEDED' | 'RECORDED_MANUAL' | 'FAILED'`
- `amountMinor` (int > 0), `externalRef` (nullable), `processedByUserId`, `idempotencyKey`, `processedAt`
- **Indexes:** `{ shopId: 1, idempotencyKey: 1 }` unique, `{ shopId: 1, saleId: 1 }`, `{ shopId: 1, processedAt: -1 }`

---

## 8. Integration with Existing Phase 16 Inventory

**Zero second inventory system.** Reuse `server/src/modules/inventory/`:

- Extract/export `applyStockMovementInSession` (already implemented in `inventory.service.ts`) so `pos.service.ts` invokes it inside the **same** MongoDB `ClientSession` (`runInStrictTransaction`).
- Movement types **already exist** in `StockMovementModel`:
  - Checkout deduction → `movementType: 'SALE'`, `mode: 'REMOVE'`, `reasonCode: null` (or add `'POS_SALE'` / `'SALE_RETURN'` / `'SALE_VOID'` cleanly to `movementReasonCodeSchema` — backward compatible, no migration).
  - Restockable return → `movementType: 'CUSTOMER_RETURN'`, `mode: 'ADD'`.
  - Damaged / non-restockable return → **do not** increment sellable `InventoryBalance`! Record condition on `returns.items[]` (optionally add a separate `DAMAGE_EXPIRY` log with `qtyDelta: 0`? Better: keep `StockMovement` strictly for balance changes so `sum(quantityDeltaMilli) === InventoryBalance.quantityMilli` invariant holds forever!).
- **Deadlock avoidance:** Sort line items ascending by `productId` before updating `InventoryBalance` inside the transaction so concurrent multi-item checkouts always lock documents in the same deterministic order.
- **Per-line idempotency key in `StockMovement`:** `${checkoutIdempotencyKey}:line:${lineIndex}` guarantees database-level uniqueness even under retries.

---

## 9. Idempotency & Concurrency Strategy

- **Key generation:** Client generates a UUID v4 (`crypto.randomUUID()`) when opening/confirming payment, persists it in memory until the checkout succeeds or the cart/tender payload changes, and sends it via `Idempotency-Key` header (and/or request body).
- **Canonical `requestHash`:** SHA-256 of sorted `{ items, billDiscount, gstMode, customer, tenders }`.
- **Unique index:** `{ shopId: 1, idempotencyKey: 1 }` on `sales`, `returns`, and `refunds`.
- **Replay behavior:** Matching `shopId + idempotencyKey + requestHash` → return `200 OK` with `Idempotent-Replayed: true` and original `{ sale, invoice, payments }`.
- **Conflict behavior:** Matching `shopId + idempotencyKey` with **different** `requestHash` → `409 IDEMPOTENCY_KEY_REUSED`.
- **Concurrent duplicate race:** Second transaction hits `E11000` on `{ shopId, idempotencyKey }`, aborts cleanly, re-reads the committed sale, compares `requestHash`, and replays `200 OK`.
- **Retention policy:** Keep idempotency keys permanently on `sales`/`returns`/`refunds` (they are compact strings tied to permanent accounting records; no TTL deletion of financial documents!).

---

## 10. API Endpoint Proposal

Base path: `/api/v1/shops/:shopId/pos` (every route enforces `authenticate → requireShopMembership → authorize(permission)`):

| Method   | Path                             | Permission                                          | Purpose                                                                                              |
| -------- | -------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET`    | `/products`                      | `pos.read`                                          | Fast active-only POS product search (name/SKU/barcode/category) with live balance                    |
| `GET`    | `/products/barcode/:barcode`     | `pos.read`                                          | Exact barcode lookup (returns `404 BARCODE_NOT_FOUND` cleanly)                                       |
| `POST`   | `/checkout/preview`              | `pos.sell`                                          | Optional server-side dry-run total & GST calculation preview (no writes)                             |
| `POST`   | `/checkout`                      | `pos.sell` (+ `pos.discount.apply` if discount > 0) | Atomic checkout transaction (`Sale` + `Payment`s + `Invoice` + `InventoryBalance` + `StockMovement`) |
| `GET`    | `/held-bills`                    | `pos.read`                                          | List active held bills                                                                               |
| `POST`   | `/held-bills`                    | `pos.bill.hold`                                     | Save current cart as held bill                                                                       |
| `POST`   | `/held-bills/:heldBillId/resume` | `pos.bill.hold`                                     | Resume held bill with refreshed live product prices/stock                                            |
| `DELETE` | `/held-bills/:heldBillId`        | `pos.bill.cancel`                                   | Cancel/discard held bill                                                                             |
| `GET`    | `/sales`                         | `pos.sales.read` (reconciled w/ `sales.read`)       | Paginated sales & invoices list with filters                                                         |
| `GET`    | `/sales/:saleId`                 | `pos.sales.read`                                    | Full sale details + tax invoice + payments + returns                                                 |
| `POST`   | `/sales/:saleId/void`            | `pos.bill.cancel`                                   | Manager/Owner same-day void with mandatory reason & reversal stock movement                          |
| `GET`    | `/payments`                      | `pos.sales.read`                                    | Paginated payment ledger + KPI summaries (date-range filtered)                                       |
| `GET`    | `/payments/export`               | `reports.read`                                      | CSV export of payment ledger (server-side escaped against CSV formula injection)                     |
| `POST`   | `/sales/:saleId/returns`         | `pos.returns.create`                                | Create full/partial return (optional inline refund with `pos.refunds.process`)                       |
| `GET`    | `/returns`                       | `pos.sales.read`                                    | List returns & refunds                                                                               |
| `POST`   | `/returns/:returnId/refunds`     | `pos.refunds.process`                               | Record payout refund against an existing return                                                      |

---

## 11. RBAC Permission Matrix

Existing registry (`server/src/modules/rbac/permissions.ts`) already includes `pos.read`, `pos.sell`, and `sales.read`. Propose adding the granular permissions below (reusing `sales.read` OR aliasing cleanly as `pos.sales.read` — recommend keeping `sales.read` and documenting decision #2 in Section 14):

| Permission                         | `SHOP_OWNER` | `MANAGER` |   `CASHIER`   | Notes                                                                                  |
| ---------------------------------- | :----------: | :-------: | :-----------: | -------------------------------------------------------------------------------------- |
| `pos.read`                         |     Yes      |    Yes    |      Yes      | Browse POS products & barcode lookup                                                   |
| `pos.sell`                         |     Yes      |    Yes    |      Yes      | Complete checkout & issue receipts                                                     |
| `pos.discount.apply`               |     Yes      |    Yes    | Limited / No* | *Configurable max cashier discount cap (e.g., 0% or 5%); default denied until approved |
| `pos.bill.hold`                    |     Yes      |    Yes    |      Yes      | Hold & resume own bills                                                                |
| `pos.bill.cancel`                  |     Yes      |    Yes    |      No       | Void committed sales or discard others' held bills                                     |
| `pos.sales.read` (or `sales.read`) |     Yes      |    Yes    |  Own/Recent*  | *Cashier sees own shift / recent bills; Manager/Owner sees all                         |
| `pos.returns.create`               |     Yes      |    Yes    |      No       | Create customer returns                                                                |
| `pos.refunds.process`              |     Yes      |    Yes    |      No       | Issue monetary refunds                                                                 |

---

## 12. Security Considerations

1. **Zero client trust:** Server ignores client-supplied `shopId`, `userId`, `role`, `unitPriceMinor`, `gstPercent`, `taxAmount`, `grandTotalMinor`, `discountApproved`, `paymentStatus`, and `invoiceNumber`.
2. **Duplicate UTR protection:** Partial unique index `{ shopId: 1, reference: 1 }` prevents reusing the same UPI UTR across two different bills in the same shop.
3. **CSV formula injection protection:** Prefix any exported cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'` in `GET /payments/export`.
4. **Tenant isolation:** Every query and transaction filters strictly by verified `req.tenant.shopId`. Cross-tenant `saleId`, `productId`, `heldBillId`, and `returnId` return `403`/`404`.
5. **Audit trail:** Immutable `sales`, `invoices`, `stockMovements`, `returns`, and `refunds` carry `createdBy` / `cashierUserId` / `processedByUserId`.
6. **Rate limiting & body size:** Apply strict input bounds (max 100 line items per bill, safe integer bounds on all paise & milli-unit fields).

---

## 13. Testing Strategy

### Backend (`server/tests/pos.test.ts` — `MongoMemoryReplSet`)

1. Successful `CASH` checkout with change calculation, invoice sequence, and `SALE` stock movement.
2. Manual `UPI` reference checkout (`RECORDED_MANUAL`, `MANUAL_ENTRY` — never gateway verified) & duplicate UTR rejection.
3. `SPLIT` payment (`CASH + UPI`) matching exact `grandTotalMinor`; mismatch & overpayment rejected.
4. Insufficient inventory aborts entire transaction (no sale, no invoice, no balance change, no counter gap).
5. Price tampering (`expectedUnitPriceMinor` != DB price) rejected with `409 PRICE_CHANGED`.
6. Discount authorization (`CASHIER` rejected without `pos.discount.apply`).
7. GST calculations: inclusive 0%/5%/12%/18%/28%, exclusive, pro-rata largest-remainder bill discount, odd-paisa CGST/SGST split, IGST inter-state, `NON_GST` & `GST_COMPOSITION`.
8. Sequential FY invoice uniqueness under concurrent checkouts.
9. Duplicate checkout retry (sequential + concurrent race) returns `200 Idempotent-Replayed: true` with single stock deduction.
10. Transaction rollback on forced failure inside `StockMovementModel.create` (no orphaned sale/invoice/payment).
11. Cross-tenant sale/invoice/return/held-bill access denied (`403`).
12. Partial & full return: restockable increments stock (`CUSTOMER_RETURN`); damaged does **not** increment sellable stock; over-return blocked (`409`).
13. Duplicate refund retry blocked by idempotency key; refund > paid blocked.
14. Ledger reconciliation: `InventoryBalance.quantityMilli === sum(StockMovement.quantityDeltaMilli)` after mixed opening stock, adjustments, sales, voids, and returns.

### Frontend (`client/tests/pos.test.tsx` — Vitest + RTL)

1. Product search & barcode Enter quick-add (including not-found toast & out-of-stock block).
2. Cart qty `−/+`, remove item, discount permission gating, and live totals.
3. Payment modal: Cash change due, Manual UPI ref label (honest non-verified copy), Split validation, failed/conflict API error handling.
4. Hold bill & resume held bill (including stale-price alert).
5. Receipt preview format switcher (`58mm` / `80mm` / `A4`) & return workflow qty bounds.
6. Hindi (`hi`) localization rendering with 100% key parity.

---

## 14. Approved Business Decisions

All 7 open decisions were approved prior to Milestone 17A:

1. **HSN/SAC Code:** Optional and nullable (`optionalHsnCodeSchema`, 4/6/8 digits; empty string normalized to `null`).
2. **Permission Granularity:** Reuse existing `sales.read` permission (no duplicate `pos.sales.read`). Granular `pos.discount.apply`, `pos.bill.hold`, `pos.bill.cancel`, `pos.returns.create`, and `pos.refunds.process` will be added to RBAC in Milestone 17B.
3. **Cashier Discount Limit:** Defaults to `0%` (`DEFAULT_CASHIER_MAX_DISCOUNT_BPS = 0`).
4. **UPI Reference Requirement:** Manual UPI UTR reference is optional (`optionalPaymentReferenceSchema`; never treated as provider-verified).
5. **Bill-Level Round-Off:** Opt-in per shop and disabled by default (`enableRoundOff = false`).
6. **Invoice Number Format:** `INV-2627-000001` (GST Regular) / `BOS-2627-000001` (Bill of Supply), resetting each Indian financial year (`Apr 1 – Mar 31` in `Asia/Kolkata` IST).
7. **Cashier Sales Visibility:** Cashiers see only their own sales; `SHOP_OWNER` and `MANAGER` see all shop sales.

---

## 15. Future Module Compatibility

- **Customers & Khata:** `Sale.customerId` & `Payment.method = 'CREDIT'` reserved; Khata posts an udhaar ledger debit atomically inside checkout once implemented.
- **Payment Gateways (Razorpay/PhonePe):** `Payment.verificationSource = 'PROVIDER_WEBHOOK'` + `PaymentProvider` adapter isolate external APIs outside Mongo transactions.
- **Kharidari (Purchases) & Supplier Returns:** Share `applyStockMovementInSession` (`PURCHASE_RECEIPT`, `SUPPLIER_RETURN`).
- **Smart Andaza (ML) & GST Reports:** Read immutable `sales` + `invoices.taxSummaryBySlab[]` + `stockMovements`.

---

## 16. Implementation Milestones

1. **Milestone 17A — Shared Contracts & Tax Engine (COMPLETED):**
   - `packages/contracts/src/api.ts` — added 10 POS error codes (`BARCODE_NOT_FOUND`, `PRODUCT_UNAVAILABLE`, `PRICE_CHANGED`, `PAYMENT_MISMATCH`, `OVERPAYMENT_NOT_ALLOWED`, `DUPLICATE_PAYMENT_REFERENCE`, `DISCOUNT_NOT_ALLOWED`, `RETURN_QTY_EXCEEDED`, `REFUND_EXCEEDS_PAID`, `SALE_NOT_RETURNABLE`).
   - `packages/contracts/src/pos.ts` & `packages/contracts/src/index.ts` — Zod 4 schemas & inferred TypeScript types reusing inventory/shop primitives, enforcing all 7 approved defaults.
   - `server/src/modules/pos/gst.ts` — pure `BigInt`-backed integer-paise GST & bill calculation engine (`roundDivHalfUp`, `computeLineGrossMinor`, `resolveDiscountMinor`, `allocateBillDiscountLargestRemainder`, `calculatePosBill`, `getIndianFinancialYearCode`, `formatInvoiceNumber`).
   - `server/tests/pos-gst.test.ts` — unit tests covering arithmetic, largest-remainder tie-breaking, exact Stitch `fatafat_bill_1` cart, odd-paisa CGST/SGST split, all 5 GST slabs (exclusive/inclusive), IGST inter-state, `NON_GST`/`GST_COMPOSITION`, opt-in round-off, IST FY boundary rollover, invoice formatting, and Zod contract validation.
2. **Milestone 17B — Models, RBAC & Atomic Helpers (COMPLETED):**
   - `packages/contracts/src/shop.ts` & `server/src/modules/rbac/permissions.ts` — added `pos.discount.apply`, `pos.bill.hold`, `pos.bill.cancel`, `pos.returns.create`, `pos.refunds.process` while reusing existing `sales.read`. `CASHIER` receives `pos.read`, `pos.sell`, `pos.bill.hold`, and `sales.read` only (no discount/cancel/returns/refunds).
   - `packages/contracts/src/inventory.ts`, `server/src/modules/inventory/product.model.ts`, and `server/src/modules/inventory/inventory.service.ts` — added optional nullable `hsnCode` (4/6/8 digits, backward-compatible) and exported `LedgerMutationArgs`, `applyStockMovementInSession`, and `runInStrictTransaction`.
   - Created 7 shop-scoped Mongoose models under `server/src/modules/pos/`: `sale.model.ts`, `payment.model.ts`, `invoice.model.ts`, `invoiceCounter.model.ts`, `heldBill.model.ts` (7-day TTL), `return.model.ts`, `refund.model.ts` — with compound/unique/partial/TTL indexes, immutability guards, `MANUAL_ENTRY` cannot claim `SUCCEEDED` check, and `DAMAGED` cannot be restockable check.
   - `server/tests/pos-models-rbac.test.ts` — replica-set tests verifying RBAC assignments, `hsnCode`, reused ledger helper (`OPENING_BALANCE`, `SALE`, `CUSTOMER_RETURN`), unique/partial/TTL indexes, atomic `InvoiceCounter`, immutability guards, and manual payment status validation.
3. **Milestone 17C — Backend APIs & Transaction Tests (COMPLETED):**
   - `server/src/modules/pos/pos.service.ts`, `pos.controller.ts`, `pos.routes.ts`, mounted in `server/src/app.ts` at `/api/v1/shops/:shopId/pos`.
   - Strict single-transaction checkout (`Sale` + `Payment`(s) + `Invoice` + atomic `InvoiceCounter` `$inc` + deadlock-sorted `applyStockMovementInSession` `SALE` deductions), `Idempotency-Key` + SHA-256 `requestHash` replay/conflict handling, manual `UPI`/`CARD` kept strictly `RECORDED_MANUAL` (`CREDIT` disabled), held-bill application-level expiry check (`410`), cashier own-sale visibility on list and individual sale/receipt endpoints, **zero mutation of completed `Sale` documents** (returns & refund statuses derived from immutable `returns`/`refunds` collections), idempotent return/refund workflows (damaged items never restock), and CSV formula-injection escaping on `/payments/export`.
   - `server/tests/pos.test.ts` — comprehensive `MongoMemoryReplSet` integration suite covering all 16 checkout, payment, rollback, concurrency, expiry, RBAC, isolation, return/refund, and inventory reconciliation scenarios.
4. **Milestone 17D — Frontend `client/src/features/pos/` (COMPLETED):**
   - `client/src/lib/apiClient.ts` (2-line optional `onResponse` hook to detect `Idempotent-Replayed: true`).
   - `client/src/features/pos/`: `api/posApi.ts`, `hooks/usePosBasePath.ts`, `components/PosSubNav.tsx`, `components/PaymentModal.tsx` (Cash, Manual UPI/Card with honest non-verified badge, Split), and 7 pages (`PosWorkspacePage`, `HeldBillsPage`, `SalesListPage`, `SaleDetailInvoicePage`, `ReceiptPreviewPage` w/ `58mm`/`80mm`/`A4` print layout, `ReturnsRefundsPage`, `PaymentHistoryPage`).
   - Wired routes under both `/app/:shopId` and `/staff/:shopId` in `client/src/app/router.tsx`.
   - Full `pos` namespace localization in `client/src/i18n/locales/{en,hi}.ts` (100% key parity).
   - Server-authoritative totals via `POST /checkout/preview`, persistent barcode search focus (`Enter` exact lookup), keyboard shortcuts (`F2`/`F4`/`F8`), `Idempotency-Key` headers on checkout/return/refund, duplicate-submit lock, `PRICE_CHANGED` / `INSUFFICIENT_STOCK` alerts, and `client/tests/pos.test.tsx`.
5. **Milestone 17E — Final End-to-End Audit, Live Verification & Documentation (COMPLETED):**
   - Fixed cold-start `WriteConflict` / `IX lock` flake in `server/tests/inventory.test.ts` by initializing model indexes upfront in `beforeAll` (verified **2 consecutive 38/38 passes**).
   - Added authenticated `apiRequestText` in `client/src/lib/apiClient.ts`, `exportPaymentsCsvApi` in `posApi.ts`, and `Export Ledger (CSV)` button gated by `reports.read` in `PaymentHistoryPage.tsx` (with `en`/`hi` parity).
   - Added CSV formula-injection test (`=CMD|calc!A0` escaped to `'=CMD|calc!A0`) and concurrent duplicate refund race test in `server/tests/pos.test.ts`.
   - Executed **16/16 live API smoke test** against Docker `mongo:8.0` replica set `rs0` (health, register, login, shop, product w/ `hsnCode`, search, preview, cash checkout, idempotent replay, manual UPI, split payment, hold/resume, sales/receipt, partial+full return, balance reconciliation `20-2-1-2+1+0=16`, CSV export, logout) and cleaned up all synthetic records (`0` remaining).
   - Security review verified: strict `shopId` tenant isolation, Cashier own-sale enforcement on list & individual sale/receipt endpoints, `0%` cashier discount limit, `pos.returns.create` / `pos.refunds.process` authorization, `MANUAL_ENTRY` never claims `SUCCEEDED`, held-bill expiry enforced before TTL sweep (`410`), price-tampering guard (`409 PRICE_CHANGED`), Zod input validation, and CSV formula-injection escaping.
   - Live browser visual verification could not execute automatically because Chrome remote debugging (`DevToolsActivePort`) was unavailable (`ENOENT`); automated Vitest/RTL jsdom tests, live HTTP/API probes, build, lint, typecheck, format, and `npm audit` (`0 vulnerabilities`) all passed.
   - **Deployment considerations:** Run MongoDB as a replica set (Atlas or single-node `rs0` via `compose.yaml`) for ACID checkout/return/refund transactions. Provide CSPRNG `JWT_ACCESS_SECRET` (>= 32 chars) and explicit `CLIENT_ORIGIN` in production.

### Final Known Limitations (Carried Forward)

- Manual UPI / Card reference entry only (`RECORDED_MANUAL`) until payment gateway integration.
- Credit / Udhaar disabled until Customers & Khata phase.
- Primary-product-only stock balances (`variantId: null`) in UI.
- `POST /sales/:saleId/void` deferred; post-sale reversals use Returns & Refunds without mutating original sales.
- Live browser visual verification (58mm/80mm/A4 print preview, light/dark, EN/HI, desktop/tablet) awaits manual inspection or Chrome remote debugging.
