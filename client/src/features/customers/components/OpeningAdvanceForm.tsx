import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { CustomerDto, CustomerPaymentDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { ApiClientError } from '../../../lib/apiClient';
import { formatPaiseToRupees, parseRupeesToPaise } from '../../../lib/money';
import { createOpeningJamaApi, generateCustomerIdempotencyKey } from '../api/customersApi';
import { ConfirmFinancialActionModal } from './ConfirmFinancialActionModal';
import { CustomerPicker } from './CustomerPicker';

export interface OpeningAdvanceFormProps {
  shopId: string;
  initialCustomer?: CustomerDto | null;
  onSuccess?: (result: { payment: CustomerPaymentDto; replayed: boolean }) => void;
}

export function OpeningAdvanceForm({
  shopId,
  initialCustomer = null,
  onSuccess,
}: OpeningAdvanceFormProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();

  const idempotencyKeyRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);

  const [customer, setCustomer] = useState<CustomerDto | null>(initialCustomer);
  const [amountRupees, setAmountRupees] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resultPayment, setResultPayment] = useState<CustomerPaymentDto | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      if (!customer) throw new Error(t('validation.selectCustomer'));
      const amountMinor = parseRupeesToPaise(amountRupees);
      if (amountMinor === null || amountMinor <= 0) {
        throw new Error(t('validation.invalidPositiveAmount'));
      }
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateCustomerIdempotencyKey('ojama');
      }
      return createOpeningJamaApi(
        shopId,
        customer.id,
        {
          amountMinor,
          paymentDate: paymentDate || undefined,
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
      setResultPayment(res.payment);
      setAmountRupees('');
      setPaymentDate('');
      setReason('');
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
      <Alert variant="warning">{t('openingJama.notDailyCollectionNotice')}</Alert>

      {resultPayment && (
        <Card className="space-y-2 border-primary/40 bg-primary-container/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-on-surface">
              {t('openingJama.successTitle')}
            </h3>
            <div className="flex items-center gap-2">
              <Badge variant="outline">OPENING_ADVANCE</Badge>
              <span className="font-mono text-xs text-on-surface-variant">
                {resultPayment.receiptNumber}
              </span>
            </div>
          </div>
          <p className="font-mono text-sm font-semibold tabular-nums text-primary">
            {formatPaiseToRupees(resultPayment.amountMinor, locale)}
          </p>
        </Card>
      )}

      {formError && <Alert variant="error">{formError}</Alert>}

      <form onSubmit={handleOpenConfirm} className="space-y-5" noValidate>
        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>{t('openingJama.formTitle')}</CardTitle>
          </CardHeader>

          <CustomerPicker
            shopId={shopId}
            label={t('fields.customer')}
            selectedCustomer={customer}
            onSelect={(c) => {
              setCustomer(c);
              setResultPayment(null);
              idempotencyKeyRef.current = null;
            }}
            onClear={
              initialCustomer
                ? undefined
                : () => {
                    setCustomer(null);
                    setResultPayment(null);
                    idempotencyKeyRef.current = null;
                  }
            }
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label={t('openingJama.amountLabel')}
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

          <Input
            label={t('fields.auditReason')}
            placeholder={t('openingJama.reasonPlaceholder')}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              idempotencyKeyRef.current = null;
            }}
            required
          />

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
              leftIcon="account_balance_wallet"
            >
              {t('openingJama.submitAction')}
            </Button>
          </div>
        </Card>
      </form>

      <ConfirmFinancialActionModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('openingJama.confirmTitle')}
        description={t('openingJama.confirmDescription', {
          name: customer?.name ?? '',
          amount: parsedAmount !== null ? formatPaiseToRupees(parsedAmount, locale) : '—',
        })}
        confirmLabel={t('openingJama.confirmAction')}
        confirmVariant="primary"
        submitting={mutation.isPending}
        errorMessage={formError}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
