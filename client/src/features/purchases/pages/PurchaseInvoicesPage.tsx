import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { GstSlab, PurchaseInvoiceDto } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise } from '../../../lib/format';
import { useAuth } from '../../auth/context/authContext';
import { listProductsApi } from '../../inventory/api/inventoryApi';
import {
  approveInvoiceVarianceApi,
  createPurchaseInvoiceApi,
  listGoodsReceiptsApi,
  listPurchaseInvoicesApi,
  listPurchaseOrdersApi,
  listSuppliersApi,
  previewPurchaseInvoiceApi,
  voidPurchaseInvoiceApi,
  type PurchaseInvoicePreviewDto,
} from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import {
  describePurchaseError,
  parseRupeesToPaise,
  todayIstIsoDate,
  useStableIdempotencyKey,
} from '../utils/purchasesUtils';

const GST_OPTIONS = [0, 5, 12, 18, 28].map((g) => ({ value: String(g), label: `${g}%` }));

function matchBadgeVariant(status: string) {
  if (status === 'MATCHED' || status === 'VARIANCE_APPROVED') return 'success';
  if (status === 'MISMATCH_QTY' || status === 'MISMATCH_PRICE') return 'warning';
  return 'default';
}

function PurchaseInvoicesContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'purchases.invoice.manage');
  const canApprove = hasPermission(shopId, 'purchases.approve');
  const canVoid = hasPermission(shopId, 'purchases.invoice.void'); // Owner-only!
  const { getKey, rotateKey } = useStableIdempotencyKey('pinv');
  const { getKey: getVoidKey, rotateKey: rotateVoidKey } = useStableIdempotencyKey('void');

  const [supplierId, setSupplierId] = useState('');
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayIstIsoDate());
  const [dueDate, setDueDate] = useState('');
  const [poId, setPoId] = useState('');
  const [grnId, setGrnId] = useState('');
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('1');
  const [rateRupees, setRateRupees] = useState('0');
  const [gstPercent, setGstPercent] = useState<GstSlab>(0);
  const [freightRupees, setFreightRupees] = useState('0');
  const [freightGstPercent, setFreightGstPercent] = useState<GstSlab>(0);
  const [preview, setPreview] = useState<PurchaseInvoicePreviewDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalAction, setModalAction] = useState<{
    type: 'variance' | 'void';
    invoice: PurchaseInvoiceDto;
  } | null>(null);
  const [reason, setReason] = useState('');

  const suppliersQuery = useQuery({
    queryKey: ['purchases', 'suppliers', shopId, 'inv'],
    queryFn: () => listSuppliersApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });
  const posQuery = useQuery({
    queryKey: ['purchases', 'orders', shopId, 'inv'],
    queryFn: () => listPurchaseOrdersApi(shopId, { limit: 50 }),
    enabled: Boolean(shopId),
  });
  const grnsQuery = useQuery({
    queryKey: ['purchases', 'grns', shopId, 'inv'],
    queryFn: () => listGoodsReceiptsApi(shopId, { limit: 50 }),
    enabled: Boolean(shopId),
  });
  const productsQuery = useQuery({
    queryKey: ['inventory', 'products', shopId, 'inv'],
    queryFn: () => listProductsApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });
  const invoicesQuery = useQuery({
    queryKey: ['purchases', 'invoices', shopId],
    queryFn: () => listPurchaseInvoicesApi(shopId, { limit: 30 }),
    enabled: Boolean(shopId),
  });

  function buildPayload() {
    if (!supplierId) throw new Error(t('common.selectSupplier'));
    if (!supplierInvoiceNo.trim()) throw new Error(t('invoice.supplierInvoiceNo'));
    if (!productId) throw new Error(t('common.selectProduct'));
    const unitCostMinor = parseRupeesToPaise(rateRupees);
    const quantity = Number(qty);
    if (unitCostMinor === null || !Number.isFinite(quantity) || quantity <= 0) {
      throw new Error(t('po.minOneLine'));
    }
    const selectedGrn = grnId ? (grnsQuery.data?.items ?? []).find((g) => g.id === grnId) : null;
    const matchedGrnLine = selectedGrn?.items.find((l) => l.productId === productId);
    return {
      supplierId,
      supplierInvoiceNo: supplierInvoiceNo.trim(),
      poId: poId || null,
      grnIds: grnId ? [grnId] : [],
      invoiceDate,
      dueDate: dueDate || null,
      items: [
        {
          productId,
          grnId: grnId || null,
          grnLineIndex: matchedGrnLine ? matchedGrnLine.lineIndex : grnId ? 0 : null,
          quantity,
          unitCostMinor,
          gstPercent,
          taxInclusive: false,
        },
      ],
      freightChargeMinor: parseRupeesToPaise(freightRupees) ?? 0,
      freightGstPercent,
      freightTaxInclusive: false,
      otherChargeMinor: 0,
      enableRoundOff: false,
      idempotencyKey: getKey(),
    };
  }

  const previewMutation = useMutation({
    mutationFn: async () => previewPurchaseInvoiceApi(shopId, buildPayload()),
    onSuccess: (res) => {
      setPreview(res);
      setError(null);
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  const submitMutation = useMutation({
    mutationFn: async () => createPurchaseInvoiceApi(shopId, buildPayload(), getKey()),
    onSuccess: (res) => {
      rotateKey();
      setNotice(
        t('invoice.savedToast', { ref: res.invoice.supplierInvoiceNo }) +
          (res.replayed ? ` (${t('common.replayedNotice')})` : ''),
      );
      setError(null);
      setPreview(null);
      setSupplierInvoiceNo('');
      queryClient.invalidateQueries({ queryKey: ['purchases', 'invoices', shopId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'overview', shopId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers', shopId] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  const modalMutation = useMutation({
    mutationFn: async () => {
      if (!modalAction) throw new Error('No action');
      if (reason.trim().length < 3) throw new Error(t('common.requiredReason'));
      if (modalAction.type === 'variance') {
        return approveInvoiceVarianceApi(shopId, modalAction.invoice.id, {
          reason: reason.trim(),
        });
      }
      const voidKey = getVoidKey();
      return voidPurchaseInvoiceApi(
        shopId,
        modalAction.invoice.id,
        { reason: reason.trim(), idempotencyKey: voidKey },
        voidKey,
      );
    },
    onSuccess: () => {
      if (modalAction?.type === 'void') {
        rotateVoidKey();
      }
      setNotice(
        modalAction?.type === 'variance' ? t('invoice.approvedToast') : t('invoice.voidedToast'),
      );
      setModalAction(null);
      setReason('');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['purchases', 'invoices', shopId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'overview', shopId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers', shopId] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  const invoices = invoicesQuery.data?.items ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-on-surface">{t('invoice.title')}</h1>
        <p className="text-sm text-on-surface-variant">{t('invoice.itcHint')}</p>
      </div>

      <PurchasesSubNav />

      <Alert variant="info">{t('invoice.attachmentDeferred')}</Alert>
      {notice && <Alert variant="success">{notice}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}

      {canManage && (
        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>{t('invoice.entryTitle')}</CardTitle>
          </CardHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label={t('common.supplier')}
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                setPreview(null);
              }}
              options={[
                { value: '', label: t('common.selectSupplier') },
                ...(suppliersQuery.data?.items ?? []).map((s) => ({
                  value: s.id,
                  label: s.businessName,
                })),
              ]}
            />
            <Input
              label={`${t('invoice.supplierInvoiceNo')} *`}
              value={supplierInvoiceNo}
              onChange={(e) => setSupplierInvoiceNo(e.target.value)}
            />
            <Input
              label={t('invoice.invoiceDate')}
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
            <Input
              label={t('invoice.dueDate')}
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
            <Select
              label={t('invoice.linkedPo')}
              value={poId}
              onChange={(e) => setPoId(e.target.value)}
              options={[
                { value: '', label: t('common.optional') },
                ...(posQuery.data?.items ?? [])
                  .filter((p) => !supplierId || p.supplierId === supplierId)
                  .map((p) => ({ value: p.id, label: p.poNumber })),
              ]}
            />
            <Select
              label={t('invoice.linkedGrns')}
              value={grnId}
              onChange={(e) => setGrnId(e.target.value)}
              options={[
                { value: '', label: t('common.optional') },
                ...(grnsQuery.data?.items ?? [])
                  .filter((g) => !supplierId || g.supplierId === supplierId)
                  .map((g) => ({ value: g.id, label: g.grnNumber })),
              ]}
            />
            <Select
              label={t('common.product')}
              value={productId}
              onChange={(e) => {
                const prod = (productsQuery.data?.items ?? []).find((p) => p.id === e.target.value);
                setProductId(e.target.value);
                if (prod) {
                  setRateRupees((prod.purchasePriceMinor / 100).toFixed(2));
                  setGstPercent(prod.gstPercent);
                }
              }}
              options={[
                { value: '', label: t('common.selectProduct') },
                ...(productsQuery.data?.items ?? []).map((p) => ({
                  value: p.id,
                  label: `${p.name} (${p.sku})`,
                })),
              ]}
            />
            <Input
              label={t('po.qty')}
              type="number"
              step="0.001"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
            <Input
              label={t('po.rate')}
              value={rateRupees}
              onChange={(e) => setRateRupees(e.target.value)}
            />
            <Select
              label={t('po.gst')}
              value={String(gstPercent)}
              onChange={(e) => setGstPercent(Number(e.target.value) as GstSlab)}
              options={GST_OPTIONS}
            />
            <Input
              label={t('po.freightCharge')}
              value={freightRupees}
              onChange={(e) => setFreightRupees(e.target.value)}
            />
            <Select
              label={t('po.freightGst')}
              value={String(freightGstPercent)}
              onChange={(e) => setFreightGstPercent(Number(e.target.value) as GstSlab)}
              options={GST_OPTIONS}
            />
          </div>

          {preview && (
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant={matchBadgeVariant(preview.threeWayMatch.matchStatus)}>
                    {t(`invoice.matchStatuses.${preview.threeWayMatch.matchStatus}`)}
                  </Badge>
                  <span className="text-xs text-on-surface-variant">
                    {t('invoice.dueDate')}: {formatDateIST(preview.dueDate, locale)}
                  </span>
                </div>
                <span className="font-mono font-semibold">
                  {t('po.grandTotal')}:{' '}
                  {formatInrFromPaise(preview.calculation.grandTotalMinor, locale)}
                </span>
              </div>
              {preview.threeWayMatch.mismatches.length > 0 && (
                <p className="mt-2 text-xs text-warning">
                  {preview.threeWayMatch.mismatches.join(' · ')}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              loading={previewMutation.isPending}
              onClick={() => previewMutation.mutate()}
            >
              {t('invoice.previewMatch')}
            </Button>
            <Button
              type="button"
              loading={submitMutation.isPending}
              onClick={() => submitMutation.mutate()}
            >
              {t('invoice.submitInvoice')}
            </Button>
          </div>
        </Card>
      )}

      <Card className="p-0">
        <CardHeader className="px-4 pt-4">
          <CardTitle>{t('invoice.listTitle')}</CardTitle>
        </CardHeader>
        {invoices.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-on-surface-variant">{t('invoice.noInvoices')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-outline-variant text-sm">
              <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
                <tr>
                  <th className="px-4 py-2.5">{t('invoice.supplierInvoiceNo')}</th>
                  <th className="px-4 py-2.5">{t('common.supplier')}</th>
                  <th className="px-4 py-2.5">{t('invoice.matchStatus')}</th>
                  <th className="px-4 py-2.5">{t('common.status')}</th>
                  <th className="px-4 py-2.5 text-right">{t('common.amount')}</th>
                  <th className="px-4 py-2.5 text-right">{t('invoice.outstanding')}</th>
                  <th className="px-4 py-2.5 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-medium">{inv.supplierInvoiceNo}</div>
                      <div className="font-mono text-xs text-on-surface-variant">
                        {inv.internalRef} · {formatDateIST(inv.dueDate, locale)}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">{inv.supplierSnapshot.businessName}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant={matchBadgeVariant(inv.matchStatus)}>
                        {t(`invoice.matchStatuses.${inv.matchStatus}`)}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        variant={
                          inv.status === 'POSTED'
                            ? 'success'
                            : inv.status === 'VOIDED'
                              ? 'error'
                              : 'warning'
                        }
                      >
                        {t(`invoice.statuses.${inv.status}`)}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      {formatInrFromPaise(inv.grandTotalMinor, locale)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatInrFromPaise(inv.outstandingMinor, locale)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex justify-end gap-1.5">
                        {canApprove && inv.status === 'DRAFT_PENDING_REVIEW' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReason('');
                              setModalAction({ type: 'variance', invoice: inv });
                            }}
                          >
                            {t('invoice.approveVariance')}
                          </Button>
                        )}
                        {canVoid &&
                          inv.status !== 'VOIDED' &&
                          inv.paidMinor === 0 &&
                          inv.creditedMinor === 0 && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => {
                                setReason('');
                                setModalAction({ type: 'void', invoice: inv });
                              }}
                            >
                              {t('invoice.voidInvoice')}
                            </Button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(modalAction)}
        onClose={() => setModalAction(null)}
        title={
          modalAction?.type === 'variance'
            ? t('invoice.varianceTitle')
            : t('invoice.voidConfirmTitle')
        }
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setModalAction(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={modalAction?.type === 'void' ? 'danger' : 'primary'}
              loading={modalMutation.isPending}
              onClick={() => modalMutation.mutate()}
            >
              {t('common.confirm')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-on-surface-variant">
            {modalAction?.type === 'variance'
              ? t('invoice.varianceWarning')
              : t('invoice.voidWarning')}
          </p>
          <Input
            label={t('common.reason')}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

export function PurchaseInvoicesPage() {
  return (
    <PurchasesAccessGuard permission="purchases.read">
      <PurchaseInvoicesContent />
    </PurchasesAccessGuard>
  );
}
