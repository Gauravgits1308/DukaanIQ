import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { shopSettingsDtoSchema } from '@dukaaniq/contracts';
import { createApp } from '../src/app.js';
import { ShopModel } from '../src/modules/shops/shop.model.js';
import { ShopMembershipModel } from '../src/modules/shops/shopMembership.model.js';
import {
  AuditLogModel,
  findSensitiveAuditMetadataKey,
} from '../src/modules/staff/auditLog.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

const app = createApp();
let replSet: MongoMemoryReplSet;

async function registerUser(email: string, name: string, phone: string) {
  const res = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    phone,
    password: 'Password@123',
    acceptTerms: true,
  });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken as string,
    userId: res.body.user.id as string,
  };
}

async function seedShop(prefix: 'a' | 'b') {
  const n = prefix === 'a' ? '1' : '2';
  const owner = await registerUser(
    `p22a-owner-${prefix}@example.com`,
    `Owner ${prefix.toUpperCase()}`,
    `96660000${n}1`,
  );
  const manager = await registerUser(
    `p22a-mgr-${prefix}@example.com`,
    `Manager ${prefix.toUpperCase()}`,
    `96660000${n}2`,
  );
  const cashier = await registerUser(
    `p22a-cash-${prefix}@example.com`,
    `Cashier ${prefix.toUpperCase()}`,
    `96660000${n}3`,
  );

  const shopRes = await request(app)
    .post('/api/v1/shops')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: `Settings Shop ${prefix.toUpperCase()}`,
      shopType: 'KIRANA_GENERAL',
      businessCategory: 'GROCERIES_STAPLES',
      contactPhone: `96660001${n}1`,
      address: '12 Gandhi Bazaar',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      taxConfig: 'NON_GST',
    });
  expect(shopRes.status).toBe(201);
  const shopId = shopRes.body.shop.id as string;

  await ShopMembershipModel.create([
    {
      userId: new mongoose.Types.ObjectId(manager.userId),
      shopId: new mongoose.Types.ObjectId(shopId),
      role: 'MANAGER',
      status: 'ACTIVE',
    },
    {
      userId: new mongoose.Types.ObjectId(cashier.userId),
      shopId: new mongoose.Types.ObjectId(shopId),
      role: 'CASHIER',
      status: 'ACTIVE',
    },
  ]);

  return { shopId, owner, manager, cashier };
}

