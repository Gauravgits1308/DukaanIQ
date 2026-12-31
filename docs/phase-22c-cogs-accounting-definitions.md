# DukaanIQ — Phase 22C: COGS & Gross Profit Accounting Definitions

**Status:** Grounded in actual codebase models (`SaleModel`, `ReturnModel`, `InvoiceModel`, `PaymentModel`, `RefundModel`, `ProductModel`). Written **before** Phase 22C implementation.

> **Important:** DukaanIQ uses **sale-time unit purchase-cost snapshots** (`SaleLine.unitCostSnapshotMinor`). It does **not** implement FIFO, LIFO, or weighted-average inventory costing.

---

## 1. Inspected Source Models & Exact Field Semantics

### 1.1 `SaleModel` ([sale.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/sale.model.ts))

- **Status enum:** `['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED', 'VOIDED']`
  - Eligible allowlist: `['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED']` (all represent originally completed checkout sales; `PARTIALLY_RETURNED` and `RETURNED` are updated when returns are recorded).
  - Excluded: `'VOIDED'` and any unknown status. _(Note: No `voidSale` write endpoint currently exists in `pos.service.ts`, though `VOIDED` is part of the schema enum and must be excluded.)_
- **Sale timestamp:** `completedAt` (`Date`, required, indexed with `{ shopId: 1, status: 1, completedAt: -1 }`).
- **Line-level fields (`items[]`):**
  - `lineId`: ObjectId (stable reference used by `ReturnLine.saleLineId`).
  - `qtyMilli`: integer `>= 1` (`1000 = 1.000` unit).
  - `returnedQtyMilli`: cumulative returned qty (updated on return creation).
  - `unitPriceMinor`: selling price per unit in integer paise.
  - `unitCostSnapshotMinor`: **optional** (`default: undefined`). Captured at checkout from `Product.purchasePriceMinor` (validated non-negative safe integer in paise). **Missing (`undefined`) means UNKNOWN (pre-21A sale), never `0`.**
  - `lineGrossMinor`: `roundDivHalfUp(unitPriceMinor * qtyMilli, 1000n)` before discounts.
  - `lineDiscountMinor` / `allocatedBillDiscountMinor`: line and Hamilton-allocated bill discounts in paise.
  - `taxableMinor`: **authoritative tax-exclusive net line revenue** after all discounts (`gst.ts` lines 278–288). For `NON_GST` and `GST_COMPOSITION`, GST is `0` so `taxableMinor === lineTotalMinor`.
  - `cgstMinor`, `sgstMinor`, `igstMinor`: integer paise tax components (`cgstMinor + sgstMinor` for intra-state, odd paisa to `sgstMinor`; `igstMinor` for inter-state).
  - `lineTotalMinor`: **authoritative tax-inclusive net line total** (`taxableMinor + cgstMinor + sgstMinor + igstMinor` strictly).
- **Sale-level totals:**
  - `subtotalMinor = Σ lineGrossMinor`
  - `totalDiscountMinor = Σ (lineDiscountMinor + allocatedBillDiscountMinor)`
  - `totalTaxableMinor = Σ taxableMinor`
  - `totalTaxMinor = Σ (cgstMinor + sgstMinor + igstMinor)`
  - `roundOffMinor`: opt-in bill-level nearest-rupee rounding (`-49` to `+50` paise; default `0`).
  - `grandTotalMinor = Σ lineTotalMinor + roundOffMinor`

### 1.2 `ReturnModel` ([return.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/return.model.ts))

