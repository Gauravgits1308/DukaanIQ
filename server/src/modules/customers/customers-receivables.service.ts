import mongoose, { type ClientSession } from 'mongoose';
import type {
  CreateManualUdhaarRequest,
  CustomerCreditEligibilityDto,
  CustomerLedgerEntryDto,
  CustomerLedgerEntryType,
  CustomerLedgerSourceDocType,
  CustomerReceivableDto,
  CustomerReceivableSourceType,
  ShopCreditPolicyDto,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { runInStrictTransaction } from '../inventory/inventory.service.js';
import { hashRequestPayload } from '../purchases/purchases.helpers.js';
import { UserModel } from '../users/user.model.js';
import {
  calculateCustomerAgingMetrics,
  deriveCustomerDueDate,
  evaluateCreditEligibility,
  getIndianFinancialYearCode,
  type CreditEligibilityEvaluation,
} from './calculations.js';
import { CustomerModel, type CustomerDocument } from './customer.model.js';
import {
  CustomerLedgerEntryModel,
  type CustomerLedgerEntryDocument,
} from './customerLedgerEntry.model.js';
import { CustomerPaymentModel } from './customerPayment.model.js';
import {
  CustomerReceivableModel,
  type CustomerReceivableDocument,
} from './customerReceivable.model.js';
import { ensureShopCreditPolicy } from './customers.service.js';
import { lockCustomerInSession, nextCustomerDocNumber } from './integrity.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function todayIstDateOnly(now = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function assertObjectId(id: string, label: string): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`${label} not found in this shop.`, 404, 'NOT_FOUND');
  }
  return new mongoose.Types.ObjectId(id);
}

function toReceivableDto(
  doc: CustomerReceivableDocument,
  asOfDate: string,
  overrideApprovedByName: string | null = null,
): CustomerReceivableDto {
  const aging = calculateCustomerAgingMetrics({
    issueDate: doc.issueDate,
    dueDate: doc.dueDate,
    creditPeriodDays: 0,
    asOfDate,
  });

  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    customerId: doc.customerId.toString(),
    receivableNumber: doc.receivableNumber,
    sourceType: doc.sourceType,
    sourceDocId: doc.sourceDocId ? doc.sourceDocId.toString() : null,
    invoiceNumber: doc.invoiceNumber ?? null,
    issueDate: doc.issueDate,
    dueDate: doc.dueDate,
    principalMinor: doc.principalMinor,
    paidMinor: doc.paidMinor,
    returnedMinor: doc.returnedMinor,
    adjustedDownMinor: doc.adjustedDownMinor,
    outstandingMinor: doc.outstandingMinor,
    status: doc.status,
    overrideApprovedByName,
    overrideReason: doc.overrideReason ?? null,
    reason: doc.reason ?? null,
    notes: doc.notes ?? null,
    daysPastDue: doc.outstandingMinor > 0 ? aging.daysPastDue : 0,
    invoiceAgeDays: aging.invoiceAgeDays,
    createdAt: doc.createdAt.toISOString(),
  };
}

function toLedgerEntryDto(
  doc: CustomerLedgerEntryDocument,
  runningBalanceMinor: number,
  createdByName: string,
): CustomerLedgerEntryDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    customerId: doc.customerId.toString(),
    entryType: doc.entryType,
    direction: doc.direction,
    signedAmountMinor: doc.signedAmountMinor,
    runningBalanceMinor,
    currency: 'INR',
    entryDate: doc.entryDate,
    sourceDocType: doc.sourceDocType,
    sourceDocId: doc.sourceDocId.toString(),
    sourceDocRef: doc.sourceDocRef,
    notes: doc.notes ?? null,
    createdByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

