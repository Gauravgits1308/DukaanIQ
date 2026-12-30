import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Icon } from '../../../components/ui/Icon';
import { useAuth } from '../../auth/context/authContext';
import { formatDateTimeIST, formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { getSaleDetailsApi } from '../api/posApi';
import { PosSubNav } from '../components/PosSubNav';
import { usePosPanelPrefix } from '../hooks/usePosBasePath';

export function SaleDetailInvoicePage() {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '', saleId = '' } = useParams<{ shopId: string; saleId: string }>();
  const [searchParams] = useSearchParams();
  const isNew = searchParams.get('new') === '1';
  const isReplayed = searchParams.get('replayed') === '1';
  const prefix = usePosPanelPrefix();
  const { hasPermission } = useAuth();
  const canReturn = hasPermission(shopId, 'pos.returns.create');

  const query = useQuery({
    queryKey: ['pos', shopId, 'sale', saleId],
    queryFn: () => getSaleDetailsApi(shopId, saleId),
    enabled: Boolean(shopId && saleId),
  });

  const data = query.data;
  const sale = data?.sale;
  const invoice = data?.invoice;
  const immediatePaidMinor = (data?.payments ?? [])
    .filter((p) => p.method !== 'CREDIT' && p.status === 'SUCCEEDED')
    .reduce((sum, p) => sum + p.amountMinor, 0);
  const creditMinor = (data?.payments ?? [])
    .filter((p) => p.method === 'CREDIT' && p.status !== 'FAILED')
    .reduce((sum, p) => sum + p.amountMinor, 0);
  const showPaymentSplitBreakdown = sale !== undefined && creditMinor > 0;
  const successBannerKey =
    creditMinor > 0 && immediatePaidMinor === 0
      ? 'invoice.creditSuccessBanner'
      : creditMinor > 0 && immediatePaidMinor > 0
        ? 'invoice.partialSuccessBanner'
        : 'invoice.successBanner';

  const whatsappText = sale
    ? encodeURIComponent(
        `${invoice?.shopSnapshot.name ?? 'DukaanIQ'}\nBill: ${sale.invoiceNumber}\nTotal: ${formatInrFromPaise(sale.grandTotalMinor, 'en')}\nThank you for shopping!`,
      )
    : '';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            {t('invoice.pageTitle')}
          </h1>
          <p className="mt-1 font-mono text-xs text-on-surface-variant">
            {sale?.invoiceNumber ?? saleId}
          </p>
        </div>
        <Link to={`${prefix}/pos`}>
          <Button variant="primary" size="sm" leftIcon="add">
            {t('actions.createNewBill')}
          </Button>
        </Link>
      </div>

      <PosSubNav />

      {query.isLoading && <LoadingState variant="skeleton" rows={5} />}
      {query.isError && (
        <ErrorState
          description={query.error instanceof Error ? query.error.message : t('errors.loadFailed')}
          onRetry={() => void query.refetch()}
        />
      )}

      {sale && invoice && (
        <>
          {isNew && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-success/30 bg-success-container px-4 py-3 text-on-success-container">
              <div className="flex items-center gap-2.5">
                <Icon name="check_circle" size="md" />
                <div>
                  <p className="text-sm font-semibold">
                    {isReplayed ? t('invoice.replayedBanner') : t(successBannerKey)}
                  </p>
                  <p className="text-xs opacity-90">
                    {invoice.invoiceNumber} • {formatInrFromPaise(sale.grandTotalMinor, locale)} •{' '}
                    {t(`paymentStatuses.${sale.paymentStatus}`)}
                  </p>
                </div>
              </div>
              <Badge variant={sale.paymentStatus === 'PAID' ? 'success' : 'warning'}>
                {t(`paymentStatuses.${sale.paymentStatus}`)}
              </Badge>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Link to={`${prefix}/sales/${sale.id}/receipt`}>
              <Button variant="secondary" size="sm" leftIcon="print">
                {t('actions.printReceipt')}
              </Button>
            </Link>
            <a
              href={`https://wa.me/${sale.customerSnapshot.phone ? `91${sale.customerSnapshot.phone}` : ''}?text=${whatsappText}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Button variant="secondary" size="sm" leftIcon="share">
                {t('actions.shareWhatsapp')}
              </Button>
            </a>
            {canReturn && sale.status !== 'VOIDED' && sale.status !== 'RETURNED' && (
              <Link to={`${prefix}/returns?saleId=${sale.id}`}>
                <Button variant="secondary" size="sm" leftIcon="assignment_return">
                  {t('actions.return')}
                </Button>
              </Link>
            )}
            <Link to={`${prefix}/sales`}>
              <Button variant="ghost" size="sm">
                {t('actions.viewAllTransactions')}
              </Button>
            </Link>
          </div>

          <Card className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant pb-4">
              <div>
                <h2 className="text-lg font-bold text-on-surface">{invoice.shopSnapshot.name}</h2>
                <p className="text-xs text-on-surface-variant">
                  {invoice.shopSnapshot.address}, {invoice.shopSnapshot.city},{' '}
                  {invoice.shopSnapshot.state} - {invoice.shopSnapshot.pincode}
                </p>
                <p className="text-xs text-on-surface-variant">
                  {invoice.shopSnapshot.gstin ? `GSTIN: ${invoice.shopSnapshot.gstin} • ` : ''}
                  Ph: +91 {invoice.shopSnapshot.phone}
                </p>
              </div>
              <div className="text-right">
                <Badge variant="outline">
                  {invoice.documentType === 'TAX_INVOICE'
                    ? t('invoice.taxInvoice')
                    : t('invoice.billOfSupply')}
                </Badge>
                <p className="mt-1 font-mono text-base font-bold text-on-surface">
                  {invoice.invoiceNumber}
                </p>
                <p className="text-[11px] text-on-surface-variant">
                  {formatDateTimeIST(invoice.issuedAt, locale)} • {t('labels.cashier')}:{' '}
                  {sale.cashierName}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3.5 text-xs sm:grid-cols-2">
              <div>
                <p className="font-medium text-on-surface-variant">{t('invoice.billedTo')}</p>
                <p className="font-semibold text-on-surface">{sale.customerSnapshot.name}</p>
                {sale.customerSnapshot.phone && <p>+91 {sale.customerSnapshot.phone}</p>}
                {sale.customerSnapshot.gstin && (
                  <p className="font-mono">GSTIN: {sale.customerSnapshot.gstin}</p>
                )}
              </div>
              <div className="sm:text-right">
                <p className="font-medium text-on-surface-variant">{t('invoice.paymentDetails')}</p>
                {data.payments.map((p) => (
                  <p key={p.id} className="tabular-nums">
                    {t(`methods.${p.method}`)} • {formatInrFromPaise(p.amountMinor, locale)}
                    {p.reference ? ` • Ref ${p.reference}` : ''} •{' '}
                    <span className="font-semibold">{t(`paymentStatuses.${p.status}`)}</span>
                  </p>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-outline-variant text-on-surface-variant">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{t('labels.item')}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t('labels.qty')}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t('labels.rate')}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t('labels.discShort')}</th>
                    <th className="py-2 pr-3 text-right font-medium">GST</th>
                    <th className="py-2 text-right font-medium">{t('labels.amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/60">
                  {sale.items.map((item) => (
                    <tr key={item.lineId}>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-on-surface">{item.name}</p>
                        <p className="font-mono text-[11px] text-on-surface-variant">
                          {item.hsnCode ? `HSN ${item.hsnCode} • ` : ''}
                          {item.gstPercent}% GST
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {formatIndianNumber(item.quantity, locale)} {item.unitCode}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {formatInrFromPaise(item.unitPriceMinor, locale)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {formatInrFromPaise(
                          item.lineDiscountMinor + item.allocatedBillDiscountMinor,
                          locale,
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {formatInrFromPaise(
                          item.cgstMinor + item.sgstMinor + item.igstMinor,
                          locale,
                        )}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                        {formatInrFromPaise(item.lineTotalMinor, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-outline-variant pt-4 md:grid-cols-2">
              <div className="rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-3 text-xs">
                <p className="mb-2 font-semibold text-on-surface">{t('invoice.gstSummary')}</p>
                {invoice.taxSummaryBySlab.length === 0 ? (
                  <p className="text-on-surface-variant">{t('invoice.noGstCharged')}</p>
                ) : (
                  <div className="space-y-1">
                    {invoice.taxSummaryBySlab.map((slab) => (
                      <div key={slab.gstPercent} className="flex justify-between tabular-nums">
                        <span className="text-on-surface-variant">
                          {slab.gstPercent}% ({t('labels.taxableValue')}{' '}
                          {formatInrFromPaise(slab.taxableMinor, locale)})
                        </span>
                        <span className="font-mono font-medium">
                          {formatInrFromPaise(slab.totalTaxMinor, locale)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-on-surface-variant">{t('labels.subtotal')}</dt>
                  <dd className="font-mono tabular-nums">
                    {formatInrFromPaise(sale.subtotalMinor, locale)}
                  </dd>
                </div>
                {sale.totalDiscountMinor > 0 && (
                  <div className="flex justify-between text-success">
                    <dt>{t('labels.totalDiscounts')}</dt>
                    <dd className="font-mono tabular-nums">
                      −{formatInrFromPaise(sale.totalDiscountMinor, locale)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-on-surface-variant">GST</dt>
                  <dd className="font-mono tabular-nums">
                    {formatInrFromPaise(sale.totalTaxMinor, locale)}
                  </dd>
                </div>
                {sale.roundOffMinor !== 0 && (
                  <div className="flex justify-between">
                    <dt className="text-on-surface-variant">{t('labels.roundOff')}</dt>
                    <dd className="font-mono tabular-nums">
                      {sale.roundOffMinor > 0 ? '+' : ''}
                      {formatInrFromPaise(sale.roundOffMinor, locale)}
                    </dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between border-t border-outline-variant pt-2">
                  <dt className="text-sm font-semibold text-on-surface">
                    {t('invoice.grandTotal')}
                  </dt>
                  <dd className="font-mono text-xl font-bold tabular-nums text-primary">
                    {formatInrFromPaise(sale.grandTotalMinor, locale)}
                  </dd>
                </div>
                {showPaymentSplitBreakdown && (
                  <>
                    <div className="flex justify-between">
                      <dt className="text-on-surface-variant">{t('invoice.paidNow')}</dt>
                      <dd className="font-mono font-medium tabular-nums text-success">
                        {formatInrFromPaise(immediatePaidMinor, locale)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-on-surface-variant">{t('invoice.creditDue')}</dt>
                      <dd className="font-mono font-medium tabular-nums text-warning">
                        {formatInrFromPaise(creditMinor, locale)}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            </div>
          </Card>

          {data.returns.length > 0 && (
            <Alert variant="warning" title={t('invoice.returnsRecordedTitle')}>
              {data.returns.map((r) => (
                <p key={r.id} className="text-xs">
                  {r.returnNumber} • {formatInrFromPaise(r.totalRefundMinor, locale)} •{' '}
                  {r.reasonCode}
                </p>
              ))}
            </Alert>
          )}
        </>
      )}
    </div>
  );
}
