import { useTranslation } from 'react-i18next';
import type { CustomerReminderHistoryItemDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Pagination } from '../../../components/ui/Pagination';
import { formatDateTimeIST } from '../../../lib/format';
import { formatPaiseToRupees } from '../../../lib/money';

export interface ReminderHistoryListProps {
  items: CustomerReminderHistoryItemDto[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export function ReminderHistoryList({
  items,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  page,
  totalPages,
  onPageChange,
}: ReminderHistoryListProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  return (
    <Card className="space-y-3">
      <CardHeader>
        <CardTitle>{t('remindersView.historyTitle')}</CardTitle>
      </CardHeader>

      {isLoading ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState description={errorMessage ?? t('errors.loadFailed')} onRetry={onRetry} />
      ) : items.length === 0 ? (
        <p className="text-xs text-on-surface-variant">{t('remindersView.historyEmpty')}</p>
      ) : (
        <div className="space-y-3">
          <div className="divide-y divide-outline-variant">
            {items.map((item) => (
              <div key={item.id} className="space-y-1 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={item.eventType === 'MANUALLY_MARKED_SENT' ? 'outline' : 'default'}
                    >
                      {item.eventType === 'MANUALLY_MARKED_SENT'
                        ? t('remindersView.statusMarkedSent')
                        : t('remindersView.statusDraft')}
                    </Badge>
                    <Badge variant="warning">{t('remindersView.deliveryNotVerified')}</Badge>
                    {item.category && (
                      <Badge variant="outline">
                        {t(`remindersView.categories.${item.category}`)}
                      </Badge>
                    )}
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-on-surface">
                    {formatPaiseToRupees(item.amountDueSnapshotMinor, locale)}
                  </span>
                </div>
                <p className="text-[11px] text-on-surface-variant">
                  {formatDateTimeIST(item.loggedAt, locale)} • {item.loggedByName}
                  {item.manuallyMarkedSent && item.manuallyMarkedSentAt
                    ? ` • ${t('remindersView.markedSentMeta', {
                        date: formatDateTimeIST(item.manuallyMarkedSentAt, locale),
                      })}`
                    : ''}
                </p>
                {item.notes && <p className="text-on-surface-variant">{item.notes}</p>}
              </div>
            ))}
          </div>
          {totalPages > 1 && (
            <Pagination page={page} totalPages={totalPages} onPageChange={onPageChange} />
          )}
        </div>
      )}
    </Card>
  );
}
