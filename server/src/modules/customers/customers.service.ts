import crypto from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import {
  DEFAULT_SHOP_CREDIT_POLICY,
  type CreateCustomerRequest,
  type CustomerCreditEligibilityDto,
  type CustomerDto,
  type PaginatedCustomersResponse,
  type ShopCreditPolicyDto,
  type ShopRole,
  type UpdateCustomerCreditLimitRequest,
  type UpdateCustomerRequest,
  type UpdateShopCreditPolicyRequest,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { runInStrictTransaction } from '../inventory/inventory.service.js';
import { hashRequestPayload } from '../purchases/purchases.helpers.js';
import { roleHasPermission } from '../rbac/permissions.js';
import {
  assertCustomerArchivable,
  computeOpeningBalancePosting,
  deriveCustomerDueDate,
  evaluateCreditEligibility,
} from './calculations.js';
import { CustomerModel, type CustomerDocument } from './customer.model.js';
import { CustomerCreditLimitEventModel } from './customerCreditLimitEvent.model.js';
import { CustomerPaymentModel } from './customerPayment.model.js';
import { CustomerReceivableModel } from './customerReceivable.model.js';
import { createOpeningJamaPaymentInSession } from './customers-payments.service.js';
import { createReceivableWithLedgerInSession } from './customers-receivables.service.js';
import {
  findDuplicateCustomerPhoneMatches,
  lockCustomerInSession,
  nextCustomerDocNumber,
  type DuplicateCustomerPhoneWarning,
} from './integrity.js';
import { ShopCreditPolicyModel, type ShopCreditPolicyDocument } from './shopCreditPolicy.model.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function todayIstDateOnly(now = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertObjectId(id: string, label: string): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`${label} not found in this shop.`, 404, 'NOT_FOUND');
  }
  return new mongoose.Types.ObjectId(id);
}

function isDuplicateGstinError(error: unknown): boolean {
  const err = error as { code?: number; keyPattern?: Record<string, unknown> };
  return err?.code === 11000 && Boolean(err.keyPattern?.gstin);
}

