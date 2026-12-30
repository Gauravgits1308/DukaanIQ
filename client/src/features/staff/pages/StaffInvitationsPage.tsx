import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { SafeStaffInvitationSummaryDto, StaffInvitationStatus } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { FilterBar } from '../../../components/data/FilterBar';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Modal } from '../../../components/ui/Modal';
import { Pagination } from '../../../components/ui/Pagination';
import { useAuth } from '../../auth/context/authContext';
import { ApiClientError } from '../../../lib/apiClient';
import { formatDateTimeIST } from '../../../lib/format';
import { listShopInvitationsApi, revokeStaffInvitationApi, staffQueryKeys } from '../api/staffApi';
import { InviteStaffModal } from '../components/InviteStaffModal';
import { StaffAccessGuard } from '../components/StaffAccessGuard';
import { StaffSubNav } from '../components/StaffSubNav';
import {
  canManageStaffRole,
  getInvitableRolesForActor,
  getInvitationStatusVariant,
  getRoleBadgeVariant,
} from '../utils/staffPermissions';

export function StaffInvitationsPage() {
  const { t, i18n } = useTranslation('staff');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const queryClient = useQueryClient();
  const { getMembershipForShop } = useAuth();
  const actorRole = getMembershipForShop(shopId)?.role;
  const canInvite = getInvitableRolesForActor(actorRole).length > 0;

  const [statusFilter, setStatusFilter] = useState<'ALL' | StaffInvitationStatus>('ALL');
  const [page, setPage] = useState(1);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<SafeStaffInvitationSummaryDto | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const query = useQuery({
    queryKey: staffQueryKeys.invitations(shopId, {
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      page,
      limit: 20,
    }),
    queryFn: () =>
      listShopInvitationsApi(shopId, {
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId),
  });

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) => revokeStaffInvitationApi(shopId, invitationId),
    onSuccess: () => {
      setRevokeTarget(null);
      setRevokeError(null);
      setToastMsg(t('invitations.revokedToast'));
      void queryClient.invalidateQueries({ queryKey: staffQueryKeys.all(shopId) });
    },
    onError: (err) => {
      setRevokeError(err instanceof ApiClientError ? err.message : t('errors.actionFailed'));
      void queryClient.invalidateQueries({ queryKey: staffQueryKeys.all(shopId) });
    },
  });

  const columns: DataTableColumn<SafeStaffInvitationSummaryDto>[] = useMemo(
    () => [
      {
        key: 'email',
        header: t('fields.email'),
        render: (row) => <span className="font-medium text-on-surface">{row.email}</span>,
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
          <Badge variant={getInvitationStatusVariant(row.status)} dot>
            {t(`invitationStatuses.${row.status}`)}
          </Badge>
        ),
      },
      {
        key: 'createdAt',
        header: t('fields.createdAt'),
        render: (row) => (
          <span className="text-xs tabular-nums text-on-surface-variant">
            {formatDateTimeIST(row.createdAt, locale)}
          </span>
        ),
      },
      {
        key: 'expiresAt',
        header: t('fields.expiresAt'),
        render: (row) => (
          <span className="text-xs tabular-nums text-on-surface-variant">
            {formatDateTimeIST(row.expiresAt, locale)}
          </span>
        ),
      },
      {
        key: 'actions',
        header: t('fields.actions'),
        align: 'right',
        render: (row) => {
          const canRevoke = row.status === 'PENDING' && canManageStaffRole(actorRole, row.role);
          if (!canRevoke) {
            return <span className="text-xs text-on-surface-variant">—</span>;
          }
          return (
            <Button
              variant="ghost"
              size="sm"
              className="text-error hover:bg-error-container/40"
              onClick={() => {
                setRevokeError(null);
                setRevokeTarget(row);
              }}
            >
              {t('invitations.revokeAction')}
            </Button>
          );
        },
      },
    ],
    [actorRole, locale, t],
  );

  return (
    <StaffAccessGuard>
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('invitations.pageTitle')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('invitations.pageSubtitle')}</p>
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

        <Alert variant="info">{t('invitations.noLinkRetrievalNote')}</Alert>

        <Card className="space-y-4">
          <FilterBar
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val as 'ALL' | StaffInvitationStatus);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: t('filters.allStatuses') },
              { value: 'PENDING', label: t('invitationStatuses.PENDING') },
              { value: 'ACCEPTED', label: t('invitationStatuses.ACCEPTED') },
              { value: 'REVOKED', label: t('invitationStatuses.REVOKED') },
              { value: 'EXPIRED', label: t('invitationStatuses.EXPIRED') },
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
                rowKey={(r) => r.id}
                loading={query.isLoading}
                emptyTitle={t('invitations.emptyTitle')}
                emptyDescription={t('invitations.emptyDesc')}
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

        <Modal
          open={revokeTarget !== null}
          onClose={() => setRevokeTarget(null)}
          title={t('invitations.revokeTitle')}
          description={t('invitations.revokeDescription', {
            email: revokeTarget?.email ?? '',
            role: revokeTarget ? t(`roles.${revokeTarget.role}`) : '',
          })}
          size="sm"
          footer={
            <>
              <Button variant="secondary" size="sm" onClick={() => setRevokeTarget(null)}>
                {t('actions.cancel')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={revokeMutation.isPending}
                onClick={() => {
                  if (revokeTarget) {
                    revokeMutation.mutate(revokeTarget.id);
                  }
                }}
              >
                {t('invitations.confirmRevoke')}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            {revokeError && <Alert variant="error">{revokeError}</Alert>}
            <p className="text-xs text-on-surface-variant">{t('invitations.revokeImpact')}</p>
          </div>
        </Modal>

        {toastMsg && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] lg:bottom-6">
            <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
          </div>
        )}
      </div>
    </StaffAccessGuard>
  );
}
