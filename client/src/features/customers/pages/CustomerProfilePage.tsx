import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import type { CustomerPaymentDto, DuplicateCustomerPhoneMatchDto } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { useAuth } from '../../auth/context/authContext';
import { formatDateIST, formatDateTimeIST } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';
import { archiveCustomerApi, getCustomerApi, listCustomerPaymentsApi } from '../api/customersApi';
import { ConfirmFinancialActionModal } from '../components/ConfirmFinancialActionModal';
import { CustomerAdjustmentModal } from '../components/CustomerAdjustmentModal';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { KhataBalanceSummary } from '../components/KhataBalanceSummary';
import { PaymentReversalModal } from '../components/PaymentReversalModal';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

const REVERSIBLE_METHODS = new Set(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']);

export function CustomerProfilePage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '', customerId = '' } = useParams<{ shopId: string; customerId: string }>();
  const location = useLocation();
  const base = useCustomersBasePath();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canManage = hasPermission(shopId, 'customers.manage');
  const canManageCredit = hasPermission(shopId, 'customers.credit.limit.manage');
  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');
  const canExportStatement = hasPermission(shopId, 'customers.statements.export');
  const canCollect = hasPermission(shopId, 'customers.payments.collect');
  const canManualUdhaar = hasPermission(shopId, 'customers.udhaar.manual');
  const canOpeningJama = hasPermission(shopId, 'customers.opening_advance.create');
  const canReverse = hasPermission(shopId, 'customers.payments.reverse');
  const canAdjust = hasPermission(shopId, 'customers.adjustments.create');

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [reversalTarget, setReversalTarget] = useState<CustomerPaymentDto | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['customers', shopId, 'detail', customerId],
    queryFn: () => getCustomerApi(shopId, customerId),
    enabled: Boolean(shopId && customerId),
  });

  // Strict RBAC guard: Cashiers NEVER fetch payment history / ledger endpoints.
  const paymentsQuery = useQuery({
    queryKey: ['customers', shopId, 'payments', customerId, { page: 1, limit: 5 }],
    queryFn: () => listCustomerPaymentsApi(shopId, customerId, { page: 1, limit: 5 }),
    enabled: Boolean(shopId && customerId && canReadLedger),
  });

  const archiveMutation = useMutation({
    mutationFn: () => archiveCustomerApi(shopId, customerId),
    onSuccess: () => {
      setArchiveOpen(false);
      setArchiveError(null);
      setToast(t('messages.archived'));
      void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
    },
    onError: (err) => {
      setArchiveError(err instanceof Error ? err.message : t('errors.saveFailed'));
    },
  });

  if (query.isLoading) {
    return (
      <CustomersAccessGuard permission="customers.read">
        <LoadingState />
      </CustomersAccessGuard>
    );
  }

  if (query.isError || !query.data) {
    return (
      <CustomersAccessGuard permission="customers.read">
        <ErrorState
          description={query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
          onRetry={() => void query.refetch()}
        />
      </CustomersAccessGuard>
    );
  }

  const { customer } = query.data;
  const navMatches =
    (location.state as { duplicatePhoneMatches?: DuplicateCustomerPhoneMatchDto[] } | null)
      ?.duplicatePhoneMatches ?? [];
  const duplicateMatches =
    query.data.duplicatePhoneMatches.length > 0 ? query.data.duplicatePhoneMatches : navMatches;

  const addressLine = [
    customer.address.houseOrShop,
    customer.address.street,
    customer.address.city,
    customer.address.state,
    customer.address.pincode,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <CustomersAccessGuard permission="customers.read">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
                {customer.name}
              </h1>
              <Badge
                variant={
                  customer.status === 'ACTIVE'
                    ? 'success'
                    : customer.status === 'ON_HOLD'
                      ? 'warning'
                      : 'outline'
                }
              >
                {t(`status.${customer.status}`)}
              </Badge>
              <Badge variant="outline">{t(`segments.${customer.segment}`)}</Badge>
            </div>
            <p className="mt-1 font-mono text-sm text-on-surface-variant">
              {customer.customerCode} • {customer.phone}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link to={base}>
              <Button variant="secondary" size="sm" leftIcon="arrow_back">
                {t('actions.back')}
              </Button>
            </Link>
            {canReadLedger && (
              <Link to={`${base}/${customer.id}/ledger`}>
                <Button variant="secondary" size="sm" leftIcon="menu_book">
                  {t('actions.viewLedger')}
                </Button>
              </Link>
            )}
            {canExportStatement && (
              <Link to={`${base}/${customer.id}/statement`}>
                <Button variant="secondary" size="sm" leftIcon="description">
                  {t('statement.openLink')}
                </Button>
              </Link>
            )}
            {canCollect && customer.status !== 'ARCHIVED' && (
              <Link to={`${base}/collect?customerId=${encodeURIComponent(customer.id)}`}>
                <Button variant="primary" size="sm" leftIcon="payments">
                  {t('actions.collectPayment')}
                </Button>
              </Link>
            )}
            {canManualUdhaar && customer.status !== 'ARCHIVED' && (
              <Link to={`${base}/record-credit?customerId=${encodeURIComponent(customer.id)}`}>
                <Button variant="secondary" size="sm" leftIcon="receipt_long">
                  {t('actions.recordUdhaar')}
                </Button>
              </Link>
            )}
            {canOpeningJama && customer.status !== 'ARCHIVED' && (
              <Link to={`${base}/opening-jama?customerId=${encodeURIComponent(customer.id)}`}>
                <Button variant="secondary" size="sm" leftIcon="account_balance_wallet">
                  {t('actions.openingJama')}
                </Button>
              </Link>
            )}
            {canAdjust && customer.status !== 'ARCHIVED' && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon="tune"
                onClick={() => setAdjustOpen(true)}
              >
                {t('adjustment.openAction')}
              </Button>
            )}
            {canManageCredit && customer.status !== 'ARCHIVED' && (
              <Link to={`${base}/${customer.id}/credit`}>
                <Button variant="secondary" size="sm" leftIcon="credit_score">
                  {t('actions.creditSettings')}
                </Button>
              </Link>
            )}
            {canManage && customer.status !== 'ARCHIVED' && (
              <>
                <Link to={`${base}/${customer.id}/edit`}>
                  <Button variant="secondary" size="sm" leftIcon="edit">
                    {t('actions.edit')}
                  </Button>
                </Link>
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon="archive"
                  onClick={() => {
                    setArchiveError(null);
                    setArchiveOpen(true);
                  }}
                >
                  {t('actions.archive')}
                </Button>
              </>
            )}
          </div>
        </div>

        <CustomersSubNav />

        {duplicateMatches.length > 0 && (
          <Alert variant="warning">
            <div className="space-y-1">
              <p className="font-medium">{t('warnings.duplicatePhoneTitle')}</p>
              <div className="flex flex-wrap gap-2 text-xs">
                {duplicateMatches.map((m) => (
                  <Link key={m.id} to={`${base}/${m.id}`} className="underline">
                    {m.name} ({m.customerCode})
                  </Link>
                ))}
              </div>
            </div>
          </Alert>
        )}

        <KhataBalanceSummary
          creditEnabled={customer.creditEnabled}
          creditLimitMinor={customer.creditLimitMinor}
          creditPeriodDays={customer.creditPeriodDays}
          grossOutstandingMinor={customer.grossOutstandingMinor}
          unallocatedAdvanceMinor={customer.unallocatedAdvanceMinor}
          availableCreditMinor={customer.availableCreditMinor}
          isOverdue={customer.isOverdue}
        />

        {canReadLedger && (
          <Card className="space-y-3">
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{t('payments.recentTitle')}</CardTitle>
              <Link
                to={`${base}/${customer.id}/ledger`}
                className="text-xs font-medium text-primary hover:underline"
              >
                {t('actions.viewLedger')}
              </Link>
            </CardHeader>
            {paymentsQuery.isLoading ? (
              <LoadingState />
            ) : !paymentsQuery.data || paymentsQuery.data.items.length === 0 ? (
              <p className="text-xs text-on-surface-variant">{t('payments.noneYet')}</p>
            ) : (
              <div className="divide-y divide-outline-variant">
                {paymentsQuery.data.items.map((pay) => {
                  const canReverseThis =
                    canReverse && pay.status !== 'REVERSED' && REVERSIBLE_METHODS.has(pay.method);
                  return (
                    <div
                      key={pay.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-on-surface">
                            {pay.receiptNumber}
                          </span>
                          <Badge variant={pay.status === 'REVERSED' ? 'error' : 'success'}>
                            {pay.status}
                          </Badge>
                          <Badge variant="outline">{t(`payments.methods.${pay.method}`)}</Badge>
                        </div>
                        <p className="mt-0.5 text-on-surface-variant">
                          {formatDateIST(`${pay.paymentDate}T00:00:00+05:30`, locale)} •{' '}
                          {pay.collectedByName}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-semibold tabular-nums text-on-surface">
                          {formatPaiseToRupees(pay.amountMinor, locale)}
                        </span>
                        {canReverseThis && (
                          <Button variant="danger" size="sm" onClick={() => setReversalTarget(pay)}>
                            {t('reversal.openAction')}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card className="space-y-3">
            <CardHeader>
              <CardTitle>{t('sections.contactDetails')}</CardTitle>
            </CardHeader>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-on-surface-variant">{t('fields.phone')}</dt>
                <dd className="font-mono font-medium text-on-surface">{customer.phone}</dd>
              </div>
              <div>
                <dt className="text-xs text-on-surface-variant">{t('fields.alternatePhone')}</dt>
                <dd className="font-mono text-on-surface">{customer.alternatePhone ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-on-surface-variant">{t('fields.email')}</dt>
                <dd className="text-on-surface">{customer.email ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-on-surface-variant">{t('fields.gstin')}</dt>
                <dd className="font-mono text-on-surface">{customer.gstin ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-on-surface-variant">{t('fields.preferredChannel')}</dt>
                <dd className="text-on-surface">{t(`channels.${customer.preferredChannel}`)}</dd>
              </div>
              <div>
                <dt className="text-xs text-on-surface-variant">{t('fields.updatedAt')}</dt>
                <dd className="text-xs text-on-surface-variant">
                  {formatDateTimeIST(customer.updatedAt, locale)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-on-surface-variant">{t('fields.address')}</dt>
                <dd className="text-on-surface">{addressLine || '—'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-on-surface-variant">{t('fields.notes')}</dt>
                <dd className="text-on-surface">{customer.notes ?? '—'}</dd>
              </div>
            </dl>
          </Card>

          <Card className="space-y-3">
            <CardHeader>
              <CardTitle>{t('sections.openingBalanceSnapshot')}</CardTitle>
            </CardHeader>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-on-surface-variant">{t('fields.openingAmount')}</dt>
                <dd className="font-mono font-semibold text-on-surface">
                  {formatPaiseToRupees(customer.openingBalanceMinor, locale)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-on-surface-variant">{t('fields.openingDirection')}</dt>
                <dd className="text-on-surface">
                  {customer.openingBalanceDirection === 'DEBIT_RECEIVABLE'
                    ? t('opening.baakiDebit')
                    : customer.openingBalanceDirection === 'CREDIT_RECEIVABLE'
                      ? t('opening.jamaCreditOwner')
                      : '—'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-on-surface-variant">{t('fields.openingReason')}</dt>
                <dd className="text-on-surface">{customer.openingBalanceReason ?? '—'}</dd>
              </div>
            </dl>
            <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs text-on-surface-variant">
              {t('profile.futureKhataNotice')}
            </div>
          </Card>
        </div>

        <ConfirmFinancialActionModal
          open={archiveOpen}
          onClose={() => setArchiveOpen(false)}
          title={t('archive.title')}
          description={t('archive.description')}
          confirmLabel={t('actions.confirmArchive')}
          confirmVariant="danger"
          submitting={archiveMutation.isPending}
          errorMessage={archiveError}
          onConfirm={() => archiveMutation.mutate()}
        />

        <CustomerAdjustmentModal
          open={adjustOpen}
          onClose={() => setAdjustOpen(false)}
          shopId={shopId}
          customerId={customer.id}
          customerName={customer.name}
          onCreated={() => setToast(t('messages.adjustmentCreated'))}
        />

        <PaymentReversalModal
          open={Boolean(reversalTarget)}
          onClose={() => setReversalTarget(null)}
          shopId={shopId}
          customerId={customer.id}
          payment={reversalTarget}
          onReversed={() => setToast(t('messages.paymentReversed'))}
        />

        {toast && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
            <Toast variant="success" message={toast} onDismiss={() => setToast(null)} />
          </div>
        )}
      </div>
    </CustomersAccessGuard>
  );
}
