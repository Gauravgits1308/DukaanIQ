import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginRequestSchema } from '@dukaaniq/contracts';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import type { z } from 'zod';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Icon } from '../../../components/ui/Icon';
import { Input } from '../../../components/ui/Input';
import { ApiClientError } from '../../../lib/apiClient';
import { useAuth } from '../context/authContext';

type LoginFormValues = z.input<typeof loginRequestSchema>;

export function LoginPage() {
  const { t } = useTranslation('auth');
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: '', password: '', rememberMe: false },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setApiError(null);
    try {
      const session = await login({
        email: values.email,
        password: values.password,
        rememberMe: Boolean(values.rememberMe),
      });
      const from = (location.state as { from?: string } | null)?.from;
      if (from && from.startsWith('/')) {
        navigate(from, { replace: true });
        return;
      }
      const firstShop = session.memberships[0];
      if (firstShop) {
        navigate(`/app/${firstShop.shopId}/dashboard`, { replace: true });
      } else {
        navigate('/onboarding/shop', { replace: true });
      }
    } catch (error) {
      setApiError(error instanceof ApiClientError ? error.message : t('genericError'));
    }
  };

  return (
    <Card padded={false} className="mx-auto w-full max-w-md p-6 sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight text-on-surface">{t('signInTitle')}</h1>
      <p className="mt-1 text-sm text-on-surface-variant">{t('signInSubtitle')}</p>

      {apiError && (
        <Alert variant="error" className="mt-4">
          {apiError}
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
        <Input
          label={t('emailLabel')}
          type="email"
          placeholder="rajesh@sharmageneral.in"
          error={errors.email?.message}
          {...register('email')}
        />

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

        <div className="flex items-center justify-between gap-2 text-xs">
          <Checkbox label={t('rememberMe')} {...register('rememberMe')} />
          <Link to="/auth/forgot-password" className="font-medium text-primary hover:underline">
            {t('forgotPassword')}
          </Link>
        </div>

        <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">
          {t('signIn')}
        </Button>
      </form>

      <p className="mt-5 text-center text-xs text-on-surface-variant">
        {t('newToDukaan')}{' '}
        <Link to="/auth/register" className="font-semibold text-primary hover:underline">
          {t('register')}
        </Link>
      </p>
    </Card>
  );
}
