import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation, findImmutableFieldViolation } from '../purchases/immutability.js';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PINCODE_REGEX = /^[1-9]\d{5}$/;
const PHONE_REGEX = /^[6-9]\d{9}$/;

const customerAddressSubSchema = new Schema(
  {
    houseOrShop: { type: String, trim: true, default: null, maxlength: 120 },
    street: { type: String, trim: true, default: null, maxlength: 200 },
    city: { type: String, trim: true, default: null, maxlength: 80 },
    state: { type: String, trim: true, default: null, maxlength: 80 },
    pincode: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || PINCODE_REGEX.test(val),
        message: 'PIN code must be a valid 6-digit Indian PIN code.',
      },
    },
  },
  { _id: false },
);

const customerSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Non-unique phone index allows family/joint-shop shared mobile numbers.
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
    address: { type: customerAddressSubSchema, default: () => ({}) },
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
    segment: {
      type: String,
      enum: ['REGULAR', 'WHOLESALE', 'PREMIUM', 'VIP'],
      default: 'REGULAR',
      required: true,
    },
    tags: {
      type: [String],
      default: [],
      validate: {
        validator: (arr: string[]) => arr.length <= 10,
        message: 'Maximum 10 tags allowed per customer.',
      },
    },
    preferredChannel: {
      type: String,
      enum: ['WHATSAPP', 'SMS', 'CALL', 'NONE'],
      default: 'WHATSAPP',
      required: true,
    },
    notes: { type: String, trim: true, default: null, maxlength: 500 },
    creditEnabled: { type: Boolean, default: false, required: true },
    // Approved Decision #3: null means NO limit configured (NEVER unlimited credit).
    creditLimitMinor: {
      type: Number,
      default: null,
      min: 0,
      validate: {
        validator: (val: number | null) => val === null || Number.isSafeInteger(val),
        message: 'creditLimitMinor must be a non-negative integer in paise or null.',
      },
    },
    creditPeriodDays: {
      type: Number,
      default: null,
      min: 0,
      max: 365,
      validate: {
        validator: (val: number | null) => val === null || Number.isSafeInteger(val),
        message: 'creditPeriodDays must be an integer between 0 and 365 or null.',
      },
    },
    // Immutable opening balance metadata (posted once into CustomerLedgerEntry + subledger).
    // NO mutable currentBalance / outstandingMinor field is stored on Customer!
    openingBalanceMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      immutable: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'openingBalanceMinor must be a non-negative integer in paise.',
      },
    },
    openingBalanceDirection: {
      type: String,
      enum: ['DEBIT_RECEIVABLE', 'CREDIT_RECEIVABLE', null],
      default: null,
      immutable: true,
    },
    openingBalanceReason: {
      type: String,
      trim: true,
      default: null,
      maxlength: 300,
      immutable: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'ON_HOLD', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
    // Strictly a concurrency-control write-lock version counter (NOT a monetary balance).
    // Incremented inside credit-mutating transactions to serialize parallel checkouts/archivals.
    creditGuardVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'creditGuardVersion must be a non-negative integer.',
      },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// All tenant-scoped indexes lead with shopId.
customerSchema.index({ shopId: 1, customerCode: 1 }, { unique: true });
customerSchema.index(
  { shopId: 1, gstin: 1 },
  { unique: true, partialFilterExpression: { gstin: { $type: 'string' } } },
);
// Non-unique index for duplicate-contact warning lookup.
customerSchema.index({ shopId: 1, phone: 1 });
customerSchema.index({ shopId: 1, status: 1, name: 1 });
customerSchema.index({ shopId: 1, createdAt: -1 });

customerSchema.pre('validate', function () {
  if (this.openingBalanceMinor > 0) {
    if (!this.openingBalanceDirection) {
      throw new Error('openingBalanceDirection is required when openingBalanceMinor > 0.');
    }
    if (!this.openingBalanceReason || this.openingBalanceReason.trim().length < 3) {
      throw new Error('openingBalanceReason is required when openingBalanceMinor > 0.');
    }
  } else if (this.openingBalanceDirection !== null) {
    throw new Error('openingBalanceDirection must be null when openingBalanceMinor is 0.');
  }

  if (!this.isNew) {
    for (const field of [
      'shopId',
      'customerCode',
      'openingBalanceMinor',
      'openingBalanceDirection',
      'openingBalanceReason',
    ] as const) {
      if (this.isModified(field)) {
        throw new Error(`Customer field "${field}" is immutable after creation.`);
      }
    }
  }
});

const IMMUTABLE_CUSTOMER_FIELDS = [
  'shopId',
  'customerCode',
  'openingBalanceMinor',
  'openingBalanceDirection',
  'openingBalanceReason',
] as const;

const blockImmutableCustomerUpdate = function (this: mongoose.Query<unknown, unknown>) {
  const violation = findImmutableFieldViolation(this.getUpdate(), IMMUTABLE_CUSTOMER_FIELDS);
  if (violation) {
    throw new Error(`Customer field "${violation}" is immutable after creation.`);
  }
};
const blockCustomerReplace = function () {
  throw new Error('Customer records cannot be replaced.');
};
const blockCustomerDelete = function () {
  throw new Error('Customer records cannot be deleted; archive them instead.');
};

customerSchema.pre('updateOne', blockImmutableCustomerUpdate);
customerSchema.pre('updateMany', blockImmutableCustomerUpdate);
customerSchema.pre('findOneAndUpdate', blockImmutableCustomerUpdate);
customerSchema.pre('replaceOne', blockCustomerReplace);
customerSchema.pre('findOneAndReplace', blockCustomerReplace);
customerSchema.pre('deleteOne', blockCustomerDelete);
customerSchema.pre('deleteMany', blockCustomerDelete);
customerSchema.pre('findOneAndDelete', blockCustomerDelete);
customerSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'Customer',
    immutableFields: IMMUTABLE_CUSTOMER_FIELDS,
    blockDeletes: true,
  });
  if (err) throw new Error(err);
});

export type CustomerDocument = InferSchemaType<typeof customerSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerModel =
  (mongoose.models.Customer as mongoose.Model<CustomerDocument> | undefined) ??
  mongoose.model<CustomerDocument>('Customer', customerSchema, 'customers');
