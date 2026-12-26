import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const authSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true },
    tokenFamilyId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedBySessionId: { type: Schema.Types.ObjectId, ref: 'AuthSession', default: null },
    rememberMe: { type: Boolean, default: false, required: true },
    userAgent: { type: String, default: null, maxlength: 512 },
    ipAddress: { type: String, default: null, maxlength: 64 },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

authSessionSchema.index({ tokenHash: 1 }, { unique: true });
authSessionSchema.index({ tokenFamilyId: 1 });
authSessionSchema.index({ userId: 1, revokedAt: 1 });
authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type AuthSessionDocument = InferSchemaType<typeof authSessionSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const AuthSessionModel =
  (mongoose.models.AuthSession as mongoose.Model<AuthSessionDocument> | undefined) ??
  mongoose.model<AuthSessionDocument>('AuthSession', authSessionSchema, 'authSessions');
