import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const invoiceCounterSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    financialYear: { type: String, required: true, match: /^\d{4}$/ },
    prefix: { type: String, enum: ['INV', 'BOS', 'SAL', 'RET'], required: true },
    seq: { type: Number, required: true, min: 0, default: 0 },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

invoiceCounterSchema.index({ shopId: 1, financialYear: 1, prefix: 1 }, { unique: true });

export type InvoiceCounterDocument = InferSchemaType<typeof invoiceCounterSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const InvoiceCounterModel =
  (mongoose.models.InvoiceCounter as mongoose.Model<InvoiceCounterDocument> | undefined) ??
  mongoose.model<InvoiceCounterDocument>('InvoiceCounter', invoiceCounterSchema, 'invoiceCounters');
