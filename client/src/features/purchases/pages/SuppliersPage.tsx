import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { INDIAN_STATES, type SupplierDto, type SupplierPaymentTerms } from '@dukaaniq/contracts';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import type { Locale } from '../../../config/env';
import { formatInrFromPaise } from '../../../lib/format';
import { useAuth } from '../../auth/context/authContext';
import {
  archiveSupplierApi,
  createSupplierApi,
  listSuppliersApi,
  updateSupplierApi,
  type DuplicatePhoneWarningDto,
} from '../api/purchasesApi';
import { PurchasesAccessGuard } from '../components/PurchasesAccessGuard';
import { PurchasesSubNav } from '../components/PurchasesSubNav';
import { usePurchasesBasePath } from '../hooks/usePurchasesBasePath';
import { describePurchaseError, parseRupeesToPaise } from '../utils/purchasesUtils';

interface SupplierFormState {
  businessName: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  state: (typeof INDIAN_STATES)[number];
  pincode: string;
  paymentTerms: SupplierPaymentTerms;
  creditPeriodDays: string;
  openingBalanceRupees: string;
  notes: string;
}

const EMPTY_FORM: SupplierFormState = {
  businessName: '',
  contactPerson: '',
  phone: '',
  email: '',
  gstin: '',
  address: '',
  city: '',
  state: 'Maharashtra',
  pincode: '',
  paymentTerms: 'CREDIT',
  creditPeriodDays: '30',
  openingBalanceRupees: '0',
  notes: '',
};