- **Append-only immutable audit records** (updates/deletes blocked by Mongoose hooks).
- **Return timestamp:** `createdAt` (`Date`, indexed with `{ shopId: 1, createdAt: -1 }` and `{ shopId: 1, saleId: 1, createdAt: -1 }`).
- **Line-level fields (`items[]`):**
  - `saleLineId`: links back to `Sale.items[].lineId`.
  - `qtyMilli`: returned quantity (`>= 1`).
  - `refundLineTotalMinor`: authoritative tax-inclusive line return value computed by `computeProportionalReturnMinor` against `saleLine.lineTotalMinor` (last-paisa remainder placed on final returned unit so cumulative returns equal `saleLine.lineTotalMinor` strictly).
  - `refundTaxMinor`: authoritative tax reversal computed by `computeProportionalReturnMinor` against `saleLine.cgstMinor + saleLine.sgstMinor + saleLine.igstMinor` (cumulative returns equal original line tax strictly).
  - `unitCostSnapshotMinor`: optional copy of `saleLine.unitCostSnapshotMinor` (never recomputed from current `Product.purchasePriceMinor`).
  - `restockable`, `condition`: `'SELLABLE'` or `'DAMAGED'`.
- **Return-level totals:**
  - `totalRefundMinor = Σ refundLineTotalMinor` (note: does **not** include original sale `roundOffMinor`).
  - `totalTaxReversalMinor = Σ refundTaxMinor`.
- **Authoritative returned tax-exclusive revenue per line:**
  - `returnedLineTaxableMinor = refundLineTotalMinor - refundTaxMinor`.
  - Because `lineTotalMinor === taxableMinor + taxMinor` and cumulative `refundLineTotalMinor` / `refundTaxMinor` conserve last paise, cumulative `returnedLineTaxableMinor` equals `saleLine.taxableMinor` strictly on a full return.

### 1.3 `InvoiceModel` ([invoice.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/invoice.model.ts))

- Statutory document linked 1:1 with `Sale` (`documentType: 'TAX_INVOICE' | 'BILL_OF_SUPPLY'`).
- Stores immutable `shopSnapshot`, `customerSnapshot`, and `taxSummaryBySlab`. Not required for COGS aggregation because line-level amounts already live on `Sale.items[]`.

### 1.4 `PaymentModel` ([payment.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/payment.model.ts)) & `RefundModel` ([refund.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/pos/refund.model.ts))

- **`PaymentModel`** records **settlement / tender collection** (`CASH`, `UPI`, `CARD`, `CREDIT` Udhaar). It does **not** define earned revenue timing; credit sales (`CREDIT` / `RECORDED_CREDIT`) are recognized at sale completion (`Sale.completedAt`), not at later Khata collection.
- **`RefundModel`** records **how** a return was settled:
  - Actual payout methods: `CASH` (`SUCCEEDED`), `UPI_MANUAL` / `CARD_MANUAL` / `PROVIDER_REFUND` (`RECORDED_MANUAL` or `INITIATED`).
  - Non-cash Khata receivable reduction: `KHATA_ADJUSTMENT` (`APPLIED_TO_KHATA`).
  - Excess return converted to customer advance pool: `CUSTOMER_ADVANCE` (`APPLIED_TO_KHATA`).
  - Failed/pending rows (`FAILED`, `INITIATED`) can also exist.
- **Accounting rule:** Refund payouts, Khata adjustments, and customer advances **never** drive gross-profit revenue reductions or COGS reversals. A single return may generate 0, 1, or multiple `Refund` records (e.g., partial Khata adjustment + partial cash payout or advance). **Only `Sale` and `Return` drive COGS and gross-profit reporting.**

### 1.5 `ProductModel` ([product.model.ts](file:///Users/gauravgupta/Desktop/DukaanIQ/server/src/modules/inventory/product.model.ts))

- `purchasePriceMinor` (integer paise, `min: 0`) is the **single source** copied into `SaleLine.unitCostSnapshotMinor` at checkout time (`pos.service.ts` lines 934–957).
- It is **never** queried during Phase 22C reporting to reconstruct or backfill old sales or returns.

---

## 2. Exact Accounting Rules & Formulas (BigInt Integer Paise)

All arithmetic uses `BigInt` and deterministic half-up integer division:

- Non-negative: `roundDivHalfUp(n, d) = (n + d / 2n) / d` (matches `server/src/modules/pos/gst.ts`).
- Signed (for margin bps on negative profit): symmetric half-away-from-zero:
  - `n >= 0n ? (n + d / 2n) / d : -((-n + d / 2n) / d)`.

