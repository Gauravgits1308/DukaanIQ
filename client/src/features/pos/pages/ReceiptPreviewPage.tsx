import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import type { Locale } from '../../../config/env';
import { BrandMark } from '../../../components/brand/BrandMark';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Button } from '../../../components/ui/Button';
import { cn } from '../../../lib/cn';
import { formatDateTimeIST, formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { getReceiptApi } from '../api/posApi';
import { usePosPanelPrefix } from '../hooks/usePosBasePath';

type PaperFormat = '58MM' | '80MM' | 'A4';

export function ReceiptPreviewPage() {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '', saleId = '' } = useParams<{ shopId: string; saleId: string }>();
  const prefix = usePosPanelPrefix();
  const [format, setFormat] = useState<PaperFormat>('80MM');

  const query = useQuery({
    queryKey: ['pos', shopId, 'receipt', saleId],
    queryFn: () => getReceiptApi(shopId, saleId),
    enabled: Boolean(shopId && saleId),
  });

  const data = query.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2 rounded-[var(--radius-full)] border border-outline-variant bg-surface p-1">
          {(
            [
              { id: '58MM', label: t('receipt.format58') },
              { id: '80MM', label: t('receipt.format80') },
              { id: 'A4', label: t('receipt.formatA4') },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFormat(opt.id)}
              className={cn(
                'cursor-pointer rounded-[var(--radius-full)] px-3 py-1.5 text-xs font-medium transition-colors',
                format === opt.id
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <Link to={`${prefix}/sales/${saleId}`}>
            <Button variant="secondary" size="sm" leftIcon="arrow_back">
              {t('actions.backToBill')}
            </Button>
          </Link>
          <Button variant="primary" size="sm" leftIcon="print" onClick={() => window.print()}>
            {t('actions.sendToPrinter')}
          </Button>
        </div>
      </div>

      {query.isLoading && <LoadingState variant="skeleton" rows={5} />}
      {query.isError && (
        <ErrorState
          description={query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
          onRetry={() => void query.refetch()}
        />
      )}

      {data && (
        <div
          className={cn(
            'mx-auto rounded-[var(--radius-lg)] border border-outline-variant bg-white p-6 text-black shadow-[var(--shadow-card)] print:border-0 print:shadow-none',
            format === '58MM' && 'max-w-[260px] font-mono text-[10px]',
            format === '80MM' && 'max-w-[340px] font-mono text-xs',
            format === 'A4' && 'max-w-3xl font-sans text-sm',
          )}
        >
          <div className="flex flex-col items-center gap-1 border-b border-dashed border-black/30 pb-3 text-center">
            <BrandMark variant="receipt" size="md" />
            <p className="text-sm font-bold uppercase tracking-wide">
              {data.invoice.shopSnapshot.name}
            </p>
            <p>
              {data.invoice.shopSnapshot.address}, {data.invoice.shopSnapshot.city}
            </p>
            {data.invoice.shopSnapshot.gstin && <p>GSTIN: {data.invoice.shopSnapshot.gstin}</p>}
            <p>Ph: +91 {data.invoice.shopSnapshot.phone}</p>
          </div>

          <div className="space-y-0.5 border-b border-dashed border-black/30 py-2">
            <div className="flex justify-between">
              <span>Bill: {data.invoice.invoiceNumber}</span>
              <span>{formatDateTimeIST(data.invoice.issuedAt, locale)}</span>
            </div>
            <div className="flex justify-between">
              <span>Cust: {data.sale.customerSnapshot.name}</span>
              <span>Cashier: {data.sale.cashierName}</span>
            </div>
          </div>

          <div className="border-b border-dashed border-black/30 py-2">
            <div className="mb-1 flex justify-between font-bold">
              <span>{t('labels.item')}</span>
              <span>{t('receipt.qtyRateAmt')}</span>
            </div>
            {data.sale.items.map((item) => (
              <div key={item.lineId} className="mb-1">
                <p className="font-medium">{item.name}</p>
                <div className="flex justify-between tabular-nums">
                  <span>
                    {formatIndianNumber(item.quantity, locale)}×
                    {formatInrFromPaise(item.unitPriceMinor, locale)}
                    {item.lineDiscountMinor > 0
                      ? ` (−${formatInrFromPaise(item.lineDiscountMinor, locale)})`
                      : ''}
                  </span>
                  <span>{formatInrFromPaise(item.lineTotalMinor, locale)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-0.5 border-b border-dashed border-black/30 py-2 tabular-nums">
            <div className="flex justify-between">
              <span>{t('labels.subtotal')}</span>
              <span>{formatInrFromPaise(data.sale.subtotalMinor, locale)}</span>
            </div>
            {data.sale.totalDiscountMinor > 0 && (
              <div className="flex justify-between">
                <span>{t('labels.totalDiscounts')}</span>
                <span>−{formatInrFromPaise(data.sale.totalDiscountMinor, locale)}</span>
              </div>
            )}
            {data.sale.totalCgstMinor > 0 && (
              <div className="flex justify-between">
                <span>CGST</span>
                <span>{formatInrFromPaise(data.sale.totalCgstMinor, locale)}</span>
              </div>
            )}
            {data.sale.totalSgstMinor > 0 && (
              <div className="flex justify-between">
                <span>SGST</span>
                <span>{formatInrFromPaise(data.sale.totalSgstMinor, locale)}</span>
              </div>
            )}
            {data.sale.totalIgstMinor > 0 && (
              <div className="flex justify-between">
                <span>IGST</span>
                <span>{formatInrFromPaise(data.sale.totalIgstMinor, locale)}</span>
              </div>
            )}
            {data.sale.roundOffMinor !== 0 && (
              <div className="flex justify-between">
                <span>{t('labels.roundOff')}</span>
                <span>
                  {data.sale.roundOffMinor > 0 ? '+' : ''}
                  {formatInrFromPaise(data.sale.roundOffMinor, locale)}
                </span>
              </div>
            )}
            <div className="flex justify-between pt-1 text-sm font-bold">
              <span>{t('receipt.grandTotal')}</span>
              <span>{formatInrFromPaise(data.sale.grandTotalMinor, locale)}</span>
            </div>
          </div>

          <div className="space-y-0.5 border-b border-dashed border-black/30 py-2">
            {data.payments.map((p) => (
              <div key={p.id} className="flex justify-between tabular-nums">
                <span>
                  {t(`methods.${p.method}`)}
                  {p.verificationSource === 'MANUAL_ENTRY' ? ' (Manual Ref)' : ''}
                </span>
                <span>
                  {p.reference ? `${p.reference} ` : ''}
                  {formatInrFromPaise(p.amountMinor, locale)}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-3 text-center opacity-80">
            <p>{t('receipt.thankYou')}</p>
            <p className="mt-1">{t('receipt.poweredBy')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
