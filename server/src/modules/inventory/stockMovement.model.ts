import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const stockMovementSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    movementType: {
      type: String,
      enum: [
        'OPENING_BALANCE',
        'PURCHASE_RECEIPT',
        'SALE',
        'DAMAGE_EXPIRY',
        'STOCK_ADJUSTMENT',
        'CUSTOMER_RETURN',
        'SUPPLIER_RETURN',
      ],
      required: true,
    },
    reasonCode: {
      type: String,
      enum: ['OPENING_STOCK', 'PHYSICAL_COUNT', 'DAMAGED', 'EXPIRED', 'MISSING', 'OTHER', null],
      default: null,
    },
    quantityDeltaMilli: { type: Number, required: true },
    previousBalanceMilli: { type: Number, required: true, min: 0 },
    resultingBalanceMilli: { type: Number, required: true, min: 0 },
    referenceId: { type: String, trim: true, default: null, maxlength: 80 },
    idempotencyKey: { type: String, trim: true, default: null, maxlength: 128 },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

stockMovementSchema.index({ shopId: 1, productId: 1, createdAt: -1 });
stockMovementSchema.index({ shopId: 1, createdAt: -1 });
stockMovementSchema.index({ shopId: 1, movementType: 1, createdAt: -1 });
stockMovementSchema.index(
  { shopId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);

// Enforce append-only immutability at the Mongoose layer.
const blockLedgerMutation = function () {
  throw new Error('StockMovement records are append-only and cannot be modified or deleted.');
};
stockMovementSchema.pre('updateOne', blockLedgerMutation);
stockMovementSchema.pre('updateMany', blockLedgerMutation);
stockMovementSchema.pre('findOneAndUpdate', blockLedgerMutation);
stockMovementSchema.pre('deleteOne', blockLedgerMutation);
stockMovementSchema.pre('deleteMany', blockLedgerMutation);
stockMovementSchema.pre('findOneAndDelete', blockLedgerMutation);

export type StockMovementDocument = InferSchemaType<typeof stockMovementSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const StockMovementModel =
  (mongoose.models.StockMovement as mongoose.Model<StockMovementDocument> | undefined) ??
  mongoose.model<StockMovementDocument>('StockMovement', stockMovementSchema, 'stockMovements');
