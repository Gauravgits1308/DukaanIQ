import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const productVariantSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    barcode: { type: String, trim: true, default: null, maxlength: 48 },
    mrpMinor: { type: Number, required: true, min: 0 },
    sellingPriceMinor: { type: Number, required: true, min: 0 },
    purchasePriceMinor: { type: Number, required: true, min: 0 },
  },
  { _id: true },
);

const productSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    brand: { type: String, trim: true, default: null, maxlength: 80 },
    description: { type: String, trim: true, default: null, maxlength: 500 },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    barcode: { type: String, trim: true, default: null, maxlength: 48 },
    hsnCode: {
      type: String,
      trim: true,
      default: null,
      match: /^\d{4}(\d{2})?(\d{2})?$/,
    },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    subcategory: { type: String, trim: true, default: null, maxlength: 60 },
    unitId: { type: Schema.Types.ObjectId, ref: 'Unit', required: true },
    mrpMinor: { type: Number, required: true, min: 0 },
    sellingPriceMinor: { type: Number, required: true, min: 0 },
    purchasePriceMinor: { type: Number, required: true, min: 0 },
    gstPercent: { type: Number, enum: [0, 5, 12, 18, 28], default: 0, required: true },
    taxInclusive: { type: Boolean, default: true, required: true },
    minStockThresholdMilli: { type: Number, default: 0, min: 0, required: true },
    reorderQuantityMilli: { type: Number, default: 0, min: 0, required: true },
    shelfLocation: { type: String, trim: true, default: null, maxlength: 60 },
    imageUrl: { type: String, trim: true, default: null, maxlength: 500 },
    variants: { type: [productVariantSchema], default: [] },
    isActive: { type: Boolean, default: true, required: true },
    isArchived: { type: Boolean, default: false, required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

productSchema.index({ shopId: 1, sku: 1 }, { unique: true });
productSchema.index(
  { shopId: 1, barcode: 1 },
  {
    unique: true,
    partialFilterExpression: { barcode: { $type: 'string' } },
  },
);
productSchema.index({ shopId: 1, isArchived: 1, isActive: 1, name: 1 });
productSchema.index({ shopId: 1, categoryId: 1, isArchived: 1 });

export type ProductVariantSubdoc = {
  _id: mongoose.Types.ObjectId;
  name: string;
  sku: string;
  barcode?: string | null;
  mrpMinor: number;
  sellingPriceMinor: number;
  purchasePriceMinor: number;
};

export type ProductDocument = Omit<InferSchemaType<typeof productSchema>, 'variants'> & {
  _id: mongoose.Types.ObjectId;
  variants: ProductVariantSubdoc[];
};

export const ProductModel =
  (mongoose.models.Product as mongoose.Model<ProductDocument> | undefined) ??
  mongoose.model<ProductDocument>('Product', productSchema, 'products');
