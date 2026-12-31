import { z } from 'zod';
import { paiseSchema } from './inventory.js';
import { signedPaiseSchema } from './purchases.js';
import { accountabilityPeriodSchema, MAX_ACCOUNTABILITY_RANGE_DAYS } from './staff.js';

// --- Phase 22C: Historical COGS & Gross Profit Reporting ---

export const MAX_REPORTS_RANGE_DAYS = MAX_ACCOUNTABILITY_RANGE_DAYS;

export const cogsSummaryQuerySchema = z.object({
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type CogsSummaryQuery = z.infer<typeof cogsSummaryQuerySchema>;

export const cogsRevenueMetricsSchema = z.object({
  /** Tax-inclusive sum of eligible SaleLine.lineTotalMinor (excludes bill-level roundOffMinor). */
  grossSalesMinor: paiseSchema,
  /** Tax-inclusive sum of eligible ReturnLine.refundLineTotalMinor. */
  returnedSalesMinor: paiseSchema,
  /** Signed tax-inclusive net sales (grossSalesMinor - returnedSalesMinor). */
  netSalesMinor: signedPaiseSchema,
  /** Tax-exclusive sum of eligible SaleLine.taxableMinor (all eligible lines). */
  taxableSalesMinor: paiseSchema,
  /** Tax-exclusive sum of eligible ReturnLine (refundLineTotalMinor - refundTaxMinor). */
  returnedTaxableMinor: signedPaiseSchema,
  /** Signed tax-exclusive net revenue (taxableSalesMinor - returnedTaxableMinor). */
  netTaxableRevenueMinor: signedPaiseSchema,
  /** Total GST collected on eligible sales (excluded from gross-profit revenue). */
  totalTaxMinor: paiseSchema,
  /** Total GST reversed on eligible returns. */
  returnedTaxMinor: paiseSchema,
  /** Signed net GST (totalTaxMinor - returnedTaxMinor). */
  netTaxMinor: signedPaiseSchema,
  /** Sum of bill-level roundOffMinor across eligible sales (separate from line totals). */
  roundOffMinor: signedPaiseSchema,
  /** Sum of Sale.grandTotalMinor across eligible sales (grossSalesMinor + roundOffMinor). */
  grandTotalSalesMinor: paiseSchema,
  /** Tax-exclusive taxable sales for KNOWN-cost sale lines only. */
  knownTaxableSalesMinor: paiseSchema,
  /** Tax-exclusive returned taxable amount for KNOWN-cost return lines only. */
  knownReturnedTaxableMinor: signedPaiseSchema,
  /** Signed tax-exclusive net revenue for KNOWN-cost lines (gross-profit numerator base). */
  knownNetTaxableRevenueMinor: signedPaiseSchema,
});
export type CogsRevenueMetricsDto = z.infer<typeof cogsRevenueMetricsSchema>;

export const cogsCostMetricsSchema = z.object({
  /** Sum of sale-time COGS snapshots for eligible KNOWN-cost sale lines. */
  knownSaleCogsMinor: paiseSchema,
  /** Sum of telescoping returned COGS snapshots for eligible KNOWN-cost return lines. */
  knownReturnedCogsMinor: paiseSchema,
  /** Signed net known COGS (knownSaleCogsMinor - knownReturnedCogsMinor). */
  netKnownCogsMinor: signedPaiseSchema,
  /** Tax-inclusive sales value of eligible sale lines missing unitCostSnapshotMinor. */
  unknownCostSalesMinor: paiseSchema,
  /** Tax-exclusive taxable sales of eligible sale lines missing unitCostSnapshotMinor. */
  unknownCostTaxableSalesMinor: paiseSchema,
  /** Tax-inclusive return value of eligible return lines missing original cost snapshot. */
  unknownCostReturnedSalesMinor: paiseSchema,
  /** Tax-exclusive return value of eligible return lines missing original cost snapshot. */
  unknownCostReturnedTaxableMinor: signedPaiseSchema,
  /** Count of eligible sale lines with a valid unitCostSnapshotMinor. */
  knownCostLineCount: z.number().int().nonnegative(),
  /** Count of eligible sale lines missing unitCostSnapshotMinor. */
  unknownCostLineCount: z.number().int().nonnegative(),
  /** Count of eligible return lines whose original sale line has unitCostSnapshotMinor. */
  knownCostReturnLineCount: z.number().int().nonnegative(),
  /** Count of eligible return lines whose original sale line lacks unitCostSnapshotMinor. */
  unknownCostReturnLineCount: z.number().int().nonnegative(),
  /** Total eligible sale line count (knownCostLineCount + unknownCostLineCount). */
  totalEligibleSaleLineCount: z.number().int().nonnegative(),
  /** Line-count cost coverage in basis points (0..10000); null when totalEligibleSaleLineCount === 0. */
  costCoverageBps: z.number().int().min(0).max(10_000).nullable(),
  /** Line-count cost coverage percentage (0..100, 2 dp); null when totalEligibleSaleLineCount === 0. */
  costCoveragePercent: z.number().min(0).max(100).nullable(),
  /** Taxable-revenue-weighted cost coverage percentage (0..100, 2 dp); null when taxableSalesMinor === 0. */
  revenueCostCoveragePercent: z.number().min(0).max(100).nullable(),
});
export type CogsCostMetricsDto = z.infer<typeof cogsCostMetricsSchema>;

export const cogsProfitMetricsSchema = z.object({
  /** Signed tax-exclusive gross profit on KNOWN-cost lines (knownNetTaxableRevenueMinor - netKnownCogsMinor). */
  knownGrossProfitMinor: signedPaiseSchema,
  /** Gross margin in signed basis points (2 dp * 100); null when knownNetTaxableRevenueMinor <= 0 or no known-cost activity. */
  knownGrossMarginBps: z.number().int().nullable(),
  /** Gross margin percentage (2 dp); null when knownNetTaxableRevenueMinor <= 0 or no known-cost activity. */
  knownGrossMarginPercent: z.number().nullable(),
});
export type CogsProfitMetricsDto = z.infer<typeof cogsProfitMetricsSchema>;

export const cogsSummaryResponseSchema = z.object({
  shopId: z.string(),
  period: accountabilityPeriodSchema,
  costBasis: z.literal('SALE_TIME_PURCHASE_PRICE_SNAPSHOT'),
  revenueBasis: z.literal('TAX_EXCLUSIVE'),
  hasUnknownCosts: z.boolean(),
  eligibleSaleCount: z.number().int().nonnegative(),
  voidedSaleCount: z.number().int().nonnegative(),
  eligibleReturnCount: z.number().int().nonnegative(),
  revenue: cogsRevenueMetricsSchema,
  costs: cogsCostMetricsSchema,
  profit: cogsProfitMetricsSchema,
});
export type CogsSummaryResponse = z.infer<typeof cogsSummaryResponseSchema>;

// --- Phase 22D: Real Business Intelligence Dashboard ---

export const dashboardPresetSchema = z.enum([
  'today',
  'yesterday',
  'last7',
  'last30',
  'thisMonth',
  'previousMonth',
  'custom',
]);
export type DashboardPreset = z.infer<typeof dashboardPresetSchema>;

export const dashboardQuerySchema = z.object({
  preset: dashboardPresetSchema.optional(),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

export const metricComparisonSchema = z.object({
  current: signedPaiseSchema,
  previous: signedPaiseSchema,
  absoluteDiff: signedPaiseSchema,
  /** Percentage difference rounded to 2 dp; null when previous === 0 (never Infinity). */
  percentDiff: z.number().nullable(),
});
export type MetricComparisonDto = z.infer<typeof metricComparisonSchema>;

export const dailyTrendPointSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  grossSalesMinor: paiseSchema,
  returnedSalesMinor: paiseSchema,
  netSalesMinor: signedPaiseSchema,
  completedSalesCount: z.number().int().nonnegative(),
});
export type DailyTrendPointDto = z.infer<typeof dailyTrendPointSchema>;

export const dailyPurchaseTrendPointSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totalPurchasesMinor: paiseSchema,
  invoiceCount: z.number().int().nonnegative(),
});
export type DailyPurchaseTrendPointDto = z.infer<typeof dailyPurchaseTrendPointSchema>;

