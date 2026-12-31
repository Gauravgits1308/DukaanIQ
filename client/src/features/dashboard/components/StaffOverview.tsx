import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DashboardStaffOverviewDto } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Locale } from '../../../config/env';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';

export interface StaffOverviewProps {
  shopId: string;
  staff: DashboardStaffOverviewDto;
}

export function StaffOverview({ shopId, staff }: StaffOverviewProps) {
  const { t, i18n } = useTranslation('dashboard');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <Card className="flex h-full flex-col gap-3">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>{t('bi.staff.title')}</CardTitle>
          <CardDescription>{t('bi.staff.subtitle')}</CardDescription>
        </div>
        <Link
          to={`/app/${shopId}/staff`}
          className="text-xs font-medium text-primary hover:underline"
        >
          {t('bi.staff.viewTeam')}
        </Link>
      </CardHeader>

      {staff.hasUnattributedActivity && (
        <Alert variant="warning">{t('bi.staff.unattributedWarning')}</Alert>
      )}

      {staff.topActorsPreview.length === 0 ? (
        <p className="text-xs text-on-surface-variant">{t('bi.staff.empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-outline-variant text-on-surface-variant">
              <tr>
                <th className="py-2 pr-3 font-medium">{t('bi.staff.colMember')}</th>
                <th className="py-2 pr-3 text-right font-medium">{t('bi.staff.colBills')}</th>
                <th className="py-2 pr-3 text-right font-medium">{t('bi.staff.colGross')}</th>
                <th className="py-2 pr-3 text-right font-medium">{t('bi.staff.colCollected')}</th>
                <th className="py-2 text-right font-medium">{t('bi.staff.colCredit')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {staff.topActorsPreview.map((actor) => (
                <tr key={actor.userId ?? `unattributed-${actor.displayName}`}>
                  <td className="py-2 pr-3">
                    <span className="font-medium text-on-surface">{actor.displayName}</span>
                    {actor.role && (
                      <Badge variant="default" className="ml-2">
                        {actor.role}
                      </Badge>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {formatIndianNumber(actor.completedSalesCount, locale)}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono tabular-nums">
                    {formatInrFromPaise(actor.grossSalesMinor, locale)}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono tabular-nums text-success">
                    {formatInrFromPaise(actor.collectedMinor, locale)}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-warning">
                    {formatInrFromPaise(actor.creditMinor, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
