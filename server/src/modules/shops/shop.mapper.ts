import {
  DEFAULT_SHOP_BILLING_SETTINGS,
  DEFAULT_SHOP_INVENTORY_SETTINGS,
  DEFAULT_SHOP_REGIONAL_SETTINGS,
  READ_ONLY_INVOICE_PREFIXES,
  type ShopDto,
  type ShopMembershipSummary,
  type ShopRole,
  type ShopSettingsDto,
} from '@dukaaniq/contracts';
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

export function toShopSettingsDto(doc: ShopDocument): ShopSettingsDto {
  const regional = doc.regionalSettings;
  const billing = doc.billingSettings;
  const inventory = doc.inventorySettings;

  return {
    id: doc._id.toString(),
    slug: doc.slug,
    profile: {
      name: doc.name,
      shopType: doc.shopType as ShopDto['shopType'],
      businessCategory: doc.businessCategory as ShopDto['businessCategory'],
      contactPhone: doc.contactPhone,
      contactEmail: doc.contactEmail ?? null,
      address: doc.address,
      city: doc.city,
      state: doc.state,
      pincode: doc.pincode,
      gstin: doc.gstin ?? null,
      openingHours: doc.openingHours,
      weeklySchedule: doc.weeklySchedule,
    },
    regionalSettings: {
      currency: DEFAULT_SHOP_REGIONAL_SETTINGS.currency,
      timezone: DEFAULT_SHOP_REGIONAL_SETTINGS.timezone,
      dateFormat: DEFAULT_SHOP_REGIONAL_SETTINGS.dateFormat,
      numberFormat: DEFAULT_SHOP_REGIONAL_SETTINGS.numberFormat,
      defaultLanguage:
        regional?.defaultLanguage === 'hi' ? 'hi' : DEFAULT_SHOP_REGIONAL_SETTINGS.defaultLanguage,
    },
    billingPreferences: {
      billingPreference: doc.billingPreference as ShopDto['billingPreference'],
      taxConfig: doc.taxConfig as ShopDto['taxConfig'],
      invoiceDisplayName:
        billing?.invoiceDisplayName ?? DEFAULT_SHOP_BILLING_SETTINGS.invoiceDisplayName,
      invoiceFooter: billing?.invoiceFooter ?? DEFAULT_SHOP_BILLING_SETTINGS.invoiceFooter,
      showGstinOnInvoice:
        typeof billing?.showGstinOnInvoice === 'boolean'
          ? billing.showGstinOnInvoice
          : DEFAULT_SHOP_BILLING_SETTINGS.showGstinOnInvoice,
      showPhoneOnInvoice:
        typeof billing?.showPhoneOnInvoice === 'boolean'
          ? billing.showPhoneOnInvoice
          : DEFAULT_SHOP_BILLING_SETTINGS.showPhoneOnInvoice,
    },
    inventorySettings: {
      defaultLowStockThresholdMilli:
        typeof inventory?.defaultLowStockThresholdMilli === 'number'
          ? inventory.defaultLowStockThresholdMilli
          : DEFAULT_SHOP_INVENTORY_SETTINGS.defaultLowStockThresholdMilli,
      expiryTrackingEnabled:
        typeof inventory?.expiryTrackingEnabled === 'boolean'
          ? inventory.expiryTrackingEnabled
          : DEFAULT_SHOP_INVENTORY_SETTINGS.expiryTrackingEnabled,
      expiryHintLeadDays:
        typeof inventory?.expiryHintLeadDays === 'number'
          ? inventory.expiryHintLeadDays
          : DEFAULT_SHOP_INVENTORY_SETTINGS.expiryHintLeadDays,
    },
    constraints: {
      invoicePrefixes: [...READ_ONLY_INVOICE_PREFIXES],
      negativeStockAllowed: false,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      dateFormat: 'DD/MM/YYYY',
    },
    updatedAt: doc.updatedAt.toISOString(),
  };
}
