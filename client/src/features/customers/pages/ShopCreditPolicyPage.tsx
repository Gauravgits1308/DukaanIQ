import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { CreditLimitExceededAction, CreditOverdueAction } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { formatPaiseForInput, parseRupeesToPaise } from '../../../lib/money';
import { getShopCreditPolicyApi, updateShopCreditPolicyApi } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';

export function ShopCreditPolicyPage() {
  const { t } = useTranslation('customers');
  const { shopId = '' } = useParams<{ shopId: string }>();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canEdit = hasPermission(shopId, 'customers.policy.manage');

  const [creditEnabledByDefault, setCreditEnabledByDefault] = useState(false);
  const [noDefaultLimit, setNoDefaultLimit] = useState(true);
  const [defaultLimitRupees, setDefaultLimitRupees] = useState('');
  const [defaultPeriodDays, setDefaultPeriodDays] = useState('15');
  const [overdueGraceDays, setOverdueGraceDays] = useState('0');
  const [overdueAction, setOverdueAction] = useState<CreditOverdueAction>('BLOCK');
  const [limitExceededAction, setLimitExceededAction] =
    useState<CreditLimitExceededAction>('REQUIRE_OVERRIDE');
  const [allowStandaloneManualUdhaar, setAllowStandaloneManualUdhaar] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['customers', shopId, 'policy'],
    queryFn: () => getShopCreditPolicyApi(shopId),
    enabled: Boolean(shopId),
  });

  useEffect(() => {
    const p = query.data;
    if (!p) return;
    setCreditEnabledByDefault(p.creditEnabledByDefault);
    setNoDefaultLimit(p.defaultCreditLimitMinor === null);
    setDefaultLimitRupees(
      p.defaultCreditLimitMinor !== null ? formatPaiseForInput(p.defaultCreditLimitMinor) : '',
    );
    setDefaultPeriodDays(String(p.defaultCreditPeriodDays));
    setOverdueGraceDays(String(p.overdueGraceDays));
    setOverdueAction(p.overdueAction);
    setLimitExceededAction(p.limitExceededAction);
    setAllowStandaloneManualUdhaar(p.allowStandaloneManualUdhaar);
  }, [query.data]);

  const mutation = useMutation({
    mutationFn: () => {
      const defaultCreditLimitMinor = noDefaultLimit
        ? null
        : parseRupeesToPaise(defaultLimitRupees);
      return updateShopCreditPolicyApi(shopId, {
        creditEnabledByDefault,
        defaultCreditLimitMinor,
        defaultCreditPeriodDays: Number(defaultPeriodDays),
        overdueGraceDays: Number(overdueGraceDays),
        overdueAction,
        limitExceededAction,
        allowStandaloneManualUdhaar,
      });
    },
    onSuccess: () => {
      setFormError(null);
      setToast(t('messages.policyUpdated'));
      void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || mutation.isPending) return;
    setFormError(null);

    if (!noDefaultLimit && parseRupeesToPaise(defaultLimitRupees) === null) {
      setFormError(t('validation.invalidAmount'));
      return;
    }
    const period = Number(defaultPeriodDays);
    if (!Number.isInteger(period) || period < 0 || period > 365) {
      setFormError(t('validation.invalidPeriod'));
      return;
    }
    const grace = Number(overdueGraceDays);
    if (!Number.isInteger(grace) || grace < 0 || grace > 90) {
      setFormError(t('validation.invalidGraceDays'));
      return;
    }

    mutation.mutate();
  };

  return (
    <CustomersAccessGuard permission="customers.read">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
                {t('policy.title')}
              </h1>
              <Badge variant={canEdit ? 'success' : 'outline'}>
                {canEdit ? t('policy.ownerEditable') : t('policy.readOnly')}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-on-surface-variant">{t('policy.subtitle')}</p>
          </div>
        </div>

        <CustomersSubNav />

        {!canEdit && <Alert variant="info">{t('policy.ownerOnlyNotice')}</Alert>}
        {formError && <Alert variant="error">{formError}</Alert>}

        {query.isLoading ? (
          <LoadingState />
        ) : query.isError ? (
          <ErrorState
            description={
              query.error instanceof Error ? query.error.message : t('errors.loadFailed')
            }
            onRetry={() => void query.refetch()}
          />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Card className="space-y-4">
              <CardHeader>
                <CardTitle>{t('policy.defaultsSection')}</CardTitle>
              </CardHeader>

              <Checkbox
                label={t('policy.creditEnabledByDefault')}
                checked={creditEnabledByDefault}
                disabled={!canEdit}
                onChange={(e) => setCreditEnabledByDefault(e.target.checked)}
              />
              <Checkbox
                label={t('policy.noDefaultLimit')}
                checked={noDefaultLimit}
                disabled={!canEdit}
                onChange={(e) => {
                  setNoDefaultLimit(e.target.checked);
                  if (e.target.checked) setDefaultLimitRupees('');
                }}
              />

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {!noDefaultLimit && (
                  <Input
                    label={t('fields.defaultCreditLimitInr')}
                    placeholder="10000.00"
                    value={defaultLimitRupees}
                    disabled={!canEdit}
                    onChange={(e) => setDefaultLimitRupees(e.target.value)}
                    required
                  />
                )}
                <Input
                  label={t('fields.defaultCreditPeriodDays')}
                  type="number"
                  min={0}
                  max={365}
                  value={defaultPeriodDays}
                  disabled={!canEdit}
                  onChange={(e) => setDefaultPeriodDays(e.target.value)}
                  required
                />
                <Input
                  label={t('fields.overdueGraceDays')}
                  type="number"
                  min={0}
                  max={90}
                  value={overdueGraceDays}
                  disabled={!canEdit}
                  onChange={(e) => setOverdueGraceDays(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Select
                  label={t('fields.overdueAction')}
                  value={overdueAction}
                  disabled={!canEdit}
                  onChange={(e) => setOverdueAction(e.target.value as CreditOverdueAction)}
                  options={[
                    { value: 'BLOCK', label: t('policy.overdueBlock') },
                    { value: 'WARN', label: t('policy.overdueWarn') },
                  ]}
                />
                <Select
                  label={t('fields.limitExceededAction')}
                  value={limitExceededAction}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setLimitExceededAction(e.target.value as CreditLimitExceededAction)
                  }
                  options={[
                    { value: 'BLOCK', label: t('policy.limitBlock') },
                    { value: 'REQUIRE_OVERRIDE', label: t('policy.limitRequireOverride') },
                  ]}
                />
              </div>

              <Checkbox
                label={t('policy.allowStandaloneManualUdhaar')}
                checked={allowStandaloneManualUdhaar}
                disabled={!canEdit}
                onChange={(e) => setAllowStandaloneManualUdhaar(e.target.checked)}
              />

              <Alert variant="warning">{t('policy.overridesInactiveNotice')}</Alert>

              {canEdit && (
                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    size="sm"
                    type="submit"
                    loading={mutation.isPending}
                    leftIcon="save"
                  >
                    {t('actions.savePolicy')}
                  </Button>
                </div>
              )}
            </Card>
          </form>
        )}

        {toast && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
            <Toast variant="success" message={toast} onDismiss={() => setToast(null)} />
          </div>
        )}
      </div>
    </CustomersAccessGuard>
  );
}
