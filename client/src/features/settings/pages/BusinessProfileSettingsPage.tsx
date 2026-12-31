import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  INDIAN_STATES,
  businessCategorySchema,
  indianPhoneSchema,
  pincodeSchema,
  shopTypeSchema,
  type ShopSettingsDto,
} from '@dukaaniq/contracts';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Alert } from '../../../components/feedback/Alert';
import { Toast } from '../../../components/feedback/Toast';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { SettingsPageShell } from '../components/SettingsPageShell';
import { useUpdateShopSettingsMutation } from '../hooks/useShopSettings';

const profileFormSchema = z.object({
  name: z.string().trim().min(2).max(120),
  shopType: shopTypeSchema,
  businessCategory: businessCategorySchema,
  contactPhone: indianPhoneSchema,
  contactEmail: z
    .string()
    .trim()
    .refine(
      (val) => val === '' || z.email().safeParse(val).success,
      'Enter a valid email address.',
    ),
  address: z.string().trim().min(5).max(250),
  city: z.string().trim().min(2).max(80),
  state: z.enum(INDIAN_STATES),
  pincode: pincodeSchema,
  openingHours: z.string().trim().min(2).max(60),
  weeklySchedule: z.string().trim().min(2).max(60),
});

type ProfileFormValues = z.infer<typeof profileFormSchema>;

function ProfileFormContent({
  shopId,
  settings,
  canEdit,
}: {
  shopId: string;
  settings: ShopSettingsDto;
  canEdit: boolean;
}) {
  const { t } = useTranslation('settings');
  const { refreshSession } = useAuth();
  const mutation = useUpdateShopSettingsMutation(shopId);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      name: settings.profile.name,
      shopType: settings.profile.shopType,
      businessCategory: settings.profile.businessCategory,
      contactPhone: settings.profile.contactPhone,
      contactEmail: settings.profile.contactEmail ?? '',
      address: settings.profile.address,
      city: settings.profile.city,
      state: settings.profile.state as ProfileFormValues['state'],
      pincode: settings.profile.pincode,
      openingHours: settings.profile.openingHours,
      weeklySchedule: settings.profile.weeklySchedule,
    },
  });

  useEffect(() => {
    reset({
      name: settings.profile.name,
      shopType: settings.profile.shopType,
      businessCategory: settings.profile.businessCategory,
      contactPhone: settings.profile.contactPhone,
      contactEmail: settings.profile.contactEmail ?? '',
      address: settings.profile.address,
      city: settings.profile.city,
      state: settings.profile.state as ProfileFormValues['state'],
      pincode: settings.profile.pincode,
      openingHours: settings.profile.openingHours,
      weeklySchedule: settings.profile.weeklySchedule,
    });
  }, [settings, reset]);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const onSubmit = async (values: ProfileFormValues) => {
    if (!canEdit || mutation.isPending) return;
    setApiError(null);
    try {
      const res = await mutation.mutateAsync({
        name: values.name,
        shopType: values.shopType,
        businessCategory: values.businessCategory,
        contactPhone: values.contactPhone,
        contactEmail: values.contactEmail === '' ? null : values.contactEmail,
        address: values.address,
        city: values.city,
        state: values.state,
        pincode: values.pincode,
        openingHours: values.openingHours,
        weeklySchedule: values.weeklySchedule,
      });
      setToastMsg(res.changed ? t('messages.saved') : t('messages.noChanges'));
      await refreshSession();
    } catch (err) {
      setApiError(err instanceof Error ? err.message : t('errors.saveFailed'));
    }
  };

  return (
    <Card className="space-y-5">
      <CardHeader>
        <div>
          <CardTitle>{t('tabs.profile')}</CardTitle>
          <CardDescription>{t('profile.description')}</CardDescription>
        </div>
        {isDirty && canEdit && (
          <span className="text-xs font-medium text-warning">{t('messages.unsaved')}</span>
        )}
      </CardHeader>

      {apiError && <Alert variant="error">{apiError}</Alert>}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('fields.shopName')}
            disabled={!canEdit}
            error={errors.name?.message}
            {...register('name')}
          />
          <Input
            label={t('fields.contactPhone')}
            prefixText="+91"
            disabled={!canEdit}
            inputMode="tel"
            error={errors.contactPhone?.message}
            {...register('contactPhone')}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('fields.contactEmail')}
            type="email"
            disabled={!canEdit}
            error={errors.contactEmail?.message}
            {...register('contactEmail')}
          />
          <Select
            label={t('fields.shopType')}
            disabled={!canEdit}
            error={errors.shopType?.message}
            options={shopTypeSchema.options.map((opt) => ({
              value: opt,
              label: t(`shopTypes.${opt}`),
            }))}
            {...register('shopType')}
          />
        </div>

        <Select
          label={t('fields.businessCategory')}
          disabled={!canEdit}
          error={errors.businessCategory?.message}
          options={businessCategorySchema.options.map((opt) => ({
            value: opt,
            label: t(`businessCategories.${opt}`),
          }))}
          {...register('businessCategory')}
        />

        <Input
          label={t('fields.address')}
          disabled={!canEdit}
          error={errors.address?.message}
          {...register('address')}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input
            label={t('fields.city')}
            disabled={!canEdit}
            error={errors.city?.message}
            {...register('city')}
          />
          <Select
            label={t('fields.state')}
            disabled={!canEdit}
            error={errors.state?.message}
            options={INDIAN_STATES.map((st) => ({ value: st, label: st }))}
            {...register('state')}
          />
          <Input
            label={t('fields.pincode')}
            disabled={!canEdit}
            inputMode="numeric"
            error={errors.pincode?.message}
            {...register('pincode')}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('fields.openingHours')}
            disabled={!canEdit}
            error={errors.openingHours?.message}
            {...register('openingHours')}
          />
          <Input
            label={t('fields.weeklySchedule')}
            disabled={!canEdit}
            error={errors.weeklySchedule?.message}
            {...register('weeklySchedule')}
          />
        </div>

        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-outline-variant pt-4">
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

      {toastMsg && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] lg:bottom-6">
          <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
        </div>
      )}
    </Card>
  );
}

export function BusinessProfileSettingsPage() {
  return (
    <SettingsPageShell>
      {({ shopId, settings, canEdit }) => (
        <ProfileFormContent shopId={shopId} settings={settings} canEdit={canEdit} />
      )}
    </SettingsPageShell>
  );
}
