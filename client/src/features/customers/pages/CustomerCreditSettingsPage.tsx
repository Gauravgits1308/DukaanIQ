import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { formatPaiseForInput, formatPaiseToRupees, parseRupeesToPaise } from '../../../lib/money';
import { getCustomerCreditSettingsApi, updateCustomerCreditLimitApi } from '../api/customersApi';
import { CreditEligibilityCard } from '../components/CreditEligibilityCard';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

export function CustomerCreditSettingsPage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '', customerId = '' } = useParams<{ shopId: string; customerId: string }>();
  const base = useCustomersBasePath();
  const queryClient = useQueryClient();

  const [creditEnabled, setCreditEnabled] = useState(false);
  const [noLimitConfigured, setNoLimitConfigured] = useState(true);
  const [limitRupees, setLimitRupees] = useState('');
  const [periodDays, setPeriodDays] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['customers', shopId, 'credit-settings', customerId],
    queryFn: () => getCustomerCreditSettingsApi(shopId, customerId),
    enabled: Boolean(shopId && customerId),
  });

  useEffect(() => {
    const s = query.data;
    if (!s) return;
    setCreditEnabled(s.creditEnabled);
    setNoLimitConfigured(s.creditLimitMinor === null);
    setLimitRupees(s.creditLimitMinor !== null ? formatPaiseForInput(s.creditLimitMinor) : '');
    setPeriodDays(s.creditPeriodDays !== null ? String(s.creditPeriodDays) : '');
  }, [query.data]);

  const mutation = useMutation({
    mutationFn: () => {
      const creditLimitMinor = noLimitConfigured ? null : parseRupeesToPaise(limitRupees);
      return updateCustomerCreditLimitApi(shopId, customerId, {
        creditEnabled,
        creditLimitMinor,
        creditPeriodDays: periodDays.trim() ? Number(periodDays) : null,
        reason: reason.trim(),
      });
    },
    onSuccess: () => {
      setReason('');
      setFormError(null);
      setToast(t('messages.creditUpdated'));
      void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    setFormError(null);

    if (!noLimitConfigured) {
      const parsed = parseRupeesToPaise(limitRupees);
      if (parsed === null) {
        setFormError(t('validation.invalidAmount'));
        return;
      }
    }
    if (periodDays.trim()) {
      const days = Number(periodDays);
      if (!Number.isInteger(days) || days < 0 || days > 365) {
        setFormError(t('validation.invalidPeriod'));
        return;
      }
    }
    if (reason.trim().length < 3) {
      setFormError(t('validation.reasonMin'));
      return;
    }

    mutation.mutate();
  };

  return (
    <CustomersAccessGuard permission="customers.credit.limit.manage">
      {query.isLoading ? (
        <LoadingState />
      ) : query.isError || !query.data ? (
        <ErrorState
          description={query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
                {t('credit.settingsTitle')}
              </h1>
              <p className="mt-1 font-mono text-sm text-on-surface-variant">
                {query.data.customerCode}
              </p>
            </div>
            <Link to={`${base}/${customerId}`}>
              <Button variant="secondary" size="sm" leftIcon="arrow_back">
                {t('actions.back')}
              </Button>
            </Link>
          </div>

          <CustomersSubNav />

          <CreditEligibilityCard
            creditEnabled={query.data.creditEnabled}
            creditLimitMinor={query.data.effectiveCreditLimitMinor}
            creditPeriodDays={query.data.effectiveCreditPeriodDays}
            grossOutstandingMinor={query.data.eligibility.grossOutstandingMinor}
            unallocatedAdvanceMinor={query.data.eligibility.unallocatedAdvanceMinor}
            availableCreditMinor={query.data.eligibility.availableCreditMinor}
            isOverdue={query.data.eligibility.isOverdue}
            overdueAmountMinor={query.data.eligibility.overdueAmountMinor}
            overdueCount={query.data.eligibility.overdueCount}
          />

          {query.data.status === 'ARCHIVED' && (
            <Alert variant="warning">{t('credit.archivedCannotModify')}</Alert>
          )}

          {formError && <Alert variant="error">{formError}</Alert>}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Card className="space-y-4">
              <CardHeader>
                <CardTitle>{t('credit.editLimitTitle')}</CardTitle>
              </CardHeader>

              <Checkbox
                label={t('credit.enableForCustomer')}
                checked={creditEnabled}
                disabled={query.data.status === 'ARCHIVED'}
                onChange={(e) => setCreditEnabled(e.target.checked)}
              />
              <Checkbox
                label={t('credit.leaveLimitUnset')}
                checked={noLimitConfigured}
                disabled={query.data.status === 'ARCHIVED'}
                onChange={(e) => {
                  setNoLimitConfigured(e.target.checked);
                  if (e.target.checked) setLimitRupees('');
                }}
              />

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {!noLimitConfigured && (
                  <Input
                    label={t('fields.creditLimitInr')}
                    placeholder="5000.00"
                    value={limitRupees}
                    disabled={query.data.status === 'ARCHIVED'}
                    onChange={(e) => setLimitRupees(e.target.value)}
                    required
                  />
                )}
                <Input
                  label={t('fields.creditPeriodDays')}
                  type="number"
                  min={0}
                  max={365}
                  placeholder={t('placeholders.useShopDefault')}
                  value={periodDays}
                  disabled={query.data.status === 'ARCHIVED'}
                  onChange={(e) => setPeriodDays(e.target.value)}
                />
              </div>

              <Input
                label={t('fields.auditReason')}
                placeholder={t('placeholders.creditReason')}
                value={reason}
                disabled={query.data.status === 'ARCHIVED'}
                onChange={(e) => setReason(e.target.value)}
                required
              />

              <p className="text-xs text-on-surface-variant">
                {t('credit.shopDefaultSummary', {
                  limit:
                    query.data.shopPolicy.defaultCreditLimitMinor === null
                      ? t('credit.limitNotConfigured')
                      : formatPaiseToRupees(query.data.shopPolicy.defaultCreditLimitMinor, locale),
                  days: query.data.shopPolicy.defaultCreditPeriodDays,
                })}
              </p>

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  type="submit"
                  disabled={query.data.status === 'ARCHIVED'}
                  loading={mutation.isPending}
                  leftIcon="save"
                >
                  {t('actions.saveCreditSettings')}
                </Button>
              </div>
            </Card>
          </form>

          {toast && (
            <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
              <Toast variant="success" message={toast} onDismiss={() => setToast(null)} />
            </div>
          )}
        </div>
      )}
    </CustomersAccessGuard>
  );
}
