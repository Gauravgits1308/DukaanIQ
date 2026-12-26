import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { ErrorState } from '../../components/feedback/ErrorState';
import { LoadingState } from '../../components/feedback/LoadingState';
import { useAuth } from '../../features/auth/context/authContext';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <LoadingState />
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/auth/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

export function RequireShop({ children }: { children: ReactNode }) {
  const { t } = useTranslation('common');
  const { status, memberships, getMembershipForShop } = useAuth();
  const { shopId } = useParams<{ shopId: string }>();
  const navigate = useNavigate();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <LoadingState />
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/auth/login" replace />;
  }

  // Authenticated user without any shop -> send to onboarding.
  if (memberships.length === 0) {
    return <Navigate to="/onboarding/shop" replace />;
  }

  const membership = getMembershipForShop(shopId);
  if (!membership) {
    const fallbackShopId = memberships[0]?.shopId;
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md">
          <ErrorState
            title={t('accessDeniedTitle')}
            description={t('accessDeniedDescription')}
            onRetry={
              fallbackShopId ? () => navigate(`/app/${fallbackShopId}/dashboard`) : undefined
            }
          />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export function RedirectIfAuthenticated({ children }: { children: ReactNode }) {
  const { status, memberships } = useAuth();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <LoadingState />
      </div>
    );
  }

  if (status === 'authenticated') {
    const firstShop = memberships[0];
    if (firstShop) {
      return <Navigate to={`/app/${firstShop.shopId}/dashboard`} replace />;
    }
    return <Navigate to="/onboarding/shop" replace />;
  }

  return <>{children}</>;
}
