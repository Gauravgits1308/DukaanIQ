import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type {
  CreateShopRequest,
  CreateShopResponse,
  OnboardingStatus,
  ShopDto,
  ShopMembershipSummary,
  ShopRole,
  ShopSettingsDto,
  UpdateShopSettingsRequest,
  UpdateShopSettingsResponse,
} from '@dukaaniq/contracts';
import { AppError } from '../../shared/errors/AppError.js';
import { runInStrictTransaction } from '../inventory/inventory.service.js';
import { getPermissionsForRole } from '../rbac/permissions.js';
import { AuditLogModel } from '../staff/auditLog.model.js';
import { toMembershipSummary, toShopDto, toShopSettingsDto } from './shop.mapper.js';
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

// --- Phase 22A: Persistent Shop Settings ---

export async function getShopSettings(shopId: string): Promise<ShopSettingsDto> {
  const shop = (await ShopModel.findById(shopId).lean()) as unknown as ShopDocument | null;
  if (!shop) {
    throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
  }
  return toShopSettingsDto(shop);
}

const TAX_AUDIT_FIELDS = new Set(['taxConfig', 'gstin']);

export async function updateShopSettings(
  shopId: string,
  actorUserId: string,
  input: UpdateShopSettingsRequest,
  requestId?: string,
): Promise<UpdateShopSettingsResponse> {
  const shopObjId = new mongoose.Types.ObjectId(shopId);
  const actorObjId = new mongoose.Types.ObjectId(actorUserId);

  return runInStrictTransaction(async (session) => {
    const existing = (await ShopModel.findById(shopObjId, null, {
      session,
    }).lean()) as unknown as ShopDocument | null;

    if (!existing) {
      throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
    }

    const currentDto = toShopSettingsDto(existing);
    const setPayload: Record<string, unknown> = {};
    const changedFields: string[] = [];
    const updatedSections = new Set<string>();

    const recordChange = (
      dbPath: string,
      auditKey: string,
      section: string,
      prevVal: unknown,
      nextVal: unknown,
    ) => {
      if (prevVal === nextVal) return;
      setPayload[dbPath] = nextVal;
      changedFields.push(auditKey);
      updatedSections.add(section);
    };

    // Profile fields
    if (input.name !== undefined) {
      recordChange('name', 'name', 'profile', currentDto.profile.name, input.name);
    }
    if (input.shopType !== undefined) {
      recordChange('shopType', 'shopType', 'profile', currentDto.profile.shopType, input.shopType);
    }
    if (input.businessCategory !== undefined) {
      recordChange(
        'businessCategory',
        'businessCategory',
        'profile',
        currentDto.profile.businessCategory,
        input.businessCategory,
      );
    }
    if (input.contactPhone !== undefined) {
      recordChange(
        'contactPhone',
        'contactPhone',
        'profile',
        currentDto.profile.contactPhone,
        input.contactPhone,
      );
    }
    if (input.contactEmail !== undefined) {
      recordChange(
        'contactEmail',
        'contactEmail',
        'profile',
        currentDto.profile.contactEmail,
        input.contactEmail,
      );
    }
    if (input.address !== undefined) {
      recordChange('address', 'address', 'profile', currentDto.profile.address, input.address);
    }
    if (input.city !== undefined) {
      recordChange('city', 'city', 'profile', currentDto.profile.city, input.city);
    }
    if (input.state !== undefined) {
      recordChange('state', 'state', 'profile', currentDto.profile.state, input.state);
    }
    if (input.pincode !== undefined) {
      recordChange('pincode', 'pincode', 'profile', currentDto.profile.pincode, input.pincode);
    }
    if (input.openingHours !== undefined) {
      recordChange(
        'openingHours',
        'openingHours',
        'profile',
        currentDto.profile.openingHours,
        input.openingHours,
      );
    }
    if (input.weeklySchedule !== undefined) {
      recordChange(
        'weeklySchedule',
        'weeklySchedule',
        'profile',
        currentDto.profile.weeklySchedule,
        input.weeklySchedule,
      );
    }

    // Tax & GST fields (emit SHOP_TAX_CONFIG_UPDATED)
    if (input.taxConfig !== undefined) {
      recordChange(
        'taxConfig',
        'taxConfig',
        'billing',
        currentDto.billingPreferences.taxConfig,
        input.taxConfig,
      );
    }
    if (input.gstin !== undefined) {
      recordChange('gstin', 'gstin', 'billing', currentDto.profile.gstin, input.gstin);
    }

    // Billing preferences
    if (input.billingPreference !== undefined) {
      recordChange(
        'billingPreference',
        'billingPreference',
        'billing',
        currentDto.billingPreferences.billingPreference,
        input.billingPreference,
      );
    }
    if (input.regionalSettings?.defaultLanguage !== undefined) {
      recordChange(
        'regionalSettings.defaultLanguage',
        'regionalSettings.defaultLanguage',
        'regional',
        currentDto.regionalSettings.defaultLanguage,
        input.regionalSettings.defaultLanguage,
      );
    }
    if (input.billingSettings?.invoiceDisplayName !== undefined) {
      recordChange(
        'billingSettings.invoiceDisplayName',
        'billingSettings.invoiceDisplayName',
        'billing',
        currentDto.billingPreferences.invoiceDisplayName,
        input.billingSettings.invoiceDisplayName,
      );
    }
    if (input.billingSettings?.invoiceFooter !== undefined) {
      recordChange(
        'billingSettings.invoiceFooter',
        'billingSettings.invoiceFooter',
        'billing',
        currentDto.billingPreferences.invoiceFooter,
        input.billingSettings.invoiceFooter,
      );
    }
    if (input.billingSettings?.showGstinOnInvoice !== undefined) {
      recordChange(
        'billingSettings.showGstinOnInvoice',
        'billingSettings.showGstinOnInvoice',
        'billing',
        currentDto.billingPreferences.showGstinOnInvoice,
        input.billingSettings.showGstinOnInvoice,
      );
    }
    if (input.billingSettings?.showPhoneOnInvoice !== undefined) {
      recordChange(
        'billingSettings.showPhoneOnInvoice',
        'billingSettings.showPhoneOnInvoice',
        'billing',
        currentDto.billingPreferences.showPhoneOnInvoice,
        input.billingSettings.showPhoneOnInvoice,
      );
    }

    // Inventory preferences
    if (input.inventorySettings?.defaultLowStockThresholdMilli !== undefined) {
      recordChange(
        'inventorySettings.defaultLowStockThresholdMilli',
        'inventorySettings.defaultLowStockThresholdMilli',
        'inventory',
        currentDto.inventorySettings.defaultLowStockThresholdMilli,
        input.inventorySettings.defaultLowStockThresholdMilli,
      );
    }
    if (input.inventorySettings?.expiryTrackingEnabled !== undefined) {
      recordChange(
        'inventorySettings.expiryTrackingEnabled',
        'inventorySettings.expiryTrackingEnabled',
        'inventory',
        currentDto.inventorySettings.expiryTrackingEnabled,
        input.inventorySettings.expiryTrackingEnabled,
      );
    }
    if (input.inventorySettings?.expiryHintLeadDays !== undefined) {
      recordChange(
        'inventorySettings.expiryHintLeadDays',
        'inventorySettings.expiryHintLeadDays',
        'inventory',
        currentDto.inventorySettings.expiryHintLeadDays,
        input.inventorySettings.expiryHintLeadDays,
      );
    }

    if (changedFields.length === 0) {
      return { settings: currentDto, changed: false };
    }

    const updated = (await ShopModel.findByIdAndUpdate(
      shopObjId,
      { $set: setPayload },
      { session, returnDocument: 'after', runValidators: true },
    ).lean()) as unknown as ShopDocument | null;

    if (!updated) {
      throw new AppError('Shop not found.', 404, 'SHOP_NOT_FOUND');
    }

    const taxFields = changedFields.filter((f) => TAX_AUDIT_FIELDS.has(f));
    const generalFields = changedFields.filter((f) => !TAX_AUDIT_FIELDS.has(f));
    const auditDocs: Array<Record<string, unknown>> = [];

    if (generalFields.length > 0) {
      auditDocs.push({
        shopId: shopObjId,
        actorUserId: actorObjId,
        action: 'SHOP_SETTINGS_UPDATED',
        targetType: 'SHOP',
        targetId: shopObjId,
        metadata: {
          changedFields: generalFields,
          updatedSections: [...updatedSections].sort(),
        },
        requestId: requestId ?? null,
      });
    }

    if (taxFields.length > 0) {
      auditDocs.push({
        shopId: shopObjId,
        actorUserId: actorObjId,
        action: 'SHOP_TAX_CONFIG_UPDATED',
        targetType: 'SHOP',
        targetId: shopObjId,
        metadata: {
          changedFields: taxFields,
          previousTaxConfig: currentDto.billingPreferences.taxConfig,
          newTaxConfig: updated.taxConfig,
          gstinChanged: taxFields.includes('gstin'),
        },
        requestId: requestId ?? null,
      });
    }

    await AuditLogModel.create(auditDocs, { session });

    return {
      settings: toShopSettingsDto(updated),
      changed: true,
    };
  });
}
