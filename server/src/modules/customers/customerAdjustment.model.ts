import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from '../purchases/immutability.js';

const affectedAdjustmentReceivableSchema = new Schema(
  {
    receivableId: { type: Schema.Types.ObjectId, ref: 'CustomerReceivable', required: true },
    receivableNumber: { type: String, required: true, trim: true, maxlength: 40 },
    appliedMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'appliedMinor must be a positive integer in paise.',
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
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'resultingOutstandingMinor must be a non-negative integer in paise.',
      },
    },
    resultingStatus: {
      type: String,
      enum: ['OPEN', 'PARTIALLY_PAID', 'SETTLED'],
      required: true,
    },
  },
  { _id: false },
);

// Strictly append-only audit & idempotency record for Owner-only manual Khata adjustments.
// Never fabricates a Sale, CustomerPayment, or Refund.
const customerAdjustmentSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    adjustmentNumber: { type: String, required: true, trim: true, maxlength: 40 },
    adjustmentDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    direction: {
      type: String,
      enum: ['DEBIT_RECEIVABLE', 'CREDIT_RECEIVABLE'],
      required: true,
    },
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'amountMinor must be a positive integer in paise.',
      },
    },
    reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 300 },
    notes: { type: String, trim: true, default: null, maxlength: 500 },
    createdReceivableId: { type: Schema.Types.ObjectId, ref: 'CustomerReceivable', default: null },
    affectedReceivables: {
      type: [affectedAdjustmentReceivableSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1,
        message: 'Adjustment must reference at least one affected receivable.',
      },
    },
    ledgerEntryId: { type: Schema.Types.ObjectId, ref: 'CustomerLedgerEntry', required: true },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    responseSnapshot: { type: Schema.Types.Mixed, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

customerAdjustmentSchema.index({ shopId: 1, adjustmentNumber: 1 }, { unique: true });
customerAdjustmentSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
customerAdjustmentSchema.index({ shopId: 1, customerId: 1, createdAt: -1 });

customerAdjustmentSchema.pre('validate', function () {
  if (!this.reason || this.reason.trim().length < 3) {
    throw new Error('CustomerAdjustment requires a mandatory non-empty reason.');
  }

  let totalApplied = 0n;
  for (const item of this.affectedReceivables) {
    totalApplied += BigInt(item.appliedMinor);
    if (this.direction === 'DEBIT_RECEIVABLE') {
      if (
        BigInt(item.previousOutstandingMinor) + BigInt(item.appliedMinor) !==
        BigInt(item.resultingOutstandingMinor)
      ) {
        throw new Error(
          'DEBIT_RECEIVABLE affectedReceivable must satisfy previousOutstanding + applied === resultingOutstanding.',
        );
      }
    } else if (
      BigInt(item.previousOutstandingMinor) - BigInt(item.appliedMinor) !==
      BigInt(item.resultingOutstandingMinor)
    ) {
      throw new Error(
        'CREDIT_RECEIVABLE affectedReceivable must satisfy previousOutstanding - applied === resultingOutstanding.',
      );
    }
  }

  if (totalApplied !== BigInt(this.amountMinor)) {
    throw new Error('Sum of affectedReceivables appliedMinor must equal amountMinor.');
  }

  if (this.direction === 'DEBIT_RECEIVABLE') {
    if (!this.createdReceivableId || this.affectedReceivables.length !== 1) {
      throw new Error('DEBIT_RECEIVABLE adjustment must reference exactly one created receivable.');
    }
    const only = this.affectedReceivables[0]!;
    if (only.previousOutstandingMinor !== 0 || only.resultingStatus !== 'OPEN') {
      throw new Error('DEBIT_RECEIVABLE created receivable must start at 0 -> OPEN.');
    }
  } else if (this.createdReceivableId !== null) {
    throw new Error('CREDIT_RECEIVABLE adjustment cannot set createdReceivableId.');
  }
});

customerAdjustmentSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('CustomerAdjustment records are append-only and cannot be modified.');
  }
});

const blockAdjustmentMutation = function () {
  throw new Error('CustomerAdjustment records are append-only and cannot be modified or deleted.');
};
customerAdjustmentSchema.pre('updateOne', blockAdjustmentMutation);
customerAdjustmentSchema.pre('updateMany', blockAdjustmentMutation);
customerAdjustmentSchema.pre('findOneAndUpdate', blockAdjustmentMutation);
customerAdjustmentSchema.pre('replaceOne', blockAdjustmentMutation);
customerAdjustmentSchema.pre('findOneAndReplace', blockAdjustmentMutation);
customerAdjustmentSchema.pre('deleteOne', blockAdjustmentMutation);
customerAdjustmentSchema.pre('deleteMany', blockAdjustmentMutation);
customerAdjustmentSchema.pre('findOneAndDelete', blockAdjustmentMutation);
customerAdjustmentSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'CustomerAdjustment',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type CustomerAdjustmentDocument = InferSchemaType<typeof customerAdjustmentSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerAdjustmentModel =
  (mongoose.models.CustomerAdjustment as mongoose.Model<CustomerAdjustmentDocument> | undefined) ??
  mongoose.model<CustomerAdjustmentDocument>(
    'CustomerAdjustment',
    customerAdjustmentSchema,
    'customerAdjustments',
  );
