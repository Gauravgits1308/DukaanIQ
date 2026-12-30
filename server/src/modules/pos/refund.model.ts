import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const refundSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
    returnId: { type: Schema.Types.ObjectId, ref: 'Return', required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    refundReference: { type: String, required: true, trim: true, maxlength: 64 },
    method: {
      type: String,
      enum: [
        'CASH',
        'UPI_MANUAL',
        'CARD_MANUAL',
        'PROVIDER_REFUND',
        'KHATA_ADJUSTMENT',
        'CUSTOMER_ADVANCE',
      ],
      required: true,
    },
    status: {
      type: String,
      enum: ['INITIATED', 'SUCCEEDED', 'RECORDED_MANUAL', 'APPLIED_TO_KHATA', 'FAILED'],
      required: true,
    },
    amountMinor: { type: Number, required: true, min: 1 },
    externalRef: { type: String, trim: true, default: null, maxlength: 64 },
    processedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    processedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    timestamps: { createdAt: true, updatedAt: true },
    versionKey: false,
  },
);

refundSchema.index({ shopId: 1, refundReference: 1 }, { unique: true });
refundSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
refundSchema.index({ shopId: 1, saleId: 1, processedAt: -1 });
refundSchema.index({ shopId: 1, processedAt: -1 });
refundSchema.index({ shopId: 1, processedByUserId: 1, processedAt: -1 });
refundSchema.index({ shopId: 1, returnId: 1 });

// Prevent hard deletion of financial refund records.
const blockRefundDeletion = function () {
  throw new Error('Refund records cannot be deleted.');
};
refundSchema.pre('deleteOne', blockRefundDeletion);
refundSchema.pre('deleteMany', blockRefundDeletion);
refundSchema.pre('findOneAndDelete', blockRefundDeletion);

export type RefundDocument = InferSchemaType<typeof refundSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const RefundModel =
  (mongoose.models.Refund as mongoose.Model<RefundDocument> | undefined) ??
  mongoose.model<RefundDocument>('Refund', refundSchema, 'refunds');
