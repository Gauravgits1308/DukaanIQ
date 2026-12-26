import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const unitSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    code: { type: String, required: true, trim: true, maxlength: 12 },
    name: { type: String, required: true, trim: true, maxlength: 50 },
    allowFractional: { type: Boolean, default: false, required: true },
    baseUnitCode: { type: String, trim: true, default: null },
    conversionFactor: { type: Number, default: null },
    isSystemDefault: { type: Boolean, default: false, required: true },
    isArchived: { type: Boolean, default: false, required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

unitSchema.index({ shopId: 1, code: 1 }, { unique: true });

export type UnitDocument = InferSchemaType<typeof unitSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const UnitModel =
  (mongoose.models.Unit as mongoose.Model<UnitDocument> | undefined) ??
  mongoose.model<UnitDocument>('Unit', unitSchema, 'units');
