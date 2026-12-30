import mongoose, { type ClientSession } from 'mongoose';
import type {
  AllocateCustomerAdvanceRequest,
  CreateCustomerPaymentRequest,
  CreateOpeningJamaRequest,
  CustomerAdvancesResponse,
  CustomerAllocationEventDto,
  CustomerCollectionMethod,
  CustomerPaymentCollectionSummaryDto,
  CustomerPaymentDto,
  CustomerPaymentStatus,
  CustomerPaymentVerificationSource,
  PaginatedCustomerPaymentsResponse,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { runInStrictTransaction } from '../inventory/inventory.service.js';
import { hashRequestPayload } from '../purchases/purchases.helpers.js';
import { UserModel } from '../users/user.model.js';
import {
  allocateCustomerAdvance,
  allocateCustomerPayment,
  assertPaymentConservation,
  calculateReceivableOutstanding,
  getIndianFinancialYearCode,
  normalizeCustomerPaymentRef,
} from './calculations.js';
import { CustomerModel } from './customer.model.js';
import {
  CustomerAllocationEventModel,
  type CustomerAllocationEventDocument,
} from './customerAllocationEvent.model.js';
import { CustomerLedgerEntryModel } from './customerLedgerEntry.model.js';
import { CustomerPaymentModel, type CustomerPaymentDocument } from './customerPayment.model.js';
import { CustomerReceivableModel } from './customerReceivable.model.js';
import { todayIstDateOnly } from './customers-receivables.service.js';
import {
  assertCustomerPaymentOwnedByCustomer,
  assertReceivablesOwnedByCustomer,
  lockCustomerInSession,
  nextCustomerDocNumber,
} from './integrity.js';

function assertObjectId(id: string, label: string): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`${label} not found in this shop.`, 404, 'NOT_FOUND');
  }
  return new mongoose.Types.ObjectId(id);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

function resolveCollectionSourceAndStatus(method: CustomerCollectionMethod): {
  verificationSource: CustomerPaymentVerificationSource;
  status: CustomerPaymentStatus;
} {
  // Cash received at the counter is RECORDED; UPI/CARD/BANK_TRANSFER/CHEQUE/OTHER
  // are manual entries and are NEVER represented as gateway-verified.
  if (method === 'CASH') {
    return { verificationSource: 'CASH_COUNTER', status: 'RECORDED' };
  }
  return { verificationSource: 'MANUAL_ENTRY', status: 'RECORDED_MANUAL' };
}

export async function loadUserNamesMap(
  userIds: ReadonlyArray<mongoose.Types.ObjectId | null | undefined>,
): Promise<Map<string, string>> {
  const uniqueIds = [
    ...new Set(userIds.filter((id): id is mongoose.Types.ObjectId => Boolean(id)).map(String)),
  ];
  if (uniqueIds.length === 0) return new Map();
  const users = await UserModel.find({ _id: { $in: uniqueIds } }, { name: 1 }).lean();
  return new Map(users.map((u) => [u._id.toString(), u.name]));
}

async function loadCustomerNamesMap(
  shopObjId: mongoose.Types.ObjectId,
  customerIds: ReadonlyArray<mongoose.Types.ObjectId>,
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(customerIds.map(String))];
  if (uniqueIds.length === 0) return new Map();
  const customers = await CustomerModel.find(
    { shopId: shopObjId, _id: { $in: uniqueIds } },
    { name: 1 },
  ).lean();
  return new Map(customers.map((c) => [c._id.toString(), c.name]));
}

export function toCustomerPaymentDto(
  doc: CustomerPaymentDocument,
  collectedByName: string,
  reversedByName: string | null = null,
  customerName?: string,
): CustomerPaymentDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    customerId: doc.customerId.toString(),
    ...(customerName ? { customerName } : {}),
    receiptNumber: doc.receiptNumber,
    paymentDate: doc.paymentDate,
    method: doc.method,
    verificationSource: doc.verificationSource,
    status: doc.status,
    amountMinor: doc.amountMinor,
    allocatedTotalMinor: doc.allocatedTotalMinor,
    unallocatedAdvanceMinor: doc.unallocatedAdvanceMinor,
    allocations: doc.allocations.map((a) => ({
      receivableId: a.receivableId.toString(),
      receivableNumber: a.receivableNumber,
      allocatedMinor: a.allocatedMinor,
      allocatedAt: a.allocatedAt.toISOString(),
    })),
    referenceNo: doc.referenceNo ?? null,
    chequeDate: doc.chequeDate ?? null,
    bankName: doc.bankName ?? null,
    notes: doc.notes ?? null,
    reversedAt: doc.reversedAt ? doc.reversedAt.toISOString() : null,
    reversedByName,
    reversalReason: doc.reversalReason ?? null,
    collectedByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

function toAllocationEventDto(
  doc: CustomerAllocationEventDocument,
  allocatedByName: string,
): CustomerAllocationEventDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    paymentId: doc.paymentId.toString(),
    customerId: doc.customerId.toString(),
    idempotencyKey: doc.idempotencyKey,
    allocations: doc.allocations.map((a) => ({
      receivableId: a.receivableId.toString(),
      receivableNumber: a.receivableNumber,
      allocatedMinor: a.allocatedMinor,
      allocatedAt: a.allocatedAt.toISOString(),
    })),
    allocatedTotalMinor: doc.allocatedTotalMinor,
    resultingAllocatedTotalMinor: doc.resultingAllocatedTotalMinor,
    resultingUnallocatedAdvanceMinor: doc.resultingUnallocatedAdvanceMinor,
    allocatedByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

