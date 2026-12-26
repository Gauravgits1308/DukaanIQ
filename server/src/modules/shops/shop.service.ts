import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type {
  CreateShopRequest,
  CreateShopResponse,
  OnboardingStatus,
  ShopDto,
  ShopMembershipSummary,
  ShopRole,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { getPermissionsForRole } from '../rbac/permissions.js';
import { toMembershipSummary, toShopDto } from './shop.mapper.js';
import { ShopModel, type ShopDocument } from './shop.model.js';
import { ShopMembershipModel, type ShopMembershipDocument } from './shopMembership.model.js';

function buildUniqueSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'shop'}-${suffix}`;
}

function isTransactionUnsupportedError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const candidate = error as Error & { code?: number; originalError?: unknown };
  const msg = candidate.message;
  if (
    msg.includes('Transaction numbers are only allowed on a replica set') ||
    msg.includes('does not support retryable writes') ||
    msg.includes('standalone') ||
    candidate.code === 20
  ) {
    return true;
  }
  return candidate.originalError ? isTransactionUnsupportedError(candidate.originalError) : false;
}

/**
 * Creates a Shop and its initial SHOP_OWNER membership atomically.
 * Uses a MongoDB multi-document transaction on replica sets, with a
 * compensating rollback fallback for standalone local MongoDB instances.
 */
export async function createShopWithOwner(
  ownerUserId: string,
  input: CreateShopRequest,
): Promise<CreateShopResponse> {
  const slug = buildUniqueSlug(input.name);
  const ownerObjectId = new mongoose.Types.ObjectId(ownerUserId);

  const shopPayload = {
    name: input.name,
    slug,
    ownerUserId: ownerObjectId,
    shopType: input.shopType,
    businessCategory: input.businessCategory,
    contactPhone: input.contactPhone,
    contactEmail: input.contactEmail ?? null,
    address: input.address,
    city: input.city,
    state: input.state,
    pincode: input.pincode,
    gstin: input.gstin ?? null,
    billingPreference: input.billingPreference,
    taxConfig: input.taxConfig,
    currency: 'INR' as const,
    openingHours: input.openingHours,
    weeklySchedule: input.weeklySchedule,
    onboardingStatus: 'COMPLETED' as const,
    status: 'ACTIVE' as const,
  };

  let createdShop: ShopDocument;
  let createdMembership: ShopMembershipDocument;

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const [shop] = await ShopModel.create([shopPayload], { session });
    if (!shop) {
      throw new Error('Failed to create shop record.');
    }
    const [membership] = await ShopMembershipModel.create(
      [
        {
          userId: ownerObjectId,
          shopId: shop._id,
          role: 'SHOP_OWNER',
          status: 'ACTIVE',
        },
      ],
      { session },
    );
    if (!membership) {
      throw new Error('Failed to create shop owner membership.');
    }
    await session.commitTransaction();
    createdShop = shop.toObject() as unknown as ShopDocument;
    createdMembership = membership.toObject() as unknown as ShopMembershipDocument;
  } catch (error) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }
    if (!isTransactionUnsupportedError(error)) {
      throw error;
    }

    // Standalone MongoDB fallback with explicit compensating rollback.
    const shop = await ShopModel.create(shopPayload);
    try {
      const membership = await ShopMembershipModel.create({
        userId: ownerObjectId,
        shopId: shop._id,
        role: 'SHOP_OWNER',
        status: 'ACTIVE',
      });
      createdShop = shop.toObject() as unknown as ShopDocument;
      createdMembership = membership.toObject() as unknown as ShopMembershipDocument;
    } catch (membershipError) {
      await ShopModel.deleteOne({ _id: shop._id });
      throw membershipError;
    }
  } finally {
    await session.endSession();
  }

  const role = createdMembership.role as ShopRole;
  return {
    shop: toShopDto(createdShop),
    membership: {
      id: createdMembership._id.toString(),
      userId: createdMembership.userId.toString(),
      shopId: createdMembership.shopId.toString(),
      role,
      status: createdMembership.status as 'ACTIVE' | 'REVOKED',
      permissions: getPermissionsForRole(role),
    },
  };
}

export async function listUserShops(userId: string): Promise<ShopMembershipSummary[]> {
  const memberships = (await ShopMembershipModel.find({
    userId,
    status: 'ACTIVE',
  })
    .sort({ createdAt: 1 })
    .lean()) as unknown as ShopMembershipDocument[];

  if (memberships.length === 0) {
    return [];
  }

  const shopIds = memberships.map((m) => m.shopId);
  const shops = (await ShopModel.find({
    _id: { $in: shopIds },
  }).lean()) as unknown as ShopDocument[];

  const shopMap = new Map(shops.map((s) => [s._id.toString(), s]));

  const summaries: ShopMembershipSummary[] = [];
  for (const membership of memberships) {
    const shop = shopMap.get(membership.shopId.toString());
    if (shop) {
      summaries.push(toMembershipSummary(membership, shop));
    }
  }
  return summaries;
}

export async function getShopForMember(
  shopId: string,
  membershipId: string,
): Promise<ShopMembershipSummary> {
  const [shop, membership] = (await Promise.all([
    ShopModel.findById(shopId).lean(),
    ShopMembershipModel.findById(membershipId).lean(),
  ])) as unknown as [ShopDocument | null, ShopMembershipDocument | null];

  if (!shop || !membership) {
    throw new AppError('Shop or membership not found.', 404, 'SHOP_NOT_FOUND');
  }

  return toMembershipSummary(membership, shop);
}

export async function updateShopOnboardingStatus(
  shopId: string,
  onboardingStatus: OnboardingStatus,
): Promise<ShopDto> {
  const updated = (await ShopModel.findByIdAndUpdate(
    shopId,
    { $set: { onboardingStatus } },
    { returnDocument: 'after', runValidators: true },
  ).lean()) as unknown as ShopDocument | null;

  if (!updated) {
    throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
  }

  return toShopDto(updated);
}
