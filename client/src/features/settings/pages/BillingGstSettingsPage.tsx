import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  billingPreferenceSchema,
  taxConfigSchema,
  type ShopSettingsDto,
  type UpdateShopSettingsRequest,
} from '@dukaaniq/contracts';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Alert } from '../../../components/feedback/Alert';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { ConfirmTaxChangeModal } from '../components/ConfirmTaxChangeModal';
import { SettingsPageShell } from '../components/SettingsPageShell';
import { useUpdateShopSettingsMutation } from '../hooks/useShopSettings';

const billingFormSchema = z.object({
  billingPreference: billingPreferenceSchema,
  taxConfig: taxConfigSchema,
  gstin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine(
      (val) => val === '' || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val),
      'Enter a valid 15-character GSTIN or leave blank.',
    ),
  invoiceDisplayName: z.string().trim().max(120),
  invoiceFooter: z.string().trim().max(240),
  showGstinOnInvoice: z.boolean(),
  showPhoneOnInvoice: z.boolean(),
});

type BillingFormValues = z.infer<typeof billingFormSchema>;

function BillingFormContent({
  shopId,
  settings,
  canEdit,
}: {
  shopId: string;
  settings: ShopSettingsDto;
  canEdit: boolean;
}) {
  const { t } = useTranslation('settings');
  const mutation = useUpdateShopSettingsMutation(shopId);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [pendingPayload, setPendingPayload] = useState<UpdateShopSettingsRequest | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<BillingFormValues>({
    resolver: zodResolver(billingFormSchema),
    defaultValues: {
      billingPreference: settings.billingPreferences.billingPreference,
      taxConfig: settings.billingPreferences.taxConfig,
      gstin: settings.profile.gstin ?? '',
      invoiceDisplayName: settings.billingPreferences.invoiceDisplayName ?? '',
      invoiceFooter: settings.billingPreferences.invoiceFooter ?? '',
      showGstinOnInvoice: settings.billingPreferences.showGstinOnInvoice,
      showPhoneOnInvoice: settings.billingPreferences.showPhoneOnInvoice,
    },
  });

  useEffect(() => {
    reset({
      billingPreference: settings.billingPreferences.billingPreference,
      taxConfig: settings.billingPreferences.taxConfig,
      gstin: settings.profile.gstin ?? '',
      invoiceDisplayName: settings.billingPreferences.invoiceDisplayName ?? '',
      invoiceFooter: settings.billingPreferences.invoiceFooter ?? '',
      showGstinOnInvoice: settings.billingPreferences.showGstinOnInvoice,
      showPhoneOnInvoice: settings.billingPreferences.showPhoneOnInvoice,
    });
  }, [settings, reset]);

  const executeSave = async (payload: UpdateShopSettingsRequest) => {
    setApiError(null);
    try {
      const res = await mutation.mutateAsync(payload);
      setPendingPayload(null);
      setToastMsg(res.changed ? t('messages.saved') : t('messages.noChanges'));
    } catch (err) {
      setPendingPayload(null);
      setApiError(err instanceof Error ? err.message : t('errors.saveFailed'));
    }
  };

  const onSubmit = async (values: BillingFormValues) => {
    if (!canEdit || mutation.isPending) return;
    const normalizedGstin = values.gstin === '' ? null : values.gstin;
    const payload: UpdateShopSettingsRequest = {
      billingPreference: values.billingPreference,
      taxConfig: values.taxConfig,
      gstin: normalizedGstin,
      billingSettings: {
        invoiceDisplayName: values.invoiceDisplayName === '' ? null : values.invoiceDisplayName,
        invoiceFooter: values.invoiceFooter === '' ? null : values.invoiceFooter,
        showGstinOnInvoice: values.showGstinOnInvoice,
        showPhoneOnInvoice: values.showPhoneOnInvoice,
      },
    };

    const taxChanged =
      values.taxConfig !== settings.billingPreferences.taxConfig ||
      normalizedGstin !== settings.profile.gstin;

    if (taxChanged) {
      setPendingPayload(payload);
      return;
    }
    await executeSave(payload);
  };

  return (
    <Card className="space-y-5">
      <CardHeader>
        <div>
          <CardTitle>{t('tabs.billing')}</CardTitle>
          <CardDescription>{t('billing.description')}</CardDescription>
        </div>
        {isDirty && canEdit && (
          <span className="text-xs font-medium text-warning">{t('messages.unsaved')}</span>
        )}
      </CardHeader>

      {apiError && <Alert variant="error">{apiError}</Alert>}

      <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-on-surface">
              {t('billing.invoicePrefixesLabel')}
            </p>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              {t('billing.invoicePrefixesHint')}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {settings.constraints.invoicePrefixes.map((prefix) => (
              <Badge key={prefix} variant="outline">
                {prefix}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t('billing.taxConfigLabel')}
            disabled={!canEdit}
            error={errors.taxConfig?.message}
            options={taxConfigSchema.options.map((opt) => ({
              value: opt,
              label: t(`taxConfigs.${opt}`),
            }))}
            {...register('taxConfig')}
          />

          <Input
            label={t('billing.gstinLabel')}
            placeholder="27AABCU9603R1ZM"
            disabled={!canEdit}
            error={errors.gstin?.message}
            {...register('gstin')}
          />
        </div>

        <Select
          label={t('billing.billingPreferenceLabel')}
          disabled={!canEdit}
          error={errors.billingPreference?.message}
          options={billingPreferenceSchema.options.map((opt) => ({
            value: opt,
            label: t(`billingPreferences.${opt}`),
          }))}
          {...register('billingPreference')}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('billing.invoiceDisplayNameLabel')}
            hint={t('billing.invoiceDisplayNameHint')}
            disabled={!canEdit}
            error={errors.invoiceDisplayName?.message}
            {...register('invoiceDisplayName')}
          />
          <Input
            label={t('billing.invoiceFooterLabel')}
            hint={t('billing.invoiceFooterHint')}
            disabled={!canEdit}
            error={errors.invoiceFooter?.message}
            {...register('invoiceFooter')}
          />
        </div>

        <div className="space-y-2.5 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4">
          <Checkbox
            label={t('billing.showGstinLabel')}
            disabled={!canEdit}
            {...register('showGstinOnInvoice')}
          />
          <Checkbox
            label={t('billing.showPhoneLabel')}
            disabled={!canEdit}
            {...register('showPhoneOnInvoice')}
          />
        </div>

        <Alert variant="info">{t('billing.historicalSnapshotNote')}</Alert>

        {canEdit && (
          <div className="flex justify-end gap-2 border-t border-outline-variant pt-4">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!isDirty || mutation.isPending}
              onClick={() => reset()}
            >
              {t('actions.reset')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={isSubmitting || mutation.isPending}
              disabled={!isDirty}
            >
              {t('actions.saveChanges')}
            </Button>
          </div>
        )}
      </form>

      <ConfirmTaxChangeModal
        open={pendingPayload !== null}
        onClose={() => setPendingPayload(null)}
        onConfirm={() => {
          if (pendingPayload) void executeSave(pendingPayload);
        }}
        loading={mutation.isPending}
        previousTaxConfig={settings.billingPreferences.taxConfig}
        nextTaxConfig={pendingPayload?.taxConfig ?? settings.billingPreferences.taxConfig}
        gstinChanged={pendingPayload !== null && pendingPayload.gstin !== settings.profile.gstin}
      />

      {toastMsg && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] lg:bottom-6">
          <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
        </div>
      )}
    </Card>
  );
}

export function BillingGstSettingsPage() {
  return (
    <SettingsPageShell>
      {({ shopId, settings, canEdit }) => (
        <BillingFormContent shopId={shopId} settings={settings} canEdit={canEdit} />
      )}
    </SettingsPageShell>
  );
}
