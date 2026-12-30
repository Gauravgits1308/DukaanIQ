import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation, findImmutableFieldViolation } from '../purchases/immutability.js';

const shopCreditPolicySchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    creditEnabledByDefault: { type: Boolean, default: false, required: true },
    // Approved Decision #3: null means NO limit configured (NEVER unlimited credit).
    defaultCreditLimitMinor: {
      type: Number,
      default: null,
      min: 0,
      validate: {
        validator: (val: number | null) => val === null || Number.isSafeInteger(val),
        message: 'defaultCreditLimitMinor must be a non-negative integer in paise or null.',
      },
    },
    defaultCreditPeriodDays: {
      type: Number,
      default: 15,
      min: 0,
      max: 365,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'defaultCreditPeriodDays must be an integer between 0 and 365.',
      },
    },
    overdueGraceDays: {
      type: Number,
      default: 0,
      min: 0,
      max: 90,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'overdueGraceDays must be an integer between 0 and 90.',
      },
    },
    overdueAction: {
      type: String,
      enum: ['WARN', 'BLOCK'],
      default: 'BLOCK',
      required: true,
    },
    limitExceededAction: {
      type: String,
      enum: ['BLOCK', 'REQUIRE_OVERRIDE'],
      default: 'REQUIRE_OVERRIDE',
      required: true,
    },
    // Approved Decision #1: disabled by default; only SHOP_OWNER may toggle.
    allowStandaloneManualUdhaar: { type: Boolean, default: false, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

shopCreditPolicySchema.index({ shopId: 1 }, { unique: true });

const IMMUTABLE_POLICY_FIELDS = ['shopId'] as const;

const blockPolicyShopIdUpdate = function (this: mongoose.Query<unknown, unknown>) {
  const violation = findImmutableFieldViolation(this.getUpdate(), IMMUTABLE_POLICY_FIELDS);
  if (violation) {
    throw new Error(`ShopCreditPolicy field "${violation}" is immutable.`);
  }
};
const blockPolicyReplace = function () {
  throw new Error('ShopCreditPolicy records cannot be replaced.');
};
const blockPolicyDelete = function () {
  throw new Error('ShopCreditPolicy records cannot be deleted.');
};

shopCreditPolicySchema.pre('updateOne', blockPolicyShopIdUpdate);
shopCreditPolicySchema.pre('updateMany', blockPolicyShopIdUpdate);
shopCreditPolicySchema.pre('findOneAndUpdate', blockPolicyShopIdUpdate);
shopCreditPolicySchema.pre('replaceOne', blockPolicyReplace);
shopCreditPolicySchema.pre('findOneAndReplace', blockPolicyReplace);
shopCreditPolicySchema.pre('deleteOne', blockPolicyDelete);
shopCreditPolicySchema.pre('deleteMany', blockPolicyDelete);
shopCreditPolicySchema.pre('findOneAndDelete', blockPolicyDelete);
shopCreditPolicySchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'ShopCreditPolicy',
    immutableFields: IMMUTABLE_POLICY_FIELDS,
    blockDeletes: true,
  });
  if (err) throw new Error(err);
});

export type ShopCreditPolicyDocument = InferSchemaType<typeof shopCreditPolicySchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ShopCreditPolicyModel =
  (mongoose.models.ShopCreditPolicy as mongoose.Model<ShopCreditPolicyDocument> | undefined) ??
  mongoose.model<ShopCreditPolicyDocument>(
    'ShopCreditPolicy',
    shopCreditPolicySchema,
    'shopCreditPolicies',
  );
