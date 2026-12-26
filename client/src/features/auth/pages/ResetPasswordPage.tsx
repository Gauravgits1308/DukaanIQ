import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { resetPasswordRequestSchema } from '@dukaaniq/contracts';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { z } from 'zod';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { ApiClientError } from '../../../lib/apiClient';
import { resetPasswordApi } from '../api/authApi';

type ResetFormValues = z.input<typeof resetPasswordRequestSchema>;

export function ResetPasswordPage() {
  const { t } = useTranslation('auth');
  const [apiError, setApiError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetFormValues>({
    resolver: zodResolver(resetPasswordRequestSchema),
    defaultValues: { token: '', newPassword: '' },
  });

  const onSubmit = async (values: ResetFormValues) => {
    setApiError(null);
    setSuccessMsg(null);
    try {
      const res = await resetPasswordApi(values);
      setSuccessMsg(res.message);
    } catch (error) {
      setApiError(error instanceof ApiClientError ? error.message : t('genericError'));
    }
  };

  return (
    <Card padded={false} className="mx-auto w-full max-w-md p-6 sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight text-on-surface">{t('resetTitle')}</h1>
      <p className="mt-1 text-sm text-on-surface-variant">{t('resetSubtitle')}</p>

      {apiError && (
        <Alert variant="error" className="mt-4">
          {apiError}
        </Alert>
      )}
      {successMsg && (
        <Alert variant="success" className="mt-4">
          {successMsg}{' '}
          <Link to="/auth/login" className="font-semibold underline">
            {t('signIn')}
          </Link>
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
        <Input
          label={t('resetTokenLabel')}
          monospace
          error={errors.token?.message}
          {...register('token')}
        />
        <Input
          label={t('newPasswordLabel')}
          type="password"
          error={errors.newPassword?.message}
          {...register('newPassword')}
        />
        <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">
          {t('resetPasswordBtn')}
        </Button>
      </form>
    </Card>
  );
}
