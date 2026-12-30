import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from '../purchases/immutability.js';

const customerAllocationEventItemSchema = new Schema(
  {
    receivableId: { type: Schema.Types.ObjectId, ref: 'CustomerReceivable', required: true },
    receivableNumber: { type: String, required: true, trim: true, maxlength: 40 },
    allocatedMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'allocatedMinor must be a positive integer in paise.',
      },
    },
    allocatedAt: { type: Date, required: true },
  },
  { _id: false },
);

// Append-only idempotency & audit record for advance allocations (Approved Decision #5).
// Allocations live here ONLY — zero CustomerLedgerEntry rows are created for allocations.
const customerAllocationEventSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'CustomerPayment', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    allocations: {
      type: [customerAllocationEventItemSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1 && arr.length <= 100,
        message: 'Allocation event must contain between 1 and 100 receivable allocations.',
      },
    },
    allocatedTotalMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'allocatedTotalMinor must be a positive integer in paise.',
      },
    },
    resultingAllocatedTotalMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'resultingAllocatedTotalMinor must be a positive integer in paise.',
      },
    },
    resultingUnallocatedAdvanceMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'resultingUnallocatedAdvanceMinor must be a non-negative integer in paise.',
      },
    },
    responseSnapshot: { type: Schema.Types.Mixed, required: true },
    allocatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

customerAllocationEventSchema.index(
  { shopId: 1, paymentId: 1, idempotencyKey: 1 },
  { unique: true },
);
customerAllocationEventSchema.index({ shopId: 1, paymentId: 1, createdAt: -1 });

customerAllocationEventSchema.pre('validate', function () {
  const sum = this.allocations.reduce((acc, a) => acc + a.allocatedMinor, 0);
  if (sum !== this.allocatedTotalMinor) {
    throw new Error('allocatedTotalMinor must equal sum of event allocations.');
  }
  if (this.resultingAllocatedTotalMinor < this.allocatedTotalMinor) {
    throw new Error('resultingAllocatedTotalMinor cannot be less than allocatedTotalMinor.');
  }
});

customerAllocationEventSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('CustomerAllocationEvent records are append-only and cannot be modified.');
  }
});

const blockAllocationEventMutation = function () {
  throw new Error(
    'CustomerAllocationEvent records are append-only and cannot be modified or deleted.',
  );
};
customerAllocationEventSchema.pre('updateOne', blockAllocationEventMutation);
customerAllocationEventSchema.pre('updateMany', blockAllocationEventMutation);
customerAllocationEventSchema.pre('findOneAndUpdate', blockAllocationEventMutation);
customerAllocationEventSchema.pre('replaceOne', blockAllocationEventMutation);
customerAllocationEventSchema.pre('findOneAndReplace', blockAllocationEventMutation);
customerAllocationEventSchema.pre('deleteOne', blockAllocationEventMutation);
customerAllocationEventSchema.pre('deleteMany', blockAllocationEventMutation);
customerAllocationEventSchema.pre('findOneAndDelete', blockAllocationEventMutation);
customerAllocationEventSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'CustomerAllocationEvent',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type CustomerAllocationEventDocument = InferSchemaType<
  typeof customerAllocationEventSchema
> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerAllocationEventModel =
  (mongoose.models.CustomerAllocationEvent as
    mongoose.Model<CustomerAllocationEventDocument> | undefined) ??
  mongoose.model<CustomerAllocationEventDocument>(
    'CustomerAllocationEvent',
    customerAllocationEventSchema,
    'customerAllocationEvents',
  );
