import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation, findImmutableFieldViolation } from '../purchases/immutability.js';

const customerPaymentAllocationSchema = new Schema(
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
    allocatedAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const customerPaymentSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    receiptNumber: { type: String, required: true, trim: true, maxlength: 40 },
    paymentDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    method: {
      type: String,
      enum: [
        'CASH',
        'UPI',
        'CARD',
        'BANK_TRANSFER',
        'CHEQUE',
        'OTHER',
        'OPENING_ADVANCE',
        'RETURN_CREDIT_ADVANCE',
      ],
      required: true,
    },
    verificationSource: {
      type: String,
      enum: ['CASH_COUNTER', 'MANUAL_ENTRY', 'OPENING_MIGRATION', 'RETURN_SETTLEMENT'],
      required: true,
    },
    status: {
      type: String,
      enum: ['RECORDED', 'RECORDED_MANUAL', 'REVERSED'],
      required: true,
    },
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'amountMinor must be a positive integer in paise.',
      },
    },
    allocatedTotalMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'allocatedTotalMinor must be a non-negative integer in paise.',
      },
    },
    unallocatedAdvanceMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'unallocatedAdvanceMinor must be a non-negative integer in paise.',
      },
    },
    allocations: { type: [customerPaymentAllocationSchema], default: [] },
    referenceNo: {
      type: String,
      trim: true,
      default: null,
      maxlength: 64,
      validate: {
        validator: (val: string | null) => val === null || val.length > 0,
        message: 'referenceNo must be null or a non-empty string.',
      },
    },
    normalizedReferenceNo: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      maxlength: 64,
      validate: {
        validator: (val: string | null) => val === null || val.length > 0,
        message: 'normalizedReferenceNo must be null or a non-empty string.',
      },
    },
    chequeDate: {
      type: String,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val),
        message: 'chequeDate must use YYYY-MM-DD format.',
      },
    },
    bankName: { type: String, trim: true, default: null, maxlength: 100 },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reversalReason: { type: String, trim: true, default: null, maxlength: 300 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    collectedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

customerPaymentSchema.index({ shopId: 1, receiptNumber: 1 }, { unique: true });
customerPaymentSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
customerPaymentSchema.index(
  { shopId: 1, method: 1, normalizedReferenceNo: 1 },
  {
    unique: true,
    partialFilterExpression: {
      normalizedReferenceNo: { $type: 'string' },
      status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
    },
  },
);
customerPaymentSchema.index({ shopId: 1, customerId: 1, paymentDate: -1 });
customerPaymentSchema.index({ shopId: 1, verificationSource: 1, paymentDate: -1 });

customerPaymentSchema.pre('validate', function () {
  if (this.method === 'OPENING_ADVANCE' && this.verificationSource !== 'OPENING_MIGRATION') {
    throw new Error('OPENING_ADVANCE payments must use verificationSource OPENING_MIGRATION.');
  }
  if (this.method === 'RETURN_CREDIT_ADVANCE' && this.verificationSource !== 'RETURN_SETTLEMENT') {
    throw new Error(
      'RETURN_CREDIT_ADVANCE payments must use verificationSource RETURN_SETTLEMENT.',
    );
  }
  if (this.method === 'CHEQUE' && !this.normalizedReferenceNo) {
    throw new Error('Cheque payments require a normalized cheque reference number.');
  }

  const allocSum = this.allocations.reduce((acc, a) => acc + a.allocatedMinor, 0);
  if (allocSum !== this.allocatedTotalMinor) {
    throw new Error('allocatedTotalMinor must equal sum of embedded allocations.');
  }
  if (this.allocatedTotalMinor > this.amountMinor) {
    throw new Error('allocatedTotalMinor cannot exceed payment amountMinor.');
  }
  if (this.status === 'REVERSED') {
    if (this.unallocatedAdvanceMinor !== 0) {
      throw new Error('Reversed payment must have unallocatedAdvanceMinor equal to 0.');
    }
    if (!this.reversalReason || this.reversalReason.trim().length < 3) {
      throw new Error('Reversed payment requires a mandatory reversalReason.');
    }
  } else if (this.allocatedTotalMinor + this.unallocatedAdvanceMinor !== this.amountMinor) {
    throw new Error(
      'allocatedTotalMinor + unallocatedAdvanceMinor must equal payment amountMinor.',
    );
  }
});

const IMMUTABLE_CUSTOMER_PAYMENT_FIELDS = [
  'shopId',
  'customerId',
  'receiptNumber',
  'paymentDate',
  'method',
  'verificationSource',
  'amountMinor',
  'referenceNo',
  'normalizedReferenceNo',
  'idempotencyKey',
  'requestHash',
  'collectedBy',
] as const;

function assertSafeCustomerPaymentUpdate(update: unknown): void {
  const violation = findImmutableFieldViolation(update, IMMUTABLE_CUSTOMER_PAYMENT_FIELDS);
  if (violation) {
    throw new Error(`CustomerPayment field "${violation}" is immutable.`);
  }

  // Historical allocations are append-only: only $push may modify `allocations`.
  if (Array.isArray(update)) {
    const pipelineAllocationHit = findImmutableFieldViolation(update, ['allocations']);
    if (pipelineAllocationHit) {
      throw new Error('CustomerPayment allocations cannot be modified via aggregation pipeline.');
    }
    const pipelineStatusHit = findImmutableFieldViolation(update, ['status']);
    if (pipelineStatusHit) {
      throw new Error(
        'CustomerPayment status transitions cannot bypass reversal validation via aggregation pipeline.',
      );
    }
    return;
  }

  if (!update || typeof update !== 'object') return;
  const u = update as Record<string, unknown>;

  for (const key of Object.keys(u)) {
    if (key === 'allocations' || key.startsWith('allocations.')) {
      throw new Error('CustomerPayment allocations are append-only; use $push to append.');
    }
  }
  for (const op of [
    '$set',
    '$setOnInsert',
    '$unset',
    '$pop',
    '$pull',
    '$pullAll',
    '$rename',
    '$inc',
    '$mul',
    '$min',
    '$max',
  ] as const) {
    const sub = u[op];
    if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
      for (const key of Object.keys(sub as Record<string, unknown>)) {
        if (key === 'allocations' || key.startsWith('allocations.')) {
          throw new Error(
            `CustomerPayment allocations are append-only; ${op} on "${key}" is forbidden.`,
          );
        }
      }
    }
  }

  // Enforce reversal completeness even when updateOne bypasses Mongoose document validators.
  const setObj =
    u.$set && typeof u.$set === 'object' && !Array.isArray(u.$set)
      ? (u.$set as Record<string, unknown>)
      : u;
  if (setObj.status === 'REVERSED') {
    if (setObj.unallocatedAdvanceMinor !== 0) {
      throw new Error('Reversing a CustomerPayment must set unallocatedAdvanceMinor to 0.');
    }
    if (
      typeof setObj.reversalReason !== 'string' ||
      setObj.reversalReason.trim().length < 3 ||
      !setObj.reversedBy ||
      !setObj.reversedAt
    ) {
      throw new Error(
        'Reversing a CustomerPayment requires reversalReason, reversedBy, and reversedAt.',
      );
    }
  }
}

