import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { MembershipStatus, SafeStaffMembershipSummaryDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { FilterBar } from '../../../components/data/FilterBar';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Pagination } from '../../../components/ui/Pagination';
import { useAuth } from '../../auth/context/authContext';
import { formatDateIST } from '../../../lib/format';
import { listShopStaffApi, staffQueryKeys } from '../api/staffApi';
import { InviteStaffModal } from '../components/InviteStaffModal';
import { StaffAccessGuard } from '../components/StaffAccessGuard';
import { StaffSubNav } from '../components/StaffSubNav';
import {
  getInvitableRolesForActor,
  getMembershipStatusVariant,
  getRoleBadgeVariant,
} from '../utils/staffPermissions';

export function StaffDirectoryPage() {
  const { t, i18n } = useTranslation('staff');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const { getMembershipForShop } = useAuth();
  const actorRole = getMembershipForShop(shopId)?.role;
  const canInvite = getInvitableRolesForActor(actorRole).length > 0;
  const base = `/app/${shopId}/staff`;

  const [statusFilter, setStatusFilter] = useState<'ALL' | MembershipStatus>('ALL');
  const [page, setPage] = useState(1);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: staffQueryKeys.members(shopId, {
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      page,
      limit: 20,
    }),
    queryFn: () =>
      listShopStaffApi(shopId, {
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId),
  });

  const columns: DataTableColumn<SafeStaffMembershipSummaryDto>[] = useMemo(
    () => [
      {
        key: 'name',
        header: t('fields.name'),
        render: (row) => (
          <div className="min-w-0">
            <Link
              to={`${base}/${row.membershipId}`}
              className="font-semibold text-on-surface hover:text-primary"
            >
              {row.name}
            </Link>
            <p className="truncate text-xs text-on-surface-variant">{row.email}</p>
          </div>
        ),
      },
      {
        key: 'role',
        header: t('fields.role'),
        render: (row) => (
          <Badge variant={getRoleBadgeVariant(row.role)} dot>
            {t(`roles.${row.role}`)}
          </Badge>
        ),
      },
      {
        key: 'status',
        header: t('fields.status'),
        render: (row) => (
          <Badge variant={getMembershipStatusVariant(row.status)} dot>
            {t(`statuses.${row.status}`)}
          </Badge>
        ),
      },
      {
        key: 'joined',
        header: t('fields.joinedAt'),
        render: (row) => (
          <span className="text-xs tabular-nums text-on-surface-variant">
            {formatDateIST(row.createdAt, locale)}
          </span>
        ),
      },
      {
        key: 'revoked',
        header: t('fields.revokedAt'),
        render: (row) => (
          <span className="text-xs tabular-nums text-on-surface-variant">
            {row.revokedAt ? formatDateIST(row.revokedAt, locale) : '—'}
          </span>
        ),
      },
      {
        key: 'actions',
        header: t('fields.actions'),
        align: 'right',
        render: (row) => (
          <Link to={`${base}/${row.membershipId}`}>
            <Button variant="ghost" size="sm">
              {t('actions.viewDetails')}
            </Button>
          </Link>
        ),
      },
    ],
    [base, locale, t],
  );

  return (
    <StaffAccessGuard>
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('members')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('directory.subtitle')}</p>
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

        <Card className="space-y-4">
          <FilterBar
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val as 'ALL' | MembershipStatus);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: t('filters.allStatuses') },
              { value: 'ACTIVE', label: t('statuses.ACTIVE') },
              { value: 'REVOKED', label: t('statuses.REVOKED') },
            ]}
          />

          {query.isError ? (
            <ErrorState
              description={
                query.error instanceof Error ? query.error.message : t('errors.loadFailed')
              }
              onRetry={() => void query.refetch()}
            />
          ) : (
            <>
              <DataTable
                columns={columns}
                rows={query.data?.items ?? []}
                rowKey={(r) => r.membershipId}
                loading={query.isLoading}
                emptyTitle={t('directory.emptyTitle')}
                emptyDescription={t('directory.emptyDesc')}
              />
              {query.data && (
                <Pagination
                  page={query.data.page}
                  totalPages={query.data.totalPages}
                  onPageChange={setPage}
                />
              )}
            </>
          )}
        </Card>

        <InviteStaffModal
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          shopId={shopId}
          actorRole={actorRole}
          onInvited={() => setToastMsg(t('invitations.createdToast'))}
        />

        {toastMsg && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] lg:bottom-6">
            <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
          </div>
        )}
      </div>
    </StaffAccessGuard>
  );
}
