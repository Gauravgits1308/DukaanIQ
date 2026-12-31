import { useEffect, useState } from 'react';
import type { ShopSettingsDto } from '@dukaaniq/contracts';
import { useTranslation } from 'react-i18next';
import { Alert } from '../../../components/feedback/Alert';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { SettingsPageShell } from '../components/SettingsPageShell';
import { useUpdateShopSettingsMutation } from '../hooks/useShopSettings';

function InventoryFormContent({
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
  const [thresholdUnits, setThresholdUnits] = useState(
    String(settings.inventorySettings.defaultLowStockThresholdMilli / 1000),
  );
  const [expiryTrackingEnabled, setExpiryTrackingEnabled] = useState(
    settings.inventorySettings.expiryTrackingEnabled,
  );
  const [expiryHintLeadDays, setExpiryHintLeadDays] = useState(
    String(settings.inventorySettings.expiryHintLeadDays),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    setThresholdUnits(String(settings.inventorySettings.defaultLowStockThresholdMilli / 1000));
    setExpiryTrackingEnabled(settings.inventorySettings.expiryTrackingEnabled);
    setExpiryHintLeadDays(String(settings.inventorySettings.expiryHintLeadDays));
  }, [settings]);

  const parsedThresholdMilli = Math.round(Number(thresholdUnits) * 1000);
  const parsedLeadDays = Number(expiryHintLeadDays);
  const isDirty =
    parsedThresholdMilli !== settings.inventorySettings.defaultLowStockThresholdMilli ||
    expiryTrackingEnabled !== settings.inventorySettings.expiryTrackingEnabled ||
    parsedLeadDays !== settings.inventorySettings.expiryHintLeadDays;

  const handleSave = async () => {
    if (!canEdit || mutation.isPending) return;
    setValidationError(null);
    if (
      !Number.isFinite(Number(thresholdUnits)) ||
      parsedThresholdMilli < 0 ||
      parsedThresholdMilli > 1_000_000_000
    ) {
      setValidationError(t('inventory.invalidThreshold'));
      return;
    }
    if (!Number.isInteger(parsedLeadDays) || parsedLeadDays < 1 || parsedLeadDays > 365) {
      setValidationError(t('inventory.invalidLeadDays'));
      return;
    }

    try {
      const res = await mutation.mutateAsync({
        inventorySettings: {
          defaultLowStockThresholdMilli: parsedThresholdMilli,
          expiryTrackingEnabled,
          expiryHintLeadDays: parsedLeadDays,
        },
      });
      setToastMsg(res.changed ? t('messages.saved') : t('messages.noChanges'));
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : t('errors.saveFailed'));
    }
  };

  return (
    <Card className="space-y-5">
      <CardHeader>
        <div>
          <CardTitle>{t('tabs.inventory')}</CardTitle>
          <CardDescription>{t('inventory.description')}</CardDescription>
        </div>
      </CardHeader>

      {/* Informational-only policy: NO toggle is ever rendered for negative stock. */}
      <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-on-surface">
              {t('inventory.negativeStockLabel')}
            </p>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              {t('inventory.negativeStockHint')}
            </p>
          </div>
          <Badge variant="default" dot>
            {t('inventory.negativeStockReadOnly')}
          </Badge>
        </div>
      </div>

      {validationError && <Alert variant="error">{validationError}</Alert>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label={t('inventory.defaultThresholdLabel')}
          hint={t('inventory.defaultThresholdHint')}
          type="number"
          step="0.001"
          min="0"
          disabled={!canEdit}
          value={thresholdUnits}
          onChange={(e) => setThresholdUnits(e.target.value)}
        />
        <Input
          label={t('inventory.expiryLeadDaysLabel')}
          hint={t('inventory.expiryLeadDaysHint')}
          type="number"
          step="1"
          min="1"
          max="365"
          disabled={!canEdit}
          value={expiryHintLeadDays}
          onChange={(e) => setExpiryHintLeadDays(e.target.value)}
        />
      </div>

      <Checkbox
        label={t('inventory.expiryTrackingLabel')}
        disabled={!canEdit}
        checked={expiryTrackingEnabled}
        onChange={(e) => setExpiryTrackingEnabled(e.target.checked)}
      />

      <Alert variant="info">{t('inventory.defaultsVsExistingNote')}</Alert>

      {canEdit && (
        <div className="flex justify-end gap-2 border-t border-outline-variant pt-4">
          <Button
            variant="secondary"
            size="sm"
            disabled={!isDirty || mutation.isPending}
            onClick={() => {
              setThresholdUnits(
                String(settings.inventorySettings.defaultLowStockThresholdMilli / 1000),
              );
              setExpiryTrackingEnabled(settings.inventorySettings.expiryTrackingEnabled);
              setExpiryHintLeadDays(String(settings.inventorySettings.expiryHintLeadDays));
              setValidationError(null);
            }}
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

export function InventorySettingsPage() {
  return (
    <SettingsPageShell>
      {({ shopId, settings, canEdit }) => (
        <InventoryFormContent shopId={shopId} settings={settings} canEdit={canEdit} />
      )}
    </SettingsPageShell>
  );
}
