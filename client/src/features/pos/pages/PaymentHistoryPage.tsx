import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import type { PaymentDto } from '@dukaaniq/contracts';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { FilterBar } from '../../../components/data/FilterBar';
import { StatCard } from '../../../components/data/StatCard';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Pagination } from '../../../components/ui/Pagination';
import { useAuth } from '../../auth/context/authContext';
import { formatDateTimeIST } from '../../../lib/format';
import { downloadCsvText, formatPaiseToRupees } from '../../../lib/money';
import { exportPaymentsCsvApi, listPaymentsApi } from '../api/posApi';
import { PosSubNav } from '../components/PosSubNav';
import { usePosPanelPrefix } from '../hooks/usePosBasePath';

export function PaymentHistoryPage() {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const prefix = usePosPanelPrefix();
  const { hasPermission, getMembershipForShop } = useAuth();
  const canExport = hasPermission(shopId, 'reports.read');
  const isCashier = getMembershipForShop(shopId)?.role === 'CASHIER';

  const [method, setMethod] = useState('ALL');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const handleExportCsv = async () => {
    if (exporting || !shopId) return;
    setExporting(true);
    setExportError(null);
    try {
      const csv = await exportPaymentsCsvApi(shopId);
      downloadCsvText(`dukaaniq-payments-${shopId}.csv`, csv);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : t('errors.loadFailed'));
    } finally {
      setExporting(false);
    }
  };

  const query = useQuery({
    queryKey: ['pos', shopId, 'payments', { method, page }],
    queryFn: () =>
      listPaymentsApi(shopId, {
        method: method === 'ALL' ? undefined : method,
        page,
        limit: 20,
      }),
    enabled: Boolean(shopId),
  });

  const summary = query.data?.summary;

  const columns: DataTableColumn<PaymentDto>[] = useMemo(
    () => [
      {
        key: 'date',
        header: t('labels.date'),
        render: (row) => (
          <span className="text-xs tabular-nums text-on-surface-variant">
            {formatDateTimeIST(row.paidAt, locale)}
          </span>
        ),
      },
      {
        key: 'invoice',
        header: t('labels.invoice'),
        render: (row) => (
          <Link
            to={`${prefix}/sales/${row.saleId}`}
            className="font-mono font-semibold text-on-surface hover:text-primary"
          >
            {row.invoiceNumber}
          </Link>
        ),
      },
      {
        key: 'ref',
        header: t('labels.paymentRef'),
        render: (row) => (
          <span className="font-mono text-xs text-on-surface-variant">{row.reference ?? '—'}</span>
        ),
      },
      {
        key: 'method',
        header: t('labels.method'),
        render: (row) => (
          <Badge variant={row.method === 'CREDIT' ? 'warning' : 'outline'}>
            {t(`methods.${row.method}`)}
          </Badge>
        ),
      },
      {
        key: 'status',
        header: t('labels.status'),
        render: (row) => (
          <Badge
            variant={
              row.status === 'SUCCEEDED'
                ? 'success'
                : row.status === 'RECORDED_CREDIT'
                  ? 'warning'
                  : 'outline'
            }
          >
            {t(`paymentStatuses.${row.status}`)}
          </Badge>
        ),
      },
      {
        key: 'amount',
        header: t('labels.amount'),
        align: 'right',
        render: (row) => (
          <span className="font-mono font-semibold tabular-nums">
            {formatPaiseToRupees(row.amountMinor, locale)}
          </span>
        ),
      },
    ],
    [locale, prefix, t],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            {t('payments.title')}
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">{t('payments.subtitle')}</p>
        </div>
        {canExport && (
          <Button
            variant="secondary"
            size="sm"
            leftIcon="download"
            loading={exporting}
            onClick={() => void handleExportCsv()}
          >
            {t('actions.exportCsv')}
          </Button>
        )}
      </div>

      <PosSubNav />

      {isCashier && <Alert variant="info">{t('payments.cashierScopeNotice')}</Alert>}

      {summary && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label={t('payments.totalSalesLabel')}
              value={formatPaiseToRupees(summary.totalSalesMinor, locale)}
              icon="receipt_long"
              delta={t('payments.salesEquationNote')}
            />
            <StatCard
              label={t('payments.collectedActual')}
              value={formatPaiseToRupees(summary.collectedMinor, locale)}
              icon="payments"
              deltaTone="positive"
            />
            <StatCard
              label={t('payments.creditExtended')}
              value={formatPaiseToRupees(summary.creditMinor, locale)}
              icon="menu_book"
            />
            <StatCard
              label={t('payments.pending')}
              value={formatPaiseToRupees(summary.pendingMinor, locale)}
              icon="schedule"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard
              label={t('methods.CASH')}
              value={formatPaiseToRupees(summary.cashMinor, locale)}
              icon="currency_rupee"
            />
            <StatCard
              label={t('methods.UPI')}
              value={formatPaiseToRupees(summary.upiMinor, locale)}
              icon="qr_code_2"
            />
            <StatCard
              label={t('methods.CARD')}
              value={formatPaiseToRupees(summary.cardMinor, locale)}
              icon="credit_card"
            />
            <StatCard
              label={t('payments.refundPayouts')}
              value={formatPaiseToRupees(summary.refundPayoutsMinor, locale)}
              icon="money_off"
            />
            <StatCard
              label={t('payments.khataAdjustments')}
              value={formatPaiseToRupees(summary.khataAdjustmentsMinor, locale)}
              icon="balance"
            />
            <StatCard
              label={t('payments.customerAdvances')}
              value={formatPaiseToRupees(summary.customerAdvancesMinor, locale)}
              icon="savings"
            />
          </div>
        </div>
      )}

      <Card className="space-y-4">
        <FilterBar
          value={method}
          onChange={(val) => {
            setMethod(val);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: t('filters.allMethods') },
            { value: 'CASH', label: t('methods.CASH') },
            { value: 'UPI', label: t('methods.UPI') },
            { value: 'CARD', label: t('methods.CARD') },
            { value: 'CREDIT', label: t('methods.CREDIT') },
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
              emptyTitle={t('empty.payments')}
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

      {exportError && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
          <Toast variant="error" message={exportError} onDismiss={() => setExportError(null)} />
        </div>
      )}
    </div>
  );
}
