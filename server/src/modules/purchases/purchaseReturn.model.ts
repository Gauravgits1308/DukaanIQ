import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation, findImmutableFieldViolation } from './immutability.js';

const purchaseReturnLineSchema = new Schema(
  {
    grnLineIndex: { type: Number, required: true, min: 0 },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    productName: { type: String, required: true, trim: true, maxlength: 140 },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    unitCode: { type: String, required: true, trim: true, maxlength: 12 },
    hsnCode: { type: String, trim: true, default: null, match: /^\d{4}(\d{2})?(\d{2})?$/ },
    stockAction: { type: String, enum: ['RESTOCK_DEDUCT', 'REJECTED_AT_DOCK'], required: true },
    returnQtyMilli: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'returnQtyMilli must be an integer.',
      },
    },
    unitCostMinor: { type: Number, required: true, min: 0 },
    gstPercent: { type: Number, enum: [0, 5, 12, 18, 28], required: true, default: 0 },
    taxInclusive: { type: Boolean, required: true, default: false },
    taxableMinor: { type: Number, required: true, min: 0 },
    cgstMinor: { type: Number, required: true, min: 0, default: 0 },
    sgstMinor: { type: Number, required: true, min: 0, default: 0 },
    igstMinor: { type: Number, required: true, min: 0, default: 0 },
    taxMinor: { type: Number, required: true, min: 0, default: 0 },
    lineTotalMinor: { type: Number, required: true, min: 0 },
    stockMovementId: { type: Schema.Types.ObjectId, ref: 'StockMovement', default: null },
  },
  { _id: false },
);

const IMMUTABLE_RETURN_FIELDS = [
  'shopId',
  'returnNumber',
  'financialYear',
  'supplierId',
  'poId',
  'grnId',
  'invoiceId',
  'returnDate',
  'reason',
  'settlementType',
  'items',
  'subtotalMinor',
  'totalTaxableMinor',
  'totalCgstMinor',
  'totalSgstMinor',
  'totalIgstMinor',
  'totalTaxMinor',
  'roundOffMinor',
  'grandTotalMinor',
] as const;

const purchaseReturnSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    returnNumber: { type: String, required: true, trim: true, maxlength: 40 },
    financialYear: { type: String, required: true, match: /^\d{4}$/ },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    poId: { type: Schema.Types.ObjectId, ref: 'PurchaseOrder', default: null },
    grnId: { type: Schema.Types.ObjectId, ref: 'GoodsReceipt', required: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'PurchaseInvoice', default: null },
    returnDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    reason: {
      type: String,
      enum: [
        'DAMAGED',
        'EXPIRED',
        'INCORRECT_PRODUCT',
        'EXCESS_QUANTITY',
        'QUALITY_ISSUE',
        'OTHER',
      ],
      required: true,
    },
    settlementType: {
      type: String,
      enum: ['ADJUST_PAYABLE', 'SUPPLIER_REFUND'],
      default: 'ADJUST_PAYABLE',
      required: true,
    },
    // External credit note issued by the supplier (optional; attachable later).
    supplierCreditNoteNo: { type: String, trim: true, default: null, maxlength: 64 },
    supplierCreditNoteDate: {
      type: String,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val),
        message: 'supplierCreditNoteDate must use YYYY-MM-DD format.',
      },
    },
    items: {
      type: [purchaseReturnLineSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1 && arr.length <= 200,
        message: 'Purchase return must contain between 1 and 200 line items.',
      },
    },
    subtotalMinor: { type: Number, required: true, min: 0 },
    totalTaxableMinor: { type: Number, required: true, min: 0 },
    totalCgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalSgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalIgstMinor: { type: Number, required: true, min: 0, default: 0 },
    totalTaxMinor: { type: Number, required: true, min: 0, default: 0 },
    roundOffMinor: { type: Number, required: true, min: -49, max: 50, default: 0 },
    grandTotalMinor: { type: Number, required: true, min: 0 },
    ledgerEntryId: { type: Schema.Types.ObjectId, ref: 'SupplierLedgerEntry', default: null },
    notes: { type: String, trim: true, default: null, maxlength: 500 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
    requestHash: { type: String, required: true, trim: true, maxlength: 128 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

purchaseReturnSchema.index({ shopId: 1, returnNumber: 1 }, { unique: true });
purchaseReturnSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
purchaseReturnSchema.index({ shopId: 1, grnId: 1, createdAt: -1 });
purchaseReturnSchema.index({ shopId: 1, supplierId: 1, returnDate: -1 });

purchaseReturnSchema.pre('validate', function () {
  for (const item of this.items) {
    if (item.stockAction === 'REJECTED_AT_DOCK' && item.stockMovementId !== null) {
      throw new Error('REJECTED_AT_DOCK return items must not reference a stockMovementId.');
    }
  }
  if (!this.isNew) {
    for (const field of IMMUTABLE_RETURN_FIELDS) {
      if (this.isModified(field)) {
        throw new Error(`Purchase return field "${field}" is immutable after creation.`);
      }
    }
  }
});

const blockImmutableReturnUpdate = function (this: mongoose.Query<unknown, unknown>) {
  const violation = findImmutableFieldViolation(this.getUpdate(), IMMUTABLE_RETURN_FIELDS);
  if (violation) {
    throw new Error(`Purchase return field "${violation}" is immutable after creation.`);
  }
};
const blockReturnReplace = function () {
  throw new Error('Purchase return records cannot be replaced.');
};
purchaseReturnSchema.pre('updateOne', blockImmutableReturnUpdate);
purchaseReturnSchema.pre('updateMany', blockImmutableReturnUpdate);
purchaseReturnSchema.pre('findOneAndUpdate', blockImmutableReturnUpdate);
purchaseReturnSchema.pre('replaceOne', blockReturnReplace);
purchaseReturnSchema.pre('findOneAndReplace', blockReturnReplace);
purchaseReturnSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'Purchase return',
    immutableFields: IMMUTABLE_RETURN_FIELDS,
    blockDeletes: true,
  });
  if (err) throw new Error(err);
});

const blockReturnDeletion = function () {
  throw new Error('Purchase return records cannot be deleted.');
};
purchaseReturnSchema.pre('deleteOne', blockReturnDeletion);
purchaseReturnSchema.pre('deleteMany', blockReturnDeletion);
purchaseReturnSchema.pre('findOneAndDelete', blockReturnDeletion);

export type PurchaseReturnDocument = InferSchemaType<typeof purchaseReturnSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const PurchaseReturnModel =
  (mongoose.models.PurchaseReturn as mongoose.Model<PurchaseReturnDocument> | undefined) ??
  mongoose.model<PurchaseReturnDocument>('PurchaseReturn', purchaseReturnSchema, 'purchaseReturns');
