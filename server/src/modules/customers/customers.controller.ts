import type { Request, Response } from 'express';
import {
  requiredIdempotencyKeySchema,
  type AllocateCustomerAdvanceRequest,
  type CreateCustomerAdjustmentRequest,
  type CreateCustomerPaymentRequest,
  type CreateCustomerReminderDraftRequest,
  type CreateCustomerRequest,
  type CreateManualUdhaarRequest,
  type CreateOpeningJamaRequest,
  type MarkCustomerReminderSentRequest,
  type ReverseCustomerPaymentRequest,
  type ShopRole,
  type UpdateCustomerCreditLimitRequest,
  type UpdateCustomerRequest,
  type UpdateShopCreditPolicyRequest,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import {
  createCustomerAdjustment,
  listCustomerAdjustments,
} from './customers-adjustments.service.js';
import {
  getCustomerAgingReport,
  getCustomerInsights,
  getCustomerOverview,
} from './customers-aging.service.js';
import {
  exportCustomerStatementCsv,
  getCustomerLedger,
  getCustomerStatement,
} from './customers-ledger.service.js';
import {
  allocateCustomerPaymentAdvance,
  createOpeningJama,
  getCustomerAdvances,
  getCustomerPaymentById,
  listCustomerPayments,
  recordCustomerPayment,
} from './customers-payments.service.js';
import {
  createManualUdhaar,
  getCustomerReceivableById,
  listCustomerReceivables,
} from './customers-receivables.service.js';
import {
  createCustomerReminderDraft,
  listCustomerReminderHistory,
  listEligibleReminderCustomers,
  markCustomerReminderSent,
} from './customers-reminders.service.js';
import { reverseCustomerPayment } from './customers-reversals.service.js';
import {
  archiveCustomer,
  createCustomer,
  getCustomerById,
  getCustomerCreditSettings,
  getCustomerSummary,
  getShopCreditPolicy,
  listCustomers,
  updateCustomer,
  updateCustomerCreditLimit,
  updateShopCreditPolicy,
} from './customers.service.js';

function requireTenant(req: Request): { shopId: string; role: ShopRole } {
  if (!req.tenant) {
    throw new AppError('Tenant membership required.', 403, 'MEMBERSHIP_REQUIRED');
  }
  return { shopId: req.tenant.shopId, role: req.tenant.role };
}

function requireUserId(req: Request): string {
  if (!req.auth) {
    throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
  }
  return req.auth.userId;
}

// --- Shop Credit Policy ---

export async function getShopCreditPolicyHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const policy = await getShopCreditPolicy(shopId, userId);
  res.status(200).json({ policy });
}

export async function updateShopCreditPolicyHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const policy = await updateShopCreditPolicy(
    shopId,
    userId,
    req.body as UpdateShopCreditPolicyRequest,
  );
  res.status(200).json({ policy });
}

// --- Customer Management ---

export async function listCustomersHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await listCustomers(shopId, userId, {
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    segment: typeof req.query.segment === 'string' ? req.query.segment : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    includeArchived: req.query.includeArchived === 'true',
    hasDues: req.query.hasDues === 'true',
    overdue: req.query.overdue === 'true',
    sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

function resolveRequiredIdempotencyKey(req: Request, bodyKey: string | undefined): string {
  const headerVal = req.header('Idempotency-Key')?.trim();
  const candidate = headerVal || bodyKey?.trim();
  const parsed = requiredIdempotencyKeySchema.safeParse(candidate);
  if (!parsed.success) {
    throw new AppError(
      parsed.error.issues[0]?.message ?? 'Valid Idempotency-Key is required.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return parsed.data;
}

export async function createCustomerHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateCustomerRequest;
  const headerKey = req.header('Idempotency-Key')?.trim();
  const result = await createCustomer(shopId, userId, role, {
    ...body,
    idempotencyKey: headerKey || body.idempotencyKey,
  });
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(result.replayed ? 200 : 201).json({
    customer: result.customer,
    duplicatePhoneMatches: result.duplicatePhoneMatches,
  });
}

export async function getCustomerHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await getCustomerById(shopId, userId, String(req.params.customerId));
  res.status(200).json(result);
}

export async function getCustomerSummaryHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const summary = await getCustomerSummary(shopId, userId, String(req.params.customerId));
  res.status(200).json({ summary });
}

export async function getCustomerCreditSettingsHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const settings = await getCustomerCreditSettings(shopId, userId, String(req.params.customerId));
  res.status(200).json({ settings });
}

