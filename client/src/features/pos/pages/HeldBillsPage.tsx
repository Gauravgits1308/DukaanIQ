import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { useAuth } from '../../auth/context/authContext';
import { formatDateTimeIST } from '../../../lib/format';
import { cancelHeldBillApi, listHeldBillsApi, resumeHeldBillApi } from '../api/posApi';
import { PosSubNav } from '../components/PosSubNav';
import { usePosPanelPrefix } from '../hooks/usePosBasePath';

export function HeldBillsPage() {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const prefix = usePosPanelPrefix();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canHold = hasPermission(shopId, 'pos.bill.hold');
  const canCancel = hasPermission(shopId, 'pos.bill.cancel');

  const [toast, setToast] = useState<{ variant: 'success' | 'error'; message: string } | null>(
    null,
  );

  const query = useQuery({
    queryKey: ['pos', shopId, 'held-bills'],
    queryFn: () => listHeldBillsApi(shopId),
    enabled: Boolean(shopId),
  });

  const resumeMutation = useMutation({
    mutationFn: (id: string) => resumeHeldBillApi(shopId, id),
    onSuccess: (resumed) => {
      void queryClient.invalidateQueries({ queryKey: ['pos', shopId, 'held-bills'] });
      navigate(`${prefix}/pos`, { state: { resumedHeldBill: resumed } });
    },
    onError: (err) => {
      setToast({
        variant: 'error',
        message: err instanceof Error ? err.message : t('held.expiredOrUnavailable'),
      });
      void queryClient.invalidateQueries({ queryKey: ['pos', shopId, 'held-bills'] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => cancelHeldBillApi(shopId, id),
    onSuccess: () => {
      setToast({ variant: 'success', message: t('messages.heldCancelled') });
      void queryClient.invalidateQueries({ queryKey: ['pos', shopId, 'held-bills'] });
    },
    onError: (err) => {
      setToast({
        variant: 'error',
        message: err instanceof Error ? err.message : t('errors.saveFailed'),
      });
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">{t('held.title')}</h1>
        <p className="mt-1 text-sm text-on-surface-variant">{t('held.subtitle')}</p>
      </div>

      <PosSubNav />

      {query.isLoading && <LoadingState variant="skeleton" rows={3} />}
      {query.isError && (
        <ErrorState
          description={query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
          onRetry={() => void query.refetch()}
        />
      )}
      {!query.isLoading && !query.isError && (query.data ?? []).length === 0 && (
        <EmptyState icon="pause_circle" title={t('empty.heldBills')} />
      )}

      {(query.data ?? []).length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(query.data ?? []).map((bill) => (
            <Card key={bill.id} className="flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-sm font-semibold text-on-surface">
                    {bill.label ?? bill.customerSnapshot.name}
                  </h2>
                  <Badge variant="warning">
                    {bill.itemCount} {t('labels.items')}
                  </Badge>
                </div>
                <p className="text-xs text-on-surface-variant">{bill.customerSnapshot.name}</p>
                <p className="text-[11px] text-on-surface-variant">
                  {bill.createdByName} • {formatDateTimeIST(bill.createdAt, locale)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {canHold && (
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon="play_arrow"
                    loading={resumeMutation.isPending}
                    onClick={() => resumeMutation.mutate(bill.id)}
                  >
                    {t('actions.resume')}
                  </Button>
                )}
                {canCancel && (
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon="delete"
                    loading={cancelMutation.isPending}
                    onClick={() => cancelMutation.mutate(bill.id)}
                  >
                    {t('actions.cancelHeld')}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
          <Toast variant={toast.variant} message={toast.message} onDismiss={() => setToast(null)} />
        </div>
      )}
    </div>
  );
}
