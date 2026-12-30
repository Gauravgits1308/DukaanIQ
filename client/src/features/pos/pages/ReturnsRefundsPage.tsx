import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import type { Locale } from '../../../config/env';
import type {
  RefundDto,
  RefundMethod,
  ReturnCondition,
  ReturnReasonCode,
} from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { formatIndianNumber } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';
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

type ExcessSettlementMode = 'ORIGINAL_METHOD' | 'CUSTOMER_ADVANCE';

function refundMethodLabelKey(method: RefundMethod): string {
  switch (method) {
    case 'KHATA_ADJUSTMENT':
      return 'returns.settlementKhata';
    case 'CUSTOMER_ADVANCE':
      return 'returns.settlementAdvance';
    case 'UPI_MANUAL':
      return 'returns.settlementUpiManual';
    case 'CARD_MANUAL':
      return 'returns.settlementCardManual';
    case 'PROVIDER_REFUND':
      return 'returns.settlementProvider';
    default:
      return 'methods.CASH';
  }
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
  const [excessSettlement, setExcessSettlement] = useState<ExcessSettlementMode>('ORIGINAL_METHOD');
  const [refundRef, setRefundRef] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [confirmedRefunds, setConfirmedRefunds] = useState<RefundDto[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const pendingKeyRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);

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
    setConfirmed(false);
    setConfirmedRefunds([]);
    setExcessSettlement('ORIGINAL_METHOD');
    pendingKeyRef.current = null;
  }, [selectedSaleId]);

  const sale = detailQuery.data?.sale;
  const salePayments = detailQuery.data?.payments ?? [];
  const isCreditOrSplitSale = Boolean(
    sale &&
    (sale.paymentSummary === 'CREDIT' ||
      sale.paymentSummary === 'SPLIT' ||
      salePayments.some((p) => p.method === 'CREDIT')),
  );

  const lineEntries = (sale?.items ?? []).map((item) => {
    const returnable = Math.max(0, item.quantity - item.returnedQuantity);
    const d = draft[item.lineId] ?? { qty: '0', condition: 'SELLABLE' as ReturnCondition };
    const qtyNum = Number(d.qty) || 0;
    return { item, returnable, qtyNum, condition: d.condition };
  });

  const selectedLines = lineEntries.filter((l) => l.qtyNum > 0);
  // Display-only preview using integer milli-unit arithmetic (server remains authoritative).
  const estimatedReturnMinorBig = selectedLines.reduce((acc, l) => {
    if (l.item.quantity <= 0) return acc;
    const retMilli = BigInt(Math.round(l.qtyNum * 1000));
    const soldMilli = BigInt(Math.round(l.item.quantity * 1000));
    if (soldMilli <= 0n) return acc;
    return acc + (BigInt(l.item.lineTotalMinor) * retMilli) / soldMilli;
  }, 0n);
  const estimatedRefundMinor = Number(estimatedReturnMinorBig);

  const submitMutation = useMutation({
    mutationFn: () => {
      if (!pendingKeyRef.current) {
        pendingKeyRef.current = generateIdempotencyKey('ret');
      }
      const effectiveMethod: RefundMethod | undefined = isCreditOrSplitSale
        ? canRefund
          ? excessSettlement === 'CUSTOMER_ADVANCE'
            ? 'CUSTOMER_ADVANCE'
            : refundMethod
          : 'KHATA_ADJUSTMENT'
        : canRefund
          ? refundMethod
          : undefined;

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
          refundMethod: effectiveMethod,
          refundReference:
            canRefund &&
            effectiveMethod !== 'KHATA_ADJUSTMENT' &&
            effectiveMethod !== 'CUSTOMER_ADVANCE'
              ? refundRef.trim() || undefined
              : undefined,
          excessRefundSettlement: isCreditOrSplitSale && canRefund ? excessSettlement : undefined,
        },
        pendingKeyRef.current,
      );
    },
    onSuccess: (res) => {
      submitLockRef.current = false;
      pendingKeyRef.current = null;
      setDraft({});
      setNotes('');
      setRefundRef('');
      setConfirmed(false);
      setConfirmedRefunds(res.refunds ?? (res.refundRecord ? [res.refundRecord] : []));
      setErrorMsg(null);
      setToast(
        t('messages.returnCreated', {
          number: res.returnRecord.returnNumber,
        }),
      );
      void queryClient.invalidateQueries({ queryKey: ['pos', shopId] });
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId] });
      if (isCreditOrSplitSale) {
        void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
      }
    },
    onError: (err) => {
      submitLockRef.current = false;
      setErrorMsg(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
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

      {confirmedRefunds.length > 0 && (
        <Card className="space-y-2 border-primary/40 bg-primary-container/20">
          <h2 className="text-sm font-semibold text-on-surface">
            {t('returns.confirmedSettlementsTitle')}
          </h2>
          <ul className="divide-y divide-outline-variant text-xs">
            {confirmedRefunds.map((ref) => (
              <li key={ref.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={
                      ref.method === 'KHATA_ADJUSTMENT'
                        ? 'warning'
                        : ref.method === 'CUSTOMER_ADVANCE'
                          ? 'primary'
                          : 'outline'
                    }
                  >
                    {t(refundMethodLabelKey(ref.method))}
                  </Badge>
                  <span className="font-mono text-on-surface-variant">{ref.refundReference}</span>
                </div>
                <span className="font-mono text-sm font-semibold tabular-nums text-on-surface">
                  {formatPaiseToRupees(ref.amountMinor, locale)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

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
                label: `${s.invoiceNumber} • ${s.customerSnapshot.name} • ${formatPaiseToRupees(s.grandTotalMinor, locale)}`,
              })),
          ]}
        />

        {sale && salePayments.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant pt-3 text-xs">
            <span className="font-medium text-on-surface-variant">
              {t('returns.originalPayments')}:
            </span>
            {salePayments.map((p) => (
              <Badge key={p.id} variant={p.method === 'CREDIT' ? 'warning' : 'outline'}>
                {t(`methods.${p.method}`)}: {formatPaiseToRupees(p.amountMinor, locale)}
              </Badge>
            ))}
          </div>
        )}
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
                  pendingKeyRef.current = null;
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
                      onChange={(e) => {
                        pendingKeyRef.current = null;
                        setDraft((prev) => ({
                          ...prev,
                          [item.lineId]: {
                            qty: prev[item.lineId]?.qty ?? String(qtyNum),
                            condition: e.target.value as ReturnCondition,
                          },
                        }));
                      }}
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
                  {formatPaiseToRupees(estimatedRefundMinor, locale)}
                </dd>
              </div>
              <p className="text-[11px] text-on-surface-variant">
                {t('returns.serverAuthoritativeNote')}
              </p>
            </dl>

            {isCreditOrSplitSale && (
              <Alert variant="info">{t('returns.khataPriorityNotice')}</Alert>
            )}

            {selectedLines.some((l) => l.condition === 'DAMAGED') && (
              <Alert variant="warning">{t('returns.damagedWarning')}</Alert>
            )}

            {isCreditOrSplitSale && !canRefund && (
              <Alert variant="warning">{t('returns.khataOnlyPermissionNotice')}</Alert>
            )}

            {canRefund && (
              <div className="space-y-3 border-t border-outline-variant pt-3">
                {isCreditOrSplitSale && (
                  <Select
                    label={t('returns.excessSettlementLabel')}
                    value={excessSettlement}
                    onChange={(e) => {
                      setExcessSettlement(e.target.value as ExcessSettlementMode);
                      pendingKeyRef.current = null;
                    }}
                    options={[
                      { value: 'ORIGINAL_METHOD', label: t('returns.excessOriginalMethod') },
                      { value: 'CUSTOMER_ADVANCE', label: t('returns.excessCustomerAdvance') },
                    ]}
                  />
                )}

                {(!isCreditOrSplitSale || excessSettlement === 'ORIGINAL_METHOD') && (
                  <>
                    <Select
                      label={t('returns.refundMethod')}
                      value={refundMethod}
                      onChange={(e) => {
                        setRefundMethod(e.target.value as RefundMethod);
                        pendingKeyRef.current = null;
                      }}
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
                  </>
                )}
              </div>
            )}

            {isCreditOrSplitSale && (
              <Checkbox
                label={t('returns.confirmSettlementCheckbox')}
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
            )}

            <Button
              variant="danger"
              size="lg"
              leftIcon="assignment_return"
              className="w-full"
              loading={submitMutation.isPending}
              disabled={
                !canReturn || selectedLines.length === 0 || (isCreditOrSplitSale && !confirmed)
              }
              onClick={() => {
                if (submitLockRef.current || submitMutation.isPending) return;
                setErrorMsg(null);
                for (const l of selectedLines) {
                  if (l.qtyNum > l.returnable) {
                    setErrorMsg(t('returns.qtyExceedsRemaining', { name: l.item.name }));
                    return;
                  }
                }
                submitLockRef.current = true;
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
