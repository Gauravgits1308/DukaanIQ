import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import type { Locale } from '../../../config/env';
import type { RefundMethod, ReturnCondition, ReturnReasonCode } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import {
  createReturnApi,
  generateIdempotencyKey,
  getSaleDetailsApi,
  listSalesApi,
} from '../api/posApi';
import { PosSubNav } from '../components/PosSubNav';

interface ReturnDraftLine {
  qty: string;
  condition: ReturnCondition;
}

export function ReturnsRefundsPage() {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canReturn = hasPermission(shopId, 'pos.returns.create');
  const canRefund = hasPermission(shopId, 'pos.refunds.process');

  const [selectedSaleId, setSelectedSaleId] = useState(searchParams.get('saleId') ?? '');
  const [draft, setDraft] = useState<Record<string, ReturnDraftLine>>({});
  const [reasonCode, setReasonCode] = useState<ReturnReasonCode>('CUSTOMER_RETURN');
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('CASH');
  const [refundRef, setRefundRef] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const pendingKeyRef = useRef<string | null>(null);

  const salesQuery = useQuery({
    queryKey: ['pos', shopId, 'sales', 'return-picker'],
    queryFn: () => listSalesApi(shopId, { limit: 50 }),
    enabled: Boolean(shopId),
  });

  const detailQuery = useQuery({
    queryKey: ['pos', shopId, 'sale', selectedSaleId],
    queryFn: () => getSaleDetailsApi(shopId, selectedSaleId),
    enabled: Boolean(shopId && selectedSaleId),
  });

  useEffect(() => {
    setDraft({});
    pendingKeyRef.current = null;
  }, [selectedSaleId]);

  const sale = detailQuery.data?.sale;
  const lineEntries = (sale?.items ?? []).map((item) => {
    const returnable = Math.max(0, item.quantity - item.returnedQuantity);
    const d = draft[item.lineId] ?? { qty: '0', condition: 'SELLABLE' as ReturnCondition };
    const qtyNum = Number(d.qty) || 0;
    return { item, returnable, qtyNum, condition: d.condition };
  });

  const selectedLines = lineEntries.filter((l) => l.qtyNum > 0);
  const estimatedRefundMinor = selectedLines.reduce((acc, l) => {
    if (l.item.quantity <= 0) return acc;
    return acc + Math.round((l.item.lineTotalMinor * l.qtyNum) / l.item.quantity);
  }, 0);

  const submitMutation = useMutation({
    mutationFn: () => {
      if (!pendingKeyRef.current) {
        pendingKeyRef.current = generateIdempotencyKey('ret');
      }
      return createReturnApi(
        shopId,
        selectedSaleId,
        {
          items: selectedLines.map((l) => ({
            saleLineId: l.item.lineId,
            quantity: l.qtyNum,
            condition: l.condition,
            restockable: l.condition === 'SELLABLE',
          })),
          reasonCode,
          notes: notes.trim() || undefined,
          refundMethod: canRefund ? refundMethod : undefined,
          refundReference: canRefund ? refundRef.trim() || undefined : undefined,
        },
        pendingKeyRef.current,
      );
    },
    onSuccess: (res) => {
      pendingKeyRef.current = null;
      setDraft({});
      setNotes('');
      setRefundRef('');
      setErrorMsg(null);
      setToast(
        t('messages.returnCreated', {
          number: res.returnRecord.returnNumber,
        }),
      );
      void queryClient.invalidateQueries({ queryKey: ['pos', shopId] });
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : t('errors.saveFailed')),
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
          {t('returns.title')}
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant">{t('returns.subtitle')}</p>
      </div>

      <PosSubNav />

      {!canReturn && <Alert variant="warning">{t('returns.noPermission')}</Alert>}
      {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

      <Card className="space-y-3">
        <Select
          label={t('returns.step1SelectSale')}
          value={selectedSaleId}
          onChange={(e) => setSelectedSaleId(e.target.value)}
          options={[
            { value: '', label: t('returns.selectInvoicePlaceholder') },
            ...(salesQuery.data?.items ?? [])
              .filter((s) => s.status !== 'VOIDED')
              .map((s) => ({
                value: s.id,
                label: `${s.invoiceNumber} • ${s.customerSnapshot.name} • ${formatInrFromPaise(s.grandTotalMinor, locale)}`,
              })),
          ]}
        />
      </Card>

      {!sale ? (
        <EmptyState icon="assignment_return" title={t('empty.selectSaleForReturn')} />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <Card className="space-y-4 lg:col-span-8">
            <CardHeader>
              <CardTitle>{t('returns.step2Items')}</CardTitle>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const next: Record<string, ReturnDraftLine> = {};
                  for (const l of lineEntries) {
                    if (l.returnable > 0) {
                      next[l.item.lineId] = { qty: String(l.returnable), condition: 'SELLABLE' };
                    }
                  }
                  setDraft(next);
                }}
              >
                {t('actions.selectFullReturn')}
              </Button>
            </CardHeader>

            <div className="space-y-3">
              {lineEntries.map(({ item, returnable, qtyNum, condition }) => (
                <div
                  key={item.lineId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-on-surface">{item.name}</p>
                    <p className="text-on-surface-variant tabular-nums">
                      {t('returns.purchased')}: {formatIndianNumber(item.quantity, locale)}{' '}
                      {item.unitCode} • {t('returns.remaining')}:{' '}
                      {formatIndianNumber(returnable, locale)} {item.unitCode}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label={`${t('returns.condition')} ${item.name}`}
                      value={condition}
                      disabled={returnable === 0}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          [item.lineId]: {
                            qty: prev[item.lineId]?.qty ?? String(qtyNum),
                            condition: e.target.value as ReturnCondition,
                          },
                        }))
                      }
                      options={[
                        { value: 'SELLABLE', label: t('returns.sellableRestock') },
                        { value: 'DAMAGED', label: t('returns.damagedNoRestock') },
                      ]}
                      className="w-44"
                    />
                    <Input
                      aria-label={`${t('returns.returnQty')} ${item.name}`}
                      type="number"
                      min="0"
                      max={returnable}
                      step="any"
                      disabled={returnable === 0}
                      value={draft[item.lineId]?.qty ?? '0'}
                      onChange={(e) => {
                        pendingKeyRef.current = null;
                        setDraft((prev) => ({
                          ...prev,
                          [item.lineId]: { qty: e.target.value, condition },
                        }));
                      }}
                      className="w-20"
                      monospace
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label={t('returns.reason')}
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value as ReturnReasonCode)}
                options={(
                  [
                    'CUSTOMER_RETURN',
                    'DAMAGED',
                    'EXPIRED',
                    'WRONG_ITEM',
                    'QUALITY_ISSUE',
                    'OTHER',
                  ] as const
                ).map((r) => ({ value: r, label: t(`returnReasons.${r}`) }))}
              />
              <Input
                label={t('labels.notesOptional')}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </Card>

          <Card className="space-y-4 lg:col-span-4">
            <CardHeader>
              <CardTitle>{t('returns.step3Summary')}</CardTitle>
              <Badge variant="outline">{selectedLines.length}</Badge>
            </CardHeader>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-on-surface-variant">{t('returns.estimatedRefund')}</dt>
                <dd className="font-mono text-base font-bold tabular-nums text-error">
                  {formatInrFromPaise(estimatedRefundMinor, locale)}
                </dd>
              </div>
            </dl>

            {selectedLines.some((l) => l.condition === 'DAMAGED') && (
              <Alert variant="warning">{t('returns.damagedWarning')}</Alert>
            )}

            {canRefund && (
              <div className="space-y-3 border-t border-outline-variant pt-3">
                <Select
                  label={t('returns.refundMethod')}
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as RefundMethod)}
                  options={[
                    { value: 'CASH', label: t('methods.CASH') },
                    { value: 'UPI_MANUAL', label: `${t('methods.UPI')} (Manual)` },
                    { value: 'CARD_MANUAL', label: `${t('methods.CARD')} (Manual)` },
                  ]}
                />
                {refundMethod !== 'CASH' && (
                  <Input
                    label={t('payment.upiRefOptional')}
                    value={refundRef}
                    onChange={(e) => setRefundRef(e.target.value)}
                    monospace
                  />
                )}
              </div>
            )}

            <Button
              variant="danger"
              size="lg"
              leftIcon="assignment_return"
              className="w-full"
              loading={submitMutation.isPending}
              disabled={!canReturn || selectedLines.length === 0}
              onClick={() => {
                setErrorMsg(null);
                for (const l of selectedLines) {
                  if (l.qtyNum > l.returnable) {
                    setErrorMsg(t('returns.qtyExceedsRemaining', { name: l.item.name }));
                    return;
                  }
                }
                submitMutation.mutate();
              }}
            >
              {t('actions.confirmReturn')}
            </Button>
          </Card>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
          <Toast variant="success" message={toast} onDismiss={() => setToast(null)} />
        </div>
      )}
    </div>
  );
}
