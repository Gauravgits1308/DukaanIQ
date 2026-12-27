import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import type { PaymentDto } from '@dukaaniq/contracts';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { FilterBar } from '../../../components/data/FilterBar';
import { StatCard } from '../../../components/data/StatCard';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Pagination } from '../../../components/ui/Pagination';
import { useAuth } from '../../auth/context/authContext';
import { formatDateTimeIST, formatInrFromPaise } from '../../../lib/format';
import { exportPaymentsCsvApi, listPaymentsApi } from '../api/posApi';
import { PosSubNav } from '../components/PosSubNav';
import { usePosPanelPrefix } from '../hooks/usePosBasePath';

export function PaymentHistoryPage() {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const prefix = usePosPanelPrefix();
  const { hasPermission } = useAuth();
  const canExport = hasPermission(shopId, 'reports.read');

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
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `dukaaniq-payments-${shopId}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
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
        render: (row) => <Badge variant="outline">{t(`methods.${row.method}`)}</Badge>,
      },
      {
        key: 'status',
        header: t('labels.status'),
        render: (row) => (
          <Badge variant={row.status === 'SUCCEEDED' ? 'success' : 'warning'}>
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
            {formatInrFromPaise(row.amountMinor, locale)}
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

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard
            label={t('payments.totalSales')}
            value={formatInrFromPaise(summary.totalSalesMinor, locale)}
            icon="payments"
          />
          <StatCard
            label={t('methods.CASH')}
            value={formatInrFromPaise(summary.cashMinor, locale)}
            icon="attach_money"
          />
          <StatCard
            label={t('methods.UPI')}
            value={formatInrFromPaise(summary.upiMinor, locale)}
            icon="qr_code_2"
          />
          <StatCard
            label={t('methods.CARD')}
            value={formatInrFromPaise(summary.cardMinor, locale)}
            icon="credit_card"
          />
          <StatCard
            label={t('payments.refunds')}
            value={formatInrFromPaise(summary.refundsMinor, locale)}
            icon="assignment_return"
          />
          <StatCard
            label={t('payments.pending')}
            value={formatInrFromPaise(summary.pendingMinor, locale)}
            icon="schedule"
          />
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
