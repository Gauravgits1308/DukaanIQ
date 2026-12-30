import mongoose from 'mongoose';
import type {
  CustomerPaymentDto,
  CustomerPaymentReversalAllocationDto,
  CustomerPaymentReversalEventDto,
  ReverseCustomerPaymentRequest,
  ShopRole,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { runInStrictTransaction } from '../inventory/inventory.service.js';
import { hashRequestPayload } from '../purchases/purchases.helpers.js';
import { roleHasPermission } from '../rbac/permissions.js';
import { assertPaymentConservation, calculateReceivableOutstanding } from './calculations.js';
import { CustomerLedgerEntryModel } from './customerLedgerEntry.model.js';
import { CustomerPaymentModel } from './customerPayment.model.js';
import {
  CustomerPaymentReversalEventModel,
  type CustomerPaymentReversalEventDocument,
} from './customerPaymentReversalEvent.model.js';
import { CustomerReceivableModel } from './customerReceivable.model.js';
import { loadUserNamesMap, toCustomerPaymentDto } from './customers-payments.service.js';
import { todayIstDateOnly } from './customers-receivables.service.js';
import { assertCustomerPaymentOwnedByCustomer, lockCustomerInSession } from './integrity.js';

const REVERSIBLE_COLLECTION_METHODS = new Set<string>([
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
  'CHEQUE',
  'OTHER',
]);

const REVERSIBLE_VERIFICATION_SOURCES = new Set<string>(['CASH_COUNTER', 'MANUAL_ENTRY']);

function assertObjectId(id: string, label: string): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`${label} not found in this shop.`, 404, 'NOT_FOUND');
  }
  return new mongoose.Types.ObjectId(id);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

interface ReversePaymentResponseSnapshot {
  payment: CustomerPaymentDto;
  reversal: CustomerPaymentReversalEventDto;
}

function toReversalEventDto(
  doc: CustomerPaymentReversalEventDocument,
  reversedByName: string,
): CustomerPaymentReversalEventDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    customerId: doc.customerId.toString(),
    paymentId: doc.paymentId.toString(),
    paymentReceiptNumber: doc.paymentReceiptNumber,
    reversalNumber: doc.reversalNumber,
    reversalDate: doc.reversalDate,
    reversedAmountMinor: doc.reversedAmountMinor,
    reversedAllocatedMinor: doc.reversedAllocatedMinor,
    reversedUnallocatedAdvanceMinor: doc.reversedUnallocatedAdvanceMinor,
    restoredAllocations: doc.restoredAllocations.map((a) => ({
      receivableId: a.receivableId.toString(),
      receivableNumber: a.receivableNumber,
      restoredMinor: a.restoredMinor,
      previousOutstandingMinor: a.previousOutstandingMinor,
      resultingOutstandingMinor: a.resultingOutstandingMinor,
      resultingStatus: a.resultingStatus,
    })),
    ledgerEntryId: doc.ledgerEntryId.toString(),
    reason: doc.reason,
    reversedByName,
    createdAt: doc.createdAt.toISOString(),
  };
}

/**
 * Owner-only reversal of a genuine customer collection (`CASH_COUNTER` / `MANUAL_ENTRY`).
 *
 * Accounting guarantees (executed atomically inside one strict MongoDB transaction):
 * - Restores every receivable previously settled by this payment (aggregating multi-event allocations).
 * - Eliminates any remaining unallocated advance (`unallocatedAdvanceMinor = 0` on REVERSED payment).
 * - Appends a positive compensating `PAYMENT_REVERSAL` (`DEBIT_RECEIVABLE`) `CustomerLedgerEntry`.
 * - Persists an immutable `CustomerPaymentReversalEvent` audit & idempotency record.
 * - Never deletes or rewrites original `CustomerPayment.allocations`, `CustomerAllocationEvent`,
 *   or historical `CustomerLedgerEntry` documents.
 */
