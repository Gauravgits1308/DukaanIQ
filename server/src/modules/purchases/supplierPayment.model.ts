import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const paymentAllocationSchema = new Schema(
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
    allocatedAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const supplierPaymentSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    voucherNumber: { type: String, required: true, trim: true, maxlength: 40 },
    financialYear: { type: String, required: true, match: /^\d{4}$/ },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    paymentType: { type: String, enum: ['FULL', 'PARTIAL', 'ADVANCE'], required: true },
    paymentMethod: {
      type: String,
      enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'],
      required: true,
    },
    verificationSource: {
      type: String,
      enum: ['MANUAL', 'PROVIDER_VERIFIED'],
      default: 'MANUAL',
      required: true,
    },
    status: {
      type: String,
      enum: ['RECORDED_MANUAL', 'PENDING_CLEARANCE', 'CLEARED', 'BOUNCED', 'REVERSED'],
      default: 'RECORDED_MANUAL',
      required: true,
    },
    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'amountMinor must be an integer in paise.',
      },
    },
    allocatedTotalMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'allocatedTotalMinor must be an integer in paise.',
      },
    },
    unallocatedAdvanceMinor: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'unallocatedAdvanceMinor must be an integer in paise.',
      },
    },
    paymentDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    referenceNo: { type: String, trim: true, default: null, maxlength: 64 },
    normalizedReferenceNo: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      maxlength: 64,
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
    allocations: { type: [paymentAllocationSchema], default: [] },
    ledgerEntryId: { type: Schema.Types.ObjectId, ref: 'SupplierLedgerEntry', default: null },
    reversalLedgerEntryId: {
      type: Schema.Types.ObjectId,
      ref: 'SupplierLedgerEntry',
      default: null,
    },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reversedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reversedAt: { type: Date, default: null },
    reversalReason: { type: String, trim: true, default: null, maxlength: 300 },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

supplierPaymentSchema.index({ shopId: 1, voucherNumber: 1 }, { unique: true });
supplierPaymentSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
supplierPaymentSchema.index({ shopId: 1, supplierId: 1, paymentDate: -1 });
supplierPaymentSchema.index(
  { shopId: 1, paymentMethod: 1, normalizedReferenceNo: 1 },
  {
    unique: true,
    partialFilterExpression: {
      normalizedReferenceNo: { $type: 'string' },
    },
  },
);

supplierPaymentSchema.pre('validate', function () {
  const sum = this.allocations.reduce((acc, a) => acc + a.allocatedMinor, 0);
  if (sum !== this.allocatedTotalMinor) {
    throw new Error('allocatedTotalMinor must equal sum of embedded allocations.');
  }
  if (this.allocatedTotalMinor > this.amountMinor) {
    throw new Error('allocatedTotalMinor cannot exceed payment amountMinor.');
  }
  if (this.allocatedTotalMinor + this.unallocatedAdvanceMinor !== this.amountMinor) {
    throw new Error(
      'allocatedTotalMinor + unallocatedAdvanceMinor must equal payment amountMinor.',
    );
  }
  if (this.verificationSource === 'MANUAL' && this.status === 'CLEARED') {
    // Allowed only for manual cheque clearance tracking; keep paymentMethod === 'CHEQUE'
    if (this.paymentMethod !== 'CHEQUE') {
      throw new Error('Only cheque payments may transition from PENDING_CLEARANCE to CLEARED.');
    }
  }
});

const blockPaymentDeletion = function () {
  throw new Error('Supplier payment records cannot be deleted; reverse them instead.');
};
supplierPaymentSchema.pre('deleteOne', blockPaymentDeletion);
supplierPaymentSchema.pre('deleteMany', blockPaymentDeletion);
supplierPaymentSchema.pre('findOneAndDelete', blockPaymentDeletion);

export type SupplierPaymentDocument = InferSchemaType<typeof supplierPaymentSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const SupplierPaymentModel =
  (mongoose.models.SupplierPayment as mongoose.Model<SupplierPaymentDocument> | undefined) ??
  mongoose.model<SupplierPaymentDocument>(
    'SupplierPayment',
    supplierPaymentSchema,
    'supplierPayments',
  );
