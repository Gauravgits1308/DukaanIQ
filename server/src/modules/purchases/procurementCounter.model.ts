import mongoose, { Schema, type InferSchemaType } from 'mongoose';

// Approved Decision #6: Dedicated procurementCounters collection separate from POS InvoiceCounter.
const procurementCounterSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    financialYear: { type: String, required: true, match: /^\d{4}$/ },
    prefix: { type: String, enum: ['PO', 'GRN', 'PINV', 'SPAY', 'PRET'], required: true },
    seq: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: { validator: Number.isSafeInteger, message: 'seq must be an integer.' },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

procurementCounterSchema.index({ shopId: 1, financialYear: 1, prefix: 1 }, { unique: true });

export type ProcurementCounterDocument = InferSchemaType<typeof procurementCounterSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ProcurementCounterModel =
  (mongoose.models.ProcurementCounter as mongoose.Model<ProcurementCounterDocument> | undefined) ??
  mongoose.model<ProcurementCounterDocument>(
    'ProcurementCounter',
    procurementCounterSchema,
    'procurementCounters',
  );
