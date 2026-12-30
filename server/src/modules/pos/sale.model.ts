import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const customerSnapshotSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120, default: 'Walk-in Customer' },
    phone: { type: String, trim: true, default: null, maxlength: 20 },
    state: { type: String, trim: true, default: null, maxlength: 80 },
    gstin: { type: String, trim: true, uppercase: true, default: null, maxlength: 15 },
  },
  { _id: false },
);

const saleLineSchema = new Schema(
  {
    lineId: { type: Schema.Types.ObjectId, required: true, auto: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    hsnCode: { type: String, trim: true, default: null, match: /^\d{4}(\d{2})?(\d{2})?$/ },
    unitCode: { type: String, required: true, trim: true, maxlength: 12 },
    qtyMilli: { type: Number, required: true, min: 1 },
    returnedQtyMilli: { type: Number, required: true, min: 0, default: 0 },
    unitPriceMinor: { type: Number, required: true, min: 0 },
    // Additive Phase 21A snapshot of authoritative Product.purchasePriceMinor at sale time.
    // Optional (undefined) for backward compatibility with historical pre-21A sales; missing != 0.
    unitCostSnapshotMinor: {
      type: Number,
      default: undefined,
      validate: {
        validator: (val: unknown) =>
          val === undefined || (typeof val === 'number' && Number.isSafeInteger(val) && val >= 0),
        message: 'unitCostSnapshotMinor must be a non-negative safe integer in paise.',
      },
    },
    mrpMinor: { type: Number, required: true, min: 0 },
    gstPercent: { type: Number, enum: [0, 5, 12, 18, 28], required: true },
    taxInclusive: { type: Boolean, required: true },
    lineGrossMinor: { type: Number, required: true, min: 0 },
    lineDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    allocatedBillDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    taxableMinor: { type: Number, required: true, min: 0 },
    cgstMinor: { type: Number, required: true, min: 0, default: 0 },
    sgstMinor: { type: Number, required: true, min: 0, default: 0 },
    igstMinor: { type: Number, required: true, min: 0, default: 0 },
    lineTotalMinor: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const saleSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    saleNumber: { type: String, required: true, trim: true, maxlength: 40 },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
    invoiceNumber: { type: String, required: true, trim: true, maxlength: 40 },
    cashierUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    customerId: { type: Schema.Types.ObjectId, default: null },
    customerSnapshot: { type: customerSnapshotSchema, required: true },
    gstMode: { type: String, enum: ['INCLUSIVE', 'EXCLUSIVE'], required: true },
    taxConfigSnapshot: {
      type: String,
      enum: ['NON_GST', 'GST_REGULAR', 'GST_COMPOSITION'],
      required: true,
    },
    placeOfSupplyState: { type: String, required: true, trim: true, maxlength: 80 },
    items: {
      type: [saleLineSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1 && arr.length <= 100,
        message: 'A sale must contain between 1 and 100 line items.',
      },
    },
    subtotalMinor: { type: Number, required: true, min: 0 },
    totalDiscountMinor: { type: Number, required: true, min: 0, default: 0 },
    totalTaxableMinor: { type: Number, required: true, min: 0 },
    totalCgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalSgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalIgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalTaxMinor: { type: Number, required: true, min: 0, default: 0 },
    roundOffMinor: { type: Number, required: true, min: -49, max: 50, default: 0 },
    grandTotalMinor: { type: Number, required: true, min: 0 },
    paymentSummary: {
      type: String,
      enum: ['CASH', 'UPI', 'CARD', 'CREDIT', 'SPLIT'],
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: [
        'PAID',
        'PAID_MANUAL_REF',
        'PARTIAL',
        'PENDING',
        'FAILED',
        'PARTIALLY_REFUNDED',
        'REFUNDED',
      ],
      required: true,
    },
    status: {
      type: String,
      enum: ['COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED', 'VOIDED'],
      default: 'COMPLETED',
      required: true,
    },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    voidReason: { type: String, trim: true, default: null, maxlength: 300 },
    completedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

saleSchema.index({ shopId: 1, saleNumber: 1 }, { unique: true });
saleSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
saleSchema.index({ shopId: 1, invoiceId: 1 }, { unique: true });
saleSchema.index({ shopId: 1, completedAt: -1 });
saleSchema.index({ shopId: 1, cashierUserId: 1, completedAt: -1 });
saleSchema.index({ shopId: 1, status: 1, completedAt: -1 });
saleSchema.index({ shopId: 1, customerId: 1, completedAt: -1 });
saleSchema.index({ shopId: 1, 'items.productId': 1 });

// Completed sales are historical accounting records and must never be hard-deleted.
const blockSaleDeletion = function () {
  throw new Error('Sale records cannot be deleted; use returns or voids instead.');
};
saleSchema.pre('deleteOne', blockSaleDeletion);
saleSchema.pre('deleteMany', blockSaleDeletion);
saleSchema.pre('findOneAndDelete', blockSaleDeletion);

export type SaleLineSubdoc = {
  lineId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  variantId?: mongoose.Types.ObjectId | null;
  name: string;
  sku: string;
  hsnCode?: string | null;
  unitCode: string;
  qtyMilli: number;
  returnedQtyMilli: number;
  unitPriceMinor: number;
  unitCostSnapshotMinor?: number;
  mrpMinor: number;
  gstPercent: number;
  taxInclusive: boolean;
  lineGrossMinor: number;
  lineDiscountMinor: number;
  allocatedBillDiscountMinor: number;
  taxableMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  lineTotalMinor: number;
};

export type SaleDocument = Omit<InferSchemaType<typeof saleSchema>, 'items'> & {
  _id: mongoose.Types.ObjectId;
  items: SaleLineSubdoc[];
};

export const SaleModel =
  (mongoose.models.Sale as mongoose.Model<SaleDocument> | undefined) ??
  mongoose.model<SaleDocument>('Sale', saleSchema, 'sales');
