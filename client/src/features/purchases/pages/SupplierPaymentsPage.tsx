import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import type {
  SupplierPaymentDto,
  SupplierPaymentMethod,
  SupplierPaymentType,
} from '@dukaaniq/contracts';
import { StatCard } from '../../../components/data/StatCard';
import { Alert } from '../../../components/feedback/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { formatDateIST, formatInrFromPaise } from '../../../lib/format';
import { useAuth } from '../../auth/context/authContext';
import {
  allocateAdvancePaymentApi,
  createSupplierPaymentApi,
  exportSupplierDuesCsvApi,
  getSupplierDuesApi,
  listPurchaseInvoicesApi,
  listSupplierPaymentsApi,
  listSuppliersApi,
  reverseSupplierPaymentApi,
} from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import {
  describePurchaseError,
  parseRupeesToPaise,
  todayIstIsoDate,
  useStableIdempotencyKey,
} from '../utils/purchasesUtils';

function SupplierPaymentsContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canRecord = hasPermission(shopId, 'purchases.payments.record');
  const canReverse = hasPermission(shopId, 'purchases.payments.reverse'); // Owner-only!
  const { getKey: getPayKey, rotateKey: rotatePayKey } = useStableIdempotencyKey('spay');
  const { getKey: getAllocKey, rotateKey: rotateAllocKey } = useStableIdempotencyKey('alloc');
  const { getKey: getRevKey, rotateKey: rotateRevKey } = useStableIdempotencyKey('rev');

  const [supplierId, setSupplierId] = useState(searchParams.get('supplierId') ?? '');
  const [paymentType, setPaymentType] = useState<SupplierPaymentType>('PARTIAL');
  const [paymentMethod, setPaymentMethod] = useState<SupplierPaymentMethod>('UPI');
  const [amountRupees, setAmountRupees] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIstIsoDate());
  const [referenceNo, setReferenceNo] = useState('');
  const [allocInvoiceId, setAllocInvoiceId] = useState('');
  const [allocRupees, setAllocRupees] = useState('');
  const [notes, setNotes] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [advanceModal, setAdvanceModal] = useState<SupplierPaymentDto | null>(null);
  const [advInvId, setAdvInvId] = useState('');
  const [advRupees, setAdvRupees] = useState('');
  const [reverseModal, setReverseModal] = useState<SupplierPaymentDto | null>(null);
  const [reverseStatus, setReverseStatus] = useState<'REVERSED' | 'BOUNCED'>('REVERSED');
  const [reverseReason, setReverseReason] = useState('');

  const suppliersQuery = useQuery({
    queryKey: ['purchases', 'suppliers', shopId, 'pay'],
    queryFn: () => listSuppliersApi(shopId, { limit: 100 }),
    enabled: Boolean(shopId),
  });
  const invoicesQuery = useQuery({
    queryKey: ['purchases', 'invoices', shopId, 'open'],
    queryFn: () => listPurchaseInvoicesApi(shopId, { status: 'POSTED', limit: 100 }),
    enabled: Boolean(shopId),
  });
  const paymentsQuery = useQuery({
    queryKey: ['purchases', 'payments', shopId],
    queryFn: () => listSupplierPaymentsApi(shopId, { limit: 50 }),
    enabled: Boolean(shopId),
  });
  const duesQuery = useQuery({
    queryKey: ['purchases', 'dues', shopId],
    queryFn: () => getSupplierDuesApi(shopId),
    enabled: Boolean(shopId),
  });

  const openInvoices = (invoicesQuery.data?.items ?? []).filter(
    (inv) => inv.outstandingMinor > 0 && (!supplierId || inv.supplierId === supplierId),
  );

  const paymentMutation = useMutation({
    mutationFn: async () => {
      if (!supplierId) throw new Error(t('common.selectSupplier'));
      const amountMinor = parseRupeesToPaise(amountRupees);
      if (amountMinor === null || amountMinor <= 0) throw new Error(t('payment.amount'));
      const allocations = [];
      if (paymentType !== 'ADVANCE' && allocInvoiceId) {
        const allocMinor = parseRupeesToPaise(allocRupees);
        if (allocMinor === null || allocMinor <= 0) throw new Error(t('payment.allocateAmount'));
        if (allocMinor > amountMinor) throw new Error(t('payment.overAllocatedError'));
        allocations.push({ invoiceId: allocInvoiceId, amountMinor: allocMinor });
      }
      return createSupplierPaymentApi(
        shopId,
        {
          supplierId,
          paymentType,
          paymentMethod,
          amountMinor,
          paymentDate,
          referenceNo: referenceNo.trim() || null,
          allocations,
          notes: notes.trim() || null,
          idempotencyKey: getPayKey(),
        },
        getPayKey(),
      );
    },
    onSuccess: (res) => {
      rotatePayKey();
      setNotice(
        t('payment.savedToast', { voucher: res.payment.voucherNumber }) +
          (res.replayed ? ` (${t('common.replayedNotice')})` : ''),
      );
      setError(null);
      setAmountRupees('');
      setReferenceNo('');
      setAllocInvoiceId('');
      setAllocRupees('');
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  const allocateAdvanceMutation = useMutation({
    mutationFn: async () => {
      if (!advanceModal) throw new Error('No payment');
      const amt = parseRupeesToPaise(advRupees);
      if (!advInvId || amt === null || amt <= 0) throw new Error(t('payment.allocateAmount'));
      return allocateAdvancePaymentApi(
        shopId,
        advanceModal.id,
        { allocations: [{ invoiceId: advInvId, amountMinor: amt }], idempotencyKey: getAllocKey() },
        getAllocKey(),
      );
    },
    onSuccess: (res) => {
      rotateAllocKey();
      setNotice(
        t('payment.allocatedToast') + (res.replayed ? ` (${t('common.replayedNotice')})` : ''),
      );
      setAdvanceModal(null);
      setAdvInvId('');
      setAdvRupees('');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  const reverseMutation = useMutation({
    mutationFn: async () => {
      if (!reverseModal) throw new Error('No payment');
      if (reverseReason.trim().length < 3) throw new Error(t('common.requiredReason'));
      const revKey = getRevKey();
      return reverseSupplierPaymentApi(
        shopId,
        reverseModal.id,
        {
          status: reverseStatus,
          reason: reverseReason.trim(),
          idempotencyKey: revKey,
        },
        revKey,
      );
    },
    onSuccess: () => {
      rotateRevKey();
      setNotice(t('payment.reversedToast'));
      setReverseModal(null);
      setReverseReason('');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
    },
    onError: (err) => setError(describePurchaseError(err, t('common.noData'))),
  });

  async function handleExportCsv() {
    try {
      const csv = await exportSupplierDuesCsvApi(shopId);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'supplier-dues.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(describePurchaseError(err, t('common.noData')));
    }
  }

  const dues = duesQuery.data;
  const payments = paymentsQuery.data?.items ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-on-surface">{t('payment.title')}</h1>
          <p className="text-sm text-on-surface-variant">{t('payment.duesTitle')}</p>
        </div>
        <Button variant="secondary" size="sm" leftIcon="download" onClick={handleExportCsv}>
          {t('payment.exportDues')}
        </Button>
      </div>

      <PurchasesSubNav />

      <Alert variant="warning">{t('payment.manualNotice')}</Alert>
      {notice && <Alert variant="success">{notice}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t('payment.bucket0to30')}
          value={dues ? formatInrFromPaise(dues.agingBuckets.days0to30Minor, locale) : '—'}
          loading={duesQuery.isLoading}
        />
        <StatCard
          label={t('payment.bucket31to60')}
          value={dues ? formatInrFromPaise(dues.agingBuckets.days31to60Minor, locale) : '—'}
          deltaTone="negative"
          loading={duesQuery.isLoading}
        />
        <StatCard
          label={t('payment.bucket61to90')}
          value={dues ? formatInrFromPaise(dues.agingBuckets.days61to90Minor, locale) : '—'}
          deltaTone="negative"
          loading={duesQuery.isLoading}
        />
        <StatCard
          label={t('payment.bucket90Plus')}
          value={dues ? formatInrFromPaise(dues.agingBuckets.days90PlusMinor, locale) : '—'}
          deltaTone="negative"
          loading={duesQuery.isLoading}
        />
      </div>

      {canRecord && (
        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>{t('payment.recordTitle')}</CardTitle>
          </CardHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label={t('common.supplier')}
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                setAllocInvoiceId('');
              }}
              options={[
                { value: '', label: t('common.selectSupplier') },
                ...(suppliersQuery.data?.items ?? []).map((s) => ({
                  value: s.id,
                  label: `${s.businessName} (${formatInrFromPaise(s.outstandingMinor, locale)})`,
                })),
              ]}
            />
            <Select
              label={t('payment.paymentType')}
              value={paymentType}
              onChange={(e) => setPaymentType(e.target.value as SupplierPaymentType)}
              options={[
                { value: 'PARTIAL', label: t('payment.types.PARTIAL') },
                { value: 'FULL', label: t('payment.types.FULL') },
                { value: 'ADVANCE', label: t('payment.types.ADVANCE') },
              ]}
            />
            <Select
              label={t('payment.paymentMethod')}
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as SupplierPaymentMethod)}
              options={[
                { value: 'UPI', label: t('payment.methods.UPI') },
                { value: 'CASH', label: t('payment.methods.CASH') },
                { value: 'BANK_TRANSFER', label: t('payment.methods.BANK_TRANSFER') },
                { value: 'CHEQUE', label: t('payment.methods.CHEQUE') },
                { value: 'OTHER', label: t('payment.methods.OTHER') },
              ]}
            />
            <Input
              label={`${t('payment.amount')} *`}
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
            />
            <Input
              label={t('payment.paymentDate')}
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
            <Input
              label={t('payment.referenceNo')}
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
            />
            {paymentType !== 'ADVANCE' && (
              <>
                <Select
                  label={t('payment.allocateTitle')}
                  value={allocInvoiceId}
                  onChange={(e) => setAllocInvoiceId(e.target.value)}
                  options={[
                    { value: '', label: t('common.optional') },
                    ...openInvoices.map((inv) => ({
                      value: inv.id,
                      label: `${inv.supplierInvoiceNo} — ${formatInrFromPaise(inv.outstandingMinor, locale)}`,
                    })),
                  ]}
                />
                <Input
                  label={t('payment.allocateAmount')}
                  value={allocRupees}
                  onChange={(e) => setAllocRupees(e.target.value)}
                />
              </>
            )}
            <Input
              label={t('common.notes')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <div className="flex justify-end">
            <Button loading={paymentMutation.isPending} onClick={() => paymentMutation.mutate()}>
              {t('payment.submitPayment')}
            </Button>
          </div>
        </Card>
      )}

      {dues && dues.invoiceDetails.length > 0 && (
        <Card className="p-0">
          <CardHeader className="px-4 pt-4">
            <CardTitle>{t('payment.duesTitle')}</CardTitle>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-outline-variant text-sm">
              <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
                <tr>
                  <th className="px-4 py-2.5">{t('invoice.supplierInvoiceNo')}</th>
                  <th className="px-4 py-2.5">{t('payment.dueDateLabel')}</th>
                  <th className="px-4 py-2.5 text-right">{t('payment.daysPastDueLabel')}</th>
                  <th className="px-4 py-2.5 text-right">{t('payment.invoiceAgeLabel')}</th>
                  <th className="px-4 py-2.5 text-right">{t('invoice.outstanding')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {dues.invoiceDetails.map((d) => (
                  <tr key={d.invoiceId}>
                    <td className="px-4 py-2.5 font-mono">{d.supplierInvoiceNo}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {formatDateIST(d.dueDate, locale)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{d.daysPastDue}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{d.invoiceAgeDays}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatInrFromPaise(d.outstandingMinor, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="p-0">
        <CardHeader className="px-4 pt-4">
          <CardTitle>{t('payment.historyTitle')}</CardTitle>
        </CardHeader>
        {payments.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-on-surface-variant">{t('payment.noPayments')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-outline-variant text-sm">
              <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
                <tr>
                  <th className="px-4 py-2.5">Voucher #</th>
                  <th className="px-4 py-2.5">{t('common.supplier')}</th>
                  <th className="px-4 py-2.5">{t('payment.paymentMethod')}</th>
                  <th className="px-4 py-2.5">{t('common.status')}</th>
                  <th className="px-4 py-2.5 text-right">{t('common.amount')}</th>
                  <th className="px-4 py-2.5 text-right">{t('supplier.advance')}</th>
                  <th className="px-4 py-2.5 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-medium">{p.voucherNumber}</div>
                      <div className="font-mono text-xs text-on-surface-variant">
                        {formatDateIST(p.paymentDate, locale)}
                        {p.referenceNo ? ` · ${p.referenceNo}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">{p.supplierName}</td>
                    <td className="px-4 py-2.5 text-xs">
                      {t(`payment.methods.${p.paymentMethod}`)}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        variant={
                          p.status === 'REVERSED' || p.status === 'BOUNCED' ? 'error' : 'default'
                        }
                      >
                        {t(`payment.statuses.${p.status}`)}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatInrFromPaise(p.amountMinor, locale)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      {formatInrFromPaise(p.unallocatedAdvanceMinor, locale)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex justify-end gap-1.5">
                        {canRecord &&
                          p.unallocatedAdvanceMinor > 0 &&
                          p.status !== 'REVERSED' &&
                          p.status !== 'BOUNCED' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                rotateAllocKey();
                                setAdvInvId('');
                                setAdvRupees('');
                                setAdvanceModal(p);
                              }}
                            >
                              {t('payment.allocateAdvanceBtn')}
                            </Button>
                          )}
                        {canReverse && p.status !== 'REVERSED' && p.status !== 'BOUNCED' && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => {
                              setReverseReason('');
                              setReverseModal(p);
                            }}
                          >
                            {t('payment.reverseAction')}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(advanceModal)}
        onClose={() => setAdvanceModal(null)}
        title={t('payment.allocateAdvanceTitle')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdvanceModal(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              loading={allocateAdvanceMutation.isPending}
              onClick={() => allocateAdvanceMutation.mutate()}
            >
              {t('payment.confirmAllocation')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-on-surface-variant">
            {t('supplier.advance')}:{' '}
            {advanceModal ? formatInrFromPaise(advanceModal.unallocatedAdvanceMinor, locale) : '—'}
          </p>
          <Select
            label={t('invoice.listTitle')}
            value={advInvId}
            onChange={(e) => setAdvInvId(e.target.value)}
            options={[
              { value: '', label: t('common.optional') },
              ...(invoicesQuery.data?.items ?? [])
                .filter(
                  (i) =>
                    i.outstandingMinor > 0 &&
                    (!advanceModal || i.supplierId === advanceModal.supplierId),
                )
                .map((i) => ({
                  value: i.id,
                  label: `${i.supplierInvoiceNo} — ${formatInrFromPaise(i.outstandingMinor, locale)}`,
                })),
            ]}
          />
          <Input
            label={t('payment.allocateAmount')}
            value={advRupees}
            onChange={(e) => setAdvRupees(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(reverseModal)}
        onClose={() => setReverseModal(null)}
        title={t('payment.reverseConfirmTitle')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReverseModal(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={reverseMutation.isPending}
              onClick={() => reverseMutation.mutate()}
            >
              {t('payment.reverseAction')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-on-surface-variant">{t('payment.reverseWarning')}</p>
          <Select
            label={t('payment.reverseStatus')}
            value={reverseStatus}
            onChange={(e) => setReverseStatus(e.target.value as 'REVERSED' | 'BOUNCED')}
            options={[
              { value: 'REVERSED', label: t('payment.statuses.REVERSED') },
              { value: 'BOUNCED', label: t('payment.statuses.BOUNCED') },
            ]}
          />
          <Input
            label={t('common.reason')}
            required
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}

export function SupplierPaymentsPage() {
  return (
    <PurchasesAccessGuard permission="purchases.read">
      <SupplierPaymentsContent />
    </PurchasesAccessGuard>
  );
}
