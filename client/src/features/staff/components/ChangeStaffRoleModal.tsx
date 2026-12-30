import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  InvitableStaffRole,
  SafeStaffMembershipSummaryDto,
  ShopRole,
} from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import { ApiClientError } from '../../../lib/apiClient';
import { changeStaffRoleApi, staffQueryKeys } from '../api/staffApi';
import { getInvitableRolesForActor } from '../utils/staffPermissions';

export interface ChangeStaffRoleModalProps {
  open: boolean;
  onClose: () => void;
  shopId: string;
  actorRole: ShopRole | undefined;
  member: SafeStaffMembershipSummaryDto | null;
  onChanged?: (nextRole: InvitableStaffRole) => void;
}

export function ChangeStaffRoleModal({
  open,
  onClose,
  shopId,
  actorRole,
  member,
  onChanged,
}: ChangeStaffRoleModalProps) {
  const { t } = useTranslation('staff');
  const queryClient = useQueryClient();

  const allowedRoles = getInvitableRolesForActor(actorRole).filter((r) => r !== member?.role);
  const [targetRole, setTargetRole] = useState<InvitableStaffRole>(allowedRoles[0] ?? 'CASHIER');
  const [confirmed, setConfirmed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTargetRole(allowedRoles[0] ?? 'CASHIER');
      setConfirmed(false);
      setErrorMsg(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member?.membershipId]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!member) throw new Error('Missing member');
      return changeStaffRoleApi(shopId, member.membershipId, { role: targetRole });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: staffQueryKeys.all(shopId) });
      onChanged?.(res.membership.role as InvitableStaffRole);
      onClose();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiClientError ? err.message : t('errors.actionFailed'));
    },
  });

  if (!member || allowedRoles.length === 0) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('roleChange.title')}
      description={t('roleChange.description', { name: member.name })}
      size="sm"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={mutation.isPending}
            disabled={!confirmed}
            onClick={() => mutation.mutate()}
          >
            {t('roleChange.confirmAction')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

        <dl className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-on-surface-variant">{t('roleChange.currentRole')}</dt>
            <dd className="font-semibold text-on-surface">{t(`roles.${member.role}`)}</dd>
          </div>
        </dl>

        <Select
          label={t('roleChange.newRoleLabel')}
          value={targetRole}
          onChange={(e) => {
            setTargetRole(e.target.value as InvitableStaffRole);
            setConfirmed(false);
          }}
          options={allowedRoles.map((r) => ({
            value: r,
            label: t(`roles.${r}`),
          }))}
        />

        <Alert variant="warning">{t('roleChange.impactNotice')}</Alert>

        <Checkbox
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          label={t('roleChange.confirmCheckbox')}
        />
      </div>
    </Modal>
  );
}
