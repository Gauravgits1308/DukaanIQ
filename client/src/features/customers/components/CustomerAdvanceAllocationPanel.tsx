import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  CustomerAllocationEventDto,
  CustomerPaymentDto,
  CustomerStatus,
} from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { ApiClientError } from '../../../lib/apiClient';
import { formatDateIST } from '../../../lib/format';
import { formatPaiseToRupees, parseRupeesToPaise } from '../../../lib/money';
import {
  allocateCustomerAdvanceApi,
  generateCustomerIdempotencyKey,
  getCustomerAdvancesApi,
  listCustomerReceivablesApi,
} from '../api/customersApi';
import { ConfirmFinancialActionModal } from './ConfirmFinancialActionModal';

type ReallocationMode = 'EXPLICIT' | 'AUTO_FIFO';

export interface CustomerAdvanceAllocationPanelProps {
  shopId: string;
  customerId: string;
  customerStatus: CustomerStatus;
  onAllocated?: (result: {
    payment: CustomerPaymentDto;
    allocationEvent: CustomerAllocationEventDto;
    replayed: boolean;
  }) => void;
}

export function CustomerAdvanceAllocationPanel({
  shopId,
  customerId,
  customerStatus,
  onAllocated,
}: CustomerAdvanceAllocationPanelProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  // Strictly enforce BOTH permissions before any query runs:
  // Cashiers lack customers.ledger.read and must NEVER call /advances or /receivables.
  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');
  const canCollect = hasPermission(shopId, 'customers.payments.collect');
  const canReallocate = canReadLedger && canCollect;

  const idempotencyKeyRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);

  const [selectedPaymentId, setSelectedPaymentId] = useState<string>('');
  const [mode, setMode] = useState<ReallocationMode>('EXPLICIT');
  const [selectedReceivableId, setSelectedReceivableId] = useState<string>('');
  const [amountRupees, setAmountRupees] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastResult, setLastResult] = useState<{
    payment: CustomerPaymentDto;
    allocationEvent: CustomerAllocationEventDto;
    replayed: boolean;
  } | null>(null);

  const advancesQuery = useQuery({
    queryKey: ['customers', shopId, 'advances', customerId],
    queryFn: () => getCustomerAdvancesApi(shopId, customerId),
    enabled: Boolean(shopId && customerId && canReallocate),
  });

  const receivablesQuery = useQuery({
    queryKey: ['customers', shopId, 'receivables', customerId, 'open-for-advance'],
    queryFn: () =>
      listCustomerReceivablesApi(shopId, customerId, {
        status: 'ALL',
        page: 1,
        limit: 100,
      }),
    enabled: Boolean(shopId && customerId && canReallocate),
  });

  const advances = advancesQuery.data?.items ?? [];
  const openReceivables = (receivablesQuery.data?.items ?? []).filter(
    (r) => (r.status === 'OPEN' || r.status === 'PARTIALLY_PAID') && r.outstandingMinor > 0,
  );

  const selectedAdvance = advances.find((a) => a.id === selectedPaymentId) ?? null;
  const selectedReceivable = openReceivables.find((r) => r.id === selectedReceivableId) ?? null;

  const mutation = useMutation({
    mutationFn: () => {
      if (!selectedAdvance) {
        throw new Error(t('advanceAllocation.selectAdvanceRequired'));
      }
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateCustomerIdempotencyKey('advalloc');
      }

      if (mode === 'AUTO_FIFO') {
        return allocateCustomerAdvanceApi(
          shopId,
          customerId,
          selectedAdvance.id,
          { autoAllocateFifo: true, allocations: [] },
          idempotencyKeyRef.current,
        );
      }

      if (!selectedReceivable) {
        throw new Error(t('advanceAllocation.selectReceivableRequired'));
      }
      const amountMinor = parseRupeesToPaise(amountRupees);
      if (amountMinor === null || amountMinor <= 0) {
        throw new Error(t('validation.invalidPositiveAmount'));
      }
      return allocateCustomerAdvanceApi(
        shopId,
        customerId,
        selectedAdvance.id,
        {
          autoAllocateFifo: false,
          allocations: [{ receivableId: selectedReceivable.id, amountMinor }],
        },
        idempotencyKeyRef.current,
      );
    },
    onSuccess: (res) => {
      submitLockRef.current = false;
      idempotencyKeyRef.current = null;
      setConfirmOpen(false);
      setFormError(null);
      setLastResult(res);
      setSelectedPaymentId('');
      setSelectedReceivableId('');
      setAmountRupees('');

      void queryClient.invalidateQueries({ queryKey: ['customers', shopId, 'detail', customerId] });
      void queryClient.invalidateQueries({
        queryKey: ['customers', shopId, 'summary', customerId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['customers', shopId, 'advances', customerId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['customers', shopId, 'receivables', customerId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['customers', shopId, 'payments', customerId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['customers', shopId, 'ledger', customerId],
      });
      void queryClient.invalidateQueries({ queryKey: ['customers', shopId, 'list'] });
      onAllocated?.(res);
    },
    onError: (err) => {
      submitLockRef.current = false;
      setConfirmOpen(false);
      if (err instanceof ApiClientError) {
        setFormError(
          err.code === 'IDEMPOTENCY_KEY_REUSED'
            ? t('advanceAllocation.idempotencyConflictError')
            : err.message,
        );
      } else {
        setFormError(t('errors.saveFailed'));
      }
    },
  });

  if (!canReallocate) {
    return null;
  }

  const resetIdempotency = () => {
    idempotencyKeyRef.current = null;
    setFormError(null);
  };

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || mutation.isPending) return;
    setFormError(null);

    if (customerStatus === 'ARCHIVED') {
      setFormError(t('validation.customerArchived'));
      return;
    }
    if (!selectedAdvance) {
      setFormError(t('advanceAllocation.selectAdvanceRequired'));
      return;
    }
    if (mode === 'EXPLICIT') {
      if (!selectedReceivable) {
        setFormError(t('advanceAllocation.selectReceivableRequired'));
        return;
      }
      const parsed = parseRupeesToPaise(amountRupees);
      if (parsed === null || parsed <= 0) {
        setFormError(t('validation.invalidPositiveAmount'));
        return;
      }
      if (parsed > selectedAdvance.unallocatedAdvanceMinor) {
        setFormError(t('advanceAllocation.exceedsAdvanceError'));
        return;
      }
      if (parsed > selectedReceivable.outstandingMinor) {
        setFormError(t('advanceAllocation.exceedsReceivableError'));
        return;
      }
    }
    setConfirmOpen(true);
  };

  const handleConfirm = () => {
    if (submitLockRef.current || mutation.isPending) return;
    submitLockRef.current = true;
    mutation.mutate();
  };

  const parsedAmount = parseRupeesToPaise(amountRupees);
  const isLoading = advancesQuery.isLoading || receivablesQuery.isLoading;
  const isError = advancesQuery.isError || receivablesQuery.isError;
  const errorObj = advancesQuery.error ?? receivablesQuery.error;

  return (
    <Card className="space-y-4">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>{t('advanceAllocation.title')}</CardTitle>
          <p className="mt-1 text-xs text-on-surface-variant">{t('advanceAllocation.subtitle')}</p>
        </div>
        {advancesQuery.data && (
          <Badge variant="outline">
            {t('advanceAllocation.totalAvailableBadge', {
              amount: formatPaiseToRupees(advancesQuery.data.totalUnallocatedAdvanceMinor, locale),
            })}
          </Badge>
        )}
      </CardHeader>

      {customerStatus === 'ARCHIVED' && (
        <Alert variant="warning">{t('validation.customerArchived')}</Alert>
      )}

      {lastResult && (
        <div className="space-y-2 rounded-[var(--radius-md)] border border-primary/40 bg-primary-container/20 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-on-surface">
              {t('advanceAllocation.successTitle')}
            </span>
            <span className="font-mono text-on-surface-variant">
              {lastResult.payment.receiptNumber}
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <dt className="text-on-surface-variant">{t('advanceAllocation.allocatedNow')}</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-primary">
                {formatPaiseToRupees(lastResult.allocationEvent.allocatedTotalMinor, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">
                {t('advanceAllocation.resultingAllocatedTotal')}
              </dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-on-surface">
                {formatPaiseToRupees(
                  lastResult.allocationEvent.resultingAllocatedTotalMinor,
                  locale,
                )}
              </dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">{t('advanceAllocation.remainingAdvance')}</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-on-surface">
                {formatPaiseToRupees(
                  lastResult.allocationEvent.resultingUnallocatedAdvanceMinor,
                  locale,
                )}
              </dd>
            </div>
          </dl>
          {lastResult.allocationEvent.allocations.length > 0 && (
            <ul className="space-y-0.5 border-t border-outline-variant pt-2 font-mono tabular-nums">
              {lastResult.allocationEvent.allocations.map((a) => (
                <li key={`${a.receivableId}-${a.allocatedAt}`} className="flex justify-between">
                  <span>{a.receivableNumber}</span>
                  <span>{formatPaiseToRupees(a.allocatedMinor, locale)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {formError && <Alert variant="error">{formError}</Alert>}

      {isLoading ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState
          description={errorObj instanceof Error ? errorObj.message : t('errors.loadFailed')}
          onRetry={() => {
            void advancesQuery.refetch();
            void receivablesQuery.refetch();
          }}
        />
      ) : advances.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-4 py-3 text-xs text-on-surface-variant">
          {t('advanceAllocation.emptyAdvances')}
        </p>
      ) : (
        <form onSubmit={handleOpenConfirm} className="space-y-4" noValidate>
          <div className="space-y-2">
            <p className="text-xs font-medium text-on-surface-variant">
              {t('advanceAllocation.selectAdvanceLabel')}
            </p>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {advances.map((adv) => {
                const isSelected = adv.id === selectedPaymentId;
                return (
                  <button
                    key={adv.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedPaymentId(adv.id);
                      resetIdempotency();
                    }}
                    className={`cursor-pointer rounded-[var(--radius-md)] border p-3 text-left transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary-container/25'
                        : 'border-outline-variant bg-surface hover:bg-surface-container-low'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-on-surface">
                        {adv.receiptNumber}
                      </span>
                      <Badge variant="outline">{t(`payments.methods.${adv.method}`)}</Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-on-surface-variant">
                      {formatDateIST(`${adv.paymentDate}T00:00:00+05:30`, locale)}
                      {adv.referenceNo ? ` • ${adv.referenceNo}` : ''}
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-primary">
                      {formatPaiseToRupees(adv.unallocatedAdvanceMinor, locale)}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {openReceivables.length === 0 ? (
            <p className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-4 py-3 text-xs text-on-surface-variant">
              {t('advanceAllocation.emptyReceivables')}
            </p>
          ) : (
            <>
              <Select
                label={t('advanceAllocation.modeLabel')}
                value={mode}
                disabled={customerStatus === 'ARCHIVED'}
                onChange={(e) => {
                  setMode(e.target.value as ReallocationMode);
                  resetIdempotency();
                }}
                options={[
                  { value: 'EXPLICIT', label: t('advanceAllocation.modeExplicit') },
                  { value: 'AUTO_FIFO', label: t('advanceAllocation.modeAutoFifo') },
                ]}
              />

              {mode === 'EXPLICIT' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-on-surface-variant">
                      {t('advanceAllocation.selectReceivableLabel')}
                    </p>
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                      {openReceivables.map((rec) => {
                        const isSelected = rec.id === selectedReceivableId;
                        return (
                          <button
                            key={rec.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setSelectedReceivableId(rec.id);
                              resetIdempotency();
                            }}
                            className={`cursor-pointer rounded-[var(--radius-md)] border p-3 text-left transition-colors ${
                              isSelected
                                ? 'border-primary bg-primary-container/25'
                                : 'border-outline-variant bg-surface hover:bg-surface-container-low'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-xs font-semibold text-on-surface">
                                {rec.receivableNumber}
                              </span>
                              <Badge variant={rec.daysPastDue > 0 ? 'error' : 'outline'}>
                                {rec.status}
                              </Badge>
                            </div>
                            <p className="mt-1 text-[11px] text-on-surface-variant">
                              {t('advanceAllocation.dueDateLabel')}:{' '}
                              {formatDateIST(`${rec.dueDate}T00:00:00+05:30`, locale)}
                              {rec.invoiceNumber ? ` • ${rec.invoiceNumber}` : ''}
                            </p>
                            <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-error">
                              {formatPaiseToRupees(rec.outstandingMinor, locale)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="max-w-xs">
                    <Input
                      label={t('advanceAllocation.amountLabel')}
                      placeholder="100.00"
                      value={amountRupees}
                      disabled={customerStatus === 'ARCHIVED'}
                      onChange={(e) => {
                        setAmountRupees(e.target.value);
                        resetIdempotency();
                      }}
                      required
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  type="submit"
                  disabled={customerStatus === 'ARCHIVED'}
                  loading={mutation.isPending}
                  leftIcon="call_split"
                >
                  {t('advanceAllocation.submitAction')}
                </Button>
              </div>
            </>
          )}
        </form>
      )}

      <ConfirmFinancialActionModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('advanceAllocation.confirmTitle')}
        description={
          mode === 'AUTO_FIFO'
            ? t('advanceAllocation.confirmAutoDescription', {
                receipt: selectedAdvance?.receiptNumber ?? '',
                available: selectedAdvance
                  ? formatPaiseToRupees(selectedAdvance.unallocatedAdvanceMinor, locale)
                  : '—',
              })
            : t('advanceAllocation.confirmExplicitDescription', {
                amount: parsedAmount !== null ? formatPaiseToRupees(parsedAmount, locale) : '—',
                receipt: selectedAdvance?.receiptNumber ?? '',
                receivable: selectedReceivable?.receivableNumber ?? '',
              })
        }
        confirmLabel={t('advanceAllocation.confirmAction')}
        confirmVariant="primary"
        submitting={mutation.isPending}
        errorMessage={formError}
        onConfirm={handleConfirm}
      />
    </Card>
  );
}
