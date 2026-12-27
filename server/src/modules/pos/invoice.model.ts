import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const taxSummarySlabSchema = new Schema(
  {
    gstPercent: { type: Number, enum: [0, 5, 12, 18, 28], required: true },
    taxableMinor: { type: Number, required: true, min: 0 },
    cgstMinor: { type: Number, required: true, min: 0, default: 0 },
    sgstMinor: { type: Number, required: true, min: 0, default: 0 },
    igstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalTaxMinor: { type: Number, required: true, min: 0, default: 0 },
  },
  { _id: false },
);

const shopSnapshotSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    address: { type: String, required: true, trim: true, maxlength: 250 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    pincode: { type: String, required: true, trim: true, match: /^[1-9]\d{5}$/ },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    gstin: { type: String, trim: true, uppercase: true, default: null, maxlength: 15 },
    taxConfig: {
      type: String,
      enum: ['NON_GST', 'GST_REGULAR', 'GST_COMPOSITION'],
      required: true,
    },
  },
  { _id: false },
);

const customerSnapshotSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120, default: 'Walk-in Customer' },
    phone: { type: String, trim: true, default: null, maxlength: 20 },
    state: { type: String, trim: true, default: null, maxlength: 80 },
    gstin: { type: String, trim: true, uppercase: true, default: null, maxlength: 15 },
  },
  { _id: false },
);

const invoiceSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
    invoiceNumber: { type: String, required: true, trim: true, maxlength: 40 },
    financialYear: { type: String, required: true, match: /^\d{4}$/ },
    documentType: { type: String, enum: ['TAX_INVOICE', 'BILL_OF_SUPPLY'], required: true },
    status: { type: String, enum: ['ISSUED', 'CANCELLED'], default: 'ISSUED', required: true },
    shopSnapshot: { type: shopSnapshotSchema, required: true },
    customerSnapshot: { type: customerSnapshotSchema, required: true },
    taxSummaryBySlab: { type: [taxSummarySlabSchema], default: [] },
    issuedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    timestamps: { createdAt: true, updatedAt: true },
    versionKey: false,
  },
);

invoiceSchema.index({ shopId: 1, financialYear: 1, invoiceNumber: 1 }, { unique: true });
invoiceSchema.index({ shopId: 1, saleId: 1 }, { unique: true });
invoiceSchema.index({ shopId: 1, issuedAt: -1 });

// Issued invoices are permanent statutory records and must never be hard-deleted.
const blockInvoiceDeletion = function () {
  throw new Error('Invoice records cannot be deleted; mark status as CANCELLED instead.');
};
invoiceSchema.pre('deleteOne', blockInvoiceDeletion);
invoiceSchema.pre('deleteMany', blockInvoiceDeletion);
invoiceSchema.pre('findOneAndDelete', blockInvoiceDeletion);

export type InvoiceDocument = InferSchemaType<typeof invoiceSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const InvoiceModel =
  (mongoose.models.Invoice as mongoose.Model<InvoiceDocument> | undefined) ??
  mongoose.model<InvoiceDocument>('Invoice', invoiceSchema, 'invoices');
