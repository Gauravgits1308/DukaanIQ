import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { useAuth } from '../../auth/context/authContext';
import { useOnboarding } from '../context/onboardingContext';

export function OnboardingCompletePage() {
  const { t } = useTranslation('auth');
  const { user, memberships } = useAuth();
  const { createdResult, clearDraft } = useOnboarding();

  const activeShop = createdResult?.shop ?? memberships[0]?.shop;

  if (!activeShop) {
    return <Navigate to="/onboarding/shop" replace />;
  }

  return (
    <Card padded={false} className="mx-auto w-full max-w-xl p-6 text-center sm:p-8">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success-container text-on-success-container">
        <Icon name="check_circle" size="xl" />
      </div>

      <Badge variant="success" className="mt-4">
        {t('setupCompleteBadge')}
      </Badge>

      <h1 className="mt-3 text-2xl font-bold tracking-tight text-on-surface">
        {t('onboardingCompleteTitle')}
      </h1>
      <p className="mt-1 text-sm text-on-surface-variant">{t('onboardingCompleteSubtitle')}</p>

      <div className="mt-6 rounded-[var(--radius-lg)] border border-outline-variant bg-surface-container-low p-4 text-left text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-on-surface text-sm">
            <Icon name="storefront" size="sm" className="text-primary" />
            <span>{activeShop.name}</span>
          </div>
          <Badge variant="success">{activeShop.status}</Badge>
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-on-surface-variant">{t('ownerNameLabel')}</dt>
            <dd className="font-medium text-on-surface">{user?.name ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('cityLabel')}</dt>
            <dd className="font-medium text-on-surface">
              {activeShop.city}, {activeShop.state} — {activeShop.pincode}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('billingPreferenceLabel')}</dt>
            <dd className="font-medium text-on-surface">{activeShop.billingPreference}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('taxConfigLabel')}</dt>
            <dd className="font-medium text-on-surface">
              {activeShop.taxConfig} • {activeShop.openingHours}
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
        <Link to={`/app/${activeShop.id}/dashboard`} className="flex-1">
          <Button variant="primary" size="lg" leftIcon="dashboard" className="w-full">
            {t('goToDashboard')}
          </Button>
        </Link>
        <Link to="/onboarding/shop" className="flex-1" onClick={() => clearDraft()}>
          <Button variant="secondary" size="lg" leftIcon="add_business" className="w-full">
            {t('addAnotherShop')}
          </Button>
        </Link>
      </div>
    </Card>
  );
}
