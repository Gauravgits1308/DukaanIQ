import { zodResolver } from '@hookform/resolvers/zod';
import {
  businessCategorySchema,
  INDIAN_STATES,
  indianPhoneSchema,
  optionalEmailSchema,
  optionalGstinSchema,
  pincodeSchema,
  shopTypeSchema,
} from '@dukaaniq/contracts';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { OnboardingStepper } from '../../../components/layout/OnboardingStepper';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { useOnboarding } from '../context/onboardingContext';

const shopDetailsStepSchema = z.object({
  name: z.string().trim().min(2, 'Shop name must be at least 2 characters.').max(120),
  shopType: shopTypeSchema,
  businessCategory: businessCategorySchema,
  ownerName: z.string().trim().min(2, 'Owner name must be at least 2 characters.'),
  contactPhone: indianPhoneSchema,
  contactEmail: optionalEmailSchema,
  address: z.string().trim().min(5, 'Enter the shop street address.').max(250),
  city: z.string().trim().min(2, 'Enter the city name.').max(80),
  state: z.enum(INDIAN_STATES),
  pincode: pincodeSchema,
  gstin: optionalGstinSchema,
});

type ShopDetailsFormValues = z.input<typeof shopDetailsStepSchema>;

export function ShopCreationPage() {
  const { t } = useTranslation('auth');
  const { user } = useAuth();
  const { draft, updateDraft } = useOnboarding();
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ShopDetailsFormValues>({
    resolver: zodResolver(shopDetailsStepSchema),
    defaultValues: {
      name: draft.name ?? '',
      shopType: draft.shopType ?? 'KIRANA_GENERAL',
      businessCategory: draft.businessCategory ?? 'GROCERIES_STAPLES',
      ownerName: draft.ownerName ?? user?.name ?? '',
      contactPhone: draft.contactPhone ?? user?.phone ?? '',
      contactEmail: draft.contactEmail ?? user?.email ?? '',
      address: draft.address ?? '',
      city: draft.city ?? '',
      state: draft.state ?? 'Maharashtra',
      pincode: draft.pincode ?? '',
      gstin: draft.gstin ?? '',
    },
  });

  const onSubmit = (values: ShopDetailsFormValues) => {
    updateDraft({
      name: values.name,
      shopType: values.shopType,
      businessCategory: values.businessCategory,
      ownerName: values.ownerName,
      contactPhone: values.contactPhone,
      contactEmail: values.contactEmail || undefined,
      address: values.address,
      city: values.city,
      state: values.state,
      pincode: values.pincode,
      gstin: values.gstin || undefined,
    });
    navigate('/onboarding/business-setup');
  };

  return (
    <Card padded={false} className="mx-auto w-full max-w-4xl p-6 sm:p-8">
      <div className="mb-2 flex items-center justify-between text-xs">
        <Link
          to="/auth/verify"
          className="inline-flex items-center gap-1 font-medium text-on-surface-variant hover:text-primary"
        >
          <Icon name="arrow_back" size="xs" />
          <span>{t('step2Verify')}</span>
        </Link>
        <span className="font-medium text-primary">{t('stepShopHeading')}</span>
      </div>

      <OnboardingStepper
        currentStep={3}
        steps={[
          { id: 1, label: t('step1Account') },
          { id: 2, label: t('step2Verify') },
          { id: 3, label: t('step3Shop') },
          { id: 4, label: t('step4Setup') },
        ]}
      />

      <h1 className="text-2xl font-bold tracking-tight text-on-surface">
        {t('shopCreationTitle')}
      </h1>
      <p className="mt-1 text-sm text-on-surface-variant">{t('shopCreationSubtitle')}</p>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-6" noValidate>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <Input
              label={t('shopNameLabel')}
              placeholder="Sharma General Store"
              error={errors.name?.message}
              {...register('name')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label={t('shopTypeLabel')}
                options={[
                  { value: 'KIRANA_GENERAL', label: 'Kirana / General Store' },
                  { value: 'GROCERY_SUPERMARKET', label: 'Grocery / Supermarket' },
                  { value: 'MEDICAL_PHARMACY', label: 'Medical / Pharmacy' },
                  { value: 'DAIRY_BAKERY', label: 'Dairy / Bakery' },
                  { value: 'FRUIT_VEGETABLE', label: 'Fruits & Vegetables' },
                  { value: 'OTHER_RETAIL', label: 'Other Retail' },
                ]}
                error={errors.shopType?.message}
                {...register('shopType')}
              />
              <Select
                label={t('businessCategoryLabel')}
                options={[
                  { value: 'GROCERIES_STAPLES', label: 'Groceries & Staples' },
                  { value: 'FMCG_PACKAGED', label: 'FMCG / Packaged Goods' },
                  { value: 'DAIRY_BEVERAGES', label: 'Dairy & Beverages' },
                  { value: 'PERSONAL_HOME_CARE', label: 'Personal & Home Care' },
                  { value: 'MIXED_GENERAL', label: 'Mixed General' },
                ]}
                error={errors.businessCategory?.message}
                {...register('businessCategory')}
              />
            </div>
            <Input
              label={t('ownerNameLabel')}
              error={errors.ownerName?.message}
              {...register('ownerName')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={t('shopPhoneLabel')}
                prefixText="+91"
                inputMode="tel"
                error={errors.contactPhone?.message}
                {...register('contactPhone')}
              />
              <Input
                label={t('shopEmailLabel')}
                type="email"
                error={errors.contactEmail?.message}
                {...register('contactEmail')}
              />
            </div>
          </div>

          <div className="space-y-4">
            <Input
              label={t('addressLabel')}
              placeholder="Shop 4, Laxmi Market, Kothrud Main Road"
              error={errors.address?.message}
              {...register('address')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input
                label={t('cityLabel')}
                placeholder="Pune"
                error={errors.city?.message}
                {...register('city')}
              />
              <Select
                label={t('stateLabel')}
                options={INDIAN_STATES.map((st) => ({ value: st, label: st }))}
                error={errors.state?.message}
                {...register('state')}
              />
              <Input
                label={t('pincodeLabel')}
                placeholder="411038"
                inputMode="numeric"
                monospace
                error={errors.pincode?.message}
                {...register('pincode')}
              />
            </div>
            <Input
              label={t('gstinLabel')}
              placeholder="27AABCU9603R1ZM"
              hint={t('gstinHint')}
              monospace
              error={errors.gstin?.message}
              {...register('gstin')}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
          <p className="text-xs text-on-surface-variant">{t('shopNotSavedYet')}</p>
          <Button type="submit" variant="primary" size="lg" rightIcon="arrow_forward">
            {t('continueToBusinessSetup')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
