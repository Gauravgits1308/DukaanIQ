import mongoose, { type ClientSession, type Model } from 'mongoose';
import { AppError } from '../../shared/errors/AppError.js';
import { ProductModel } from '../inventory/product.model.js';
import { SupplierModel } from './supplier.model.js';

/**
 * Verifies a referenced document belongs to the given shopId (tenant isolation).
 * Throws 404/NOT_FOUND when missing or owned by another shop so cross-tenant existence is never leaked.
 */
export async function assertSameShopDocument<T>(args: {
  model: Model<T>;
  id: string | mongoose.Types.ObjectId;
  shopId: string | mongoose.Types.ObjectId;
  label: string;
  session?: ClientSession;
}): Promise<T> {
  const doc = await args.model
    .findOne(
      { _id: args.id, shopId: args.shopId } as Record<string, unknown>,
      null,
      args.session ? { session: args.session } : undefined,
    )
    .exec();

  if (!doc) {
    throw new AppError(`${args.label} not found in this shop.`, 404, 'NOT_FOUND');
  }
  return doc;
}

/**
 * Ensures supplierId and every referenced productId belong strictly to shopId.
 */
export async function assertSupplierAndProductsOwnedByShop(args: {
  shopId: string | mongoose.Types.ObjectId;
  supplierId: string | mongoose.Types.ObjectId;
  productIds: ReadonlyArray<string | mongoose.Types.ObjectId>;
  session?: ClientSession;
}): Promise<void> {
  const supplier = await SupplierModel.findOne(
    { _id: args.supplierId, shopId: args.shopId },
    { _id: 1, isArchived: 1, status: 1 },
    args.session ? { session: args.session } : undefined,
  ).lean();

  if (!supplier) {
    throw new AppError('Supplier not found in this shop.', 404, 'NOT_FOUND');
  }

  const uniqueProductIds = [...new Set(args.productIds.map((id) => id.toString()))];
  if (uniqueProductIds.length === 0) return;

  const foundCount = await ProductModel.countDocuments(
    {
      _id: { $in: uniqueProductIds.map((id) => new mongoose.Types.ObjectId(id)) },
      shopId: args.shopId,
    },
    args.session ? { session: args.session } : undefined,
  );

  if (foundCount !== uniqueProductIds.length) {
    throw new AppError('One or more products do not belong to this shop.', 404, 'NOT_FOUND');
  }
}

export interface DuplicatePhoneWarning {
  supplierId: string;
  businessName: string;
  phone: string;
}

/**
 * Approved decision: supplier phone numbers are NOT strictly unique.
 * Returns existing non-archived suppliers sharing the same phone within the shop
 * so the UI/API can emit a duplicate-contact warning.
 */
export async function findDuplicateSupplierPhoneMatches(args: {
  shopId: string | mongoose.Types.ObjectId;
  phone: string;
  excludeSupplierId?: string | mongoose.Types.ObjectId;
  session?: ClientSession;
}): Promise<DuplicatePhoneWarning[]> {
  const query: Record<string, unknown> = {
    shopId: args.shopId,
    phone: args.phone,
    isArchived: false,
  };
  if (args.excludeSupplierId) {
    query._id = { $ne: args.excludeSupplierId };
  }

  const matches = await SupplierModel.find(
    query,
    { _id: 1, businessName: 1, phone: 1 },
    args.session ? { session: args.session } : undefined,
  ).lean();

  return matches.map((m) => ({
    supplierId: m._id.toString(),
    businessName: m.businessName,
    phone: m.phone,
  }));
}