### 2.1 Period Boundaries (`Asia/Kolkata`, IST = `+05:30`, no DST)

- `startInclusive = new Date("${fromDate}T00:00:00.000+05:30")`
- `endExclusive = new Date(new Date("${toDate}T00:00:00.000+05:30").getTime() + 86_400_000)`
- Default range when omitted: last 7 IST days inclusive ending today.
- Maximum range: `366` inclusive calendar days (reuses `MAX_ACCOUNTABILITY_RANGE_DAYS`).
- **Period activity attribution:**
  - Eligible sales matched on `Sale.completedAt ∈ [startInclusive, endExclusive)`.
  - Eligible returns matched on `Return.createdAt ∈ [startInclusive, endExclusive)` **and** parent `Sale.status ∈ ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED']` (returns linked to `VOIDED` or unknown-status sales are excluded).

### 2.2 Revenue Metrics

- **Tax-inclusive sales (line-level, matching `Return.totalRefundMinor`):**
  - `grossSalesMinor = Σ saleLine.lineTotalMinor`
  - `returnedSalesMinor = Σ returnLine.refundLineTotalMinor`
  - `netSalesMinor = grossSalesMinor - returnedSalesMinor` _(signed; can be negative on return-only days)_
  - Separate informational reconciliation fields:
    - `roundOffMinor = Σ sale.roundOffMinor` _(signed)_
    - `grandTotalSalesMinor = Σ sale.grandTotalMinor` _(`=== grossSalesMinor + roundOffMinor`)_
- **Tax-exclusive revenue (gross-profit basis — GST excluded):**
  - `taxableSalesMinor = Σ saleLine.taxableMinor`
  - `returnedTaxableMinor = Σ (returnLine.refundLineTotalMinor - returnLine.refundTaxMinor)`
  - `netTaxableRevenueMinor = taxableSalesMinor - returnedTaxableMinor` _(signed)_
- **Why line-level `lineTotalMinor` is used for `grossSalesMinor`:**
  - `Return.totalRefundMinor` never includes bill-level `roundOffMinor`. Using `Σ lineTotalMinor` guarantees `grossSalesMinor === taxableSalesMinor + totalTaxMinor` and that a full return nets `netSalesMinor === 0` strictly.

### 2.3 Historical COGS & Exact Multiple-Partial-Return Conservation

- **Sale line COGS** (only when `typeof saleLine.unitCostSnapshotMinor === 'number'` and non-negative safe integer):
  - `saleLineCogsMinor = roundDivHalfUp(BigInt(saleLine.qtyMilli) * BigInt(saleLine.unitCostSnapshotMinor), 1000n)`
- **Return line COGS** (only when parent `saleLine.unitCostSnapshotMinor` is known — never recomputed from `Product.purchasePriceMinor`):
  - Order all returns for each touched `(saleId, saleLineId)` chronologically by `(createdAt ASC, _id ASC)` up to `endExclusive`.
  - Let `prevQtyMilli` be cumulative returned quantity from strictly earlier returns for that `saleLineId`, and `nextQtyMilli = prevQtyMilli + BigInt(returnLine.qtyMilli)`.
  - Telescoping cumulative formula:
    - `returnedLineCogsMinor = roundDivHalfUp(nextQtyMilli * cost, 1000n) - roundDivHalfUp(prevQtyMilli * cost, 1000n)`
  - **Properties:**
    1. Always `>= 0n` (since `roundDivHalfUp` is monotonically non-decreasing in quantity).
    2. Equals `roundDivHalfUp(qtyMilli * cost, 1000n)` on a single return.
    3. Telescopes strictly so ANY sequence of partial returns summing to `saleLine.qtyMilli` equals `saleLineCogsMinor` down to the exact last paisa (zero rounding leak!).
- **Net Known COGS:**
  - `netKnownCogsMinor = knownSaleCogsMinor - knownReturnedCogsMinor` _(signed)_

