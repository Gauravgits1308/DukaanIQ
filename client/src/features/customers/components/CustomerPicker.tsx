import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { CustomerDto } from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { SearchBar } from '../../../components/data/SearchBar';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { formatPaiseToRupees } from '../../../lib/money';
import { listCustomersApi } from '../api/customersApi';

export interface CustomerPickerProps {
  shopId: string;
  selectedCustomer: CustomerDto | null;
  onSelect: (customer: CustomerDto) => void;
  onClear?: () => void;
  includeArchived?: boolean;
  label?: string;
}

export function CustomerPicker({
  shopId,
  selectedCustomer,
  onSelect,
  onClear,
  includeArchived = false,
  label,
}: CustomerPickerProps) {
  const { t, i18n } = useTranslation('customers');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['customers', shopId, 'picker', { search, page, includeArchived }],
    queryFn: () =>
      listCustomersApi(shopId, {
        search,
        page,
        limit: 8,
        includeArchived,
        sort: 'name',
      }),
    enabled: Boolean(shopId) && !selectedCustomer,
  });

  if (selectedCustomer) {
    return (
      <div className="space-y-1.5">
        {label && <p className="text-xs font-medium text-on-surface-variant">{label}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-primary/40 bg-primary-container/25 px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-on-surface">{selectedCustomer.name}</span>
              <Badge
                variant={
                  selectedCustomer.status === 'ACTIVE'
                    ? 'success'
                    : selectedCustomer.status === 'ON_HOLD'
                      ? 'warning'
                      : 'outline'
                }
              >
                {t(`status.${selectedCustomer.status}`)}
              </Badge>
            </div>
            <p className="mt-0.5 font-mono text-xs text-on-surface-variant tabular-nums">
              {selectedCustomer.customerCode} • {selectedCustomer.phone} • {t('fields.baakiShort')}:{' '}
              {formatPaiseToRupees(selectedCustomer.grossOutstandingMinor, locale)}
            </p>
          </div>
          {onClear && (
            <Button variant="secondary" size="sm" type="button" onClick={onClear}>
              {t('actions.changeCustomer')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {label && <p className="text-xs font-medium text-on-surface-variant">{label}</p>}
      <SearchBar
        value={search}
        placeholder={t('picker.searchPlaceholder')}
        onChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
      />

      {query.isLoading ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState
          description={query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
          onRetry={() => void query.refetch()}
        />
      ) : !query.data || query.data.items.length === 0 ? (
        <Card className="py-6 text-center text-sm text-on-surface-variant">
          {t('picker.empty')}
        </Card>
      ) : (
        <div className="space-y-2">
          <ul
            role="listbox"
            aria-label={label ?? t('picker.title')}
            className="divide-y divide-outline-variant overflow-hidden rounded-[var(--radius-md)] border border-outline-variant bg-surface"
          >
            {query.data.items.map((cust) => (
              <li key={cust.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => onSelect(cust)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-on-surface">{cust.name}</span>
                      <Badge
                        variant={
                          cust.status === 'ACTIVE'
                            ? 'success'
                            : cust.status === 'ON_HOLD'
                              ? 'warning'
                              : 'outline'
                        }
                      >
                        {t(`status.${cust.status}`)}
                      </Badge>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-on-surface-variant tabular-nums">
                      {cust.customerCode} • {cust.phone}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                    <p className="font-semibold text-on-surface">
                      {formatPaiseToRupees(cust.grossOutstandingMinor, locale)}
                    </p>
                    <p className="text-[11px] text-on-surface-variant">{t('fields.baakiShort')}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>

          {query.data.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-on-surface-variant">
              <span>
                {t('picker.pageInfo', {
                  page: query.data.page,
                  totalPages: query.data.totalPages,
                })}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t('actions.previous')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page >= query.data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('actions.next')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
