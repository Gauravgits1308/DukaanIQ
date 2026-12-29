import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import type { GstSlab, PurchaseCalculationResultDto } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { formatInrFromPaise } from '../../../lib/format';
import { listProductsApi } from '../../inventory/api/inventoryApi';
import {
  createPurchaseOrderApi,
  listSuppliersApi,
  previewPurchaseOrderApi,
} from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import { usePurchasesBasePath } from '../hooks/usePurchasesBasePath';
import {
  describePurchaseError,
  parseRupeesToPaise,
  todayIstIsoDate,
  useStableIdempotencyKey,
} from '../utils/purchasesUtils';

interface PoLineDraft {
  productId: string;
  quantity: string;
  rateRupees: string;
  gstPercent: GstSlab;
  taxInclusive: boolean;
}

const GST_OPTIONS = [0, 5, 12, 18, 28].map((g) => ({ value: String(g), label: `${g}%` }));

function PurchaseOrderFormContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = usePurchasesBasePath();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { getKey, rotateKey } = useStableIdempotencyKey('po');

  const [supplierId, setSupplierId] = useState('');
  const [orderDate, setOrderDate] = useState(todayIstIsoDate());
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [freightRupees, setFreightRupees] = useState('0');
  const [freightGstPercent, setFreightGstPercent] = useState<GstSlab>(0);
  const [otherRupees, setOtherRupees] = useState('0');
  const [enableRoundOff, setEnableRoundOff] = useState(false);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<PoLineDraft[]>([
    { productId: '', quantity: '1', rateRupees: '0', gstPercent: 0, taxInclusive: false },
  ]);
  const [preview, setPreview] = useState<PurchaseCalculationResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const suppliersQuery = useQuery({
    queryKey: ['purchases', 'suppliers', shopId, 'active'],
    queryFn: () => listSuppliersApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });

  const productsQuery = useQuery({
    queryKey: ['inventory', 'products', shopId, 'po-select'],
    queryFn: () => listProductsApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });

  function buildPayload() {
    const validLines = lines.map((l) => {
      const rateMinor = parseRupeesToPaise(l.rateRupees);
      const qty = Number(l.quantity);
      if (!l.productId || !Number.isFinite(qty) || qty <= 0 || rateMinor === null) {
        throw new Error(t('po.minOneLine'));
      }
      return {
        productId: l.productId,
        quantity: qty,
        unitCostMinor: rateMinor,
        gstPercent: l.gstPercent,
        taxInclusive: l.taxInclusive,
      };
    });
    const freightMinor = parseRupeesToPaise(freightRupees) ?? 0;
    const otherMinor = parseRupeesToPaise(otherRupees) ?? 0;
    if (!supplierId) throw new Error(t('common.selectSupplier'));
    return {
      supplierId,
      items: validLines,
      freightChargeMinor: freightMinor,
      freightGstPercent,
      freightTaxInclusive: false,
      otherChargeMinor: otherMinor,
      enableRoundOff,
    };
  }

  const previewMutation = useMutation({
    mutationFn: async () => previewPurchaseOrderApi(shopId, buildPayload()),
    onSuccess: (calc) => {
      setPreview(calc);
      setError(null);
    },
    onError: (err) => setError(describePurchaseError(err, t('po.minOneLine'))),
  });

  const createMutation = useMutation({
    mutationFn: async (status: 'DRAFT' | 'CONFIRMED') => {
      const payload = buildPayload();
      return createPurchaseOrderApi(
        shopId,
        {
          ...payload,
          status,
          orderDate,
          expectedDeliveryDate: expectedDeliveryDate || null,
          notes: notes.trim() || null,
          idempotencyKey: getKey(),
        },
        getKey(),
      );
    },
    onSuccess: (res) => {
      rotateKey();
      queryClient.invalidateQueries({ queryKey: ['purchases', 'orders', shopId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'overview', shopId] });
      navigate(`${base}/orders/${res.purchaseOrder.id}`);
    },
    onError: (err) => setError(describePurchaseError(err, t('po.minOneLine'))),
  });

  const suppliers = suppliersQuery.data?.items ?? [];
  const products = productsQuery.data?.items ?? [];

  function handleSelectProduct(index: number, productId: string) {
    const prod = products.find((p) => p.id === productId);
    setLines((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? {
              ...row,
              productId,
              rateRupees: prod ? (prod.purchasePriceMinor / 100).toFixed(2) : row.rateRupees,
              gstPercent: prod ? prod.gstPercent : row.gstPercent,
            }
          : row,
      ),
    );
    setPreview(null);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <Link to={`${base}/orders`} className="text-xs text-primary hover:underline">
            ← {t('po.listTitle')}
          </Link>
          <h1 className="text-xl font-semibold text-on-surface">{t('po.createTitle')}</h1>
        </div>
      </div>

      <PurchasesSubNav />

      <Alert variant="info">{t('po.poBanner')}</Alert>
      {error && <Alert variant="error">{error}</Alert>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label={t('common.supplier')}
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                setPreview(null);
              }}
              options={[
                { value: '', label: t('common.selectSupplier') },
                ...suppliers.map((s) => ({ value: s.id, label: `${s.businessName} (${s.state})` })),
              ]}
            />
            <Input
              label={t('po.orderDate')}
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
            />
            <Input
              label={t('po.expectedDelivery')}
              type="date"
              value={expectedDeliveryDate}
              onChange={(e) => setExpectedDeliveryDate(e.target.value)}
            />
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-on-surface">{t('common.product')}</h2>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon="add"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      productId: '',
                      quantity: '1',
                      rateRupees: '0',
                      gstPercent: 0,
                      taxInclusive: false,
                    },
                  ])
                }
              >
                {t('common.addLine')}
              </Button>
            </div>

            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-[var(--radius-md)] border border-outline-variant/70 p-3 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-4">
                  <Select
                    label={t('common.product')}
                    value={line.productId}
                    onChange={(e) => handleSelectProduct(idx, e.target.value)}
                    options={[
                      { value: '', label: t('common.selectProduct') },
                      ...products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` })),
                    ]}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label={t('po.qty')}
                    type="number"
                    step="0.001"
                    min="0.001"
                    value={line.quantity}
                    onChange={(e) => {
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)),
                      );
                      setPreview(null);
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label={t('po.rate')}
                    value={line.rateRupees}
                    onChange={(e) => {
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, rateRupees: e.target.value } : r)),
                      );
                      setPreview(null);
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Select
                    label={t('po.gst')}
                    value={String(line.gstPercent)}
                    onChange={(e) => {
                      setLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, gstPercent: Number(e.target.value) as GstSlab } : r,
                        ),
                      );
                      setPreview(null);
                    }}
                    options={GST_OPTIONS}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 sm:col-span-2">
                  <Checkbox
                    label={t('po.taxInclusive')}
                    checked={line.taxInclusive}
                    onChange={(e) => {
                      setLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, taxInclusive: e.target.checked } : r,
                        ),
                      );
                      setPreview(null);
                    }}
                  />
                  {lines.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('common.remove')}
                      onClick={() => {
                        setLines((prev) => prev.filter((_, i) => i !== idx));
                        setPreview(null);
                      }}
                    >
                      ×
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </Card>

          <Card className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label={t('po.freightCharge')}
              value={freightRupees}
              onChange={(e) => {
                setFreightRupees(e.target.value);
                setPreview(null);
              }}
            />
            <Select
              label={t('po.freightGst')}
              value={String(freightGstPercent)}
              onChange={(e) => {
                setFreightGstPercent(Number(e.target.value) as GstSlab);
                setPreview(null);
              }}
              options={GST_OPTIONS}
            />
            <Input
              label={t('po.otherCharges')}
              value={otherRupees}
              onChange={(e) => {
                setOtherRupees(e.target.value);
                setPreview(null);
              }}
            />
            <div className="sm:col-span-3">
              <Input
                label={t('common.notes')}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <div className="sm:col-span-3">
              <Checkbox
                label={t('po.enableRoundOff')}
                checked={enableRoundOff}
                onChange={(e) => {
                  setEnableRoundOff(e.target.checked);
                  setPreview(null);
                }}
              />
            </div>
          </Card>
        </div>

        <Card className="h-fit space-y-4">
          <CardHeader>
            <CardTitle>{t('po.summaryTitle')}</CardTitle>
          </CardHeader>
          {preview ? (
            <div className="space-y-2 text-sm">
              <Badge variant="outline">
                {preview.isInterState ? t('po.interState') : t('po.intraState')}
              </Badge>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">{t('po.subtotal')}</span>
                <span className="font-mono">
                  {formatInrFromPaise(preview.subtotalMinor, locale)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">{t('po.taxable')}</span>
                <span className="font-mono">
                  {formatInrFromPaise(preview.totalTaxableMinor, locale)}
                </span>
              </div>
              {preview.isInterState ? (
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">{t('po.igst')}</span>
                  <span className="font-mono">
                    {formatInrFromPaise(preview.totalIgstMinor, locale)}
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">{t('po.cgst')}</span>
                    <span className="font-mono">
                      {formatInrFromPaise(preview.totalCgstMinor, locale)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">{t('po.sgst')}</span>
                    <span className="font-mono">
                      {formatInrFromPaise(preview.totalSgstMinor, locale)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <span className="text-on-surface-variant">{t('po.freight')}</span>
                <span className="font-mono">
                  {formatInrFromPaise(preview.freight.totalMinor, locale)}
                </span>
              </div>
              <div className="flex justify-between border-t border-outline-variant pt-2 text-base font-semibold">
                <span>{t('po.grandTotal')}</span>
                <span className="font-mono">
                  {formatInrFromPaise(preview.grandTotalMinor, locale)}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-on-surface-variant">{t('po.previewTotals')}</p>
          )}

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="secondary"
              loading={previewMutation.isPending}
              onClick={() => previewMutation.mutate()}
            >
              {t('po.previewTotals')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate('DRAFT')}
            >
              {t('po.saveDraft')}
            </Button>
            <Button
              type="button"
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate('CONFIRMED')}
            >
              {t('po.createAndConfirm')}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function PurchaseOrderFormPage() {
  return (
    <PurchasesAccessGuard permission="purchases.manage">
      <PurchaseOrderFormContent />
    </PurchasesAccessGuard>
  );
}
