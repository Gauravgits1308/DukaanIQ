import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { SafeStaffMembershipSummaryDto } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Modal } from '../../../components/ui/Modal';
import { ApiClientError } from '../../../lib/apiClient';
import { revokeStaffAccessApi, staffQueryKeys } from '../api/staffApi';

export interface RevokeStaffAccessModalProps {
  open: boolean;
  onClose: () => void;
  shopId: string;
  member: SafeStaffMembershipSummaryDto | null;
  onRevoked?: () => void;
}

export function RevokeStaffAccessModal({
  open,
  onClose,
  shopId,
  member,
  onRevoked,
}: RevokeStaffAccessModalProps) {
  const { t } = useTranslation('staff');
  const queryClient = useQueryClient();

  const [confirmed, setConfirmed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setConfirmed(false);
      setErrorMsg(null);
    }
  }, [open, member?.membershipId]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!member) throw new Error('Missing member');
      return revokeStaffAccessApi(shopId, member.membershipId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: staffQueryKeys.all(shopId) });
      onRevoked?.();
      onClose();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiClientError ? err.message : t('errors.actionFailed'));
    },
  });

  if (!member) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('revoke.title')}
      description={t('revoke.description', { name: member.name })}
      size="sm"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={mutation.isPending}
            disabled={!confirmed}
            onClick={() => mutation.mutate()}
          >
            {t('revoke.confirmAction')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

        <dl className="space-y-1.5 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-on-surface-variant">{t('fields.name')}</dt>
            <dd className="font-semibold text-on-surface">{member.name}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-on-surface-variant">{t('fields.email')}</dt>
            <dd className="text-on-surface">{member.email}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-on-surface-variant">{t('fields.role')}</dt>
            <dd className="font-medium text-on-surface">{t(`roles.${member.role}`)}</dd>
          </div>
        </dl>

        <Alert variant="warning">{t('revoke.scopeNotice')}</Alert>

        <Checkbox
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          label={t('revoke.confirmCheckbox')}
        />
      </div>
    </Modal>
  );
}
