import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type {
  PurchaseReturnDto,
  PurchaseReturnReason,
  PurchaseReturnStockAction,
} from '@dukaaniq/contracts';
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
import {
  attachSupplierCreditNoteApi,
  createPurchaseReturnApi,
  listGoodsReceiptsApi,
  listPurchaseInvoicesApi,
  listPurchaseReturnsApi,
  listSuppliersApi,
} from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import {
  describePurchaseError,
  todayIstIsoDate,
  useStableIdempotencyKey,
} from '../utils/purchasesUtils';

function PurchaseReturnsContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canCreate = hasPermission(shopId, 'purchases.returns.create');
  const { getKey, rotateKey } = useStableIdempotencyKey('pret');

  const [supplierId, setSupplierId] = useState('');
  const [grnId, setGrnId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [grnLineIndex, setGrnLineIndex] = useState('0');
  const [returnQty, setReturnQty] = useState('1');
  const [stockAction, setStockAction] = useState<PurchaseReturnStockAction>('RESTOCK_DEDUCT');
  const [reason, setReason] = useState<PurchaseReturnReason>('DAMAGED');
  const [returnDate, setReturnDate] = useState(todayIstIsoDate());
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [cnModal, setCnModal] = useState<PurchaseReturnDto | null>(null);
  const [cnNo, setCnNo] = useState('');
  const [cnDate, setCnDate] = useState(todayIstIsoDate());

  const suppliersQuery = useQuery({
    queryKey: ['purchases', 'suppliers', shopId, 'ret'],
    queryFn: () => listSuppliersApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });
  const grnsQuery = useQuery({
    queryKey: ['purchases', 'grns', shopId, 'ret'],
    queryFn: () => listGoodsReceiptsApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });
  const invoicesQuery = useQuery({
    queryKey: ['purchases', 'invoices', shopId, 'ret'],
    queryFn: () => listPurchaseInvoicesApi(shopId, { status: 'POSTED', limit: 100 }),
    enabled: Boolean(shopId),
  });
  const returnsQuery = useQuery({
    queryKey: ['purchases', 'returns', shopId],
    queryFn: () => listPurchaseReturnsApi(shopId, { limit: 50 }),
    enabled: Boolean(shopId),
  });

  const filteredGrns = (grnsQuery.data?.items ?? []).filter(
    (g) => !supplierId || g.supplierId === supplierId,
  );
  const selectedGrn = filteredGrns.find((g) => g.id === grnId);
  const selectedLine = selectedGrn?.items.find((l) => l.lineIndex === Number(grnLineIndex));

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!supplierId) throw new Error(t('common.selectSupplier'));
      if (!selectedGrn || !selectedLine) throw new Error(t('returns.noGrnSelected'));
      const qty = Number(returnQty);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(t('returns.returnQty'));
      return createPurchaseReturnApi(
        shopId,
        {
          supplierId,
          grnId: selectedGrn.id,
          invoiceId: invoiceId || null,
          returnDate,
          reason,
          settlementType: 'ADJUST_PAYABLE',
          items: [
            {
              grnLineIndex: selectedLine.lineIndex,
              productId: selectedLine.productId,
              variantId: selectedLine.variantId,
              returnQty: qty,
              stockAction,
            },
          ],
          idempotencyKey: getKey(),
        },
        getKey(),
      );
    },
    onSuccess: (res) => {
      rotateKey();
      setNotice(
        t('returns.savedToast', { ref: res.purchaseReturn.returnNumber }) +
          (res.replayed ? ` (${t('common.replayedNotice')})` : ''),
      );
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  const creditNoteMutation = useMutation({
    mutationFn: async () => {
      if (!cnModal) throw new Error('No return');
      return attachSupplierCreditNoteApi(shopId, cnModal.id, {
        supplierCreditNoteNo: cnNo.trim(),
        supplierCreditNoteDate: cnDate,
      });
    },
    onSuccess: () => {
      setNotice(t('returns.creditNoteToast'));
      setCnModal(null);
      setCnNo('');
      queryClient.invalidateQueries({ queryKey: ['purchases', 'returns', shopId] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-on-surface">{t('returns.title')}</h1>
        <p className="text-sm text-on-surface-variant">{t('subtitle')}</p>
      </div>

      <PurchasesSubNav />

      {notice && <Alert variant="success">{notice}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}

      {canCreate && (
        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>{t('returns.createTitle')}</CardTitle>
          </CardHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label={t('common.supplier')}
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                setGrnId('');
              }}
              options={[
                { value: '', label: t('common.selectSupplier') },
                ...(suppliersQuery.data?.items ?? []).map((s) => ({
                  value: s.id,
                  label: s.businessName,
                })),
              ]}
            />
            <Select
              label={t('returns.selectGrn')}
              value={grnId}
              onChange={(e) => {
                setGrnId(e.target.value);
                setGrnLineIndex('0');
              }}
              options={[
                { value: '', label: t('returns.selectGrn') },
                ...filteredGrns.map((g) => ({
                  value: g.id,
                  label: `${g.grnNumber} (${formatDateIST(g.receivedDate, locale)})`,
                })),
              ]}
            />
            <Select
              label={t('returns.linkedInvoice')}
              value={invoiceId}
              onChange={(e) => setInvoiceId(e.target.value)}
              options={[
                { value: '', label: t('common.optional') },
                ...(invoicesQuery.data?.items ?? [])
                  .filter((i) => !supplierId || i.supplierId === supplierId)
                  .map((i) => ({ value: i.id, label: i.supplierInvoiceNo })),
              ]}
            />
            {selectedGrn && (
              <Select
                label={t('common.product')}
                value={grnLineIndex}
                onChange={(e) => setGrnLineIndex(e.target.value)}
                options={selectedGrn.items.map((l) => ({
                  value: String(l.lineIndex),
                  label: `${l.productName} (Acc: ${l.acceptedQtyMilli / 1000}, Dmg: ${l.damagedRejectedQtyMilli / 1000})`,
                }))}
              />
            )}
            <Select
              label={t('returns.stockAction')}
              value={stockAction}
              onChange={(e) => setStockAction(e.target.value as PurchaseReturnStockAction)}
              options={[
                { value: 'RESTOCK_DEDUCT', label: t('returns.restockDeduct') },
                { value: 'REJECTED_AT_DOCK', label: t('returns.rejectedAtDock') },
              ]}
            />
            <Input
              label={t('returns.returnQty')}
              type="number"
              step="0.001"
              value={returnQty}
              onChange={(e) => setReturnQty(e.target.value)}
            />
            <Select
              label={t('returns.reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value as PurchaseReturnReason)}
              options={[
                { value: 'DAMAGED', label: t('returns.reasons.DAMAGED') },
                { value: 'EXPIRED', label: t('returns.reasons.EXPIRED') },
                { value: 'INCORRECT_PRODUCT', label: t('returns.reasons.INCORRECT_PRODUCT') },
                { value: 'EXCESS_QUANTITY', label: t('returns.reasons.EXCESS_QUANTITY') },
                { value: 'QUALITY_ISSUE', label: t('returns.reasons.QUALITY_ISSUE') },
                { value: 'OTHER', label: t('returns.reasons.OTHER') },
              ]}
            />
            <Input
              label={t('returns.returnDate')}
              type="date"
              value={returnDate}
              onChange={(e) => setReturnDate(e.target.value)}
            />
          </div>

          <Alert variant={stockAction === 'RESTOCK_DEDUCT' ? 'warning' : 'info'}>
            {stockAction === 'RESTOCK_DEDUCT'
              ? t('returns.impactDeduct', { qty: returnQty || '0' })
              : t('returns.impactNone')}
          </Alert>

          <div className="flex justify-end">
            <Button
              variant="danger"
              loading={submitMutation.isPending}
              onClick={() => submitMutation.mutate()}
            >
              {t('returns.submitReturn')}
            </Button>
          </div>
        </Card>
      )}

      <Card className="p-0">
        <CardHeader className="px-4 pt-4">
          <CardTitle>{t('returns.listTitle')}</CardTitle>
        </CardHeader>
        {(returnsQuery.data?.items ?? []).length === 0 ? (
          <p className="px-4 pb-4 text-sm text-on-surface-variant">{t('returns.noReturns')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-outline-variant text-sm">
              <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
                <tr>
                  <th className="px-4 py-2.5">Return #</th>
                  <th className="px-4 py-2.5">{t('common.supplier')}</th>
                  <th className="px-4 py-2.5">{t('returns.reason')}</th>
                  <th className="px-4 py-2.5">{t('returns.creditNoteNo')}</th>
                  <th className="px-4 py-2.5 text-right">{t('common.amount')}</th>
                  <th className="px-4 py-2.5 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {(returnsQuery.data?.items ?? []).map((ret) => (
                  <tr key={ret.id}>
                    <td className="px-4 py-2.5 font-mono font-medium">{ret.returnNumber}</td>
                    <td className="px-4 py-2.5">{ret.supplierName}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant="outline">{t(`returns.reasons.${ret.reason}`)}</Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {ret.supplierCreditNoteNo ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatInrFromPaise(ret.grandTotalMinor, locale)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {canCreate && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setCnNo(ret.supplierCreditNoteNo ?? '');
                            setCnDate(ret.supplierCreditNoteDate ?? todayIstIsoDate());
                            setCnModal(ret);
                          }}
                        >
                          {t('returns.attachCreditNote')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(cnModal)}
        onClose={() => setCnModal(null)}
        title={t('returns.creditNoteTitle')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCnModal(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              loading={creditNoteMutation.isPending}
              onClick={() => creditNoteMutation.mutate()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Input
            label={t('returns.creditNoteNo')}
            required
            value={cnNo}
            onChange={(e) => setCnNo(e.target.value)}
          />
          <Input
            label={t('returns.creditNoteDate')}
            type="date"
            value={cnDate}
            onChange={(e) => setCnDate(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

export function PurchaseReturnsPage() {
  return (
    <PurchasesAccessGuard permission="purchases.read">
      <PurchaseReturnsContent />
    </PurchasesAccessGuard>
  );
}
