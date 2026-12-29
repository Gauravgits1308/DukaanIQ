import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise } from '../../../lib/format';
import { useAuth } from '../../auth/context/authContext';
import {
  cancelPurchaseOrderApi,
  closePurchaseOrderApi,
  confirmPurchaseOrderApi,
  getPurchaseOrderApi,
} from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import { usePurchasesBasePath } from '../hooks/usePurchasesBasePath';
import { describePurchaseError } from '../utils/purchasesUtils';

function PurchaseOrderDetailContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '', poId = '' } = useParams<{ shopId: string; poId: string }>();
  const base = usePurchasesBasePath();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canApprove = hasPermission(shopId, 'purchases.approve');
  const canReceive = hasPermission(shopId, 'purchases.receive');

  const [actionModal, setActionModal] = useState<'cancel' | 'close' | null>(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const poQuery = useQuery({
    queryKey: ['purchases', 'order', shopId, poId],
    queryFn: () => getPurchaseOrderApi(shopId, poId),
    enabled: Boolean(shopId && poId),
  });

  const confirmMutation = useMutation({
    mutationFn: () => confirmPurchaseOrderApi(shopId, poId),
    onSuccess: () => {
      setNotice(t('po.confirmedToast'));
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['purchases', 'order', shopId, poId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'orders', shopId] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  const transitionMutation = useMutation({
    mutationFn: async () => {
      if (reason.trim().length < 3) throw new Error(t('common.requiredReason'));
      if (actionModal === 'cancel')
        return cancelPurchaseOrderApi(shopId, poId, { reason: reason.trim() });
      return closePurchaseOrderApi(shopId, poId, { reason: reason.trim() });
    },
    onSuccess: () => {
      setNotice(actionModal === 'cancel' ? t('po.cancelledToast') : t('po.closedToast'));
      setActionModal(null);
      setReason('');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['purchases', 'order', shopId, poId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'orders', shopId] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  const po = poQuery.data?.purchaseOrder;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link to={`${base}/orders`} className="text-xs text-primary hover:underline">
            ← {t('po.listTitle')}
          </Link>
          <h1 className="font-mono text-xl font-semibold text-on-surface">
            {po?.poNumber ?? t('po.detailTitle')}
          </h1>
          {po && (
            <p className="text-sm text-on-surface-variant">
              {po.supplierSnapshot.businessName} · {formatDateIST(po.orderDate, locale)}
            </p>
          )}
        </div>
        {po && (
          <div className="flex flex-wrap gap-2">
            {canApprove && po.status === 'DRAFT' && (
              <Button
                size="sm"
                loading={confirmMutation.isPending}
                onClick={() => confirmMutation.mutate()}
              >
                {t('po.confirmAction')}
              </Button>
            )}
            {canReceive && (po.status === 'CONFIRMED' || po.status === 'PARTIALLY_RECEIVED') && (
              <Link to={`${base}/grn/new?poId=${encodeURIComponent(po.id)}`}>
                <Button size="sm" leftIcon="move_to_inbox">
                  {t('po.receiveAgainstPo')}
                </Button>
              </Link>
            )}
            {canApprove &&
              (po.status === 'DRAFT' || po.status === 'CONFIRMED') &&
              (poQuery.data?.grnCount ?? 0) === 0 && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setReason('');
                    setActionModal('cancel');
                  }}
                >
                  {t('po.cancelAction')}
                </Button>
              )}
            {canApprove && (po.status === 'CONFIRMED' || po.status === 'PARTIALLY_RECEIVED') && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setReason('');
                  setActionModal('close');
                }}
              >
                {t('po.closeAction')}
              </Button>
            )}
          </div>
        )}
      </div>

      <PurchasesSubNav />

      {notice && <Alert variant="success">{notice}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}

      {poQuery.isLoading ? (
        <LoadingState label={t('common.loading')} />
      ) : poQuery.isError || !po ? (
        <ErrorState
          title={t('po.detailTitle')}
          description={describePurchaseError(poQuery.error, t('common.noData'))}
          onRetry={() => poQuery.refetch()}
        />
      ) : (
        <>
          <Card className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <span className="text-xs text-on-surface-variant">{t('common.status')}</span>
              <div className="mt-1">
                <Badge variant={po.status === 'RECEIVED' ? 'success' : 'primary'}>
                  {t(`po.statuses.${po.status}`)}
                </Badge>
              </div>
            </div>
            <div>
              <span className="text-xs text-on-surface-variant">{t('po.grandTotal')}</span>
              <div className="mt-1 font-mono font-semibold">
                {formatInrFromPaise(po.grandTotalMinor, locale)}
              </div>
            </div>
            <div>
              <span className="text-xs text-on-surface-variant">{t('po.taxable')}</span>
              <div className="mt-1 font-mono">
                {formatInrFromPaise(po.totalTaxableMinor, locale)}
              </div>
            </div>
            <div>
              <span className="text-xs text-on-surface-variant">{t('po.freight')}</span>
              <div className="mt-1 font-mono">
                {formatInrFromPaise(po.freightChargeMinor, locale)}
              </div>
            </div>
          </Card>

          <Card className="overflow-x-auto p-0">
            <table className="min-w-full divide-y divide-outline-variant text-sm">
              <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
                <tr>
                  <th className="px-4 py-3">{t('common.product')}</th>
                  <th className="px-4 py-3 text-right">{t('po.ordered')}</th>
                  <th className="px-4 py-3 text-right">{t('po.receivedAccepted')}</th>
                  <th className="px-4 py-3 text-right">{t('po.receivedDamaged')}</th>
                  <th className="px-4 py-3 text-right">{t('po.rate')}</th>
                  <th className="px-4 py-3 text-right">{t('po.lineTotal')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {po.items.map((line) => (
                  <tr key={line.lineIndex}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{line.productName}</div>
                      <div className="font-mono text-xs text-on-surface-variant">{line.sku}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {line.qtyMilli / 1000} {line.unitCode}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-success">
                      {line.receivedAcceptedQtyMilli / 1000}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-error">
                      {line.receivedDamagedQtyMilli / 1000}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {formatInrFromPaise(line.unitCostMinor, locale)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">
                      {formatInrFromPaise(line.lineTotalMinor, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <Modal
        open={Boolean(actionModal)}
        onClose={() => setActionModal(null)}
        title={actionModal === 'cancel' ? t('po.cancelConfirmTitle') : t('po.closeConfirmTitle')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setActionModal(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={actionModal === 'cancel' ? 'danger' : 'primary'}
              loading={transitionMutation.isPending}
              onClick={() => transitionMutation.mutate()}
            >
              {t('common.confirm')}
            </Button>
          </div>
        }
      >
        <Input
          label={actionModal === 'cancel' ? t('po.cancelReasonLabel') : t('po.closeReasonLabel')}
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Modal>
    </div>
  );
}

export function PurchaseOrderDetailPage() {
  return (
    <PurchasesAccessGuard permission="purchases.read">
      <PurchaseOrderDetailContent />
    </PurchasesAccessGuard>
  );
}
