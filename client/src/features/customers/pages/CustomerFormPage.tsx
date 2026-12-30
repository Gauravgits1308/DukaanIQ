import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import {
  INDIAN_STATES,
  type CustomerLedgerDirection,
  type CustomerPreferredChannel,
  type CustomerSegment,
  type DuplicateCustomerPhoneMatchDto,
} from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { ApiClientError } from '../../../lib/apiClient';
import { parseRupeesToPaise } from '../../../lib/money';
import {
  createCustomerApi,
  generateCustomerIdempotencyKey,
  getCustomerApi,
  getShopCreditPolicyApi,
  updateCustomerApi,
} from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

const PHONE_REGEX = /^[6-9]\d{9}$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PINCODE_REGEX = /^[1-9]\d{5}$/;

export function CustomerFormPage() {
  const { t } = useTranslation('customers');
  const { shopId = '', customerId } = useParams<{ shopId: string; customerId?: string }>();
  const isEdit = Boolean(customerId);
  const base = useCustomersBasePath();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canCreateOpeningJama = hasPermission(shopId, 'customers.opening_advance.create');

  const idempotencyKeyRef = useRef<string | null>(null);
  const submitLockRef = useRef(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [alternatePhone, setAlternatePhone] = useState('');
  const [email, setEmail] = useState('');
  const [houseOrShop, setHouseOrShop] = useState('');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [stateVal, setStateVal] = useState('');
  const [pincode, setPincode] = useState('');
  const [gstin, setGstin] = useState('');
  const [segment, setSegment] = useState<CustomerSegment>('REGULAR');
  const [preferredChannel, setPreferredChannel] = useState<CustomerPreferredChannel>('WHATSAPP');
  const [statusVal, setStatusVal] = useState<'ACTIVE' | 'ON_HOLD'>('ACTIVE');
  const [notes, setNotes] = useState('');

  // Create-only credit & opening balance fields
  const [creditEnabled, setCreditEnabled] = useState(false);
  const [noLimitConfigured, setNoLimitConfigured] = useState(true);
  const [creditLimitRupees, setCreditLimitRupees] = useState('');
  const [creditPeriodDays, setCreditPeriodDays] = useState('');
  const [openingBalanceRupees, setOpeningBalanceRupees] = useState('');
  const [openingDirection, setOpeningDirection] =
    useState<CustomerLedgerDirection>('DEBIT_RECEIVABLE');
  const [openingReason, setOpeningReason] = useState('');
  const [openingDueDate, setOpeningDueDate] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateMatches, setDuplicateMatches] = useState<DuplicateCustomerPhoneMatchDto[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const policyQuery = useQuery({
    queryKey: ['customers', shopId, 'policy'],
    queryFn: () => getShopCreditPolicyApi(shopId),
    enabled: Boolean(shopId) && !isEdit,
  });

  const existingQuery = useQuery({
    queryKey: ['customers', shopId, 'detail', customerId],
    queryFn: () => getCustomerApi(shopId, customerId!),
    enabled: Boolean(shopId && customerId),
  });

  useEffect(() => {
    if (!isEdit && policyQuery.data) {
      setCreditEnabled(policyQuery.data.creditEnabledByDefault);
    }
  }, [isEdit, policyQuery.data]);

  useEffect(() => {
    const cust = existingQuery.data?.customer;
    if (!cust) return;
    setName(cust.name);
    setPhone(cust.phone);
    setAlternatePhone(cust.alternatePhone ?? '');
    setEmail(cust.email ?? '');
    setHouseOrShop(cust.address.houseOrShop ?? '');
    setStreet(cust.address.street ?? '');
    setCity(cust.address.city ?? '');
    setStateVal(cust.address.state ?? '');
    setPincode(cust.address.pincode ?? '');
    setGstin(cust.gstin ?? '');
    setSegment(cust.segment);
    setPreferredChannel(cust.preferredChannel);
    setStatusVal(cust.status === 'ON_HOLD' ? 'ON_HOLD' : 'ACTIVE');
    setNotes(cust.notes ?? '');
    setDuplicateMatches(existingQuery.data?.duplicatePhoneMatches ?? []);
  }, [existingQuery.data]);

  const mutation = useMutation({
    mutationFn: async () => {
      const normalizedPhone = phone.trim().replace(/[\s-]/g, '').replace(/^\+91/, '');
      const normalizedAlt = alternatePhone.trim().replace(/[\s-]/g, '').replace(/^\+91/, '');
      const normalizedGstin = gstin.trim().toUpperCase();

      const addressPayload = {
        houseOrShop: houseOrShop.trim() || null,
        street: street.trim() || null,
        city: city.trim() || null,
        state: (stateVal || null) as (typeof INDIAN_STATES)[number] | null,
        pincode: pincode.trim() || null,
      };

      if (isEdit && customerId) {
        return updateCustomerApi(shopId, customerId, {
          name: name.trim(),
          phone: normalizedPhone,
          alternatePhone: normalizedAlt || null,
          email: email.trim() || undefined,
          address: addressPayload,
          gstin: normalizedGstin || null,
          segment,
          preferredChannel,
          status: statusVal,
          notes: notes.trim() || null,
        });
      }

      const creditLimitMinor = noLimitConfigured ? null : parseRupeesToPaise(creditLimitRupees);
      const openingMinor = openingBalanceRupees.trim()
        ? parseRupeesToPaise(openingBalanceRupees)
        : 0;

      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateCustomerIdempotencyKey('cust');
      }

      return createCustomerApi(
        shopId,
        {
          name: name.trim(),
          phone: normalizedPhone,
          alternatePhone: normalizedAlt || null,
          email: email.trim() || undefined,
          address: addressPayload,
          gstin: normalizedGstin || undefined,
          segment,
          tags: [],
          preferredChannel,
          notes: notes.trim() || null,
          creditEnabled,
          creditLimitMinor,
          creditPeriodDays: creditPeriodDays.trim() ? Number(creditPeriodDays) : null,
          openingBalanceMinor: openingMinor ?? 0,
          openingBalanceDirection: (openingMinor ?? 0) > 0 ? openingDirection : null,
          openingBalanceReason: (openingMinor ?? 0) > 0 ? openingReason.trim() : null,
          openingDueDate:
            (openingMinor ?? 0) > 0 && openingDirection === 'DEBIT_RECEIVABLE' && openingDueDate
              ? openingDueDate
              : undefined,
        },
        idempotencyKeyRef.current,
      );
    },
    onSuccess: (res) => {
      submitLockRef.current = false;
      idempotencyKeyRef.current = null;
      setFormError(null);
      setDuplicateMatches(res.duplicatePhoneMatches);
      void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
      setToast(isEdit ? t('messages.updated') : t('messages.created'));
      navigate(`${base}/${res.customer.id}`, {
        state: { duplicatePhoneMatches: res.duplicatePhoneMatches },
      });
    },
    onError: (err) => {
      submitLockRef.current = false;
      if (err instanceof ApiClientError) {
        setFormError(err.message);
      } else {
        setFormError(t('errors.saveFailed'));
      }
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || mutation.isPending) return;
    setFormError(null);

    if (name.trim().length < 2) {
      setFormError(t('validation.nameMin'));
      return;
    }
    const cleanPhone = phone.trim().replace(/[\s-]/g, '').replace(/^\+91/, '');
    if (!PHONE_REGEX.test(cleanPhone)) {
      setFormError(t('validation.phoneInvalid'));
      return;
    }
    if (alternatePhone.trim()) {
      const cleanAlt = alternatePhone.trim().replace(/[\s-]/g, '').replace(/^\+91/, '');
      if (!PHONE_REGEX.test(cleanAlt)) {
        setFormError(t('validation.altPhoneInvalid'));
        return;
      }
    }
    if (gstin.trim() && !GSTIN_REGEX.test(gstin.trim().toUpperCase())) {
      setFormError(t('validation.gstinInvalid'));
      return;
    }
    if (pincode.trim() && !PINCODE_REGEX.test(pincode.trim())) {
      setFormError(t('validation.pincodeInvalid'));
      return;
    }

    if (!isEdit) {
      if (!noLimitConfigured) {
        const parsedLimit = parseRupeesToPaise(creditLimitRupees);
        if (parsedLimit === null) {
          setFormError(t('validation.invalidAmount'));
          return;
        }
      }
      if (creditPeriodDays.trim()) {
        const days = Number(creditPeriodDays);
        if (!Number.isInteger(days) || days < 0 || days > 365) {
          setFormError(t('validation.invalidPeriod'));
          return;
        }
      }
      if (openingBalanceRupees.trim()) {
        const parsedOpening = parseRupeesToPaise(openingBalanceRupees);
        if (parsedOpening === null) {
          setFormError(t('validation.invalidAmount'));
          return;
        }
        if (parsedOpening > 0) {
          if (openingDirection === 'CREDIT_RECEIVABLE' && !canCreateOpeningJama) {
            setFormError(t('validation.openingJamaOwnerOnly'));
            return;
          }
          if (openingReason.trim().length < 3) {
            setFormError(t('validation.openingReasonRequired'));
            return;
          }
        }
      }
    }

    submitLockRef.current = true;
    mutation.mutate();
  };

  if (isEdit && existingQuery.isLoading) {
    return (
      <CustomersAccessGuard permission="customers.manage">
        <LoadingState />
      </CustomersAccessGuard>
    );
  }

  if (isEdit && existingQuery.isError) {
    return (
      <CustomersAccessGuard permission="customers.manage">
        <ErrorState
          description={
            existingQuery.error instanceof Error
              ? existingQuery.error.message
              : t('errors.loadFailed')
          }
          onRetry={() => void existingQuery.refetch()}
        />
      </CustomersAccessGuard>
    );
  }

  return (
    <CustomersAccessGuard permission="customers.manage">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {isEdit ? t('form.editTitle') : t('form.createTitle')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              {isEdit ? t('form.editSubtitle') : t('form.createSubtitle')}
            </p>
          </div>
          <Link to={isEdit && customerId ? `${base}/${customerId}` : base}>
            <Button variant="secondary" size="sm" leftIcon="arrow_back">
              {t('actions.back')}
            </Button>
          </Link>
        </div>

        <CustomersSubNav />

        {duplicateMatches.length > 0 && (
          <Alert variant="warning">
            <div className="space-y-1">
              <p className="font-medium">{t('warnings.duplicatePhoneTitle')}</p>
              <div className="flex flex-wrap gap-2 text-xs">
                {duplicateMatches.map((m) => (
                  <Link
                    key={m.id}
                    to={`${base}/${m.id}`}
                    className="underline hover:text-on-surface"
                  >
                    {m.name} ({m.customerCode})
                  </Link>
                ))}
              </div>
            </div>
          </Alert>
        )}

        {formError && <Alert variant="error">{formError}</Alert>}

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <Card className="space-y-4">
            <CardHeader>
              <CardTitle>{t('sections.basicInfo')}</CardTitle>
            </CardHeader>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label={t('fields.name')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Input
                label={t('fields.phone')}
                placeholder="9876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
              <Input
                label={t('fields.alternatePhone')}
                placeholder="9876543210"
                value={alternatePhone}
                onChange={(e) => setAlternatePhone(e.target.value)}
              />
              <Input
                label={t('fields.email')}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Input
                label={t('fields.gstin')}
                placeholder="27AABCU9603R1ZM"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
              />
              <Select
                label={t('fields.segment')}
                value={segment}
                onChange={(e) => setSegment(e.target.value as CustomerSegment)}
                options={[
                  { value: 'REGULAR', label: t('segments.REGULAR') },
                  { value: 'WHOLESALE', label: t('segments.WHOLESALE') },
                  { value: 'PREMIUM', label: t('segments.PREMIUM') },
                  { value: 'VIP', label: t('segments.VIP') },
                ]}
              />
              <Select
                label={t('fields.preferredChannel')}
                value={preferredChannel}
                onChange={(e) => setPreferredChannel(e.target.value as CustomerPreferredChannel)}
                options={[
                  { value: 'WHATSAPP', label: t('channels.WHATSAPP') },
                  { value: 'SMS', label: t('channels.SMS') },
                  { value: 'CALL', label: t('channels.CALL') },
                  { value: 'NONE', label: t('channels.NONE') },
                ]}
              />
              {isEdit && (
                <Select
                  label={t('fields.status')}
                  value={statusVal}
                  onChange={(e) => setStatusVal(e.target.value as 'ACTIVE' | 'ON_HOLD')}
                  options={[
                    { value: 'ACTIVE', label: t('status.ACTIVE') },
                    { value: 'ON_HOLD', label: t('status.ON_HOLD') },
                  ]}
                />
              )}
            </div>
            <Input
              label={t('fields.notes')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Card>

          <Card className="space-y-4">
            <CardHeader>
              <CardTitle>{t('sections.address')}</CardTitle>
            </CardHeader>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label={t('fields.houseOrShop')}
                value={houseOrShop}
                onChange={(e) => setHouseOrShop(e.target.value)}
              />
              <Input
                label={t('fields.street')}
                value={street}
                onChange={(e) => setStreet(e.target.value)}
              />
              <Input
                label={t('fields.city')}
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
              <Select
                label={t('fields.state')}
                value={stateVal}
                onChange={(e) => setStateVal(e.target.value)}
                options={[
                  { value: '', label: t('placeholders.selectState') },
                  ...INDIAN_STATES.map((st) => ({ value: st, label: st })),
                ]}
              />
              <Input
                label={t('fields.pincode')}
                placeholder="411038"
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
              />
            </div>
          </Card>

          {!isEdit && (
            <>
              <Card className="space-y-4">
                <CardHeader>
                  <CardTitle>{t('sections.creditSetup')}</CardTitle>
                </CardHeader>
                <div className="space-y-3">
                  <Checkbox
                    label={t('credit.enableForCustomer')}
                    checked={creditEnabled}
                    onChange={(e) => setCreditEnabled(e.target.checked)}
                  />
                  <Checkbox
                    label={t('credit.leaveLimitUnset')}
                    checked={noLimitConfigured}
                    onChange={(e) => {
                      setNoLimitConfigured(e.target.checked);
                      if (e.target.checked) setCreditLimitRupees('');
                    }}
                  />
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {!noLimitConfigured && (
                      <Input
                        label={t('fields.creditLimitInr')}
                        placeholder="5000.00"
                        value={creditLimitRupees}
                        onChange={(e) => setCreditLimitRupees(e.target.value)}
                        required
                      />
                    )}
                    <Input
                      label={t('fields.creditPeriodDays')}
                      type="number"
                      min={0}
                      max={365}
                      placeholder={t('placeholders.useShopDefault')}
                      value={creditPeriodDays}
                      onChange={(e) => setCreditPeriodDays(e.target.value)}
                    />
                  </div>
                </div>
              </Card>

              <Card className="space-y-4">
                <CardHeader>
                  <CardTitle>{t('sections.openingBalance')}</CardTitle>
                </CardHeader>
                <p className="text-xs text-on-surface-variant">{t('opening.helperText')}</p>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Input
                    label={t('fields.openingAmountInr')}
                    placeholder="0.00"
                    value={openingBalanceRupees}
                    onChange={(e) => setOpeningBalanceRupees(e.target.value)}
                  />
                  <Select
                    label={t('fields.openingDirection')}
                    value={openingDirection}
                    onChange={(e) => setOpeningDirection(e.target.value as CustomerLedgerDirection)}
                    options={[
                      { value: 'DEBIT_RECEIVABLE', label: t('opening.baakiDebit') },
                      ...(canCreateOpeningJama
                        ? [{ value: 'CREDIT_RECEIVABLE', label: t('opening.jamaCreditOwner') }]
                        : []),
                    ]}
                  />
                  <Input
                    label={t('fields.openingReason')}
                    placeholder={t('placeholders.openingReason')}
                    value={openingReason}
                    onChange={(e) => setOpeningReason(e.target.value)}
                  />
                  {openingDirection === 'DEBIT_RECEIVABLE' && (
                    <Input
                      label={t('fields.openingDueDate')}
                      type="date"
                      value={openingDueDate}
                      onChange={(e) => setOpeningDueDate(e.target.value)}
                    />
                  )}
                </div>
              </Card>
            </>
          )}

          <div className="flex flex-wrap justify-end gap-3">
            <Link to={isEdit && customerId ? `${base}/${customerId}` : base}>
              <Button variant="secondary" size="sm" type="button">
                {t('actions.cancel')}
              </Button>
            </Link>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              loading={mutation.isPending}
              leftIcon="save"
            >
              {isEdit ? t('actions.saveChanges') : t('actions.createCustomer')}
            </Button>
          </div>
        </form>

        {toast && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
            <Toast variant="success" message={toast} onDismiss={() => setToast(null)} />
          </div>
        )}
      </div>
    </CustomersAccessGuard>
  );
}