function toShopCreditPolicyDto(doc: ShopCreditPolicyDocument): ShopCreditPolicyDto {
  return {
    shopId: doc.shopId.toString(),
    creditEnabledByDefault: doc.creditEnabledByDefault,
    defaultCreditLimitMinor: doc.defaultCreditLimitMinor ?? null,
    defaultCreditPeriodDays: doc.defaultCreditPeriodDays,
    overdueGraceDays: doc.overdueGraceDays,
    overdueAction: doc.overdueAction,
    limitExceededAction: doc.limitExceededAction,
    allowStandaloneManualUdhaar: doc.allowStandaloneManualUdhaar,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

interface CustomerOpenState {
  openReceivables: Array<{ issueDate: string; dueDate: string; outstandingMinor: number }>;
  unallocatedAdvancesMinor: number[];
}

async function loadCustomerOpenStatesMap(
  shopObjId: mongoose.Types.ObjectId,
  customerIds: readonly mongoose.Types.ObjectId[],
  session?: ClientSession,
): Promise<Map<string, CustomerOpenState>> {
  const map = new Map<string, CustomerOpenState>();
  if (customerIds.length === 0) return map;

  for (const cid of customerIds) {
    map.set(cid.toString(), { openReceivables: [], unallocatedAdvancesMinor: [] });
  }

  const opt = session ? { session } : undefined;
  const [receivables, advances] = await Promise.all([
    CustomerReceivableModel.find(
      {
        shopId: shopObjId,
        customerId: { $in: customerIds },
        status: { $in: ['OPEN', 'PARTIALLY_PAID'] },
        outstandingMinor: { $gt: 0 },
      },
      { customerId: 1, issueDate: 1, dueDate: 1, outstandingMinor: 1 },
      opt,
    ).lean(),
    CustomerPaymentModel.find(
      {
        shopId: shopObjId,
        customerId: { $in: customerIds },
        status: { $in: ['RECORDED', 'RECORDED_MANUAL'] },
        unallocatedAdvanceMinor: { $gt: 0 },
      },
      { customerId: 1, unallocatedAdvanceMinor: 1 },
      opt,
    ).lean(),
  ]);

  for (const rec of receivables) {
    const bucket = map.get(rec.customerId.toString());
    if (bucket) {
      bucket.openReceivables.push({
        issueDate: rec.issueDate,
        dueDate: rec.dueDate,
        outstandingMinor: rec.outstandingMinor,
      });
    }
  }
  for (const adv of advances) {
    const bucket = map.get(adv.customerId.toString());
    if (bucket) {
      bucket.unallocatedAdvancesMinor.push(adv.unallocatedAdvanceMinor);
    }
  }

  return map;
}

function computeEligibilityForCustomer(
  doc: Pick<CustomerDocument, 'creditEnabled' | 'creditLimitMinor' | 'creditPeriodDays'>,
  policy: ShopCreditPolicyDto,
  openState: CustomerOpenState,
  asOfDate: string,
): CustomerCreditEligibilityDto {
  return evaluateCreditEligibility({
    creditEnabled: doc.creditEnabled,
    customerCreditLimitMinor: doc.creditLimitMinor ?? null,
    shopDefaultCreditLimitMinor: policy.defaultCreditLimitMinor,
    customerCreditPeriodDays: doc.creditPeriodDays ?? null,
    shopDefaultCreditPeriodDays: policy.defaultCreditPeriodDays,
    overdueGraceDays: policy.overdueGraceDays,
    overdueAction: policy.overdueAction,
    limitExceededAction: policy.limitExceededAction,
    asOfDate,
    openReceivables: openState.openReceivables,
    unallocatedAdvancesMinor: openState.unallocatedAdvancesMinor,
    requestedCreditMinor: 0,
  }).eligibility;
}

function toCustomerDto(
  doc: CustomerDocument,
  eligibility: CustomerCreditEligibilityDto,
  duplicatePhoneMatches?: DuplicateCustomerPhoneWarning[],
): CustomerDto {
  return {
    id: doc._id.toString(),
    shopId: doc.shopId.toString(),
    customerCode: doc.customerCode,
    name: doc.name,
    phone: doc.phone,
    alternatePhone: doc.alternatePhone ?? null,
    email: doc.email ?? null,
    address: {
      houseOrShop: doc.address?.houseOrShop ?? null,
      street: doc.address?.street ?? null,
      city: doc.address?.city ?? null,
      state: doc.address?.state ?? null,
      pincode: doc.address?.pincode ?? null,
    },
    gstin: doc.gstin ?? null,
    segment: doc.segment,
    tags: doc.tags ?? [],
    preferredChannel: doc.preferredChannel,
    notes: doc.notes ?? null,
    creditEnabled: doc.creditEnabled,
    creditLimitMinor: doc.creditLimitMinor ?? null,
    creditPeriodDays: doc.creditPeriodDays ?? null,
    openingBalanceMinor: doc.openingBalanceMinor,
    openingBalanceDirection: doc.openingBalanceDirection ?? null,
    openingBalanceReason: doc.openingBalanceReason ?? null,
    status: doc.status,
    grossOutstandingMinor: eligibility.grossOutstandingMinor,
    unallocatedAdvanceMinor: eligibility.unallocatedAdvanceMinor,
    netBalanceMinor: eligibility.netBalanceMinor,
    availableCreditMinor: eligibility.availableCreditMinor,
    isOverdue: eligibility.isOverdue,
    ...(duplicatePhoneMatches ? { duplicatePhoneMatches } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

// --- Shop Credit Policy Management ---

/**
 * Lazily returns or initializes the shop's default credit policy.
 *
 * Transaction safety:
 * - Outside an active transaction (`!session?.inTransaction()`), duplicate-key (E11000)
 *   races from concurrent first-time initialization are safely resolved by re-reading
 *   the winning policy document.
 * - Inside an active MongoDB transaction (`session?.inTransaction()`), E11000 aborts
 *   the transaction and MUST NEVER be swallowed to keep querying on the aborted session.
 */
export async function ensureShopCreditPolicy(
  shopObjId: mongoose.Types.ObjectId,
  actorUserId: mongoose.Types.ObjectId,
  session?: ClientSession,
): Promise<ShopCreditPolicyDto> {
  const inTxn = Boolean(session?.inTransaction());
  const opt = session ? { session } : undefined;
  const existing = await ShopCreditPolicyModel.findOne({ shopId: shopObjId }, null, opt).lean();
  if (existing) {
    return toShopCreditPolicyDto(existing as ShopCreditPolicyDocument);
  }
  try {
    const [created] = await ShopCreditPolicyModel.create(
      [
        {
          shopId: shopObjId,
          ...DEFAULT_SHOP_CREDIT_POLICY,
          updatedBy: actorUserId,
        },
      ],
      session ? { session } : undefined,
    );
    if (!created) {
      throw new Error('Failed to initialize default shop credit policy.');
    }
    return toShopCreditPolicyDto(created.toObject() as ShopCreditPolicyDocument);
  } catch (error) {
    if (!inTxn && (error as { code?: number })?.code === 11000) {
      const winner = await ShopCreditPolicyModel.findOne({ shopId: shopObjId }).lean();
      if (winner) {
        return toShopCreditPolicyDto(winner as ShopCreditPolicyDocument);
      }
    }
    throw error;
  }
}

export async function getShopCreditPolicy(
  shopId: string,
  actorUserId: string,
): Promise<ShopCreditPolicyDto> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');
  return ensureShopCreditPolicy(shopObjId, actorObjId);
}

export async function updateShopCreditPolicy(
  shopId: string,
  actorUserId: string,
  input: UpdateShopCreditPolicyRequest,
): Promise<ShopCreditPolicyDto> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');

  await ensureShopCreditPolicy(shopObjId, actorObjId);

  const updates: Record<string, unknown> = { updatedBy: actorObjId };
  if (input.creditEnabledByDefault !== undefined) {
    updates.creditEnabledByDefault = input.creditEnabledByDefault;
  }
  if (input.defaultCreditLimitMinor !== undefined) {
    updates.defaultCreditLimitMinor = input.defaultCreditLimitMinor;
  }
  if (input.defaultCreditPeriodDays !== undefined) {
    updates.defaultCreditPeriodDays = input.defaultCreditPeriodDays;
  }
  if (input.overdueGraceDays !== undefined) {
    updates.overdueGraceDays = input.overdueGraceDays;
  }
  if (input.overdueAction !== undefined) {
    updates.overdueAction = input.overdueAction;
  }
  if (input.limitExceededAction !== undefined) {
    updates.limitExceededAction = input.limitExceededAction;
  }
  if (input.allowStandaloneManualUdhaar !== undefined) {
    updates.allowStandaloneManualUdhaar = input.allowStandaloneManualUdhaar;
  }

  const updated = await ShopCreditPolicyModel.findOneAndUpdate(
    { shopId: shopObjId },
    { $set: updates },
    { returnDocument: 'after', runValidators: true },
  ).lean();

  if (!updated) {
    throw new Error('Failed to update shop credit policy.');
  }
  return toShopCreditPolicyDto(updated as ShopCreditPolicyDocument);
}

// --- Customer CRUD, Credit Settings & Archival ---

export async function createCustomer(
  shopId: string,
  actorUserId: string,
  actorRole: ShopRole,
  input: CreateCustomerRequest,
): Promise<{
  customer: CustomerDto;
  duplicatePhoneMatches: DuplicateCustomerPhoneWarning[];
  replayed: boolean;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');

  // Validate opening balance rules & enforce Owner-only opening Jama restriction FIRST.
  const openingPosting = computeOpeningBalancePosting({
    openingBalanceMinor: input.openingBalanceMinor,
    openingBalanceDirection: input.openingBalanceDirection ?? null,
    openingBalanceReason: input.openingBalanceReason ?? null,
  });

  if (
    openingPosting.createsOpeningAdvancePayment &&
    !roleHasPermission(actorRole, 'customers.opening_advance.create')
  ) {
    throw new AppError(
      'Only the shop owner can create a negative opening Jama advance.',
      403,
      'INSUFFICIENT_PERMISSION',
    );
  }

  // Configuring customer-specific credit settings on create requires customers.credit.limit.manage.
  const setsCreditConfig =
    input.creditEnabled !== undefined ||
    input.creditLimitMinor !== null ||
    input.creditPeriodDays !== null;
  if (setsCreditConfig && !roleHasPermission(actorRole, 'customers.credit.limit.manage')) {
    throw new AppError(
      'You do not have permission to configure customer credit limits.',
      403,
      'INSUFFICIENT_PERMISSION',
    );
  }

  // Initialize default shop policy OUTSIDE the transaction so concurrent first-time
  // policy creation can safely recover from E11000 without aborting this transaction.
  const policy = await ensureShopCreditPolicy(shopObjId, actorObjId);

  const effectiveIdempotencyKey =
    input.idempotencyKey?.trim() || (openingPosting.hasOpeningBalance ? crypto.randomUUID() : null);
  const openingRequestHash = openingPosting.hasOpeningBalance
    ? hashRequestPayload({
        name: input.name,
        phone: input.phone,
        openingBalanceMinor: input.openingBalanceMinor,
        openingBalanceDirection: input.openingBalanceDirection ?? null,
        openingBalanceReason: input.openingBalanceReason ?? null,
        openingDueDate: input.openingDueDate ?? null,
      })
    : null;

  try {
    return await runInStrictTransaction(async (session) => {
      // Idempotency replay for positive opening Baaki OR negative opening Jama customer creation.
      if (openingPosting.createsReceivable && effectiveIdempotencyKey && openingRequestHash) {
        const priorRec = await CustomerReceivableModel.findOne(
          { shopId: shopObjId, idempotencyKey: effectiveIdempotencyKey },
          null,
          { session },
        ).lean();
        if (priorRec) {
          if (priorRec.requestHash !== openingRequestHash) {
            throw new AppError(
              'This idempotency key was already used for a different opening balance payload.',
              409,
              'IDEMPOTENCY_KEY_REUSED',
            );
          }
          const existingCust = await CustomerModel.findOne(
            { _id: priorRec.customerId, shopId: shopObjId },
            null,
            { session },
          ).lean();
          if (existingCust) {
            const openStates = await loadCustomerOpenStatesMap(
              shopObjId,
              [existingCust._id],
              session,
            );
            const eligibility = computeEligibilityForCustomer(
              existingCust as CustomerDocument,
              policy,
              openStates.get(existingCust._id.toString()) ?? {
                openReceivables: [],
                unallocatedAdvancesMinor: [],
              },
              todayIstDateOnly(),
            );
            const dupMatches = await findDuplicateCustomerPhoneMatches({
              shopId: shopObjId,
              phone: existingCust.phone,
              excludeCustomerId: existingCust._id,
              session,
            });
            return {
              customer: toCustomerDto(existingCust as CustomerDocument, eligibility, dupMatches),
              duplicatePhoneMatches: dupMatches,
              replayed: true,
            };
          }
        }
      } else if (
        openingPosting.createsOpeningAdvancePayment &&
        effectiveIdempotencyKey &&
        openingRequestHash
      ) {
        const priorAdv = await CustomerPaymentModel.findOne(
          { shopId: shopObjId, idempotencyKey: effectiveIdempotencyKey },
          null,
          { session },
        ).lean();
        if (priorAdv) {
          if (priorAdv.requestHash !== openingRequestHash) {
            throw new AppError(
              'This idempotency key was already used for a different opening Jama payload.',
              409,
              'IDEMPOTENCY_KEY_REUSED',
            );
          }
          const existingCust = await CustomerModel.findOne(
            { _id: priorAdv.customerId, shopId: shopObjId },
            null,
            { session },
          ).lean();
          if (existingCust) {
            const openStates = await loadCustomerOpenStatesMap(
              shopObjId,
              [existingCust._id],
              session,
            );
            const eligibility = computeEligibilityForCustomer(
              existingCust as CustomerDocument,
              policy,
              openStates.get(existingCust._id.toString()) ?? {
                openReceivables: [],
                unallocatedAdvancesMinor: [],
              },
              todayIstDateOnly(),
            );
            const dupMatches = await findDuplicateCustomerPhoneMatches({
              shopId: shopObjId,
              phone: existingCust.phone,
              excludeCustomerId: existingCust._id,
              session,
            });
            return {
              customer: toCustomerDto(existingCust as CustomerDocument, eligibility, dupMatches),
              duplicatePhoneMatches: dupMatches,
              replayed: true,
            };
          }
        }
      }

      const duplicatePhoneMatches = await findDuplicateCustomerPhoneMatches({
        shopId: shopObjId,
        phone: input.phone,
        session,
      });

      const customerCode = await nextCustomerDocNumber({
        shopId: shopObjId,
        financialYear: 'GLOBAL',
        prefix: 'CUST',
        session,
      });

      const [created] = await CustomerModel.create(
        [
          {
            shopId: shopObjId,
            customerCode,
            name: input.name,
            phone: input.phone,
            alternatePhone: input.alternatePhone ?? null,
            email: input.email ?? null,
            address: {
              houseOrShop: input.address?.houseOrShop ?? null,
              street: input.address?.street ?? null,
              city: input.address?.city ?? null,
              state: input.address?.state ?? null,
              pincode: input.address?.pincode ?? null,
            },
            gstin: input.gstin ?? null,
            segment: input.segment,
            tags: input.tags ?? [],
            preferredChannel: input.preferredChannel,
            notes: input.notes ?? null,
            creditEnabled: input.creditEnabled ?? policy.creditEnabledByDefault,
            creditLimitMinor: input.creditLimitMinor ?? null,
            creditPeriodDays: input.creditPeriodDays ?? null,
            openingBalanceMinor: openingPosting.openingBalanceMinor,
            openingBalanceDirection: openingPosting.direction,
            openingBalanceReason: openingPosting.hasOpeningBalance
              ? (input.openingBalanceReason ?? null)
              : null,
            status: 'ACTIVE',
            creditGuardVersion: 0,
            createdBy: actorObjId,
            updatedBy: actorObjId,
          },
        ],
        { session },
      );

      if (!created) {
        throw new Error('Failed to create customer record.');
      }

      const openReceivables: Array<{
        issueDate: string;
        dueDate: string;
        outstandingMinor: number;
      }> = [];
      const unallocatedAdvancesMinor: number[] = [];
      if (openingPosting.createsReceivable && effectiveIdempotencyKey && openingRequestHash) {
        const issueDate = todayIstDateOnly();
        const dueDate = deriveCustomerDueDate({
          issueDate,
          dueDate: input.openingDueDate ?? null,
          creditPeriodDays: created.creditPeriodDays ?? policy.defaultCreditPeriodDays,
        });
        await createReceivableWithLedgerInSession({
          shopId: shopObjId,
          customerId: created._id,
          sourceType: 'OPENING_BALANCE',
          sourceDocId: created._id,
          invoiceNumber: null,
          issueDate,
          dueDate,
          principalMinor: openingPosting.openingBalanceMinor,
          reason: input.openingBalanceReason ?? null,
          notes: input.notes ?? null,
          idempotencyKey: effectiveIdempotencyKey,
          requestHash: openingRequestHash,
          actorUserId: actorObjId,
          session,
        });
        openReceivables.push({
          issueDate,
          dueDate,
          outstandingMinor: openingPosting.openingBalanceMinor,
        });
      } else if (
        openingPosting.createsOpeningAdvancePayment &&
        effectiveIdempotencyKey &&
        openingRequestHash
      ) {
        const paymentDate = todayIstDateOnly();
        await createOpeningJamaPaymentInSession({
          shopId: shopObjId,
          customerId: created._id,
          amountMinor: openingPosting.openingBalanceMinor,
          paymentDate,
          reason: input.openingBalanceReason ?? 'Opening Jama advance balance',
          notes: input.notes ?? null,
          idempotencyKey: effectiveIdempotencyKey,
          requestHash: openingRequestHash,
          actorUserId: actorObjId,
          session,
        });
        unallocatedAdvancesMinor.push(openingPosting.openingBalanceMinor);
      }

      const eligibility = computeEligibilityForCustomer(
        created,
        policy,
        { openReceivables, unallocatedAdvancesMinor },
        todayIstDateOnly(),
      );

      return {
        customer: toCustomerDto(created, eligibility, duplicatePhoneMatches),
        duplicatePhoneMatches,
        replayed: false,
      };
    });
  } catch (error) {
    if (isDuplicateGstinError(error)) {
      throw new AppError(
        'A customer with this GSTIN already exists in your shop.',
        409,
        'DUPLICATE_GSTIN',
      );
    }
    if (
      (error as { code?: number })?.code === 11000 &&
      openingPosting.hasOpeningBalance &&
      effectiveIdempotencyKey &&
      openingRequestHash
    ) {
      if (openingPosting.createsReceivable) {
        const priorRec = await CustomerReceivableModel.findOne({
          shopId: shopObjId,
          idempotencyKey: effectiveIdempotencyKey,
        }).lean();
        if (priorRec) {
          if (priorRec.requestHash !== openingRequestHash) {
            throw new AppError(
              'This idempotency key was already used for a different opening balance payload.',
              409,
              'IDEMPOTENCY_KEY_REUSED',
            );
          }
          const existingCust = await CustomerModel.findOne({
            _id: priorRec.customerId,
            shopId: shopObjId,
          }).lean();
          if (existingCust) {
            const openStates = await loadCustomerOpenStatesMap(shopObjId, [existingCust._id]);
            const eligibility = computeEligibilityForCustomer(
              existingCust as CustomerDocument,
              policy,
              openStates.get(existingCust._id.toString()) ?? {
                openReceivables: [],
                unallocatedAdvancesMinor: [],
              },
              todayIstDateOnly(),
            );
            const dupMatches = await findDuplicateCustomerPhoneMatches({
              shopId: shopObjId,
              phone: existingCust.phone,
              excludeCustomerId: existingCust._id,
            });
            return {
              customer: toCustomerDto(existingCust as CustomerDocument, eligibility, dupMatches),
              duplicatePhoneMatches: dupMatches,
              replayed: true,
            };
          }
        }
      } else if (openingPosting.createsOpeningAdvancePayment) {
        const priorAdv = await CustomerPaymentModel.findOne({
          shopId: shopObjId,
          idempotencyKey: effectiveIdempotencyKey,
        }).lean();
        if (priorAdv) {
          if (priorAdv.requestHash !== openingRequestHash) {
            throw new AppError(
              'This idempotency key was already used for a different opening Jama payload.',
              409,
              'IDEMPOTENCY_KEY_REUSED',
            );
          }
          const existingCust = await CustomerModel.findOne({
            _id: priorAdv.customerId,
            shopId: shopObjId,
          }).lean();
          if (existingCust) {
            const openStates = await loadCustomerOpenStatesMap(shopObjId, [existingCust._id]);
            const eligibility = computeEligibilityForCustomer(
              existingCust as CustomerDocument,
              policy,
              openStates.get(existingCust._id.toString()) ?? {
                openReceivables: [],
                unallocatedAdvancesMinor: [],
              },
              todayIstDateOnly(),
            );
            const dupMatches = await findDuplicateCustomerPhoneMatches({
              shopId: shopObjId,
              phone: existingCust.phone,
              excludeCustomerId: existingCust._id,
            });
            return {
              customer: toCustomerDto(existingCust as CustomerDocument, eligibility, dupMatches),
              duplicatePhoneMatches: dupMatches,
              replayed: true,
            };
          }
        }
      }
    }
    throw error;
  }
}

export async function listCustomers(
  shopId: string,
  actorUserId: string,
  options: {
    search?: string;
    segment?: string;
    status?: string;
    includeArchived?: boolean;
    hasDues?: boolean;
    overdue?: boolean;
    sort?: string;
    page?: number;
    limit?: number;
  },
): Promise<PaginatedCustomersResponse> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');
  const page =
    Number.isFinite(options.page) && (options.page ?? 1) >= 1 ? Math.floor(options.page!) : 1;
  const limit =
    Number.isFinite(options.limit) && (options.limit ?? 20) >= 1
      ? Math.min(100, Math.floor(options.limit!))
      : 20;

  const filter: Record<string, unknown> = { shopId: shopObjId };
  if (options.status && ['ACTIVE', 'ON_HOLD', 'ARCHIVED'].includes(options.status)) {
    filter.status = options.status;
  } else if (!options.includeArchived) {
    filter.status = { $ne: 'ARCHIVED' };
  }
  if (options.segment && ['REGULAR', 'WHOLESALE', 'PREMIUM', 'VIP'].includes(options.segment)) {
    filter.segment = options.segment;
  }
  if (options.search && options.search.trim().length > 0) {
    const rx = new RegExp(escapeRegex(options.search.trim()), 'i');
    filter.$or = [{ name: rx }, { phone: rx }, { customerCode: rx }, { gstin: rx }];
  }

  const policy = await ensureShopCreditPolicy(shopObjId, actorObjId);
  const asOfDate = todayIstDateOnly();

  // When filtering/sorting by live derived balances (hasDues, overdue, highestBalance),
  // compute eligibility across matching records before paginating.
  const needsDerivedSortOrFilter =
    Boolean(options.hasDues) || Boolean(options.overdue) || options.sort === 'highestBalance';

  const sortSpec: Record<string, 1 | -1> =
    options.sort === 'createdAt' ? { createdAt: -1 } : { name: 1 };

  if (!needsDerivedSortOrFilter) {
    const skip = (page - 1) * limit;
    const [total, docs] = await Promise.all([
      CustomerModel.countDocuments(filter),
      CustomerModel.find(filter).sort(sortSpec).skip(skip).limit(limit).lean(),
    ]);
    const states = await loadCustomerOpenStatesMap(
      shopObjId,
      docs.map((d) => d._id),
    );
    return {
      items: docs.map((d) =>
        toCustomerDto(
          d as CustomerDocument,
          computeEligibilityForCustomer(
            d as CustomerDocument,
            policy,
            states.get(d._id.toString()) ?? { openReceivables: [], unallocatedAdvancesMinor: [] },
            asOfDate,
          ),
        ),
      ),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  const allDocs = await CustomerModel.find(filter).sort(sortSpec).lean();
  const states = await loadCustomerOpenStatesMap(
    shopObjId,
    allDocs.map((d) => d._id),
  );
  let items = allDocs.map((d) =>
    toCustomerDto(
      d as CustomerDocument,
      computeEligibilityForCustomer(
        d as CustomerDocument,
        policy,
        states.get(d._id.toString()) ?? { openReceivables: [], unallocatedAdvancesMinor: [] },
        asOfDate,
      ),
    ),
  );

  if (options.hasDues) {
    items = items.filter((c) => c.grossOutstandingMinor > 0);
  }
  if (options.overdue) {
    items = items.filter((c) => c.isOverdue);
  }
  if (options.sort === 'highestBalance') {
    items.sort((a, b) => b.grossOutstandingMinor - a.grossOutstandingMinor);
  }

  const total = items.length;
  const skip = (page - 1) * limit;
  return {
    items: items.slice(skip, skip + limit),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getCustomerById(
  shopId: string,
  actorUserId: string,
  customerId: string,
): Promise<{
  customer: CustomerDto;
  duplicatePhoneMatches: DuplicateCustomerPhoneWarning[];
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');
  const customerObjId = assertObjectId(customerId, 'Customer');

  const doc = await CustomerModel.findOne({ _id: customerObjId, shopId: shopObjId }).lean();
  if (!doc) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const [policy, states, duplicatePhoneMatches] = await Promise.all([
    ensureShopCreditPolicy(shopObjId, actorObjId),
    loadCustomerOpenStatesMap(shopObjId, [customerObjId]),
    findDuplicateCustomerPhoneMatches({
      shopId: shopObjId,
      phone: doc.phone,
      excludeCustomerId: customerObjId,
    }),
  ]);

  const eligibility = computeEligibilityForCustomer(
    doc as CustomerDocument,
    policy,
    states.get(customerObjId.toString()) ?? { openReceivables: [], unallocatedAdvancesMinor: [] },
    todayIstDateOnly(),
  );

  return {
    customer: toCustomerDto(doc as CustomerDocument, eligibility, duplicatePhoneMatches),
    duplicatePhoneMatches,
  };
}

export async function getCustomerSummary(
  shopId: string,
  actorUserId: string,
  customerId: string,
): Promise<{
  id: string;
  customerCode: string;
  name: string;
  phone: string;
  status: CustomerDto['status'];
  credit: CustomerCreditEligibilityDto;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');
  const customerObjId = assertObjectId(customerId, 'Customer');

  const doc = await CustomerModel.findOne({ _id: customerObjId, shopId: shopObjId }).lean();
  if (!doc) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const [policy, states] = await Promise.all([
    ensureShopCreditPolicy(shopObjId, actorObjId),
    loadCustomerOpenStatesMap(shopObjId, [customerObjId]),
  ]);

  const credit = computeEligibilityForCustomer(
    doc as CustomerDocument,
    policy,
    states.get(customerObjId.toString()) ?? { openReceivables: [], unallocatedAdvancesMinor: [] },
    todayIstDateOnly(),
  );

  return {
    id: doc._id.toString(),
    customerCode: doc.customerCode,
    name: doc.name,
    phone: doc.phone,
    status: doc.status,
    credit,
  };
}

export async function getCustomerCreditSettings(
  shopId: string,
  actorUserId: string,
  customerId: string,
): Promise<{
  customerId: string;
  customerCode: string;
  status: CustomerDto['status'];
  creditEnabled: boolean;
  creditLimitMinor: number | null;
  creditPeriodDays: number | null;
  effectiveCreditLimitMinor: number | null;
  effectiveCreditPeriodDays: number;
  shopPolicy: ShopCreditPolicyDto;
  eligibility: CustomerCreditEligibilityDto;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');
  const customerObjId = assertObjectId(customerId, 'Customer');

  const doc = await CustomerModel.findOne({ _id: customerObjId, shopId: shopObjId }).lean();
  if (!doc) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }

  const [shopPolicy, states] = await Promise.all([
    ensureShopCreditPolicy(shopObjId, actorObjId),
    loadCustomerOpenStatesMap(shopObjId, [customerObjId]),
  ]);

  const eligibility = computeEligibilityForCustomer(
    doc as CustomerDocument,
    shopPolicy,
    states.get(customerObjId.toString()) ?? { openReceivables: [], unallocatedAdvancesMinor: [] },
    todayIstDateOnly(),
  );

  return {
    customerId: doc._id.toString(),
    customerCode: doc.customerCode,
    status: doc.status,
    creditEnabled: doc.creditEnabled,
    creditLimitMinor: doc.creditLimitMinor ?? null,
    creditPeriodDays: doc.creditPeriodDays ?? null,
    effectiveCreditLimitMinor: eligibility.effectiveCreditLimitMinor,
    effectiveCreditPeriodDays: eligibility.effectiveCreditPeriodDays,
    shopPolicy,
    eligibility,
  };
}

export async function updateCustomer(
  shopId: string,
  actorUserId: string,
  customerId: string,
  input: UpdateCustomerRequest,
): Promise<{
  customer: CustomerDto;
  duplicatePhoneMatches: DuplicateCustomerPhoneWarning[];
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');
  const customerObjId = assertObjectId(customerId, 'Customer');

  // Initialize default shop policy outside the transaction to avoid E11000 aborts.
  const policy = await ensureShopCreditPolicy(shopObjId, actorObjId);

  try {
    return await runInStrictTransaction(async (session) => {
      const existing = await lockCustomerInSession({
        shopId: shopObjId,
        customerId: customerObjId,
        session,
      });

      if (existing.status === 'ARCHIVED') {
        throw new AppError('Archived customers cannot be modified.', 409, 'CUSTOMER_ARCHIVED');
      }

      const updates: Record<string, unknown> = { updatedBy: actorObjId };
      if (input.name !== undefined) updates.name = input.name;
      if (input.phone !== undefined) updates.phone = input.phone;
      if (input.alternatePhone !== undefined) updates.alternatePhone = input.alternatePhone;
      if (input.email !== undefined) updates.email = input.email;
      if (input.gstin !== undefined) updates.gstin = input.gstin;
      if (input.segment !== undefined) updates.segment = input.segment;
      if (input.tags !== undefined) updates.tags = input.tags;
      if (input.preferredChannel !== undefined) updates.preferredChannel = input.preferredChannel;
      if (input.status !== undefined) updates.status = input.status;
      if (input.notes !== undefined) updates.notes = input.notes;
      if (input.address !== undefined) {
        if (input.address.houseOrShop !== undefined) {
          updates['address.houseOrShop'] = input.address.houseOrShop;
        }
        if (input.address.street !== undefined) updates['address.street'] = input.address.street;
        if (input.address.city !== undefined) updates['address.city'] = input.address.city;
        if (input.address.state !== undefined) updates['address.state'] = input.address.state;
        if (input.address.pincode !== undefined) updates['address.pincode'] = input.address.pincode;
      }

      const updated = await CustomerModel.findOneAndUpdate(
        { _id: customerObjId, shopId: shopObjId },
        { $set: updates },
        { returnDocument: 'after', runValidators: true, session },
      ).lean();

      if (!updated) {
        throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
      }

      const [states, duplicatePhoneMatches] = await Promise.all([
        loadCustomerOpenStatesMap(shopObjId, [customerObjId], session),
        findDuplicateCustomerPhoneMatches({
          shopId: shopObjId,
          phone: updated.phone,
          excludeCustomerId: customerObjId,
          session,
        }),
      ]);

      const eligibility = computeEligibilityForCustomer(
        updated as CustomerDocument,
        policy,
        states.get(customerObjId.toString()) ?? {
          openReceivables: [],
          unallocatedAdvancesMinor: [],
        },
        todayIstDateOnly(),
      );

      return {
        customer: toCustomerDto(updated as CustomerDocument, eligibility, duplicatePhoneMatches),
        duplicatePhoneMatches,
      };
    });
  } catch (error) {
    if (isDuplicateGstinError(error)) {
      throw new AppError(
        'A customer with this GSTIN already exists in your shop.',
        409,
        'DUPLICATE_GSTIN',
      );
    }
    throw error;
  }
}

export async function updateCustomerCreditLimit(
  shopId: string,
  actorUserId: string,
  customerId: string,
  input: UpdateCustomerCreditLimitRequest,
): Promise<{
  customer: CustomerDto;
  eligibility: CustomerCreditEligibilityDto;
}> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');
  const customerObjId = assertObjectId(customerId, 'Customer');

  // Initialize default shop policy outside the transaction to avoid E11000 aborts.
  const policy = await ensureShopCreditPolicy(shopObjId, actorObjId);

  return runInStrictTransaction(async (session) => {
    const existing = await lockCustomerInSession({
      shopId: shopObjId,
      customerId: customerObjId,
      session,
    });

    if (existing.status === 'ARCHIVED') {
      throw new AppError(
        'Archived customers cannot have credit settings modified.',
        409,
        'CUSTOMER_ARCHIVED',
      );
    }

    const previousLimitMinor = existing.creditLimitMinor ?? null;
    const previousCreditEnabled = existing.creditEnabled;
    const previousCreditPeriodDays = existing.creditPeriodDays ?? null;

    const newCreditEnabled = input.creditEnabled ?? previousCreditEnabled;
    const newLimitMinor =
      input.creditLimitMinor !== undefined ? input.creditLimitMinor : previousLimitMinor;
    const newCreditPeriodDays =
      input.creditPeriodDays !== undefined ? input.creditPeriodDays : previousCreditPeriodDays;

    const updates: Record<string, unknown> = { updatedBy: actorObjId };
    if (input.creditEnabled !== undefined) updates.creditEnabled = input.creditEnabled;
    if (input.creditLimitMinor !== undefined) updates.creditLimitMinor = input.creditLimitMinor;
    if (input.creditPeriodDays !== undefined) updates.creditPeriodDays = input.creditPeriodDays;

    const updated = await CustomerModel.findOneAndUpdate(
      { _id: customerObjId, shopId: shopObjId },
      { $set: updates },
      { returnDocument: 'after', runValidators: true, session },
    ).lean();

    if (!updated) {
      throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
    }

    // Persist append-only audit event atomically in the SAME transaction.
    await CustomerCreditLimitEventModel.create(
      [
        {
          shopId: shopObjId,
          customerId: customerObjId,
          previousLimitMinor,
          newLimitMinor,
          previousCreditEnabled,
          newCreditEnabled,
          previousCreditPeriodDays,
          newCreditPeriodDays,
          reason: input.reason,
          changedBy: actorObjId,
        },
      ],
      { session },
    );

    const states = await loadCustomerOpenStatesMap(shopObjId, [customerObjId], session);

    const eligibility = computeEligibilityForCustomer(
      updated as CustomerDocument,
      policy,
      states.get(customerObjId.toString()) ?? { openReceivables: [], unallocatedAdvancesMinor: [] },
      todayIstDateOnly(),
    );

    return {
      customer: toCustomerDto(updated as CustomerDocument, eligibility),
      eligibility,
    };
  });
}

export async function archiveCustomer(
  shopId: string,
  actorUserId: string,
  customerId: string,
): Promise<{ customer: CustomerDto }> {
  const shopObjId = assertObjectId(shopId, 'Shop');
  const actorObjId = assertObjectId(actorUserId, 'User');
  const customerObjId = assertObjectId(customerId, 'Customer');

  // Initialize default shop policy outside the transaction to avoid E11000 aborts.
  const policy = await ensureShopCreditPolicy(shopObjId, actorObjId);

  return runInStrictTransaction(async (session) => {
    // Acquire customer lock FIRST so concurrent credit sales / collections / advances
    // cannot slip in between eligibility check and archival commit.
    const existing = await lockCustomerInSession({
      shopId: shopObjId,
      customerId: customerObjId,
      session,
    });

    if (existing.status === 'ARCHIVED') {
      throw new AppError('Customer is already archived.', 409, 'CUSTOMER_ARCHIVED');
    }

    const states = await loadCustomerOpenStatesMap(shopObjId, [customerObjId], session);

    const openState = states.get(customerObjId.toString()) ?? {
      openReceivables: [],
      unallocatedAdvancesMinor: [],
    };
    const eligibility = computeEligibilityForCustomer(
      existing,
      policy,
      openState,
      todayIstDateOnly(),
    );

    // Approved Decision #6: block archival when outstanding receivable or advance is non-zero.
    assertCustomerArchivable({
      grossOutstandingMinor: eligibility.grossOutstandingMinor,
      unallocatedAdvanceMinor: eligibility.unallocatedAdvanceMinor,
    });

    const updated = await CustomerModel.findOneAndUpdate(
      { _id: customerObjId, shopId: shopObjId },
      { $set: { status: 'ARCHIVED', updatedBy: actorObjId } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean();

    if (!updated) {
      throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
    }

    return {
      customer: toCustomerDto(updated as CustomerDocument, eligibility),
    };
  });
}
