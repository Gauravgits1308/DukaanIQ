import mongoose from 'mongoose';
import type {
  CreateCustomerReminderDraftRequest,
  CustomerReminderCategory,
  CustomerReminderDraftResponse,
  CustomerReminderHistoryItemDto,
  CustomerReminderLanguage,
  EligibleReminderCustomerDto,
  EligibleRemindersResponse,
  MarkCustomerReminderSentRequest,
  MarkCustomerReminderSentResponse,
  PaginatedCustomerRemindersResponse,
  ReminderReceivableSnapshotDto,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { runInStrictTransaction } from '../inventory/inventory.service.js';
import { hashRequestPayload, isDuplicateKeyError } from '../purchases/purchases.helpers.js';
import { ShopModel } from '../shops/shop.model.js';
import { CustomerModel } from './customer.model.js';
import { CustomerPaymentModel } from './customerPayment.model.js';
import { CustomerReceivableModel } from './customerReceivable.model.js';
import {
  CustomerReminderLogModel,
  type CustomerReminderLogDocument,
} from './customerReminderLog.model.js';
import {
  daysBetweenIsoDates,
  resolveAsOfDate,
  shiftIsoDateOnlyUtc,
} from './customers-aging.service.js';
import { formatIsoDateToIndian, formatPaiseAsDecimalInr } from './customers-ledger.service.js';
import { loadUserNamesMap } from './customers-payments.service.js';

const DEFAULT_UPCOMING_WINDOW_DAYS = 3;
const MAX_UPCOMING_WINDOW_DAYS = 30;
const MAX_MESSAGE_LENGTH = 1000;
const NORMALIZED_IN_WA_PHONE_REGEX = /^91[6-9]\d{9}$/;
// Permissive DB pre-filter matching plausible Indian mobile formats; JS normalizer is authoritative.
const PLAUSIBLE_IN_PHONE_DB_REGEX = /^\s*(?:\+?91|0091|0)?[\s()-]*[6-9](?:[\s()-]*\d){9}\s*$/;

const ALLOWED_CATEGORIES = new Set<string>(['OVERDUE_PAYMENT', 'UPCOMING_DUE']);

function assertObjectId(id: string, label: string): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`${label} not found in this shop.`, 404, 'NOT_FOUND');
  }
  return new mongoose.Types.ObjectId(id);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toSafeBigInt(value: unknown, label: string): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new AppError(`${label} exceeds safe integer precision.`, 500, 'INTERNAL_SERVER_ERROR');
    }
    return BigInt(value);
  }
  return BigInt(String(value));
}

function toSafeNumber(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new AppError(`${label} exceeds safe integer range.`, 500, 'INTERNAL_SERVER_ERROR');
  }
  return Number(value);
}

