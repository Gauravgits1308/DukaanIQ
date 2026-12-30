import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const paymentSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
    invoiceNumber: { type: String, required: true, trim: true, maxlength: 40 },
    method: { type: String, enum: ['CASH', 'UPI', 'CARD', 'CREDIT'], required: true },
    verificationSource: {
      type: String,
      enum: ['CASH_COUNTER', 'MANUAL_ENTRY', 'CREDIT_ACCOUNT', 'PROVIDER_WEBHOOK'],
      required: true,
    },
    status: {
      type: String,
      enum: [
        'INITIATED',
        'PENDING',
        'SUCCEEDED',
        'RECORDED_MANUAL',
        'RECORDED_CREDIT',
        'FAILED',
        'CANCELLED',
        'PARTIALLY_REFUNDED',
        'REFUNDED',
      ],
      required: true,
    },
    amountMinor: { type: Number, required: true, min: 1 },
    tenderedMinor: { type: Number, min: 0, default: null },
    changeDueMinor: { type: Number, required: true, min: 0, default: 0 },
    refundedAmountMinor: { type: Number, required: true, min: 0, default: 0 },
    reference: { type: String, trim: true, default: null, maxlength: 64 },
    providerName: { type: String, trim: true, default: null, maxlength: 40 },
    providerPaymentId: { type: String, trim: true, default: null, maxlength: 80 },
    recordedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    paidAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

paymentSchema.index({ shopId: 1, saleId: 1 });
paymentSchema.index(
  { shopId: 1, reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      method: { $in: ['UPI', 'CARD'] },
      reference: { $type: 'string' },
    },
  },
);
paymentSchema.index({ shopId: 1, paidAt: -1 });
paymentSchema.index({ shopId: 1, recordedByUserId: 1, paidAt: -1 });
paymentSchema.index({ shopId: 1, method: 1, status: 1, paidAt: -1 });

// Prevent refunded amount exceeding payment amount on direct save.
paymentSchema.pre('validate', function () {
  if (this.refundedAmountMinor > this.amountMinor) {
    throw new Error('Refunded amount cannot exceed original payment amount.');
  }
  if (this.verificationSource === 'MANUAL_ENTRY' && this.status === 'SUCCEEDED') {
    throw new Error('Manual payment references must use RECORDED_MANUAL, not SUCCEEDED.');
  }
  if (
    this.method === 'CREDIT' &&
    (this.verificationSource !== 'CREDIT_ACCOUNT' || this.status !== 'RECORDED_CREDIT')
  ) {
    throw new Error(
      'CREDIT payments must use verificationSource CREDIT_ACCOUNT and status RECORDED_CREDIT.',
    );
  }
  if (
    this.method !== 'CREDIT' &&
    (this.verificationSource === 'CREDIT_ACCOUNT' || this.status === 'RECORDED_CREDIT')
  ) {
    throw new Error('Non-CREDIT payments cannot use CREDIT_ACCOUNT or RECORDED_CREDIT.');
  }
});

// Payments are audit records and cannot be hard-deleted.
const blockPaymentDeletion = function () {
  throw new Error('Payment records cannot be deleted; issue a refund instead.');
};
paymentSchema.pre('deleteOne', blockPaymentDeletion);
paymentSchema.pre('deleteMany', blockPaymentDeletion);
paymentSchema.pre('findOneAndDelete', blockPaymentDeletion);

export type PaymentDocument = InferSchemaType<typeof paymentSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const PaymentModel =
  (mongoose.models.Payment as mongoose.Model<PaymentDocument> | undefined) ??
  mongoose.model<PaymentDocument>('Payment', paymentSchema, 'payments');
