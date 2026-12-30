import mongoose from 'mongoose';
import type {
  CreateCustomerAdjustmentRequest,
  CustomerAdjustmentAllocationDto,
  CustomerAdjustmentDto,
  PaginatedCustomerAdjustmentsResponse,
  ShopRole,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { runInStrictTransaction } from '../inventory/inventory.service.js';
import { hashRequestPayload } from '../purchases/purchases.helpers.js';
import { roleHasPermission } from '../rbac/permissions.js';
import {
  calculateReceivableOutstanding,
  deriveCustomerDueDate,
  getIndianFinancialYearCode,
} from './calculations.js';
import { CustomerModel } from './customer.model.js';
import {
  CustomerAdjustmentModel,
  type CustomerAdjustmentDocument,
} from './customerAdjustment.model.js';
import { CustomerLedgerEntryModel } from './customerLedgerEntry.model.js';
import { CustomerReceivableModel } from './customerReceivable.model.js';
import { loadUserNamesMap } from './customers-payments.service.js';
import { todayIstDateOnly } from './customers-receivables.service.js';
import { ensureShopCreditPolicy } from './customers.service.js';
import {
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

function toAdjustmentDto(
  doc: CustomerAdjustmentDocument,
  createdByName: string,
): CustomerAdjustmentDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    customerId: doc.customerId.toString(),
    adjustmentNumber: doc.adjustmentNumber,
    adjustmentDate: doc.adjustmentDate,
    direction: doc.direction,
    amountMinor: doc.amountMinor,
    reason: doc.reason,
    notes: doc.notes ?? null,
    createdReceivableId: doc.createdReceivableId ? doc.createdReceivableId.toString() : null,
    affectedReceivables: doc.affectedReceivables.map((a) => ({
      receivableId: a.receivableId.toString(),
      receivableNumber: a.receivableNumber,
      appliedMinor: a.appliedMinor,
      previousOutstandingMinor: a.previousOutstandingMinor,
      resultingOutstandingMinor: a.resultingOutstandingMinor,
      resultingStatus: a.resultingStatus,
    })),
    ledgerEntryId: doc.ledgerEntryId.toString(),
    createdByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

/**
 * Owner-only manual credit/debit adjustment on a customer Khata account.
 *
 * - DEBIT_RECEIVABLE (+amountMinor): creates an adjustment-backed CustomerReceivable
 *   (sourceType: 'CREDIT_ADJUSTMENT', no fake Sale/Payment/Refund) + positive CREDIT_ADJUSTMENT
 *   ledger entry.
 * - CREDIT_RECEIVABLE (-amountMinor): reduces eligible open/partially-paid receivables
 *   (explicit target or deterministic FIFO: dueDate ASC, issueDate ASC, _id ASC) via
 *   adjustedDownMinor + negative CREDIT_ADJUSTMENT ledger entry. Rejects excess amounts;
 *   never creates negative receivables or silent unallocated advances.
 */
export async function createCustomerAdjustment(
  shopId: string,
  customerId: string,
  actorUserId: string,
  actorRole: ShopRole,
  input: CreateCustomerAdjustmentRequest,
): Promise<{
  adjustment: CustomerAdjustmentDto;
  replayed: boolean;
}> {
  // Defense-in-depth authorization guard (route also enforces authorize('customers.adjustments.create')).
  if (!roleHasPermission(actorRole, 'customers.adjustments.create')) {
    throw new AppError(
      'Only the shop owner can create manual customer Khata adjustments.',
      403,
      'INSUFFICIENT_PERMISSION',
    );
  }

  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new AppError(
      'Adjustment amount must be a positive safe integer in paise.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const normalizedReason = input.reason.trim();
  if (normalizedReason.length < 3 || normalizedReason.length > 300) {
    throw new AppError(
      'A mandatory audit reason between 3 and 300 characters is required.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const actorObjId = assertObjectId(actorUserId, 'User');
  const targetRecObjId = input.targetReceivableId
    ? assertObjectId(input.targetReceivableId, 'Receivable')
    : null;

  if (input.direction === 'DEBIT_RECEIVABLE' && targetRecObjId) {
    throw new AppError(
      'A debit adjustment creates a new receivable and cannot target an existing one.',
      400,
      'VALIDATION_ERROR',
    );
  }

  // Initialize default shop policy OUTSIDE the transaction to prevent E11000 aborts.
  const policy = await ensureShopCreditPolicy(shopObjId, actorObjId);

  const requestHash = hashRequestPayload({
    customerId: customerObjId.toString(),
    direction: input.direction,
    amountMinor: input.amountMinor,
    targetReceivableId: targetRecObjId ? targetRecObjId.toString() : null,
    dueDate: input.dueDate ?? null,
    reason: normalizedReason,
    notes: input.notes ?? null,
  });

  try {
    return await runInStrictTransaction(async (session) => {
      // 1. Serialize mutations on this customer.
      const customer = await lockCustomerInSession({
        shopId: shopObjId,
        customerId: customerObjId,
        session,
      });

      // 2. Durable idempotency check inside the serialized transaction.
      const priorByKey = await CustomerAdjustmentModel.findOne(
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
            'This idempotency key was already used for a different customer adjustment payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return {
          adjustment: priorByKey.responseSnapshot as CustomerAdjustmentDto,
          replayed: true,
        };
      }

      // 3. Reject archived customers.
      if (customer.status === 'ARCHIVED') {
        throw new AppError(
          'Archived customers cannot receive manual Khata adjustments.',
          409,
          'CUSTOMER_ARCHIVED',
        );
      }

      const adjustmentDate = todayIstDateOnly();
      const fy = getIndianFinancialYearCode(new Date(`${adjustmentDate}T12:00:00+05:30`));
      const adjustmentId = new mongoose.Types.ObjectId();
      const adjustmentNumber = await nextCustomerDocNumber({
        shopId: shopObjId,
        financialYear: fy,
        prefix: 'ADJ',
        session,
      });

      let createdReceivableId: mongoose.Types.ObjectId | null = null;
      const affectedReceivables: Array<{
        receivableId: mongoose.Types.ObjectId;
        receivableNumber: string;
        appliedMinor: number;
        previousOutstandingMinor: number;
        resultingOutstandingMinor: number;
        resultingStatus: 'OPEN' | 'PARTIALLY_PAID' | 'SETTLED';
      }> = [];

      if (input.direction === 'DEBIT_RECEIVABLE') {
        const dueDate = deriveCustomerDueDate({
          issueDate: adjustmentDate,
          dueDate: input.dueDate ?? null,
          creditPeriodDays: customer.creditPeriodDays ?? policy.defaultCreditPeriodDays,
        });
        const receivableNumber = await nextCustomerDocNumber({
          shopId: shopObjId,
          financialYear: fy,
          prefix: 'REC',
          session,
        });

        const [createdRec] = await CustomerReceivableModel.create(
          [
            {
              shopId: shopObjId,
              customerId: customerObjId,
              receivableNumber,
              sourceType: 'CREDIT_ADJUSTMENT',
              sourceDocId: adjustmentId,
              invoiceNumber: null,
              issueDate: adjustmentDate,
              dueDate,
              principalMinor: input.amountMinor,
              paidMinor: 0,
              returnedMinor: 0,
              adjustedDownMinor: 0,
              outstandingMinor: input.amountMinor,
              status: 'OPEN',
              overrideApprovedBy: null,
              overrideReason: null,
              reason: normalizedReason,
              notes: input.notes ?? null,
              idempotencyKey: input.idempotencyKey,
              requestHash,
              createdBy: actorObjId,
            },
          ],
          { session },
        );

        if (!createdRec) {
          throw new Error('Failed to create adjustment-backed customer receivable.');
        }

        createdReceivableId = createdRec._id;
        affectedReceivables.push({
          receivableId: createdRec._id,
          receivableNumber: createdRec.receivableNumber,
          appliedMinor: input.amountMinor,
          previousOutstandingMinor: 0,
          resultingOutstandingMinor: input.amountMinor,
          resultingStatus: 'OPEN',
        });
      } else {
        // CREDIT_RECEIVABLE: reduce eligible open/partially-paid receivables via adjustedDownMinor.
        let eligibleDocs;
        if (targetRecObjId) {
          const owned = await assertReceivablesOwnedByCustomer({
            shopId: shopObjId,
            customerId: customerObjId,
            receivableIds: [targetRecObjId],
            session,
          });
          const target = owned[0]!;
          if (
            (target.status !== 'OPEN' && target.status !== 'PARTIALLY_PAID') ||
            target.outstandingMinor <= 0
          ) {
            throw new AppError(
              `Receivable ${target.receivableNumber} has no outstanding balance to adjust down.`,
              409,
              'OVERPAYMENT_NOT_ALLOWED',
            );
          }
          if (input.amountMinor > target.outstandingMinor) {
            throw new AppError(
              `Credit adjustment exceeds outstanding balance on receivable ${target.receivableNumber}.`,
              409,
              'OVERPAYMENT_NOT_ALLOWED',
            );
          }
          eligibleDocs = [target];
        } else {
          eligibleDocs = await CustomerReceivableModel.find(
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
        }

        const totalEligibleBig = eligibleDocs.reduce(
          (acc, r) => acc + BigInt(r.outstandingMinor),
          0n,
        );
        if (totalEligibleBig < BigInt(input.amountMinor)) {
          throw new AppError(
            'Credit adjustment amount exceeds customer eligible outstanding balance. Excess cannot silently become an unallocated advance.',
            409,
            'OVERPAYMENT_NOT_ALLOWED',
          );
        }

        let remainingBig = BigInt(input.amountMinor);
        for (const recDoc of eligibleDocs) {
          if (remainingBig <= 0n) break;
          const outstandingBig = BigInt(recDoc.outstandingMinor);
          const appliedMinor = Number(
            remainingBig < outstandingBig ? remainingBig : outstandingBig,
          );

          const nextAdjustedDown = recDoc.adjustedDownMinor + appliedMinor;
          const nextState = calculateReceivableOutstanding({
            principalMinor: recDoc.principalMinor,
            paidMinor: recDoc.paidMinor,
            returnedMinor: recDoc.returnedMinor,
            adjustedDownMinor: nextAdjustedDown,
          });
          if (
            nextState.status !== 'OPEN' &&
            nextState.status !== 'PARTIALLY_PAID' &&
            nextState.status !== 'SETTLED'
          ) {
            throw new AppError(
              `Unexpected status "${nextState.status}" after applying credit adjustment to ${recDoc.receivableNumber}.`,
              409,
              'CONFLICT',
            );
          }

          const updatedRec = await CustomerReceivableModel.findOneAndUpdate(
            {
              _id: recDoc._id,
              shopId: shopObjId,
              customerId: customerObjId,
              status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
              outstandingMinor: { $gte: appliedMinor },
            },
            {
              $inc: {
                adjustedDownMinor: appliedMinor,
                outstandingMinor: -appliedMinor,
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

          affectedReceivables.push({
            receivableId: recDoc._id,
            receivableNumber: recDoc.receivableNumber,
            appliedMinor,
            previousOutstandingMinor: recDoc.outstandingMinor,
            resultingOutstandingMinor: updatedRec.outstandingMinor,
            resultingStatus: nextState.status,
          });
          remainingBig -= BigInt(appliedMinor);
        }
      }

      // Write corresponding signed CustomerLedgerEntry.
      const signedAmountMinor =
        input.direction === 'DEBIT_RECEIVABLE' ? input.amountMinor : -input.amountMinor;
      const [ledgerEntry] = await CustomerLedgerEntryModel.create(
        [
          {
            shopId: shopObjId,
            customerId: customerObjId,
            entryType: 'CREDIT_ADJUSTMENT',
            direction: input.direction,
            signedAmountMinor,
            currency: 'INR',
            entryDate: adjustmentDate,
            sourceDocType: 'CUSTOMER_ADJUSTMENT',
            sourceDocId: adjustmentId,
            sourceDocRef: adjustmentNumber,
            notes: normalizedReason,
            createdBy: actorObjId,
          },
        ],
        { session },
      );

      if (!ledgerEntry) {
        throw new Error('Failed to create CREDIT_ADJUSTMENT ledger entry.');
      }

      const names = await loadUserNamesMap([actorObjId]);
      const createdByName = names.get(actorObjId.toString()) ?? 'User';
      const createdAt = new Date();
      const affectedDtos: CustomerAdjustmentAllocationDto[] = affectedReceivables.map((a) => ({
        receivableId: a.receivableId.toString(),
        receivableNumber: a.receivableNumber,
        appliedMinor: a.appliedMinor,
        previousOutstandingMinor: a.previousOutstandingMinor,
        resultingOutstandingMinor: a.resultingOutstandingMinor,
        resultingStatus: a.resultingStatus,
      }));
      const adjustmentDto: CustomerAdjustmentDto = {
        id: adjustmentId.toString(),
        shopId: shopObjId.toString(),
        customerId: customerObjId.toString(),
        adjustmentNumber,
        adjustmentDate,
        direction: input.direction,
        amountMinor: input.amountMinor,
        reason: normalizedReason,
        notes: input.notes ?? null,
        createdReceivableId: createdReceivableId ? createdReceivableId.toString() : null,
        affectedReceivables: affectedDtos,
        ledgerEntryId: ledgerEntry._id.toString(),
        createdByName,
        createdAt: createdAt.toISOString(),
      };

      const [createdAdjustment] = await CustomerAdjustmentModel.create(
        [
          {
            _id: adjustmentId,
            shopId: shopObjId,
            customerId: customerObjId,
            adjustmentNumber,
            adjustmentDate,
            direction: input.direction,
            amountMinor: input.amountMinor,
            reason: normalizedReason,
            notes: input.notes ?? null,
            createdReceivableId,
            affectedReceivables,
            ledgerEntryId: ledgerEntry._id,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            responseSnapshot: adjustmentDto,
            createdBy: actorObjId,
          },
        ],
        { session },
      );

      if (!createdAdjustment) {
        throw new Error('Failed to create customer adjustment record.');
      }

      return {
        adjustment: toAdjustmentDto(createdAdjustment, createdByName),
        replayed: false,
      };
    });
  } catch (error) {
    // Recover duplicate-key races OUTSIDE the aborted MongoDB transaction.
    if (isDuplicateKeyError(error)) {
      const winner = await CustomerAdjustmentModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (winner) {
        if (
          winner.requestHash !== requestHash ||
          winner.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different customer adjustment payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        return {
          adjustment: winner.responseSnapshot as CustomerAdjustmentDto,
          replayed: true,
        };
      }
      throw new AppError(
        'A concurrent customer adjustment conflicted. Please retry with the same idempotency key.',
        409,
        'CONFLICT',
      );
    }
    throw error;
  }
}

export async function listCustomerAdjustments(
  shopId: string,
  customerId: string,
  options: { direction?: string; page?: number; limit?: number },
): Promise<PaginatedCustomerAdjustmentsResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');

  const exists = await CustomerModel.exists({ _id: customerObjId, shopId: shopObjId });
  if (!exists) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const filter: Record<string, unknown> = { shopId: shopObjId, customerId: customerObjId };
  if (options.direction === 'DEBIT_RECEIVABLE' || options.direction === 'CREDIT_RECEIVABLE') {
    filter.direction = options.direction;
  }

  const page =
    Number.isFinite(options.page) && (options.page ?? 1) >= 1 ? Math.floor(options.page!) : 1;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 20) >= 1
      ? Math.min(100, Math.floor(options.limit!))
      : 20;
  const skip = (page - 1) * limit;

  const [total, docs] = await Promise.all([
    CustomerAdjustmentModel.countDocuments(filter),
    CustomerAdjustmentModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const userMap = await loadUserNamesMap(docs.map((d) => d.createdBy));
  return {
    items: docs.map((d) =>
      toAdjustmentDto(
        d as CustomerAdjustmentDocument,
        userMap.get(d.createdBy.toString()) ?? 'User',
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
