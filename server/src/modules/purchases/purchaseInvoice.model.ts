import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation, findImmutableFieldViolation } from './immutability.js';

const invoiceSupplierSnapshotSchema = new Schema(
  {
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    businessName: { type: String, required: true, trim: true, maxlength: 140 },
    gstin: { type: String, trim: true, uppercase: true, default: null, maxlength: 15 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
  },
  { _id: false },
);

const purchaseInvoiceLineSchema = new Schema(
  {
    lineIndex: { type: Number, required: true, min: 0 },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    grnId: { type: Schema.Types.ObjectId, ref: 'GoodsReceipt', default: null },
    grnLineIndex: { type: Number, min: 0, default: null },
    productName: { type: String, required: true, trim: true, maxlength: 140 },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    unitCode: { type: String, required: true, trim: true, maxlength: 12 },
    hsnCode: { type: String, trim: true, default: null, match: /^\d{4}(\d{2})?(\d{2})?$/ },
    qtyMilli: { type: Number, required: true, min: 1 },
    unitCostMinor: { type: Number, required: true, min: 0 },
    gstPercent: { type: Number, enum: [0, 5, 12, 18, 28], required: true, default: 0 },
    taxInclusive: { type: Boolean, required: true, default: false },
    lineGrossMinor: { type: Number, required: true, min: 0 },
    lineDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    allocatedBillDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    totalLineDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    lineNetMinor: { type: Number, required: true, min: 0 },
    taxableMinor: { type: Number, required: true, min: 0 },
    cgstMinor: { type: Number, required: true, min: 0, default: 0 },
    sgstMinor: { type: Number, required: true, min: 0, default: 0 },
    igstMinor: { type: Number, required: true, min: 0, default: 0 },
    taxMinor: { type: Number, required: true, min: 0, default: 0 },
    lineTotalMinor: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const IMMUTABLE_INVOICE_FIELDS = [
  'shopId',
  'internalRef',
  'financialYear',
  'supplierId',
  'supplierInvoiceNo',
  'normalizedSupplierInvoiceNo',
  'invoiceDate',
  'items',
  'subtotalMinor',
  'totalDiscountMinor',
  'totalTaxableMinor',
  'totalCgstMinor',
  'totalSgstMinor',
  'totalIgstMinor',
  'totalTaxMinor',
  'roundOffMinor',
  'grandTotalMinor',
] as const;

const purchaseInvoiceSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    internalRef: { type: String, required: true, trim: true, maxlength: 40 },
    financialYear: { type: String, required: true, match: /^\d{4}$/ },
    supplierInvoiceNo: { type: String, required: true, trim: true, maxlength: 64 },
    normalizedSupplierInvoiceNo: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 64,
    },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    supplierSnapshot: { type: invoiceSupplierSnapshotSchema, required: true },
    poId: { type: Schema.Types.ObjectId, ref: 'PurchaseOrder', default: null },
    grnIds: { type: [Schema.Types.ObjectId], ref: 'GoodsReceipt', default: [] },
    invoiceDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    dueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    isInterState: { type: Boolean, required: true, default: false },
    isItcEligibleHint: { type: Boolean, required: true, default: false },
    matchStatus: {
      type: String,
      enum: ['MATCHED', 'MISMATCH_QTY', 'MISMATCH_PRICE', 'VARIANCE_APPROVED', 'DIRECT_BILL'],
      required: true,
    },
    matchNotes: { type: String, trim: true, default: null, maxlength: 500 },
    varianceApprovedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    varianceApprovedAt: { type: Date, default: null },
    varianceReason: { type: String, trim: true, default: null, maxlength: 300 },
    status: {
      type: String,
      enum: ['DRAFT_PENDING_REVIEW', 'POSTED', 'VOIDED'],
      default: 'POSTED',
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: ['UNPAID', 'PARTIAL', 'PAID'],
      default: 'UNPAID',
      required: true,
    },
    items: {
      type: [purchaseInvoiceLineSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1 && arr.length <= 200,
        message: 'Purchase invoice must contain between 1 and 200 line items.',
      },
    },
    freightChargeMinor: { type: Number, required: true, min: 0, default: 0 },
    freightGstPercent: { type: Number, enum: [0, 5, 12, 18, 28], required: true, default: 0 },
    freightTaxInclusive: { type: Boolean, required: true, default: false },
    otherChargeMinor: { type: Number, required: true, min: 0, default: 0 },
    subtotalMinor: { type: Number, required: true, min: 0 },
    totalLineDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    billDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    totalDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    totalTaxableMinor: { type: Number, required: true, min: 0 },
    totalCgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalSgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalIgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalTaxMinor: { type: Number, required: true, min: 0, default: 0 },
    roundOffMinor: { type: Number, required: true, min: -49, max: 50, default: 0 },
    grandTotalMinor: { type: Number, required: true, min: 0 },
    paidMinor: { type: Number, required: true, min: 0, default: 0 },
    creditedMinor: { type: Number, required: true, min: 0, default: 0 },
    outstandingMinor: { type: Number, required: true, min: 0 },
    ledgerEntryId: { type: Schema.Types.ObjectId, ref: 'SupplierLedgerEntry', default: null },
    notes: { type: String, trim: true, default: null, maxlength: 500 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    enteredBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    voidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, trim: true, default: null, maxlength: 300 },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

purchaseInvoiceSchema.index({ shopId: 1, internalRef: 1 }, { unique: true });
purchaseInvoiceSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
// Prevent duplicate vendor billing for the same supplier invoice # (excluding voided invoices).
purchaseInvoiceSchema.index(
  { shopId: 1, supplierId: 1, normalizedSupplierInvoiceNo: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['DRAFT_PENDING_REVIEW', 'POSTED'] } },
  },
);
purchaseInvoiceSchema.index({ shopId: 1, supplierId: 1, status: 1, paymentStatus: 1, dueDate: 1 });
purchaseInvoiceSchema.index({ shopId: 1, status: 1, dueDate: 1 });
purchaseInvoiceSchema.index({ shopId: 1, status: 1, invoiceDate: 1 });

