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
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

shopMembershipSchema.index({ userId: 1, shopId: 1 }, { unique: true });
shopMembershipSchema.index({ shopId: 1, status: 1, role: 1 });

export type ShopMembershipDocument = InferSchemaType<typeof shopMembershipSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ShopMembershipModel =
  (mongoose.models.ShopMembership as mongoose.Model<ShopMembershipDocument> | undefined) ??
  mongoose.model<ShopMembershipDocument>('ShopMembership', shopMembershipSchema, 'shopMemberships');
