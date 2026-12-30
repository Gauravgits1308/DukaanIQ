import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { Permission } from '@dukaaniq/contracts';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { useAuth } from '../../auth/context/authContext';

export function CustomersAccessGuard({
  permission = 'customers.read',
  children,
}: {
  permission?: Permission;
  children: ReactNode;
}) {
  const { t } = useTranslation('customers');
  const { shopId } = useParams<{ shopId: string }>();
  const { hasPermission } = useAuth();

  if (!hasPermission(shopId, permission)) {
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