const blockImmutableCustomerPaymentUpdate = function (this: mongoose.Query<unknown, unknown>) {
  assertSafeCustomerPaymentUpdate(this.getUpdate());
};
const blockCustomerPaymentReplace = function () {
  throw new Error('CustomerPayment records cannot be replaced.');
};
const blockCustomerPaymentDelete = function () {
  throw new Error('CustomerPayment records cannot be deleted; reverse them instead.');
};

customerPaymentSchema.pre('updateOne', blockImmutableCustomerPaymentUpdate);
customerPaymentSchema.pre('updateMany', blockImmutableCustomerPaymentUpdate);
customerPaymentSchema.pre('findOneAndUpdate', blockImmutableCustomerPaymentUpdate);
customerPaymentSchema.pre('replaceOne', blockCustomerPaymentReplace);
customerPaymentSchema.pre('findOneAndReplace', blockCustomerPaymentReplace);
customerPaymentSchema.pre('deleteOne', blockCustomerPaymentDelete);
customerPaymentSchema.pre('deleteMany', blockCustomerPaymentDelete);
customerPaymentSchema.pre('findOneAndDelete', blockCustomerPaymentDelete);
customerPaymentSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'CustomerPayment',
    immutableFields: IMMUTABLE_CUSTOMER_PAYMENT_FIELDS,
    blockDeletes: true,
  });
  if (err) throw new Error(err);
  if (Array.isArray(ops)) {
    for (const op of ops) {
      if (!op || typeof op !== 'object') continue;
      const entry = op as Record<string, { update?: unknown } | undefined>;
      if (entry.updateOne?.update) assertSafeCustomerPaymentUpdate(entry.updateOne.update);
      if (entry.updateMany?.update) assertSafeCustomerPaymentUpdate(entry.updateMany.update);
    }
  }
});

export type CustomerPaymentDocument = InferSchemaType<typeof customerPaymentSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerPaymentModel =
  (mongoose.models.CustomerPayment as mongoose.Model<CustomerPaymentDocument> | undefined) ??
  mongoose.model<CustomerPaymentDocument>(
    'CustomerPayment',
    customerPaymentSchema,
    'customerPayments',
  );
