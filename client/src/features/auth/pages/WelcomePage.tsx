import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { WelcomeHeroIllustration } from '../components/WelcomeHeroIllustration';

export function WelcomePage() {
  const { t } = useTranslation(['auth', 'pos', 'inventory', 'analytics']);

  const features = [
    { icon: 'point_of_sale', title: t('pos:title'), desc: t('auth:welcomeFeaturePos') },
    { icon: 'inventory_2', title: t('inventory:title'), desc: t('auth:welcomeFeatureStock') },
    { icon: 'auto_awesome', title: t('analytics:title'), desc: t('auth:welcomeFeatureAi') },
  ];

  return (
    <div className="mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-8">
      <div className="flex flex-col gap-4 lg:col-span-7">
        <Badge variant="accent" className="self-start">
          <Icon name="auto_awesome" size="xs" />
          <span>{t('auth:welcomeBadge')}</span>
        </Badge>

        <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance text-on-surface sm:text-4xl">
          {t('auth:subtitle')}
        </h1>

        <p className="max-w-prose text-sm leading-relaxed text-pretty text-on-surface-variant">
          {t('auth:description')}
        </p>

        <WelcomeHeroIllustration />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {features.map((f) => (
            <Card key={f.title} padded={false} className="space-y-1.5 p-3.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] bg-primary-container text-primary">
                <Icon name={f.icon} size="sm" />
              </span>
              <h2 className="text-sm font-semibold text-on-surface">{f.title}</h2>
              <p className="text-xs leading-snug text-on-surface-variant">{f.desc}</p>
            </Card>
          ))}
        </div>
      </div>

      <Card
        padded={false}
        className="space-y-5 p-6 shadow-[var(--shadow-card)] sm:p-7 lg:col-span-5"
      >
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold text-on-surface">{t('auth:welcomeCardTitle')}</h2>
          <p className="text-xs leading-relaxed text-on-surface-variant">
            {t('auth:welcomeCardSubtitle')}
          </p>
        </div>
        <div className="space-y-2.5">
          <Link to="/auth/register" className="block">
            <Button variant="primary" size="lg" leftIcon="person_add" className="w-full">
              {t('auth:register')}
            </Button>
          </Link>
          <Link to="/auth/login" className="block">
            <Button variant="secondary" size="lg" leftIcon="login" className="w-full">
              {t('auth:signInExisting')}
            </Button>
          </Link>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-outline-variant/70 pt-3 text-[11px] text-on-surface-variant">
          <span>EN / हिंदी</span>
          <span className="font-mono">₹ INR • IST</span>
        </div>
      </Card>
    </div>
  );
}