describe('Phase 22A — Persistent Shop Settings Backend', () => {
  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
    await Promise.all([
      UserModel.init(),
      ShopModel.init(),
      ShopMembershipModel.init(),
      AuditLogModel.init(),
    ]);
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      ShopModel.deleteMany({}),
      ShopMembershipModel.collection.deleteMany({}),
      AuditLogModel.collection.deleteMany({}),
    ]);
  });

  it('enforces Owner-only PATCH, allows shop members to GET safe settings, blocks cross-shop and suspended shops', async () => {
    const shopA = await seedShop('a');
    const shopB = await seedShop('b');

    // All active members may GET safe non-secret settings
    for (const actor of [shopA.owner, shopA.manager, shopA.cashier]) {
      const getRes = await request(app)
        .get(`/api/v1/shops/${shopA.shopId}/settings`)
        .set('Authorization', `Bearer ${actor.token}`);
      expect(getRes.status).toBe(200);
      const parsed = shopSettingsDtoSchema.parse(getRes.body.settings);
      expect(parsed.constraints.invoicePrefixes).toEqual(['INV', 'BOS', 'SAL', 'RET']);
      expect(parsed.constraints.negativeStockAllowed).toBe(false);
      expect(parsed.regionalSettings).toEqual({
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        dateFormat: 'DD/MM/YYYY',
        numberFormat: 'en-IN',
        defaultLanguage: 'en',
      });
    }

    // Manager & Cashier denied PATCH (Owner-only shop.update)
    for (const actor of [shopA.manager, shopA.cashier]) {
      const patchRes = await request(app)
        .patch(`/api/v1/shops/${shopA.shopId}/settings`)
        .set('Authorization', `Bearer ${actor.token}`)
        .send({ name: 'Hijacked Name' });
      expect(patchRes.status).toBe(403);
    }

    // Cross-shop GET & PATCH rejected
    const crossGet = await request(app)
      .get(`/api/v1/shops/${shopB.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(crossGet.status).toBe(403);

    const crossPatch = await request(app)
      .patch(`/api/v1/shops/${shopB.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({ name: 'Cross Shop Edit' });
    expect(crossPatch.status).toBe(403);

    // Suspended shop blocked
    await ShopModel.updateOne({ _id: shopA.shopId }, { $set: { status: 'SUSPENDED' } });
    const suspendedGet = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(suspendedGet.status).toBe(403);
    expect(suspendedGet.body.error.code).toBe('SHOP_SUSPENDED');
  });

  it('rejects invalid values, protected/unknown fields, and preserves defaults on legacy pre-22A shop documents', async () => {
    const shopA = await seedShop('a');

    // Simulate an older pre-22A Shop document missing additive sub-objects
    await ShopModel.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(shopA.shopId) },
      { $unset: { regionalSettings: '', billingSettings: '', inventorySettings: '' } },
    );

    const legacyGet = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(legacyGet.status).toBe(200);
    expect(legacyGet.body.settings.regionalSettings.defaultLanguage).toBe('en');
    expect(legacyGet.body.settings.billingPreferences.showGstinOnInvoice).toBe(true);
    expect(legacyGet.body.settings.inventorySettings).toEqual({
      defaultLowStockThresholdMilli: 5000,
      expiryTrackingEnabled: false,
      expiryHintLeadDays: 30,
    });

    // Reject invalid inputs
    const invalidPayloads = [
      { contactPhone: '12345' },
      { pincode: '012345' },
      { gstin: 'INVALID-GSTIN' },
      { contactEmail: 'not-an-email' },
      { regionalSettings: { defaultLanguage: 'fr' } },
      { inventorySettings: { defaultLowStockThresholdMilli: -1 } },
      { inventorySettings: { expiryHintLeadDays: 0 } },
    ];
    for (const payload of invalidPayloads) {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopA.shopId}/settings`)
        .set('Authorization', `Bearer ${shopA.owner.token}`)
        .send(payload);
      expect(res.status).toBe(400);
    }

    // Reject protected / unknown / read-only fields (.strict())
    const forbiddenPayloads = [
      { status: 'SUSPENDED' },
      { ownerUserId: new mongoose.Types.ObjectId().toString() },
      { slug: 'new-slug' },
      { onboardingStatus: 'INCOMPLETE' },
      { currency: 'USD' },
      { timezone: 'UTC' },
      { invoicePrefixes: ['CUSTOM'] },
      { negativeStockAllowed: true },
      { regionalSettings: { timezone: 'UTC' } },
      { billingSettings: { invoicePrefix: 'XYZ' } },
      { inventorySettings: { negativeStockAllowed: true } },
    ];
    for (const payload of forbiddenPayloads) {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopA.shopId}/settings`)
        .set('Authorization', `Bearer ${shopA.owner.token}`)
        .send(payload);
      expect(res.status).toBe(400);
    }
  });

  it('supports partial updates without clobbering sibling fields, emits distinct sanitized AuditLog events, handles no-op, and rolls back on audit failure', async () => {
    const shopA = await seedShop('a');

    // 1. Ordinary partial update
    const r1 = await request(app)
      .patch(`/api/v1/shops/${shopA.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({
        billingSettings: { invoiceFooter: 'Thank you for shopping!' },
        regionalSettings: { defaultLanguage: 'hi' },
        inventorySettings: { expiryTrackingEnabled: true },
      });
    expect(r1.status).toBe(200);
    expect(r1.body.changed).toBe(true);
    expect(r1.body.settings.billingPreferences.invoiceFooter).toBe('Thank you for shopping!');
    expect(r1.body.settings.billingPreferences.showGstinOnInvoice).toBe(true); // preserved
    expect(r1.body.settings.regionalSettings.defaultLanguage).toBe('hi');
    expect(r1.body.settings.inventorySettings).toEqual({
      defaultLowStockThresholdMilli: 5000, // preserved
      expiryTrackingEnabled: true,
      expiryHintLeadDays: 30, // preserved
    });

    // No-op update writes zero additional audit entries
    const noop = await request(app)
      .patch(`/api/v1/shops/${shopA.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({ regionalSettings: { defaultLanguage: 'hi' } });
    expect(noop.status).toBe(200);
    expect(noop.body.changed).toBe(false);

    // 2. Tax config & GSTIN update emits SHOP_TAX_CONFIG_UPDATED
    const r2 = await request(app)
      .patch(`/api/v1/shops/${shopA.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({
        taxConfig: 'GST_REGULAR',
        gstin: '27aabcu9603r1zm',
      });
    expect(r2.status).toBe(200);
    expect(r2.body.settings.billingPreferences.taxConfig).toBe('GST_REGULAR');
    expect(r2.body.settings.profile.gstin).toBe('27AABCU9603R1ZM');

    const logs = await AuditLogModel.find({ shopId: shopA.shopId }).sort({ createdAt: 1 }).lean();
    expect(logs).toHaveLength(2);
    expect(logs[0]!.action).toBe('SHOP_SETTINGS_UPDATED');
    expect(logs[0]!.targetType).toBe('SHOP');
    expect(logs[0]!.metadata).toEqual({
      changedFields: [
        'regionalSettings.defaultLanguage',
        'billingSettings.invoiceFooter',
        'inventorySettings.expiryTrackingEnabled',
      ],
      updatedSections: ['billing', 'inventory', 'regional'],
    });
    expect(logs[1]!.action).toBe('SHOP_TAX_CONFIG_UPDATED');
    expect(logs[1]!.targetType).toBe('SHOP');
    expect(logs[1]!.metadata).toEqual({
      changedFields: ['taxConfig', 'gstin'],
      previousTaxConfig: 'NON_GST',
      newTaxConfig: 'GST_REGULAR',
      gstinChanged: true,
    });
    for (const log of logs) {
      expect(findSensitiveAuditMetadataKey(log.metadata)).toBeNull();
    }

    // 3. Transaction rollback if AuditLog write fails
    const auditSpy = vi
      .spyOn(AuditLogModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated audit failure'));

    const failRes = await request(app)
      .patch(`/api/v1/shops/${shopA.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`)
      .send({ name: 'Should Roll Back' });
    expect(failRes.status).toBe(500);
    auditSpy.mockRestore();

    const afterRollback = await request(app)
      .get(`/api/v1/shops/${shopA.shopId}/settings`)
      .set('Authorization', `Bearer ${shopA.owner.token}`);
    expect(afterRollback.body.settings.profile.name).toBe('Settings Shop A');
  });
});
