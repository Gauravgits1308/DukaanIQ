import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Modal } from '../../../components/ui/Modal';

interface ConfirmTaxChangeModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading?: boolean;
  previousTaxConfig: string;
  nextTaxConfig: string;
  gstinChanged: boolean;
}

export function ConfirmTaxChangeModal({
  open,
  onClose,
  onConfirm,
  loading = false,
  previousTaxConfig,
  nextTaxConfig,
  gstinChanged,
}: ConfirmTaxChangeModalProps) {
  const { t } = useTranslation('settings');
  const [acknowledged, setAcknowledged] = useState(false);

  const handleClose = () => {
    setAcknowledged(false);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t('billing.confirmTaxTitle')}
      description={t('billing.confirmTaxDescription')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={handleClose} disabled={loading}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={loading}
            disabled={!acknowledged}
            onClick={() => {
              onConfirm();
              setAcknowledged(false);
            }}
          >
            {t('billing.confirmTaxAction')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Alert variant="warning">{t('billing.confirmTaxAuditNotice')}</Alert>
        <dl className="space-y-1.5 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-on-surface-variant">{t('billing.previousTaxConfig')}</dt>
            <dd className="font-medium text-on-surface">{t(`taxConfigs.${previousTaxConfig}`)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-on-surface-variant">{t('billing.newTaxConfig')}</dt>
            <dd className="font-semibold text-on-surface">{t(`taxConfigs.${nextTaxConfig}`)}</dd>
          </div>
          {gstinChanged && (
            <div className="pt-1 text-on-surface-variant">{t('billing.gstinWillUpdate')}</div>
          )}
        </dl>
        <Checkbox
          label={t('billing.confirmTaxCheckbox')}
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
        />
      </div>
    </Modal>
  );
}
