import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  CustomerAllocationEventDto,
  CustomerCollectionMethod,
  CustomerDto,
  CustomerPaymentDto,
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
import { formatPaiseToRupees, parseRupeesToPaise } from '../../../lib/money';
import {
  generateCustomerIdempotencyKey,
  getCustomerApi,
  listCustomerReceivablesApi,
  recordCustomerPaymentApi,
} from '../api/customersApi';
import { ConfirmFinancialActionModal } from './ConfirmFinancialActionModal';
import { CustomerPicker } from './CustomerPicker';

type AllocationMode = 'AUTO_FIFO' | 'UNALLOCATED' | 'EXPLICIT';

const COLLECTION_METHODS: CustomerCollectionMethod[] = [
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
  'CHEQUE',
  'OTHER',
];

export interface PaymentCollectionFormProps {
  shopId: string;
  initialCustomer?: CustomerDto | null;
  onSuccess?: (result: {
    payment: CustomerPaymentDto;
    allocationEvent: CustomerAllocationEventDto | null;
    replayed: boolean;
  }) => void;
}

export function PaymentCollectionForm({
  shopId,
  initialCustomer = null,
  onSuccess,
}: PaymentCollectionFormProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  // Critical Cashier restriction: Cashiers do NOT have customers.ledger.read.
  // NEVER fetch receivables or expose arbitrary allocation unless permitted!
  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');

  const idempotencyKeyRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);

  const [customer, setCustomer] = useState<CustomerDto | null>(initialCustomer);
  const [amountRupees, setAmountRupees] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [method, setMethod] = useState<CustomerCollectionMethod>('CASH');
  const [referenceNo, setReferenceNo] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [bankName, setBankName] = useState('');
  const [allocationMode, setAllocationMode] = useState<AllocationMode>('AUTO_FIFO');
  const [explicitAmounts, setExplicitAmounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resultData, setResultData] = useState<{
    payment: CustomerPaymentDto;
    allocationEvent: CustomerAllocationEventDto | null;
    replayed: boolean;
  } | null>(null);

  // Refresh the selected customer summary (customers.read only — safe for Cashiers)
  // so the picker chip balance updates immediately after a payment is recorded.
  const liveCustomerQuery = useQuery({
    queryKey: ['customers', shopId, 'detail', customer?.id],
    queryFn: () => getCustomerApi(shopId, customer!.id),
    enabled: Boolean(shopId && customer?.id),
  });
  const activeCustomer = liveCustomerQuery.data?.customer ?? customer;

  // Strictly gated by BOTH canReadLedger AND EXPLICIT mode!
  const receivablesQuery = useQuery({
    queryKey: ['customers', shopId, 'receivables', activeCustomer?.id, 'open'],
    queryFn: () =>
      listCustomerReceivablesApi(shopId, activeCustomer!.id, {
        status: 'ALL',
        page: 1,
        limit: 50,
      }),
    enabled: Boolean(shopId && activeCustomer && canReadLedger && allocationMode === 'EXPLICIT'),
  });

  const openReceivables = (receivablesQuery.data?.items ?? []).filter(
    (r) => r.status === 'OPEN' || r.status === 'PARTIALLY_PAID',
  );

  const buildExplicitAllocations = (): {
    allocations: Array<{ receivableId: string; amountMinor: number }>;
    error: string | null;
  } => {
    const out: Array<{ receivableId: string; amountMinor: number }> = [];
    for (const r of openReceivables) {
      const raw = (explicitAmounts[r.id] ?? '').trim();
      if (!raw) continue;
      const parsed = parseRupeesToPaise(raw);
      if (parsed === null || parsed < 0) {
        return { allocations: [], error: t('validation.invalidAmount') };
      }
      if (parsed > r.outstandingMinor) {
        return { allocations: [], error: t('payments.allocationExceedsBill') };
      }
      if (parsed > 0) {
        out.push({ receivableId: r.id, amountMinor: parsed });
      }
    }
    return { allocations: out, error: null };
  };

  const mutation = useMutation({
    mutationFn: () => {
      if (!activeCustomer) throw new Error(t('validation.selectCustomer'));
      const amountMinor = parseRupeesToPaise(amountRupees);
      if (amountMinor === null || amountMinor <= 0) {
        throw new Error(t('validation.invalidPositiveAmount'));
      }
      const effectiveMode: AllocationMode = canReadLedger
        ? allocationMode
        : allocationMode === 'UNALLOCATED'
          ? 'UNALLOCATED'
          : 'AUTO_FIFO';

      const allocations =
        effectiveMode === 'EXPLICIT' ? buildExplicitAllocations().allocations : [];

      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateCustomerIdempotencyKey('pay');
      }

      return recordCustomerPaymentApi(
        shopId,
        activeCustomer.id,
        {
          amountMinor,
          paymentDate: paymentDate || undefined,
          method,
          referenceNo: referenceNo.trim() || undefined,
          chequeDate: method === 'CHEQUE' && chequeDate ? chequeDate : undefined,
          bankName: bankName.trim() || null,
          autoAllocateFifo: effectiveMode === 'AUTO_FIFO',
          allocations,
          notes: notes.trim() || null,
        },
        idempotencyKeyRef.current,
      );
    },
    onSuccess: (res) => {
      submitLockRef.current = false;
      idempotencyKeyRef.current = null;
      setConfirmOpen(false);
      setFormError(null);
      setResultData(res);
      setAmountRupees('');
      setReferenceNo('');
      setChequeDate('');
      setBankName('');
      setExplicitAmounts({});
      setNotes('');
      void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
      onSuccess?.(res);
    },
    onError: (err) => {
      submitLockRef.current = false;
      setConfirmOpen(false);
      if (err instanceof ApiClientError) {
        setFormError(err.message);
      } else {
        setFormError(t('errors.saveFailed'));
      }
    },
  });

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || mutation.isPending) return;
    setFormError(null);

    if (!activeCustomer) {
      setFormError(t('validation.selectCustomer'));
      return;
    }
    if (activeCustomer.status === 'ARCHIVED') {
      setFormError(t('validation.customerArchived'));
      return;
    }
    const parsed = parseRupeesToPaise(amountRupees);
    if (parsed === null || parsed <= 0) {
      setFormError(t('validation.invalidPositiveAmount'));
      return;
    }
    if (method === 'CHEQUE' && !referenceNo.trim()) {
      setFormError(t('payments.chequeRefRequired'));
      return;
    }
    if (canReadLedger && allocationMode === 'EXPLICIT') {
      const built = buildExplicitAllocations();
      if (built.error) {
        setFormError(built.error);
        return;
      }
      if (built.allocations.length === 0) {
        setFormError(t('payments.explicitEmptyError'));
        return;
      }
      const totalBig = built.allocations.reduce((sum, a) => sum + BigInt(a.amountMinor), 0n);
      if (totalBig > BigInt(parsed)) {
        setFormError(t('payments.allocationExceedsPayment'));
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

  return (
    <div className="space-y-5">
      {!canReadLedger && <Alert variant="info">{t('payments.cashierScopeNotice')}</Alert>}

      {resultData && (
        <Card className="space-y-3 border-primary/40 bg-primary-container/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-on-surface">{t('payments.successTitle')}</h3>
            <div className="flex items-center gap-2">
              <Badge variant="success">{resultData.payment.status}</Badge>
              <span className="font-mono text-xs text-on-surface-variant">
                {resultData.payment.receiptNumber}
              </span>
            </div>
          </div>
          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-on-surface-variant">{t('payments.amount')}</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-primary">
                {formatPaiseToRupees(resultData.payment.amountMinor, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">{t('payments.allocated')}</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-on-surface">
                {formatPaiseToRupees(resultData.payment.allocatedTotalMinor, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">{t('fields.unallocatedAdvance')}</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-on-surface">
                {formatPaiseToRupees(resultData.payment.unallocatedAdvanceMinor, locale)}
              </dd>
            </div>
          </dl>
          {resultData.payment.allocations.length > 0 && canReadLedger && (
            <div className="space-y-1 border-t border-outline-variant pt-2 text-xs">
              <p className="font-medium text-on-surface-variant">
                {t('payments.allocatedBillsTitle')}
              </p>
              <ul className="space-y-0.5 font-mono tabular-nums">
                {resultData.payment.allocations.map((a) => (
                  <li key={`${a.receivableId}-${a.allocatedAt}`} className="flex justify-between">
                    <span>{a.receivableNumber}</span>
                    <span>{formatPaiseToRupees(a.allocatedMinor, locale)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {formError && <Alert variant="error">{formError}</Alert>}

      <form onSubmit={handleOpenConfirm} className="space-y-5" noValidate>
        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>{t('payments.collectTitle')}</CardTitle>
          </CardHeader>

          <CustomerPicker
            shopId={shopId}
            label={t('fields.customer')}
            selectedCustomer={activeCustomer}
            onSelect={(c) => {
              setCustomer(c);
              setExplicitAmounts({});
              setResultData(null);
              idempotencyKeyRef.current = null;
            }}
            onClear={
              initialCustomer
                ? undefined
                : () => {
                    setCustomer(null);
                    setExplicitAmounts({});
                    setResultData(null);
                    idempotencyKeyRef.current = null;
                  }
            }
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label={t('payments.amountLabel')}
              placeholder="500.00"
              value={amountRupees}
              onChange={(e) => {
                setAmountRupees(e.target.value);
                idempotencyKeyRef.current = null;
              }}
              required
            />
            <Input
              label={t('payments.date')}
              type="date"
              value={paymentDate}
              onChange={(e) => {
                setPaymentDate(e.target.value);
                idempotencyKeyRef.current = null;
              }}
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-on-surface-variant">{t('payments.method')}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
              {COLLECTION_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMethod(m);
                    idempotencyKeyRef.current = null;
                  }}
                  className={`cursor-pointer rounded-[var(--radius-md)] border px-3 py-2 text-xs font-medium transition-colors ${
                    method === m
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  }`}
                >
                  {t(`payments.methods.${m}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {method !== 'CASH' && (
              <Input
                label={
                  method === 'CHEQUE'
                    ? t('payments.chequeNumberLabel')
                    : t('payments.referenceLabel')
                }
                placeholder={method === 'UPI' ? 'UTR...' : ''}
                value={referenceNo}
                required={method === 'CHEQUE'}
                onChange={(e) => {
                  setReferenceNo(e.target.value);
                  idempotencyKeyRef.current = null;
                }}
              />
            )}
            {method === 'CHEQUE' && (
              <Input
                label={t('payments.chequeDateLabel')}
                type="date"
                value={chequeDate}
                onChange={(e) => {
                  setChequeDate(e.target.value);
                  idempotencyKeyRef.current = null;
                }}
              />
            )}
            {(method === 'CHEQUE' || method === 'BANK_TRANSFER') && (
              <Input
                label={t('payments.bankNameLabel')}
                value={bankName}
                onChange={(e) => {
                  setBankName(e.target.value);
                  idempotencyKeyRef.current = null;
                }}
              />
            )}
          </div>

          <Select
            label={t('payments.allocationModeLabel')}
            value={
              canReadLedger
                ? allocationMode
                : allocationMode === 'UNALLOCATED'
                  ? 'UNALLOCATED'
                  : 'AUTO_FIFO'
            }
            onChange={(e) => {
              setAllocationMode(e.target.value as AllocationMode);
              idempotencyKeyRef.current = null;
            }}
            options={[
              { value: 'AUTO_FIFO', label: t('payments.modeAutoFifo') },
              { value: 'UNALLOCATED', label: t('payments.modeUnallocated') },
              ...(canReadLedger ? [{ value: 'EXPLICIT', label: t('payments.modeExplicit') }] : []),
            ]}
          />

          {canReadLedger && allocationMode === 'EXPLICIT' && activeCustomer && (
            <div className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4">
              <p className="text-xs font-medium text-on-surface">
                {t('payments.selectBillsTitle')}
              </p>
              {receivablesQuery.isLoading ? (
                <LoadingState />
              ) : receivablesQuery.isError ? (
                <ErrorState
                  description={
                    receivablesQuery.error instanceof Error
                      ? receivablesQuery.error.message
                      : t('errors.loadFailed')
                  }
                  onRetry={() => void receivablesQuery.refetch()}
                />
              ) : openReceivables.length === 0 ? (
                <p className="text-xs text-on-surface-variant">{t('payments.noOpenBills')}</p>
              ) : (
                <div className="space-y-2">
                  {openReceivables.map((rec) => (
                    <div
                      key={rec.id}
                      className="grid grid-cols-1 items-center gap-2 rounded-[var(--radius-sm)] border border-outline-variant bg-surface p-3 sm:grid-cols-3"
                    >
                      <div className="sm:col-span-2">
                        <p className="font-mono text-xs font-semibold text-on-surface">
                          {rec.receivableNumber}
                          {rec.invoiceNumber ? ` • ${rec.invoiceNumber}` : ''}
                        </p>
                        <p className="text-[11px] text-on-surface-variant tabular-nums">
                          {t('fields.grossOutstanding')}:{' '}
                          {formatPaiseToRupees(rec.outstandingMinor, locale)}
                        </p>
                      </div>
                      <Input
                        label={t('payments.allocateAmountLabel')}
                        placeholder="0.00"
                        value={explicitAmounts[rec.id] ?? ''}
                        onChange={(e) => {
                          setExplicitAmounts((prev) => ({ ...prev, [rec.id]: e.target.value }));
                          idempotencyKeyRef.current = null;
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <Input
            label={t('fields.notes')}
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              idempotencyKeyRef.current = null;
            }}
          />

          <div className="flex justify-end">
            <Button
              variant="primary"
              size="sm"
              type="submit"
              loading={mutation.isPending}
              leftIcon="payments"
            >
              {t('payments.submitAction')}
            </Button>
          </div>
        </Card>
      </form>

      <ConfirmFinancialActionModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('payments.confirmTitle')}
        description={t('payments.confirmDescription', {
          name: activeCustomer?.name ?? '',
          amount: parsedAmount !== null ? formatPaiseToRupees(parsedAmount, locale) : '—',
          method: t(`payments.methods.${method}`),
        })}
        confirmLabel={t('payments.confirmAction')}
        confirmVariant="primary"
        submitting={mutation.isPending}
        errorMessage={formError}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
