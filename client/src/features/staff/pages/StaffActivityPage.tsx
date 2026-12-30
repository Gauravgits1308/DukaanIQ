import { useTranslation } from 'react-i18next';
import { AUDIT_ACTIONS } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { StaffAccessGuard } from '../components/StaffAccessGuard';
import { StaffSubNav } from '../components/StaffSubNav';

/**
 * Honest backend-gap screen per Phase 21D Section 10:
 * Phase 21B/21C persist immutable AuditLog entries server-side on every lifecycle mutation,
 * but no read-only GET AuditLog list API endpoint is exposed in Phase 21C yet.
 */
export function StaffActivityPage() {
  const { t } = useTranslation('staff');

  return (
    <StaffAccessGuard>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">{t('activity')}</h1>
          <p className="mt-1 text-sm text-on-surface-variant">{t('activityPage.subtitle')}</p>
        </div>

        <StaffSubNav />

        <Alert variant="info" title={t('activityPage.apiGapTitle')}>
          {t('activityPage.apiGapDescription')}
        </Alert>

        <Card className="space-y-4">
          <CardHeader>
            <div>
              <CardTitle>{t('activityPage.trackedEventsTitle')}</CardTitle>
              <CardDescription>{t('activityPage.trackedEventsSubtitle')}</CardDescription>
            </div>
          </CardHeader>

          <ul className="divide-y divide-outline-variant">
            {AUDIT_ACTIONS.map((action) => (
              <li key={action} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="text-sm font-medium text-on-surface">
                  {t(`auditActions.${action}`)}
                </span>
                <Badge variant="outline">{t('activityPage.recordedBadge')}</Badge>
              </li>
            ))}
          </ul>
        </Card>

        <EmptyState
          icon="history"
          title={t('activityPage.emptyTitle')}
          description={t('activityPage.emptyDescription')}
        />
      </div>
    </StaffAccessGuard>
  );
}
