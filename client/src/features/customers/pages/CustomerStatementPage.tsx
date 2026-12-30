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
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { useAuth } from '../../auth/context/authContext';
import { formatDateIST } from '../../../lib/format';
import { downloadCsvText, formatPaiseToRupees } from '../../../lib/money';
import { exportCustomerStatementCsvApi, getCustomerStatementApi } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

export function CustomerStatementPage() {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '', customerId = '' } = useParams<{ shopId: string; customerId: string }>();
  const base = useCustomersBasePath();
  const { hasPermission } = useAuth();
  const canExport = hasPermission(shopId, 'customers.statements.export');

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['customers', shopId, 'statement', customerId, { fromDate, toDate }],
    queryFn: () =>
      getCustomerStatementApi(shopId, customerId, {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      }),
    enabled: Boolean(shopId && customerId && canExport),
  });

  const handleDownloadCsv = async () => {
    if (!canExport || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const csv = await exportCustomerStatementCsvApi(shopId, customerId, {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      });
      const code = query.data?.customer.customerCode ?? customerId;
      const range = fromDate || toDate ? `_${fromDate || 'start'}_to_${toDate || 'today'}` : '';
      downloadCsvText(`statement_${code}${range}.csv`, csv);
      setToast(t('statement.csvDownloaded'));
    } catch (err) {
      setExportError(err instanceof Error ? err.message : t('statement.exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  const st = query.data;

  return (
    <CustomersAccessGuard permission="customers.statements.export">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('statement.title')}
            </h1>
            {st && (
              <p className="mt-1 font-mono text-sm text-on-surface-variant">
                {st.customer.name} ({st.customer.customerCode}) • {st.shop.name}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Link to={`${base}/${customerId}`}>
              <Button variant="secondary" size="sm" leftIcon="arrow_back">
                {t('actions.back')}
              </Button>
            </Link>
            <Button variant="secondary" size="sm" leftIcon="print" onClick={() => window.print()}>
              {t('statement.printAction')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon="download"
              loading={exporting}
              onClick={() => void handleDownloadCsv()}
            >
              {t('statement.downloadCsvAction')}
            </Button>
          </div>
        </div>

        <CustomersSubNav />

        <Card className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
          <Input
            label={t('ledgerView.filters.fromDate')}
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <Input
            label={t('ledgerView.filters.toDate')}
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
          <div className="flex items-end">
            {(fromDate || toDate) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
              >
                {t('actions.clearFilters')}
              </Button>
            )}
          </div>
        </Card>

        {exportError && <Alert variant="error">{exportError}</Alert>}

        {query.isLoading ? (
          <LoadingState />
        ) : query.isError || !st ? (
          <ErrorState
            description={
              query.error instanceof Error ? query.error.message : t('errors.loadFailed')
            }
            onRetry={() => void query.refetch()}
          />
        ) : (
          <div className="space-y-4">
            {st.truncated && <Alert variant="warning">{t('statement.truncatedWarning')}</Alert>}

            <Card className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-on-surface">
                  {t('statement.summaryTitle')}
                </h2>
                <Badge variant={st.reconciliation.reconciled ? 'success' : 'error'}>
                  {st.reconciliation.reconciled
                    ? t('ledgerView.reconciled')
                    : t('ledgerView.discrepancy')}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <p className="text-xs text-on-surface-variant">
                    {t('ledgerView.openingBalance')}
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatPaiseToRupees(st.openingBalanceMinor, locale)}
                  </p>
                </div>
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <p className="text-xs text-on-surface-variant">
                    {t('ledgerView.totalDebitBaaki')}
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums text-error">
                    +{formatPaiseToRupees(st.periodDebitMinor, locale)}
                  </p>
                </div>
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <p className="text-xs text-on-surface-variant">
                    {t('ledgerView.totalCreditJama')}
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums text-primary">
                    -{formatPaiseToRupees(st.periodCreditMinor, locale)}
                  </p>
                </div>
                <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3">
                  <p className="text-xs text-on-surface-variant">
                    {t('ledgerView.closingBalance')}
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatPaiseToRupees(st.closingBalanceMinor, locale)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-4 border-t border-outline-variant pt-2 text-xs text-on-surface-variant">
                <span>
                  {t('fields.grossOutstanding')}:{' '}
                  <strong className="font-mono text-on-surface tabular-nums">
                    {formatPaiseToRupees(st.currentGrossOutstandingMinor, locale)}
                  </strong>
                </span>
                <span>
                  {t('fields.unallocatedAdvance')}:{' '}
                  <strong className="font-mono text-primary tabular-nums">
                    {formatPaiseToRupees(st.currentUnallocatedAdvanceMinor, locale)}
                  </strong>
                </span>
              </div>
            </Card>

            <Card className="overflow-x-auto p-0">
              <CardHeader className="px-5 pt-4">
                <CardTitle>{t('statement.transactionsTitle')}</CardTitle>
              </CardHeader>
              {st.entries.length === 0 ? (
                <p className="px-5 pb-5 text-xs text-on-surface-variant">
                  {t('ledgerView.emptyTitle')}
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-outline-variant bg-surface-container-low text-on-surface-variant">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">{t('ledgerView.columns.date')}</th>
                      <th className="px-4 py-2.5 font-medium">{t('ledgerView.columns.type')}</th>
                      <th className="px-4 py-2.5 font-medium">{t('ledgerView.columns.details')}</th>
                      <th className="px-4 py-2.5 text-right font-medium">
                        {t('ledgerView.columns.signedAmount')}
                      </th>
                      <th className="px-4 py-2.5 text-right font-medium">
                        {t('ledgerView.columns.runningBalance')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {st.entries.map((entry) => {
                      const isDebit = entry.signedAmountMinor > 0;
                      const ref =
                        entry.receiptNumber ||
                        entry.reversalNumber ||
                        entry.adjustmentNumber ||
                        entry.receivableNumber ||
                        entry.sourceDocRef;
                      return (
                        <tr key={entry.id}>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-on-surface">
                            {formatDateIST(`${entry.entryDate}T00:00:00+05:30`, locale)}
                          </td>
                          <td className="px-4 py-2.5 text-on-surface">
                            {t(`ledgerView.entryTypes.${entry.entryType}`)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-on-surface-variant">{ref}</td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                              isDebit ? 'text-error' : 'text-primary'
                            }`}
                          >
                            {isDebit ? '+' : ''}
                            {formatPaiseToRupees(entry.signedAmountMinor, locale)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-on-surface">
                            {formatPaiseToRupees(entry.runningBalanceMinor, locale)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        )}

        {toast && (
          <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6 print:hidden">
            <Toast variant="success" message={toast} onDismiss={() => setToast(null)} />
          </div>
        )}
      </div>
    </CustomersAccessGuard>
  );
}
