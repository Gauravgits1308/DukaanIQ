import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const supplierSnapshotSchema = new Schema(
  {
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    businessName: { type: String, required: true, trim: true, maxlength: 140 },
    gstin: { type: String, trim: true, uppercase: true, default: null, maxlength: 15 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
  },
  { _id: false },
);

const purchaseOrderLineSchema = new Schema(
  {
    lineIndex: { type: Number, required: true, min: 0 },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    productName: { type: String, required: true, trim: true, maxlength: 140 },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    unitCode: { type: String, required: true, trim: true, maxlength: 12 },
    hsnCode: { type: String, trim: true, default: null, match: /^\d{4}(\d{2})?(\d{2})?$/ },
    orderedQtyMilli: {
      type: Number,
      required: true,
      min: 1,
      validate: { validator: Number.isSafeInteger, message: 'orderedQtyMilli must be an integer.' },
    },
    receivedAcceptedQtyMilli: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'receivedAcceptedQtyMilli must be an integer.',
      },
    },
    receivedDamagedQtyMilli: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'receivedDamagedQtyMilli must be an integer.',
      },
    },
    unitCostMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isSafeInteger, message: 'unitCostMinor must be an integer.' },
    },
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

const purchaseOrderSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    poNumber: { type: String, required: true, trim: true, maxlength: 40 },
    financialYear: { type: String, required: true, match: /^\d{4}$/ },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    supplierSnapshot: { type: supplierSnapshotSchema, required: true },
    status: {
      type: String,
      enum: ['DRAFT', 'CONFIRMED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED'],
      default: 'DRAFT',
      required: true,
    },
    isInterState: { type: Boolean, required: true, default: false },
    orderDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    expectedDeliveryDate: {
      type: String,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val),
        message: 'Expected delivery date must use YYYY-MM-DD format.',
      },
    },
    deliveryAddress: { type: String, trim: true, default: null, maxlength: 250 },
    freightChargeMinor: { type: Number, required: true, min: 0, default: 0 },
    freightGstPercent: { type: Number, enum: [0, 5, 12, 18, 28], required: true, default: 0 },
    freightTaxInclusive: { type: Boolean, required: true, default: false },
    otherChargeMinor: { type: Number, required: true, min: 0, default: 0 },
    items: {
      type: [purchaseOrderLineSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1 && arr.length <= 200,
        message: 'Purchase order must contain between 1 and 200 line items.',
      },
    },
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
    notes: { type: String, trim: true, default: null, maxlength: 500 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    confirmedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    confirmedAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, default: null, maxlength: 300 },
    closedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    closedAt: { type: Date, default: null },
    closeReason: { type: String, trim: true, default: null, maxlength: 300 },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

purchaseOrderSchema.index({ shopId: 1, poNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
purchaseOrderSchema.index({ shopId: 1, supplierId: 1, createdAt: -1 });
purchaseOrderSchema.index({ shopId: 1, status: 1, expectedDeliveryDate: 1 });
purchaseOrderSchema.index({ shopId: 1, 'items.productId': 1 });

purchaseOrderSchema.pre('validate', function () {
  if (this.supplierSnapshot.supplierId.toString() !== this.supplierId.toString()) {
    throw new Error('Purchase order supplierSnapshot.supplierId must match supplierId.');
  }
});

const blockPoDeletion = function () {
  throw new Error('Purchase order records cannot be hard-deleted; cancel or close instead.');
};
purchaseOrderSchema.pre('deleteOne', blockPoDeletion);
purchaseOrderSchema.pre('deleteMany', blockPoDeletion);
purchaseOrderSchema.pre('findOneAndDelete', blockPoDeletion);

export type PurchaseOrderDocument = InferSchemaType<typeof purchaseOrderSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const PurchaseOrderModel =
  (mongoose.models.PurchaseOrder as mongoose.Model<PurchaseOrderDocument> | undefined) ??
  mongoose.model<PurchaseOrderDocument>('PurchaseOrder', purchaseOrderSchema, 'purchaseOrders');