export async function reverseCustomerPayment(
  shopId: string,
  customerId: string,
  paymentId: string,
  actorUserId: string,
  actorRole: ShopRole,
  input: ReverseCustomerPaymentRequest,
): Promise<{
  payment: CustomerPaymentDto;
  reversal: CustomerPaymentReversalEventDto;
  replayed: boolean;
}> {
  // Defense-in-depth authorization guard (route also enforces authorize('customers.payments.reverse')).
  if (!roleHasPermission(actorRole, 'customers.payments.reverse')) {
    throw new AppError(
      'Only the shop owner can reverse customer payments.',
      403,
      'INSUFFICIENT_PERMISSION',
    );
  }

  const normalizedReason = input.reason.trim();
  if (normalizedReason.length < 3) {
    throw new AppError(
      'A non-empty reversal reason (at least 3 characters) is required.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const paymentObjId = assertObjectId(paymentId, 'Payment');
  const actorObjId = assertObjectId(actorUserId, 'User');

  const requestHash = hashRequestPayload({
    customerId: customerObjId.toString(),
    paymentId: paymentObjId.toString(),
    reason: normalizedReason,
  });

  try {
    return await runInStrictTransaction(async (session) => {
      // 1. Serialize all customer mutations using the document-level customer lock.
      await lockCustomerInSession({
        shopId: shopObjId,
        customerId: customerObjId,
        session,
      });

      // 2. Durable idempotency check inside the serialized transaction.
      const priorByKey = await CustomerPaymentReversalEventModel.findOne(
        { shopId: shopObjId, idempotencyKey: input.idempotencyKey },
        null,
        { session },
      ).lean();

      if (priorByKey) {
        if (
          priorByKey.requestHash !== requestHash ||
          priorByKey.paymentId.toString() !== paymentObjId.toString() ||
          priorByKey.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different payment reversal payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const snapshot = priorByKey.responseSnapshot as ReversePaymentResponseSnapshot;
        return {
          payment: snapshot.payment,
          reversal: snapshot.reversal,
          replayed: true,
        };
      }

      // 3. Load and verify strict same-shop and same-customer payment ownership.
      const payment = await assertCustomerPaymentOwnedByCustomer({
        shopId: shopObjId,
        customerId: customerObjId,
        paymentId: paymentObjId,
        session,
      });

      // 4. Validate reversal eligibility from status, method, verificationSource, and prior reversal events.
      if (payment.status === 'REVERSED') {
        throw new AppError('This payment has already been reversed.', 409, 'CONFLICT');
      }
      if (
        !REVERSIBLE_COLLECTION_METHODS.has(payment.method) ||
        !REVERSIBLE_VERIFICATION_SOURCES.has(payment.verificationSource)
      ) {
        throw new AppError(
          'Only genuine customer collections (CASH, UPI, CARD, BANK_TRANSFER, CHEQUE, OTHER) can be reversed. Opening migration and return-derived advances cannot be reversed here.',
          409,
          'PAYMENT_REVERSAL_NOT_ALLOWED',
        );
      }

      const existingReversal = await CustomerPaymentReversalEventModel.exists({
        shopId: shopObjId,
        paymentId: payment._id,
      }).session(session);
      if (existingReversal) {
        throw new AppError('This payment has already been reversed.', 409, 'CONFLICT');
      }

      assertPaymentConservation({
        amountMinor: payment.amountMinor,
        allocatedTotalMinor: payment.allocatedTotalMinor,
        unallocatedAdvanceMinor: payment.unallocatedAdvanceMinor,
      });

      // Aggregate embedded allocations per receivable (a payment may have multiple allocation events
      // targeting the same receivable over time).
      const restoreByRecId = new Map<string, bigint>();
      let embeddedSumBig = 0n;
      for (const alloc of payment.allocations) {
        const key = alloc.receivableId.toString();
        const amtBig = BigInt(alloc.allocatedMinor);
        restoreByRecId.set(key, (restoreByRecId.get(key) ?? 0n) + amtBig);
        embeddedSumBig += amtBig;
      }
      if (embeddedSumBig !== BigInt(payment.allocatedTotalMinor)) {
        throw new AppError(
          'Payment allocation history does not reconcile with allocatedTotalMinor; reversal aborted.',
          409,
          'CONFLICT',
        );
      }

      // 5. Restore every affected receivable in deterministic ID order.
      const sortedRecIds = [...restoreByRecId.keys()].sort();
      const restoredAllocations: Array<{
        receivableId: mongoose.Types.ObjectId;
        receivableNumber: string;
        restoredMinor: number;
        previousOutstandingMinor: number;
        resultingOutstandingMinor: number;
        resultingStatus: 'OPEN' | 'PARTIALLY_PAID';
      }> = [];

      if (sortedRecIds.length > 0) {
        const recDocs = await CustomerReceivableModel.find(
          {
            _id: { $in: sortedRecIds.map((id) => new mongoose.Types.ObjectId(id)) },
            shopId: shopObjId,
            customerId: customerObjId,
          },
          null,
          { session },
        ).lean();

        if (recDocs.length !== sortedRecIds.length) {
          throw new AppError(
            'One or more allocated receivables could not be found for this customer and shop.',
            409,
            'CONFLICT',
          );
        }

        const recMap = new Map(recDocs.map((r) => [r._id.toString(), r]));
        for (const recIdStr of sortedRecIds) {
          const recDoc = recMap.get(recIdStr)!;
          const restoreMinor = Number(restoreByRecId.get(recIdStr)!);
          if (restoreMinor > recDoc.paidMinor) {
            throw new AppError(
              `Cannot restore more than paidMinor on receivable ${recDoc.receivableNumber}.`,
              409,
              'CONFLICT',
            );
          }

          const nextPaid = recDoc.paidMinor - restoreMinor;
          const nextState = calculateReceivableOutstanding({
            principalMinor: recDoc.principalMinor,
            paidMinor: nextPaid,
            returnedMinor: recDoc.returnedMinor,
            adjustedDownMinor: recDoc.adjustedDownMinor,
          });
          if (nextState.status !== 'OPEN' && nextState.status !== 'PARTIALLY_PAID') {
            throw new AppError(
              `Unexpected status "${nextState.status}" after restoring receivable ${recDoc.receivableNumber}.`,
              409,
              'CONFLICT',
            );
          }

          const updatedRec = await CustomerReceivableModel.findOneAndUpdate(
            {
              _id: recDoc._id,
              shopId: shopObjId,
              customerId: customerObjId,
              paidMinor: { $gte: restoreMinor },
            },
            {
              $inc: {
                paidMinor: -restoreMinor,
                outstandingMinor: restoreMinor,
              },
              $set: { status: nextState.status },
            },
            { session, returnDocument: 'after' },
          ).exec();

          if (!updatedRec) {
            throw new AppError(
              `Failed to restore receivable ${recDoc.receivableNumber} due to concurrent modification.`,
              409,
              'CONFLICT',
            );
          }

          restoredAllocations.push({
            receivableId: recDoc._id,
            receivableNumber: recDoc.receivableNumber,
            restoredMinor: restoreMinor,
            previousOutstandingMinor: recDoc.outstandingMinor,
            resultingOutstandingMinor: updatedRec.outstandingMinor,
            resultingStatus: nextState.status,
          });
        }
      }

      const reversalDate = todayIstDateOnly();
      const reversalNumber = `REV-${payment.receiptNumber}`;
      const reversedAt = new Date();

      // 6. Write positive compensating PAYMENT_REVERSAL ledger entry.
      const [reversalLedger] = await CustomerLedgerEntryModel.create(
        [
          {
            shopId: shopObjId,
            customerId: customerObjId,
            entryType: 'PAYMENT_REVERSAL',
            direction: 'DEBIT_RECEIVABLE',
            signedAmountMinor: payment.amountMinor,
            currency: 'INR',
            entryDate: reversalDate,
            sourceDocType: 'CUSTOMER_PAYMENT',
            sourceDocId: payment._id,
            sourceDocRef: reversalNumber,
            notes: `Reversal of ${payment.receiptNumber}: ${normalizedReason}`.slice(0, 300),
            createdBy: actorObjId,
          },
        ],
        { session },
      );

      if (!reversalLedger) {
        throw new Error('Failed to create compensating PAYMENT_REVERSAL ledger entry.');
      }

      const names = await loadUserNamesMap([payment.collectedBy, actorObjId]);
      const collectedByName = names.get(payment.collectedBy.toString()) ?? 'User';
      const reversedByName = names.get(actorObjId.toString()) ?? 'User';

      // Build deterministic DTO snapshots before persisting the reversal event.
      const reversalEventId = new mongoose.Types.ObjectId();
      const reversedPaymentDto: CustomerPaymentDto = {
        ...toCustomerPaymentDto(payment, collectedByName, reversedByName),
        status: 'REVERSED',
        unallocatedAdvanceMinor: 0,
        reversedAt: reversedAt.toISOString(),
        reversedByName,
        reversalReason: normalizedReason,
      };
      const restoredDtos: CustomerPaymentReversalAllocationDto[] = restoredAllocations.map((a) => ({
        receivableId: a.receivableId.toString(),
        receivableNumber: a.receivableNumber,
        restoredMinor: a.restoredMinor,
        previousOutstandingMinor: a.previousOutstandingMinor,
        resultingOutstandingMinor: a.resultingOutstandingMinor,
        resultingStatus: a.resultingStatus,
      }));
      const reversalDto: CustomerPaymentReversalEventDto = {
        id: reversalEventId.toString(),
        shopId: shopObjId.toString(),
        customerId: customerObjId.toString(),
        paymentId: payment._id.toString(),
        paymentReceiptNumber: payment.receiptNumber,
        reversalNumber,
        reversalDate,
        reversedAmountMinor: payment.amountMinor,
        reversedAllocatedMinor: payment.allocatedTotalMinor,
        reversedUnallocatedAdvanceMinor: payment.unallocatedAdvanceMinor,
        restoredAllocations: restoredDtos,
        ledgerEntryId: reversalLedger._id.toString(),
        reason: normalizedReason,
        reversedByName,
        createdAt: reversedAt.toISOString(),
      };

      // 7. Persist append-only CustomerPaymentReversalEvent with response snapshot.
      const [createdReversal] = await CustomerPaymentReversalEventModel.create(
        [
          {
            _id: reversalEventId,
            shopId: shopObjId,
            customerId: customerObjId,
            paymentId: payment._id,
            paymentReceiptNumber: payment.receiptNumber,
            reversalNumber,
            reversalDate,
            reversedAmountMinor: payment.amountMinor,
            reversedAllocatedMinor: payment.allocatedTotalMinor,
            reversedUnallocatedAdvanceMinor: payment.unallocatedAdvanceMinor,
            restoredAllocations,
            ledgerEntryId: reversalLedger._id,
            reason: normalizedReason,
            idempotencyKey: input.idempotencyKey,
            requestHash,
            responseSnapshot: {
              payment: reversedPaymentDto,
              reversal: reversalDto,
            } satisfies ReversePaymentResponseSnapshot,
            reversedBy: actorObjId,
          },
        ],
        { session },
      );

      if (!createdReversal) {
        throw new Error('Failed to create customer payment reversal event.');
      }

      // 8. Mark original payment as REVERSED via atomic conditional update (preserving historical allocations).
      const updatedPayment = await CustomerPaymentModel.findOneAndUpdate(
        {
          _id: payment._id,
          shopId: shopObjId,
          customerId: customerObjId,
          status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
          allocatedTotalMinor: payment.allocatedTotalMinor,
          unallocatedAdvanceMinor: payment.unallocatedAdvanceMinor,
        },
        {
          $set: {
            status: 'REVERSED',
            unallocatedAdvanceMinor: 0,
            reversedAt,
            reversedBy: actorObjId,
            reversalReason: normalizedReason,
          },
        },
        { session, returnDocument: 'after' },
      ).exec();

      if (!updatedPayment) {
        throw new AppError(
          'Payment state changed concurrently and could not be reversed.',
          409,
          'CONFLICT',
        );
      }

      return {
        payment: toCustomerPaymentDto(updatedPayment, collectedByName, reversedByName),
        reversal: toReversalEventDto(createdReversal, reversedByName),
        replayed: false,
      };
    });
  } catch (error) {
    // Recover duplicate-key races OUTSIDE the aborted MongoDB transaction.
    if (isDuplicateKeyError(error)) {
      const winnerByKey = await CustomerPaymentReversalEventModel.findOne({
        shopId: shopObjId,
        idempotencyKey: input.idempotencyKey,
      }).lean();

      if (winnerByKey) {
        if (
          winnerByKey.requestHash !== requestHash ||
          winnerByKey.paymentId.toString() !== paymentObjId.toString() ||
          winnerByKey.customerId.toString() !== customerObjId.toString()
        ) {
          throw new AppError(
            'This idempotency key was already used for a different payment reversal payload.',
            409,
            'IDEMPOTENCY_KEY_REUSED',
          );
        }
        const snapshot = winnerByKey.responseSnapshot as ReversePaymentResponseSnapshot;
        return {
          payment: snapshot.payment,
          reversal: snapshot.reversal,
          replayed: true,
        };
      }

      const winnerByPayment = await CustomerPaymentReversalEventModel.exists({
        shopId: shopObjId,
        paymentId: paymentObjId,
      });
      if (winnerByPayment) {
        throw new AppError('This payment has already been reversed.', 409, 'CONFLICT');
      }
    }
    throw error;
  }
}
