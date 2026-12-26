import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Alert } from '../components/feedback/Alert';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export interface AuthLandingPageProps {
  headingKey: string;
}

export function AuthLandingPage({ headingKey }: AuthLandingPageProps) {
  const { t } = useTranslation();

  return (
    <Card className="space-y-5 p-6 sm:p-8">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-on-surface">{t(headingKey)}</h1>
        <p className="text-sm font-medium text-primary">{t('auth:subtitle')}</p>
        <p className="text-xs leading-relaxed text-on-surface-variant">{t('auth:description')}</p>
      </div>

      <Alert variant="info">{t('auth:routeHint')}</Alert>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Link to="/app/demo/dashboard">
          <Button variant="primary" leftIcon="storefront" className="w-full">
            {t('common:navigation.ownerPreview')}
          </Button>
        </Link>
        <Link to="/staff/demo/dashboard">
          <Button variant="secondary" leftIcon="badge" className="w-full">
            {t('common:navigation.staffPreview')}
          </Button>
        </Link>
        <Link to="/auth/login">
          <Button variant="ghost" leftIcon="login" className="w-full">
            {t('auth:signIn')}
          </Button>
        </Link>
        <Link to="/auth/register">
          <Button variant="ghost" leftIcon="person_add" className="w-full">
            {t('auth:register')}
          </Button>
        </Link>
      </div>
    </Card>
  );
}
