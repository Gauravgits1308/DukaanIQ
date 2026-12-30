import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const staffInvitationSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    // Strictly forbids SHOP_OWNER from ever being assigned via invitation.
    role: {
      type: String,
      enum: ['MANAGER', 'CASHIER'],
      required: true,
    },
    // Deterministic SHA-256 hex digest only; raw invitation tokens are never stored.
    tokenHash: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: /^[a-f0-9]{64}$/,
      select: false,
    },
    status: {
      type: String,
      enum: ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'],
      default: 'PENDING',
      required: true,
    },
    expiresAt: { type: Date, required: true },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    acceptedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    acceptedAt: { type: Date, default: null },
    revokedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    revokedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        delete ret.tokenHash;
        return ret;
      },
    },
  },
);

// Fast deterministic token-hash lookup and collision prevention.
staffInvitationSchema.index({ tokenHash: 1 }, { unique: true });

// Prevent duplicate pending invites per shop + normalized email while allowing
// re-invitation after an earlier invitation is accepted, revoked, or expired.
staffInvitationSchema.index(
  { shopId: 1, email: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'PENDING' },
  },
);

// Shop-scoped listing and expiry queries (NO TTL deletion; history is retained).
staffInvitationSchema.index({ shopId: 1, status: 1, expiresAt: 1 });

staffInvitationSchema.pre('validate', function () {
  if (this.status === 'PENDING' && (this.acceptedAt !== null || this.revokedAt !== null)) {
    throw new Error('PENDING invitations cannot have acceptedAt or revokedAt timestamps.');
  }
  if (this.status === 'ACCEPTED' && (!this.acceptedBy || !this.acceptedAt)) {
    throw new Error('ACCEPTED invitations require acceptedBy and acceptedAt.');
  }
  if (this.status === 'REVOKED' && (!this.revokedBy || !this.revokedAt)) {
    throw new Error('REVOKED invitations require revokedBy and revokedAt.');
  }
});

// Preserve invitation history for auditability; revoke/expire instead of deleting.
const blockInvitationDelete = function () {
  throw new Error('StaffInvitation records cannot be deleted; retain for audit history.');
};
staffInvitationSchema.pre('deleteOne', blockInvitationDelete);
staffInvitationSchema.pre('deleteMany', blockInvitationDelete);
staffInvitationSchema.pre('findOneAndDelete', blockInvitationDelete);

export function isStaffInvitationCurrentlyValid(
  invitation: { status: string; expiresAt: Date },
  now: Date = new Date(),
): boolean {
  return invitation.status === 'PENDING' && invitation.expiresAt.getTime() > now.getTime();
}

export type StaffInvitationDocument = InferSchemaType<typeof staffInvitationSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const StaffInvitationModel =
  (mongoose.models.StaffInvitation as mongoose.Model<StaffInvitationDocument> | undefined) ??
  mongoose.model<StaffInvitationDocument>(
    'StaffInvitation',
    staffInvitationSchema,
    'staffInvitations',
  );
