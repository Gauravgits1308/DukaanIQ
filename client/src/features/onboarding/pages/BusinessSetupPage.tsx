import { useState } from 'react';
import type { BillingPreference, TaxConfig } from '@dukaaniq/contracts';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate } from 'react-router';
import { Alert } from '../../../components/feedback/Alert';
import { OnboardingStepper } from '../../../components/layout/OnboardingStepper';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { Select } from '../../../components/ui/Select';
import { ApiClientError } from '../../../lib/apiClient';
import { cn } from '../../../lib/cn';
import { useAuth } from '../../auth/context/authContext';
import { createShopApi } from '../../shops/api/shopApi';
import { useOnboarding } from '../context/onboardingContext';

const BILLING_OPTIONS: Array<{
  value: BillingPreference;
  icon: string;
  title: string;
  desc: string;
}> = [
  {
    value: 'THERMAL_WHATSAPP',
    icon: 'receipt_long',
    title: 'Thermal + WhatsApp',
    desc: '3-inch POS slip & digital bill',
  },
  {
    value: 'A4_GST',
    icon: 'description',
    title: 'A4 GST Invoice',
    desc: 'Full tax breakdown sheet',
  },
  {
    value: 'QUICK_CASH_UPI',
    icon: 'bolt',
    title: 'Quick Cash & UPI',
    desc: 'Fast counter entry, no print',
  },
];