async function computeRunningBalanceForEntry(
  shopObjId: mongoose.Types.ObjectId,
  customerObjId: mongoose.Types.ObjectId,
  session?: ClientSession,
): Promise<number> {
  const opt = session ? { session } : undefined;
  const entries = await CustomerLedgerEntryModel.find(
    { shopId: shopObjId, customerId: customerObjId },
    { signedAmountMinor: 1 },
    opt,
  ).lean();
  return entries.reduce((acc, e) => acc + e.signedAmountMinor, 0);
}

/**
 * Shared credit-eligibility evaluation inside an active MongoDB transaction.
 * Used by standalone manual Udhaar (19C.2) and future POS CREDIT/SPLIT checkout (19C.4).
 *
 * Rules enforced:
 * - Gross exposure = SUM(open/partially-paid receivable outstandingMinor).
 *   Unallocated advances DO NOT free credit limit.
 * - null credit limit is NOT unlimited (blocked with CREDIT_LIMIT_NOT_CONFIGURED).
 * - 0 credit limit blocks credit (CREDIT_LIMIT_EXCEEDED).
 * - ARCHIVED -> 409 CUSTOMER_ARCHIVED; ON_HOLD -> 409 CREDIT_DISABLED.
 * - Override workflow is NOT implemented in 19C.2; violations return domain errors.
 */
export async function evaluateCustomerCreditInSession(args: {
  shopId: mongoose.Types.ObjectId;
  customer: CustomerDocument;
  policy: ShopCreditPolicyDto;
  requestedCreditMinor: number;
  asOfDate: string;
  session: ClientSession;
}): Promise<CreditEligibilityEvaluation> {
  if (!args.session.inTransaction()) {
    throw new AppError(
      'Credit eligibility check must execute inside an active MongoDB transaction.',
      500,
      'TRANSACTIONS_REQUIRED',
    );
  }
  if (args.customer.status === 'ARCHIVED') {
    throw new AppError('Archived customers cannot receive new credit.', 409, 'CUSTOMER_ARCHIVED');
  }
  if (args.customer.status === 'ON_HOLD') {
    throw new AppError(
      'Customer account is on hold and cannot receive new credit.',
      409,
      'CREDIT_DISABLED',
    );
  }

  const [openRecs, openAdvances] = await Promise.all([
    CustomerReceivableModel.find(
      {
        shopId: args.shopId,
        customerId: args.customer._id,
        status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
        outstandingMinor: { $gt: 0 },
      },
      { issueDate: 1, dueDate: 1, outstandingMinor: 1 },
      { session: args.session },
    ).lean(),
    CustomerPaymentModel.find(
      {
        shopId: args.shopId,
        customerId: args.customer._id,
        status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
        unallocatedAdvanceMinor: { $gt: 0 },
      },
      { unallocatedAdvanceMinor: 1 },
      { session: args.session },
    ).lean(),
  ]);

  const evaluation = evaluateCreditEligibility({
    creditEnabled: args.customer.creditEnabled,
    customerCreditLimitMinor: args.customer.creditLimitMinor ?? null,
    shopDefaultCreditLimitMinor: args.policy.defaultCreditLimitMinor,
    customerCreditPeriodDays: args.customer.creditPeriodDays ?? null,
    shopDefaultCreditPeriodDays: args.policy.defaultCreditPeriodDays,
    overdueGraceDays: args.policy.overdueGraceDays,
    overdueAction: args.policy.overdueAction,
    limitExceededAction: args.policy.limitExceededAction,
    asOfDate: args.asOfDate,
    openReceivables: openRecs,
    unallocatedAdvancesMinor: openAdvances.map((a) => a.unallocatedAdvanceMinor),
    requestedCreditMinor: args.requestedCreditMinor,
  });

  if (!evaluation.allowedWithoutOverride) {
    if (evaluation.blockCode === 'CREDIT_DISABLED') {
      throw new AppError(
        evaluation.blockMessage ?? 'Khata credit is disabled for this customer.',
        403,
        'CREDIT_DISABLED',
      );
    }
    if (evaluation.blockCode === 'CUSTOMER_OVERDUE_BLOCKED') {
      throw new AppError(
        evaluation.blockMessage ??
          'Customer has overdue Khata receivables. Override workflow is not enabled in this checkpoint.',
        409,
        'CUSTOMER_OVERDUE_BLOCKED',
      );
    }
    if (evaluation.blockCode === 'CREDIT_LIMIT_NOT_CONFIGURED') {
      throw new AppError(
        evaluation.blockMessage ??
          'No credit limit is configured for this customer. Configure a credit limit before extending credit.',
        409,
        'CREDIT_LIMIT_NOT_CONFIGURED',
      );
    }
    throw new AppError(
      evaluation.blockMessage ??
        'Requested credit exceeds available credit limit. Override workflow is not enabled in this checkpoint.',
      409,
      'CREDIT_LIMIT_EXCEEDED',
    );
  }

  return evaluation;
}