async function computeCollectionSummary(
  baseFilter: Record<string, unknown>,
): Promise<CustomerPaymentCollectionSummaryDto> {
  // Strictly count active (non-reversed) payments only, separating real collections
  // (CASH_COUNTER / MANUAL_ENTRY) from OPENING_MIGRATION and RETURN_SETTLEMENT.
  const rows = await CustomerPaymentModel.aggregate<{
    _id: CustomerPaymentVerificationSource;
    total: number;
  }>([
    {
      $match: {
        ...baseFilter,
        status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
      },
    },
    {
      $group: {
        _id: '$verificationSource',
        total: { $sum: '$amountMinor' },
      },
    },
  ]);

  let collectedTotalMinor = 0;
  let excludedOpeningMigrationMinor = 0;
  let excludedReturnSettlementMinor = 0;
  for (const row of rows) {
    if (row._id === 'CASH_COUNTER' || row._id === 'MANUAL_ENTRY') {
      collectedTotalMinor += row.total;
    } else if (row._id === 'OPENING_MIGRATION') {
      excludedOpeningMigrationMinor += row.total;
    } else if (row._id === 'RETURN_SETTLEMENT') {
      excludedReturnSettlementMinor += row.total;
    }
  }

  return {
    collectedTotalMinor,
    excludedOpeningMigrationMinor,
    excludedReturnSettlementMinor,
  };
}

function canonicalizeAllocationInputs(
  allocations: readonly { receivableId: string; amountMinor: number }[],
): Array<{ receivableId: string; amountMinor: number }> {
  return [...allocations]
    .map((a) => ({ receivableId: a.receivableId.trim(), amountMinor: a.amountMinor }))
    .sort((a, b) => {
      if (a.receivableId !== b.receivableId) return a.receivableId.localeCompare(b.receivableId);
      return a.amountMinor - b.amountMinor;
    });
}

// --- 1. Negative Opening Jama Primitive (Owner-only) ---

export interface CreateOpeningJamaPaymentInSessionArgs {
  shopId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  amountMinor: number;
  paymentDate: string;
  reason: string;
  notes?: string | null;
  idempotencyKey: string;
  requestHash: string;
  actorUserId: mongoose.Types.ObjectId;
  session: ClientSession;
}

/**
 * Reusable atomic primitive that posts a negative opening Jama balance as an
 * immutable OPENING_ADVANCE CustomerPayment (verificationSource: OPENING_MIGRATION)
 * paired with a negative OPENING_BALANCE CustomerLedgerEntry.
 * Never creates a negative receivable and is excluded from daily collection KPIs.
 */
export async function createOpeningJamaPaymentInSession(
  args: CreateOpeningJamaPaymentInSessionArgs,
): Promise<CustomerPaymentDocument> {
  if (!args.session.inTransaction()) {
    throw new AppError(
      'Opening Jama posting must execute inside an active MongoDB transaction.',
      500,
      'TRANSACTIONS_REQUIRED',
    );
  }
  if (!Number.isSafeInteger(args.amountMinor) || args.amountMinor <= 0) {
    throw new AppError(
      'Opening Jama amount must be a positive safe integer in paise.',
      400,
      'INVALID_OPENING_BALANCE',
    );
  }
  if (!args.reason || args.reason.trim().length < 3) {
    throw new AppError(
      'A mandatory audit reason is required for opening Jama.',
      400,
      'INVALID_OPENING_BALANCE',
    );
  }

  const fy = getIndianFinancialYearCode(new Date(`${args.paymentDate}T12:00:00+05:30`));
  const receiptNumber = await nextCustomerDocNumber({
    shopId: args.shopId,
    financialYear: fy,
    prefix: 'RCP',
    session: args.session,
  });

  const combinedNotes = args.notes?.trim()
    ? `${args.reason.trim()} — ${args.notes.trim()}`.slice(0, 300)
    : args.reason.trim().slice(0, 300);

  const [paymentDoc] = await CustomerPaymentModel.create(
    [
      {
        shopId: args.shopId,
        customerId: args.customerId,
        receiptNumber,
        paymentDate: args.paymentDate,
        method: 'OPENING_ADVANCE',
        verificationSource: 'OPENING_MIGRATION',
        status: 'RECORDED',
        amountMinor: args.amountMinor,
        allocatedTotalMinor: 0,
        unallocatedAdvanceMinor: args.amountMinor,
        allocations: [],
        referenceNo: null,
        normalizedReferenceNo: null,
        chequeDate: null,
        bankName: null,
        notes: combinedNotes,
        idempotencyKey: args.idempotencyKey,
        requestHash: args.requestHash,
        collectedBy: args.actorUserId,
      },
    ],
    { session: args.session },
  );

  if (!paymentDoc) {
    throw new Error('Failed to create opening Jama advance payment.');
  }

  await CustomerLedgerEntryModel.create(
    [
      {
        shopId: args.shopId,
        customerId: args.customerId,
        entryType: 'OPENING_BALANCE',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -args.amountMinor,
        currency: 'INR',
        entryDate: args.paymentDate,
        sourceDocType: 'CUSTOMER',
        sourceDocId: args.customerId,
        sourceDocRef: receiptNumber,
        notes: combinedNotes,
        createdBy: args.actorUserId,
      },
    ],
    { session: args.session },
  );

  return paymentDoc;
}

// --- 1b. Return Credit Advance Primitive (POS Sales Return Excess Settlement) ---

export interface CreateReturnAdvancePaymentInSessionArgs {
  shopId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  amountMinor: number;
  paymentDate: string;
  returnNumber: string;
  notes?: string | null;
  idempotencyKey: string;
  requestHash: string;
  actorUserId: mongoose.Types.ObjectId;
  session: ClientSession;
}

/**
 * Reusable atomic primitive that records an excess POS sales-return credit as an
 * immutable RETURN_CREDIT_ADVANCE CustomerPayment (verificationSource: RETURN_SETTLEMENT)
 * paired with a negative SALES_RETURN CustomerLedgerEntry.
 *
 * Uses sourceDocType 'CUSTOMER_PAYMENT' + sourceDocId paymentDoc._id so it never collides
 * with a sibling 'RETURN' / return._id KHATA_ADJUSTMENT ledger row for the same return.
 * Excluded from ordinary cash collection KPIs via computeCollectionSummary.
 */
