import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Locale } from '../../../config/env';
import type { PaymentTenderInput } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Icon } from '../../../components/ui/Icon';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { cn } from '../../../lib/cn';
import { formatInrFromPaise } from '../../../lib/format';

type UiMethod = 'CASH' | 'UPI' | 'CARD' | 'SPLIT';

function rupeesToPaise(val: string): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return -1;
  return Math.round(num * 100);
}

export interface PaymentModalProps {
  open: boolean;
  onClose: () => void;
  grandTotalMinor: number;
  customerName: string;
  submitting: boolean;
  errorMessage: string | null;
  onConfirm: (tenders: PaymentTenderInput[]) => void;
}

export function PaymentModal({
  open,
  onClose,
  grandTotalMinor,
  customerName,
  submitting,
  errorMessage,
  onConfirm,
}: PaymentModalProps) {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const [method, setMethod] = useState<UiMethod>('CASH');
  const [cashTenderedRupees, setCashTenderedRupees] = useState('');
  const [upiRef, setUpiRef] = useState('');
  const [cardRef, setCardRef] = useState('');
  const [splitCashRupees, setSplitCashRupees] = useState('');
  const [splitSecondMethod, setSplitSecondMethod] = useState<'UPI' | 'CARD'>('UPI');
  const [splitSecondRef, setSplitSecondRef] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMethod('CASH');
      setCashTenderedRupees((grandTotalMinor / 100).toFixed(2));
      setSplitCashRupees(Math.floor(grandTotalMinor / 200).toFixed(2));
      setUpiRef('');
      setCardRef('');
      setSplitSecondRef('');
      setLocalError(null);
    }
  }, [grandTotalMinor, open]);

  const cashTenderedMinor = rupeesToPaise(cashTenderedRupees);
  const changeDueMinor =
    cashTenderedMinor >= grandTotalMinor ? cashTenderedMinor - grandTotalMinor : 0;

  const splitCashMinor = rupeesToPaise(splitCashRupees);
  const splitRemainingMinor =
    splitCashMinor >= 0 ? Math.max(0, grandTotalMinor - splitCashMinor) : 0;

  const handleSubmit = () => {
    if (submitting) return;
    setLocalError(null);

    if (method === 'CASH') {
      if (cashTenderedMinor < grandTotalMinor) {
        setLocalError(t('payment.cashTooLow'));
        return;
      }
      onConfirm([
        {
          method: 'CASH',
          amountMinor: grandTotalMinor,
          tenderedMinor: cashTenderedMinor,
        },
      ]);
      return;
    }

    if (method === 'UPI') {
      onConfirm([
        {
          method: 'UPI',
          amountMinor: grandTotalMinor,
          reference: upiRef.trim() || undefined,
        },
      ]);
      return;
    }

    if (method === 'CARD') {
      onConfirm([
        {
          method: 'CARD',
          amountMinor: grandTotalMinor,
          reference: cardRef.trim() || undefined,
        },
      ]);
      return;
    }

    // SPLIT
    if (splitCashMinor <= 0 || splitCashMinor >= grandTotalMinor) {
      setLocalError(t('payment.splitInvalid'));
      return;
    }
    onConfirm([
      { method: 'CASH', amountMinor: splitCashMinor, tenderedMinor: splitCashMinor },
      {
        method: splitSecondMethod,
        amountMinor: splitRemainingMinor,
        reference: splitSecondRef.trim() || undefined,
      },
    ]);
  };

  return (
    <Modal
      open={open}
      onClose={() => !submitting && onClose()}
      title={t('payment.modalTitle')}
      description={`${customerName} • ${formatInrFromPaise(grandTotalMinor, locale)}`}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={submitting} onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={submitting}
            leftIcon="check_circle"
            onClick={handleSubmit}
          >
            {t('payment.confirmAndBill')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-4 py-3">
          <span className="text-xs font-medium text-on-surface-variant">
            {t('labels.payableAmount')}
          </span>
          <span className="text-xl font-bold tabular-nums text-primary">
            {formatInrFromPaise(grandTotalMinor, locale)}
          </span>
        </div>

        {(errorMessage || localError) && (
          <Alert variant="error">{localError ?? errorMessage}</Alert>
        )}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              { id: 'CASH', icon: 'payments', label: t('methods.CASH') },
              { id: 'UPI', icon: 'qr_code_2', label: t('methods.UPI') },
              { id: 'CARD', icon: 'credit_card', label: t('methods.CARD') },
              { id: 'SPLIT', icon: 'call_split', label: t('methods.SPLIT') },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMethod(tab.id);
                setLocalError(null);
              }}
              className={cn(
                'flex cursor-pointer flex-col items-center gap-1 rounded-[var(--radius-md)] border px-2 py-2.5 text-xs font-medium transition-colors',
                method === tab.id
                  ? 'border-primary bg-primary-container text-on-primary-container'
                  : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container-low',
              )}
            >
              <Icon name={tab.icon} size="sm" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {method === 'CASH' && (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3.5">
            <Input
              label={t('payment.cashReceived')}
              prefixText="₹"
              type="number"
              step="0.01"
              min="0"
              value={cashTenderedRupees}
              onChange={(e) => setCashTenderedRupees(e.target.value)}
              monospace
            />
            <div className="flex items-center justify-between text-sm">
              <span className="text-on-surface-variant">{t('payment.changeDue')}</span>
              <span className="font-bold tabular-nums text-success">
                {formatInrFromPaise(changeDueMinor, locale)}
              </span>
            </div>
          </div>
        )}

        {method === 'UPI' && (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3.5">
            <div className="flex items-center gap-2">
              <Badge variant="warning">{t('payment.manualRefBadge')}</Badge>
            </div>
            <p className="text-xs text-on-surface-variant">{t('payment.manualUpiNotice')}</p>
            <Input
              label={t('payment.upiRefOptional')}
              value={upiRef}
              onChange={(e) => setUpiRef(e.target.value)}
              placeholder="612948201944"
              monospace
            />
          </div>
        )}

        {method === 'CARD' && (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3.5">
            <Badge variant="warning">{t('payment.manualRefBadge')}</Badge>
            <p className="text-xs text-on-surface-variant">{t('payment.manualCardNotice')}</p>
            <Input
              label={t('payment.cardRefOptional')}
              value={cardRef}
              onChange={(e) => setCardRef(e.target.value)}
              placeholder="AUTH-4921"
              monospace
            />
          </div>
        )}

        {method === 'SPLIT' && (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={t('payment.splitCashPart')}
                prefixText="₹"
                type="number"
                step="0.01"
                min="0"
                value={splitCashRupees}
                onChange={(e) => setSplitCashRupees(e.target.value)}
                monospace
              />
              <div className="space-y-1">
                <p className="text-xs font-medium text-on-surface-variant">
                  {t('payment.splitRemaining')} ({splitSecondMethod})
                </p>
                <div className="flex h-10 items-center rounded-[var(--radius-md)] border border-outline-variant bg-surface px-3 font-mono text-sm font-semibold tabular-nums text-on-surface">
                  {formatInrFromPaise(splitRemainingMinor, locale)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {(['UPI', 'CARD'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSplitSecondMethod(m)}
                  className={cn(
                    'cursor-pointer rounded-[var(--radius-full)] border px-3 py-1 text-xs font-medium',
                    splitSecondMethod === m
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-outline-variant bg-surface text-on-surface-variant',
                  )}
                >
                  {t(`methods.${m}`)}
                </button>
              ))}
              <Badge variant="warning">{t('payment.manualRefBadge')}</Badge>
            </div>
            <Input
              label={t('payment.upiRefOptional')}
              value={splitSecondRef}
              onChange={(e) => setSplitSecondRef(e.target.value)}
              placeholder="UTR / Auth Ref"
              monospace
            />
          </div>
        )}

        <p className="text-[11px] text-on-surface-variant">{t('payment.udhaarUnavailable')}</p>
      </div>
    </Modal>
  );
}