export interface CreateReceivableWithLedgerArgs {
  shopId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  sourceType: CustomerReceivableSourceType;
  sourceDocId: mongoose.Types.ObjectId | null;
  invoiceNumber?: string | null;
  issueDate: string;
  dueDate: string;
  principalMinor: number;
  reason?: string | null;
  notes?: string | null;
  idempotencyKey: string;
  requestHash: string;
  actorUserId: mongoose.Types.ObjectId;
  session: ClientSession;
}

/**
 * Reusable atomic primitive that creates a CustomerReceivable and its matching
 * append-only DEBIT_RECEIVABLE CustomerLedgerEntry inside one active transaction.
 */
export async function createReceivableWithLedgerInSession(
  args: CreateReceivableWithLedgerArgs,
): Promise<{
  receivable: CustomerReceivableDocument;
  ledgerEntry: CustomerLedgerEntryDocument;
  replayed: boolean;
}> {
  if (!args.session.inTransaction()) {
    throw new AppError(
      'Receivable creation must execute inside an active MongoDB transaction.',
      500,
      'TRANSACTIONS_REQUIRED',
    );
  }

  const prior = await CustomerReceivableModel.findOne(
    { shopId: args.shopId, idempotencyKey: args.idempotencyKey },
    null,
    { session: args.session },
  ).lean();

  if (prior) {
    if (prior.requestHash !== args.requestHash) {
      throw new AppError(
        'This idempotency key was already used for a different receivable payload.',
        409,
        'IDEMPOTENCY_KEY_REUSED',
      );
    }
    const priorLedger = await CustomerLedgerEntryModel.findOne(
      {
        shopId: args.shopId,
        sourceDocId:
          args.sourceType === 'SALE' ||
          args.sourceType === 'OPENING_BALANCE' ||
          args.sourceType === 'CREDIT_ADJUSTMENT'
            ? (prior.sourceDocId ?? prior._id)
            : prior._id,
        entryType:
          args.sourceType === 'OPENING_BALANCE'
            ? 'OPENING_BALANCE'
            : args.sourceType === 'CREDIT_ADJUSTMENT'
              ? 'CREDIT_ADJUSTMENT'
              : 'CREDIT_SALE',
      },
      null,
      { session: args.session },
    ).lean();
    return {
      receivable: prior as CustomerReceivableDocument,
      ledgerEntry: priorLedger as CustomerLedgerEntryDocument,
      replayed: true,
    };
  }

  const fy = getIndianFinancialYearCode(new Date(`${args.issueDate}T12:00:00+05:30`));
  const receivableNumber = await nextCustomerDocNumber({
    shopId: args.shopId,
    financialYear: fy,
    prefix: 'REC',
    session: args.session,
  });

  const [createdRec] = await CustomerReceivableModel.create(
    [
      {
        shopId: args.shopId,
        customerId: args.customerId,
        receivableNumber,
        sourceType: args.sourceType,
        sourceDocId: args.sourceDocId,
        invoiceNumber: args.invoiceNumber ?? null,
        issueDate: args.issueDate,
        dueDate: args.dueDate,
        principalMinor: args.principalMinor,
        paidMinor: 0,
        returnedMinor: 0,
        adjustedDownMinor: 0,
        outstandingMinor: args.principalMinor,
        status: 'OPEN',
        overrideApprovedBy: null,
        overrideReason: null,
        reason: args.reason ?? null,
        notes: args.notes ?? null,
        idempotencyKey: args.idempotencyKey,
        requestHash: args.requestHash,
        createdBy: args.actorUserId,
      },
    ],
    { session: args.session },
  );

  if (!createdRec) {
    throw new Error('Failed to create customer receivable.');
  }

  let entryType: CustomerLedgerEntryType;
  let sourceDocType: CustomerLedgerSourceDocType;
  let ledgerSourceDocId: mongoose.Types.ObjectId;
  let sourceDocRef: string;

  if (args.sourceType === 'OPENING_BALANCE') {
    entryType = 'OPENING_BALANCE';
    sourceDocType = 'CUSTOMER';
    ledgerSourceDocId = args.sourceDocId ?? args.customerId;
    sourceDocRef = receivableNumber;
  } else if (args.sourceType === 'SALE') {
    entryType = 'CREDIT_SALE';
    sourceDocType = 'SALE';
    ledgerSourceDocId = args.sourceDocId ?? createdRec._id;
    sourceDocRef = args.invoiceNumber ?? receivableNumber;
  } else if (args.sourceType === 'CREDIT_ADJUSTMENT') {
    entryType = 'CREDIT_ADJUSTMENT';
    sourceDocType = 'CUSTOMER_ADJUSTMENT';
    ledgerSourceDocId = args.sourceDocId ?? createdRec._id;
    sourceDocRef = receivableNumber;
  } else {
    entryType = 'CREDIT_SALE';
    sourceDocType = 'CUSTOMER_RECEIVABLE';
    ledgerSourceDocId = createdRec._id;
    sourceDocRef = args.invoiceNumber ?? receivableNumber;
  }

  const [createdLedger] = await CustomerLedgerEntryModel.create(
    [
      {
        shopId: args.shopId,
        customerId: args.customerId,
        entryType,
        direction: 'DEBIT_RECEIVABLE',
        signedAmountMinor: args.principalMinor,
        currency: 'INR',
        entryDate: args.issueDate,
        sourceDocType,
        sourceDocId: ledgerSourceDocId,
        sourceDocRef,
        notes: args.reason ?? args.notes ?? null,
        createdBy: args.actorUserId,
      },
    ],
    { session: args.session },
  );

  if (!createdLedger) {
    throw new Error('Failed to create customer ledger entry.');
  }

  return {
    receivable: createdRec.toObject() as CustomerReceivableDocument,
    ledgerEntry: createdLedger.toObject() as CustomerLedgerEntryDocument,
    replayed: false,
  };
}

