import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import type { AdjustmentMode, AdjustmentReason } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Toast } from '../../../components/feedback/Toast';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { useAuth } from '../../auth/context/authContext';
import { cn } from '../../../lib/cn';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { adjustStockApi, listProductsApi } from '../api/inventoryApi';
import { InventorySubNav } from '../components/InventorySubNav';

export function StockAdjustmentPage() {
  const { t, i18n } = useTranslation('inventory');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const [searchParams] = useSearchParams();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'inventory.manage');
  const queryClient = useQueryClient();

  const [productId, setProductId] = useState(searchParams.get('productId') ?? '');
  const [mode, setMode] = useState<AdjustmentMode>('ADD');
  const [quantity, setQuantity] = useState('');
  const [reasonCode, setReasonCode] = useState<AdjustmentReason>('PHYSICAL_COUNT');
  const [referenceId, setReferenceId] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const pendingIdempotencyKeyRef = useRef<string | null>(null);

  // Reset idempotency key whenever the user changes the adjustment payload.
  const payloadFingerprint = `${productId}|${mode}|${quantity}|${reasonCode}|${referenceId}|${notes}`;
  const lastFingerprintRef = useRef<string>(payloadFingerprint);
  if (lastFingerprintRef.current !== payloadFingerprint) {
    lastFingerprintRef.current = payloadFingerprint;
    pendingIdempotencyKeyRef.current = null;
  }

  function getOrCreateIdempotencyKey(): string {
    if (!pendingIdempotencyKeyRef.current) {
      pendingIdempotencyKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `adj_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }
    return pendingIdempotencyKeyRef.current;
  }

  const productsQuery = useQuery({
    queryKey: ['inventory', shopId, 'products', 'selector'],
    queryFn: () => listProductsApi(shopId, { status: 'active', limit: 100 }),
    enabled: Boolean(shopId),
  });

  useEffect(() => {
    if (!productId && productsQuery.data?.items[0]) {
      setProductId(productsQuery.data.items[0].id);
    }
  }, [productId, productsQuery.data]);

  const selectedProduct = (productsQuery.data?.items ?? []).find((p) => p.id === productId);
  const qtyNum = Number(quantity) || 0;
  const current = selectedProduct?.currentStock ?? 0;
  const projected =
    mode === 'ADD' ? current + qtyNum : mode === 'REMOVE' ? current - qtyNum : qtyNum;
  const delta = projected - current;

  const adjustMutation = useMutation({
    mutationFn: () =>
      adjustStockApi(shopId, productId, {
        mode,
        quantity: qtyNum,
        reasonCode,
        notes: notes.trim(),
        referenceId: referenceId.trim() || undefined,
        idempotencyKey: getOrCreateIdempotencyKey(),
      }),
    onSuccess: () => {
      pendingIdempotencyKeyRef.current = null;
      setConfirmOpen(false);
      setQuantity('');
      setNotes('');
      setReferenceId('');
      setErrorMsg(null);
      setToastMsg(t('messages.adjustmentSaved'));
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId] });
    },
    onError: (err) => {
      setConfirmOpen(false);
      setErrorMsg(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
          {t('adjustmentsTitle')}
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant">{t('adjustmentsSubtitle')}</p>
      </div>

      <InventorySubNav />

      {!canManage && <Alert variant="warning">{t('errors.noManagePermission')}</Alert>}
      <Alert variant="warning" title={t('labels.auditEnabledTitle')}>
        {t('labels.auditEnabledDesc')}
      </Alert>
      {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="space-y-4 lg:col-span-8">
          <Select
            label={t('labels.selectProduct')}
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            options={(productsQuery.data?.items ?? []).map((p) => ({
              value: p.id,
              label: `${p.name} (${formatIndianNumber(p.currentStock, locale)} ${p.unitCode})`,
            }))}
          />

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-on-surface-variant">
              {t('labels.adjustmentType')}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(['ADD', 'REMOVE', 'SET_COUNT'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={cn(
                    'cursor-pointer rounded-[var(--radius-md)] border px-3 py-2 text-xs font-medium transition-colors',
                    mode === m
                      ? 'border-primary bg-primary-container text-on-primary-container'
                      : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container-low',
                  )}
                >
                  {t(`adjustmentModes.${m}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={t('labels.quantity')}
              type="number"
              step="any"
              min="0"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              monospace
            />
            <Select
              label={t('labels.reason')}
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value as AdjustmentReason)}
              options={(['PHYSICAL_COUNT', 'DAMAGED', 'EXPIRED', 'MISSING', 'OTHER'] as const).map(
                (r) => ({ value: r, label: t(`reasons.${r}`) }),
              )}
            />
          </div>

          <Input
            label={t('labels.referenceOptional')}
            value={referenceId}
            onChange={(e) => setReferenceId(e.target.value)}
            placeholder="COUNT-2026-01"
            monospace
          />

          <Input
            label={t('labels.notes')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('placeholders.adjustmentNotes')}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              variant="primary"
              disabled={!canManage || !selectedProduct}
              leftIcon="check_circle"
              onClick={() => {
                setErrorMsg(null);
                if (qtyNum < 0 || !quantity.trim()) {
                  setErrorMsg(t('validation.invalidQuantity'));
                  return;
                }
                if (notes.trim().length < 2) {
                  setErrorMsg(t('validation.notesRequired'));
                  return;
                }
                if (projected < 0) {
                  setErrorMsg(t('validation.negativeStockBlocked'));
                  return;
                }
                setConfirmOpen(true);
              }}
            >
              {t('actions.reviewAndApply')}
            </Button>
          </div>
        </Card>

        <Card className="space-y-4 lg:col-span-4">
          <CardHeader>
            <CardTitle>{t('labels.liveImpact')}</CardTitle>
          </CardHeader>
          {selectedProduct ? (
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-on-surface-variant">{t('labels.currentStock')}</dt>
                <dd className="font-medium tabular-nums">
                  {formatIndianNumber(current, locale)} {selectedProduct.unitCode}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-on-surface-variant">{t('labels.delta')}</dt>
                <dd
                  className={cn(
                    'font-semibold tabular-nums',
                    delta > 0
                      ? 'text-success'
                      : delta < 0
                        ? 'text-error'
                        : 'text-on-surface-variant',
                  )}
                >
                  {delta > 0 ? '+' : ''}
                  {formatIndianNumber(delta, locale)} {selectedProduct.unitCode}
                </dd>
              </div>
              <div className="flex justify-between border-t border-outline-variant pt-3">
                <dt className="font-semibold text-on-surface">{t('labels.resultingStock')}</dt>
                <dd
                  className={cn(
                    'text-lg font-bold tabular-nums',
                    projected < 0 ? 'text-error' : 'text-primary',
                  )}
                >
                  {formatIndianNumber(projected, locale)} {selectedProduct.unitCode}
                </dd>
              </div>
              <div className="flex justify-between text-xs text-on-surface-variant">
                <dt>{t('labels.valueImpact')}</dt>
                <dd className="tabular-nums">
                  {formatInrFromPaise(
                    Math.round(delta * selectedProduct.purchasePriceMinor),
                    locale,
                  )}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-on-surface-variant">{t('empty.products')}</p>
          )}
        </Card>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('confirm.adjustmentTitle')}
        description={t('confirm.adjustmentDesc')}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setConfirmOpen(false)}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={adjustMutation.isPending}
              onClick={() => adjustMutation.mutate()}
            >
              {t('actions.confirmAdjustment')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface">
          {selectedProduct?.name}: {formatIndianNumber(current, locale)} →{' '}
          <strong>{formatIndianNumber(projected, locale)}</strong> {selectedProduct?.unitCode}
        </p>
      </Modal>

      {toastMsg && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
          <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
        </div>
      )}
    </div>
  );
}
