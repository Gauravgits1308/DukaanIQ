import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation, findImmutableFieldViolation } from '../purchases/immutability.js';

const customerReceivableSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    receivableNumber: { type: String, required: true, trim: true, maxlength: 40 },
    sourceType: {
      type: String,
      enum: ['SALE', 'OPENING_BALANCE', 'MANUAL_UDHAAR', 'CREDIT_ADJUSTMENT'],
      required: true,
    },
    sourceDocId: { type: Schema.Types.ObjectId, default: null },
    invoiceNumber: { type: String, trim: true, default: null, maxlength: 40 },
    issueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    dueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    principalMinor: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'principalMinor must be a positive integer in paise.',
      },
    },
    paidMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'paidMinor must be a non-negative integer in paise.',
      },
    },
    returnedMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'returnedMinor must be a non-negative integer in paise.',
      },
    },
    adjustedDownMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'adjustedDownMinor must be a non-negative integer in paise.',
      },
    },
    outstandingMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'outstandingMinor must be a non-negative integer in paise.',
      },
    },
    status: {
      type: String,
      enum: ['OPEN', 'PARTIALLY_PAID', 'SETTLED', 'WRITTEN_OFF'],
      default: 'OPEN',
      required: true,
    },
    overrideApprovedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    overrideReason: { type: String, trim: true, default: null, maxlength: 300 },
    reason: { type: String, trim: true, default: null, maxlength: 300 },
    notes: { type: String, trim: true, default: null, maxlength: 500 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

customerReceivableSchema.index({ shopId: 1, receivableNumber: 1 }, { unique: true });
customerReceivableSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
customerReceivableSchema.index(
  { shopId: 1, sourceType: 1, sourceDocId: 1 },
  {
    unique: true,
    partialFilterExpression: { sourceDocId: { $type: 'objectId' } },
  },
);
customerReceivableSchema.index({ shopId: 1, customerId: 1, status: 1, dueDate: 1 });
customerReceivableSchema.index({ shopId: 1, status: 1, dueDate: 1 });

customerReceivableSchema.pre('validate', function () {
  if (this.dueDate < this.issueDate) {
    throw new Error('CustomerReceivable dueDate cannot be earlier than issueDate.');
  }
  const settled = this.paidMinor + this.returnedMinor + this.adjustedDownMinor;
  if (settled > this.principalMinor) {
    throw new Error(
      'CustomerReceivable paidMinor + returnedMinor + adjustedDownMinor cannot exceed principalMinor.',
    );
  }
  if (this.outstandingMinor !== this.principalMinor - settled) {
    throw new Error(
      'CustomerReceivable outstandingMinor must equal principalMinor - (paidMinor + returnedMinor + adjustedDownMinor).',
    );
  }
  if (
    (this.sourceType === 'OPENING_BALANCE' ||
      this.sourceType === 'MANUAL_UDHAAR' ||
      this.sourceType === 'CREDIT_ADJUSTMENT') &&
    (!this.reason || this.reason.trim().length < 3)
  ) {
    throw new Error(`CustomerReceivable of type ${this.sourceType} requires an audit reason.`);
  }
  if (this.overrideApprovedBy && (!this.overrideReason || this.overrideReason.trim().length < 3)) {
    throw new Error('Credit override requires a mandatory overrideReason.');
  }
});

const IMMUTABLE_RECEIVABLE_FIELDS = [
  'shopId',
  'customerId',
  'receivableNumber',
  'sourceType',
  'sourceDocId',
  'invoiceNumber',
  'issueDate',
  'principalMinor',
  'idempotencyKey',
  'requestHash',
  'createdBy',
] as const;

const blockImmutableReceivableUpdate = function (this: mongoose.Query<unknown, unknown>) {
  const violation = findImmutableFieldViolation(this.getUpdate(), IMMUTABLE_RECEIVABLE_FIELDS);
  if (violation) {
    throw new Error(`CustomerReceivable field "${violation}" is immutable.`);
  }
};
const blockReceivableReplace = function () {
  throw new Error('CustomerReceivable records cannot be replaced.');
};
const blockReceivableDelete = function () {
  throw new Error('CustomerReceivable records cannot be deleted.');
};

customerReceivableSchema.pre('updateOne', blockImmutableReceivableUpdate);
customerReceivableSchema.pre('updateMany', blockImmutableReceivableUpdate);
customerReceivableSchema.pre('findOneAndUpdate', blockImmutableReceivableUpdate);
customerReceivableSchema.pre('replaceOne', blockReceivableReplace);
customerReceivableSchema.pre('findOneAndReplace', blockReceivableReplace);
customerReceivableSchema.pre('deleteOne', blockReceivableDelete);
customerReceivableSchema.pre('deleteMany', blockReceivableDelete);
customerReceivableSchema.pre('findOneAndDelete', blockReceivableDelete);
customerReceivableSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'CustomerReceivable',
    immutableFields: IMMUTABLE_RECEIVABLE_FIELDS,
    blockDeletes: true,
  });
  if (err) throw new Error(err);
});

export type CustomerReceivableDocument = InferSchemaType<typeof customerReceivableSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerReceivableModel =
  (mongoose.models.CustomerReceivable as mongoose.Model<CustomerReceivableDocument> | undefined) ??
  mongoose.model<CustomerReceivableDocument>(
    'CustomerReceivable',
    customerReceivableSchema,
    'customerReceivables',
  );
