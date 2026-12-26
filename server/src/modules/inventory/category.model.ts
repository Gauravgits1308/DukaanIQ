import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const categorySchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    subcategories: { type: [String], default: [] },
    description: { type: String, trim: true, default: '', maxlength: 250 },
    isArchived: { type: Boolean, default: false, required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

categorySchema.index(
  { shopId: 1, name: 1 },
  { unique: true, collation: { locale: 'en', strength: 2 } },
);
categorySchema.index({ shopId: 1, isArchived: 1, name: 1 });

export type CategoryDocument = InferSchemaType<typeof categorySchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CategoryModel =
  (mongoose.models.Category as mongoose.Model<CategoryDocument> | undefined) ??
  mongoose.model<CategoryDocument>('Category', categorySchema, 'categories');
