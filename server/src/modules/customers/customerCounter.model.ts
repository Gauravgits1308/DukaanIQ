import mongoose, { Schema, type InferSchemaType } from 'mongoose';

// Dedicated customerCounters collection separate from POS InvoiceCounter & Kharidari ProcurementCounter.
const customerCounterSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    financialYear: { type: String, required: true, match: /^(?:\d{4}|GLOBAL)$/ },
    prefix: { type: String, enum: ['CUST', 'REC', 'RCP', 'ADJ'], required: true },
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

customerCounterSchema.index({ shopId: 1, financialYear: 1, prefix: 1 }, { unique: true });

export type CustomerCounterDocument = InferSchemaType<typeof customerCounterSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerCounterModel =
  (mongoose.models.CustomerCounter as mongoose.Model<CustomerCounterDocument> | undefined) ??
  mongoose.model<CustomerCounterDocument>(
    'CustomerCounter',
    customerCounterSchema,
    'customerCounters',
  );
