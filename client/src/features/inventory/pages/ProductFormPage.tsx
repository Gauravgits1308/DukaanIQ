import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import type { GstSlab, ProductVariantInput } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Icon } from '../../../components/ui/Icon';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useShopSettingsQuery } from '../../settings/hooks/useShopSettings';
import {
  createProductApi,
  getProductApi,
  listCategoriesApi,
  listUnitsApi,
  updateProductApi,
} from '../api/inventoryApi';
import { InventorySubNav } from '../components/InventorySubNav';
import { useInventoryBasePath } from '../hooks/useInventoryBasePath';

function rupeesToPaise(value: string): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return -1;
  return Math.round(num * 100);
}

function paiseToRupeesString(paise: number): string {
  return (paise / 100).toFixed(2);
}

interface VariantDraft {
  name: string;
  sku: string;
  barcode: string;
  mrpRupees: string;
  sellRupees: string;
  purchaseRupees: string;
}

export function ProductFormPage() {
  const { t } = useTranslation('inventory');
  const { shopId = '', productId } = useParams<{ shopId: string; productId?: string }>();
  const basePath = useInventoryBasePath();
  const isEdit = Boolean(productId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [description, setDescription] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [unitId, setUnitId] = useState('');
  const [mrpRupees, setMrpRupees] = useState('');
  const [sellRupees, setSellRupees] = useState('');
  const [purchaseRupees, setPurchaseRupees] = useState('');
  const [gstPercent, setGstPercent] = useState<GstSlab>(0);
  const [taxInclusive, setTaxInclusive] = useState(true);
  const [openingStock, setOpeningStock] = useState('0');
  const [minStock, setMinStock] = useState('5');
  const [minStockDirty, setMinStockDirty] = useState(false);
  const [reorderQty, setReorderQty] = useState('10');
  const [shelfLocation, setShelfLocation] = useState('');
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['inventory', shopId, 'categories'],
    queryFn: () => listCategoriesApi(shopId),
    enabled: Boolean(shopId),
  });

  const unitsQuery = useQuery({
    queryKey: ['inventory', shopId, 'units'],
    queryFn: () => listUnitsApi(shopId),
    enabled: Boolean(shopId),
  });

  const productQuery = useQuery({
    queryKey: ['inventory', shopId, 'product', productId],
    queryFn: () => getProductApi(shopId, productId!),
    enabled: Boolean(shopId && productId),
  });

  // Apply persisted shop default low-stock threshold only for brand-new products before user edits.
  const shopSettingsQuery = useShopSettingsQuery(isEdit ? '' : shopId);
  useEffect(() => {
    const defaultMilli =
      shopSettingsQuery.data?.settings.inventorySettings.defaultLowStockThresholdMilli;
    if (!isEdit && !minStockDirty && defaultMilli !== undefined) {
      setMinStock(String(defaultMilli / 1000));
    }
  }, [isEdit, minStockDirty, shopSettingsQuery.data]);

  useEffect(() => {
    const p = productQuery.data;
    if (!p) return;
    setName(p.name);
    setBrand(p.brand ?? '');
    setDescription(p.description ?? '');
    setSku(p.sku);
    setBarcode(p.barcode ?? '');
    setCategoryId(p.categoryId);
    setSubcategory(p.subcategory ?? '');
    setUnitId(p.unitId);
    setMrpRupees(paiseToRupeesString(p.mrpMinor));
    setSellRupees(paiseToRupeesString(p.sellingPriceMinor));
    setPurchaseRupees(paiseToRupeesString(p.purchasePriceMinor));
    setGstPercent(p.gstPercent);
    setTaxInclusive(p.taxInclusive);
    setMinStock(String(p.minStockThreshold));
    setReorderQty(String(p.reorderQuantity));
    setShelfLocation(p.shelfLocation ?? '');
    setVariants(
      p.variants.map((v) => ({
        name: v.name,
        sku: v.sku,
        barcode: v.barcode ?? '',
        mrpRupees: paiseToRupeesString(v.mrpMinor),
        sellRupees: paiseToRupeesString(v.sellingPriceMinor),
        purchaseRupees: paiseToRupeesString(v.purchasePriceMinor),
      })),
    );
  }, [productQuery.data]);

  useEffect(() => {
    if (!isEdit && !categoryId && categoriesQuery.data?.[0]) {
      setCategoryId(categoriesQuery.data[0].id);
    }
  }, [categoriesQuery.data, categoryId, isEdit]);

  useEffect(() => {
    if (!isEdit && !unitId && unitsQuery.data?.[0]) {
      setUnitId(unitsQuery.data[0].id);
    }
  }, [unitId, unitsQuery.data, isEdit]);

  const selectedCategory = (categoriesQuery.data ?? []).find((c) => c.id === categoryId);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const mrpMinor = rupeesToPaise(mrpRupees);
      const sellingPriceMinor = rupeesToPaise(sellRupees);
      const purchasePriceMinor = rupeesToPaise(purchaseRupees);

      if (mrpMinor < 0 || sellingPriceMinor < 0 || purchasePriceMinor < 0) {
        throw new Error(t('validation.invalidPrice'));
      }
      if (mrpMinor > 0 && sellingPriceMinor > mrpMinor) {
        throw new Error(t('validation.sellExceedsMrp'));
      }

      const mappedVariants: ProductVariantInput[] = variants
        .filter((v) => v.name.trim() && v.sku.trim())
        .map((v) => ({
          name: v.name.trim(),
          sku: v.sku.trim().toUpperCase(),
          barcode: v.barcode.trim() || undefined,
          mrpMinor: Math.max(0, rupeesToPaise(v.mrpRupees || '0')),
          sellingPriceMinor: Math.max(0, rupeesToPaise(v.sellRupees || '0')),
          purchasePriceMinor: Math.max(0, rupeesToPaise(v.purchaseRupees || '0')),
        }));

      if (isEdit && productId) {
        return updateProductApi(shopId, productId, {
          name: name.trim(),
          brand: brand.trim() || undefined,
          description: description.trim() || undefined,
          sku: sku.trim().toUpperCase(),
          barcode: barcode.trim() || undefined,
          categoryId,
          subcategory: subcategory.trim() || undefined,
          unitId,
          mrpMinor,
          sellingPriceMinor,
          purchasePriceMinor,
          gstPercent,
          taxInclusive,
          minStockThreshold: Number(minStock) || 0,
          reorderQuantity: Number(reorderQty) || 0,
          shelfLocation: shelfLocation.trim() || undefined,
          variants: mappedVariants,
        });
      }

      return createProductApi(shopId, {
        name: name.trim(),
        brand: brand.trim() || undefined,
        description: description.trim() || undefined,
        sku: sku.trim().toUpperCase(),
        barcode: barcode.trim() || undefined,
        categoryId,
        subcategory: subcategory.trim() || undefined,
        unitId,
        mrpMinor,
        sellingPriceMinor,
        purchasePriceMinor,
        gstPercent,
        taxInclusive,
        openingStock: Number(openingStock) || 0,
        minStockThreshold: Number(minStock) || 0,
        reorderQuantity: Number(reorderQty) || 0,
        shelfLocation: shelfLocation.trim() || undefined,
        variants: mappedVariants,
        isActive: true,
      });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId] });
      navigate(`${basePath}/products/${saved.id}`, { replace: true });
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : t('errors.saveFailed')),
  });

  if (isEdit && productQuery.isLoading) {
    return <LoadingState variant="skeleton" rows={6} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            {isEdit ? t('editProductTitle') : t('addProductTitle')}
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">{t('addProductSubtitle')}</p>
        </div>
        <Link to={`${basePath}/products`}>
          <Button variant="secondary" size="sm" leftIcon="arrow_back">
            {t('actions.back')}
          </Button>
        </Link>
      </div>

      <InventorySubNav />

      {formError && <Alert variant="error">{formError}</Alert>}

      {(categoriesQuery.data ?? []).length === 0 && !categoriesQuery.isLoading && (
        <Alert
          variant="warning"
          action={
            <Link to={`${basePath}/categories`}>
              <Button variant="secondary" size="sm">
                {t('actions.addCategory')}
              </Button>
            </Link>
          }
        >
          {t('validation.createCategoryFirst')}
        </Alert>
      )}

      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          setFormError(null);
          if (!name.trim() || !sku.trim() || !categoryId || !unitId) {
            setFormError(t('validation.requiredProductFields'));
            return;
          }
          saveMutation.mutate();
        }}
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-8">
            <Card className="space-y-4">
              <h2 className="text-sm font-semibold text-on-surface">{t('sections.basicInfo')}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label={t('labels.productName')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aashirvaad Shudh Chakki Atta 5kg"
                />
                <Input
                  label={t('labels.brand')}
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="ITC Aashirvaad"
                />
                <Input
                  label={t('labels.sku')}
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  placeholder="DIQ-ATT-005"
                  monospace
                />
                <Input
                  label={t('labels.barcode')}
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="8901725123456"
                  monospace
                />
              </div>
              <Input
                label={t('labels.description')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Card>

            <Card className="space-y-4">
              <h2 className="text-sm font-semibold text-on-surface">
                {t('sections.categorization')}
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Select
                  label={t('labels.category')}
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  options={[
                    { value: '', label: t('placeholders.selectCategory') },
                    ...(categoriesQuery.data ?? []).map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
                <Select
                  label={t('labels.subcategory')}
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  options={[
                    { value: '', label: t('placeholders.none') },
                    ...(selectedCategory?.subcategories ?? []).map((s) => ({ value: s, label: s })),
                  ]}
                />
                <Select
                  label={t('labels.unit')}
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  options={[
                    { value: '', label: t('placeholders.selectUnit') },
                    ...(unitsQuery.data ?? []).map((u) => ({
                      value: u.id,
                      label: `${u.name} (${u.code})`,
                    })),
                  ]}
                />
              </div>
            </Card>

            <Card className="space-y-4">
              <h2 className="text-sm font-semibold text-on-surface">{t('sections.pricingGst')}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Input
                  label={t('labels.mrp')}
                  prefixText="₹"
                  type="number"
                  step="0.01"
                  min="0"
                  value={mrpRupees}
                  onChange={(e) => setMrpRupees(e.target.value)}
                  monospace
                />
                <Input
                  label={t('labels.sellingPrice')}
                  prefixText="₹"
                  type="number"
                  step="0.01"
                  min="0"
                  value={sellRupees}
                  onChange={(e) => setSellRupees(e.target.value)}
                  monospace
                />
                <Input
                  label={t('labels.purchasePrice')}
                  prefixText="₹"
                  type="number"
                  step="0.01"
                  min="0"
                  value={purchaseRupees}
                  onChange={(e) => setPurchaseRupees(e.target.value)}
                  monospace
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
                <Select
                  label={t('labels.gstSlab')}
                  value={String(gstPercent)}
                  onChange={(e) => setGstPercent(Number(e.target.value) as GstSlab)}
                  options={[
                    { value: '0', label: '0%' },
                    { value: '5', label: '5%' },
                    { value: '12', label: '12%' },
                    { value: '18', label: '18%' },
                    { value: '28', label: '28%' },
                  ]}
                />
                <Checkbox
                  checked={taxInclusive}
                  onChange={(e) => setTaxInclusive(e.target.checked)}
                  label={t('labels.taxInclusive')}
                />
              </div>
            </Card>

            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-on-surface">
                    {t('sections.variants')}
                  </h2>
                  <p className="text-xs text-on-surface-variant">{t('sections.variantsDesc')}</p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon="add"
                  onClick={() =>
                    setVariants((prev) => [
                      ...prev,
                      {
                        name: '',
                        sku: '',
                        barcode: '',
                        mrpRupees: mrpRupees || '0',
                        sellRupees: sellRupees || '0',
                        purchaseRupees: purchaseRupees || '0',
                      },
                    ])
                  }
                >
                  {t('actions.addVariant')}
                </Button>
              </div>
              {variants.map((v, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 sm:grid-cols-6"
                >
                  <Input
                    label={t('labels.variantName')}
                    value={v.name}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="10 kg"
                  />
                  <Input
                    label={t('labels.sku')}
                    value={v.sku}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, sku: e.target.value.toUpperCase() } : item,
                        ),
                      )
                    }
                    monospace
                  />
                  <Input
                    label={t('labels.mrp')}
                    prefixText="₹"
                    value={v.mrpRupees}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, mrpRupees: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  <Input
                    label={t('labels.sellingPrice')}
                    prefixText="₹"
                    value={v.sellRupees}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, sellRupees: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  <Input
                    label={t('labels.purchasePrice')}
                    prefixText="₹"
                    value={v.purchaseRupees}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, purchaseRupees: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  <div className="flex items-end justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      leftIcon="delete"
                      aria-label={t('actions.remove')}
                      onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                    />
                  </div>
                </div>
              ))}
            </Card>
          </div>

          <div className="space-y-6 lg:col-span-4">
            <Card className="space-y-4">
              <h2 className="text-sm font-semibold text-on-surface">{t('sections.stockAlerts')}</h2>
              {!isEdit && (
                <Input
                  label={t('labels.openingStock')}
                  type="number"
                  step="any"
                  min="0"
                  value={openingStock}
                  onChange={(e) => setOpeningStock(e.target.value)}
                  hint={t('labels.openingStockHint')}
                />
              )}
              <Input
                label={t('labels.minStock')}
                type="number"
                step="any"
                min="0"
                value={minStock}
                onChange={(e) => {
                  setMinStockDirty(true);
                  setMinStock(e.target.value);
                }}
              />
              <Input
                label={t('labels.reorderQty')}
                type="number"
                step="any"
                min="0"
                value={reorderQty}
                onChange={(e) => setReorderQty(e.target.value)}
              />
              <Input
                label={t('labels.shelfLocation')}
                value={shelfLocation}
                onChange={(e) => setShelfLocation(e.target.value)}
                placeholder="Aisle 2 • Rack B"
              />
            </Card>

            <Card variant="muted" className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-medium text-on-surface-variant">
                <Icon name="verified_user" size="sm" className="text-primary" />
                <span>{t('labels.ledgerNote')}</span>
              </div>
              <Badge variant="outline">INR (paise) • GST</Badge>
              <div className="flex gap-2 pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={saveMutation.isPending}
                  leftIcon="save"
                  className="w-full"
                >
                  {isEdit ? t('actions.saveChanges') : t('actions.saveProduct')}
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </form>
    </div>
  );
}
