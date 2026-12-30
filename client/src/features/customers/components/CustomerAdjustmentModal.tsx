import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { CustomerAdjustmentDto, CustomerLedgerDirection } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import { parseRupeesToPaise } from '../../../lib/money';
import { createCustomerAdjustmentApi, generateCustomerIdempotencyKey } from '../api/customersApi';

export interface CustomerAdjustmentModalProps {
  open: boolean;
  onClose: () => void;
  shopId: string;
  customerId: string;
  customerName: string;
  onCreated?: (result: { adjustment: CustomerAdjustmentDto; replayed: boolean }) => void;
}

export function CustomerAdjustmentModal({
  open,
  onClose,
  shopId,
  customerId,
  customerName,
  onCreated,
}: CustomerAdjustmentModalProps) {
  const { t } = useTranslation('customers');
  const queryClient = useQueryClient();

  const idempotencyKeyRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);

  const [direction, setDirection] = useState<CustomerLedgerDirection>('CREDIT_RECEIVABLE');
  const [amountRupees, setAmountRupees] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDirection('CREDIT_RECEIVABLE');
      setAmountRupees('');
      setDueDate('');
      setReason('');
      setNotes('');
      setConfirmed(false);
      setErrorMsg(null);
      idempotencyKeyRef.current = null;
      submitLockRef.current = false;
    }
  }, [open, customerId]);

  const mutation = useMutation({
    mutationFn: () => {
      const amountMinor = parseRupeesToPaise(amountRupees);
      if (amountMinor === null || amountMinor <= 0) {
        throw new Error(t('validation.invalidPositiveAmount'));
      }
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateCustomerIdempotencyKey('adj');
      }
      return createCustomerAdjustmentApi(
        shopId,
        customerId,
        {
          direction,
          amountMinor,
          targetReceivableId: null,
          dueDate: direction === 'DEBIT_RECEIVABLE' && dueDate ? dueDate : undefined,
          reason: reason.trim(),
          notes: notes.trim() || null,
        },
        idempotencyKeyRef.current,
      );
    },
    onSuccess: (result) => {
      submitLockRef.current = false;
      idempotencyKeyRef.current = null;
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
      onCreated?.(result);
      onClose();
    },
    onError: (err) => {
      submitLockRef.current = false;
      setErrorMsg(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
  });

  const handleSubmit = () => {
    if (submitLockRef.current || mutation.isPending) return;
    setErrorMsg(null);
    const parsed = parseRupeesToPaise(amountRupees);
    if (parsed === null || parsed <= 0) {
      setErrorMsg(t('validation.invalidPositiveAmount'));
      return;
    }
    if (reason.trim().length < 3) {
      setErrorMsg(t('validation.reasonMin'));
      return;
    }
    if (!confirmed) {
      setErrorMsg(t('adjustment.confirmRequired'));
      return;
    }
    submitLockRef.current = true;
    mutation.mutate();
  };

  return (
    <Modal
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={t('adjustment.title')}
      description={t('adjustment.subtitle', { name: customerName })}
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
            variant="primary"
            size="sm"
            type="button"
            loading={mutation.isPending}
            onClick={handleSubmit}
          >
            {t('adjustment.confirmAction')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert variant="warning">
          {direction === 'DEBIT_RECEIVABLE'
            ? t('adjustment.debitImpactNotice')
            : t('adjustment.creditImpactNotice')}
        </Alert>

        {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

        <Select
          label={t('adjustment.directionLabel')}
          value={direction}
          onChange={(e) => setDirection(e.target.value as CustomerLedgerDirection)}
          options={[
            { value: 'CREDIT_RECEIVABLE', label: t('adjustment.creditOption') },
            { value: 'DEBIT_RECEIVABLE', label: t('adjustment.debitOption') },
          ]}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('adjustment.amountLabel')}
            placeholder="100.00"
            value={amountRupees}
            onChange={(e) => setAmountRupees(e.target.value)}
            required
          />
          {direction === 'DEBIT_RECEIVABLE' && (
            <Input
              label={t('adjustment.dueDateLabel')}
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          )}
        </div>

        <Input
          label={t('fields.auditReason')}
          placeholder={t('adjustment.reasonPlaceholder')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
        />

        <Input label={t('fields.notes')} value={notes} onChange={(e) => setNotes(e.target.value)} />

        <Checkbox
          label={t('adjustment.acknowledgeLabel')}
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
      </div>
    </Modal>
  );
}
