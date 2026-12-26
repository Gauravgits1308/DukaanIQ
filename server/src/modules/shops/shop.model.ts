import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const shopSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    shopType: {
      type: String,
      enum: [
        'KIRANA_GENERAL',
        'GROCERY_SUPERMARKET',
        'MEDICAL_PHARMACY',
        'DAIRY_BAKERY',
        'FRUIT_VEGETABLE',
        'OTHER_RETAIL',
      ],
      required: true,
    },
    businessCategory: {
      type: String,
      enum: [
        'GROCERIES_STAPLES',
        'FMCG_PACKAGED',
        'DAIRY_BEVERAGES',
        'PERSONAL_HOME_CARE',
        'MIXED_GENERAL',
      ],
      required: true,
    },
    contactPhone: { type: String, required: true, trim: true },
    contactEmail: { type: String, trim: true, lowercase: true, default: null },
    address: { type: String, required: true, trim: true, maxlength: 250 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    pincode: { type: String, required: true, trim: true, match: /^[1-9]\d{5}$/ },
    gstin: { type: String, trim: true, uppercase: true, default: null },
    billingPreference: {
      type: String,
      enum: ['THERMAL_WHATSAPP', 'A4_GST', 'QUICK_CASH_UPI'],
      default: 'THERMAL_WHATSAPP',
      required: true,
    },
    taxConfig: {
      type: String,
      enum: ['NON_GST', 'GST_REGULAR', 'GST_COMPOSITION'],
      default: 'NON_GST',
      required: true,
    },
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    openingHours: { type: String, trim: true, default: '07:00 AM - 10:00 PM', required: true },
    weeklySchedule: { type: String, trim: true, default: 'Open all 7 days', required: true },
    onboardingStatus: {
      type: String,
      enum: ['INCOMPLETE', 'COMPLETED'],
      default: 'COMPLETED',
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

shopSchema.index({ slug: 1 }, { unique: true });
shopSchema.index({ ownerUserId: 1 });

export type ShopDocument = InferSchemaType<typeof shopSchema> & { _id: mongoose.Types.ObjectId };

export const ShopModel =
  (mongoose.models.Shop as mongoose.Model<ShopDocument> | undefined) ??
  mongoose.model<ShopDocument>('Shop', shopSchema);
