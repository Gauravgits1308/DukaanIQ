import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';

export interface ConfirmFinancialActionModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  confirmVariant?: 'primary' | 'danger';
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  submitting?: boolean;
  errorMessage?: string | null;
  onConfirm: (reason: string) => void;
}

export function ConfirmFinancialActionModal({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  confirmVariant = 'danger',
  requireReason = false,
  reasonLabel,
  reasonPlaceholder,
  submitting = false,
  errorMessage = null,
  onConfirm,
}: ConfirmFinancialActionModalProps) {
  const { t } = useTranslation('customers');
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setValidationError(null);
    }
  }, [open]);

  const handleConfirm = () => {
    if (submitting) return;
    if (requireReason && reason.trim().length < 3) {
      setValidationError(t('validation.reasonMin'));
      return;
    }
    setValidationError(null);
    onConfirm(reason.trim());
  };

  return (
    <Modal
      open={open}
      onClose={() => !submitting && onClose()}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={submitting} onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button variant={confirmVariant} size="sm" loading={submitting} onClick={handleConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {(errorMessage || validationError) && (
          <Alert variant="error">{errorMessage ?? validationError}</Alert>
        )}
        {requireReason && (
          <Input
            label={reasonLabel ?? t('fields.reason')}
            placeholder={reasonPlaceholder ?? t('placeholders.reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
        )}
      </div>
    </Modal>
  );
}
