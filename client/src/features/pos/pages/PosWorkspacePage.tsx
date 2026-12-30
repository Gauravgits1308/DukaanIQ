import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router';
import {
  INDIAN_STATES,
  type BillCalculationResultDto,
  type DiscountInput,
  type PaymentTenderInput,
  type PosCustomerSnapshot,
  type PosProductDto,
} from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Icon } from '../../../components/ui/Icon';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Select } from '../../../components/ui/Select';
import { useAuth } from '../../auth/context/authContext';
import { CustomerPicker } from '../../customers/components/CustomerPicker';
import { listCategoriesApi } from '../../inventory/api/inventoryApi';
import { ApiClientError } from '../../../lib/apiClient';
import { cn } from '../../../lib/cn';
import { formatIndianNumber, formatInrFromPaise } from '../../../lib/format';
import { formatPaiseForInput, parseRupeesToPaise } from '../../../lib/money';
import {
  checkoutSaleApi,
  createHeldBillApi,
  findPosProductByBarcodeApi,
  generateIdempotencyKey,
  listHeldBillsApi,
  listPosProductsApi,
  previewCheckoutApi,
  type ResumedHeldBill,
} from '../api/posApi';
import { PaymentModal } from '../components/PaymentModal';
import { PosSubNav } from '../components/PosSubNav';
import { usePosPanelPrefix } from '../hooks/usePosBasePath';

interface CartLine {
  productId: string;
  name: string;
  sku: string;
  unitCode: string;
  allowFractional: boolean;
  unitPriceMinor: number;
  gstPercent: number;
  currentStock: number;
  quantity: number;
  lineDiscountRupees: string;
}

function toFlatDiscount(rupees: string): DiscountInput | undefined {
  const paise = parseRupeesToPaise(rupees);
  return paise !== null && paise > 0 ? { type: 'FLAT', amountMinor: paise } : undefined;
}

