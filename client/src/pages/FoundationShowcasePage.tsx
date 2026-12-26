import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '../components/brand/BrandLogo';
import { BrandMark } from '../components/brand/BrandMark';
import { BarChart } from '../components/charts/BarChart';
import { LineChart } from '../components/charts/LineChart';
import { PieChart } from '../components/charts/PieChart';
import { DataTable, type DataTableColumn } from '../components/data/DataTable';
import { FilterBar } from '../components/data/FilterBar';
import { SearchBar } from '../components/data/SearchBar';
import { StatCard } from '../components/data/StatCard';
import { StatusIndicator } from '../components/data/StatusIndicator';
import { Alert } from '../components/feedback/Alert';
import { EmptyState } from '../components/feedback/EmptyState';
import { ErrorState } from '../components/feedback/ErrorState';
import { LoadingState } from '../components/feedback/LoadingState';
import { Toast } from '../components/feedback/Toast';
import { HealthStatusCard } from '../components/HealthStatusCard';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Checkbox } from '../components/ui/Checkbox';
import { Dropdown } from '../components/ui/Dropdown';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Pagination } from '../components/ui/Pagination';
import { Select } from '../components/ui/Select';
import { Switch } from '../components/ui/Switch';
import { Tabs } from '../components/ui/Tabs';
import { Tooltip } from '../components/ui/Tooltip';
import type { Locale } from '../config/env';
import { formatDateIST, formatInrFromPaise, formatPercent, formatQuantity } from '../lib/format';

type ShowcaseTab = 'overview' | 'components' | 'charts' | 'feedback';

interface SampleItem {
  id: string;
  sku: string;
  name: string;
  category: 'dairy' | 'staples' | 'snacks';
  qty: number;
  unit: 'packet' | 'kg';
  pricePaise: number;
  status: 'active' | 'warning';
}

const SAMPLE_ITEMS: SampleItem[] = [
  {
    id: '1',
    sku: 'AMUL-500',
    name: 'Amul Taaza Milk 500ml',
    category: 'dairy',
    qty: 48,
    unit: 'packet',
    pricePaise: 2700,
    status: 'active',
  },
  {
    id: '2',
    sku: 'AASH-5KG',
    name: 'Aashirvaad Atta 5kg',
    category: 'staples',
    qty: 18,
    unit: 'kg',
    pricePaise: 24500,
    status: 'active',
  },
  {
    id: '3',
    sku: 'TATA-1KG',
    name: 'Tata Salt 1kg',
    category: 'staples',
    qty: 3,
    unit: 'packet',
    pricePaise: 2800,
    status: 'warning',
  },
  {
    id: '4',
    sku: 'MAGG-70G',
    name: 'Maggi 2-Min Noodles 70g',
    category: 'snacks',
    qty: 95,
    unit: 'packet',
    pricePaise: 1400,
    status: 'active',
  },
];

const SAMPLE_TREND = [
  { day: 'Sat', sales: 18200, forecast: 17500 },
  { day: 'Sun', sales: 26100, forecast: 24800 },
  { day: 'Mon', sales: 19400, forecast: 20000 },
  { day: 'Tue', sales: 21500, forecast: 21000 },
  { day: 'Wed', sales: 22300, forecast: 22600 },
  { day: 'Thu', sales: 22100, forecast: 23000 },
  { day: 'Fri', sales: 24850, forecast: 24500 },
];

const SAMPLE_PAYMENT_SPLIT = [
  { name: 'UPI', value: 15410 },
  { name: 'Cash', value: 7950 },
  { name: 'Credit', value: 1490 },
];

