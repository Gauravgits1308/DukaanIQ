import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import { StatCard } from '../../../components/data/StatCard';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { useAuth } from '../../auth/context/authContext';
import { formatDateIST } from '../../../lib/format';
import { listShopInvitationsApi, listShopStaffApi, staffQueryKeys } from '../api/staffApi';
import { InviteStaffModal } from '../components/InviteStaffModal';
import { CashierAccountabilitySection } from '../components/CashierAccountabilitySection';
import { StaffAccessGuard } from '../components/StaffAccessGuard';
import { StaffSubNav } from '../components/StaffSubNav';
import {
  getInvitableRolesForActor,
  getInvitationStatusVariant,
  getRoleBadgeVariant,
} from '../utils/staffPermissions';

export function TeamOverviewPage() {
  const { t, i18n } = useTranslation('staff');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const { getMembershipForShop } = useAuth();
  const actorRole = getMembershipForShop(shopId)?.role;
  const canInvite = getInvitableRolesForActor(actorRole).length > 0;
  const base = `/app/${shopId}/staff`;

  const [inviteOpen, setInviteOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const activeQuery = useQuery({
    queryKey: staffQueryKeys.members(shopId, { status: 'ACTIVE', page: 1, limit: 100 }),
    queryFn: () => listShopStaffApi(shopId, { status: 'ACTIVE', page: 1, limit: 100 }),
    enabled: Boolean(shopId),
  });

  const revokedQuery = useQuery({
    queryKey: staffQueryKeys.members(shopId, { status: 'REVOKED', page: 1, limit: 1 }),
    queryFn: () => listShopStaffApi(shopId, { status: 'REVOKED', page: 1, limit: 1 }),
    enabled: Boolean(shopId),
  });

  const pendingInvQuery = useQuery({
    queryKey: staffQueryKeys.invitations(shopId, { status: 'PENDING', page: 1, limit: 5 }),
    queryFn: () => listShopInvitationsApi(shopId, { status: 'PENDING', page: 1, limit: 5 }),
    enabled: Boolean(shopId),
  });

  const activeTotal = activeQuery.data?.total;
  const activeItems = activeQuery.data?.items ?? [];
  // Only compute role counts when the entire active set was returned in page 1 (never fabricate from partial data).
  const hasFullActiveSet = activeQuery.data !== undefined && activeQuery.data.totalPages === 1;
  const managerCount = hasFullActiveSet
    ? activeItems.filter((m) => m.role === 'MANAGER').length
    : null;
  const cashierCount = hasFullActiveSet
    ? activeItems.filter((m) => m.role === 'CASHIER').length
    : null;
  const recentlyJoined = [...activeItems]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  const anyError = activeQuery.isError || pendingInvQuery.isError || revokedQuery.isError;

  return (
    <StaffAccessGuard>
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">{t('title')}</h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('overviewSubtitle')}</p>
          </div>
          {canInvite && (
            <Button
              variant="primary"
              size="sm"
              leftIcon="person_add"
              onClick={() => setInviteOpen(true)}
            >
              {t('invite')}
            </Button>
          )}
        </div>

        <StaffSubNav />

        {anyError && (
          <ErrorState
            description={t('errors.loadFailed')}
            onRetry={() => {
              void activeQuery.refetch();
              void revokedQuery.refetch();
              void pendingInvQuery.refetch();
            }}
          />
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label={t('metrics.activeStaff')}
            value={activeTotal !== undefined ? String(activeTotal) : '—'}
            icon="groups"
            loading={activeQuery.isLoading}
            delta={
              revokedQuery.data !== undefined
                ? t('metrics.revokedCount', { count: revokedQuery.data.total })
                : undefined
            }
          />
          <StatCard
            label={t('metrics.managers')}
            value={managerCount !== null ? String(managerCount) : '—'}
            icon="supervisor_account"
            loading={activeQuery.isLoading}
            delta={!hasFullActiveSet && activeQuery.data ? t('metrics.partialSetNote') : undefined}
          />
          <StatCard
            label={t('metrics.cashiers')}
            value={cashierCount !== null ? String(cashierCount) : '—'}
            icon="point_of_sale"
            loading={activeQuery.isLoading}
            delta={!hasFullActiveSet && activeQuery.data ? t('metrics.partialSetNote') : undefined}
          />
          <StatCard
            label={t('metrics.pendingInvitations')}
            value={pendingInvQuery.data !== undefined ? String(pendingInvQuery.data.total) : '—'}
            icon="mail"
            loading={pendingInvQuery.isLoading}
          />
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card className="space-y-4">
            <CardHeader>
              <div>
                <CardTitle>{t('overviewCards.recentMembersTitle')}</CardTitle>
                <CardDescription>{t('overviewCards.recentMembersSubtitle')}</CardDescription>
              </div>
              <Link to={`${base}/members`}>
                <Button variant="ghost" size="sm">
                  {t('actions.viewAll')}
                </Button>
              </Link>
            </CardHeader>

            {activeQuery.isLoading ? (
              <LoadingState variant="skeleton" rows={3} />
            ) : recentlyJoined.length === 0 ? (
              <EmptyState icon="groups" title={t('directory.emptyTitle')} />
            ) : (
              <ul className="divide-y divide-outline-variant">
                {recentlyJoined.map((member) => (
                  <li
                    key={member.membershipId}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`${base}/${member.membershipId}`}
                        className="block truncate text-sm font-medium text-on-surface hover:text-primary"
                      >
                        {member.name}
                      </Link>
                      <p className="truncate text-xs text-on-surface-variant">
                        {member.email} • {formatDateIST(member.createdAt, locale)}
                      </p>
                    </div>
                    <Badge variant={getRoleBadgeVariant(member.role)} dot>
                      {t(`roles.${member.role}`)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="space-y-4">
            <CardHeader>
              <div>
                <CardTitle>{t('overviewCards.pendingInvitesTitle')}</CardTitle>
                <CardDescription>{t('overviewCards.pendingInvitesSubtitle')}</CardDescription>
              </div>
              <Link to={`${base}/invitations`}>
                <Button variant="ghost" size="sm">
                  {t('actions.manageInvitations')}
                </Button>
              </Link>
            </CardHeader>

            {pendingInvQuery.isLoading ? (
              <LoadingState variant="skeleton" rows={3} />
            ) : (pendingInvQuery.data?.items ?? []).length === 0 ? (
              <EmptyState
                icon="mark_email_read"
                title={t('invitations.emptyPendingTitle')}
                description={t('invitations.emptyPendingDesc')}
              />
            ) : (
              <ul className="divide-y divide-outline-variant">
                {(pendingInvQuery.data?.items ?? []).map((inv) => (
                  <li key={inv.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-on-surface">{inv.email}</p>
                      <p className="text-xs text-on-surface-variant tabular-nums">
                        {t(`roles.${inv.role}`)} • {t('fields.expiresAt')}:{' '}
                        {formatDateIST(inv.expiresAt, locale)}
                      </p>
                    </div>
                    <Badge variant={getInvitationStatusVariant(inv.status)} dot>
                      {t(`invitationStatuses.${inv.status}`)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <InviteStaffModal
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          shopId={shopId}
          actorRole={actorRole}
          onInvited={() => setToastMsg(t('invitations.createdToast'))}
        />

        <CashierAccountabilitySection shopId={shopId} />

        {toastMsg && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] lg:bottom-6">
            <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
          </div>
        )}
      </div>
    </StaffAccessGuard>
  );
}
