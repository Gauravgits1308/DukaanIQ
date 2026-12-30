import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { useAuth } from '../../auth/context/authContext';

export function StaffAccessGuard({ children }: { children: ReactNode }) {
  const { t } = useTranslation('staff');
  const { shopId } = useParams<{ shopId: string }>();
  const { hasPermission } = useAuth();

  if (!hasPermission(shopId, 'staff.read')) {
    return (
      <div className="py-10">
        <EmptyState
          icon="lock"
          title={t('access.deniedTitle')}
          description={t('access.deniedDescription')}
        />
      </div>
    );
  }

  return <>{children}</>;
}
