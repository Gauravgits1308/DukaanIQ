import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import type { GoodsReceiptDto, GstSlab } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise } from '../../../lib/format';
import { listProductsApi } from '../../inventory/api/inventoryApi';
import {
  createGoodsReceiptApi,
  listGoodsReceiptsApi,
  listPurchaseOrdersApi,
  listSuppliersApi,
} from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import {
  describePurchaseError,
  parseRupeesToPaise,
  todayIstIsoDate,
  useStableIdempotencyKey,
} from '../utils/purchasesUtils';

interface GrnLineDraft {
  poLineIndex: number | null;
  productId: string;
  label: string;
  receivedQty: string;
  acceptedQty: string;
  damagedQty: string;
  unitCostRupees: string;
  gstPercent: GstSlab;
  batchNo: string;
  mfgDate: string;
  expiryDate: string;
  allowExcessOverride: boolean;
  excessOverrideReason: string;
}

function GoodsReceiptContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const [searchParams] = useSearchParams();
  const initialPoId = searchParams.get('poId') ?? '';
  const queryClient = useQueryClient();
  const { getKey, rotateKey } = useStableIdempotencyKey('grn');

  const [mode, setMode] = useState<'PO' | 'DIRECT'>(initialPoId ? 'PO' : 'DIRECT');
  const [poId, setPoId] = useState(initialPoId);
  const [supplierId, setSupplierId] = useState('');
  const [receivedDate, setReceivedDate] = useState(todayIstIsoDate());
  const [challanNo, setChallanNo] = useState('');
  const [updatePrice, setUpdatePrice] = useState(false); // Approved Decision #8: default unchecked!
  const [lines, setLines] = useState<GrnLineDraft[]>([
    {
      poLineIndex: null,
      productId: '',
      label: '',
      receivedQty: '1',
      acceptedQty: '1',
      damagedQty: '0',
      unitCostRupees: '0',
      gstPercent: 0,
      batchNo: '',
      mfgDate: '',
      expiryDate: '',
      allowExcessOverride: false,
      excessOverrideReason: '',
    },
  ]);
  const [createdGrn, setCreatedGrn] = useState<GoodsReceiptDto | null>(null);
  const [replayed, setReplayed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suppliersQuery = useQuery({
    queryKey: ['purchases', 'suppliers', shopId, 'grn'],
    queryFn: () => listSuppliersApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });

  const posQuery = useQuery({
    queryKey: ['purchases', 'orders', shopId, 'receivable'],
    queryFn: () => listPurchaseOrdersApi(shopId, { limit: 50 }),
    enabled: Boolean(shopId),
  });

  const productsQuery = useQuery({
    queryKey: ['inventory', 'products', shopId, 'grn'],
    queryFn: () => listProductsApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });

  const recentGrnsQuery = useQuery({
    queryKey: ['purchases', 'grns', shopId],
    queryFn: () => listGoodsReceiptsApi(shopId, { limit: 10 }),
    enabled: Boolean(shopId),
  });

  const receivablePos = (posQuery.data?.items ?? []).filter(
    (p) => p.status === 'CONFIRMED' || p.status === 'PARTIALLY_RECEIVED',
  );
  const products = productsQuery.data?.items ?? [];

  function handleSelectPo(selectedPoId: string) {
    setPoId(selectedPoId);
    const po = receivablePos.find((p) => p.id === selectedPoId);
    if (!po) return;
    setSupplierId(po.supplierId);
    setLines(
      po.items.map((item) => {
        const rem = Math.max(0, (item.qtyMilli - item.receivedAcceptedQtyMilli) / 1000);
        return {
          poLineIndex: item.lineIndex,
          productId: item.productId,
          label: `${item.productName} (${item.sku})`,
          receivedQty: String(rem),
          acceptedQty: String(rem),
          damagedQty: '0',
          unitCostRupees: (item.unitCostMinor / 100).toFixed(2),
          gstPercent: item.gstPercent,
          batchNo: '',
          mfgDate: '',
          expiryDate: '',
          allowExcessOverride: false,
          excessOverrideReason: '',
        };
      }),
    );
  }

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!supplierId) throw new Error(t('common.selectSupplier'));
      const payloadLines = lines.map((l) => {
        const r = Number(l.receivedQty);
        const a = Number(l.acceptedQty);
        const d = Number(l.damagedQty);
        if (Math.round(a * 1000) + Math.round(d * 1000) !== Math.round(r * 1000)) {
          throw new Error(t('grn.qtyMismatchError'));
        }
        if (l.allowExcessOverride && !l.excessOverrideReason.trim()) {
          throw new Error(t('grn.excessReasonError'));
        }
        const costMinor = parseRupeesToPaise(l.unitCostRupees);
        if (costMinor === null || !l.productId || r <= 0) {
          throw new Error(t('po.minOneLine'));
        }
        return {
          poLineIndex: mode === 'PO' ? l.poLineIndex : null,
          productId: l.productId,
          receivedQty: r,
          acceptedQty: a,
          damagedRejectedQty: d,
          unitCostMinor: costMinor,
          gstPercent: l.gstPercent,
          taxInclusive: false,
          batchNo: l.batchNo.trim() || null,
          mfgDate: l.mfgDate || null,
          expiryDate: l.expiryDate || null,
          allowExcessOverride: l.allowExcessOverride,
          excessOverrideReason: l.excessOverrideReason.trim() || null,
        };
      });
      return createGoodsReceiptApi(
        shopId,
        {
          supplierId,
          poId: mode === 'PO' ? poId || null : null,
          receivedDate,
          challanNo: challanNo.trim() || null,
          items: payloadLines,
          updateProductPurchasePrice: updatePrice,
          idempotencyKey: getKey(),
        },
        getKey(),
      );
    },
    onSuccess: (res) => {
      setCreatedGrn(res.goodsReceipt);
      setReplayed(res.replayed);
      setError(null);
      rotateKey();
      queryClient.invalidateQueries({ queryKey: ['purchases', 'grns', shopId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'orders', shopId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'overview', shopId] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => setError(describePurchaseError(err, t('grn.qtyMismatchError'))),
  });

  const totalAccepted = lines.reduce((sum, l) => sum + (Number(l.acceptedQty) || 0), 0);
  const totalDamaged = lines.reduce((sum, l) => sum + (Number(l.damagedQty) || 0), 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-on-surface">{t('grn.title')}</h1>
        <p className="text-sm text-on-surface-variant">{t('grn.batchNote')}</p>
      </div>

      <PurchasesSubNav />

      {createdGrn && (
        <Alert variant="success">
          {t('grn.successToast', { grnNumber: createdGrn.grnNumber })}
          {replayed ? ` (${t('common.replayedNotice')})` : ''}
        </Alert>
      )}
      {error && <Alert variant="error">{error}</Alert>}

      <Card className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={mode === 'DIRECT' ? 'primary' : 'secondary'}
            onClick={() => {
              setMode('DIRECT');
              setPoId('');
            }}
          >
            {t('grn.modeDirect')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === 'PO' ? 'primary' : 'secondary'}
            onClick={() => setMode('PO')}
          >
            {t('grn.modePo')}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          {mode === 'PO' && (
            <Select
              label={t('grn.selectPo')}
              value={poId}
              onChange={(e) => handleSelectPo(e.target.value)}
              options={[
                { value: '', label: t('grn.selectPo') },
                ...receivablePos.map((p) => ({
                  value: p.id,
                  label: `${p.poNumber} — ${p.supplierSnapshot.businessName}`,
                })),
              ]}
            />
          )}
          <Select
            label={t('common.supplier')}
            value={supplierId}
            disabled={mode === 'PO' && Boolean(poId)}
            onChange={(e) => setSupplierId(e.target.value)}
            options={[
              { value: '', label: t('common.selectSupplier') },
              ...(suppliersQuery.data?.items ?? []).map((s) => ({
                value: s.id,
                label: s.businessName,
              })),
            ]}
          />
          <Input
            label={t('grn.receivedDate')}
            type="date"
            value={receivedDate}
            onChange={(e) => setReceivedDate(e.target.value)}
          />
          <Input
            label={t('grn.challanNo')}
            value={challanNo}
            onChange={(e) => setChallanNo(e.target.value)}
          />
        </div>

        <div className="space-y-3">
          {lines.map((line, idx) => (
            <div
              key={idx}
              className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant/70 p-3"
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                <div className="sm:col-span-2">
                  <Select
                    label={t('common.product')}
                    value={line.productId}
                    disabled={mode === 'PO' && line.poLineIndex !== null}
                    onChange={(e) => {
                      const prod = products.find((p) => p.id === e.target.value);
                      setLines((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                productId: e.target.value,
                                unitCostRupees: prod
                                  ? (prod.purchasePriceMinor / 100).toFixed(2)
                                  : r.unitCostRupees,
                                gstPercent: prod ? prod.gstPercent : r.gstPercent,
                              }
                            : r,
                        ),
                      );
                    }}
                    options={[
                      { value: '', label: t('common.selectProduct') },
                      ...products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` })),
                    ]}
                  />
                </div>
                <Input
                  label={t('grn.receivedQty')}
                  type="number"
                  step="0.001"
                  value={line.receivedQty}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, receivedQty: e.target.value } : r)),
                    )
                  }
                />
                <Input
                  label={t('grn.acceptedQty')}
                  type="number"
                  step="0.001"
                  value={line.acceptedQty}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, acceptedQty: e.target.value } : r)),
                    )
                  }
                />
                <Input
                  label={t('grn.damagedQty')}
                  type="number"
                  step="0.001"
                  value={line.damagedQty}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, damagedQty: e.target.value } : r)),
                    )
                  }
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <Input
                  label={t('po.rate')}
                  value={line.unitCostRupees}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, unitCostRupees: e.target.value } : r,
                      ),
                    )
                  }
                />
                <Input
                  label={t('grn.batchNo')}
                  value={line.batchNo}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, batchNo: e.target.value } : r)),
                    )
                  }
                />
                <Input
                  label={t('grn.mfgDate')}
                  type="date"
                  value={line.mfgDate}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, mfgDate: e.target.value } : r)),
                    )
                  }
                />
                <Input
                  label={t('grn.expiryDate')}
                  type="date"
                  value={line.expiryDate}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r)),
                    )
                  }
                />
              </div>

              {mode === 'PO' && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Checkbox
                    label={t('grn.allowExcess')}
                    checked={line.allowExcessOverride}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, allowExcessOverride: e.target.checked } : r,
                        ),
                      )
                    }
                  />
                  {line.allowExcessOverride && (
                    <div className="flex-1">
                      <Input
                        label={t('grn.excessReason')}
                        value={line.excessOverrideReason}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, excessOverrideReason: e.target.value } : r,
                            ),
                          )
                        }
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-outline-variant pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <Checkbox
              label={t('grn.updatePriceLabel')}
              description={t('grn.updatePriceHint')}
              checked={updatePrice}
              onChange={(e) => setUpdatePrice(e.target.checked)}
            />
            <div className="flex flex-wrap gap-3 text-xs">
              <Badge variant="success">
                {t('grn.impactAccepted')}: +{totalAccepted}
              </Badge>
              <Badge variant="error">
                {t('grn.impactDamaged')}: {totalDamaged}
              </Badge>
            </div>
          </div>
          <Button loading={submitMutation.isPending} onClick={() => submitMutation.mutate()}>
            {t('grn.submitGrn')}
          </Button>
        </div>
      </Card>

      <Card className="p-0">
        <CardHeader className="px-4 pt-4">
          <CardTitle>{t('grn.recentTitle')}</CardTitle>
        </CardHeader>
        {(recentGrnsQuery.data?.items ?? []).length === 0 ? (
          <p className="px-4 pb-4 text-sm text-on-surface-variant">{t('grn.noReceipts')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-outline-variant text-sm">
              <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
                <tr>
                  <th className="px-4 py-2.5">GRN #</th>
                  <th className="px-4 py-2.5">{t('common.supplier')}</th>
                  <th className="px-4 py-2.5">{t('grn.receivedDate')}</th>
                  <th className="px-4 py-2.5 text-right">{t('grn.acceptedQty')}</th>
                  <th className="px-4 py-2.5 text-right">{t('grn.damagedQty')}</th>
                  <th className="px-4 py-2.5 text-right">{t('common.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {(recentGrnsQuery.data?.items ?? []).map((g) => (
                  <tr key={g.id}>
                    <td className="px-4 py-2.5 font-mono font-medium">{g.grnNumber}</td>
                    <td className="px-4 py-2.5">{g.supplierSnapshot.businessName}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {formatDateIST(g.receivedDate, locale)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-success">
                      {g.totalAcceptedQtyMilli / 1000}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-error">
                      {g.totalDamagedQtyMilli / 1000}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatInrFromPaise(g.totalAcceptedValueMinor, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function GoodsReceiptPage() {
  return (
    <PurchasesAccessGuard permission="purchases.receive">
      <GoodsReceiptContent />
    </PurchasesAccessGuard>
  );
}
