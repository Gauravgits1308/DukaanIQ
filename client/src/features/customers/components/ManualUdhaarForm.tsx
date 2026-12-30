import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  CustomerCreditEligibilityDto,
  CustomerDto,
  CustomerLedgerEntryDto,
  CustomerReceivableDto,
} from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { ApiClientError } from '../../../lib/apiClient';
import { formatPaiseToRupees, parseRupeesToPaise } from '../../../lib/money';
import { createManualUdhaarApi, generateCustomerIdempotencyKey } from '../api/customersApi';
import { ConfirmFinancialActionModal } from './ConfirmFinancialActionModal';
import { CustomerPicker } from './CustomerPicker';
import { KhataBalanceSummary } from './KhataBalanceSummary';

export interface ManualUdhaarFormProps {
  shopId: string;
  policyEnabled: boolean;
  initialCustomer?: CustomerDto | null;
  onSuccess?: (result: {
    receivable: CustomerReceivableDto;
    ledgerEntry: CustomerLedgerEntryDto;
    credit: CustomerCreditEligibilityDto;
    replayed: boolean;
  }) => void;
}

export function ManualUdhaarForm({
  shopId,
  policyEnabled,
  initialCustomer = null,
  onSuccess,
}: ManualUdhaarFormProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();

  const idempotencyKeyRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);

  const [customer, setCustomer] = useState<CustomerDto | null>(initialCustomer);
  const [amountRupees, setAmountRupees] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [referenceInvoiceNumber, setReferenceInvoiceNumber] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resultData, setResultData] = useState<{
    receivable: CustomerReceivableDto;
    credit: CustomerCreditEligibilityDto;
    replayed: boolean;
  } | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      if (!customer) throw new Error(t('validation.selectCustomer'));
      const amountMinor = parseRupeesToPaise(amountRupees);
      if (amountMinor === null || amountMinor <= 0) {
        throw new Error(t('validation.invalidPositiveAmount'));
      }
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateCustomerIdempotencyKey('udhaar');
      }
      return createManualUdhaarApi(
        shopId,
        customer.id,
        {
          amountMinor,
          dueDate: dueDate || undefined,
          referenceInvoiceNumber: referenceInvoiceNumber.trim() || null,
          reason: reason.trim(),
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
      setResultData({ receivable: res.receivable, credit: res.credit, replayed: res.replayed });
      setAmountRupees('');
      setReferenceInvoiceNumber('');
      setReason('');
      setNotes('');
      setDueDate('');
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
    if (!policyEnabled || submitLockRef.current || mutation.isPending) return;
    setFormError(null);

    if (!customer) {
      setFormError(t('validation.selectCustomer'));
      return;
    }
    if (customer.status === 'ARCHIVED') {
      setFormError(t('validation.customerArchived'));
      return;
    }
    const parsed = parseRupeesToPaise(amountRupees);
    if (parsed === null || parsed <= 0) {
      setFormError(t('validation.invalidPositiveAmount'));
      return;
    }
    if (reason.trim().length < 3) {
      setFormError(t('validation.reasonMin'));
      return;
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
      {!policyEnabled && <Alert variant="warning">{t('udhaar.policyDisabledNotice')}</Alert>}

      <Alert variant="info">{t('udhaar.noFakeSaleNotice')}</Alert>

      {resultData && (
        <Card className="space-y-3 border-primary/40 bg-primary-container/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-on-surface">{t('udhaar.successTitle')}</h3>
            <span className="font-mono text-xs text-on-surface-variant">
              {resultData.receivable.receivableNumber}
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-on-surface-variant">{t('udhaar.recordedAmount')}</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-error">
                +{formatPaiseToRupees(resultData.receivable.principalMinor, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">{t('fields.grossOutstanding')}</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-on-surface">
                {formatPaiseToRupees(resultData.credit.grossOutstandingMinor, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">{t('fields.availableCredit')}</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-on-surface">
                {formatPaiseToRupees(resultData.credit.availableCreditMinor, locale)}
              </dd>
            </div>
          </dl>
        </Card>
      )}

      {formError && <Alert variant="error">{formError}</Alert>}

      <form onSubmit={handleOpenConfirm} className="space-y-5" noValidate>
        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>{t('udhaar.formTitle')}</CardTitle>
          </CardHeader>

          <CustomerPicker
            shopId={shopId}
            label={t('fields.customer')}
            selectedCustomer={customer}
            onSelect={(c) => {
              setCustomer(c);
              setResultData(null);
              idempotencyKeyRef.current = null;
            }}
            onClear={
              initialCustomer
                ? undefined
                : () => {
                    setCustomer(null);
                    setResultData(null);
                    idempotencyKeyRef.current = null;
                  }
            }
          />

          {customer && (
            <KhataBalanceSummary
              creditEnabled={customer.creditEnabled}
              creditLimitMinor={customer.creditLimitMinor}
              creditPeriodDays={customer.creditPeriodDays}
              grossOutstandingMinor={customer.grossOutstandingMinor}
              unallocatedAdvanceMinor={customer.unallocatedAdvanceMinor}
              availableCreditMinor={customer.availableCreditMinor}
              isOverdue={customer.isOverdue}
            />
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label={t('udhaar.amountLabel')}
              placeholder="500.00"
              value={amountRupees}
              disabled={!policyEnabled}
              onChange={(e) => {
                setAmountRupees(e.target.value);
                idempotencyKeyRef.current = null;
              }}
              required
            />
            <Input
              label={t('udhaar.dueDateLabel')}
              type="date"
              value={dueDate}
              disabled={!policyEnabled}
              onChange={(e) => {
                setDueDate(e.target.value);
                idempotencyKeyRef.current = null;
              }}
            />
            <Input
              label={t('udhaar.referenceLabel')}
              placeholder="INV-2627-0001"
              value={referenceInvoiceNumber}
              disabled={!policyEnabled}
              onChange={(e) => {
                setReferenceInvoiceNumber(e.target.value);
                idempotencyKeyRef.current = null;
              }}
            />
            <Input
              label={t('fields.auditReason')}
              placeholder={t('udhaar.reasonPlaceholder')}
              value={reason}
              disabled={!policyEnabled}
              onChange={(e) => {
                setReason(e.target.value);
                idempotencyKeyRef.current = null;
              }}
              required
            />
          </div>

          <Input
            label={t('fields.notes')}
            value={notes}
            disabled={!policyEnabled}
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
              disabled={!policyEnabled}
              loading={mutation.isPending}
              leftIcon="receipt_long"
            >
              {t('udhaar.submitAction')}
            </Button>
          </div>
        </Card>
      </form>

      <ConfirmFinancialActionModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('udhaar.confirmTitle')}
        description={t('udhaar.confirmDescription', {
          name: customer?.name ?? '',
          amount: parsedAmount !== null ? formatPaiseToRupees(parsedAmount, locale) : '—',
        })}
        confirmLabel={t('udhaar.confirmAction')}
        confirmVariant="primary"
        submitting={mutation.isPending}
        errorMessage={formError}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