### 2.4 Missing Historical Costs (`UNKNOWN`) & Cost Coverage

- A sale line or return line is classified **`UNKNOWN`** if parent `SaleLine.unitCostSnapshotMinor` is missing/`undefined`/`null`.
- For `UNKNOWN` lines:
  - Never substitute `0`.
  - Never substitute current `Product.purchasePriceMinor`.
  - Exclude from `knownSaleCogsMinor`, `knownReturnedCogsMinor`, `knownTaxableSalesMinor`, `knownReturnedTaxableMinor`, and `knownGrossProfitMinor`.
  - Report separately:
    - `unknownCostSalesMinor = Σ_{UNKNOWN} saleLine.lineTotalMinor` (tax-inclusive)
    - `unknownCostTaxableSalesMinor = Σ_{UNKNOWN} saleLine.taxableMinor` (tax-exclusive)
    - `unknownCostReturnedSalesMinor = Σ_{UNKNOWN} returnLine.refundLineTotalMinor`
    - `unknownCostReturnedTaxableMinor = Σ_{UNKNOWN} (returnLine.refundLineTotalMinor - returnLine.refundTaxMinor)`
    - `unknownCostLineCount` (eligible sale lines missing cost)
    - `unknownCostReturnLineCount` (eligible return lines missing cost)
- **Cost coverage percentage:**
  - `totalEligibleSaleLineCount = knownCostLineCount + unknownCostLineCount`
  - If `totalEligibleSaleLineCount === 0`: `costCoveragePercent = null`
  - Otherwise: `costCoveragePercent = Number(roundDivHalfUp(BigInt(knownCostLineCount) * 10000n, BigInt(totalEligibleSaleLineCount))) / 100` (exact 2 dp, strictly in `[0, 100]`).
  - Also exposes `revenueCostCoveragePercent` (weighted by `knownTaxableSalesMinor / taxableSalesMinor`, `null` when `taxableSalesMinor === 0`).

### 2.5 Gross Profit & Gross Margin %

- `knownNetTaxableRevenueMinor = knownTaxableSalesMinor - knownReturnedTaxableMinor`
- `knownGrossProfitMinor = knownNetTaxableRevenueMinor - netKnownCogsMinor` _(signed)_
  - When `unknownCostLineCount === 0 && unknownCostReturnLineCount === 0`, `knownNetTaxableRevenueMinor === netTaxableRevenueMinor` strictly.
  - When any line is `UNKNOWN`, its revenue is excluded so it is **never** counted as 100% gross profit.
- `knownGrossMarginPercent`:
  - If `knownNetTaxableRevenueMinor <= 0n`: `null` (avoids misleading/infinite margins on empty or net-return-only periods).
  - Otherwise: `Number(roundDivHalfUpSigned(knownGrossProfitMinor * 10000n, knownNetTaxableRevenueMinor)) / 100` (exact 2 dp, signed).

---

## 3. Known Edge Cases & Ambiguities Noted for Review

1. **Pre-21A return with missing original cost:** Both `SaleLine` and `ReturnLine` omit `unitCostSnapshotMinor`, so both stay `UNKNOWN`. No fabricated cost is introduced.
2. **Sale with `roundOffMinor !== 0`:** Reported separately via `roundOffMinor` and `grandTotalSalesMinor` so line-level `grossSalesMinor` and `netSalesMinor` reconcile with `Return.totalRefundMinor` and `taxableMinor + taxMinor`.
3. **Return in a later date period than its sale:** On the return's period alone, `netSalesMinor`, `netTaxableRevenueMinor`, `netKnownCogsMinor`, and `knownGrossProfitMinor` can legitimately be negative, and `knownGrossMarginPercent` returns `null`.
4. **No `VOIDED` write endpoint yet:** `SaleModel.status` supports `'VOIDED'`, and both sales and returns queries explicitly filter to `['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED']` so future void workflows are safe automatically.
5. **Single cost basis only:** No FIFO, LIFO, weighted-average costing, or batch-level cost ledger exists in DukaanIQ.
