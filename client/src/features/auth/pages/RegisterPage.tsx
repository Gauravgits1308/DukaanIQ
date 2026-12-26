import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { registerRequestSchema } from '@dukaaniq/contracts';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { Alert } from '../../../components/feedback/Alert';
import { OnboardingStepper } from '../../../components/layout/OnboardingStepper';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Icon } from '../../../components/ui/Icon';
import { Input } from '../../../components/ui/Input';
import { ApiClientError } from '../../../lib/apiClient';
import { useAuth } from '../context/authContext';

const registerFormSchema = registerRequestSchema
  .extend({
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

type RegisterFormValues = z.input<typeof registerFormSchema>;

function getPasswordStrength(password: string): number {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[a-zA-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^a-zA-Z0-9]/.test(password)) score += 1;
  return score;
}

export function RegisterPage() {
  const { t } = useTranslation('auth');
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: '',
      acceptTerms: undefined as unknown as true,
    },
  });

  const passwordValue = watch('password') ?? '';
  const strength = getPasswordStrength(passwordValue);

  const onSubmit = async (values: RegisterFormValues) => {
    setApiError(null);
    try {
      await registerAccount({
        name: values.name,
        email: values.email,
        phone: values.phone || undefined,
        password: values.password,
        acceptTerms: true,
      });
      navigate('/auth/verify', { replace: true });
    } catch (error) {
      setApiError(error instanceof ApiClientError ? error.message : t('genericError'));
    }
  };

  return (
    <Card padded={false} className="mx-auto w-full max-w-2xl p-6 sm:p-8">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-medium text-primary">{t('stepAccountHeading')}</span>
        <Link to="/auth/login" className="font-medium text-primary hover:underline">
          {t('alreadyRegistered')}
        </Link>
      </div>

      <OnboardingStepper
        currentStep={1}
        steps={[
          { id: 1, label: t('step1Account') },
          { id: 2, label: t('step2Verify') },
          { id: 3, label: t('step3Shop') },
          { id: 4, label: t('step4Setup') },
        ]}
      />

      <h1 className="text-2xl font-bold tracking-tight text-on-surface">{t('registerTitle')}</h1>
      <p className="mt-1 text-sm text-on-surface-variant">{t('registerSubtitle')}</p>

      {apiError && (
        <Alert variant="error" className="mt-4">
          {apiError}
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t('fullNameLabel')}
            placeholder="Rajesh Sharma"
            error={errors.name?.message}
            {...register('name')}
          />
          <Input
            label={t('phoneLabel')}
            prefixText="+91"
            placeholder="9876543210"
            inputMode="tel"
            error={errors.phone?.message}
            {...register('phone')}
          />
        </div>

        <Input
          label={t('emailLabel')}
          type="email"
          placeholder="rajesh@sharmageneral.in"
          hint={t('emailPrimaryHint')}
          error={errors.email?.message}
          {...register('email')}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="relative">
            <Input
              label={t('passwordLabel')}
              type={showPassword ? 'text' : 'password'}
              placeholder="••••••••"
              error={errors.password?.message}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? t('hidePassword') : t('showPassword')}
              className="absolute right-2.5 top-[31px] cursor-pointer text-on-surface-variant hover:text-on-surface"
            >
              <Icon name={showPassword ? 'visibility_off' : 'visibility'} size="sm" />
            </button>
          </div>
          <Input
            label={t('confirmPasswordLabel')}
            type={showPassword ? 'text' : 'password'}
            placeholder="••••••••"
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />
        </div>

        <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="text-on-surface-variant">{t('passwordStrengthLabel')}</span>
            <span className="font-semibold text-primary">
              {strength >= 4
                ? t('strengthStrong')
                : strength >= 2
                  ? t('strengthMedium')
                  : t('strengthWeak')}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[1, 2, 3, 4].map((bar) => (
              <div
                key={bar}
                className={`h-1.5 rounded-full ${
                  strength >= bar ? 'bg-primary' : 'bg-surface-container-high'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <Checkbox label={t('acceptTermsLabel')} {...register('acceptTerms')} />
          {errors.acceptTerms && <p className="text-xs text-error">{errors.acceptTerms.message}</p>}
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={isSubmitting}
          rightIcon="arrow_forward"
          className="w-full"
        >
          {t('createAccountBtn')}
        </Button>
      </form>
    </Card>
  );
}