export async function createReturnAdvancePaymentInSession(
  args: CreateReturnAdvancePaymentInSessionArgs,
): Promise<CustomerPaymentDocument> {
  if (!args.session.inTransaction()) {
    throw new AppError(
      'Return advance posting must execute inside an active MongoDB transaction.',
      500,
      'TRANSACTIONS_REQUIRED',
    );
  }
  if (!Number.isSafeInteger(args.amountMinor) || args.amountMinor <= 0) {
    throw new AppError(
      'Return advance amount must be a positive safe integer in paise.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const fy = getIndianFinancialYearCode(new Date(`${args.paymentDate}T12:00:00+05:30`));
  const receiptNumber = await nextCustomerDocNumber({
    shopId: args.shopId,
    financialYear: fy,
    prefix: 'RCP',
    session: args.session,
  });

  const combinedNotes = args.notes?.trim()
    ? `Return advance ${args.returnNumber} — ${args.notes.trim()}`.slice(0, 300)
    : `Return advance from ${args.returnNumber}`.slice(0, 300);

  const [paymentDoc] = await CustomerPaymentModel.create(
    [
      {
        shopId: args.shopId,
        customerId: args.customerId,
        receiptNumber,
        paymentDate: args.paymentDate,
        method: 'RETURN_CREDIT_ADVANCE',
        verificationSource: 'RETURN_SETTLEMENT',
        status: 'RECORDED',
        amountMinor: args.amountMinor,
        allocatedTotalMinor: 0,
        unallocatedAdvanceMinor: args.amountMinor,
        allocations: [],
        referenceNo: null,
        normalizedReferenceNo: null,
        chequeDate: null,
        bankName: null,
        notes: combinedNotes,
        idempotencyKey: args.idempotencyKey,
        requestHash: args.requestHash,
        collectedBy: args.actorUserId,
      },
    ],
    { session: args.session },
  );

  if (!paymentDoc) {
    throw new Error('Failed to create return credit advance payment.');
  }

  await CustomerLedgerEntryModel.create(
    [
      {
        shopId: args.shopId,
        customerId: args.customerId,
        entryType: 'SALES_RETURN',
        direction: 'CREDIT_RECEIVABLE',
        signedAmountMinor: -args.amountMinor,
        currency: 'INR',
        entryDate: args.paymentDate,
        sourceDocType: 'CUSTOMER_PAYMENT',
        sourceDocId: paymentDoc._id,
        sourceDocRef: args.returnNumber,
        notes: combinedNotes,
        createdBy: args.actorUserId,
      },
    ],
    { session: args.session },
  );

  return paymentDoc;
}

/**
 * Standalone Owner-only endpoint to post negative opening Jama for an existing
 * customer who has no prior opening balance.
 */
export async function createOpeningJama(
  shopId: string,
  customerId: string,
  actorUserId: string,
  input: CreateOpeningJamaRequest,
): Promise<{ payment: CustomerPaymentDto; replayed: boolean }> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const actorObjId = assertObjectId(actorUserId, 'User');

  const paymentDate = input.paymentDate ?? todayIstDateOnly();
  const requestHash = hashRequestPayload({
    customerId: customerObjId.toString(),
    amountMinor: input.amountMinor,
    paymentDate,
    reason: input.reason,
    notes: input.notes ?? null,
    kind: 'OPENING_JAMA',
  });

  try {
    return await runInStrictTransaction(async (session) => {
      const priorByKey = await CustomerPaymentModel.findOne(
        { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
        null,
        { session },
      ).lean();

      if (priorByKey) {
        if (
          priorByKey.requestHash !== requestHash ||
          priorByKey.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different opening Jama payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const names = await loadUserNamesMap([priorByKey.collectedBy]);
        return {
          payment: toCustomerPaymentDto(
            priorByKey as CustomerPaymentDocument,
            names.get(priorByKey.collectedBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }

      const customer = await lockCustomerInSession({
        shopId: shopObjId,
        customerId: customerObjId,
        session,
      });

      if (customer.status === 'ARCHIVED') {
        throw new AppError(
          'Archived customers cannot receive opening Jama balances.',
          409,
          'CUSTOMER_ARCHIVED',
        );
      }

      const [existingLedger, existingOpenRec, existingOpenAdv] = await Promise.all([
        CustomerLedgerEntryModel.exists({
          shopId: shopObjId,
          sourceDocType: 'CUSTOMER',
          sourceDocId: customer._id,
          entryType: 'OPENING_BALANCE',
        }).session(session),
        CustomerReceivableModel.exists({
          shopId: shopObjId,
          customerId: customer._id,
          sourceType: 'OPENING_BALANCE',
        }).session(session),
        CustomerPaymentModel.exists({
          shopId: shopObjId,
          customerId: customer._id,
          method: 'OPENING_ADVANCE',
        }).session(session),
      ]);

      if (
        customer.openingBalanceMinor > 0 ||
        existingLedger ||
        existingOpenRec ||
        existingOpenAdv
      ) {
        throw new AppError(
          'Opening balance has already been posted for this customer and cannot be duplicated.',
          409,
          'OPENING_BALANCE_IMMUTABLE',
        );
      }

      const paymentDoc = await createOpeningJamaPaymentInSession({
        shopId: shopObjId,
        customerId: customer._id,
        amountMinor: input.amountMinor,
        paymentDate,
        reason: input.reason,
        notes: input.notes ?? null,
        idempotencyKey: input.idempotencyKey,
        requestHash,
        actorUserId: actorObjId,
        session,
      });

      const names = await loadUserNamesMap([actorObjId]);
      return {
        payment: toCustomerPaymentDto(paymentDoc, names.get(actorObjId.toString()) ?? 'User'),
        replayed: false,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await CustomerPaymentModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (
          winner.requestHash !== requestHash ||
          winner.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different opening Jama payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const names = await loadUserNamesMap([winner.collectedBy]);
        return {
          payment: toCustomerPaymentDto(
            winner as CustomerPaymentDocument,
            names.get(winner.collectedBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }
      throw new AppError(
        'Opening balance has already been posted for this customer and cannot be duplicated.',
        409,
        'OPENING_BALANCE_IMMUTABLE',
      );
    }
    throw error;
  }
}

// --- 2. Record Customer Payment Collection ---

export async function recordCustomerPayment(
  shopId: string,
  customerId: string,
  actorUserId: string,
  input: CreateCustomerPaymentRequest,
): Promise<{
  payment: CustomerPaymentDto;
  allocationEvent: CustomerAllocationEventDto | null;
  replayed: boolean;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const actorObjId = assertObjectId(actorUserId, 'User');

  const paymentDate = input.paymentDate ?? todayIstDateOnly();
  const normalizedRef = input.referenceNo ? normalizeCustomerPaymentRef(input.referenceNo) : null;
  const sortedAllocInputs = canonicalizeAllocationInputs(input.allocations);

  const requestHash = hashRequestPayload({
    customerId: customerObjId.toString(),
    amountMinor: input.amountMinor,
    paymentDate,
    method: input.method,
    normalizedReferenceNo: normalizedRef,
    chequeDate: input.chequeDate ?? null,
    bankName: input.bankName ?? null,
    autoAllocateFifo: input.autoAllocateFifo,
    allocations: sortedAllocInputs,
    notes: input.notes ?? null,
  });

  const { verificationSource, status } = resolveCollectionSourceAndStatus(input.method);

  try {
    return await runInStrictTransaction(async (session) => {
      // Idempotency replay check BEFORE customer lock/allocation checks.
      const existingPayment = await CustomerPaymentModel.findOne(
        { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
        null,
        { session },
      ).lean();

      if (existingPayment) {
        if (
          existingPayment.requestHash !== requestHash ||
          existingPayment.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different customer payment payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const [initialEvent, names] = await Promise.all([
          CustomerAllocationEventModel.findOne(
            {
              shopId: shopObjId,
              paymentId: existingPayment._id,
              idempotencyKey: input.idempotencyKey,
            },
            null,
            { session },
          ).lean(),
          loadUserNamesMap([existingPayment.collectedBy, existingPayment.reversedBy]),
        ]);
        return {
          payment: toCustomerPaymentDto(
            existingPayment as CustomerPaymentDocument,
            names.get(existingPayment.collectedBy.toString()) ?? 'User',
            existingPayment.reversedBy
              ? (names.get(existingPayment.reversedBy.toString()) ?? 'User')
              : null,
          ),
          allocationEvent: initialEvent
            ? toAllocationEventDto(
                initialEvent as CustomerAllocationEventDocument,
                names.get(initialEvent.allocatedBy.toString()) ?? 'User',
              )
            : null,
          replayed: true,
        };
      }

      const customer = await lockCustomerInSession({
        shopId: shopObjId,
        customerId: customerObjId,
        session,
      });
      if (customer.status === 'ARCHIVED') {
        throw new AppError(
          'Archived customers cannot accept new collections.',
          409,
          'CUSTOMER_ARCHIVED',
        );
      }

      let openReceivables: Array<{
        _id: mongoose.Types.ObjectId;
        receivableNumber: string;
        issueDate: string;
        dueDate: string;
        principalMinor: number;
        paidMinor: number;
        returnedMinor: number;
        adjustedDownMinor: number;
        outstandingMinor: number;
        status: string;
      }> = [];

      if (sortedAllocInputs.length > 0) {
        for (const a of sortedAllocInputs) {
          assertObjectId(a.receivableId, 'Receivable');
        }
        const ownedDocs = await assertReceivablesOwnedByCustomer({
          shopId: shopObjId,
          customerId: customerObjId,
          receivableIds: sortedAllocInputs.map((a) => a.receivableId),
          session,
        });
        for (const rec of ownedDocs) {
          if (
            (rec.status !== 'OPEN' && rec.status !== 'PARTIALLY_PAID') ||
            rec.outstandingMinor <= 0
          ) {
            throw new AppError(
              `Receivable ${rec.receivableNumber} is already settled and cannot accept allocations.`,
              409,
              'OVERPAYMENT_NOT_ALLOWED',
            );
          }
        }
        openReceivables = ownedDocs.map((d) => ({
          _id: d._id,
          receivableNumber: d.receivableNumber,
          issueDate: d.issueDate,
          dueDate: d.dueDate,
          principalMinor: d.principalMinor,
          paidMinor: d.paidMinor,
          returnedMinor: d.returnedMinor,
          adjustedDownMinor: d.adjustedDownMinor,
          outstandingMinor: d.outstandingMinor,
          status: d.status,
        }));
      } else if (input.autoAllocateFifo) {
        const docs = await CustomerReceivableModel.find(
          {
            shopId: shopObjId,
            customerId: customerObjId,
            status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
            outstandingMinor: { $gt: 0 },
          },
          null,
          { session },
        )
          .sort({ dueDate: 1, issueDate: 1, _id: 1 })
          .lean();
        openReceivables = docs.map((d) => ({
          _id: d._id,
          receivableNumber: d.receivableNumber,
          issueDate: d.issueDate,
          dueDate: d.dueDate,
          principalMinor: d.principalMinor,
          paidMinor: d.paidMinor,
          returnedMinor: d.returnedMinor,
          adjustedDownMinor: d.adjustedDownMinor,
          outstandingMinor: d.outstandingMinor,
          status: d.status,
        }));
      }

      const allocResult = allocateCustomerPayment({
        paymentAmountMinor: input.amountMinor,
        openReceivables: openReceivables.map((r) => ({
          receivableId: r._id.toString(),
          receivableNumber: r.receivableNumber,
          issueDate: r.issueDate,
          dueDate: r.dueDate,
          outstandingMinor: r.outstandingMinor,
        })),
        allocations: sortedAllocInputs,
        autoAllocateFifo: input.autoAllocateFifo,
      });

      assertPaymentConservation({
        amountMinor: input.amountMinor,
        allocatedTotalMinor: allocResult.allocatedTotalMinor,
        unallocatedAdvanceMinor: allocResult.unallocatedAdvanceMinor,
      });

      const recMap = new Map(openReceivables.map((r) => [r._id.toString(), r]));
      const now = new Date();
      const embeddedAllocations: Array<{
        receivableId: mongoose.Types.ObjectId;
        receivableNumber: string;
        allocatedMinor: number;
        allocatedAt: Date;
      }> = [];

      // Update receivables in deterministic order with conditional outstandingMinor guard.
      const sortedComputed = [...allocResult.allocations].sort((a, b) =>
        a.receivableId.localeCompare(b.receivableId),
      );
      for (const alloc of sortedComputed) {
        const recDoc = recMap.get(alloc.receivableId)!;
        const nextPaid = recDoc.paidMinor + alloc.allocatedMinor;
        const nextState = calculateReceivableOutstanding({
          principalMinor: recDoc.principalMinor,
          paidMinor: nextPaid,
          returnedMinor: recDoc.returnedMinor,
          adjustedDownMinor: recDoc.adjustedDownMinor,
        });

        const updatedRec = await CustomerReceivableModel.findOneAndUpdate(
          {
            _id: recDoc._id,
            shopId: shopObjId,
            customerId: customerObjId,
            status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
            outstandingMinor: { $gte: alloc.allocatedMinor },
          },
          {
            $inc: {
              paidMinor: alloc.allocatedMinor,
              outstandingMinor: -alloc.allocatedMinor,
            },
            $set: { status: nextState.status },
          },
          { session, returnDocument: 'after' },
        ).exec();

        if (!updatedRec) {
          throw new AppError(
            `Receivable ${recDoc.receivableNumber} no longer has sufficient outstanding balance.`,
            409,
            'OVERPAYMENT_NOT_ALLOWED',
          );
        }

        embeddedAllocations.push({
          receivableId: recDoc._id,
          receivableNumber: recDoc.receivableNumber,
          allocatedMinor: alloc.allocatedMinor,
          allocatedAt: now,
        });
      }

      const fy = getIndianFinancialYearCode(new Date(`${paymentDate}T12:00:00+05:30`));
      const receiptNumber = await nextCustomerDocNumber({
        shopId: shopObjId,
        financialYear: fy,
        prefix: 'RCP',
        session,
      });

      const [paymentDoc] = await CustomerPaymentModel.create(
        [
          {
            shopId: shopObjId,
            customerId: customerObjId,
            receiptNumber,
            paymentDate,
            method: input.method,
            verificationSource,
            status,
            amountMinor: input.amountMinor,
            allocatedTotalMinor: allocResult.allocatedTotalMinor,
            unallocatedAdvanceMinor: allocResult.unallocatedAdvanceMinor,
            allocations: embeddedAllocations,
            referenceNo: input.referenceNo ?? null,
            normalizedReferenceNo: normalizedRef,
            chequeDate: input.chequeDate ?? null,
            bankName: input.bankName ?? null,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            collectedBy: actorObjId,
          },
        ],
        { session },
      );

      if (!paymentDoc) {
        throw new Error('Failed to create customer payment record.');
      }

      const ledgerEntryType =
        allocResult.allocatedTotalMinor > 0 ? 'CUSTOMER_PAYMENT' : 'CUSTOMER_ADVANCE';
      const defaultNote =
        allocResult.allocatedTotalMinor > 0
          ? `${verificationSource === 'CASH_COUNTER' ? 'Cash' : `Manual ${input.method}`} collection${normalizedRef ? ` (${normalizedRef})` : ''}`
          : `${verificationSource === 'CASH_COUNTER' ? 'Cash' : `Manual ${input.method}`} advance${normalizedRef ? ` (${normalizedRef})` : ''}`;

      await CustomerLedgerEntryModel.create(
        [
          {
            shopId: shopObjId,
            customerId: customerObjId,
            entryType: ledgerEntryType,
            direction: 'CREDIT_RECEIVABLE',
            signedAmountMinor: -input.amountMinor,
            currency: 'INR',
            entryDate: paymentDate,
            sourceDocType: 'CUSTOMER_PAYMENT',
            sourceDocId: paymentDoc._id,
            sourceDocRef: receiptNumber,
            notes: input.notes?.trim() || defaultNote,
            createdBy: actorObjId,
          },
        ],
        { session },
      );

      const names = await loadUserNamesMap([actorObjId]);
      const actorName = names.get(actorObjId.toString()) ?? 'User';
      const paymentDto = toCustomerPaymentDto(paymentDoc, actorName);

      // Record an append-only CustomerAllocationEvent when allocations occurred at collection time.
      // Zero ledger entries are written for the allocation itself.
      let allocationEventDto: CustomerAllocationEventDto | null = null;
      if (embeddedAllocations.length > 0) {
        const [eventDoc] = await CustomerAllocationEventModel.create(
          [
            {
              shopId: shopObjId,
              paymentId: paymentDoc._id,
              customerId: customerObjId,
              idempotencyKey: input.idempotencyKey,
              requestHash,
              allocations: embeddedAllocations,
              allocatedTotalMinor: allocResult.allocatedTotalMinor,
              resultingAllocatedTotalMinor: allocResult.allocatedTotalMinor,
              resultingUnallocatedAdvanceMinor: allocResult.unallocatedAdvanceMinor,
              responseSnapshot: paymentDto,
              allocatedBy: actorObjId,
            },
          ],
          { session },
        );
        if (!eventDoc) {
          throw new Error('Failed to create customer allocation event.');
        }
        allocationEventDto = toAllocationEventDto(eventDoc, actorName);
      }

      return {
        payment: paymentDto,
        allocationEvent: allocationEventDto,
        replayed: false,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await CustomerPaymentModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (
          winner.requestHash !== requestHash ||
          winner.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different customer payment payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const [initialEvent, names] = await Promise.all([
          CustomerAllocationEventModel.findOne({
            shopId: shopObjId,
            paymentId: winner._id,
            idempotencyKey: input.idempotencyKey,
          }).lean(),
          loadUserNamesMap([winner.collectedBy, winner.reversedBy]),
        ]);
        return {
          payment: toCustomerPaymentDto(
            winner as CustomerPaymentDocument,
            names.get(winner.collectedBy.toString()) ?? 'User',
            winner.reversedBy ? (names.get(winner.reversedBy.toString()) ?? 'User') : null,
          ),
          allocationEvent: initialEvent
            ? toAllocationEventDto(
                initialEvent as CustomerAllocationEventDocument,
                names.get(initialEvent.allocatedBy.toString()) ?? 'User',
              )
            : null,
          replayed: true,
        };
      }
      throw new AppError(
        'This payment reference / UTR has already been recorded for this payment method.',
        409,
        'DUPLICATE_PAYMENT_REFERENCE',
      );
    }
    throw error;
  }
}

// --- 3. Allocate Existing Payment / Unallocated Advance ---

export async function allocateCustomerPaymentAdvance(
  shopId: string,
  customerId: string,
  paymentId: string,
  actorUserId: string,
  input: AllocateCustomerAdvanceRequest,
): Promise<{
  payment: CustomerPaymentDto;
  allocationEvent: CustomerAllocationEventDto;
  replayed: boolean;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const paymentObjId = assertObjectId(paymentId, 'Payment');
  const actorObjId = assertObjectId(actorUserId, 'User');

  const sortedAllocInputs = canonicalizeAllocationInputs(input.allocations);
  const requestHash = hashRequestPayload({
    customerId: customerObjId.toString(),
    paymentId: paymentObjId.toString(),
    autoAllocateFifo: input.autoAllocateFifo,
    allocations: sortedAllocInputs,
  });

  try {
    return await runInStrictTransaction(async (session) => {
      // Durable allocation idempotency check BEFORE lock/balance checks.
      const existingEvent = await CustomerAllocationEventModel.findOne(
        {
          shopId: shopObjId,
          paymentId: paymentObjId,
          idempotencyKey: input.idempotencyKey,
        },
        null,
        { session },
      ).lean();

      if (existingEvent) {
        if (
          existingEvent.requestHash !== requestHash ||
          existingEvent.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different allocation payload on this payment.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const names = await loadUserNamesMap([existingEvent.allocatedBy]);
        return {
          payment: existingEvent.responseSnapshot as CustomerPaymentDto,
          allocationEvent: toAllocationEventDto(
            existingEvent as CustomerAllocationEventDocument,
            names.get(existingEvent.allocatedBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }

      const customer = await lockCustomerInSession({
        shopId: shopObjId,
        customerId: customerObjId,
        session,
      });
      if (customer.status === 'ARCHIVED') {
        throw new AppError(
          'Archived customers cannot allocate advances.',
          409,
          'CUSTOMER_ARCHIVED',
        );
      }

      const payment = await assertCustomerPaymentOwnedByCustomer({
        shopId: shopObjId,
        customerId: customerObjId,
        paymentId: paymentObjId,
        session,
      });

      if (payment.status === 'REVERSED') {
        throw new AppError('Cannot allocate a reversed payment.', 409, 'CONFLICT');
      }
      if (payment.unallocatedAdvanceMinor <= 0) {
        throw new AppError(
          'This payment has no unallocated advance remaining.',
          409,
          'INSUFFICIENT_ADVANCE',
        );
      }

      let openReceivables: Array<{
        _id: mongoose.Types.ObjectId;
        receivableNumber: string;
        issueDate: string;
        dueDate: string;
        principalMinor: number;
        paidMinor: number;
        returnedMinor: number;
        adjustedDownMinor: number;
        outstandingMinor: number;
        status: string;
      }> = [];

      if (sortedAllocInputs.length > 0) {
        for (const a of sortedAllocInputs) {
          assertObjectId(a.receivableId, 'Receivable');
        }
        const ownedDocs = await assertReceivablesOwnedByCustomer({
          shopId: shopObjId,
          customerId: customerObjId,
          receivableIds: sortedAllocInputs.map((a) => a.receivableId),
          session,
        });
        for (const rec of ownedDocs) {
          if (
            (rec.status !== 'OPEN' && rec.status !== 'PARTIALLY_PAID') ||
            rec.outstandingMinor <= 0
          ) {
            throw new AppError(
              `Receivable ${rec.receivableNumber} is already settled and cannot accept allocations.`,
              409,
              'OVERPAYMENT_NOT_ALLOWED',
            );
          }
        }
        openReceivables = ownedDocs.map((d) => ({
          _id: d._id,
          receivableNumber: d.receivableNumber,
          issueDate: d.issueDate,
          dueDate: d.dueDate,
          principalMinor: d.principalMinor,
          paidMinor: d.paidMinor,
          returnedMinor: d.returnedMinor,
          adjustedDownMinor: d.adjustedDownMinor,
          outstandingMinor: d.outstandingMinor,
          status: d.status,
        }));
      } else {
        const docs = await CustomerReceivableModel.find(
          {
            shopId: shopObjId,
            customerId: customerObjId,
            status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
            outstandingMinor: { $gt: 0 },
          },
          null,
          { session },
        )
          .sort({ dueDate: 1, issueDate: 1, _id: 1 })
          .lean();
        openReceivables = docs.map((d) => ({
          _id: d._id,
          receivableNumber: d.receivableNumber,
          issueDate: d.issueDate,
          dueDate: d.dueDate,
          principalMinor: d.principalMinor,
          paidMinor: d.paidMinor,
          returnedMinor: d.returnedMinor,
          adjustedDownMinor: d.adjustedDownMinor,
          outstandingMinor: d.outstandingMinor,
          status: d.status,
        }));
      }

      let allocResult;
      try {
        allocResult = allocateCustomerAdvance({
          unallocatedAdvanceMinor: payment.unallocatedAdvanceMinor,
          previousAllocatedTotalMinor: payment.allocatedTotalMinor,
          openReceivables: openReceivables.map((r) => ({
            receivableId: r._id.toString(),
            receivableNumber: r.receivableNumber,
            issueDate: r.issueDate,
            dueDate: r.dueDate,
            outstandingMinor: r.outstandingMinor,
          })),
          allocations: sortedAllocInputs,
          autoAllocateFifo: input.autoAllocateFifo,
        });
      } catch (err) {
        if (err instanceof AppError && err.code === 'ALLOCATION_SUM_EXCEEDED') {
          throw new AppError(
            'Total allocation amount exceeds available unallocated advance.',
            409,
            'INSUFFICIENT_ADVANCE',
          );
        }
        throw err;
      }

      const recMap = new Map(openReceivables.map((r) => [r._id.toString(), r]));
      const now = new Date();
      const eventAllocations: Array<{
        receivableId: mongoose.Types.ObjectId;
        receivableNumber: string;
        allocatedMinor: number;
        allocatedAt: Date;
      }> = [];

      const sortedComputed = [...allocResult.allocations].sort((a, b) =>
        a.receivableId.localeCompare(b.receivableId),
      );
      for (const alloc of sortedComputed) {
        const recDoc = recMap.get(alloc.receivableId)!;
        const nextPaid = recDoc.paidMinor + alloc.allocatedMinor;
        const nextState = calculateReceivableOutstanding({
          principalMinor: recDoc.principalMinor,
          paidMinor: nextPaid,
          returnedMinor: recDoc.returnedMinor,
          adjustedDownMinor: recDoc.adjustedDownMinor,
        });

        const updatedRec = await CustomerReceivableModel.findOneAndUpdate(
          {
            _id: recDoc._id,
            shopId: shopObjId,
            customerId: customerObjId,
            status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
            outstandingMinor: { $gte: alloc.allocatedMinor },
          },
          {
            $inc: {
              paidMinor: alloc.allocatedMinor,
              outstandingMinor: -alloc.allocatedMinor,
            },
            $set: { status: nextState.status },
          },
          { session, returnDocument: 'after' },
        ).exec();

        if (!updatedRec) {
          throw new AppError(
            `Receivable ${recDoc.receivableNumber} no longer has sufficient outstanding balance.`,
            409,
            'OVERPAYMENT_NOT_ALLOWED',
          );
        }

        eventAllocations.push({
          receivableId: recDoc._id,
          receivableNumber: recDoc.receivableNumber,
          allocatedMinor: alloc.allocatedMinor,
          allocatedAt: now,
        });
      }

      // Append allocations via $push only and guard unallocatedAdvanceMinor atomically.
      const updatedPayment = await CustomerPaymentModel.findOneAndUpdate(
        {
          _id: payment._id,
          shopId: shopObjId,
          customerId: customerObjId,
          status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
          unallocatedAdvanceMinor: { $gte: allocResult.allocatedNowMinor },
        },
        {
          $inc: {
            allocatedTotalMinor: allocResult.allocatedNowMinor,
            unallocatedAdvanceMinor: -allocResult.allocatedNowMinor,
          },
          $push: {
            allocations: { $each: eventAllocations },
          },
        },
        { session, returnDocument: 'after' },
      ).exec();

      if (!updatedPayment) {
        throw new AppError(
          'Payment no longer has sufficient unallocated advance remaining.',
          409,
          'INSUFFICIENT_ADVANCE',
        );
      }

      assertPaymentConservation({
        amountMinor: updatedPayment.amountMinor,
        allocatedTotalMinor: updatedPayment.allocatedTotalMinor,
        unallocatedAdvanceMinor: updatedPayment.unallocatedAdvanceMinor,
      });

      const names = await loadUserNamesMap([
        updatedPayment.collectedBy,
        updatedPayment.reversedBy,
        actorObjId,
      ]);
      const paymentDto = toCustomerPaymentDto(
        updatedPayment,
        names.get(updatedPayment.collectedBy.toString()) ?? 'User',
        updatedPayment.reversedBy
          ? (names.get(updatedPayment.reversedBy.toString()) ?? 'User')
          : null,
      );

      // Persist append-only allocation event — ZERO CustomerLedgerEntry rows created!
      const [eventDoc] = await CustomerAllocationEventModel.create(
        [
          {
            shopId: shopObjId,
            paymentId: updatedPayment._id,
            customerId: customerObjId,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            allocations: eventAllocations,
            allocatedTotalMinor: allocResult.allocatedNowMinor,
            resultingAllocatedTotalMinor: updatedPayment.allocatedTotalMinor,
            resultingUnallocatedAdvanceMinor: updatedPayment.unallocatedAdvanceMinor,
            responseSnapshot: paymentDto,
            allocatedBy: actorObjId,
          },
        ],
        { session },
      );

      if (!eventDoc) {
        throw new Error('Failed to create customer allocation event.');
      }

      return {
        payment: paymentDto,
        allocationEvent: toAllocationEventDto(eventDoc, names.get(actorObjId.toString()) ?? 'User'),
        replayed: false,
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const winner = await CustomerAllocationEventModel.findOne({
        shopId: shopObjId,
        paymentId: paymentObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (
          winner.requestHash !== requestHash ||
          winner.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different allocation payload on this payment.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const names = await loadUserNamesMap([winner.allocatedBy]);
        return {
          payment: winner.responseSnapshot as CustomerPaymentDto,
          allocationEvent: toAllocationEventDto(
            winner as CustomerAllocationEventDocument,
            names.get(winner.allocatedBy.toString()) ?? 'User',
          ),
          replayed: true,
        };
      }
      throw new AppError(
        'A concurrent advance allocation conflicted. Please retry with the same idempotency key.',
        409,
        'CONFLICT',
      );
    }
    throw error;
  }
}

// --- 4. Read APIs: Payments, Receipts & Unallocated Advances ---

export async function listCustomerPayments(
  shopId: string,
  options: {
    customerId?: string;
    method?: string;
    status?: string;
    verificationSource?: string;
    fromDate?: string;
    toDate?: string;
    excludeNonCollections?: boolean;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedCustomerPaymentsResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');

  const filter: Record<string, unknown> = { shopId: shopObjId };
  const summaryBaseFilter: Record<string, unknown> = { shopId: shopObjId };

  if (options.customerId) {
    const customerObjId = assertObjectId(options.customerId, 'Customer');
    const exists = await CustomerModel.exists({ _id: customerObjId, shopId: shopObjId });
    if (!exists) {
      throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
    }
    filter.customerId = customerObjId;
    summaryBaseFilter.customerId = customerObjId;
  }

  if (
    options.method &&
    [
      'CASH',
      'UPI',
      'CARD',
      'BANK_TRANSFER',
      'CHEQUE',
      'OTHER',
      'OPENING_ADVANCE',
      'RETURN_CREDIT_ADVANCE',
    ].includes(options.method)
  ) {
    filter.method = options.method;
  }

  if (options.status && ['RECORDED', 'RECORDED_MANUAL', 'REVERSED'].includes(options.status)) {
    filter.status = options.status;
  }

  if (options.excludeNonCollections) {
    filter.verificationSource = { $in: ['CASH_COUNTER', 'MANUAL_ENTRY'] };
  } else if (
    options.verificationSource &&
    ['CASH_COUNTER', 'MANUAL_ENTRY', 'OPENING_MIGRATION', 'RETURN_SETTLEMENT'].includes(
      options.verificationSource,
    )
  ) {
    filter.verificationSource = options.verificationSource;
  }

  if (options.fromDate || options.toDate) {
    const range: Record<string, string> = {};
    if (options.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate)) {
      range.$gte = options.fromDate;
    }
    if (options.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate)) {
      range.$lte = options.toDate;
    }
    if (Object.keys(range).length > 0) {
      filter.paymentDate = range;
      summaryBaseFilter.paymentDate = range;
    }
  }

  const page =
    Number.isFinite(options.page) && (options.page ?? 1) >= 1 ? Math.floor(options.page!) : 1;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 20) >= 1
      ? Math.min(100, Math.floor(options.limit!))
      : 20;
  const skip = (page - 1) * limit;

  const [total, docs, summary] = await Promise.all([
    CustomerPaymentModel.countDocuments(filter),
    CustomerPaymentModel.find(filter)
      .sort({ paymentDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    computeCollectionSummary(summaryBaseFilter),
  ]);

  const [userMap, customerMap] = await Promise.all([
    loadUserNamesMap(docs.flatMap((d) => [d.collectedBy, d.reversedBy])),
    options.customerId
      ? Promise.resolve(new Map<string, string>())
      : loadCustomerNamesMap(
          shopObjId,
          docs.map((d) => d.customerId),
        ),
  ]);

  return {
    items: docs.map((d) =>
      toCustomerPaymentDto(
        d as CustomerPaymentDocument,
        userMap.get(d.collectedBy.toString()) ?? 'User',
        d.reversedBy ? (userMap.get(d.reversedBy.toString()) ?? 'User') : null,
        customerMap.get(d.customerId.toString()),
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    summary,
  };
}

export async function getCustomerPaymentById(
  shopId: string,
  customerId: string,
  paymentId: string,
): Promise<{
  payment: CustomerPaymentDto;
  allocationEvents: CustomerAllocationEventDto[];
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const paymentObjId = assertObjectId(paymentId, 'Payment');

  const doc = await CustomerPaymentModel.findOne({
    _id: paymentObjId,
    shopId: shopObjId,
    customerId: customerObjId,
  }).lean();
  if (!doc) {
    throw new AppError('Customer payment not found for this customer and shop.', 404, 'NOT_FOUND');
  }

  const events = await CustomerAllocationEventModel.find({
    shopId: shopObjId,
    paymentId: paymentObjId,
    customerId: customerObjId,
  })
    .sort({ createdAt: 1 })
    .lean();

  const userMap = await loadUserNamesMap([
    doc.collectedBy,
    doc.reversedBy,
    ...events.map((e) => e.allocatedBy),
  ]);

  return {
    payment: toCustomerPaymentDto(
      doc as CustomerPaymentDocument,
      userMap.get(doc.collectedBy.toString()) ?? 'User',
      doc.reversedBy ? (userMap.get(doc.reversedBy.toString()) ?? 'User') : null,
    ),
    allocationEvents: events.map((e) =>
      toAllocationEventDto(
        e as CustomerAllocationEventDocument,
        userMap.get(e.allocatedBy.toString()) ?? 'User',
      ),
    ),
  };
}

export async function getCustomerAdvances(
  shopId: string,
  customerId: string,
): Promise<CustomerAdvancesResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');

  const exists = await CustomerModel.exists({ _id: customerObjId, shopId: shopObjId });
  if (!exists) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const docs = await CustomerPaymentModel.find({
    shopId: shopObjId,
    customerId: customerObjId,
    status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
    unallocatedAdvanceMinor: { $gt: 0 },
  })
    .sort({ paymentDate: 1, createdAt: 1 })
    .lean();

  const userMap = await loadUserNamesMap(docs.map((d) => d.collectedBy));

  let totalUnallocatedAdvanceMinor = 0;
  let openingMigrationAdvanceMinor = 0;
  for (const d of docs) {
    totalUnallocatedAdvanceMinor += d.unallocatedAdvanceMinor;
    if (d.verificationSource === 'OPENING_MIGRATION') {
      openingMigrationAdvanceMinor += d.unallocatedAdvanceMinor;
    }
  }

  return {
    customerId: customerObjId.toString(),
    totalUnallocatedAdvanceMinor,
    openingMigrationAdvanceMinor,
    items: docs.map((d) =>
      toCustomerPaymentDto(
        d as CustomerPaymentDocument,
        userMap.get(d.collectedBy.toString()) ?? 'User',
      ),
    ),
  };
}