export function BusinessSetupPage() {
  const { t } = useTranslation('auth');
  const { addCreatedShop } = useAuth();
  const { draft, updateDraft, setCreatedResult, createdResult } = useOnboarding();
  const navigate = useNavigate();

  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  if (
    !createdResult &&
    (!draft.name || !draft.address || !draft.city || !draft.pincode || !draft.contactPhone)
  ) {
    return <Navigate to="/onboarding/shop" replace />;
  }

  const billingPreference = draft.billingPreference ?? 'THERMAL_WHATSAPP';
  const taxConfig = draft.taxConfig ?? 'NON_GST';
  const openingHours = draft.openingHours ?? '07:00 AM - 10:00 PM';
  const weeklySchedule = draft.weeklySchedule ?? 'Open all 7 days';

  const handleComplete = async () => {
    setApiError(null);
    setSubmitting(true);
    try {
      const result = await createShopApi({
        name: draft.name!,
        shopType: draft.shopType ?? 'KIRANA_GENERAL',
        businessCategory: draft.businessCategory ?? 'GROCERIES_STAPLES',
        contactPhone: draft.contactPhone!,
        contactEmail: draft.contactEmail,
        address: draft.address!,
        city: draft.city!,
        state: draft.state ?? 'Maharashtra',
        pincode: draft.pincode!,
        gstin: draft.gstin,
        billingPreference,
        taxConfig,
        openingHours,
        weeklySchedule,
      });
      addCreatedShop(result);
      setCreatedResult(result);
      navigate('/onboarding/complete', { replace: true });
    } catch (error) {
      setApiError(error instanceof ApiClientError ? error.message : t('genericError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card padded={false} className="mx-auto w-full max-w-3xl p-6 sm:p-8">
      <div className="mb-2 flex items-center justify-between text-xs">
        <Link
          to="/onboarding/shop"
          className="inline-flex items-center gap-1 font-medium text-on-surface-variant hover:text-primary"
        >
          <Icon name="arrow_back" size="xs" />
          <span>{t('editShopDetails')}</span>
        </Link>
        <span className="font-medium text-primary">{t('stepSetupHeading')}</span>
      </div>

      <OnboardingStepper
        currentStep={4}
        steps={[
          { id: 1, label: t('step1Account') },
          { id: 2, label: t('step2Verify') },
          { id: 3, label: t('step3Shop') },
          { id: 4, label: t('step4Setup') },
        ]}
      />

      <h1 className="text-2xl font-bold tracking-tight text-on-surface">
        {t('businessSetupTitle')}
      </h1>
      <p className="mt-1 text-sm text-on-surface-variant">{t('businessSetupSubtitle')}</p>

      {apiError && (
        <Alert variant="error" className="mt-4">
          {apiError}
        </Alert>
      )}

      <div className="mt-6 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-medium text-on-surface-variant">
            {t('billingPreferenceLabel')}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {BILLING_OPTIONS.map((opt) => {
              const active = billingPreference === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateDraft({ billingPreference: opt.value })}
                  className={cn(
                    'flex cursor-pointer flex-col items-start gap-1 rounded-[var(--radius-lg)] border p-4 text-left transition-colors',
                    active
                      ? 'border-primary bg-primary-container/60'
                      : 'border-outline-variant bg-surface hover:bg-surface-container-low',
                  )}
                >
                  <Icon
                    name={opt.icon}
                    size="md"
                    className={active ? 'text-primary' : 'text-on-surface-variant'}
                  />
                  <span className="mt-1 text-sm font-semibold text-on-surface">{opt.title}</span>
                  <span className="text-xs text-on-surface-variant">{opt.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-3.5 py-2.5">
            <p className="text-xs text-on-surface-variant">{t('currencyDefaultLabel')}</p>
            <p className="mt-1 text-sm font-semibold text-on-surface">INR (₹) — Indian Rupee</p>
          </div>
          <Select
            label={t('taxConfigLabel')}
            value={taxConfig}
            onChange={(e) => updateDraft({ taxConfig: e.target.value as TaxConfig })}
            options={[
              { value: 'NON_GST', label: 'Non-GST (Simple MRP Billing)' },
              { value: 'GST_REGULAR', label: 'GST Regular' },
              { value: 'GST_COMPOSITION', label: 'GST Composition' },
            ]}
          />
          <Select
            label={t('openingHoursLabel')}
            value={openingHours}
            onChange={(e) => updateDraft({ openingHours: e.target.value })}
            options={[
              { value: '07:00 AM - 10:00 PM', label: '07:00 AM – 10:00 PM (Standard Kirana)' },
              { value: '08:00 AM - 09:00 PM', label: '08:00 AM – 09:00 PM' },
              { value: '09:00 AM - 11:00 PM', label: '09:00 AM – 11:00 PM' },
            ]}
          />
          <Select
            label={t('weeklyScheduleLabel')}
            value={weeklySchedule}
            onChange={(e) => updateDraft({ weeklySchedule: e.target.value })}
            options={[
              { value: 'Open all 7 days', label: 'Open all 7 days' },
              { value: 'Closed on Sunday', label: 'Closed on Sunday' },
              { value: 'Closed on Monday', label: 'Closed on Monday' },
            ]}
          />
        </div>

        <div className="rounded-[var(--radius-lg)] border border-outline-variant bg-surface-container-low p-4 text-xs">
          <p className="font-semibold text-on-surface">{t('reviewSummaryTitle')}</p>
          <dl className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <div>
              <dt className="inline text-on-surface-variant">{t('shopNameLabel')}: </dt>
              <dd className="inline font-medium text-on-surface">{draft.name}</dd>
            </div>
            <div>
              <dt className="inline text-on-surface-variant">{t('cityLabel')}: </dt>
              <dd className="inline font-medium text-on-surface">
                {draft.city}, {draft.state} — {draft.pincode}
              </dd>
            </div>
            <div>
              <dt className="inline text-on-surface-variant">{t('shopPhoneLabel')}: </dt>
              <dd className="inline font-medium text-on-surface">+91 {draft.contactPhone}</dd>
            </div>
            {draft.gstin && (
              <div>
                <dt className="inline text-on-surface-variant">GSTIN: </dt>
                <dd className="inline font-mono font-medium text-on-surface">{draft.gstin}</dd>
              </div>
            )}
          </dl>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant pt-4">
          <Link to="/onboarding/shop">
            <Button variant="secondary" size="lg">
              {t('editShopDetails')}
            </Button>
          </Link>
          <Button
            type="button"
            variant="primary"
            size="lg"
            loading={submitting}
            rightIcon="check_circle"
            onClick={() => void handleComplete()}
          >
            {t('completeSetupBtn')}
          </Button>
        </div>
      </div>
    </Card>
  );
}
