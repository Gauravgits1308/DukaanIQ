import type { ShopDto, ShopMembershipSummary, ShopRole } from '@dukaaniq/contracts';
import { getPermissionsForRole } from '../rbac/permissions.js';
import type { ShopDocument } from './shop.model.js';
import type { ShopMembershipDocument } from './shopMembership.model.js';

export function toShopDto(doc: ShopDocument): ShopDto {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    ownerUserId: doc.ownerUserId.toString(),
    shopType: doc.shopType as ShopDto['shopType'],
    businessCategory: doc.businessCategory as ShopDto['businessCategory'],
    contactPhone: doc.contactPhone,
    contactEmail: doc.contactEmail ?? null,
    address: doc.address,
    city: doc.city,
    state: doc.state,
    pincode: doc.pincode,
    gstin: doc.gstin ?? null,
    billingPreference: doc.billingPreference as ShopDto['billingPreference'],
    taxConfig: doc.taxConfig as ShopDto['taxConfig'],
    currency: 'INR',
    openingHours: doc.openingHours,
    weeklySchedule: doc.weeklySchedule,
    onboardingStatus: doc.onboardingStatus as ShopDto['onboardingStatus'],
    status: doc.status as ShopDto['status'],
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toMembershipSummary(
  membership: ShopMembershipDocument,
  shop: ShopDocument,
): ShopMembershipSummary {
  const role = membership.role as ShopRole;
  return {
    membershipId: membership._id.toString(),
    shopId: shop._id.toString(),
    role,
    status: membership.status as ShopMembershipSummary['status'],
    permissions: getPermissionsForRole(role),
    shop: toShopDto(shop),
  };
}