function resolveCategory(input?: string): CustomerReminderCategory {
  if (input === undefined || input === '') return 'OVERDUE_PAYMENT';
  if (!ALLOWED_CATEGORIES.has(input)) {
    throw new AppError(
      `Invalid reminder category "${input}". Use OVERDUE_PAYMENT or UPCOMING_DUE.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  return input as CustomerReminderCategory;
}

function resolveUpcomingWindowDays(input?: number): number {
  if (input === undefined || !Number.isFinite(input)) return DEFAULT_UPCOMING_WINDOW_DAYS;
  const n = Math.floor(input);
  if (n < 0 || n > MAX_UPCOMING_WINDOW_DAYS) {
    throw new AppError(
      `upcomingWindowDays must be an integer between 0 and ${MAX_UPCOMING_WINDOW_DAYS}.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  return n;
}

/**
 * Normalizes an Indian mobile number to WhatsApp's E.164 digit-only format (`91XXXXXXXXXX`).
 * Returns `null` when missing, malformed, or not a valid 10-digit Indian mobile number starting 6–9.
 * Never invents, pads, or guesses digits.
 */
export function normalizeIndianWhatsAppPhone(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Reject unexpected characters such as letters or symbols before stripping visual separators.
  if (!/^\+?[\d\s()-]+$/.test(trimmed)) return null;

  let digits = trimmed.replace(/[\s()-]/g, '');
  if (digits.startsWith('+')) {
    digits = digits.slice(1);
    if (!digits.startsWith('91') || digits.length !== 12) return null;
    digits = digits.slice(2);
  } else if (digits.startsWith('0091') && digits.length === 14) {
    digits = digits.slice(4);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `91${digits}`;
}

/**
 * Formats integer paise into Indian-grouped INR string (e.g. 12345678 -> "₹1,23,456.78")
 * using exact BigInt arithmetic with zero floating-point conversion.
 */
export function formatInrGroupedFromPaise(paise: number): string {
  const decimal = formatPaiseAsDecimalInr(paise); // e.g. "123456.78" or "-50.00"
  const isNegative = decimal.startsWith('-');
  const unsigned = isNegative ? decimal.slice(1) : decimal;
  const [intPart = '0', fracPart = '00'] = unsigned.split('.');

  let grouped = intPart;
  if (intPart.length > 3) {
    const lastThree = intPart.slice(-3);
    const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${rest},${lastThree}`;
  }
  return `${isNegative ? '-' : ''}₹${grouped}.${fracPart}`;
}

function sanitizeDisplayText(raw: string): string {
  // Collapse whitespace/control chars cleanly without mutating legitimate Devanagari/Latin text.
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      out += ' ';
    } else {
      out += raw[i];
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function truncateSafely(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  let cut = text.slice(0, maxLength - 1);
  // Avoid splitting a UTF-16 surrogate pair at the boundary.
  const lastCode = cut.charCodeAt(cut.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}…`;
}

export interface WhatsAppMessageInput {
  shopName: string;
  customerName: string;
  amountMinor: number;
  earliestDueDate: string;
  maxDaysPastDue: number;
  category: CustomerReminderCategory;
  language: CustomerReminderLanguage;
}

/**
 * Generates a polite, professional payment-reminder draft in English or Hindi.
 * Never includes internal ObjectIds, threats, payment links, or misleading delivery claims.
 */
export function buildWhatsAppReminderMessage(input: WhatsAppMessageInput): string {
  const shop = sanitizeDisplayText(input.shopName) || 'DukaanIQ Store';
  const customer = sanitizeDisplayText(input.customerName) || 'Customer';
  const amount = formatInrGroupedFromPaise(input.amountMinor);
  const displayDueDate = formatIsoDateToIndian(input.earliestDueDate);

  let text: string;
  if (input.language === 'hi') {
    if (input.category === 'OVERDUE_PAYMENT') {
      text = `नमस्ते ${customer}, ${shop} की ओर से विनम्र स्मरण: आपका ${amount} बकाया है (देय तिथि ${displayDueDate}, ${input.maxDaysPastDue} दिन लंबित)। कृपया अपनी सुविधा अनुसार भुगतान करें। धन्यवाद।`;
    } else {
      text = `नमस्ते ${customer}, ${shop} की ओर से विनम्र स्मरण: आपका ${amount} दिनांक ${displayDueDate} को देय है। कृपया समय पर भुगतान करें। धन्यवाद।`;
    }
  } else if (input.category === 'OVERDUE_PAYMENT') {
    const dayLabel = input.maxDaysPastDue === 1 ? 'day' : 'days';
    text = `Namaste ${customer}, this is a polite reminder from ${shop} regarding your pending balance of ${amount} (due on ${displayDueDate}, ${input.maxDaysPastDue} ${dayLabel} past due). Kindly arrange payment at your convenience. Thank you.`;
  } else {
    text = `Namaste ${customer}, this is a polite reminder from ${shop} that ${amount} is due on ${displayDueDate}. Kindly arrange payment by the due date. Thank you.`;
  }

  return truncateSafely(text, MAX_MESSAGE_LENGTH);
}

/**
 * Builds a properly percent-encoded `https://wa.me/<number>?text=...` draft URL.
 * Rejects any phone number that is not a verified normalized Indian WhatsApp number.
 */
export function buildWhatsAppDraftUrl(
  normalizedDestinationPhone: string,
  messageText: string,
): string {
  if (!NORMALIZED_IN_WA_PHONE_REGEX.test(normalizedDestinationPhone)) {
    throw new AppError(
      'Cannot generate WhatsApp draft URL for an invalid or missing phone number.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return `https://wa.me/${normalizedDestinationPhone}?text=${encodeURIComponent(messageText)}`;
}

function buildEligibilityExplanation(
  category: CustomerReminderCategory,
  receivablesCount: number,
  earliestDueDate: string,
  maxDaysPastDue: number,
): string {
  const billWord = receivablesCount === 1 ? 'receivable' : 'receivables';
  if (category === 'OVERDUE_PAYMENT') {
    const dayWord = maxDaysPastDue === 1 ? 'day' : 'days';
    return `${receivablesCount} overdue ${billWord} (oldest due ${formatIsoDateToIndian(earliestDueDate)}, ${maxDaysPastDue} ${dayWord} past due).`;
  }
  return `${receivablesCount} upcoming ${billWord} due on or after ${formatIsoDateToIndian(earliestDueDate)}.`;
}

function buildCategoryDueDateFilter(
  category: CustomerReminderCategory,
  asOfDate: string,
  upcomingWindowDays: number,
): Record<string, string> {
  if (category === 'OVERDUE_PAYMENT') {
    return { $lt: asOfDate };
  }
  const upperCutoff = shiftIsoDateOnlyUtc(asOfDate, upcomingWindowDays);
  return { $gte: asOfDate, $lte: upperCutoff };
}

async function fetchCustomerAdvancesMap(
  shopObjId: mongoose.Types.ObjectId,
  customerIds: mongoose.Types.ObjectId[],
): Promise<Map<string, number>> {
  if (customerIds.length === 0) return new Map();
  const rows = await CustomerPaymentModel.aggregate<{
    _id: mongoose.Types.ObjectId;
    unallocatedAdvanceMinor: unknown;
  }>([
    {
      $match: {
        shopId: shopObjId,
        customerId: { $in: customerIds },
        status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
        unallocatedAdvanceMinor: { $gt: 0 },
      },
    },
    {
      $group: {
        _id: '$customerId',
        unallocatedAdvanceMinor: { $sum: { $toLong: '$unallocatedAdvanceMinor' } },
      },
    },
  ]);
  return new Map(
    rows.map((r) => [
      r._id.toString(),
      toSafeNumber(
        toSafeBigInt(r.unallocatedAdvanceMinor, 'unallocatedAdvanceMinor'),
        'unallocatedAdvanceMinor',
      ),
    ]),
  );
}

async function fetchLiveCustomerPosition(
  shopObjId: mongoose.Types.ObjectId,
  customerObjId: mongoose.Types.ObjectId,
): Promise<{ grossOutstandingMinor: number; unallocatedAdvanceMinor: number }> {
  const [recAgg, advMap] = await Promise.all([
    CustomerReceivableModel.aggregate<{ _id: null; total: unknown }>([
      {
        $match: {
          shopId: shopObjId,
          customerId: customerObjId,
          status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
          outstandingMinor: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: { $toLong: '$outstandingMinor' } },
        },
      },
    ]),
    fetchCustomerAdvancesMap(shopObjId, [customerObjId]),
  ]);

  return {
    grossOutstandingMinor: toSafeNumber(
      toSafeBigInt(recAgg[0]?.total, 'grossOutstandingMinor'),
      'grossOutstandingMinor',
    ),
    unallocatedAdvanceMinor: advMap.get(customerObjId.toString()) ?? 0,
  };
}

function toHistoryItemDto(
  doc: CustomerReminderLogDocument,
  userNames: Map<string, string>,
  sentChild?: { loggedAt: Date; loggedBy: mongoose.Types.ObjectId },
): CustomerReminderHistoryItemDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    customerId: doc.customerId.toString(),
    channel: doc.channel,
    eventType: doc.eventType,
    status: doc.status,
    deliveryVerified: false,
    sourceDraftId: doc.sourceDraftId ? doc.sourceDraftId.toString() : null,
    category: doc.category ?? null,
    language: doc.language ?? null,
    asOfDate: doc.asOfDate ?? null,
    earliestDueDate: doc.earliestDueDate ?? null,
    maxDaysPastDue: doc.maxDaysPastDue ?? 0,
    messageSnapshot: doc.messageSnapshot ?? null,
    destinationPhone: doc.destinationPhone ?? null,
    whatsappDraftUrl: doc.whatsappDraftUrl ?? null,
    amountDueSnapshotMinor: doc.amountDueSnapshotMinor,
    unallocatedAdvanceSnapshotMinor: doc.unallocatedAdvanceSnapshotMinor ?? 0,
    receivables: (doc.receivables ?? []).map((r) => ({
      receivableId: r.receivableId.toString(),
      receivableNumber: r.receivableNumber,
      dueDate: r.dueDate,
      outstandingMinor: r.outstandingMinor,
    })),
    notes: doc.notes ?? null,
    loggedByName: userNames.get(doc.loggedBy.toString()) ?? 'Staff',
    loggedAt: doc.loggedAt.toISOString(),
    manuallyMarkedSent: Boolean(sentChild),
    manuallyMarkedSentAt: sentChild ? sentChild.loggedAt.toISOString() : null,
    manuallyMarkedSentByName: sentChild
      ? (userNames.get(sentChild.loggedBy.toString()) ?? 'Staff')
      : null,
  };
}

// --- 1. Reminder Eligibility (Strictly Read-Only) ---

export interface EligibleRemindersQueryOptions {
  category?: string;
  asOfDate?: string;
  upcomingWindowDays?: number;
  search?: string;
  page?: number;
  limit?: number;
}

/**
 * Lists customers eligible for payment reminders without mutating any records or creating reminder logs.
 * Reuses IST dueDate anchoring, keeps unallocated advances separate, excludes archived customers
 * and customers without valid Indian mobile numbers, and avoids N+1 queries.
 */
export async function listEligibleReminderCustomers(
  shopId: string,
  options: EligibleRemindersQueryOptions = {},
): Promise<EligibleRemindersResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const category = resolveCategory(options.category);
  const asOfDate = resolveAsOfDate(options.asOfDate);
  const upcomingWindowDays = resolveUpcomingWindowDays(options.upcomingWindowDays);

  const page =
    Number.isFinite(options.page) && (options.page ?? 1) >= 1 ? Math.floor(options.page!) : 1;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 20) >= 1
      ? Math.min(100, Math.floor(options.limit!))
      : 20;
  const skip = (page - 1) * limit;

  const dueDateMatch = buildCategoryDueDateFilter(category, asOfDate, upcomingWindowDays);

  const searchStages: mongoose.PipelineStage[] = [];
  if (options.search?.trim()) {
    const rx = new RegExp(escapeRegex(options.search.trim()), 'i');
    searchStages.push({
      $match: {
        $or: [{ 'customer.name': rx }, { 'customer.customerCode': rx }, { 'customer.phone': rx }],
      },
    });
  }

  interface GroupedEligibleRow {
    _id: mongoose.Types.ObjectId;
    eligibleOutstandingMinor: unknown;
    earliestDueDate: string;
    receivables: Array<{
      receivableId: mongoose.Types.ObjectId;
      receivableNumber: string;
      dueDate: string;
      outstandingMinor: number;
    }>;
    customer: {
      customerCode: string;
      name: string;
      phone: string;
    };
  }

  const pipeline: mongoose.PipelineStage[] = [
    {
      $match: {
        shopId: shopObjId,
        status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
        outstandingMinor: { $gt: 0 },
        dueDate: dueDateMatch,
      },
    },
    { $sort: { dueDate: 1, _id: 1 } },
    {
      $group: {
        _id: '$customerId',
        eligibleOutstandingMinor: { $sum: { $toLong: '$outstandingMinor' } },
        earliestDueDate: { $min: '$dueDate' },
        receivables: {
          $push: {
            receivableId: '$_id',
            receivableNumber: '$receivableNumber',
            dueDate: '$dueDate',
            outstandingMinor: '$outstandingMinor',
          },
        },
      },
    },
    {
      $lookup: {
        from: 'customers',
        let: { cid: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$_id', '$$cid'] },
                  { $eq: ['$shopId', shopObjId] },
                  { $ne: ['$status', 'ARCHIVED'] },
                ],
              },
              phone: { $regex: PLAUSIBLE_IN_PHONE_DB_REGEX },
            },
          },
          { $project: { _id: 0, customerCode: 1, name: 1, phone: 1 } },
        ],
        as: 'customer',
      },
    },
    { $unwind: '$customer' },
    ...searchStages,
    { $sort: { earliestDueDate: 1, eligibleOutstandingMinor: -1, _id: 1 } },
    {
      $facet: {
        meta: [{ $count: 'total' }],
        rows: [{ $skip: skip }, { $limit: limit }],
      },
    },
  ];

  const [facetResult] = await CustomerReceivableModel.aggregate<{
    meta: Array<{ total: number }>;
    rows: GroupedEligibleRow[];
  }>(pipeline);

  const total = facetResult?.meta[0]?.total ?? 0;
  const pageRows = facetResult?.rows ?? [];

  // Filter strictly through the authoritative JS phone normalizer as defense-in-depth.
  const validRows = pageRows
    .map((row) => ({
      row,
      normalizedPhone: normalizeIndianWhatsAppPhone(row.customer.phone),
    }))
    .filter(
      (entry): entry is { row: GroupedEligibleRow; normalizedPhone: string } =>
        entry.normalizedPhone !== null,
    );

  const advanceMap = await fetchCustomerAdvancesMap(
    shopObjId,
    validRows.map((v) => v.row._id),
  );

  const items: EligibleReminderCustomerDto[] = validRows.map(({ row, normalizedPhone }) => {
    const eligibleOutstandingMinor = toSafeNumber(
      toSafeBigInt(row.eligibleOutstandingMinor, 'eligibleOutstandingMinor'),
      'eligibleOutstandingMinor',
    );
    const maxDaysPastDue =
      category === 'OVERDUE_PAYMENT' ? daysBetweenIsoDates(row.earliestDueDate, asOfDate) : 0;

    return {
      customerId: row._id.toString(),
      customerCode: row.customer.customerCode,
      customerName: row.customer.name,
      phone: row.customer.phone,
      normalizedDestinationPhone: normalizedPhone,
      category,
      eligibleOutstandingMinor,
      unallocatedAdvanceMinor: advanceMap.get(row._id.toString()) ?? 0,
      receivablesCount: row.receivables.length,
      receivables: row.receivables.map((r) => ({
        receivableId: r.receivableId.toString(),
        receivableNumber: r.receivableNumber,
        dueDate: r.dueDate,
        outstandingMinor: r.outstandingMinor,
      })),
      earliestDueDate: row.earliestDueDate,
      maxDaysPastDue,
      explanation: buildEligibilityExplanation(
        category,
        row.receivables.length,
        row.earliestDueDate,
        maxDaysPastDue,
      ),
    };
  });

  return {
    category,
    asOfDate,
    upcomingWindowDays,
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// --- 2. WhatsApp Reminder Draft Generation (Append-Only, Idempotent, Never Auto-Sent) ---

async function buildDraftReplayResponse(
  existing: CustomerReminderLogDocument,
  shopObjId: mongoose.Types.ObjectId,
  customerObjId: mongoose.Types.ObjectId,
  expectedHash: string,
  upcomingWindowDays: number,
): Promise<CustomerReminderDraftResponse> {
  if (
    existing.customerId.toString() !== customerObjId.toString() ||
    existing.requestHash !== expectedHash ||
    existing.eventType !== 'DRAFT_GENERATED'
  ) {
    throw new AppError(
      'Idempotency-Key was already used for a different reminder request.',
      409,
      'IDEMPOTENCY_KEY_REUSED',
    );
  }

  const [userNames, livePosition, sentChild] = await Promise.all([
    loadUserNamesMap([existing.loggedBy]),
    fetchLiveCustomerPosition(shopObjId, customerObjId),
    CustomerReminderLogModel.findOne(
      { shopId: shopObjId, sourceDraftId: existing._id },
      { loggedAt: 1, loggedBy: 1 },
    ).lean(),
  ]);

  if (sentChild) {
    const childNames = await loadUserNamesMap([sentChild.loggedBy]);
    for (const [k, v] of childNames.entries()) {
      userNames.set(k, v);
    }
  }

  const reminderDto = toHistoryItemDto(
    existing,
    userNames,
    sentChild ? { loggedAt: sentChild.loggedAt, loggedBy: sentChild.loggedBy } : undefined,
  );

  return {
    reminder: reminderDto,
    messageText: existing.messageSnapshot ?? '',
    normalizedDestinationPhone: existing.destinationPhone ?? '',
    whatsappDraftUrl: existing.whatsappDraftUrl ?? '',
    language: (existing.language ?? 'en') as CustomerReminderLanguage,
    category: (existing.category ?? 'OVERDUE_PAYMENT') as CustomerReminderCategory,
    financialContext: {
      asOfDate: existing.asOfDate ?? '',
      upcomingWindowDays,
      draftAmountMinor: existing.amountDueSnapshotMinor,
      currentGrossOutstandingMinor: livePosition.grossOutstandingMinor,
      currentUnallocatedAdvanceMinor: livePosition.unallocatedAdvanceMinor,
      earliestDueDate: existing.earliestDueDate ?? '',
      maxDaysPastDue: existing.maxDaysPastDue ?? 0,
      receivables: reminderDto.receivables,
    },
    replayed: true,
  };
}

/**
 * Generates a polite WhatsApp draft URL and persists an immutable append-only `DRAFT_GENERATED`
 * event in `CustomerReminderLog`. Never sends messages automatically or marks them as delivered.
 */
export async function createCustomerReminderDraft(
  shopId: string,
  customerId: string,
  actorUserId: string,
  input: CreateCustomerReminderDraftRequest & { idempotencyKey: string },
): Promise<CustomerReminderDraftResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const actorObjId = assertObjectId(actorUserId, 'User');

  const category = input.category ?? 'OVERDUE_PAYMENT';
  const language = input.language ?? 'en';
  const asOfDate = resolveAsOfDate(input.asOfDate ?? undefined);
  const upcomingWindowDays = resolveUpcomingWindowDays(input.upcomingWindowDays);
  const notes = input.notes ?? null;
  const idempotencyKey = input.idempotencyKey.trim();

  const requestHash = hashRequestPayload({
    op: 'CREATE_REMINDER_DRAFT',
    customerId: customerObjId.toString(),
    category,
    language,
    asOfDate,
    upcomingWindowDays,
    notes,
  });

  // Fast idempotency replay check before running eligibility or transaction.
  const existingBefore = await CustomerReminderLogModel.findOne({
    shopId: shopObjId,
    idempotencyKey,
  }).lean();
  if (existingBefore) {
    return buildDraftReplayResponse(
      existingBefore as CustomerReminderLogDocument,
      shopObjId,
      customerObjId,
      requestHash,
      upcomingWindowDays,
    );
  }

  // Load shop & customer strictly scoped to shopId (read-only).
  const [shop, customer] = await Promise.all([
    ShopModel.findById(shopObjId, { name: 1 }).lean(),
    CustomerModel.findOne(
      { _id: customerObjId, shopId: shopObjId },
      { name: 1, phone: 1, status: 1 },
    ).lean(),
  ]);
  if (!shop || !customer) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }
  if (customer.status === 'ARCHIVED') {
    throw new AppError(
      'Cannot generate payment reminders for an archived customer.',
      409,
      'CUSTOMER_ARCHIVED',
    );
  }

  const normalizedPhone = normalizeIndianWhatsAppPhone(customer.phone);
  if (!normalizedPhone) {
    throw new AppError(
      'Customer does not have a valid Indian mobile number for WhatsApp draft generation.',
      400,
      'VALIDATION_ERROR',
    );
  }

  // Compute eligible receivables & separate live position strictly server-side.
  const dueDateMatch = buildCategoryDueDateFilter(category, asOfDate, upcomingWindowDays);
  const [eligibleRecs, livePosition] = await Promise.all([
    CustomerReceivableModel.find(
      {
        shopId: shopObjId,
        customerId: customerObjId,
        status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
        outstandingMinor: { $gt: 0 },
        dueDate: dueDateMatch,
      },
      { receivableNumber: 1, dueDate: 1, outstandingMinor: 1 },
    )
      .sort({ dueDate: 1, _id: 1 })
      .lean(),
    fetchLiveCustomerPosition(shopObjId, customerObjId),
  ]);

  if (eligibleRecs.length === 0) {
    throw new AppError(
      category === 'OVERDUE_PAYMENT'
        ? 'Customer has no overdue open receivables eligible for a reminder.'
        : 'Customer has no upcoming due receivables within the selected window.',
      409,
      'CONFLICT',
    );
  }

  const draftAmountBig = eligibleRecs.reduce((sum, r) => sum + BigInt(r.outstandingMinor), 0n);
  const draftAmountMinor = toSafeNumber(draftAmountBig, 'draftAmountMinor');
  if (draftAmountMinor <= 0) {
    throw new AppError('Eligible reminder amount must be greater than zero.', 409, 'CONFLICT');
  }

  const earliestDueDate = eligibleRecs[0]!.dueDate;
  const maxDaysPastDue =
    category === 'OVERDUE_PAYMENT' ? daysBetweenIsoDates(earliestDueDate, asOfDate) : 0;

  const receivableSnapshots: ReminderReceivableSnapshotDto[] = eligibleRecs.map((r) => ({
    receivableId: r._id.toString(),
    receivableNumber: r.receivableNumber,
    dueDate: r.dueDate,
    outstandingMinor: r.outstandingMinor,
  }));

  const messageText = buildWhatsAppReminderMessage({
    shopName: shop.name,
    customerName: customer.name,
    amountMinor: draftAmountMinor,
    earliestDueDate,
    maxDaysPastDue,
    category,
    language,
  });
  const whatsappDraftUrl = buildWhatsAppDraftUrl(normalizedPhone, messageText);

  let createdDoc: CustomerReminderLogDocument;
  try {
    createdDoc = await runInStrictTransaction(async (session) => {
      const [inserted] = await CustomerReminderLogModel.create(
        [
          {
            shopId: shopObjId,
            customerId: customerObjId,
            channel: 'WHATSAPP_DRAFT_OPENED',
            eventType: 'DRAFT_GENERATED',
            status: 'DRAFT_GENERATED',
            deliveryVerified: false,
            sourceDraftId: null,
            category,
            language,
            asOfDate,
            earliestDueDate,
            maxDaysPastDue,
            messageSnapshot: messageText,
            destinationPhone: normalizedPhone,
            whatsappDraftUrl,
            amountDueSnapshotMinor: draftAmountMinor,
            unallocatedAdvanceSnapshotMinor: livePosition.unallocatedAdvanceMinor,
            receivables: eligibleRecs.map((r) => ({
              receivableId: r._id,
              receivableNumber: r.receivableNumber,
              dueDate: r.dueDate,
              outstandingMinor: r.outstandingMinor,
            })),
            idempotencyKey,
            requestHash,
            notes,
            loggedBy: actorObjId,
            loggedAt: new Date(),
          },
        ],
        { session },
      );
      if (!inserted) {
        throw new Error('Failed to persist reminder draft.');
      }
      return inserted.toObject() as CustomerReminderLogDocument;
    });
  } catch (error) {
    // Recover from concurrent duplicate-key collisions strictly OUTSIDE the aborted transaction.
    if (isDuplicateKeyError(error)) {
      const winner = await CustomerReminderLogModel.findOne({
        shopId: shopObjId,
        idempotencyKey,
      }).lean();
      if (winner) {
        return buildDraftReplayResponse(
          winner as CustomerReminderLogDocument,
          shopObjId,
          customerObjId,
          requestHash,
          upcomingWindowDays,
        );
      }
    }
    throw error;
  }

  const userNames = await loadUserNamesMap([actorObjId]);
  const reminderDto = toHistoryItemDto(createdDoc, userNames);

  return {
    reminder: reminderDto,
    messageText,
    normalizedDestinationPhone: normalizedPhone,
    whatsappDraftUrl,
    language,
    category,
    financialContext: {
      asOfDate,
      upcomingWindowDays,
      draftAmountMinor,
      currentGrossOutstandingMinor: livePosition.grossOutstandingMinor,
      currentUnallocatedAdvanceMinor: livePosition.unallocatedAdvanceMinor,
      earliestDueDate,
      maxDaysPastDue,
      receivables: receivableSnapshots,
    },
    replayed: false,
  };
}

