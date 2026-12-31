import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from './immutability.js';

const grnSupplierSnapshotSchema = new Schema(
  {
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    businessName: { type: String, required: true, trim: true, maxlength: 140 },
    gstin: { type: String, trim: true, uppercase: true, default: null, maxlength: 15 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
  },
  { _id: false },
);

const goodsReceiptLineSchema = new Schema(
  {
    lineIndex: { type: Number, required: true, min: 0 },
    poLineIndex: { type: Number, min: 0, default: null },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    productName: { type: String, required: true, trim: true, maxlength: 140 },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    unitCode: { type: String, required: true, trim: true, maxlength: 12 },
    hsnCode: { type: String, trim: true, default: null, match: /^\d{4}(\d{2})?(\d{2})?$/ },
    orderedQtyMilli: { type: Number, min: 1, default: null },
    receivedQtyMilli: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'receivedQtyMilli must be an integer.',
      },
    },
    acceptedQtyMilli: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'acceptedQtyMilli must be an integer.',
      },
    },
    damagedRejectedQtyMilli: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'damagedRejectedQtyMilli must be an integer.',
      },
    },
    missingQtyMilli: { type: Number, required: true, min: 0, default: 0 },
    excessQtyMilli: { type: Number, required: true, min: 0, default: 0 },
    allowExcessOverride: { type: Boolean, required: true, default: false },
    excessOverrideReason: { type: String, trim: true, default: null, maxlength: 250 },
    unitCostMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isSafeInteger, message: 'unitCostMinor must be an integer.' },
    },
    gstPercent: { type: Number, enum: [0, 5, 12, 18, 28], required: true, default: 0 },
    taxInclusive: { type: Boolean, required: true, default: false },
    // Approved Decision #1: optional nullable batch metadata only; no ProductBatch ledger.
    batchNo: { type: String, trim: true, default: null, maxlength: 64 },
    mfgDate: {
      type: String,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val),
        message: 'mfgDate must use YYYY-MM-DD format.',
      },
    },
    expiryDate: {
      type: String,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val),
        message: 'expiryDate must use YYYY-MM-DD format.',
      },
    },
    rejectionReason: { type: String, trim: true, default: null, maxlength: 250 },
    stockMovementId: { type: Schema.Types.ObjectId, ref: 'StockMovement', default: null },
  },
  { _id: false },
);

const goodsReceiptSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    grnNumber: { type: String, required: true, trim: true, maxlength: 40 },
    financialYear: { type: String, required: true, match: /^\d{4}$/ },
    // Approved Decision #3: null permitted for direct GRN without PO.
    poId: { type: Schema.Types.ObjectId, ref: 'PurchaseOrder', default: null },
    poNumber: { type: String, trim: true, default: null, maxlength: 40 },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    supplierSnapshot: { type: grnSupplierSnapshotSchema, required: true },
    receivedDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    deliveryMode: { type: String, enum: ['FULL', 'PARTIAL', 'DIRECT'], required: true },
    challanNo: { type: String, trim: true, default: null, maxlength: 64 },
    items: {
      type: [goodsReceiptLineSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1 && arr.length <= 200,
        message: 'Goods receipt must contain between 1 and 200 line items.',
      },
    },
    totalAcceptedQtyMilli: { type: Number, required: true, min: 0 },
    totalDamagedQtyMilli: { type: Number, required: true, min: 0, default: 0 },
    totalAcceptedValueMinor: { type: Number, required: true, min: 0 },
    // Approved Decision #8: unchecked by default.
    updateProductPurchasePrice: { type: Boolean, required: true, default: false },
    notes: { type: String, trim: true, default: null, maxlength: 500 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    receivedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

goodsReceiptSchema.index({ shopId: 1, grnNumber: 1 }, { unique: true });
goodsReceiptSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
goodsReceiptSchema.index({ shopId: 1, poId: 1, receivedDate: -1 });
goodsReceiptSchema.index({ shopId: 1, supplierId: 1, receivedDate: -1 });
goodsReceiptSchema.index({ shopId: 1, 'items.productId': 1 });
goodsReceiptSchema.index(
  { shopId: 1, 'items.expiryDate': 1 },
  { partialFilterExpression: { 'items.expiryDate': { $type: 'string' } } },
);

goodsReceiptSchema.pre('validate', function () {
  if (this.supplierSnapshot.supplierId.toString() !== this.supplierId.toString()) {
    throw new Error('GRN supplierSnapshot.supplierId must match supplierId.');
  }
  if (this.poId === null && this.deliveryMode !== 'DIRECT') {
    throw new Error('Direct GRN without a PO must use deliveryMode DIRECT.');
  }
  if (this.poId !== null && this.deliveryMode === 'DIRECT') {
    throw new Error('GRN linked to a PO cannot use deliveryMode DIRECT.');
  }
  for (const item of this.items) {
    if (item.acceptedQtyMilli + item.damagedRejectedQtyMilli !== item.receivedQtyMilli) {
      throw new Error(
        `GRN line ${item.lineIndex}: accepted + damaged/rejected must equal received quantity.`,
      );
    }
    if (item.mfgDate && item.expiryDate && item.expiryDate < item.mfgDate) {
      throw new Error(`GRN line ${item.lineIndex}: expiryDate cannot precede mfgDate.`);
    }
    if (item.excessQtyMilli > 0 && (!item.allowExcessOverride || !item.excessOverrideReason)) {
      throw new Error(
        `GRN line ${item.lineIndex}: excess quantity requires explicit override and reason.`,
      );
    }
  }
});

// Finalized GRNs are permanent physical-receipt snapshots and cannot be mutated or deleted.
goodsReceiptSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('Finalized GoodsReceipt records are immutable and cannot be modified.');
  }
});
const blockGrnMutation = function () {
  throw new Error('Finalized GoodsReceipt records are immutable and cannot be modified/deleted.');
};
goodsReceiptSchema.pre('updateOne', blockGrnMutation);
goodsReceiptSchema.pre('updateMany', blockGrnMutation);
goodsReceiptSchema.pre('findOneAndUpdate', blockGrnMutation);
goodsReceiptSchema.pre('replaceOne', blockGrnMutation);
goodsReceiptSchema.pre('findOneAndReplace', blockGrnMutation);
goodsReceiptSchema.pre('deleteOne', blockGrnMutation);
goodsReceiptSchema.pre('deleteMany', blockGrnMutation);
goodsReceiptSchema.pre('findOneAndDelete', blockGrnMutation);
goodsReceiptSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'Finalized GoodsReceipt',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type GoodsReceiptDocument = InferSchemaType<typeof goodsReceiptSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const GoodsReceiptModel =
  (mongoose.models.GoodsReceipt as mongoose.Model<GoodsReceiptDocument> | undefined) ??
  mongoose.model<GoodsReceiptDocument>('GoodsReceipt', goodsReceiptSchema, 'goodsReceipts');
