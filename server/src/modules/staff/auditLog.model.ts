import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { AUDIT_ACTIONS } from '@dukaaniq/contracts';
import { findBulkWriteViolation } from '../purchases/immutability.js';

const SENSITIVE_KEY_PATTERN =
  /password|token|secret|hash|cookie|otp|authorization|credential|apikey|api_key/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

export function findSensitiveAuditMetadataKey(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findSensitiveAuditMetadataKey(item);
      if (hit) return hit;
    }
    return null;
  }
  if (!isPlainObject(value)) return null;
  for (const [key, nested] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      return key;
    }
    const hit = findSensitiveAuditMetadataKey(nested);
    if (hit) return hit;
  }
  return null;
}

const auditLogSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
    },
    targetType: {
      type: String,
      enum: ['SHOP_MEMBERSHIP', 'STAFF_INVITATION', 'SHOP'],
      required: true,
    },
    targetId: { type: Schema.Types.ObjectId, required: true },
    metadata: {
      type: Schema.Types.Mixed,
      default: () => ({}),
      validate: {
        validator: (value: unknown) => {
          if (!isPlainObject(value)) return false;
          return findSensitiveAuditMetadataKey(value) === null;
        },
        message: 'AuditLog metadata must be a plain object without sensitive keys.',
      },
    },
    requestId: { type: String, trim: true, default: null, maxlength: 128 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

// Shop-scoped chronological listing, entity history, and actor lookup (NO TTL deletion).
auditLogSchema.index({ shopId: 1, createdAt: -1 });
auditLogSchema.index({ shopId: 1, targetType: 1, targetId: 1, createdAt: -1 });
auditLogSchema.index({ shopId: 1, actorUserId: 1, createdAt: -1 });

// Application-level append-only immutability protections.
auditLogSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('AuditLog records are append-only and cannot be modified.');
  }
});

const blockAuditMutation = function () {
  throw new Error('AuditLog records are append-only and cannot be modified or deleted.');
};
auditLogSchema.pre('updateOne', blockAuditMutation);
auditLogSchema.pre('updateMany', blockAuditMutation);
auditLogSchema.pre('findOneAndUpdate', blockAuditMutation);
auditLogSchema.pre('replaceOne', blockAuditMutation);
auditLogSchema.pre('findOneAndReplace', blockAuditMutation);
auditLogSchema.pre('deleteOne', blockAuditMutation);
auditLogSchema.pre('deleteMany', blockAuditMutation);
auditLogSchema.pre('findOneAndDelete', blockAuditMutation);
auditLogSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'AuditLog',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type AuditLogDocument = InferSchemaType<typeof auditLogSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const AuditLogModel =
  (mongoose.models.AuditLog as mongoose.Model<AuditLogDocument> | undefined) ??
  mongoose.model<AuditLogDocument>('AuditLog', auditLogSchema, 'auditLogs');
