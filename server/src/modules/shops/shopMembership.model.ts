import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const shopMembershipSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    role: {
      type: String,
      enum: ['SHOP_OWNER', 'MANAGER', 'CASHIER'],
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'REVOKED'],
      default: 'ACTIVE',
      required: true,
    },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

shopMembershipSchema.index({ userId: 1, shopId: 1 }, { unique: true });
shopMembershipSchema.index({ shopId: 1, status: 1, role: 1 });

shopMembershipSchema.pre('validate', function () {
  if (this.status === 'ACTIVE' && (this.revokedAt !== null || this.revokedBy !== null)) {
    throw new Error('Active ShopMembership records cannot carry revocation metadata.');
  }
});

// Preserve membership history for auditing; revoke instead of physically deleting.
const blockMembershipDelete = function () {
  throw new Error('ShopMembership records cannot be deleted; mark status as REVOKED instead.');
};
shopMembershipSchema.pre('deleteOne', blockMembershipDelete);
shopMembershipSchema.pre('deleteMany', blockMembershipDelete);
shopMembershipSchema.pre('findOneAndDelete', blockMembershipDelete);

export type ShopMembershipDocument = InferSchemaType<typeof shopMembershipSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ShopMembershipModel =
  (mongoose.models.ShopMembership as mongoose.Model<ShopMembershipDocument> | undefined) ??
  mongoose.model<ShopMembershipDocument>('ShopMembership', shopMembershipSchema, 'shopMemberships');
