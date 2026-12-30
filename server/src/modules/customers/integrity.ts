import mongoose, { type ClientSession } from 'mongoose';
import type { CustomerCounterPrefix } from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { assertSameShopDocument } from '../purchases/integrity.js';
import { formatCustomerDocNumber } from './calculations.js';
import { CustomerCounterModel } from './customerCounter.model.js';
import { CustomerModel, type CustomerDocument } from './customer.model.js';
import { CustomerPaymentModel, type CustomerPaymentDocument } from './customerPayment.model.js';
import {
  CustomerReceivableModel,
  type CustomerReceivableDocument,
} from './customerReceivable.model.js';

export { assertSameShopDocument };

/**
 * Acquires a document-level transactional write lock on a Customer record by
 * incrementing its non-financial `creditGuardVersion` field inside a strict session.
 *
 * Serializes concurrent credit checkouts, payments, allocations, returns, reversals,
 * and archival requests for the same customer without storing a mutable cached balance.
 * Throws 404/NOT_FOUND if the customer does not exist in `shopId` (no cross-tenant leak).
 */
export async function lockCustomerInSession(args: {
  shopId: string | mongoose.Types.ObjectId;
  customerId: string | mongoose.Types.ObjectId;
  session: ClientSession;
}): Promise<CustomerDocument> {
  if (!args.session.inTransaction()) {
    throw new AppError(
      'Customer lock must execute inside an active MongoDB transaction.',
      500,
      'TRANSACTIONS_REQUIRED',
    );
  }
  const locked = await CustomerModel.findOneAndUpdate(
    { _id: args.customerId, shopId: args.shopId },
    { $inc: { creditGuardVersion: 1 } },
    { session: args.session, returnDocument: 'after' },
  ).exec();

  if (!locked) {
    throw new AppError('Customer not found in this shop.', 404, 'NOT_FOUND');
  }
  return locked;
}

/**
 * Atomically increments a shop-scoped CustomerCounter inside a strict transaction
 * and returns the formatted document number (`CUST-00001`, `REC-2627-000001`, etc.).
 */
export async function nextCustomerDocNumber(args: {
  shopId: string | mongoose.Types.ObjectId;
  financialYear: string;
  prefix: CustomerCounterPrefix;
  session: ClientSession;
}): Promise<string> {
  if (!args.session.inTransaction()) {
    throw new AppError(
      'Customer document numbering must execute inside an active MongoDB transaction.',
      500,
      'TRANSACTIONS_REQUIRED',
    );
  }
  const doc = await CustomerCounterModel.findOneAndUpdate(
    { shopId: args.shopId, financialYear: args.financialYear, prefix: args.prefix },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session: args.session },
  ).exec();

  if (!doc) {
    throw new Error(`Failed to increment customer counter for prefix ${args.prefix}.`);
  }
  return formatCustomerDocNumber(args.prefix, args.financialYear, doc.seq);
}

/**
 * Verifies that every referenced receivable belongs to both `shopId` and `customerId`.
 */
export async function assertReceivablesOwnedByCustomer(args: {
  shopId: string | mongoose.Types.ObjectId;
  customerId: string | mongoose.Types.ObjectId;
  receivableIds: ReadonlyArray<string | mongoose.Types.ObjectId>;
  session?: ClientSession;
}): Promise<CustomerReceivableDocument[]> {
  const uniqueIds = [...new Set(args.receivableIds.map((id) => id.toString()))];
  if (uniqueIds.length === 0) return [];

  const docs = await CustomerReceivableModel.find(
    {
      _id: { $in: uniqueIds.map((id) => new mongoose.Types.ObjectId(id)) },
      shopId: args.shopId,
      customerId: args.customerId,
    },
    null,
    args.session ? { session: args.session } : undefined,
  ).exec();

  if (docs.length !== uniqueIds.length) {
    throw new AppError(
      'One or more receivables do not belong to this customer and shop.',
      404,
      'NOT_FOUND',
    );
  }
  return docs;
}

/**
 * Verifies that a customer payment belongs strictly to `shopId` and `customerId`.
 */
export async function assertCustomerPaymentOwnedByCustomer(args: {
  shopId: string | mongoose.Types.ObjectId;
  customerId: string | mongoose.Types.ObjectId;
  paymentId: string | mongoose.Types.ObjectId;
  session?: ClientSession;
}): Promise<CustomerPaymentDocument> {
  const doc = await CustomerPaymentModel.findOne(
    { _id: args.paymentId, shopId: args.shopId, customerId: args.customerId },
    null,
    args.session ? { session: args.session } : undefined,
  ).exec();

  if (!doc) {
    throw new AppError('Customer payment not found for this customer and shop.', 404, 'NOT_FOUND');
  }
  return doc;
}

export interface DuplicateCustomerPhoneWarning {
  id: string;
  customerCode: string;
  name: string;
  phone: string;
  status: 'ACTIVE' | 'ON_HOLD' | 'ARCHIVED';
}

/**
 * Non-unique phone lookup returning existing customers in the same shop sharing
 * the given mobile number so the API/UI can surface duplicate-contact warnings.
 */
export async function findDuplicateCustomerPhoneMatches(args: {
  shopId: string | mongoose.Types.ObjectId;
  phone: string;
  excludeCustomerId?: string | mongoose.Types.ObjectId;
  session?: ClientSession;
}): Promise<DuplicateCustomerPhoneWarning[]> {
  const query: Record<string, unknown> = {
    shopId: args.shopId,
    phone: args.phone,
  };
  if (args.excludeCustomerId) {
    query._id = { $ne: args.excludeCustomerId };
  }

  const matches = await CustomerModel.find(
    query,
    { _id: 1, customerCode: 1, name: 1, phone: 1, status: 1 },
    args.session ? { session: args.session } : undefined,
  ).lean();

  return matches.map((m) => ({
    id: m._id.toString(),
    customerCode: m.customerCode,
    name: m.name,
    phone: m.phone,
    status: m.status,
  }));
}
