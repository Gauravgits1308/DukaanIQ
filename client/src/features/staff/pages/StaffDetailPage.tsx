import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { useAuth } from '../../auth/context/authContext';
import { formatDateTimeIST } from '../../../lib/format';
import { getShopStaffDetailApi, staffQueryKeys } from '../api/staffApi';
import { ChangeStaffRoleModal } from '../components/ChangeStaffRoleModal';
import { MemberOperationalReportCard } from '../components/MemberOperationalReportCard';
import { RevokeStaffAccessModal } from '../components/RevokeStaffAccessModal';
import { StaffAccessGuard } from '../components/StaffAccessGuard';
import { StaffSubNav } from '../components/StaffSubNav';
import {
  canManageStaffRole,
  getInvitableRolesForActor,
  getMembershipStatusVariant,
  getRoleBadgeVariant,
} from '../utils/staffPermissions';

export function StaffDetailPage() {
  const { t, i18n } = useTranslation('staff');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '', membershipId = '' } = useParams<{ shopId: string; membershipId: string }>();
  const { user, getMembershipForShop } = useAuth();
  const actorRole = getMembershipForShop(shopId)?.role;
  const base = `/app/${shopId}/staff`;

  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [revokeModalOpen, setRevokeModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: staffQueryKeys.memberDetail(shopId, membershipId),
    queryFn: () => getShopStaffDetailApi(shopId, membershipId),
    enabled: Boolean(shopId && membershipId),
  });

  const member = query.data?.membership ?? null;
  const isSelf = Boolean(member && user && member.userId === user.id);
  const isOwnerTarget = member?.role === 'SHOP_OWNER';
  const isActive = member?.status === 'ACTIVE';
  const actorCanManageTarget = Boolean(member && canManageStaffRole(actorRole, member.role));
  const hasDestinationRole =
    member !== null &&
    getInvitableRolesForActor(actorRole).some((targetRole) => targetRole !== member.role);

  const canChangeRole =
    isActive && !isSelf && !isOwnerTarget && actorCanManageTarget && hasDestinationRole;
  const canRevoke = isActive && !isSelf && !isOwnerTarget && actorCanManageTarget;

  return (
    <StaffAccessGuard>
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('detail.pageTitle')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('detail.pageSubtitle')}</p>
          </div>
          <Link to={`${base}/members`}>
            <Button variant="secondary" size="sm" leftIcon="arrow_back">
              {t('actions.backToDirectory')}
            </Button>
          </Link>
        </div>

        <StaffSubNav />

        {query.isLoading ? (
          <LoadingState variant="skeleton" rows={4} />
        ) : query.isError || !member ? (
          <ErrorState
            description={
              query.error instanceof Error ? query.error.message : t('errors.loadFailed')
            }
            onRetry={() => void query.refetch()}
          />
        ) : (
          <div className="space-y-5">
            <Card className="space-y-5">
              <CardHeader>
                <div>
                  <CardTitle>{member.name}</CardTitle>
                  <CardDescription>{member.email}</CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant={getRoleBadgeVariant(member.role)} dot>
                    {t(`roles.${member.role}`)}
                  </Badge>
                  <Badge variant={getMembershipStatusVariant(member.status)} dot>
                    {t(`statuses.${member.status}`)}
                  </Badge>
                </div>
              </CardHeader>

              <dl className="grid grid-cols-1 gap-4 border-t border-outline-variant pt-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <dt className="text-on-surface-variant">{t('fields.phone')}</dt>
                  <dd className="mt-1 font-mono text-sm text-on-surface">
                    {member.phone ? `+91 ${member.phone}` : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-on-surface-variant">{t('fields.joinedAt')}</dt>
                  <dd className="mt-1 font-mono text-sm tabular-nums text-on-surface">
                    {formatDateTimeIST(member.createdAt, locale)}
                  </dd>
                </div>
                <div>
                  <dt className="text-on-surface-variant">{t('fields.revokedAt')}</dt>
                  <dd className="mt-1 font-mono text-sm tabular-nums text-on-surface">
                    {member.revokedAt ? formatDateTimeIST(member.revokedAt, locale) : '—'}
                  </dd>
                </div>
              </dl>

              {member.status === 'REVOKED' && (
                <Alert variant="warning">{t('detail.revokedNotice')}</Alert>
              )}
              {isOwnerTarget && member.status === 'ACTIVE' && (
                <Alert variant="info">{t('detail.ownerProtectedNotice')}</Alert>
              )}
              {isSelf && !isOwnerTarget && member.status === 'ACTIVE' && (
                <Alert variant="info">{t('detail.selfProtectedNotice')}</Alert>
              )}

              {(canChangeRole || canRevoke) && (
                <div className="flex flex-wrap gap-2 border-t border-outline-variant pt-4">
                  {canChangeRole && (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon="manage_accounts"
                      onClick={() => setRoleModalOpen(true)}
                    >
                      {t('roleChange.openAction')}
                    </Button>
                  )}
                  {canRevoke && (
                    <Button
                      variant="danger"
                      size="sm"
                      leftIcon="person_remove"
                      onClick={() => setRevokeModalOpen(true)}
                    >
                      {t('revoke.openAction')}
                    </Button>
                  )}
                </div>
              )}
            </Card>

            <MemberOperationalReportCard shopId={shopId} member={member} />

            <Card className="space-y-2">
              <CardHeader>
                <CardTitle>{t('activity')}</CardTitle>
                <Link to={`${base}/activity`}>
                  <Button variant="ghost" size="sm">
                    {t('actions.viewActivityLog')}
                  </Button>
                </Link>
              </CardHeader>
              <p className="text-xs text-on-surface-variant">{t('activityPage.apiGapShort')}</p>
            </Card>

            <ChangeStaffRoleModal
              open={roleModalOpen}
              onClose={() => setRoleModalOpen(false)}
              shopId={shopId}
              actorRole={actorRole}
              member={member}
              onChanged={(nextRole) =>
                setToastMsg(t('roleChange.successToast', { role: t(`roles.${nextRole}`) }))
              }
            />

            <RevokeStaffAccessModal
              open={revokeModalOpen}
              onClose={() => setRevokeModalOpen(false)}
              shopId={shopId}
              member={member}
              onRevoked={() => setToastMsg(t('revoke.successToast'))}
            />
          </div>
        )}

        {toastMsg && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] lg:bottom-6">
            <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
          </div>
        )}
      </div>
    </StaffAccessGuard>
  );
}
