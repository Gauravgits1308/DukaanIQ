import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { ShopSettingsDto } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { useAuth } from '../../auth/context/authContext';
import { useShopSettingsQuery } from '../hooks/useShopSettings';
import { SettingsSubNav } from './SettingsSubNav';

interface SettingsPageShellProps {
  children: (ctx: { shopId: string; settings: ShopSettingsDto; canEdit: boolean }) => ReactNode;
}

export function SettingsPageShell({ children }: SettingsPageShellProps) {
  const { t } = useTranslation('settings');
  const { shopId = '' } = useParams<{ shopId: string }>();
  const { hasPermission } = useAuth();
  const canRead = hasPermission(shopId, 'shop.read');
  const canEdit = hasPermission(shopId, 'shop.update');

  const query = useShopSettingsQuery(shopId);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">{t('title')}</h1>
        <p className="mt-1 text-sm text-on-surface-variant">{t('subtitle')}</p>
      </div>

      <SettingsSubNav />

      {!canRead ? (
        <Alert variant="error" title={t('access.deniedTitle')}>
          {t('access.deniedDescription')}
        </Alert>
      ) : query.isLoading ? (
        <LoadingState variant="skeleton" rows={5} />
      ) : query.isError || !query.data ? (
        <ErrorState
          description={query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div className="space-y-4">
          {!canEdit && (
            <Alert variant="info" title={t('access.readOnlyTitle')}>
              {t('access.readOnlyDescription')}
            </Alert>
          )}
          {children({ shopId, settings: query.data.settings, canEdit })}
        </div>
      )}
    </div>
  );
}