export function FoundationShowcasePage() {
  const { t, i18n } = useTranslation();
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';

  const [tab, setTab] = useState<ShowcaseTab>('overview');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | 'dairy' | 'staples' | 'snacks'>('all');
  const [page, setPage] = useState(1);
  const [switchOn, setSwitchOn] = useState(true);
  const [checked, setChecked] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [showToast, setShowToast] = useState(false);

  const filteredRows = useMemo(() => {
    return SAMPLE_ITEMS.filter((item) => {
      const matchCat = category === 'all' || item.category === category;
      const q = search.trim().toLowerCase();
      const matchQuery =
        !q || item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [category, search]);

  const columns: DataTableColumn<SampleItem>[] = useMemo(
    () => [
      {
        key: 'sku',
        header: 'SKU',
        render: (row) => (
          <span className="font-mono text-xs text-on-surface-variant">{row.sku}</span>
        ),
      },
      {
        key: 'name',
        header: t('inventory:products'),
        render: (row) => <span className="font-medium">{row.name}</span>,
      },
      {
        key: 'qty',
        header: t('dashboard:kpiQuantity'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums">{formatQuantity(row.qty, row.unit, locale)}</span>
        ),
      },
      {
        key: 'price',
        header: 'INR',
        align: 'right',
        render: (row) => (
          <span className="font-medium tabular-nums">
            {formatInrFromPaise(row.pricePaise, locale)}
          </span>
        ),
      },
      {
        key: 'status',
        header: t('common:actions'),
        align: 'center',
        render: (row) => (
          <Badge variant={row.status === 'active' ? 'success' : 'warning'} dot>
            {row.status === 'active' ? t('common:status.active') : t('common:status.warning')}
          </Badge>
        ),
      },
    ],
    [locale, t],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Badge variant="accent" className="mb-2">
            {t('common:foundationBadge')}
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
            {t('dashboard:title')}
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">{t('dashboard:subtitle')}</p>
        </div>
        <Tabs<ShowcaseTab>
          activeId={tab}
          onChange={setTab}
          ariaLabel={t('dashboard:subtitle')}
          items={[
            { id: 'overview', label: t('dashboard:showcaseTabs.overview'), icon: 'dashboard' },
            { id: 'components', label: t('dashboard:showcaseTabs.components'), icon: 'widgets' },
            { id: 'charts', label: t('dashboard:showcaseTabs.charts'), icon: 'bar_chart' },
            { id: 'feedback', label: t('dashboard:showcaseTabs.feedback'), icon: 'notifications' },
          ]}
        />
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <Card variant="muted" className="p-6">
            <h2 className="text-lg font-semibold text-on-surface">
              {t('dashboard:foundationHeroTitle')}
            </h2>
            <p className="mt-2 max-w-3xl text-sm text-on-surface-variant">
              {t('dashboard:foundationHeroDescription')}
            </p>
          </Card>

          <HealthStatusCard />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={t('dashboard:kpiRevenue')}
              value={formatInrFromPaise(12_345_650, locale)}
              delta={formatPercent(12.4, locale, { showSign: true })}
              deltaTone="positive"
              icon="currency_rupee"
            />
            <StatCard
              label={t('dashboard:kpiQuantity')}
              value={formatQuantity(1234, 'packet', locale)}
              icon="inventory_2"
            />
            <StatCard
              label={t('dashboard:kpiDate')}
              value={formatDateIST(new Date('2026-12-25T10:30:00Z'), locale)}
              delta="Asia/Kolkata (IST)"
              icon="calendar_today"
            />
            <StatCard
              label={t('dashboard:kpiPercent')}
              value={formatPercent(0.186, locale, { isRatio: true })}
              deltaTone="positive"
              icon="trending_up"
            />
          </div>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>{t('pos:receiptPreview')}</CardTitle>
                <CardDescription className="mt-0.5">{t('common:brandName')}</CardDescription>
              </div>
            </CardHeader>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="flex flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4">
                <BrandLogo context="sidebar-expanded" />
                <span className="text-[11px] text-on-surface-variant">Lockup</span>
              </div>
              <div className="flex flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4">
                <BrandMark variant="monogram" size="md" />
                <span className="text-[11px] text-on-surface-variant">Monogram</span>
              </div>
              <div className="flex flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4">
                <BrandMark variant="app-icon" size="md" />
                <span className="text-[11px] text-on-surface-variant">App Icon</span>
              </div>
              <div className="flex flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-outline-variant bg-white p-4">
                <BrandLogo context="receipt" className="h-6" />
                <span className="text-[11px] text-charcoal/70">Receipt Print</span>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'components' && (
        <div className="space-y-6">
          <Card className="space-y-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" leftIcon="add">
                {t('common:save')}
              </Button>
              <Button variant="secondary" leftIcon="edit">
                {t('common:actions')}
              </Button>
              <Button variant="accent" leftIcon="auto_awesome">
                {t('analytics:title')}
              </Button>
              <Button variant="danger" leftIcon="delete">
                {t('common:cancel')}
              </Button>
              <Button variant="ghost" loading>
                {t('common:loading')}
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Input label="SKU" leadingIcon="qr_code_scanner" monospace placeholder="AMUL-500" />
              <Input label="INR" prefixText="₹" placeholder="0.00" />
              <Select
                label={t('inventory:categories')}
                options={[
                  { value: 'dairy', label: 'Dairy & Milk' },
                  { value: 'staples', label: 'Staples & Atta' },
                  { value: 'snacks', label: 'Snacks' },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <Checkbox
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                label={t('common:confirm')}
              />
              <Switch checked={switchOn} onChange={setSwitchOn} label={t('common:status.active')} />
              <Tooltip content="Rahul Sharma">
                <Avatar name="Rahul Sharma" />
              </Tooltip>
              <Dropdown
                trigger={
                  <Button variant="secondary" size="sm" rightIcon="expand_more">
                    {t('common:actions')}
                  </Button>
                }
                items={[
                  {
                    id: 'modal',
                    label: t('dashboard:openModalBtn'),
                    icon: 'open_in_new',
                    onSelect: () => setModalOpen(true),
                  },
                  {
                    id: 'toast',
                    label: t('dashboard:showToastBtn'),
                    icon: 'notifications',
                    onSelect: () => setShowToast(true),
                  },
                ]}
              />
              <StatusIndicator tone="ok" label={t('common:status.ok')} />
              <StatusIndicator tone="warning" label={t('common:status.warning')} />
            </div>
          </Card>

          <Card className="space-y-4">
            <CardHeader>
              <CardTitle>{t('dashboard:sampleTableTitle')}</CardTitle>
              <Badge variant="outline">{t('dashboard:sampleChartBadge')}</Badge>
            </CardHeader>

            <FilterBar
              value={category}
              onChange={setCategory}
              options={[
                { value: 'all', label: t('dashboard:allFilter') },
                { value: 'dairy', label: 'Dairy' },
                { value: 'staples', label: 'Staples' },
                { value: 'snacks', label: 'Snacks' },
              ]}
              rightSlot={
                <SearchBar
                  value={search}
                  onChange={setSearch}
                  placeholder={t('dashboard:searchSamplePlaceholder')}
                  className="w-56"
                />
              }
            />

            <DataTable columns={columns} rows={filteredRows} rowKey={(r) => r.id} />
            <Pagination page={page} totalPages={3} onPageChange={setPage} />
          </Card>
        </div>
      )}

      {tab === 'charts' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <BarChart
            title={t('dashboard:sampleBarTitle')}
            badge={<Badge variant="accent">{t('dashboard:sampleChartBadge')}</Badge>}
            data={SAMPLE_TREND}
            xKey="day"
            series={[{ dataKey: 'sales', name: 'Sales' }]}
            valueFormatter={(v) => `₹${v.toLocaleString('en-IN')}`}
          />
          <LineChart
            title={t('dashboard:sampleChartTitle')}
            badge={<Badge variant="accent">{t('dashboard:sampleChartBadge')}</Badge>}
            data={SAMPLE_TREND}
            xKey="day"
            series={[
              { dataKey: 'sales', name: 'Actual' },
              { dataKey: 'forecast', name: 'Forecast', dashed: true },
            ]}
            valueFormatter={(v) => `₹${v.toLocaleString('en-IN')}`}
          />
          <PieChart
            title={t('dashboard:samplePieTitle')}
            badge={<Badge variant="accent">{t('dashboard:sampleChartBadge')}</Badge>}
            data={SAMPLE_PAYMENT_SPLIT}
            valueFormatter={(v) => `₹${v.toLocaleString('en-IN')}`}
            className="lg:col-span-2"
          />
        </div>
      )}

      {tab === 'feedback' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>
              {t('dashboard:openModalBtn')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setShowToast(true)}>
              {t('dashboard:showToastBtn')}
            </Button>
          </div>
          <Alert variant="info" title={t('common:foundationBadge')}>
            {t('common:placeholderNotice')}
          </Alert>
          <Alert variant="success" title={t('common:status.ok')}>
            {t('dashboard:sampleToastMessage')}
          </Alert>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <EmptyState
              title={t('dashboard:emptyTitle')}
              description={t('dashboard:emptyDescription')}
            />
            <ErrorState
              title={t('dashboard:errorTitle')}
              description={t('dashboard:errorDescription')}
              requestId="req_demo_sample_01"
              onRetry={() => setShowToast(true)}
            />
          </div>
          <Card>
            <LoadingState variant="skeleton" rows={3} />
          </Card>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('dashboard:sampleModalTitle')}
        description={t('dashboard:sampleModalBody')}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setModalOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setModalOpen(false);
                setShowToast(true);
              }}
            >
              {t('common:confirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">{t('dashboard:sampleModalBody')}</p>
      </Modal>

      {showToast && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
          <Toast
            variant="success"
            message={t('dashboard:sampleToastMessage')}
            onDismiss={() => setShowToast(false)}
          />
        </div>
      )}
    </div>
  );
}
