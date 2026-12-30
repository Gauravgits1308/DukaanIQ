import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from '../purchases/immutability.js';

const restoredReceivableAllocationSchema = new Schema(
  {
    receivableId: { type: Schema.Types.ObjectId, ref: 'CustomerReceivable', required: true },
    receivableNumber: { type: String, required: true, trim: true, maxlength: 40 },
    restoredMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'restoredMinor must be a positive integer in paise.',
      },
    },
    previousOutstandingMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'previousOutstandingMinor must be a non-negative integer in paise.',
      },
    },
    resultingOutstandingMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'resultingOutstandingMinor must be a positive integer in paise.',
      },
    },
    resultingStatus: {
      type: String,
      enum: ['OPEN', 'PARTIALLY_PAID'],
      required: true,
    },
  },
  { _id: false },
);

// Strictly append-only audit & idempotency record for Owner-only customer payment reversals.
// Original CustomerPayment, CustomerAllocationEvent, and CustomerLedgerEntry rows are never deleted or rewritten.
const customerPaymentReversalEventSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'CustomerPayment', required: true },
    paymentReceiptNumber: { type: String, required: true, trim: true, maxlength: 40 },
    reversalNumber: { type: String, required: true, trim: true, maxlength: 48 },
    reversalDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    reversedAmountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'reversedAmountMinor must be a positive integer in paise.',
      },
    },
    reversedAllocatedMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'reversedAllocatedMinor must be a non-negative integer in paise.',
      },
    },
    reversedUnallocatedAdvanceMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'reversedUnallocatedAdvanceMinor must be a non-negative integer in paise.',
      },
    },
    restoredAllocations: {
      type: [restoredReceivableAllocationSchema],
      default: [],
    },
    ledgerEntryId: { type: Schema.Types.ObjectId, ref: 'CustomerLedgerEntry', required: true },
    reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 300 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    responseSnapshot: { type: Schema.Types.Mixed, required: true },
    reversedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

// Shop-scoped unique constraints prevent double reversals and idempotency collisions at the DB layer.
customerPaymentReversalEventSchema.index({ shopId: 1, paymentId: 1 }, { unique: true });
customerPaymentReversalEventSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
customerPaymentReversalEventSchema.index({ shopId: 1, reversalNumber: 1 }, { unique: true });
customerPaymentReversalEventSchema.index({ shopId: 1, customerId: 1, createdAt: -1 });

customerPaymentReversalEventSchema.pre('validate', function () {
  if (!this.reason || this.reason.trim().length < 3) {
    throw new Error('CustomerPaymentReversalEvent requires a mandatory non-empty reason.');
  }
  const totalParts =
    BigInt(this.reversedAllocatedMinor) + BigInt(this.reversedUnallocatedAdvanceMinor);
  if (totalParts !== BigInt(this.reversedAmountMinor)) {
    throw new Error(
      'reversedAllocatedMinor + reversedUnallocatedAdvanceMinor must equal reversedAmountMinor.',
    );
  }
  let restoredSum = 0n;
  for (const item of this.restoredAllocations) {
    if (
      BigInt(item.previousOutstandingMinor) + BigInt(item.restoredMinor) !==
      BigInt(item.resultingOutstandingMinor)
    ) {
      throw new Error(
        'restoredAllocation resultingOutstandingMinor must equal previousOutstandingMinor + restoredMinor.',
      );
    }
    restoredSum += BigInt(item.restoredMinor);
  }
  if (restoredSum !== BigInt(this.reversedAllocatedMinor)) {
    throw new Error('Sum of restoredAllocations must equal reversedAllocatedMinor.');
  }
});

customerPaymentReversalEventSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('CustomerPaymentReversalEvent records are append-only and cannot be modified.');
  }
});

const blockReversalEventMutation = function () {
  throw new Error(
    'CustomerPaymentReversalEvent records are append-only and cannot be modified or deleted.',
  );
};
customerPaymentReversalEventSchema.pre('updateOne', blockReversalEventMutation);
customerPaymentReversalEventSchema.pre('updateMany', blockReversalEventMutation);
customerPaymentReversalEventSchema.pre('findOneAndUpdate', blockReversalEventMutation);
customerPaymentReversalEventSchema.pre('replaceOne', blockReversalEventMutation);
customerPaymentReversalEventSchema.pre('findOneAndReplace', blockReversalEventMutation);
customerPaymentReversalEventSchema.pre('deleteOne', blockReversalEventMutation);
customerPaymentReversalEventSchema.pre('deleteMany', blockReversalEventMutation);
customerPaymentReversalEventSchema.pre('findOneAndDelete', blockReversalEventMutation);
customerPaymentReversalEventSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'CustomerPaymentReversalEvent',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type CustomerPaymentReversalEventDocument = InferSchemaType<
  typeof customerPaymentReversalEventSchema
> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerPaymentReversalEventModel =
  (mongoose.models.CustomerPaymentReversalEvent as
    mongoose.Model<CustomerPaymentReversalEventDocument> | undefined) ??
  mongoose.model<CustomerPaymentReversalEventDocument>(
    'CustomerPaymentReversalEvent',
    customerPaymentReversalEventSchema,
    'customerPaymentReversalEvents',
  );
