import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  createStaffInvitationRequestSchema,
  type CreateStaffInvitationResponse,
  type InvitableStaffRole,
  type ShopRole,
} from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import { ApiClientError } from '../../../lib/apiClient';
import { formatDateTimeIST } from '../../../lib/format';
import { createStaffInvitationApi, staffQueryKeys } from '../api/staffApi';
import { getInvitableRolesForActor } from '../utils/staffPermissions';

export interface InviteStaffModalProps {
  open: boolean;
  onClose: () => void;
  shopId: string;
  actorRole: ShopRole | undefined;
  onInvited?: () => void;
}

export function InviteStaffModal({
  open,
  onClose,
  shopId,
  actorRole,
  onInvited,
}: InviteStaffModalProps) {
  const { t, i18n } = useTranslation('staff');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();

  const allowedRoles = getInvitableRolesForActor(actorRole);
  const defaultRole: InvitableStaffRole = allowedRoles.includes('CASHIER')
    ? 'CASHIER'
    : (allowedRoles[0] ?? 'CASHIER');

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InvitableStaffRole>(defaultRole);
  const [formError, setFormError] = useState<string | null>(null);
  // Transient one-time response kept ONLY in local component state (never cache/storage).
  const [oneTimeResult, setOneTimeResult] = useState<CreateStaffInvitationResponse | null>(null);
  const [copied, setCopied] = useState(false);

  // Always clear transient raw invite URL on close or unmount.
  useEffect(() => {
    if (!open) {
      setEmail('');
      setRole(defaultRole);
      setFormError(null);
      setOneTimeResult(null);
      setCopied(false);
    }
    return () => {
      setOneTimeResult(null);
      setCopied(false);
    };
  }, [open, defaultRole]);

  const mutation = useMutation({
    mutationFn: (payload: { email: string; role: InvitableStaffRole }) =>
      createStaffInvitationApi(shopId, payload),
    onSuccess: (res) => {
      setFormError(null);
      setOneTimeResult(res);
      setCopied(false);
      // Invalidate invitations/directory queries without storing res.inviteUrl in query cache.
      void queryClient.invalidateQueries({ queryKey: staffQueryKeys.all(shopId) });
      onInvited?.();
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
      } else {
        setFormError(t('errors.actionFailed'));
      }
    },
  });

  const handleClose = () => {
    setOneTimeResult(null);
    setCopied(false);
    setFormError(null);
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsed = createStaffInvitationRequestSchema.safeParse({ email, role });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? t('invitations.validationEmail'));
      return;
    }

    if (!allowedRoles.includes(parsed.data.role)) {
      setFormError(t('errors.unauthorizedRole'));
      return;
    }

    mutation.mutate(parsed.data);
  };

  const handleCopy = async () => {
    if (!oneTimeResult) return;
    try {
      await navigator.clipboard.writeText(oneTimeResult.inviteUrl);
      setCopied(true);
    } catch {
      setFormError(t('invitations.copyFailed'));
    }
  };

  if (allowedRoles.length === 0) {
    return null;
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={oneTimeResult ? t('invitations.createdTitle') : t('invitations.createTitle')}
      description={
        oneTimeResult ? t('invitations.oneTimeNotice') : t('invitations.createDescription')
      }
      size="md"
      footer={
        oneTimeResult ? (
          <Button variant="primary" size="sm" onClick={handleClose}>
            {t('actions.done')}
          </Button>
        ) : (
          <>
            <Button variant="secondary" size="sm" onClick={handleClose}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="invite-staff-form"
              loading={mutation.isPending}
              leftIcon="person_add"
            >
              {t('invitations.createSubmit')}
            </Button>
          </>
        )
      }
    >
      {oneTimeResult ? (
        <div className="space-y-4">
          <Alert variant="warning" title={t('invitations.oneTimeHeading')}>
            {t('invitations.oneTimeDetail', { days: oneTimeResult.expiresInDays })}
          </Alert>

          <div className="space-y-1.5">
            <label
              htmlFor="staff-one-time-invite-url"
              className="block text-xs font-medium text-on-surface-variant"
            >
              {t('invitations.linkLabel')}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="staff-one-time-invite-url"
                type="text"
                readOnly
                value={oneTimeResult.inviteUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="h-10 min-w-0 flex-1 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-3 font-mono text-xs text-on-surface"
              />
              <Button
                variant="secondary"
                size="md"
                leftIcon={copied ? 'check' : 'content_copy'}
                onClick={() => void handleCopy()}
                className="shrink-0 whitespace-nowrap"
              >
                {copied ? t('invitations.copied') : t('invitations.copyLink')}
              </Button>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-on-surface-variant">{t('fields.email')}</dt>
              <dd className="mt-0.5 font-medium text-on-surface">
                {oneTimeResult.invitation.email}
              </dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">{t('fields.role')}</dt>
              <dd className="mt-0.5 font-medium text-on-surface">
                {t(`roles.${oneTimeResult.invitation.role}`)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-on-surface-variant">{t('fields.expiresAt')}</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-on-surface">
                {formatDateTimeIST(oneTimeResult.invitation.expiresAt, locale)}
              </dd>
            </div>
          </dl>

          <p className="text-xs text-on-surface-variant">{t('invitations.manualShareNote')}</p>
          {formError && <Alert variant="error">{formError}</Alert>}
        </div>
      ) : (
        <form id="invite-staff-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
          {formError && <Alert variant="error">{formError}</Alert>}

          <Input
            label={t('fields.email')}
            type="email"
            autoComplete="off"
            placeholder={t('invitations.emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <Select
            label={t('fields.role')}
            value={role}
            onChange={(e) => setRole(e.target.value as InvitableStaffRole)}
            options={allowedRoles.map((r) => ({
              value: r,
              label: t(`roles.${r}`),
            }))}
          />

          <Alert variant="info">{t('invitations.manualDeliveryInfo')}</Alert>
        </form>
      )}
    </Modal>
  );
}