// --- Standalone Manual Udhaar (Approved Decision #1) ---

export async function createManualUdhaar(
  shopId: string,
  customerId: string,
  actorUserId: string,
  input: CreateManualUdhaarRequest,
): Promise<{
  receivable: CustomerReceivableDto;
  ledgerEntry: CustomerLedgerEntryDto;
  credit: CustomerCreditEligibilityDto;
  replayed: boolean;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const actorObjId = assertObjectId(actorUserId, 'User');

  // Initialize default shop policy OUTSIDE the transaction to prevent E11000 aborts.
  const policy = await ensureShopCreditPolicy(shopObjId, actorObjId);

  if (!policy.allowStandaloneManualUdhaar) {
    throw new AppError(
      'Standalone manual Udhaar is disabled for this shop. Only the shop owner can enable it in credit policy.',
      403,
      'MANUAL_UDHAAR_DISABLED',
    );
  }

  const asOfDate = todayIstDateOnly();
  const issueDate = input.issueDate ?? asOfDate;
  const requestHash = hashRequestPayload({
    customerId: customerObjId.toString(),
    amountMinor: input.amountMinor,
    issueDate,
    dueDate: input.dueDate ?? null,
    referenceInvoiceNumber: input.referenceInvoiceNumber ?? null,
    reason: input.reason,
    notes: input.notes ?? null,
  });

  let txResult: {
    receivable: CustomerReceivableDocument;
    ledgerEntry: CustomerLedgerEntryDocument;
    replayed: boolean;
    creditAfter: CustomerCreditEligibilityDto;
    runningBalance: number;
  };

  try {
    txResult = await runInStrictTransaction(async (session) => {
      // Idempotency replay check BEFORE credit-limit check (so retrying the final
      // rupee of a limit-filling request replays 200 instead of falsely hitting 409!).
      const existingByKey = await CustomerReceivableModel.findOne(
        { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
        null,
        { session },
      ).lean();

      if (existingByKey) {
        if (existingByKey.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different manual Udhaar payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const customer = await CustomerModel.findOne(
          { _id: existingByKey.customerId, shopId: shopObjId },
          null,
          { session },
        ).lean();
        if (!customer || customer._id.toString() !== customerObjId.toString()) {
          throw new AppError(
            'This idempotency key was already used for a different customer.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const ledger = await CustomerLedgerEntryModel.findOne(
          {
            shopId: shopObjId,
            sourceDocType: 'CUSTOMER_RECEIVABLE',
            sourceDocId: existingByKey._id,
            entryType: 'CREDIT_SALE',
          },
          null,
          { session },
        ).lean();
        const [openRecs, openAdvs, runningBalance] = await Promise.all([
          CustomerReceivableModel.find(
            {
              shopId: shopObjId,
              customerId: customerObjId,
              status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
              outstandingMinor: { $gt: 0 },
            },
            { issueDate: 1, dueDate: 1, outstandingMinor: 1 },
            { session },
          ).lean(),
          CustomerPaymentModel.find(
            {
              shopId: shopObjId,
              customerId: customerObjId,
              status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
              unallocatedAdvanceMinor: { $gt: 0 },
            },
            { unallocatedAdvanceMinor: 1 },
            { session },
          ).lean(),
          computeRunningBalanceForEntry(shopObjId, customerObjId, session),
        ]);
        const afterEval = evaluateCreditEligibility({
          creditEnabled: customer.creditEnabled,
          customerCreditLimitMinor: customer.creditLimitMinor ?? null,
          shopDefaultCreditLimitMinor: policy.defaultCreditLimitMinor,
          customerCreditPeriodDays: customer.creditPeriodDays ?? null,
          shopDefaultCreditPeriodDays: policy.defaultCreditPeriodDays,
          overdueGraceDays: policy.overdueGraceDays,
          overdueAction: policy.overdueAction,
          limitExceededAction: policy.limitExceededAction,
          asOfDate,
          openReceivables: openRecs,
          unallocatedAdvancesMinor: openAdvs.map((a) => a.unallocatedAdvanceMinor),
          requestedCreditMinor: 0,
        });
        return {
          receivable: existingByKey as CustomerReceivableDocument,
          ledgerEntry: ledger as CustomerLedgerEntryDocument,
          replayed: true,
          creditAfter: afterEval.eligibility,
          runningBalance,
        };
      }

      const customer = await lockCustomerInSession({
        shopId: shopObjId,
        customerId: customerObjId,
        session,
      });

      const creditEval = await evaluateCustomerCreditInSession({
        shopId: shopObjId,
        customer,
        policy,
        requestedCreditMinor: input.amountMinor,
        asOfDate,
        session,
      });

      const dueDate = deriveCustomerDueDate({
        issueDate,
        dueDate: input.dueDate ?? null,
        creditPeriodDays: creditEval.eligibility.effectiveCreditPeriodDays,
      });

      const created = await createReceivableWithLedgerInSession({
        shopId: shopObjId,
        customerId: customerObjId,
        sourceType: 'MANUAL_UDHAAR',
        sourceDocId: null,
        invoiceNumber: input.referenceInvoiceNumber ?? null,
        issueDate,
        dueDate,
        principalMinor: input.amountMinor,
        reason: input.reason,
        notes: input.notes ?? null,
        idempotencyKey: input.idempotencyKey,
        requestHash,
        actorUserId: actorObjId,
        session,
      });

      const [openRecs, openAdvs, runningBalance] = await Promise.all([
        CustomerReceivableModel.find(
          {
            shopId: shopObjId,
            customerId: customerObjId,
            status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
            outstandingMinor: { $gt: 0 },
          },
          { issueDate: 1, dueDate: 1, outstandingMinor: 1 },
          { session },
        ).lean(),
        CustomerPaymentModel.find(
          {
            shopId: shopObjId,
            customerId: customerObjId,
            status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
            unallocatedAdvanceMinor: { $gt: 0 },
          },
          { unallocatedAdvanceMinor: 1 },
          { session },
        ).lean(),
        computeRunningBalanceForEntry(shopObjId, customerObjId, session),
      ]);

      const afterEval = evaluateCreditEligibility({
        creditEnabled: customer.creditEnabled,
        customerCreditLimitMinor: customer.creditLimitMinor ?? null,
        shopDefaultCreditLimitMinor: policy.defaultCreditLimitMinor,
        customerCreditPeriodDays: customer.creditPeriodDays ?? null,
        shopDefaultCreditPeriodDays: policy.defaultCreditPeriodDays,
        overdueGraceDays: policy.overdueGraceDays,
        overdueAction: policy.overdueAction,
        limitExceededAction: policy.limitExceededAction,
        asOfDate,
        openReceivables: openRecs,
        unallocatedAdvancesMinor: openAdvs.map((a) => a.unallocatedAdvanceMinor),
        requestedCreditMinor: 0,
      });

      return {
        ...created,
        creditAfter: afterEval.eligibility,
        runningBalance,
      };
    });
  } catch (error) {
    // Handle concurrent duplicate idempotencyKey race OUTSIDE the aborted transaction.
    if ((error as { code?: number })?.code === 11000) {
      const winner = await CustomerReceivableModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (winner.requestHash !== requestHash) {
          throw new AppError(
            'This idempotency key was already used for a different manual Udhaar payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const [customer, ledger, openRecs, openAdvs, runningBalance] = await Promise.all([
          CustomerModel.findOne({ _id: customerObjId, shopId: shopObjId }).lean(),
          CustomerLedgerEntryModel.findOne({
            shopId: shopObjId,
            sourceDocType: 'CUSTOMER_RECEIVABLE',
            sourceDocId: winner._id,
            entryType: 'CREDIT_SALE',
          }).lean(),
          CustomerReceivableModel.find(
            {
              shopId: shopObjId,
              customerId: customerObjId,
              status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
              outstandingMinor: { $gt: 0 },
            },
            { issueDate: 1, dueDate: 1, outstandingMinor: 1 },
          ).lean(),
          CustomerPaymentModel.find(
            {
              shopId: shopObjId,
              customerId: customerObjId,
              status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
              unallocatedAdvanceMinor: { $gt: 0 },
            },
            { unallocatedAdvanceMinor: 1 },
          ).lean(),
          computeRunningBalanceForEntry(shopObjId, customerObjId),
        ]);
        const afterEval = evaluateCreditEligibility({
          creditEnabled: customer?.creditEnabled ?? false,
          customerCreditLimitMinor: customer?.creditLimitMinor ?? null,
          shopDefaultCreditLimitMinor: policy.defaultCreditLimitMinor,
          customerCreditPeriodDays: customer?.creditPeriodDays ?? null,
          shopDefaultCreditPeriodDays: policy.defaultCreditPeriodDays,
          overdueGraceDays: policy.overdueGraceDays,
          overdueAction: policy.overdueAction,
          limitExceededAction: policy.limitExceededAction,
          asOfDate,
          openReceivables: openRecs,
          unallocatedAdvancesMinor: openAdvs.map((a) => a.unallocatedAdvanceMinor),
          requestedCreditMinor: 0,
        });
        txResult = {
          receivable: winner as CustomerReceivableDocument,
          ledgerEntry: ledger as CustomerLedgerEntryDocument,
          replayed: true,
          creditAfter: afterEval.eligibility,
          runningBalance,
        };
      } else {
        throw error;
      }
    } else {
      throw error;
    }
  }

  const actor = await UserModel.findById(actorObjId).lean();
  return {
    receivable: toReceivableDto(txResult.receivable, asOfDate),
    ledgerEntry: toLedgerEntryDto(
      txResult.ledgerEntry,
      txResult.runningBalance,
      actor?.name ?? 'User',
    ),
    credit: txResult.creditAfter,
    replayed: txResult.replayed,
  };
}

// --- Customer-Scoped Receivable Retrieval & Listing ---

export async function listCustomerReceivables(
  shopId: string,
  customerId: string,
  options: { status?: string; sourceType?: string; page?: number; limit?: number },
): Promise<{
  items: CustomerReceivableDto[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');

  const customerExists = await CustomerModel.exists({ _id: customerObjId, shopId: shopObjId });
  if (!customerExists) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const page =
    Number.isFinite(options.page) && (options.page ?? 1) >= 1 ? Math.floor(options.page!) : 1;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 20) >= 1
      ? Math.min(100, Math.floor(options.limit!))
      : 20;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { shopId: shopObjId, customerId: customerObjId };
  if (
    options.status &&
    ['OPEN', 'PARTIALLY_PAID', 'SETTLED', 'WRITTEN_OFF'].includes(options.status)
  ) {
    filter.status = options.status;
  }
  if (
    options.sourceType &&
    ['SALE', 'OPENING_BALANCE', 'MANUAL_UDHAAR', 'CREDIT_ADJUSTMENT'].includes(options.sourceType)
  ) {
    filter.sourceType = options.sourceType;
  }

  const [total, docs] = await Promise.all([
    CustomerReceivableModel.countDocuments(filter),
    CustomerReceivableModel.find(filter)
      .sort({ issueDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const overrideUserIds = [
    ...new Set(
      docs.map((d) => d.overrideApprovedBy?.toString()).filter((id): id is string => Boolean(id)),
    ),
  ];
  const users =
    overrideUserIds.length > 0
      ? await UserModel.find({ _id: { $in: overrideUserIds } }).lean()
      : [];
  const userMap = new Map(users.map((u) => [u._id.toString(), u.name]));
  const asOfDate = todayIstDateOnly();

  return {
    items: docs.map((d) =>
      toReceivableDto(
        d as CustomerReceivableDocument,
        asOfDate,
        d.overrideApprovedBy ? (userMap.get(d.overrideApprovedBy.toString()) ?? 'User') : null,
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getCustomerReceivableById(
  shopId: string,
  customerId: string,
  receivableId: string,
): Promise<CustomerReceivableDto> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const receivableObjId = assertObjectId(receivableId, 'Receivable');

  const doc = await CustomerReceivableModel.findOne({
    _id: receivableObjId,
    shopId: shopObjId,
    customerId: customerObjId,
  }).lean();
  if (!doc) {
    throw new AppError('Receivable not found for this customer and shop.', 404, 'NOT_FOUND');
  }

  let overrideApprovedByName: string | null = null;
  if (doc.overrideApprovedBy) {
    const u = await UserModel.findById(doc.overrideApprovedBy).lean();
    overrideApprovedByName = u?.name ?? 'User';
  }

  return toReceivableDto(
    doc as CustomerReceivableDocument,
    todayIstDateOnly(),
    overrideApprovedByName,
  );
}
