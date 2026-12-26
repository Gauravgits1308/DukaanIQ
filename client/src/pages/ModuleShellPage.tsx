import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { Alert } from '../components/feedback/Alert';
import { EmptyState } from '../components/feedback/EmptyState';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';

export interface ModuleShellPageProps {
  titleKey: string;
  icon?: string;
  restrictedWarningKey?: string;
}

export function ModuleShellPage({
  titleKey,
  icon = 'layers',
  restrictedWarningKey,
}: ModuleShellPageProps) {
  const { t } = useTranslation();
  const { pathname } = useLocation();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">{t(titleKey)}</h1>
          <p className="mt-1 font-mono text-xs text-on-surface-variant">{pathname}</p>
        </div>
        <Badge variant="outline">{t('common:foundationBadge')}</Badge>
      </div>

      {restrictedWarningKey && (
        <Alert variant="warning" title={t('admin:badge')}>
          {t(restrictedWarningKey)}
        </Alert>
      )}

      <Card>
        <EmptyState icon={icon} title={t(titleKey)} description={t('common:placeholderNotice')} />
      </Card>
    </div>
  );
}
