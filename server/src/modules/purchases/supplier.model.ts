import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation, findImmutableFieldViolation } from './immutability.js';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PINCODE_REGEX = /^[1-9]\d{5}$/;
const PHONE_REGEX = /^[6-9]\d{9}$/;

const supplierSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    businessName: { type: String, required: true, trim: true, maxlength: 140 },
    contactPerson: { type: String, required: true, trim: true, maxlength: 100 },
    // Approved decision: non-unique phone index allows shared distributor numbers;
    // duplicate-contact warnings are surfaced via helper query.
    phone: { type: String, required: true, trim: true, match: PHONE_REGEX },
    alternatePhone: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || PHONE_REGEX.test(val),
        message: 'Alternate phone must be a valid 10-digit Indian mobile number.',
      },
    },
    email: { type: String, trim: true, lowercase: true, default: null, maxlength: 160 },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || GSTIN_REGEX.test(val),
        message: 'GSTIN must be a valid 15-character uppercase GSTIN.',
      },
    },
    address: { type: String, trim: true, default: null, maxlength: 250 },
    city: { type: String, trim: true, default: null, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    pincode: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || PINCODE_REGEX.test(val),
        message: 'PIN code must be a valid 6-digit Indian PIN code.',
      },
    },
    paymentTerms: {
      type: String,
      enum: ['CREDIT', 'COD', 'ADVANCE'],
      default: 'CREDIT',
      required: true,
    },
    creditPeriodDays: {
      type: Number,
      required: true,
      default: 30,
      min: 0,
      max: 365,
      validate: { validator: Number.isSafeInteger, message: 'Credit period must be an integer.' },
    },
    creditLimitMinor: {
      type: Number,
      default: null,
      min: 0,
      validate: {
        validator: (val: number | null) => val === null || Number.isSafeInteger(val),
        message: 'Credit limit must be an integer in paise.',
      },
    },
    // Immutable historical opening balance posted once as a SupplierLedgerEntry.
    // Zero mutable cached outstandingBalance field on SupplierModel!
    openingBalanceMinor: {
      type: Number,
      required: true,
      default: 0,
      immutable: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'Opening balance must be an integer in paise.',
      },
    },
    bankAccountNumber: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^\d{9,18}$/.test(val),
        message: 'Bank account number must be 9 to 18 digits.',
      },
    },
    bankIfsc: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || IFSC_REGEX.test(val),
        message: 'IFSC code must be valid 11-character Indian IFSC.',
      },
    },
    bankName: { type: String, trim: true, default: null, maxlength: 100 },
    status: {
      type: String,
      enum: ['ACTIVE', 'ON_HOLD', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
    isArchived: { type: Boolean, default: false, required: true },
    notes: { type: String, trim: true, default: null, maxlength: 500 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// All tenant-scoped indexes lead with shopId.
supplierSchema.index({ shopId: 1, businessName: 1 });
supplierSchema.index({ shopId: 1, isArchived: 1, status: 1, businessName: 1 });
supplierSchema.index(
  { shopId: 1, gstin: 1 },
  { unique: true, partialFilterExpression: { gstin: { $type: 'string' } } },
);
// Non-unique index for duplicate-contact warning lookup.
supplierSchema.index({ shopId: 1, phone: 1 });

supplierSchema.pre('validate', function () {
  if (this.isArchived && this.status !== 'ARCHIVED') {
    this.status = 'ARCHIVED';
  }
  if (!this.isNew && this.isModified('openingBalanceMinor')) {
    throw new Error('Supplier openingBalanceMinor is immutable after creation.');
  }
});

const IMMUTABLE_SUPPLIER_FIELDS = ['openingBalanceMinor', 'shopId'] as const;

const blockOpeningBalanceUpdate = function (this: mongoose.Query<unknown, unknown>) {
  const violation = findImmutableFieldViolation(this.getUpdate(), IMMUTABLE_SUPPLIER_FIELDS);
  if (violation) {
    throw new Error(`Supplier ${violation} is immutable after creation.`);
  }
};
const blockSupplierReplace = function () {
  throw new Error('Supplier records cannot be replaced.');
};
supplierSchema.pre('updateOne', blockOpeningBalanceUpdate);
supplierSchema.pre('updateMany', blockOpeningBalanceUpdate);
supplierSchema.pre('findOneAndUpdate', blockOpeningBalanceUpdate);
supplierSchema.pre('replaceOne', blockSupplierReplace);
supplierSchema.pre('findOneAndReplace', blockSupplierReplace);
supplierSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'Supplier',
    immutableFields: IMMUTABLE_SUPPLIER_FIELDS,
    blockDeletes: true,
  });
  if (err) throw new Error(err);
});

const blockSupplierDeletion = function () {
  throw new Error('Supplier records cannot be deleted; archive them instead.');
};
supplierSchema.pre('deleteOne', blockSupplierDeletion);
supplierSchema.pre('deleteMany', blockSupplierDeletion);
supplierSchema.pre('findOneAndDelete', blockSupplierDeletion);

export type SupplierDocument = InferSchemaType<typeof supplierSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const SupplierModel =
  (mongoose.models.Supplier as mongoose.Model<SupplierDocument> | undefined) ??
  mongoose.model<SupplierDocument>('Supplier', supplierSchema, 'suppliers');