function SuppliersContent() {
  const { t, i18n } = useTranslation('purchases');
  const locale = (i18n.language === 'hi' ? 'hi' : 'en') as Locale;
  const { shopId = '' } = useParams<{ shopId: string }>();
  const base = usePurchasesBasePath();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'suppliers.manage');
  const canReadLedger = hasPermission(shopId, 'purchases.ledger.read');

  const [search, setSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierDto | null>(null);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [phoneWarnings, setPhoneWarnings] = useState<DuplicatePhoneWarningDto[]>([]);
  const [archiveTarget, setArchiveTarget] = useState<SupplierDto | null>(null);

  const suppliersQuery = useQuery({
    queryKey: ['purchases', 'suppliers', shopId, search, includeArchived],
    queryFn: () =>
      listSuppliersApi(shopId, {
        search: search.trim() || undefined,
        includeArchived,
        limit: 50,
      }),
    enabled: Boolean(shopId),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const openingMinor = parseRupeesToPaise(form.openingBalanceRupees);
      if (openingMinor === null) {
        throw new Error(t('supplier.openingBalanceHint'));
      }
      const creditDays = Number.parseInt(form.creditPeriodDays || '0', 10);
      if (editingSupplier) {
        return updateSupplierApi(shopId, editingSupplier.id, {
          businessName: form.businessName.trim(),
          contactPerson: form.contactPerson.trim(),
          phone: form.phone.trim(),
          email: form.email.trim() || undefined,
          gstin: form.gstin.trim() || null,
          address: form.address.trim() || null,
          city: form.city.trim() || null,
          state: form.state,
          pincode: form.pincode.trim() || null,
          paymentTerms: form.paymentTerms,
          creditPeriodDays: Number.isFinite(creditDays) ? creditDays : 30,
          notes: form.notes.trim() || null,
        });
      }
      return createSupplierApi(shopId, {
        businessName: form.businessName.trim(),
        contactPerson: form.contactPerson.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        gstin: form.gstin.trim() || undefined,
        address: form.address.trim() || null,
        city: form.city.trim() || null,
        state: form.state,
        pincode: form.pincode.trim() || null,
        paymentTerms: form.paymentTerms,
        creditPeriodDays: Number.isFinite(creditDays) ? creditDays : 30,
        creditLimitMinor: null,
        openingBalanceMinor: openingMinor,
        status: 'ACTIVE',
        notes: form.notes.trim() || null,
      });
    },
    onSuccess: (res) => {
      setPhoneWarnings(res.warnings);
      setNotice(editingSupplier ? t('supplier.updatedToast') : t('supplier.createdToast'));
      setFormError(null);
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers', shopId] });
      queryClient.invalidateQueries({ queryKey: ['purchases', 'overview', shopId] });
    },
    onError: (err) => {
      setFormError(describePurchaseError(err, t('common.noData')));
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (supplierId: string) => archiveSupplierApi(shopId, supplierId),
    onSuccess: () => {
      setArchiveTarget(null);
      setNotice(t('supplier.archivedToast'));
      queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers', shopId] });
    },
    onError: (err) => {
      setFormError(describePurchaseError(err, t('common.noData')));
    },
  });

  function openAdd() {
    setEditingSupplier(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(supplier: SupplierDto) {
    setEditingSupplier(supplier);
    setForm({
      businessName: supplier.businessName,
      contactPerson: supplier.contactPerson,
      phone: supplier.phone,
      email: supplier.email ?? '',
      gstin: supplier.gstin ?? '',
      address: supplier.address ?? '',
      city: supplier.city ?? '',
      state: (INDIAN_STATES.includes(supplier.state as (typeof INDIAN_STATES)[number])
        ? supplier.state
        : 'Maharashtra') as (typeof INDIAN_STATES)[number],
      pincode: supplier.pincode ?? '',
      paymentTerms: supplier.paymentTerms,
      creditPeriodDays: String(supplier.creditPeriodDays),
      openingBalanceRupees: String(supplier.openingBalanceMinor / 100),
      notes: supplier.notes ?? '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate();
  }

  const items = suppliersQuery.data?.items ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-on-surface">{t('supplier.directoryTitle')}</h1>
          <p className="text-sm text-on-surface-variant">{t('subtitle')}</p>
        </div>
        {canManage && (
          <Button leftIcon="person_add" size="sm" onClick={openAdd}>
            {t('supplier.addTitle')}
          </Button>
        )}
      </div>

      <PurchasesSubNav />

      {notice && <Alert variant="success">{notice}</Alert>}
      {phoneWarnings.length > 0 && (
        <Alert variant="warning">
          {t('supplier.duplicatePhoneWarning', {
            names: phoneWarnings.map((w) => w.businessName).join(', '),
          })}
        </Alert>
      )}

      <Card className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full sm:max-w-md">
          <Input
            label={t('common.search')}
            placeholder={t('supplier.searchPlaceholder')}
            leadingIcon="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Checkbox
          label={t('supplier.includeArchived')}
          checked={includeArchived}
          onChange={(e) => setIncludeArchived(e.target.checked)}
        />
      </Card>

      {suppliersQuery.isLoading ? (
        <LoadingState label={t('common.loading')} />
      ) : suppliersQuery.isError ? (
        <ErrorState
          title={t('supplier.directoryTitle')}
          description={describePurchaseError(suppliersQuery.error, t('common.noData'))}
          onRetry={() => suppliersQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon="local_shipping"
          title={t('common.noData')}
          description={t('overview.emptyDescription')}
        />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="min-w-full divide-y divide-outline-variant text-sm">
            <thead className="bg-surface-container-low text-left text-xs font-medium text-on-surface-variant">
              <tr>
                <th className="px-4 py-3">{t('supplier.businessName')}</th>
                <th className="px-4 py-3">{t('supplier.contactPerson')}</th>
                <th className="px-4 py-3">{t('supplier.gstin')}</th>
                <th className="px-4 py-3 text-right">{t('supplier.totalPurchases')}</th>
                <th className="px-4 py-3 text-right">{t('supplier.outstanding')}</th>
                <th className="px-4 py-3">{t('common.status')}</th>
                <th className="px-4 py-3 text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {items.map((sup) => (
                <tr key={sup.id} className="hover:bg-surface-container-low/50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-on-surface">{sup.businessName}</div>
                    <div className="text-xs text-on-surface-variant">
                      {sup.city ? `${sup.city}, ` : ''}
                      {sup.state}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{sup.contactPerson}</div>
                    <div className="font-mono text-xs text-on-surface-variant">{sup.phone}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-on-surface-variant">
                    {sup.gstin ?? '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatInrFromPaise(sup.totalPurchasesMinor, locale)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">
                    {formatInrFromPaise(sup.outstandingMinor, locale)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        sup.isArchived
                          ? 'default'
                          : sup.status === 'ON_HOLD'
                            ? 'warning'
                            : 'success'
                      }
                    >
                      {t(`supplier.statuses.${sup.status}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-1.5">
                      {canReadLedger && (
                        <Link to={`${base}/suppliers/${sup.id}/ledger`}>
                          <Button variant="ghost" size="sm">
                            {t('supplier.viewLedger')}
                          </Button>
                        </Link>
                      )}
                      {canManage && !sup.isArchived && (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => openEdit(sup)}>
                            {t('common.edit')}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setArchiveTarget(sup)}>
                            {t('common.archive')}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingSupplier ? t('supplier.editTitle') : t('supplier.addTitle')}
        size="lg"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && <Alert variant="error">{formError}</Alert>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={`${t('supplier.businessName')} *`}
              required
              value={form.businessName}
              onChange={(e) => setForm({ ...form, businessName: e.target.value })}
            />
            <Input
              label={`${t('supplier.contactPerson')} *`}
              required
              value={form.contactPerson}
              onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
            />
            <Input
              label={`${t('supplier.phone')} *`}
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <Input
              label={t('supplier.gstin')}
              monospace
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
            />
            <Select
              label={t('supplier.state')}
              value={form.state}
              onChange={(e) =>
                setForm({ ...form, state: e.target.value as (typeof INDIAN_STATES)[number] })
              }
              options={INDIAN_STATES.map((s) => ({ value: s, label: s }))}
            />
            <Input
              label={t('supplier.city')}
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            />
            <Select
              label={t('supplier.paymentTerms')}
              value={form.paymentTerms}
              onChange={(e) =>
                setForm({ ...form, paymentTerms: e.target.value as SupplierPaymentTerms })
              }
              options={[
                { value: 'CREDIT', label: t('supplier.terms.CREDIT') },
                { value: 'COD', label: t('supplier.terms.COD') },
                { value: 'ADVANCE', label: t('supplier.terms.ADVANCE') },
              ]}
            />
            <Input
              label={t('supplier.creditDays')}
              type="number"
              min={0}
              max={365}
              value={form.creditPeriodDays}
              onChange={(e) => setForm({ ...form, creditPeriodDays: e.target.value })}
            />
            {!editingSupplier && (
              <Input
                label={t('supplier.openingBalance')}
                hint={t('supplier.openingBalanceHint')}
                value={form.openingBalanceRupees}
                onChange={(e) => setForm({ ...form, openingBalanceRupees: e.target.value })}
              />
            )}
            <Input
              label={t('supplier.email')}
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <Input
            label={t('common.notes')}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={saveMutation.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        title={t('supplier.archiveTitle')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setArchiveTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={archiveMutation.isPending}
              onClick={() => archiveTarget && archiveMutation.mutate(archiveTarget.id)}
            >
              {t('common.archive')}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-on-surface-variant">
          {t('supplier.archiveConfirm', { name: archiveTarget?.businessName ?? '' })}
        </p>
      </Modal>
    </div>
  );
}

export function SuppliersPage() {
  return (
    <PurchasesAccessGuard permission="purchases.read">
      <SuppliersContent />
    </PurchasesAccessGuard>
  );
}
