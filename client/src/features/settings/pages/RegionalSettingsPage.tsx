import { useEffect, useState } from 'react';
import type { ShopLanguage, ShopSettingsDto } from '@dukaaniq/contracts';
import { useTranslation } from 'react-i18next';
import { Alert } from '../../../components/feedback/Alert';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Select } from '../../../components/ui/Select';
import { SettingsPageShell } from '../components/SettingsPageShell';
import { useUpdateShopSettingsMutation } from '../hooks/useShopSettings';

function RegionalFormContent({
  shopId,
  settings,
  canEdit,
}: {
  shopId: string;
  settings: ShopSettingsDto;
  canEdit: boolean;
}) {
  const { t } = useTranslation('settings');
  const mutation = useUpdateShopSettingsMutation(shopId);
  const [defaultLanguage, setDefaultLanguage] = useState<ShopLanguage>(
    settings.regionalSettings.defaultLanguage,
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    setDefaultLanguage(settings.regionalSettings.defaultLanguage);
  }, [settings.regionalSettings.defaultLanguage]);

  const isDirty = defaultLanguage !== settings.regionalSettings.defaultLanguage;

  const handleSave = async () => {
    if (!canEdit || mutation.isPending) return;
    setApiError(null);
    try {
      const res = await mutation.mutateAsync({
        regionalSettings: { defaultLanguage },
      });
      setToastMsg(res.changed ? t('messages.saved') : t('messages.noChanges'));
    } catch (err) {
      setApiError(err instanceof Error ? err.message : t('errors.saveFailed'));
    }
  };

  return (
    <Card className="space-y-5">
      <CardHeader>
        <div>
          <CardTitle>{t('tabs.regional')}</CardTitle>
          <CardDescription>{t('regional.description')}</CardDescription>
        </div>
      </CardHeader>

      <Alert variant="info">{t('regional.historicalNote')}</Alert>
      {apiError && <Alert variant="error">{apiError}</Alert>}

      <dl className="grid grid-cols-1 gap-4 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-on-surface-variant">{t('regional.currencyLabel')}</dt>
          <dd className="mt-1 flex items-center gap-2 font-medium text-on-surface">
            <span>{settings.regionalSettings.currency}</span>
            <Badge variant="outline">{t('general.fixedBadge')}</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-on-surface-variant">{t('regional.timezoneLabel')}</dt>
          <dd className="mt-1 flex items-center gap-2 font-medium text-on-surface">
            <span>{settings.regionalSettings.timezone}</span>
            <Badge variant="outline">{t('general.fixedBadge')}</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-on-surface-variant">{t('regional.dateFormatLabel')}</dt>
          <dd className="mt-1 flex items-center gap-2 font-medium text-on-surface">
            <span className="font-mono">{settings.regionalSettings.dateFormat}</span>
            <Badge variant="outline">{t('general.fixedBadge')}</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-on-surface-variant">{t('regional.numberFormatLabel')}</dt>
          <dd className="mt-1 flex items-center gap-2 font-medium text-on-surface">
            <span className="font-mono">{settings.regionalSettings.numberFormat}</span>
            <Badge variant="outline">{t('general.fixedBadge')}</Badge>
          </dd>
        </div>
      </dl>

      <div className="max-w-sm">
        <Select
          label={t('regional.defaultLanguageLabel')}
          hint={t('regional.defaultLanguageHint')}
          disabled={!canEdit}
          value={defaultLanguage}
          options={[
            { value: 'en', label: t('languages.en') },
            { value: 'hi', label: t('languages.hi') },
          ]}
          onChange={(e) => setDefaultLanguage(e.target.value as ShopLanguage)}
        />
      </div>

      {canEdit && (
        <div className="flex justify-end gap-2 border-t border-outline-variant pt-4">
          <Button
            variant="secondary"
            size="sm"
            disabled={!isDirty || mutation.isPending}
            onClick={() => setDefaultLanguage(settings.regionalSettings.defaultLanguage)}
          >
            {t('actions.reset')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={mutation.isPending}
            disabled={!isDirty}
            onClick={() => void handleSave()}
          >
            {t('actions.saveChanges')}
          </Button>
        </div>
      )}

      {toastMsg && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] lg:bottom-6">
          <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
        </div>
      )}
    </Card>
  );
}

export function RegionalSettingsPage() {
  return (
    <SettingsPageShell>
      {({ shopId, settings, canEdit }) => (
        <RegionalFormContent shopId={shopId} settings={settings} canEdit={canEdit} />
      )}
    </SettingsPageShell>
  );
}