export const dashboardSalesOverviewSchema = z.object({
  grossSalesMinor: paiseSchema,
  returnedSalesMinor: paiseSchema,
  netSalesMinor: signedPaiseSchema,
  grandTotalSalesMinor: paiseSchema,
  roundOffMinor: signedPaiseSchema,
  completedSalesCount: z.number().int().nonnegative(),
  voidedSalesCount: z.number().int().nonnegative(),
  averageTransactionMinor: paiseSchema.nullable(),
  collectedMinor: paiseSchema,
  cashMinor: paiseSchema,
  upiMinor: paiseSchema,
  cardMinor: paiseSchema,
  creditMinor: paiseSchema,
  pendingMinor: paiseSchema,
  refundPayoutsMinor: paiseSchema,
  khataAdjustmentsMinor: paiseSchema,
  customerAdvancesMinor: paiseSchema,
  previousPeriod: accountabilityPeriodSchema,
  previousPeriodComparison: z.object({
    grossSalesMinor: metricComparisonSchema,
    netSalesMinor: metricComparisonSchema,
    completedSalesCount: metricComparisonSchema,
    collectedMinor: metricComparisonSchema,
    creditMinor: metricComparisonSchema,
  }),
  dailyTrend: z.array(dailyTrendPointSchema),
});
export type DashboardSalesOverviewDto = z.infer<typeof dashboardSalesOverviewSchema>;