// --- 3. Paginated Reminder History (Strictly Read-Only) ---

export interface ListCustomerRemindersOptions {
  page?: number;
  limit?: number;
}

/**
 * Returns paginated append-only reminder history for a customer strictly scoped to `shopId`.
 * Enriches `DRAFT_GENERATED` rows with any linked `MANUALLY_MARKED_SENT` child event in one batch.
 */
export async function listCustomerReminderHistory(
  shopId: string,
  customerId: string,
  options: ListCustomerRemindersOptions = {},
): Promise<PaginatedCustomerRemindersResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');

  const exists = await CustomerModel.exists({ _id: customerObjId, shopId: shopObjId });
  if (!exists) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const page =
    Number.isFinite(options.page) && (options.page ?? 1) >= 1 ? Math.floor(options.page!) : 1;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 20) >= 1
      ? Math.min(100, Math.floor(options.limit!))
      : 20;
  const skip = (page - 1) * limit;

  const filter = { shopId: shopObjId, customerId: customerObjId };
  const [total, rows] = await Promise.all([
    CustomerReminderLogModel.countDocuments(filter),
    CustomerReminderLogModel.find(filter)
      .sort({ loggedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const draftIds = rows.filter((r) => r.eventType === 'DRAFT_GENERATED').map((r) => r._id);
  const sentChildren =
    draftIds.length > 0
      ? await CustomerReminderLogModel.find(
          { shopId: shopObjId, sourceDraftId: { $in: draftIds } },
          { sourceDraftId: 1, loggedAt: 1, loggedBy: 1 },
        ).lean()
      : [];

  const sentChildMap = new Map(
    sentChildren.map((c) => [
      c.sourceDraftId!.toString(),
      { loggedAt: c.loggedAt, loggedBy: c.loggedBy },
    ]),
  );

  const actorIds = new Set<string>();
  const actorObjIds: mongoose.Types.ObjectId[] = [];
  for (const r of rows) {
    const key = r.loggedBy.toString();
    if (!actorIds.has(key)) {
      actorIds.add(key);
      actorObjIds.push(r.loggedBy);
    }
  }
  for (const c of sentChildren) {
    const key = c.loggedBy.toString();
    if (!actorIds.has(key)) {
      actorIds.add(key);
      actorObjIds.push(c.loggedBy);
    }
  }
  const userNames = await loadUserNamesMap(actorObjIds);

  return {
    items: rows.map((r) =>
      toHistoryItemDto(
        r as CustomerReminderLogDocument,
        userNames,
        sentChildMap.get(r._id.toString()),
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// --- 4. Manual User-Reported "Mark Sent" Transition (Append-Only, Never Verified Delivery) ---

async function buildMarkSentReplayResponse(
  existing: CustomerReminderLogDocument,
  customerObjId: mongoose.Types.ObjectId,
  expectedHash: string,
): Promise<MarkCustomerReminderSentResponse> {
  if (
    existing.customerId.toString() !== customerObjId.toString() ||
    existing.requestHash !== expectedHash ||
    existing.eventType !== 'MANUALLY_MARKED_SENT'
  ) {
    throw new AppError(
      'Idempotency-Key was already used for a different mark-sent request.',
      409,
      'IDEMPOTENCY_KEY_REUSED',
    );
  }
  const userNames = await loadUserNamesMap([existing.loggedBy]);
  return {
    reminder: toHistoryItemDto(existing, userNames),
    replayed: true,
  };
}

/**
 * Records an immutable append-only `MANUALLY_MARKED_SENT` event linked to an existing
 * `DRAFT_GENERATED` record. Does NOT modify the draft row and ALWAYS sets `deliveryVerified: false`.
 */
export async function markCustomerReminderSent(
  shopId: string,
  customerId: string,
  reminderId: string,
  actorUserId: string,
  input: MarkCustomerReminderSentRequest & { idempotencyKey: string },
): Promise<MarkCustomerReminderSentResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const customerObjId = assertObjectId(customerId, 'Customer');
  const reminderObjId = assertObjectId(reminderId, 'Reminder');
  const actorObjId = assertObjectId(actorUserId, 'User');

  const notes = input.notes.trim();
  const idempotencyKey = input.idempotencyKey.trim();

  const requestHash = hashRequestPayload({
    op: 'MARK_REMINDER_SENT',
    customerId: customerObjId.toString(),
    reminderId: reminderObjId.toString(),
    notes,
  });

  // Fast idempotency replay check.
  const existingByKey = await CustomerReminderLogModel.findOne({
    shopId: shopObjId,
    idempotencyKey,
  }).lean();
  if (existingByKey) {
    return buildMarkSentReplayResponse(
      existingByKey as CustomerReminderLogDocument,
      customerObjId,
      requestHash,
    );
  }

  // Verify draft exists in same shop + same customer and is a DRAFT_GENERATED event.
  const draft = await CustomerReminderLogModel.findOne({
    _id: reminderObjId,
    shopId: shopObjId,
    customerId: customerObjId,
  }).lean();
  if (!draft) {
    throw new AppError('Reminder draft not found for this customer.', 404, 'NOT_FOUND');
  }
  if (draft.eventType !== 'DRAFT_GENERATED') {
    throw new AppError(
      'Only a DRAFT_GENERATED reminder can be manually marked as sent.',
      400,
      'VALIDATION_ERROR',
    );
  }

  // Check if draft was already marked sent under a different key.
  const existingChild = await CustomerReminderLogModel.exists({
    shopId: shopObjId,
    sourceDraftId: draft._id,
  });
  if (existingChild) {
    throw new AppError(
      'This reminder draft has already been manually marked as sent.',
      409,
      'CONFLICT',
    );
  }

  let createdDoc: CustomerReminderLogDocument;
  try {
    createdDoc = await runInStrictTransaction(async (session) => {
      const [inserted] = await CustomerReminderLogModel.create(
        [
          {
            shopId: shopObjId,
            customerId: customerObjId,
            channel: draft.channel,
            eventType: 'MANUALLY_MARKED_SENT',
            status: 'MANUALLY_MARKED_SENT',
            deliveryVerified: false,
            sourceDraftId: draft._id,
            category: draft.category ?? null,
            language: draft.language ?? null,
            asOfDate: draft.asOfDate ?? null,
            earliestDueDate: draft.earliestDueDate ?? null,
            maxDaysPastDue: draft.maxDaysPastDue ?? 0,
            messageSnapshot: draft.messageSnapshot ?? null,
            destinationPhone: draft.destinationPhone ?? null,
            whatsappDraftUrl: null,
            amountDueSnapshotMinor: draft.amountDueSnapshotMinor,
            unallocatedAdvanceSnapshotMinor: draft.unallocatedAdvanceSnapshotMinor ?? 0,
            receivables: draft.receivables ?? [],
            idempotencyKey,
            requestHash,
            notes,
            loggedBy: actorObjId,
            loggedAt: new Date(),
          },
        ],
        { session },
      );
      if (!inserted) {
        throw new Error('Failed to record manual sent event.');
      }
      return inserted.toObject() as CustomerReminderLogDocument;
    });
  } catch (error) {
    // Recover from concurrent collisions strictly OUTSIDE the aborted transaction.
    if (isDuplicateKeyError(error)) {
      const winnerByKey = await CustomerReminderLogModel.findOne({
        shopId: shopObjId,
        idempotencyKey,
      }).lean();
      if (winnerByKey) {
        return buildMarkSentReplayResponse(
          winnerByKey as CustomerReminderLogDocument,
          customerObjId,
          requestHash,
        );
      }
      const winnerByDraft = await CustomerReminderLogModel.exists({
        shopId: shopObjId,
        sourceDraftId: draft._id,
      });
      if (winnerByDraft) {
        throw new AppError(
          'This reminder draft has already been manually marked as sent.',
          409,
          'CONFLICT',
        );
      }
    }
    throw error;
  }

  const userNames = await loadUserNamesMap([actorObjId]);
  return {
    reminder: toHistoryItemDto(createdDoc, userNames),
    replayed: false,
  };
}
