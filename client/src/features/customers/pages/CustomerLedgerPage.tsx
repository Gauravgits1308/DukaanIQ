import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { CustomerPaymentDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { formatDateIST } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';
import {
  getCustomerLedgerApi,
  listCustomerAdjustmentsApi,
  listCustomerPaymentsApi,
} from '../api/customersApi';
import { CustomerAdjustmentModal } from '../components/CustomerAdjustmentModal';
import { CustomerAdvanceAllocationPanel } from '../components/CustomerAdvanceAllocationPanel';
import { CustomerLedgerTable } from '../components/CustomerLedgerTable';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { KhataBalanceSummary } from '../components/KhataBalanceSummary';
import { PaymentReversalModal } from '../components/PaymentReversalModal';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

const REVERSIBLE_METHODS = new Set(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']);

export function CustomerLedgerPage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '', customerId = '' } = useParams<{ shopId: string; customerId: string }>();
  const base = useCustomersBasePath();
  const { hasPermission } = useAuth();

  const canReadLedger = hasPermission(shopId, 'customers.ledger.read');
  const canReverse = hasPermission(shopId, 'customers.payments.reverse');
  const canAdjust = hasPermission(shopId, 'customers.adjustments.create');
  const canCollect = hasPermission(shopId, 'customers.payments.collect');

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [entryType, setEntryType] = useState('ALL');
  const [direction, setDirection] = useState('ALL');
  const [page, setPage] = useState(1);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [reversalTarget, setReversalTarget] = useState<CustomerPaymentDto | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Strict RBAC guard: Cashiers NEVER trigger ledger, payment, or adjustment API queries.
  const ledgerQuery = useQuery({
    queryKey: [
      'customers',
      shopId,
      'ledger',
      customerId,
      { fromDate, toDate, entryType, direction, page },
    ],
    queryFn: () =>
      getCustomerLedgerApi(shopId, customerId, {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        entryType,
        direction,
        page,
        limit: 50,
      }),
    enabled: Boolean(shopId && customerId && canReadLedger),
  });

  const paymentsQuery = useQuery({
    queryKey: ['customers', shopId, 'payments', customerId, { page: 1, limit: 10 }],
    queryFn: () => listCustomerPaymentsApi(shopId, customerId, { page: 1, limit: 10 }),
    enabled: Boolean(shopId && customerId && canReadLedger),
  });

  const adjustmentsQuery = useQuery({
    queryKey: ['customers', shopId, 'adjustments', customerId, { page: 1, limit: 10 }],
    queryFn: () => listCustomerAdjustmentsApi(shopId, customerId, { page: 1, limit: 10 }),
    enabled: Boolean(shopId && customerId && canReadLedger),
  });

  const customer = ledgerQuery.data?.customer;
  const hasFilters = Boolean(fromDate || toDate || entryType !== 'ALL' || direction !== 'ALL');

  const clearFilters = () => {
    setFromDate('');
    setToDate('');
    setEntryType('ALL');
    setDirection('ALL');
    setPage(1);
  };

  return (
    <CustomersAccessGuard permission="customers.ledger.read">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {customer ? `${customer.name} — ${t('ledgerView.title')}` : t('ledgerView.title')}
            </h1>
            {customer && (
              <p className="mt-1 font-mono text-sm text-on-surface-variant">
                {customer.customerCode} • {customer.phone}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`${base}/${customerId}`}>
              <Button variant="secondary" size="sm" leftIcon="arrow_back">
                {t('actions.back')}
              </Button>
            </Link>
            {canCollect && customer?.status !== 'ARCHIVED' && (
              <Link to={`${base}/collect?customerId=${encodeURIComponent(customerId)}`}>
                <Button variant="primary" size="sm" leftIcon="payments">
                  {t('actions.collectPayment')}
                </Button>
              </Link>
            )}
            {canAdjust && customer && customer.status !== 'ARCHIVED' && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon="tune"
                onClick={() => setAdjustOpen(true)}
              >
                {t('adjustment.openAction')}
              </Button>
            )}
          </div>
        </div>

        <CustomersSubNav />

        {customer && ledgerQuery.data && (
          <KhataBalanceSummary
            creditEnabled={customer.creditEnabled}
            creditLimitMinor={customer.creditLimitMinor}
            creditPeriodDays={customer.creditPeriodDays}
            grossOutstandingMinor={ledgerQuery.data.summary.currentGrossOutstandingMinor}
            unallocatedAdvanceMinor={ledgerQuery.data.summary.currentUnallocatedAdvanceMinor}
            availableCreditMinor={customer.availableCreditMinor}
            isOverdue={customer.isOverdue}
            ledgerSummary={ledgerQuery.data.summary}
          />
        )}

        <Card className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <Input
              label={t('ledgerView.filters.fromDate')}
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
            />
            <Input
              label={t('ledgerView.filters.toDate')}
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
            />
            <Select
              label={t('ledgerView.filters.entryType')}
              value={entryType}
              onChange={(e) => {
                setEntryType(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: t('ledgerView.filters.allTypes') },
                { value: 'OPENING_BALANCE', label: t('ledgerView.entryTypes.OPENING_BALANCE') },
                { value: 'CREDIT_SALE', label: t('ledgerView.entryTypes.CREDIT_SALE') },
                { value: 'CUSTOMER_PAYMENT', label: t('ledgerView.entryTypes.CUSTOMER_PAYMENT') },
                { value: 'CUSTOMER_ADVANCE', label: t('ledgerView.entryTypes.CUSTOMER_ADVANCE') },
                { value: 'SALES_RETURN', label: t('ledgerView.entryTypes.SALES_RETURN') },
                { value: 'PAYMENT_REVERSAL', label: t('ledgerView.entryTypes.PAYMENT_REVERSAL') },
                { value: 'CREDIT_ADJUSTMENT', label: t('ledgerView.entryTypes.CREDIT_ADJUSTMENT') },
              ]}
            />
            <Select
              label={t('ledgerView.filters.direction')}
              value={direction}
              onChange={(e) => {
                setDirection(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: t('ledgerView.filters.allDirections') },
                { value: 'DEBIT_RECEIVABLE', label: t('ledgerView.directions.DEBIT_RECEIVABLE') },
                { value: 'CREDIT_RECEIVABLE', label: t('ledgerView.directions.CREDIT_RECEIVABLE') },
              ]}
            />
          </div>
          {hasFilters && (
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" onClick={clearFilters}>
                {t('actions.clearFilters')}
              </Button>
            </div>
          )}
        </Card>

        <CustomerLedgerTable
          entries={ledgerQuery.data?.entries ?? []}
          isLoading={ledgerQuery.isLoading}
          isError={ledgerQuery.isError}
          errorMessage={
            ledgerQuery.error instanceof Error ? ledgerQuery.error.message : t('errors.loadFailed')
          }
          onRetry={() => void ledgerQuery.refetch()}
          page={ledgerQuery.data?.page ?? page}
          totalPages={ledgerQuery.data?.totalPages ?? 1}
          total={ledgerQuery.data?.total ?? 0}
          onPageChange={setPage}
        />

        {customer && canReadLedger && canCollect && (
          <CustomerAdvanceAllocationPanel
            shopId={shopId}
            customerId={customerId}
            customerStatus={customer.status}
            onAllocated={() => setToast(t('messages.advanceAllocated'))}
          />
        )}

        {paymentsQuery.data && paymentsQuery.data.items.length > 0 && (
          <Card className="space-y-3">
            <CardHeader>
              <CardTitle>{t('payments.recentTitle')}</CardTitle>
            </CardHeader>
            <div className="divide-y divide-outline-variant">
              {paymentsQuery.data.items.map((pay) => {
                const canReverseThis =
                  canReverse && pay.status !== 'REVERSED' && REVERSIBLE_METHODS.has(pay.method);
                return (
                  <div
                    key={pay.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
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
                        {pay.reversalReason ? ` • ${pay.reversalReason}` : ''}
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
          </Card>
        )}

        {adjustmentsQuery.data && adjustmentsQuery.data.items.length > 0 && (
          <Card className="space-y-3">
            <CardHeader>
              <CardTitle>{t('adjustment.historyTitle')}</CardTitle>
            </CardHeader>
            <div className="divide-y divide-outline-variant">
              {adjustmentsQuery.data.items.map((adj) => (
                <div
                  key={adj.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-on-surface">
                        {adj.adjustmentNumber}
                      </span>
                      <Badge variant={adj.direction === 'DEBIT_RECEIVABLE' ? 'error' : 'success'}>
                        {t(`ledgerView.directions.${adj.direction}`)}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-on-surface-variant">
                      {adj.reason} • {adj.createdByName}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold tabular-nums text-on-surface">
                    {adj.direction === 'DEBIT_RECEIVABLE' ? '+' : '-'}
                    {formatPaiseToRupees(adj.amountMinor, locale)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}

        {customer && (
          <CustomerAdjustmentModal
            open={adjustOpen}
            onClose={() => setAdjustOpen(false)}
            shopId={shopId}
            customerId={customerId}
            customerName={customer.name}
            onCreated={() => setToast(t('messages.adjustmentCreated'))}
          />
        )}

        <PaymentReversalModal
          open={Boolean(reversalTarget)}
          onClose={() => setReversalTarget(null)}
          shopId={shopId}
          customerId={customerId}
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