export const dashboardProfitabilitySchema = z.object({
  costBasis: z.literal('SALE_TIME_PURCHASE_PRICE_SNAPSHOT'),
  revenueBasis: z.literal('TAX_EXCLUSIVE'),
  taxableSalesMinor: paiseSchema,
  returnedTaxableMinor: signedPaiseSchema,
  netTaxableRevenueMinor: signedPaiseSchema,
  knownNetTaxableRevenueMinor: signedPaiseSchema,
  netKnownCogsMinor: signedPaiseSchema,
  knownGrossProfitMinor: signedPaiseSchema,
  knownGrossMarginBps: z.number().int().nullable(),
  knownGrossMarginPercent: z.number().nullable(),
  costCoverageBps: z.number().int().min(0).max(10_000).nullable(),
  costCoveragePercent: z.number().min(0).max(100).nullable(),
  revenueCostCoveragePercent: z.number().min(0).max(100).nullable(),
  unknownCostSalesMinor: paiseSchema,
  unknownCostLineCount: z.number().int().nonnegative(),
  totalEligibleSaleLineCount: z.number().int().nonnegative(),
  hasUnknownCosts: z.boolean(),
});
export type DashboardProfitabilityDto = z.infer<typeof dashboardProfitabilitySchema>;

export const dashboardInventoryHealthSchema = z.object({
  totalActiveProducts: z.number().int().nonnegative(),
  totalStockUnits: z.number().nonnegative(),
  lowStockCount: z.number().int().nonnegative(),
  outOfStockCount: z.number().int().nonnegative(),
  valuationLabel: z.literal('Current Product Purchase-Price Valuation'),
  totalCostValueMinor: paiseSchema,
  totalRetailValueMinor: paiseSchema,
  categoryDistribution: z.array(
    z.object({
      categoryId: z.string(),
      categoryName: z.string(),
      productCount: z.number().int().nonnegative(),
      totalUnits: z.number().nonnegative(),
      inventoryValueMinor: paiseSchema,
    }),
  ),
  lowStockPreview: z.array(
    z.object({
      productId: z.string(),
      name: z.string(),
      sku: z.string(),
      currentStock: z.number().nonnegative(),
      minStockThreshold: z.number().nonnegative(),
      status: z.enum(['LOW_STOCK', 'OUT_OF_STOCK']),
    }),
  ),
});
export type DashboardInventoryHealthDto = z.infer<typeof dashboardInventoryHealthSchema>;

