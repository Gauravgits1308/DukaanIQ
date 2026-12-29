import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from './immutability.js';

const supplierLedgerEntrySchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    entryType: {
      type: String,
      enum: [
        'OPENING_BALANCE',
        'PURCHASE_INVOICE',
        'SUPPLIER_PAYMENT',
        'PURCHASE_RETURN',
        'CREDIT_NOTE_ADJUSTMENT',
        'SUPPLIER_REFUND_RECEIVED',
        'PAYMENT_REVERSAL',
        'INVOICE_VOID_REVERSAL',
      ],
      required: true,
    },
    direction: {
      type: String,
      enum: ['CREDIT_PAYABLE', 'DEBIT_PAYABLE'],
      required: true,
    },
    // Payable-centric sign convention:
    //   CREDIT_PAYABLE >= 0 (increases what shop owes supplier)
    //   DEBIT_PAYABLE  <= 0 (decreases what shop owes supplier)
    signedAmountMinor: {
      type: Number,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'signedAmountMinor must be a safe integer in paise.',
      },
    },
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    entryDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    sourceDocType: {
      type: String,
      enum: ['SUPPLIER', 'PURCHASE_INVOICE', 'SUPPLIER_PAYMENT', 'PURCHASE_RETURN'],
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

supplierLedgerEntrySchema.index({ shopId: 1, supplierId: 1, entryDate: -1, createdAt: -1 });
supplierLedgerEntrySchema.index({ shopId: 1, entryType: 1, entryDate: -1 });
// Prevent double-posting the same source document for the same ledger entry type.
supplierLedgerEntrySchema.index(
  { shopId: 1, sourceDocType: 1, sourceDocId: 1, entryType: 1 },
  { unique: true },
);

supplierLedgerEntrySchema.pre('validate', function () {
  if (this.direction === 'CREDIT_PAYABLE' && this.signedAmountMinor < 0) {
    throw new Error('CREDIT_PAYABLE ledger entry must have signedAmountMinor >= 0.');
  }
  if (this.direction === 'DEBIT_PAYABLE' && this.signedAmountMinor > 0) {
    throw new Error('DEBIT_PAYABLE ledger entry must have signedAmountMinor <= 0.');
  }
});

// Enforce strict append-only immutability on the supplier ledger.
supplierLedgerEntrySchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('SupplierLedgerEntry records are append-only and cannot be modified.');
  }
});
const blockLedgerMutation = function () {
  throw new Error('SupplierLedgerEntry records are append-only and cannot be modified or deleted.');
};
supplierLedgerEntrySchema.pre('updateOne', blockLedgerMutation);
supplierLedgerEntrySchema.pre('updateMany', blockLedgerMutation);
supplierLedgerEntrySchema.pre('findOneAndUpdate', blockLedgerMutation);
supplierLedgerEntrySchema.pre('replaceOne', blockLedgerMutation);
supplierLedgerEntrySchema.pre('findOneAndReplace', blockLedgerMutation);
supplierLedgerEntrySchema.pre('deleteOne', blockLedgerMutation);
supplierLedgerEntrySchema.pre('deleteMany', blockLedgerMutation);
supplierLedgerEntrySchema.pre('findOneAndDelete', blockLedgerMutation);
supplierLedgerEntrySchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'SupplierLedgerEntry',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type SupplierLedgerEntryDocument = InferSchemaType<typeof supplierLedgerEntrySchema> & {
  _id: mongoose.Types.ObjectId;
};

export const SupplierLedgerEntryModel =
  (mongoose.models.SupplierLedgerEntry as
    mongoose.Model<SupplierLedgerEntryDocument> | undefined) ??
  mongoose.model<SupplierLedgerEntryDocument>(
    'SupplierLedgerEntry',
    supplierLedgerEntrySchema,
    'supplierLedgerEntries',
  );
