import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Alert } from '../../../components/feedback/Alert';
import { OnboardingStepper } from '../../../components/layout/OnboardingStepper';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { useAuth } from '../context/authContext';

export function VerifyPage() {
  const { t } = useTranslation('auth');
  const { user, verificationDeliveryConfigured } = useAuth();

  return (
    <Card padded={false} className="mx-auto w-full max-w-lg p-6 sm:p-8">
      <OnboardingStepper
        currentStep={2}
        steps={[
          { id: 1, label: t('step1Account') },
          { id: 2, label: t('step2Verify') },
          { id: 3, label: t('step3Shop') },
          { id: 4, label: t('step4Setup') },
        ]}
      />

      <h1 className="text-2xl font-bold tracking-tight text-on-surface">{t('verifyTitle')}</h1>
      <p className="mt-1 text-sm text-on-surface-variant">
        {user ? `${user.email}${user.phone ? ` • +91 ${user.phone}` : ''}` : t('verifySubtitle')}
      </p>

      <Alert
        variant={verificationDeliveryConfigured ? 'info' : 'warning'}
        title={t('verifyDevNoticeTitle')}
        className="mt-5"
      >
        {t('verifyDevNoticeBody')}
      </Alert>

      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
        <Link to="/onboarding/shop" className="flex-1">
          <Button variant="primary" size="lg" rightIcon="arrow_forward" className="w-full">
            {t('continueToShopSetup')}
          </Button>
        </Link>
      </div>
    </Card>
  );
}
