import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { CustomerLedgerEntryDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { DataTable, type DataTableColumn } from '../../../components/data/DataTable';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { Badge } from '../../../components/ui/Badge';
import { Pagination } from '../../../components/ui/Pagination';
import { formatDateIST, formatDateTimeIST } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';

function entryTypeBadgeVariant(
  type: CustomerLedgerEntryDto['entryType'],
): 'error' | 'success' | 'warning' | 'outline' {
  switch (type) {
    case 'CREDIT_SALE':
    case 'PAYMENT_REVERSAL':
      return 'error';
    case 'CUSTOMER_PAYMENT':
    case 'CUSTOMER_ADVANCE':
      return 'success';
    case 'SALES_RETURN':
    case 'CREDIT_ADJUSTMENT':
      return 'warning';
    default:
      return 'outline';
  }
}

export interface CustomerLedgerTableProps {
  entries: CustomerLedgerEntryDto[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function CustomerLedgerTable({
  entries,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  page,
  totalPages,
  total,
  onPageChange,
}: CustomerLedgerTableProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const columns: DataTableColumn<CustomerLedgerEntryDto>[] = useMemo(
    () => [
      {
        key: 'date',
        header: t('ledgerView.columns.date'),
        render: (row) => (
          <div className="min-w-[120px]">
            <p className="font-mono text-xs font-medium text-on-surface tabular-nums">
              {formatDateIST(`${row.entryDate}T00:00:00+05:30`, locale)}
            </p>
            <p className="mt-0.5 text-[11px] text-on-surface-variant">
              {formatDateTimeIST(row.createdAt, locale)}
            </p>
          </div>
        ),
      },
      {
        key: 'type',
        header: t('ledgerView.columns.type'),
        render: (row) => (
          <div className="flex flex-col items-start gap-1">
            <Badge variant={entryTypeBadgeVariant(row.entryType)}>
              {t(`ledgerView.entryTypes.${row.entryType}`)}
            </Badge>
            <span className="text-[11px] text-on-surface-variant">
              {row.direction === 'DEBIT_RECEIVABLE'
                ? t('ledgerView.directions.DEBIT_RECEIVABLE')
                : t('ledgerView.directions.CREDIT_RECEIVABLE')}
            </span>
          </div>
        ),
      },
      {
        key: 'details',
        header: t('ledgerView.columns.details'),
        render: (row) => {
          const refLabel =
            row.receiptNumber ||
            row.reversalNumber ||
            row.adjustmentNumber ||
            row.receivableNumber ||
            row.sourceDocRef;
          return (
            <div className="min-w-[180px] text-xs">
              <p className="font-mono font-medium text-on-surface">{refLabel}</p>
              <p className="text-[11px] text-on-surface-variant">
                {row.sourceDocType} • {row.createdByName}
              </p>
              {row.notes && <p className="mt-0.5 text-on-surface-variant">{row.notes}</p>}
            </div>
          );
        },
      },
      {
        key: 'signedAmount',
        header: t('ledgerView.columns.signedAmount'),
        align: 'right',
        render: (row) => {
          const isDebit = row.signedAmountMinor > 0;
          return (
            <span
              className={`font-mono text-sm font-semibold tabular-nums ${
                isDebit ? 'text-error' : 'text-primary'
              }`}
            >
              {isDebit ? '+' : ''}
              {formatPaiseToRupees(row.signedAmountMinor, locale)}
            </span>
          );
        },
      },
      {
        key: 'runningBalance',
        header: t('ledgerView.columns.runningBalance'),
        align: 'right',
        render: (row) => (
          <span className="font-mono text-sm font-semibold tabular-nums text-on-surface">
            {formatPaiseToRupees(row.runningBalanceMinor, locale)}
          </span>
        ),
      },
    ],
    [locale, t],
  );

  if (isError) {
    return <ErrorState description={errorMessage ?? t('errors.loadFailed')} onRetry={onRetry} />;
  }

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        rows={entries}
        rowKey={(row) => row.id}
        loading={isLoading}
        emptyTitle={t('ledgerView.emptyTitle')}
        emptyDescription={t('ledgerView.emptyDescription')}
      />
      {total > 0 && <Pagination page={page} totalPages={totalPages} onPageChange={onPageChange} />}
    </div>
  );
}