export function PosWorkspacePage() {
  const { t, i18n } = useTranslation('pos');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { shopId = '' } = useParams<{ shopId: string }>();
  const prefix = usePosPanelPrefix();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canDiscount = hasPermission(shopId, 'pos.discount.apply');
  const canHold = hasPermission(shopId, 'pos.bill.hold');
  const canReadCustomers = hasPermission(shopId, 'customers.read');
  const canSellCredit = hasPermission(shopId, 'customers.credit.sell');

  const searchRef = useRef<HTMLInputElement>(null);
  const submitLockRef = useRef(false);
  const pendingKeyRef = useRef<string | null>(null);
  const lastFingerprintRef = useRef('');

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [billDiscountType, setBillDiscountType] = useState<'FLAT' | 'PERCENT'>('FLAT');
  const [billDiscountValue, setBillDiscountValue] = useState('');
  const [gstMode, setGstMode] = useState<'INCLUSIVE' | 'EXCLUSIVE'>('INCLUSIVE');
  const [enableRoundOff, setEnableRoundOff] = useState(false);
  const [customer, setCustomer] = useState<PosCustomerSnapshot>({ name: 'Walk-in Customer' });

  const [preview, setPreview] = useState<BillCalculationResultDto | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [holdModalOpen, setHoldModalOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState('');
  const [holdSaving, setHoldSaving] = useState(false);

  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    variant: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['inventory', shopId, 'categories'],
    queryFn: () => listCategoriesApi(shopId),
    enabled: Boolean(shopId),
  });

  const productsQuery = useQuery({
    queryKey: ['pos', shopId, 'products', { search, categoryId }],
    queryFn: () =>
      listPosProductsApi(shopId, {
        search: search.trim() || undefined,
        categoryId: categoryId || undefined,
        limit: 60,
      }),
    enabled: Boolean(shopId),
  });

  const heldBillsQuery = useQuery({
    queryKey: ['pos', shopId, 'held-bills'],
    queryFn: () => listHeldBillsApi(shopId),
    enabled: Boolean(shopId),
  });

  // Restore resumed held bill passed via router state
  useEffect(() => {
    const state = location.state as { resumedHeldBill?: ResumedHeldBill } | null;
    if (!state?.resumedHeldBill) return;
    const resumed = state.resumedHeldBill;
    const priceChangedItems: string[] = [];
    const unavailableItems: string[] = [];

    const restoredLines: CartLine[] = [];
    for (const item of resumed.items) {
      if (!item.available) {
        unavailableItems.push(item.name);
        continue;
      }
      if (item.priceChanged) {
        priceChangedItems.push(item.name);
      }
      restoredLines.push({
        productId: item.productId,
        name: item.name,
        sku: item.sku,
        unitCode: 'unit',
        allowFractional: true,
        unitPriceMinor: item.currentUnitPriceMinor,
        gstPercent: 0,
        currentStock: item.currentStock,
        quantity: item.quantity,
        lineDiscountRupees:
          item.lineDiscount?.type === 'FLAT' && item.lineDiscount.amountMinor
            ? formatPaiseForInput(item.lineDiscount.amountMinor)
            : '',
      });
    }

    setCart(restoredLines);
    setCustomer({
      name: resumed.customerSnapshot.name,
      phone: resumed.customerSnapshot.phone ?? undefined,
      state: (resumed.customerSnapshot.state as PosCustomerSnapshot['state']) ?? undefined,
      gstin: resumed.customerSnapshot.gstin ?? undefined,
    });
    if (resumed.gstMode) setGstMode(resumed.gstMode);
    if (priceChangedItems.length || unavailableItems.length) {
      setStaleNotice(
        t('held.resumedWarnings', {
          priceChanged: priceChangedItems.join(', ') || '—',
          unavailable: unavailableItems.join(', ') || '—',
        }),
      );
    }
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate, t]);

  const billDiscountInput: DiscountInput | undefined = useMemo(() => {
    if (!canDiscount) return undefined;
    const scaled = parseRupeesToPaise(billDiscountValue);
    if (scaled === null || scaled <= 0) return undefined;
    if (billDiscountType === 'FLAT') {
      return { type: 'FLAT', amountMinor: scaled };
    }
    const bps = Math.min(10000, scaled);
    return bps > 0 ? { type: 'PERCENT', basisPoints: bps } : undefined;
  }, [billDiscountType, billDiscountValue, canDiscount]);

  // Reset checkout idempotency key whenever cart/discount/gstMode/roundOff/customer changes.
  const payloadFingerprint = JSON.stringify({
    cart: cart.map((c) => [c.productId, c.quantity, c.lineDiscountRupees]),
    billDiscountInput,
    gstMode,
    enableRoundOff,
    customer,
  });
  if (lastFingerprintRef.current !== payloadFingerprint) {
    lastFingerprintRef.current = payloadFingerprint;
    pendingKeyRef.current = null;
  }

  // Server-authoritative bill preview (never calculate final payable/GST independently!)
  useEffect(() => {
    if (cart.length === 0 || !shopId) {
      setPreview(null);
      setPreviewError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const calc = await previewCheckoutApi(shopId, {
          items: cart.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            lineDiscount: canDiscount ? toFlatDiscount(line.lineDiscountRupees) : undefined,
          })),
          billDiscount: billDiscountInput,
          gstMode,
          customer: {
            id: customer.id || null,
            name: customer.name || 'Walk-in Customer',
            phone: customer.phone || null,
            state: customer.state || null,
            gstin: customer.gstin || null,
          },
          enableRoundOff,
        });
        if (!cancelled) {
          setPreview(calc);
        }
      } catch (err) {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(err instanceof Error ? err.message : t('errors.previewFailed'));
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [billDiscountInput, canDiscount, cart, customer, enableRoundOff, gstMode, shopId, t]);

  const addProductToCart = useCallback(
    (product: PosProductDto) => {
      if (product.currentStock <= 0) {
        setToast({ variant: 'error', message: t('errors.outOfStock', { name: product.name }) });
        return;
      }
      setCart((prev) => {
        const existing = prev.find((l) => l.productId === product.id);
        if (existing) {
          const nextQty = existing.quantity + 1;
          if (nextQty > product.currentStock) {
            setToast({
              variant: 'warning',
              message: t('errors.maxStockReached', { stock: product.currentStock }),
            });
            return prev;
          }
          return prev.map((l) =>
            l.productId === product.id
              ? { ...l, quantity: nextQty, currentStock: product.currentStock }
              : l,
          );
        }
        return [
          ...prev,
          {
            productId: product.id,
            name: product.name,
            sku: product.sku,
            unitCode: product.unitCode,
            allowFractional: product.allowFractional,
            unitPriceMinor: product.sellingPriceMinor,
            gstPercent: product.gstPercent,
            currentStock: product.currentStock,
            quantity: 1,
            lineDiscountRupees: '',
          },
        ];
      });
      setStaleNotice(null);
    },
    [t],
  );

  const handleSearchEnter = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const query = search.trim();
    if (!query) return;

    try {
      const product = await findPosProductByBarcodeApi(shopId, query);
      addProductToCart(product);
      setSearch('');
      setToast({ variant: 'success', message: t('messages.addedToCart', { name: product.name }) });
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'BARCODE_NOT_FOUND') {
        const matches = productsQuery.data ?? [];
        if (matches.length === 1 && matches[0]) {
          addProductToCart(matches[0]);
          setSearch('');
        } else {
          setToast({ variant: 'error', message: t('errors.barcodeNotFound', { code: query }) });
        }
      } else {
        setToast({
          variant: 'error',
          message: err instanceof Error ? err.message : t('errors.loadFailed'),
        });
      }
    } finally {
      searchRef.current?.focus();
    }
  };

  // Counter keyboard shortcuts (F2 Search, F4 Hold, F8 Pay, Esc Close)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F4' && canHold && cart.length > 0) {
        e.preventDefault();
        setHoldModalOpen(true);
      } else if (e.key === 'F8' && cart.length > 0 && preview) {
        e.preventDefault();
        setPaymentError(null);
        setPaymentOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canHold, cart.length, preview]);

  const handleCheckoutConfirm = async (tenders: PaymentTenderInput[]) => {
    if (submitLockRef.current || !preview) return;
    submitLockRef.current = true;
    setPaymentSubmitting(true);
    setPaymentError(null);

    if (!pendingKeyRef.current) {
      pendingKeyRef.current = generateIdempotencyKey('chk');
    }

    try {
      const { data, replayed } = await checkoutSaleApi(
        shopId,
        {
          items: cart.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            expectedUnitPriceMinor: line.unitPriceMinor,
            lineDiscount: canDiscount ? toFlatDiscount(line.lineDiscountRupees) : undefined,
          })),
          billDiscount: billDiscountInput,
          gstMode,
          customer: {
            id: customer.id || null,
            name: customer.name || 'Walk-in Customer',
            phone: customer.phone || null,
            state: customer.state || null,
            gstin: customer.gstin || null,
          },
          enableRoundOff,
          strictPriceCheck: true,
          tenders,
        },
        pendingKeyRef.current,
      );

      pendingKeyRef.current = null;
      setPaymentOpen(false);
      setCart([]);
      setBillDiscountValue('');
      void queryClient.invalidateQueries({ queryKey: ['pos', shopId] });
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId] });
      if (customer.id) {
        void queryClient.invalidateQueries({ queryKey: ['customers', shopId] });
      }
      navigate(`${prefix}/sales/${data.sale.id}?new=1${replayed ? '&replayed=1' : ''}`);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'PRICE_CHANGED') {
        setPaymentError(t('errors.priceChanged'));
        void productsQuery.refetch();
      } else if (err instanceof ApiClientError && err.code === 'INSUFFICIENT_STOCK') {
        setPaymentError(err.message);
        void productsQuery.refetch();
      } else {
        setPaymentError(err instanceof Error ? err.message : t('errors.checkoutFailed'));
      }
    } finally {
      submitLockRef.current = false;
      setPaymentSubmitting(false);
    }
  };

  const handleHoldBill = async () => {
    if (holdSaving || cart.length === 0) return;
    setHoldSaving(true);
    try {
      await createHeldBillApi(shopId, {
        label: holdLabel.trim() || undefined,
        customer,
        items: cart.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          lineDiscount: canDiscount ? toFlatDiscount(line.lineDiscountRupees) : undefined,
        })),
        billDiscount: billDiscountInput,
        gstMode,
      });
      setHoldModalOpen(false);
      setHoldLabel('');
      setCart([]);
      setBillDiscountValue('');
      setToast({ variant: 'success', message: t('messages.billHeld') });
      void queryClient.invalidateQueries({ queryKey: ['pos', shopId, 'held-bills'] });
    } catch (err) {
      setToast({
        variant: 'error',
        message: err instanceof Error ? err.message : t('errors.saveFailed'),
      });
    } finally {
      setHoldSaving(false);
    }
  };

  const updateLineQty = (productId: string, nextQty: number) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((l) => l.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((l) => (l.productId === productId ? { ...l, quantity: nextQty } : l)),
    );
  };

  const products = productsQuery.data ?? [];
  const heldCount = heldBillsQuery.data?.length ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
            {t('workspaceTitle')}
          </h1>
          <p className="mt-0.5 text-xs text-on-surface-variant">{t('workspaceSubtitle')}</p>
        </div>
        <div className="hidden items-center gap-2 text-[11px] text-on-surface-variant lg:flex">
          <Badge variant="outline">F2 {t('shortcuts.search')}</Badge>
          {canHold && <Badge variant="outline">F4 {t('shortcuts.hold')}</Badge>}
          <Badge variant="outline">F8 {t('shortcuts.pay')}</Badge>
        </div>
      </div>

      <PosSubNav />

      {staleNotice && <Alert variant="warning">{staleNotice}</Alert>}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Catalogue Pane */}
        <div className="space-y-3 lg:col-span-8">
          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Icon
                  name="search"
                  size="sm"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant"
                />
                <input
                  ref={searchRef}
                  type="search"
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => void handleSearchEnter(e)}
                  placeholder={t('placeholders.searchOrScan')}
                  aria-label={t('placeholders.searchOrScan')}
                  className="h-10 w-full rounded-[var(--radius-md)] border border-outline-variant bg-surface pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                leftIcon="barcode_scanner"
                onClick={() => searchRef.current?.focus()}
              >
                {t('actions.scanReady')}
              </Button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setCategoryId('')}
                className={cn(
                  'shrink-0 cursor-pointer rounded-[var(--radius-full)] border px-3 py-1 text-xs font-medium',
                  categoryId === ''
                    ? 'border-primary bg-primary text-on-primary'
                    : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container',
                )}
              >
                {t('filters.allItems')}
              </button>
              {(categoriesQuery.data ?? []).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryId(cat.id)}
                  className={cn(
                    'shrink-0 cursor-pointer rounded-[var(--radius-full)] border px-3 py-1 text-xs font-medium whitespace-nowrap',
                    categoryId === cat.id
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container',
                  )}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </Card>

          {productsQuery.isLoading ? (
            <LoadingState variant="skeleton" rows={4} />
          ) : productsQuery.isError ? (
            <ErrorState
              description={
                productsQuery.error instanceof Error
                  ? productsQuery.error.message
                  : t('errors.loadFailed')
              }
              onRetry={() => void productsQuery.refetch()}
            />
          ) : products.length === 0 ? (
            <EmptyState
              icon="inventory_2"
              title={t('empty.products')}
              description={t('empty.productsDesc')}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {products.map((product) => {
                const outOfStock = product.currentStock <= 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={outOfStock}
                    onClick={() => {
                      addProductToCart(product);
                      searchRef.current?.focus();
                    }}
                    className={cn(
                      'flex flex-col justify-between gap-2 rounded-[var(--radius-lg)] border p-3.5 text-left transition-colors',
                      outOfStock
                        ? 'cursor-not-allowed border-outline-variant/60 bg-surface-container-low opacity-60'
                        : 'cursor-pointer border-outline-variant bg-surface hover:border-primary hover:bg-primary-container/15',
                    )}
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span className="font-mono text-[11px] text-on-surface-variant">
                        {product.sku}
                      </span>
                      <Badge variant={outOfStock ? 'error' : 'success'}>
                        {outOfStock
                          ? t('labels.outOfStock')
                          : `${formatIndianNumber(product.currentStock, locale)} ${product.unitCode}`}
                      </Badge>
                    </div>
                    <p className="line-clamp-2 text-sm font-semibold text-on-surface">
                      {product.name}
                    </p>
                    <div className="flex w-full items-center justify-between pt-1">
                      <span className="text-base font-bold tabular-nums text-primary">
                        {formatInrFromPaise(product.sellingPriceMinor, locale)}
                      </span>
                      <span className="text-[11px] text-on-surface-variant">
                        GST {product.gstPercent}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Current Bill Cart Pane */}
        <Card className="flex h-fit flex-col gap-3 lg:sticky lg:top-20 lg:col-span-4">
          <div className="flex items-start justify-between gap-2 border-b border-outline-variant pb-2.5">
            <div>
              <p className="font-mono text-[11px] text-on-surface-variant">
                {t('labels.draftBill')}
              </p>
              <h2 className="text-base font-semibold text-on-surface">{t('labels.currentBill')}</h2>
            </div>
            <div className="flex flex-wrap gap-1">
              {canHold && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={cart.length === 0}
                  onClick={() => setHoldModalOpen(true)}
                >
                  {t('actions.hold')}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => navigate(`${prefix}/held-bills`)}>
                {t('actions.heldCount', { count: heldCount })}
              </Button>
              {cart.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setClearModalOpen(true)}>
                  {t('actions.clear')}
                </Button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-3 py-2 text-xs">
            <div className="min-w-0">
              <p className="truncate font-semibold text-on-surface">{customer.name}</p>
              <p className="truncate text-on-surface-variant">
                {customer.state ? customer.state : t('labels.walkInHint')}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setCustomerModalOpen(true)}>
              {t('actions.change')}
            </Button>
          </div>

          {cart.length === 0 ? (
            <EmptyState icon="shopping_cart" title={t('empty.cart')} />
          ) : (
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {cart.map((line) => (
                <li
                  key={line.productId}
                  className="space-y-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-on-surface">{line.name}</p>
                      <p className="text-on-surface-variant tabular-nums">
                        {formatInrFromPaise(line.unitPriceMinor, locale)} ×{' '}
                        {formatIndianNumber(line.quantity, locale)} {line.unitCode} • GST{' '}
                        {line.gstPercent}%
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={t('actions.removeItem')}
                      onClick={() => updateLineQty(line.productId, 0)}
                      className="cursor-pointer text-error hover:opacity-80"
                    >
                      <Icon name="close" size="sm" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-[var(--radius-md)] border border-outline-variant bg-surface">
                      <button
                        type="button"
                        aria-label={t('actions.decreaseQty')}
                        onClick={() => updateLineQty(line.productId, line.quantity - 1)}
                        className="cursor-pointer px-2 py-1 text-on-surface hover:bg-surface-container"
                      >
                        −
                      </button>
                      <span className="min-w-8 px-1.5 text-center font-mono font-semibold tabular-nums">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={t('actions.increaseQty')}
                        disabled={line.quantity + 1 > line.currentStock}
                        onClick={() => updateLineQty(line.productId, line.quantity + 1)}
                        className="cursor-pointer px-2 py-1 text-on-surface hover:bg-surface-container disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                    {canDiscount && (
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] text-on-surface-variant">
                          {t('labels.discShort')} ₹
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.lineDiscountRupees}
                          onChange={(e) =>
                            setCart((prev) =>
                              prev.map((l) =>
                                l.productId === line.productId
                                  ? { ...l, lineDiscountRupees: e.target.value }
                                  : l,
                              ),
                            )
                          }
                          aria-label={`${t('labels.discShort')} ${line.name}`}
                          className="h-7 w-16 rounded border border-outline-variant bg-surface px-1.5 text-right font-mono text-xs tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Discount & GST Controls */}
          <div className="space-y-2 border-t border-outline-variant pt-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2">
              {canDiscount ? (
                <div className="space-y-1">
                  <span className="font-medium text-on-surface-variant">
                    {t('labels.billDiscount')}
                  </span>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={billDiscountValue}
                      onChange={(e) => setBillDiscountValue(e.target.value)}
                      placeholder="0"
                      aria-label={t('labels.billDiscount')}
                      className="h-8 w-full rounded-[var(--radius-md)] border border-outline-variant bg-surface px-2 font-mono text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setBillDiscountType((prev) => (prev === 'FLAT' ? 'PERCENT' : 'FLAT'))
                      }
                      className="h-8 shrink-0 cursor-pointer rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low px-2 font-mono text-xs font-semibold"
                    >
                      {billDiscountType === 'FLAT' ? '₹' : '%'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-end pb-1 text-[11px] text-on-surface-variant">
                  {t('labels.cashierNoDiscount')}
                </div>
              )}

              <Select
                label={t('labels.gstMode')}
                value={gstMode}
                onChange={(e) => setGstMode(e.target.value as 'INCLUSIVE' | 'EXCLUSIVE')}
                options={[
                  { value: 'INCLUSIVE', label: t('labels.gstInclusive') },
                  { value: 'EXCLUSIVE', label: t('labels.gstExclusive') },
                ]}
              />
            </div>

            <Checkbox
              checked={enableRoundOff}
              onChange={(e) => setEnableRoundOff(e.target.checked)}
              label={t('labels.enableRoundOff')}
            />
          </div>

          {previewError && <Alert variant="error">{previewError}</Alert>}

          {/* Server-Authoritative Totals */}
          <dl className="space-y-1.5 border-t border-outline-variant pt-2.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-on-surface-variant">{t('labels.subtotal')}</dt>
              <dd className="font-mono tabular-nums">
                {formatInrFromPaise(preview?.subtotalMinor ?? 0, locale)}
              </dd>
            </div>
            {(preview?.totalDiscountMinor ?? 0) > 0 && (
              <div className="flex justify-between text-success">
                <dt>{t('labels.totalDiscounts')}</dt>
                <dd className="font-mono tabular-nums">
                  −{formatInrFromPaise(preview!.totalDiscountMinor, locale)}
                </dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-on-surface-variant">{t('labels.taxableValue')}</dt>
              <dd className="font-mono tabular-nums">
                {formatInrFromPaise(preview?.totalTaxableMinor ?? 0, locale)}
              </dd>
            </div>
            {preview?.isInterState ? (
              <div className="flex justify-between">
                <dt className="text-on-surface-variant">IGST</dt>
                <dd className="font-mono tabular-nums">
                  {formatInrFromPaise(preview.totalIgstMinor, locale)}
                </dd>
              </div>
            ) : (
              <div className="flex justify-between">
                <dt className="text-on-surface-variant">CGST + SGST</dt>
                <dd className="font-mono tabular-nums">
                  {formatInrFromPaise(preview?.totalTaxMinor ?? 0, locale)}
                </dd>
              </div>
            )}
            {enableRoundOff && (
              <div className="flex justify-between">
                <dt className="text-on-surface-variant">{t('labels.roundOff')}</dt>
                <dd className="font-mono tabular-nums">
                  {(preview?.roundOffMinor ?? 0) >= 0 ? '+' : ''}
                  {formatInrFromPaise(preview?.roundOffMinor ?? 0, locale)}
                </dd>
              </div>
            )}
            <div className="flex items-baseline justify-between border-t border-outline-variant pt-2.5">
              <dt className="text-sm font-semibold text-on-surface">{t('labels.payableAmount')}</dt>
              <dd className="text-xl font-bold tabular-nums text-primary">
                {previewLoading ? '…' : formatInrFromPaise(preview?.grandTotalMinor ?? 0, locale)}
              </dd>
            </div>
          </dl>

          <Button
            variant="primary"
            size="lg"
            leftIcon="payments"
            disabled={cart.length === 0 || !preview || previewLoading || Boolean(previewError)}
            onClick={() => {
              setPaymentError(null);
              setPaymentOpen(true);
            }}
            className="w-full"
          >
            {t('actions.proceedToPayment')}
          </Button>
        </Card>
      </div>

      {/* Payment Modal */}
      <PaymentModal
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        grandTotalMinor={preview?.grandTotalMinor ?? 0}
        customerName={customer.name || 'Walk-in Customer'}
        shopId={shopId}
        selectedCustomerId={customer.id ?? null}
        canSellCredit={canSellCredit}
        onSelectCustomerRequest={() => setCustomerModalOpen(true)}
        submitting={paymentSubmitting}
        errorMessage={paymentError}
        onConfirm={(tenders) => void handleCheckoutConfirm(tenders)}
      />

      {/* Hold Bill Modal */}
      <Modal
        open={holdModalOpen}
        onClose={() => setHoldModalOpen(false)}
        title={t('held.holdModalTitle')}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setHoldModalOpen(false)}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={holdSaving}
              onClick={() => void handleHoldBill()}
            >
              {t('actions.confirmHold')}
            </Button>
          </>
        }
      >
        <Input
          label={t('held.labelOptional')}
          value={holdLabel}
          onChange={(e) => setHoldLabel(e.target.value)}
          placeholder={t('held.labelPlaceholder')}
        />
      </Modal>

      {/* Customer Modal (Saved Customer Picker + Walk-in / GST State) */}
      <Modal
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        title={t('customer.modalTitle')}
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            {customer.id ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCustomer({ name: 'Walk-in Customer' })}
              >
                {t('credit.clearCustomerAction')}
              </Button>
            ) : (
              <span />
            )}
            <Button variant="primary" size="sm" onClick={() => setCustomerModalOpen(false)}>
              {t('actions.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {canReadCustomers && (
            <CustomerPicker
              shopId={shopId}
              label={t('credit.searchSavedCustomer')}
              selectedCustomer={null}
              onSelect={(picked) => {
                setCustomer({
                  id: picked.id,
                  name: picked.name,
                  phone: picked.phone,
                  state: (picked.address.state as PosCustomerSnapshot['state']) ?? undefined,
                  gstin: picked.gstin ?? undefined,
                });
              }}
            />
          )}
          <div className="space-y-3 border-t border-outline-variant pt-3">
            {customer.id && (
              <div className="flex items-center gap-2">
                <Badge variant="success">{t('credit.linkedCustomerBadge')}</Badge>
                <span className="text-xs font-medium text-on-surface">{customer.name}</span>
              </div>
            )}
            <Input
              label={t('customer.name')}
              value={customer.name}
              onChange={(e) => setCustomer((prev) => ({ ...prev, name: e.target.value }))}
            />
            <Input
              label={t('customer.phone')}
              value={customer.phone ?? ''}
              onChange={(e) =>
                setCustomer((prev) => ({ ...prev, phone: e.target.value || undefined }))
              }
            />
            <Select
              label={t('customer.state')}
              value={customer.state ?? ''}
              onChange={(e) =>
                setCustomer((prev) => ({
                  ...prev,
                  state: (e.target.value || undefined) as PosCustomerSnapshot['state'],
                }))
              }
              options={[
                { value: '', label: t('customer.sameAsShop') },
                ...INDIAN_STATES.map((s) => ({ value: s, label: s })),
              ]}
            />
            <Input
              label={t('customer.gstin')}
              value={customer.gstin ?? ''}
              onChange={(e) =>
                setCustomer((prev) => ({
                  ...prev,
                  gstin: e.target.value.toUpperCase() || undefined,
                }))
              }
              monospace
            />
          </div>
        </div>
      </Modal>

      {/* Clear Cart Confirmation */}
      <Modal
        open={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        title={t('confirm.clearCartTitle')}
        description={t('confirm.clearCartDesc')}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setClearModalOpen(false)}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setCart([]);
                setBillDiscountValue('');
                setClearModalOpen(false);
              }}
            >
              {t('actions.clear')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">{t('confirm.clearCartDesc')}</p>
      </Modal>

      {toast && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
          <Toast variant={toast.variant} message={toast.message} onDismiss={() => setToast(null)} />
        </div>
      )}
    </div>
  );
}
