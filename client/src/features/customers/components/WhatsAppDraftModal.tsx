import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  CustomerReminderCategory,
  CustomerReminderDraftResponse,
  CustomerReminderLanguage,
  EligibleReminderCustomerDto,
} from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { formatDateIST } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';
import {
  createCustomerReminderDraftApi,
  generateCustomerIdempotencyKey,
  markCustomerReminderSentApi,
} from '../api/customersApi';

export interface WhatsAppDraftModalProps {
  open: boolean;
  onClose: () => void;
  shopId: string;
  customer: EligibleReminderCustomerDto | null;
  category: CustomerReminderCategory;
  asOfDate?: string;
  upcomingWindowDays: number;
  onUpdated?: (message: string) => void;
}

export function WhatsAppDraftModal({
  open,
  onClose,
  shopId,
  customer,
  category,
  asOfDate,
  upcomingWindowDays,
  onUpdated,
}: WhatsAppDraftModalProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const queryClient = useQueryClient();

  const draftKeyRef = useRef<string | null>(null);
  const sentKeyRef = useRef<string | null>(null);
  const lockRef = useRef(false);

  const [language, setLanguage] = useState<CustomerReminderLanguage>(locale);
  const [notes, setNotes] = useState('');
  const [draft, setDraft] = useState<CustomerReminderDraftResponse | null>(null);
  const [sentNote, setSentNote] = useState('');
  const [confirmSent, setConfirmSent] = useState(false);
  const [copied, setCopied] = useState(false);
  const [markedSent, setMarkedSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLanguage(locale);
      setNotes('');
      setDraft(null);
      setSentNote('');
      setConfirmSent(false);
      setCopied(false);
      setMarkedSent(false);
      setErrorMsg(null);
      draftKeyRef.current = null;
      sentKeyRef.current = null;
      lockRef.current = false;
    }
  }, [open, customer?.customerId, category, locale]);

  const draftMutation = useMutation({
    mutationFn: () => {
      if (!customer) throw new Error('Customer missing');
      if (!draftKeyRef.current) {
        draftKeyRef.current = generateCustomerIdempotencyKey('rmdraft');
      }
      return createCustomerReminderDraftApi(
        shopId,
        customer.customerId,
        {
          category,
          language,
          asOfDate: asOfDate || undefined,
          upcomingWindowDays,
          notes: notes.trim() || null,
        },
        draftKeyRef.current,
      );
    },
    onSuccess: (res) => {
      lockRef.current = false;
      draftKeyRef.current = null;
      setDraft(res);
      setErrorMsg(null);
      void queryClient.invalidateQueries({
        queryKey: ['customers', shopId, 'reminders', customer?.customerId],
      });
      onUpdated?.(t('remindersView.draftGeneratedToast'));
    },
    onError: (err) => {
      lockRef.current = false;
      setErrorMsg(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
  });

  const markSentMutation = useMutation({
    mutationFn: () => {
      if (!customer || !draft) throw new Error('Draft missing');
      if (!sentKeyRef.current) {
        sentKeyRef.current = generateCustomerIdempotencyKey('rmsent');
      }
      return markCustomerReminderSentApi(
        shopId,
        customer.customerId,
        draft.reminder.id,
        { notes: sentNote.trim() },
        sentKeyRef.current,
      );
    },
    onSuccess: () => {
      lockRef.current = false;
      sentKeyRef.current = null;
      setMarkedSent(true);
      setErrorMsg(null);
      void queryClient.invalidateQueries({
        queryKey: ['customers', shopId, 'reminders'],
      });
      onUpdated?.(t('remindersView.markedSentToast'));
    },
    onError: (err) => {
      lockRef.current = false;
      setErrorMsg(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
  });

  const handleGenerate = () => {
    if (lockRef.current || draftMutation.isPending) return;
    setErrorMsg(null);
    lockRef.current = true;
    draftMutation.mutate();
  };

  const handleCopy = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft.messageText);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleMarkSent = () => {
    if (lockRef.current || markSentMutation.isPending || markedSent) return;
    setErrorMsg(null);
    if (sentNote.trim().length < 3) {
      setErrorMsg(t('validation.reasonMin'));
      return;
    }
    if (!confirmSent) {
      setErrorMsg(t('remindersView.confirmSentRequired'));
      return;
    }
    lockRef.current = true;
    markSentMutation.mutate();
  };

  if (!customer) return null;

  return (
    <Modal
      open={open}
      onClose={() => !(draftMutation.isPending || markSentMutation.isPending) && onClose()}
      title={t('remindersView.modalTitle')}
      description={`${customer.customerName} (${customer.customerCode}) • ${customer.phone}`}
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t('actions.back')}
        </Button>
      }
    >
      <div className="space-y-4">
        <Alert variant="warning">{t('remindersView.manualOnlyNotice')}</Alert>

        <dl className="grid grid-cols-2 gap-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs">
          <div>
            <dt className="text-on-surface-variant">{t('remindersView.eligibleAmount')}</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-error">
              {formatPaiseToRupees(customer.eligibleOutstandingMinor, locale)}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('fields.unallocatedAdvance')}</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-primary">
              {formatPaiseToRupees(customer.unallocatedAdvanceMinor, locale)}
            </dd>
          </div>
        </dl>

        {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

        {!draft ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-on-surface-variant">
                {t('remindersView.languageLabel')}:
              </span>
              <Button
                type="button"
                size="sm"
                variant={language === 'en' ? 'primary' : 'secondary'}
                onClick={() => {
                  setLanguage('en');
                  draftKeyRef.current = null;
                }}
              >
                English
              </Button>
              <Button
                type="button"
                size="sm"
                variant={language === 'hi' ? 'primary' : 'secondary'}
                onClick={() => {
                  setLanguage('hi');
                  draftKeyRef.current = null;
                }}
              >
                हिन्दी
              </Button>
            </div>

            <Input
              label={t('fields.notes')}
              placeholder={t('remindersView.notesPlaceholder')}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                draftKeyRef.current = null;
              }}
            />

            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={draftMutation.isPending}
              leftIcon="edit_note"
              onClick={handleGenerate}
            >
              {t('remindersView.generateDraftAction')}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{t('remindersView.statusDraft')}</Badge>
              <Badge variant="warning">{t('remindersView.deliveryNotVerified')}</Badge>
              <span className="text-[11px] text-on-surface-variant">
                {formatDateIST(`${draft.financialContext.earliestDueDate}T00:00:00+05:30`, locale)}
              </span>
            </div>

            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs whitespace-pre-wrap text-on-surface">
              {draft.messageText}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => void handleCopy()}>
                {copied ? t('remindersView.copied') : t('remindersView.copyMessage')}
              </Button>
              <a
                href={draft.whatsappDraftUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-primary px-3 text-xs font-medium text-on-primary transition-opacity hover:opacity-90"
              >
                {t('remindersView.openWhatsAppDraft')}
              </a>
            </div>

            <div className="space-y-3 border-t border-outline-variant pt-4">
              {markedSent ? (
                <Alert variant="info">
                  {t('remindersView.markedSentConfirmed')} ({t('remindersView.deliveryNotVerified')}
                  )
                </Alert>
              ) : (
                <>
                  <p className="text-xs font-medium text-on-surface">
                    {t('remindersView.manualMarkSentHeading')}
                  </p>
                  <Input
                    label={t('remindersView.sentNoteLabel')}
                    placeholder={t('remindersView.sentNotePlaceholder')}
                    value={sentNote}
                    onChange={(e) => {
                      setSentNote(e.target.value);
                      sentKeyRef.current = null;
                    }}
                    required
                  />
                  <Checkbox
                    label={t('remindersView.confirmSentCheckbox')}
                    checked={confirmSent}
                    onChange={(e) => setConfirmSent(e.target.checked)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={markSentMutation.isPending}
                    onClick={handleMarkSent}
                  >
                    {t('remindersView.markSentAction')}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
