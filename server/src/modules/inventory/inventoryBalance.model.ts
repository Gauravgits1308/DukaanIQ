import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const inventoryBalanceSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    quantityMilli: { type: Number, required: true, min: 0, default: 0 },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

inventoryBalanceSchema.index({ shopId: 1, productId: 1, variantId: 1 }, { unique: true });

export type InventoryBalanceDocument = InferSchemaType<typeof inventoryBalanceSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const InventoryBalanceModel =
  (mongoose.models.InventoryBalance as mongoose.Model<InventoryBalanceDocument> | undefined) ??
  mongoose.model<InventoryBalanceDocument>(
    'InventoryBalance',
    inventoryBalanceSchema,
    'inventoryBalances',
  );
