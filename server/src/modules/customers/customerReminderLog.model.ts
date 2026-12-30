import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { findBulkWriteViolation } from '../purchases/immutability.js';

const reminderReceivableSnapshotSchema = new Schema(
  {
    receivableId: { type: Schema.Types.ObjectId, ref: 'CustomerReceivable', required: true },
    receivableNumber: { type: String, required: true, trim: true, maxlength: 40 },
    dueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    outstandingMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'outstandingMinor must be a positive integer in paise.',
      },
    },
  },
  { _id: false },
);

// Honest append-only manual reminder event log — never represents automated or verified WhatsApp delivery.
// Both DRAFT_GENERATED and MANUALLY_MARKED_SENT events are stored as immutable rows so history is never mutated.
const customerReminderLogSchema = new Schema(
  {
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    channel: {
      type: String,
      enum: ['WHATSAPP_DRAFT_OPENED', 'MANUAL_CALL', 'PRINTED_STATEMENT'],
      required: true,
    },
    eventType: {
      type: String,
      enum: ['DRAFT_GENERATED', 'MANUALLY_MARKED_SENT'],
      default: 'DRAFT_GENERATED',
      required: true,
    },
    status: {
      type: String,
      enum: ['DRAFT_GENERATED', 'MANUALLY_MARKED_SENT'],
      default: 'DRAFT_GENERATED',
      required: true,
    },
    // Always false: DukaanIQ does not integrate with WhatsApp Business API or verify delivery.
    deliveryVerified: {
      type: Boolean,
      default: false,
      required: true,
      validate: {
        validator: (val: boolean) => val === false,
        message: 'deliveryVerified must always be false for manual reminder records.',
      },
    },
    sourceDraftId: {
      type: Schema.Types.ObjectId,
      ref: 'CustomerReminderLog',
      default: null,
    },
    category: {
      type: String,
      enum: ['OVERDUE_PAYMENT', 'UPCOMING_DUE', null],
      default: null,
    },
    language: {
      type: String,
      enum: ['en', 'hi', null],
      default: null,
    },
    asOfDate: {
      type: String,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val),
        message: 'asOfDate must use YYYY-MM-DD format.',
      },
    },
    earliestDueDate: {
      type: String,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val),
        message: 'earliestDueDate must use YYYY-MM-DD format.',
      },
    },
    maxDaysPastDue: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'maxDaysPastDue must be a non-negative integer.',
      },
    },
    messageSnapshot: { type: String, trim: true, default: null, maxlength: 1000 },
    destinationPhone: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: (val: string | null) => val === null || /^91[6-9]\d{9}$/.test(val),
        message: 'destinationPhone must be null or a normalized 12-digit Indian WhatsApp number.',
      },
    },
    whatsappDraftUrl: { type: String, trim: true, default: null, maxlength: 2000 },
    amountDueSnapshotMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: 'amountDueSnapshotMinor must be a non-negative integer in paise.',
      },
    },
    unallocatedAdvanceSnapshotMinor: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
      validate: {
        validator: Number.isSafeInteger,
        message: 'unallocatedAdvanceSnapshotMinor must be a non-negative integer in paise.',
      },
    },
    receivables: { type: [reminderReceivableSnapshotSchema], default: [] },
    idempotencyKey: {
      type: String,
      trim: true,
      default: null,
      maxlength: 128,
      validate: {
        validator: (val: string | null) => val === null || val.length > 0,
        message: 'idempotencyKey must be null or a non-empty string.',
      },
    },
    requestHash: {
      type: String,
      trim: true,
      default: null,
      maxlength: 128,
      validate: {
        validator: (val: string | null) => val === null || val.length > 0,
        message: 'requestHash must be null or a non-empty string.',
      },
    },
    notes: { type: String, trim: true, default: null, maxlength: 300 },
    loggedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    loggedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

customerReminderLogSchema.index({ shopId: 1, customerId: 1, loggedAt: -1 });
customerReminderLogSchema.index(
  { shopId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);
customerReminderLogSchema.index(
  { shopId: 1, sourceDraftId: 1 },
  {
    unique: true,
    partialFilterExpression: { sourceDraftId: { $type: 'objectId' } },
  },
);

customerReminderLogSchema.pre('validate', function () {
  if (this.status !== this.eventType) {
    throw new Error('CustomerReminderLog status must match eventType.');
  }
  if (this.eventType === 'DRAFT_GENERATED' && this.sourceDraftId !== null) {
    throw new Error('DRAFT_GENERATED reminder logs cannot reference a sourceDraftId.');
  }
  if (this.eventType === 'MANUALLY_MARKED_SENT') {
    if (!this.sourceDraftId) {
      throw new Error('MANUALLY_MARKED_SENT reminder logs require a sourceDraftId.');
    }
    if (!this.notes || this.notes.trim().length < 3) {
      throw new Error('MANUALLY_MARKED_SENT reminder logs require a mandatory audit note.');
    }
  }
});

customerReminderLogSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('CustomerReminderLog records are append-only and cannot be modified.');
  }
});

const blockReminderMutation = function () {
  throw new Error('CustomerReminderLog records are append-only and cannot be modified or deleted.');
};
customerReminderLogSchema.pre('updateOne', blockReminderMutation);
customerReminderLogSchema.pre('updateMany', blockReminderMutation);
customerReminderLogSchema.pre('findOneAndUpdate', blockReminderMutation);
customerReminderLogSchema.pre('replaceOne', blockReminderMutation);
customerReminderLogSchema.pre('findOneAndReplace', blockReminderMutation);
customerReminderLogSchema.pre('deleteOne', blockReminderMutation);
customerReminderLogSchema.pre('deleteMany', blockReminderMutation);
customerReminderLogSchema.pre('findOneAndDelete', blockReminderMutation);
customerReminderLogSchema.pre('bulkWrite', function (ops) {
  const err = findBulkWriteViolation(ops, {
    entityLabel: 'CustomerReminderLog',
    blockAllMutations: true,
  });
  if (err) throw new Error(err);
});

export type CustomerReminderLogDocument = InferSchemaType<typeof customerReminderLogSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerReminderLogModel =
  (mongoose.models.CustomerReminderLog as
    mongoose.Model<CustomerReminderLogDocument> | undefined) ??
  mongoose.model<CustomerReminderLogDocument>(
    'CustomerReminderLog',
    customerReminderLogSchema,
    'customerReminderLogs',
  );
