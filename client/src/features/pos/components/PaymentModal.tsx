import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Locale } from '../../../config/env';
import type { PaymentTenderInput } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Icon } from '../../../components/ui/Icon';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { cn } from '../../../lib/cn';
import { formatPaiseForInput, formatPaiseToRupees, parseRupeesToPaise } from '../../../lib/money';
import { POSCreditEligibilityPanel } from './POSCreditEligibilityPanel';

type UiMethod = 'CASH' | 'UPI' | 'CARD' | 'CREDIT' | 'SPLIT';
type SplitFirstMethod = 'CASH' | 'UPI' | 'CARD';
type SplitSecondMethod = 'UPI' | 'CARD' | 'CREDIT';

export interface PaymentModalProps {
  open: boolean;
  onClose: () => void;
  grandTotalMinor: number;
  customerName: string;
  shopId?: string;
  selectedCustomerId?: string | null;
  canSellCredit?: boolean;
  onSelectCustomerRequest?: () => void;
  submitting: boolean;
  errorMessage: string | null;
  onConfirm: (tenders: PaymentTenderInput[]) => void;
}

export function PaymentModal({
  open,
  onClose,
  grandTotalMinor,
  customerName,
  shopId = '',
  selectedCustomerId = null,
  canSellCredit = false,
  onSelectCustomerRequest,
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
  const [splitFirstMethod, setSplitFirstMethod] = useState<SplitFirstMethod>('CASH');
  const [splitFirstRupees, setSplitFirstRupees] = useState('');
  const [splitFirstRef, setSplitFirstRef] = useState('');
  const [splitSecondMethod, setSplitSecondMethod] = useState<SplitSecondMethod>('UPI');
  const [splitSecondRef, setSplitSecondRef] = useState('');
  const [creditConfirmed, setCreditConfirmed] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMethod('CASH');
      setCashTenderedRupees(formatPaiseForInput(grandTotalMinor));
      setSplitFirstMethod('CASH');
      const half = Number(BigInt(grandTotalMinor) / 2n);
      setSplitFirstRupees(formatPaiseForInput(half));
      setSplitFirstRef('');
      setSplitSecondMethod('UPI');
      setSplitSecondRef('');
      setUpiRef('');
      setCardRef('');
      setCreditConfirmed(false);
      setLocalError(null);
    }
  }, [grandTotalMinor, open]);

  const parsedCash = parseRupeesToPaise(cashTenderedRupees);
  const changeDueMinor =
    parsedCash !== null && parsedCash >= grandTotalMinor ? parsedCash - grandTotalMinor : 0;

  const parsedSplitFirst = parseRupeesToPaise(splitFirstRupees);
  const splitRemainingMinor =
    parsedSplitFirst !== null && parsedSplitFirst >= 0 && parsedSplitFirst <= grandTotalMinor
      ? grandTotalMinor - parsedSplitFirst
      : 0;

  const usesCredit = method === 'CREDIT' || (method === 'SPLIT' && splitSecondMethod === 'CREDIT');
  const missingCustomerForCredit = usesCredit && !selectedCustomerId;

  const handleSubmit = () => {
    if (submitting) return;
    setLocalError(null);

    if (method === 'CASH') {
      if (parsedCash === null || parsedCash < grandTotalMinor) {
        setLocalError(t('payment.cashTooLow'));
        return;
      }
      onConfirm([
        {
          method: 'CASH',
          amountMinor: grandTotalMinor,
          tenderedMinor: parsedCash,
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

    if (method === 'CREDIT') {
      if (!canSellCredit) {
        setLocalError(t('credit.noPermission'));
        return;
      }
      if (!selectedCustomerId) {
        setLocalError(t('credit.customerRequired'));
        return;
      }
      if (!creditConfirmed) {
        setLocalError(t('credit.confirmRequired'));
        return;
      }
      onConfirm([
        {
          method: 'CREDIT',
          amountMinor: grandTotalMinor,
        },
      ]);
      return;
    }

    // SPLIT
    if (parsedSplitFirst === null || parsedSplitFirst <= 0 || parsedSplitFirst >= grandTotalMinor) {
      setLocalError(t('payment.splitInvalid'));
      return;
    }
    if (splitSecondMethod === 'CREDIT') {
      if (!canSellCredit) {
        setLocalError(t('credit.noPermission'));
        return;
      }
      if (!selectedCustomerId) {
        setLocalError(t('credit.customerRequired'));
        return;
      }
      if (!creditConfirmed) {
        setLocalError(t('credit.confirmRequired'));
        return;
      }
    }

    const firstTender: PaymentTenderInput =
      splitFirstMethod === 'CASH'
        ? {
            method: 'CASH',
            amountMinor: parsedSplitFirst,
            tenderedMinor: parsedSplitFirst,
          }
        : {
            method: splitFirstMethod,
            amountMinor: parsedSplitFirst,
            reference: splitFirstRef.trim() || undefined,
          };

    const secondTender: PaymentTenderInput =
      splitSecondMethod === 'CREDIT'
        ? {
            method: 'CREDIT',
            amountMinor: splitRemainingMinor,
          }
        : {
            method: splitSecondMethod,
            amountMinor: splitRemainingMinor,
            reference: splitSecondRef.trim() || undefined,
          };

    onConfirm([firstTender, secondTender]);
  };

  const tabOptions: Array<{ id: UiMethod; icon: string; label: string }> = [
    { id: 'CASH', icon: 'payments', label: t('methods.CASH') },
    { id: 'UPI', icon: 'qr_code_2', label: t('methods.UPI') },
    { id: 'CARD', icon: 'credit_card', label: t('methods.CARD') },
    ...(canSellCredit
      ? [{ id: 'CREDIT' as const, icon: 'menu_book', label: t('methods.CREDIT') }]
      : []),
    { id: 'SPLIT', icon: 'call_split', label: t('methods.SPLIT') },
  ];

  const splitSecondOptions: SplitSecondMethod[] = canSellCredit
    ? ['UPI', 'CARD', 'CREDIT']
    : ['UPI', 'CARD'];

  return (
    <Modal
      open={open}
      onClose={() => !submitting && onClose()}
      title={t('payment.modalTitle')}
      description={`${customerName} • ${formatPaiseToRupees(grandTotalMinor, locale)}`}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={submitting} onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={submitting}
            disabled={missingCustomerForCredit}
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
            {formatPaiseToRupees(grandTotalMinor, locale)}
          </span>
        </div>

        {(errorMessage || localError) && (
          <Alert variant="error">{localError ?? errorMessage}</Alert>
        )}

        <div
          className={cn(
            'grid grid-cols-2 gap-2',
            tabOptions.length === 5 ? 'sm:grid-cols-5' : 'sm:grid-cols-4',
          )}
        >
          {tabOptions.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMethod(tab.id);
                setCreditConfirmed(false);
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
              value={cashTenderedRupees}
              onChange={(e) => setCashTenderedRupees(e.target.value)}
              monospace
            />
            <div className="flex items-center justify-between text-sm">
              <span className="text-on-surface-variant">{t('payment.changeDue')}</span>
              <span className="font-bold tabular-nums text-success">
                {formatPaiseToRupees(changeDueMinor, locale)}
              </span>
            </div>
          </div>
        )}

        {method === 'UPI' && (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3.5">
            <Badge variant="warning">{t('payment.manualRefBadge')}</Badge>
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

        {method === 'CREDIT' && (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3.5">
            {!selectedCustomerId ? (
              <div className="space-y-2">
                <Alert variant="warning">{t('credit.customerRequired')}</Alert>
                {onSelectCustomerRequest && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onSelectCustomerRequest();
                    }}
                  >
                    {t('credit.selectCustomerAction')}
                  </Button>
                )}
              </div>
            ) : (
              <>
                {shopId && (
                  <POSCreditEligibilityPanel shopId={shopId} customerId={selectedCustomerId} />
                )}
                <Alert variant="info">
                  {t('credit.fullCreditNotice', {
                    amount: formatPaiseToRupees(grandTotalMinor, locale),
                    name: customerName,
                  })}
                </Alert>
                <Checkbox
                  label={t('credit.confirmCheckbox')}
                  checked={creditConfirmed}
                  onChange={(e) => setCreditConfirmed(e.target.checked)}
                />
              </>
            )}
          </div>
        )}

        {method === 'SPLIT' && (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-on-surface-variant">
                {t('payment.splitFirstMethod')}:
              </span>
              {(['CASH', 'UPI', 'CARD'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSplitFirstMethod(m)}
                  className={cn(
                    'cursor-pointer rounded-[var(--radius-full)] border px-3 py-1 text-xs font-medium',
                    splitFirstMethod === m
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-outline-variant bg-surface text-on-surface-variant',
                  )}
                >
                  {t(`methods.${m}`)}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={t('payment.splitCashPart')}
                prefixText="₹"
                value={splitFirstRupees}
                onChange={(e) => setSplitFirstRupees(e.target.value)}
                monospace
              />
              <div className="space-y-1">
                <p className="text-xs font-medium text-on-surface-variant">
                  {t('payment.splitRemaining')} ({t(`methods.${splitSecondMethod}`)})
                </p>
                <div className="flex h-10 items-center rounded-[var(--radius-md)] border border-outline-variant bg-surface px-3 font-mono text-sm font-semibold tabular-nums text-on-surface">
                  {formatPaiseToRupees(splitRemainingMinor, locale)}
                </div>
              </div>
            </div>

            {splitFirstMethod !== 'CASH' && (
              <Input
                label={t('payment.firstMethodRefOptional')}
                value={splitFirstRef}
                onChange={(e) => setSplitFirstRef(e.target.value)}
                placeholder="UTR / Auth Ref"
                monospace
              />
            )}

            <div className="flex flex-wrap items-center gap-2">
              {splitSecondOptions.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setSplitSecondMethod(m);
                    setCreditConfirmed(false);
                  }}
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
              {splitSecondMethod !== 'CREDIT' && (
                <Badge variant="warning">{t('payment.manualRefBadge')}</Badge>
              )}
            </div>

            {splitSecondMethod === 'CREDIT' ? (
              !selectedCustomerId ? (
                <div className="space-y-2">
                  <Alert variant="warning">{t('credit.customerRequired')}</Alert>
                  {onSelectCustomerRequest && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        onClose();
                        onSelectCustomerRequest();
                      }}
                    >
                      {t('credit.selectCustomerAction')}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {shopId && (
                    <POSCreditEligibilityPanel shopId={shopId} customerId={selectedCustomerId} />
                  )}
                  <Alert variant="info">
                    {t('credit.splitCreditNotice', {
                      immediate:
                        parsedSplitFirst !== null
                          ? formatPaiseToRupees(parsedSplitFirst, locale)
                          : '—',
                      immediateMethod: t(`methods.${splitFirstMethod}`),
                      credit: formatPaiseToRupees(splitRemainingMinor, locale),
                      name: customerName,
                    })}
                  </Alert>
                  <Checkbox
                    label={t('credit.confirmCheckbox')}
                    checked={creditConfirmed}
                    onChange={(e) => setCreditConfirmed(e.target.checked)}
                  />
                </div>
              )
            ) : (
              <Input
                label={t('payment.upiRefOptional')}
                value={splitSecondRef}
                onChange={(e) => setSplitSecondRef(e.target.value)}
                placeholder="UTR / Auth Ref"
                monospace
              />
            )}
          </div>
        )}

        {!canSellCredit && (
          <p className="text-[11px] text-on-surface-variant">{t('credit.noPermission')}</p>
        )}
      </div>
    </Modal>
  );
}