export async function updateCustomerHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await updateCustomer(
    shopId,
    userId,
    String(req.params.customerId),
    req.body as UpdateCustomerRequest,
  );
  res.status(200).json(result);
}

export async function updateCustomerCreditLimitHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await updateCustomerCreditLimit(
    shopId,
    userId,
    String(req.params.customerId),
    req.body as UpdateCustomerCreditLimitRequest,
  );
  res.status(200).json(result);
}

export async function archiveCustomerHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await archiveCustomer(shopId, userId, String(req.params.customerId));
  res.status(200).json(result);
}

// --- Receivables & Standalone Manual Udhaar (Checkpoint 19C.2) ---

export async function listCustomerReceivablesHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await listCustomerReceivables(shopId, String(req.params.customerId), {
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    sourceType: typeof req.query.sourceType === 'string' ? req.query.sourceType : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function getCustomerReceivableHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const receivable = await getCustomerReceivableById(
    shopId,
    String(req.params.customerId),
    String(req.params.receivableId),
  );
  res.status(200).json({ receivable });
}

export async function createManualUdhaarHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateManualUdhaarRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const result = await createManualUdhaar(shopId, String(req.params.customerId), userId, {
    ...body,
    idempotencyKey,
  });
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(result.replayed ? 200 : 201).json(result);
}

// --- Customer Collections, Opening Jama & Advance Allocation (Checkpoint 19C.3) ---

export async function listShopPaymentsHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await listCustomerPayments(shopId, {
    customerId: typeof req.query.customerId === 'string' ? req.query.customerId : undefined,
    method: typeof req.query.method === 'string' ? req.query.method : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    verificationSource:
      typeof req.query.verificationSource === 'string' ? req.query.verificationSource : undefined,
    fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
    toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    excludeNonCollections: req.query.excludeNonCollections === 'true',
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function listCustomerPaymentsHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await listCustomerPayments(shopId, {
    customerId: String(req.params.customerId),
    method: typeof req.query.method === 'string' ? req.query.method : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    verificationSource:
      typeof req.query.verificationSource === 'string' ? req.query.verificationSource : undefined,
    fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
    toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    excludeNonCollections: req.query.excludeNonCollections === 'true',
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function getCustomerPaymentHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await getCustomerPaymentById(
    shopId,
    String(req.params.customerId),
    String(req.params.paymentId),
  );
  res.status(200).json(result);
}

export async function recordCustomerPaymentHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateCustomerPaymentRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const result = await recordCustomerPayment(shopId, String(req.params.customerId), userId, {
    ...body,
    idempotencyKey,
  });
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(result.replayed ? 200 : 201).json(result);
}

export async function allocateCustomerAdvanceHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as AllocateCustomerAdvanceRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const result = await allocateCustomerPaymentAdvance(
    shopId,
    String(req.params.customerId),
    String(req.params.paymentId),
    userId,
    {
      ...body,
      idempotencyKey,
    },
  );
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(result.replayed ? 200 : 201).json(result);
}

export async function getCustomerAdvancesHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await getCustomerAdvances(shopId, String(req.params.customerId));
  res.status(200).json(result);
}

export async function createOpeningJamaHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateOpeningJamaRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const result = await createOpeningJama(shopId, String(req.params.customerId), userId, {
    ...body,
    idempotencyKey,
  });
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(result.replayed ? 200 : 201).json(result);
}

// --- Owner-Only Customer Payment Reversals (Checkpoint 19C.4) ---

