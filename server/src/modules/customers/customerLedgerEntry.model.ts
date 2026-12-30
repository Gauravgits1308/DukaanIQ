import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from '../purchases/immutability.js';

// Strictly append-only receivable-centric customer ledger (Approved Decision #5).
// - DEBIT_RECEIVABLE  > 0 (increases customer Baaki / owed to shop)
// - CREDIT_RECEIVABLE < 0 (decreases customer Baaki / Jama / Wapsi / Advance)
// - NO PAYMENT_ALLOCATION / MEMO_NEUTRAL / zero-delta entries allowed.
const customerLedgerEntrySchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    entryType: {
      type: String,
      enum: [
        'OPENING_BALANCE',
        'CREDIT_SALE',
        'CUSTOMER_PAYMENT',
        'CUSTOMER_ADVANCE',
        'SALES_RETURN',
        'PAYMENT_REVERSAL',
        'CREDIT_ADJUSTMENT',
      ],
      required: true,
    },
    direction: {
      type: String,
      enum: ['DEBIT_RECEIVABLE', 'CREDIT_RECEIVABLE'],
      required: true,
    },
    signedAmountMinor: {
      type: Number,
      required: true,
      validate: {
        validator: (val: number) => Number.isSafeInteger(val) && val !== 0,
        message: 'signedAmountMinor must be a non-zero safe integer in paise.',
      },
    },
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    entryDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    sourceDocType: {
      type: String,
      enum: [
        'CUSTOMER',
        'SALE',
        'CUSTOMER_RECEIVABLE',
        'CUSTOMER_PAYMENT',
        'RETURN',
        'CUSTOMER_ADJUSTMENT',
      ],
      required: true,
    },
    sourceDocId: { type: Schema.Types.ObjectId, required: true },
    sourceDocRef: { type: String, required: true, trim: true, maxlength: 64 },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

customerLedgerEntrySchema.index({ shopId: 1, customerId: 1, entryDate: -1, createdAt: -1 });
customerLedgerEntrySchema.index({ shopId: 1, entryType: 1, entryDate: -1 });
// Prevent double-posting the same source document for the same ledger entry type.
customerLedgerEntrySchema.index(
  { shopId: 1, sourceDocType: 1, sourceDocId: 1, entryType: 1 },
  { unique: true },
);

customerLedgerEntrySchema.pre('validate', function () {
  if (this.signedAmountMinor === 0) {
    throw new Error('Zero-delta customer ledger entries are forbidden.');
  }
  if (this.direction === 'DEBIT_RECEIVABLE' && this.signedAmountMinor <= 0) {
    throw new Error('DEBIT_RECEIVABLE ledger entry must have signedAmountMinor > 0.');
  }
  if (this.direction === 'CREDIT_RECEIVABLE' && this.signedAmountMinor >= 0) {
    throw new Error('CREDIT_RECEIVABLE ledger entry must have signedAmountMinor < 0.');
  }
});

customerLedgerEntrySchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('CustomerLedgerEntry records are append-only and cannot be modified.');
  }
});

const blockLedgerMutation = function () {
  throw new Error('CustomerLedgerEntry records are append-only and cannot be modified or deleted.');
};
customerLedgerEntrySchema.pre('updateOne', blockLedgerMutation);
customerLedgerEntrySchema.pre('updateMany', blockLedgerMutation);
customerLedgerEntrySchema.pre('findOneAndUpdate', blockLedgerMutation);
customerLedgerEntrySchema.pre('replaceOne', blockLedgerMutation);
customerLedgerEntrySchema.pre('findOneAndReplace', blockLedgerMutation);
customerLedgerEntrySchema.pre('deleteOne', blockLedgerMutation);
customerLedgerEntrySchema.pre('deleteMany', blockLedgerMutation);
customerLedgerEntrySchema.pre('findOneAndDelete', blockLedgerMutation);
customerLedgerEntrySchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'CustomerLedgerEntry',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type CustomerLedgerEntryDocument = InferSchemaType<typeof customerLedgerEntrySchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerLedgerEntryModel =
  (mongoose.models.CustomerLedgerEntry as
    mongoose.Model<CustomerLedgerEntryDocument> | undefined) ??
  mongoose.model<CustomerLedgerEntryDocument>(
    'CustomerLedgerEntry',
    customerLedgerEntrySchema,
    'customerLedgerEntries',
  );
