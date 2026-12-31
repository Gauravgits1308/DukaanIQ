import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { ShopSettingsDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatDateTimeIST, formatIndianNumber } from '../../../lib/format';
import { SettingsPageShell } from '../components/SettingsPageShell';

function GeneralContent({
  shopId,
  settings,
  canEdit,
}: {
  shopId: string;
  settings: ShopSettingsDto;
  canEdit: boolean;
}) {
  const { t, i18n } = useTranslation('settings');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const base = `/app/${shopId}/settings`;

  return (
    <div className="space-y-5">
      <Card className="space-y-4">
        <CardHeader>
          <div>
            <CardTitle>{settings.profile.name}</CardTitle>
            <CardDescription>
              {settings.profile.city}, {settings.profile.state} — {settings.profile.pincode}
            </CardDescription>
          </div>
          <Badge variant={canEdit ? 'primary' : 'default'} dot>
            {canEdit ? t('general.ownerEditableBadge') : t('general.readOnlyBadge')}
          </Badge>
        </CardHeader>

        <dl className="grid grid-cols-1 gap-4 border-t border-outline-variant pt-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-on-surface-variant">{t('fields.contactPhone')}</dt>
            <dd className="mt-1 font-mono text-sm text-on-surface">
              +91 {settings.profile.contactPhone}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('fields.contactEmail')}</dt>
            <dd className="mt-1 text-sm text-on-surface">{settings.profile.contactEmail ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('fields.updatedAt')}</dt>
            <dd className="mt-1 font-mono text-sm tabular-nums text-on-surface">
              {formatDateTimeIST(settings.updatedAt, locale)}
            </dd>
          </div>
        </dl>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="space-y-3">
          <CardHeader>
            <div>
              <CardTitle>{t('tabs.profile')}</CardTitle>
              <CardDescription>{t('general.profileCardDesc')}</CardDescription>
            </div>
            <Link to={`${base}/profile`}>
              <Button variant="secondary" size="sm">
                {canEdit ? t('actions.edit') : t('actions.view')}
              </Button>
            </Link>
          </CardHeader>
          <p className="text-xs text-on-surface-variant">
            {t(`shopTypes.${settings.profile.shopType}`)} •{' '}
            {t(`businessCategories.${settings.profile.businessCategory}`)}
          </p>
        </Card>

        <Card className="space-y-3">
          <CardHeader>
            <div>
              <CardTitle>{t('tabs.regional')}</CardTitle>
              <CardDescription>{t('general.regionalCardDesc')}</CardDescription>
            </div>
            <Link to={`${base}/regional`}>
              <Button variant="secondary" size="sm">
                {canEdit ? t('actions.edit') : t('actions.view')}
              </Button>
            </Link>
          </CardHeader>
          <p className="text-xs text-on-surface-variant">
            {settings.regionalSettings.currency} • {settings.regionalSettings.timezone} •{' '}
            {settings.regionalSettings.dateFormat} •{' '}
            {t(`languages.${settings.regionalSettings.defaultLanguage}`)}
          </p>
        </Card>

        <Card className="space-y-3">
          <CardHeader>
            <div>
              <CardTitle>{t('tabs.billing')}</CardTitle>
              <CardDescription>{t('general.billingCardDesc')}</CardDescription>
            </div>
            <Link to={`${base}/billing`}>
              <Button variant="secondary" size="sm">
                {canEdit ? t('actions.edit') : t('actions.view')}
              </Button>
            </Link>
          </CardHeader>
          <p className="text-xs text-on-surface-variant">
            {t(`taxConfigs.${settings.billingPreferences.taxConfig}`)} •{' '}
            {settings.profile.gstin ?? t('billing.noGstin')}
          </p>
        </Card>

        <Card className="space-y-3">
          <CardHeader>
            <div>
              <CardTitle>{t('tabs.inventory')}</CardTitle>
              <CardDescription>{t('general.inventoryCardDesc')}</CardDescription>
            </div>
            <Link to={`${base}/inventory`}>
              <Button variant="secondary" size="sm">
                {canEdit ? t('actions.edit') : t('actions.view')}
              </Button>
            </Link>
          </CardHeader>
          <p className="text-xs text-on-surface-variant">
            {t('inventory.defaultThresholdLabel')}:{' '}
            {formatIndianNumber(
              settings.inventorySettings.defaultLowStockThresholdMilli / 1000,
              locale,
            )}
            {' • '}
            {t('inventory.negativeStockReadOnly')}
          </p>
        </Card>
      </div>

      <Card className="space-y-2">
        <CardTitle>{t('general.systemPoliciesTitle')}</CardTitle>
        <dl className="grid grid-cols-1 gap-3 pt-1 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-on-surface-variant">{t('billing.invoicePrefixesLabel')}</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {settings.constraints.invoicePrefixes.map((prefix) => (
                <Badge key={prefix} variant="outline">
                  {prefix}
                </Badge>
              ))}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-variant">{t('inventory.negativeStockLabel')}</dt>
            <dd className="mt-1">
              <Badge variant="default" dot>
                {t('inventory.negativeStockReadOnly')}
              </Badge>
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}

export function GeneralSettingsPage() {
  return (
    <SettingsPageShell>
      {({ shopId, settings, canEdit }) => (
        <GeneralContent shopId={shopId} settings={settings} canEdit={canEdit} />
      )}
    </SettingsPageShell>
  );
}