export async function reverseCustomerPaymentHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as ReverseCustomerPaymentRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const result = await reverseCustomerPayment(
    shopId,
    String(req.params.customerId),
    String(req.params.paymentId),
    userId,
    role,
    {
      ...body,
      idempotencyKey,
    },
  );
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(200).json(result);
}

// --- Owner-Only Manual Customer Credit/Debit Adjustments (Checkpoint 19C.5) ---

export async function createCustomerAdjustmentHandler(req: Request, res: Response): Promise<void> {
  const { shopId, role } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateCustomerAdjustmentRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const result = await createCustomerAdjustment(
    shopId,
    String(req.params.customerId),
    userId,
    role,
    {
      ...body,
      idempotencyKey,
    },
  );
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(result.replayed ? 200 : 201).json(result);
}

export async function listCustomerAdjustmentsHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await listCustomerAdjustments(shopId, String(req.params.customerId), {
    direction: typeof req.query.direction === 'string' ? req.query.direction : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

// --- Unified Customer Ledger, Statements & Formula-Safe CSV Export (Checkpoint 19C.6) ---

export async function getCustomerLedgerHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await getCustomerLedger(shopId, String(req.params.customerId), userId, {
    fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
    toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    entryType: typeof req.query.entryType === 'string' ? req.query.entryType : undefined,
    direction: typeof req.query.direction === 'string' ? req.query.direction : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 50,
  });
  res.status(200).json(result);
}

export async function getCustomerStatementHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await getCustomerStatement(shopId, String(req.params.customerId), userId, {
    fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
    toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
  });
  res.status(200).json(result);
}

export async function exportCustomerStatementCsvHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const { filename, csv } = await exportCustomerStatementCsv(
    shopId,
    String(req.params.customerId),
    userId,
    {
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    },
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(csv);
}

// --- Customer Receivable Aging, Overview KPIs & Rule-Based Insights (Checkpoint 19C.7) ---

export async function getCustomerAgingReportHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await getCustomerAgingReport(shopId, {
    asOfDate: typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    overdueOnly: req.query.overdueOnly === 'true',
    bucket: typeof req.query.bucket === 'string' ? req.query.bucket : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function getCustomerOverviewHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await getCustomerOverview(shopId, userId, {
    asOfDate: typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined,
  });
  res.status(200).json(result);
}

export async function getCustomerInsightsHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const result = await getCustomerInsights(shopId, userId, {
    asOfDate: typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined,
    severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
    type: typeof req.query.type === 'string' ? req.query.type : undefined,
    limit: req.query.limit ? Number(req.query.limit) : 50,
  });
  res.status(200).json(result);
}

// --- Customer Reminders & WhatsApp Draft Workflows (Checkpoint 19C.8) ---

export async function listEligibleRemindersHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await listEligibleReminderCustomers(shopId, {
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    asOfDate: typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined,
    upcomingWindowDays:
      req.query.upcomingWindowDays !== undefined ? Number(req.query.upcomingWindowDays) : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function createCustomerReminderDraftHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as CreateCustomerReminderDraftRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const result = await createCustomerReminderDraft(shopId, String(req.params.customerId), userId, {
    ...body,
    idempotencyKey,
  });
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(result.replayed ? 200 : 201).json(result);
}

export async function listCustomerRemindersHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const result = await listCustomerReminderHistory(shopId, String(req.params.customerId), {
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.status(200).json(result);
}

export async function markCustomerReminderSentHandler(req: Request, res: Response): Promise<void> {
  const { shopId } = requireTenant(req);
  const userId = requireUserId(req);
  const body = req.body as MarkCustomerReminderSentRequest;
  const idempotencyKey = resolveRequiredIdempotencyKey(req, body.idempotencyKey);
  const result = await markCustomerReminderSent(
    shopId,
    String(req.params.customerId),
    String(req.params.reminderId),
    userId,
    {
      ...body,
      idempotencyKey,
    },
  );
  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }
  res.status(result.replayed ? 200 : 201).json(result);
}
