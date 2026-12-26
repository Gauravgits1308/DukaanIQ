import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordRequestSchema } from '@dukaaniq/contracts';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { z } from 'zod';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { Input } from '../../../components/ui/Input';
import { ApiClientError } from '../../../lib/apiClient';
import { forgotPasswordApi } from '../api/authApi';

type ForgotFormValues = z.input<typeof forgotPasswordRequestSchema>;

export function ForgotPasswordPage() {
  const { t } = useTranslation('auth');
  const [apiError, setApiError] = useState<string | null>(null);
  const [resultMessage, setResultMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotFormValues>({
    resolver: zodResolver(forgotPasswordRequestSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotFormValues) => {
    setApiError(null);
    setResultMessage(null);
    try {
      const res = await forgotPasswordApi({ email: values.email });
      setResultMessage(res.message);
    } catch (error) {
      setApiError(error instanceof ApiClientError ? error.message : t('genericError'));
    }
  };

  return (
    <Card padded={false} className="mx-auto w-full max-w-md p-6 sm:p-8">
      <Link
        to="/auth/login"
        className="mb-4 inline-flex items-center gap-1 text-xs font-medium text-on-surface-variant hover:text-primary"
      >
        <Icon name="arrow_back" size="xs" />
        <span>{t('backToSignIn')}</span>
      </Link>

      <h1 className="text-2xl font-bold tracking-tight text-on-surface">{t('forgotTitle')}</h1>
      <p className="mt-1 text-sm text-on-surface-variant">{t('forgotSubtitle')}</p>

      {apiError && (
        <Alert variant="error" className="mt-4">
          {apiError}
        </Alert>
      )}
      {resultMessage && (
        <Alert variant="warning" className="mt-4">
          {resultMessage}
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
        <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">
          {t('requestResetBtn')}
        </Button>
      </form>

      <p className="mt-4 text-center text-xs text-on-surface-variant">
        <Link to="/auth/reset-password" className="font-medium text-primary hover:underline">
          {t('haveResetToken')}
        </Link>
      </p>
    </Card>
  );
}
