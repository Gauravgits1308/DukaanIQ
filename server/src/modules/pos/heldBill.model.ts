import mongoose, { Schema, type InferSchemaType } from 'mongoose';

export const DEFAULT_HELD_BILL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const discountSchema = new Schema(
  {
    type: { type: String, enum: ['FLAT', 'PERCENT'], required: true },
    amountMinor: { type: Number, min: 0, default: null },
    basisPoints: { type: Number, min: 0, max: 10000, default: null },
  },
  { _id: false },
);

const heldBillLineSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    nameSnapshot: { type: String, required: true, trim: true, maxlength: 140 },
    skuSnapshot: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    unitPriceSnapshotMinor: { type: Number, required: true, min: 0 },
    qtyMilli: { type: Number, required: true, min: 1 },
    lineDiscount: { type: discountSchema, default: null },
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

const heldBillSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    label: { type: String, trim: true, default: null, maxlength: 80 },
    customerSnapshot: {
      type: customerSnapshotSchema,
      required: true,
      default: () => ({ name: 'Walk-in Customer' }),
    },
    items: {
      type: [heldBillLineSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => arr.length >= 1 && arr.length <= 100,
        message: 'A held bill must contain between 1 and 100 items.',
      },
    },
    billDiscount: { type: discountSchema, default: null },
    gstMode: { type: String, enum: ['INCLUSIVE', 'EXCLUSIVE'], default: null },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    status: {
      type: String,
      enum: ['ACTIVE', 'RESUMED', 'CANCELLED'],
      default: 'ACTIVE',
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + DEFAULT_HELD_BILL_TTL_MS),
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

heldBillSchema.index({ shopId: 1, status: 1, createdAt: -1 });
heldBillSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type HeldBillDocument = InferSchemaType<typeof heldBillSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const HeldBillModel =
  (mongoose.models.HeldBill as mongoose.Model<HeldBillDocument> | undefined) ??
  mongoose.model<HeldBillDocument>('HeldBill', heldBillSchema, 'heldBills');
