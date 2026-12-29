import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from './immutability.js';

const allocationEventItemSchema = new Schema(
  {
    invoiceId: { type: Schema.Types.ObjectId, ref: 'PurchaseInvoice', required: true },
    supplierInvoiceNo: { type: String, required: true, trim: true, maxlength: 64 },
    allocatedMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'allocatedMinor must be an integer in paise.',
      },
    },
    allocatedAt: { type: Date, required: true },
  },
  { _id: false },
);

// Append-only idempotency event record for advance-payment allocations.
// Guarantees shop-scoped, payment-scoped exactly-once allocation semantics.
const advanceAllocationEventSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'SupplierPayment', required: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    allocations: {
      type: [allocationEventItemSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1 && arr.length <= 100,
        message: 'Allocation event must contain between 1 and 100 invoice allocations.',
      },
    },
    allocatedTotalMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'allocatedTotalMinor must be an integer in paise.',
      },
    },
    resultingAllocatedTotalMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'resultingAllocatedTotalMinor must be an integer in paise.',
      },
    },
    resultingUnallocatedAdvanceMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'resultingUnallocatedAdvanceMinor must be an integer in paise.',
      },
    },
    // Immutable snapshot of the resulting SupplierPaymentDto for exact idempotent replay.
    responseSnapshot: { type: Schema.Types.Mixed, required: true },
    allocatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

advanceAllocationEventSchema.index(
  { shopId: 1, paymentId: 1, idempotencyKey: 1 },
  { unique: true },
);
advanceAllocationEventSchema.index({ shopId: 1, paymentId: 1, createdAt: -1 });

advanceAllocationEventSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('AdvanceAllocationEvent records are append-only and cannot be modified.');
  }
});

const blockAllocationEventMutation = function () {
  throw new Error(
    'AdvanceAllocationEvent records are append-only and cannot be modified or deleted.',
  );
};
advanceAllocationEventSchema.pre('updateOne', blockAllocationEventMutation);
advanceAllocationEventSchema.pre('updateMany', blockAllocationEventMutation);
advanceAllocationEventSchema.pre('findOneAndUpdate', blockAllocationEventMutation);
advanceAllocationEventSchema.pre('replaceOne', blockAllocationEventMutation);
advanceAllocationEventSchema.pre('findOneAndReplace', blockAllocationEventMutation);
advanceAllocationEventSchema.pre('deleteOne', blockAllocationEventMutation);
advanceAllocationEventSchema.pre('deleteMany', blockAllocationEventMutation);
advanceAllocationEventSchema.pre('findOneAndDelete', blockAllocationEventMutation);
advanceAllocationEventSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'AdvanceAllocationEvent',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type AdvanceAllocationEventDocument = InferSchemaType<
  typeof advanceAllocationEventSchema
> & {
  _id: mongoose.Types.ObjectId;
};

export const AdvanceAllocationEventModel =
  (mongoose.models.AdvanceAllocationEvent as
    mongoose.Model<AdvanceAllocationEventDocument> | undefined) ??
  mongoose.model<AdvanceAllocationEventDocument>(
    'AdvanceAllocationEvent',
    advanceAllocationEventSchema,
    'advanceAllocationEvents',
  );
