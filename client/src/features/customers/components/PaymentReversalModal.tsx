import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { CustomerPaymentDto, CustomerPaymentReversalEventDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { formatDateIST } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';
import { generateCustomerIdempotencyKey, reverseCustomerPaymentApi } from '../api/customersApi';

export interface PaymentReversalModalProps {
  open: boolean;
  onClose: () => void;
  shopId: string;
  customerId: string;
  payment: CustomerPaymentDto | null;
  onReversed?: (result: {
    payment: CustomerPaymentDto;
    reversal: CustomerPaymentReversalEventDto;
    replayed: boolean;
  }) => void;
}

export function PaymentReversalModal({
  open,
  onClose,
  shopId,
  customerId,
  payment,
  onReversed,
}: PaymentReversalModalProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();

  const idempotencyKeyRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);

  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setConfirmed(false);
      setErrorMsg(null);
      idempotencyKeyRef.current = null;
      submitLockRef.current = false;
    }
  }, [open, payment?.id]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!payment) throw new Error('Payment missing');
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateCustomerIdempotencyKey('rev');
      }
      return reverseCustomerPaymentApi(
        shopId,
        customerId,
        payment.id,
        { reason: reason.trim() },
        idempotencyKeyRef.current,
      );
    },
    onSuccess: (result) => {
      submitLockRef.current = false;
      idempotencyKeyRef.current = null;
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
      onReversed?.(result);
      onClose();
    },
    onError: (err) => {
      submitLockRef.current = false;
      setErrorMsg(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
  });

  const handleSubmit = () => {
    if (submitLockRef.current || mutation.isPending || !payment) return;
    setErrorMsg(null);
    if (reason.trim().length < 3) {
      setErrorMsg(t('validation.reasonMin'));
      return;
    }
    if (!confirmed) {
      setErrorMsg(t('reversal.confirmRequired'));
      return;
    }
    submitLockRef.current = true;
    mutation.mutate();
  };

  if (!payment) return null;

  return (
    <Modal
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={t('reversal.title')}
      description={t('reversal.description')}
      footer={
        <>
          <Button
            variant="secondary"
            size="sm"
            type="button"
            disabled={mutation.isPending}
            onClick={onClose}
          >
            {t('actions.cancel')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            type="button"
            loading={mutation.isPending}
            onClick={handleSubmit}
          >
            {t('reversal.confirmAction')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert variant="warning">{t('reversal.immutableNotice')}</Alert>

        <dl className="grid grid-cols-2 gap-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs">
          <div>
            <dt className="text-on-surface-variant">{t('payments.receiptNumber')}</dt>
            <dd className="mt-0.5 font-mono font-semibold text-on-surface">
              {payment.receiptNumber}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('payments.amount')}</dt>
            <dd className="mt-0.5 font-mono font-semibold tabular-nums text-on-surface">
              {formatPaiseToRupees(payment.amountMinor, locale)}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('payments.method')}</dt>
            <dd className="mt-0.5 font-medium text-on-surface">
              {t(`payments.methods.${payment.method}`)}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('payments.date')}</dt>
            <dd className="mt-0.5 font-mono text-on-surface">
              {formatDateIST(`${payment.paymentDate}T00:00:00+05:30`, locale)}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('payments.allocated')}</dt>
            <dd className="mt-0.5 font-mono tabular-nums text-on-surface">
              {formatPaiseToRupees(payment.allocatedTotalMinor, locale)}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('fields.unallocatedAdvance')}</dt>
            <dd className="mt-0.5 font-mono tabular-nums text-on-surface">
              {formatPaiseToRupees(payment.unallocatedAdvanceMinor, locale)}
            </dd>
          </div>
        </dl>

        {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

        <Input
          label={t('reversal.reasonLabel')}
          placeholder={t('reversal.reasonPlaceholder')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
        />

        <Checkbox
          label={t('reversal.acknowledgeLabel')}
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
      </div>
    </Modal>
  );
}
