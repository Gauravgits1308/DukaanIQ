import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from '../purchases/immutability.js';

// Append-only audit log for every per-customer credit-limit / credit-setting change.
// Added during Milestone 19C.1 review (expands the original 8 Milestone 19B models by 1).
const customerCreditLimitEventSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    previousLimitMinor: {
      type: Number,
      default: null,
      min: 0,
      validate: {
        validator: (val: number | null) => val === null || Number.isSafeInteger(val),
        message: 'previousLimitMinor must be a non-negative integer in paise or null.',
      },
    },
    newLimitMinor: {
      type: Number,
      default: null,
      min: 0,
      validate: {
        validator: (val: number | null) => val === null || Number.isSafeInteger(val),
        message: 'newLimitMinor must be a non-negative integer in paise or null.',
      },
    },
    previousCreditEnabled: { type: Boolean, required: true },
    newCreditEnabled: { type: Boolean, required: true },
    previousCreditPeriodDays: {
      type: Number,
      default: null,
      min: 0,
      max: 365,
      validate: {
        validator: (val: number | null) => val === null || Number.isSafeInteger(val),
        message: 'previousCreditPeriodDays must be an integer between 0 and 365 or null.',
      },
    },
    newCreditPeriodDays: {
      type: Number,
      default: null,
      min: 0,
      max: 365,
      validate: {
        validator: (val: number | null) => val === null || Number.isSafeInteger(val),
        message: 'newCreditPeriodDays must be an integer between 0 and 365 or null.',
      },
    },
    reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 300 },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

customerCreditLimitEventSchema.index({ shopId: 1, customerId: 1, createdAt: -1 });
customerCreditLimitEventSchema.index({ shopId: 1, createdAt: -1 });

customerCreditLimitEventSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('CustomerCreditLimitEvent records are append-only and cannot be modified.');
  }
});

const blockCreditLimitEventMutation = function () {
  throw new Error(
    'CustomerCreditLimitEvent records are append-only and cannot be modified or deleted.',
  );
};
customerCreditLimitEventSchema.pre('updateOne', blockCreditLimitEventMutation);
customerCreditLimitEventSchema.pre('updateMany', blockCreditLimitEventMutation);
customerCreditLimitEventSchema.pre('findOneAndUpdate', blockCreditLimitEventMutation);
customerCreditLimitEventSchema.pre('replaceOne', blockCreditLimitEventMutation);
customerCreditLimitEventSchema.pre('findOneAndReplace', blockCreditLimitEventMutation);
customerCreditLimitEventSchema.pre('deleteOne', blockCreditLimitEventMutation);
customerCreditLimitEventSchema.pre('deleteMany', blockCreditLimitEventMutation);
customerCreditLimitEventSchema.pre('findOneAndDelete', blockCreditLimitEventMutation);
customerCreditLimitEventSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'CustomerCreditLimitEvent',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type CustomerCreditLimitEventDocument = InferSchemaType<
  typeof customerCreditLimitEventSchema
> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerCreditLimitEventModel =
  (mongoose.models.CustomerCreditLimitEvent as
    mongoose.Model<CustomerCreditLimitEventDocument> | undefined) ??
  mongoose.model<CustomerCreditLimitEventDocument>(
    'CustomerCreditLimitEvent',
    customerCreditLimitEventSchema,
    'customerCreditLimitEvents',
  );