purchaseInvoiceSchema.pre('validate', function () {
  if (this.supplierSnapshot.supplierId.toString() !== this.supplierId.toString()) {
    throw new Error('Purchase invoice supplierSnapshot.supplierId must match supplierId.');
  }
  if (this.dueDate < this.invoiceDate) {
    throw new Error('Purchase invoice dueDate cannot be earlier than invoiceDate.');
  }
  if (this.paidMinor + this.creditedMinor > this.grandTotalMinor) {
    throw new Error('Invoice paidMinor + creditedMinor cannot exceed grandTotalMinor.');
  }
  const expectedOutstanding = this.grandTotalMinor - this.paidMinor - this.creditedMinor;
  if (this.outstandingMinor !== expectedOutstanding) {
    throw new Error(
      'Invoice outstandingMinor must equal grandTotalMinor - paidMinor - creditedMinor.',
    );
  }
  // Protect posted/voided financial snapshots from unauthorized mutation.
  if (!this.isNew) {
    for (const field of IMMUTABLE_INVOICE_FIELDS) {
      if (this.isModified(field)) {
        throw new Error(`Posted purchase invoice field "${field}" is immutable.`);
      }
    }
  }
});

const blockImmutableInvoiceUpdate = function (this: mongoose.Query<unknown, unknown>) {
  const violation = findImmutableFieldViolation(this.getUpdate(), IMMUTABLE_INVOICE_FIELDS);
  if (violation) {
    throw new Error(`Posted purchase invoice field "${violation}" is immutable.`);
  }
};
const blockInvoiceReplace = function () {
  throw new Error('Purchase invoice records cannot be replaced; void and re-enter instead.');
};
purchaseInvoiceSchema.pre('updateOne', blockImmutableInvoiceUpdate);
purchaseInvoiceSchema.pre('updateMany', blockImmutableInvoiceUpdate);
purchaseInvoiceSchema.pre('findOneAndUpdate', blockImmutableInvoiceUpdate);
purchaseInvoiceSchema.pre('replaceOne', blockInvoiceReplace);
purchaseInvoiceSchema.pre('findOneAndReplace', blockInvoiceReplace);
purchaseInvoiceSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'Purchase invoice',
    immutableFields: IMMUTABLE_INVOICE_FIELDS,
    blockDeletes: true,
  });
  if (err) throw new Error(err);
});

const blockInvoiceDeletion = function () {
  throw new Error('Purchase invoice records cannot be hard-deleted; void them instead.');
};
purchaseInvoiceSchema.pre('deleteOne', blockInvoiceDeletion);
purchaseInvoiceSchema.pre('deleteMany', blockInvoiceDeletion);
purchaseInvoiceSchema.pre('findOneAndDelete', blockInvoiceDeletion);

export type PurchaseInvoiceDocument = InferSchemaType<typeof purchaseInvoiceSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const PurchaseInvoiceModel =
  (mongoose.models.PurchaseInvoice as mongoose.Model<PurchaseInvoiceDocument> | undefined) ??
  mongoose.model<PurchaseInvoiceDocument>(
    'PurchaseInvoice',
    purchaseInvoiceSchema,
    'purchaseInvoices',
  );
