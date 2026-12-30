import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const returnLineSchema = new Schema(
  {
    saleLineId: { type: Schema.Types.ObjectId, required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    qtyMilli: { type: Number, required: true, min: 1 },
    refundLineTotalMinor: { type: Number, required: true, min: 0 },
    refundTaxMinor: { type: Number, required: true, min: 0, default: 0 },
    // Optional Phase 21A copy of original SaleLine.unitCostSnapshotMinor (never recomputed from current Product cost).
    unitCostSnapshotMinor: {
      type: Number,
      default: undefined,
      validate: {
        validator: (val: unknown) =>
          val === undefined || (typeof val === 'number' && Number.isSafeInteger(val) && val >= 0),
        message: 'unitCostSnapshotMinor must be a non-negative safe integer in paise.',
      },
    },
    restockable: { type: Boolean, required: true },
    condition: { type: String, enum: ['SELLABLE', 'DAMAGED'], required: true },
  },
  { _id: false },
);

const returnSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
    returnNumber: { type: String, required: true, trim: true, maxlength: 40 },
    processedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    items: {
      type: [returnLineSchema],
      required: true,
      validate: {
        validator: (arr: Array<{ condition: string; restockable: boolean }>) =>
          arr.length >= 1 &&
          arr.length <= 100 &&
          arr.every((item) => !(item.condition === 'DAMAGED' && item.restockable)),
        message: 'Returns must have 1-100 items, and damaged items cannot be marked restockable.',
      },
    },
    reasonCode: {
      type: String,
      enum: ['CUSTOMER_RETURN', 'DAMAGED', 'EXPIRED', 'WRONG_ITEM', 'QUALITY_ISSUE', 'OTHER'],
      required: true,
    },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    totalRefundMinor: { type: Number, required: true, min: 0 },
    totalTaxReversalMinor: { type: Number, required: true, min: 0, default: 0 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    // Optional/nullable for backward compatibility with historical pre-19D.1 Return records.
    requestHash: { type: String, trim: true, default: null, maxlength: 128 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

returnSchema.index({ shopId: 1, returnNumber: 1 }, { unique: true });
returnSchema.index({ shopId: 1, saleId: 1, createdAt: -1 });
returnSchema.index({ shopId: 1, createdAt: -1 });
returnSchema.index({ shopId: 1, processedByUserId: 1, createdAt: -1 });
returnSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });

// Returns are immutable audit records.
const blockReturnMutation = function () {
  throw new Error('Return records are append-only and cannot be modified or deleted.');
};
returnSchema.pre('updateOne', blockReturnMutation);
returnSchema.pre('updateMany', blockReturnMutation);
returnSchema.pre('findOneAndUpdate', blockReturnMutation);
returnSchema.pre('deleteOne', blockReturnMutation);
returnSchema.pre('deleteMany', blockReturnMutation);
returnSchema.pre('findOneAndDelete', blockReturnMutation);

export type ReturnDocument = InferSchemaType<typeof returnSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ReturnModel =
  (mongoose.models.Return as mongoose.Model<ReturnDocument> | undefined) ??
  mongoose.model<ReturnDocument>('Return', returnSchema, 'returns');