export const dashboardExpiryHintItemSchema = z.object({
  grnId: z.string(),
  grnNumber: z.string(),
  productId: z.string(),
  productName: z.string(),
  sku: z.string(),
  batchNo: z.string().nullable(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  acceptedQtyMilli: z.number().int().nonnegative(),
  isExpired: z.boolean(),
});
export type DashboardExpiryHintItemDto = z.infer<typeof dashboardExpiryHintItemSchema>;

export const dashboardExpiryHintsSchema = z.object({
  label: z.literal('Recorded GRN expiry hints (not verified shelf-stock expiry)'),
  leadDays: z.number().int().positive(),
  expiredHintCount: z.number().int().nonnegative(),
  expiringSoonHintCount: z.number().int().nonnegative(),
  hints: z.array(dashboardExpiryHintItemSchema),
});
export type DashboardExpiryHintsDto = z.infer<typeof dashboardExpiryHintsSchema>;

export const dashboardPurchasesOverviewSchema = z.object({
  financialYear: z.string(),
  fyTotalPurchasesMinor: paiseSchema,
  periodPurchasesMinor: paiseSchema,
  periodInvoiceCount: z.number().int().nonnegative(),
  outstandingDuesMinor: signedPaiseSchema,
  pendingPoCount: z.number().int().nonnegative(),
  awaitingDeliveryCount: z.number().int().nonnegative(),
  overdueInvoiceCount: z.number().int().nonnegative(),
  topSuppliers: z.array(
    z.object({
      supplierId: z.string(),
      businessName: z.string(),
      totalPurchasesMinor: paiseSchema,
    }),
  ),
  dailyTrend: z.array(dailyPurchaseTrendPointSchema),
});
export type DashboardPurchasesOverviewDto = z.infer<typeof dashboardPurchasesOverviewSchema>;

export const dashboardCustomersOverviewSchema = z.object({
  totalCustomers: z.number().int().nonnegative(),
  activeCustomers: z.number().int().nonnegative(),
  creditEnabledCustomers: z.number().int().nonnegative(),
  newCustomersInPeriod: z.number().int().nonnegative(),
  grossOutstandingReceivablesMinor: paiseSchema,
  overdueReceivablesMinor: paiseSchema,
  customersWithDuesCount: z.number().int().nonnegative(),
  customersWithOverdueCount: z.number().int().nonnegative(),
  totalUnallocatedAdvanceMinor: paiseSchema,
  agingBuckets: z.object({
    currentMinor: paiseSchema,
    days1to30Minor: paiseSchema,
    days31to60Minor: paiseSchema,
    days61to90Minor: paiseSchema,
    days90PlusMinor: paiseSchema,
  }),
  insightsPreview: z.array(
    z.object({
      type: z.string(),
      severity: z.enum(['INFO', 'WARNING', 'CRITICAL']),
      customerId: z.string(),
      customerName: z.string(),
      amountMinor: paiseSchema,
      summary: z.string(),
    }),
  ),
});
export type DashboardCustomersOverviewDto = z.infer<typeof dashboardCustomersOverviewSchema>;

export const dashboardStaffOverviewSchema = z.object({
  hasUnattributedActivity: z.boolean(),
  activeActorsCount: z.number().int().nonnegative(),
  topActorsPreview: z.array(
    z.object({
      userId: z.string().nullable(),
      displayName: z.string(),
      role: z.string().nullable(),
      completedSalesCount: z.number().int().nonnegative(),
      grossSalesMinor: paiseSchema,
      collectedMinor: paiseSchema,
      creditMinor: paiseSchema,
      isUnattributed: z.boolean(),
    }),
  ),
});
export type DashboardStaffOverviewDto = z.infer<typeof dashboardStaffOverviewSchema>;

export const dashboardAlertItemSchema = z.object({
  code: z.enum([
    'OUT_OF_STOCK',
    'LOW_STOCK',
    'GRN_EXPIRY_HINT',
    'OVERDUE_RECEIVABLES',
    'OVERDUE_SUPPLIER_INVOICES',
    'UNKNOWN_COGS_COVERAGE',
  ]),
  severity: z.enum(['INFO', 'WARNING', 'CRITICAL']),
  title: z.string(),
  count: z.number().int().nonnegative(),
  amountMinor: paiseSchema.optional(),
});
export type DashboardAlertItemDto = z.infer<typeof dashboardAlertItemSchema>;

export const dashboardFullResponseSchema = z.object({
  shopId: z.string(),
  accessTier: z.literal('FULL'),
  preset: dashboardPresetSchema,
  period: accountabilityPeriodSchema,
  generatedAt: z.iso.datetime(),
  sales: dashboardSalesOverviewSchema,
  profitability: dashboardProfitabilitySchema,
  inventory: dashboardInventoryHealthSchema,
  expiryHints: dashboardExpiryHintsSchema,
  purchases: dashboardPurchasesOverviewSchema,
  customers: dashboardCustomersOverviewSchema,
  staff: dashboardStaffOverviewSchema,
  alerts: z.array(dashboardAlertItemSchema),
});
export type DashboardFullResponse = z.infer<typeof dashboardFullResponseSchema>;

export const dashboardCashierResponseSchema = z
  .object({
    shopId: z.string(),
    accessTier: z.literal('CASHIER_LIMITED'),
    preset: dashboardPresetSchema,
    period: accountabilityPeriodSchema,
    generatedAt: z.iso.datetime(),
    ownSales: z.object({
      completedSalesCount: z.number().int().nonnegative(),
      grossSalesMinor: paiseSchema,
      collectedMinor: paiseSchema,
      creditMinor: paiseSchema,
      pendingMinor: paiseSchema,
    }),
    inventoryStatus: z.object({
      totalActiveProducts: z.number().int().nonnegative(),
      lowStockCount: z.number().int().nonnegative(),
      outOfStockCount: z.number().int().nonnegative(),
    }),
    alerts: z.array(
      z.object({
        code: z.enum(['OUT_OF_STOCK', 'LOW_STOCK']),
        severity: z.enum(['INFO', 'WARNING', 'CRITICAL']),
        title: z.string(),
        count: z.number().int().nonnegative(),
      }),
    ),
  })
  .strict();
export type DashboardCashierResponse = z.infer<typeof dashboardCashierResponseSchema>;

export const dashboardResponseSchema = z.discriminatedUnion('accessTier', [
  dashboardFullResponseSchema,
  dashboardCashierResponseSchema,
]);
export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;
