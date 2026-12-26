import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Alert } from '../../../components/feedback/Alert';
import { EmptyState } from '../../../components/feedback/EmptyState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Toast } from '../../../components/feedback/Toast';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Input } from '../../../components/ui/Input';
import { useAuth } from '../../auth/context/authContext';
import {
  archiveCategoryApi,
  createCategoryApi,
  createUnitApi,
  listCategoriesApi,
  listUnitsApi,
} from '../api/inventoryApi';
import { InventorySubNav } from '../components/InventorySubNav';

export function CategoriesUnitsPage() {
  const { t } = useTranslation('inventory');
  const { shopId = '' } = useParams<{ shopId: string }>();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(shopId, 'inventory.manage');
  const queryClient = useQueryClient();

  const [catName, setCatName] = useState('');
  const [catSubs, setCatSubs] = useState('');
  const [catError, setCatError] = useState<string | null>(null);

  const [unitCode, setUnitCode] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitFractional, setUnitFractional] = useState(false);
  const [unitBaseCode, setUnitBaseCode] = useState('');
  const [unitFactor, setUnitFactor] = useState('');
  const [unitError, setUnitError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['inventory', shopId, 'categories'],
    queryFn: () => listCategoriesApi(shopId),
    enabled: Boolean(shopId),
  });

  const unitsQuery = useQuery({
    queryKey: ['inventory', shopId, 'units'],
    queryFn: () => listUnitsApi(shopId),
    enabled: Boolean(shopId),
  });

  const createCatMutation = useMutation({
    mutationFn: () =>
      createCategoryApi(shopId, {
        name: catName.trim(),
        subcategories: catSubs
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        description: '',
      }),
    onSuccess: () => {
      setCatName('');
      setCatSubs('');
      setCatError(null);
      setToastMsg(t('messages.categoryCreated'));
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId, 'categories'] });
    },
    onError: (err) => setCatError(err instanceof Error ? err.message : t('errors.saveFailed')),
  });

  const archiveCatMutation = useMutation({
    mutationFn: (id: string) => archiveCategoryApi(shopId, id),
    onSuccess: () => {
      setCatError(null);
      setToastMsg(t('messages.categoryArchived'));
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId, 'categories'] });
    },
    onError: (err) => setCatError(err instanceof Error ? err.message : t('errors.saveFailed')),
  });

  const createUnitMutation = useMutation({
    mutationFn: () =>
      createUnitApi(shopId, {
        code: unitCode.trim(),
        name: unitName.trim(),
        allowFractional: unitFractional,
        baseUnitCode: unitBaseCode.trim() || undefined,
        conversionFactor: unitFactor ? Number(unitFactor) : undefined,
      }),
    onSuccess: () => {
      setUnitCode('');
      setUnitName('');
      setUnitFractional(false);
      setUnitBaseCode('');
      setUnitFactor('');
      setUnitError(null);
      setToastMsg(t('messages.unitCreated'));
      void queryClient.invalidateQueries({ queryKey: ['inventory', shopId, 'units'] });
    },
    onError: (err) => setUnitError(err instanceof Error ? err.message : t('errors.saveFailed')),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
          {t('categoriesTitle')}
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant">{t('categoriesSubtitle')}</p>
      </div>

      <InventorySubNav />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="space-y-4 lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>{t('labels.categoriesHeading')}</CardTitle>
              <CardDescription>{t('labels.categoriesDesc')}</CardDescription>
            </div>
          </CardHeader>

          {catError && <Alert variant="error">{catError}</Alert>}

          {canManage && (
            <form
              className="grid grid-cols-1 gap-3 rounded-[var(--radius-lg)] border border-outline-variant bg-surface-container-low p-4 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!catName.trim()) {
                  setCatError(t('validation.categoryNameRequired'));
                  return;
                }
                createCatMutation.mutate();
              }}
            >
              <Input
                label={t('labels.categoryName')}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder={t('placeholders.categoryName')}
              />
              <Input
                label={t('labels.subcategories')}
                value={catSubs}
                onChange={(e) => setCatSubs(e.target.value)}
                placeholder={t('placeholders.subcategories')}
              />
              <div className="sm:col-span-2 flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  leftIcon="add"
                  loading={createCatMutation.isPending}
                >
                  {t('actions.addCategory')}
                </Button>
              </div>
            </form>
          )}

          {categoriesQuery.isLoading ? (
            <LoadingState variant="skeleton" rows={3} />
          ) : (categoriesQuery.data ?? []).length === 0 ? (
            <EmptyState icon="category" title={t('empty.categories')} />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(categoriesQuery.data ?? []).map((cat) => (
                <div
                  key={cat.id}
                  className="flex flex-col justify-between gap-2 rounded-[var(--radius-lg)] border border-outline-variant bg-surface p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-on-surface">{cat.name}</h3>
                    <Badge variant="primary">
                      {cat.productCount} {t('labels.items')}
                    </Badge>
                  </div>
                  {cat.subcategories.length > 0 && (
                    <p className="text-xs text-on-surface-variant">
                      {cat.subcategories.join(', ')}
                    </p>
                  )}
                  {canManage && (
                    <div className="flex justify-end pt-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon="archive"
                        onClick={() => archiveCatMutation.mutate(cat.id)}
                      >
                        {t('actions.archive')}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4 lg:col-span-5">
          <CardHeader>
            <div>
              <CardTitle>{t('labels.unitsHeading')}</CardTitle>
              <CardDescription>{t('labels.unitsDesc')}</CardDescription>
            </div>
          </CardHeader>

          {unitError && <Alert variant="error">{unitError}</Alert>}

          {unitsQuery.isLoading ? (
            <LoadingState variant="skeleton" rows={2} />
          ) : (
            <div className="flex flex-wrap gap-2">
              {(unitsQuery.data ?? []).map((u) => (
                <Badge key={u.id} variant={u.isSystemDefault ? 'outline' : 'accent'}>
                  {u.name} ({u.code})
                  {u.baseUnitCode && u.conversionFactor
                    ? ` = ${u.conversionFactor} ${u.baseUnitCode}`
                    : ''}
                </Badge>
              ))}
            </div>
          )}

          {canManage && (
            <form
              className="space-y-3 rounded-[var(--radius-lg)] border border-outline-variant bg-surface-container-low p-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!unitCode.trim() || !unitName.trim()) {
                  setUnitError(t('validation.unitRequired'));
                  return;
                }
                createUnitMutation.mutate();
              }}
            >
              <p className="text-xs font-semibold text-on-surface">{t('actions.addCustomUnit')}</p>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label={t('labels.unitCode')}
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                  placeholder="sack"
                  monospace
                />
                <Input
                  label={t('labels.unitName')}
                  value={unitName}
                  onChange={(e) => setUnitName(e.target.value)}
                  placeholder="Sack (25 kg)"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label={t('labels.baseUnitCode')}
                  value={unitBaseCode}
                  onChange={(e) => setUnitBaseCode(e.target.value)}
                  placeholder="kg"
                  monospace
                />
                <Input
                  label={t('labels.conversionFactor')}
                  type="number"
                  step="any"
                  value={unitFactor}
                  onChange={(e) => setUnitFactor(e.target.value)}
                  placeholder="25"
                />
              </div>
              <Checkbox
                checked={unitFractional}
                onChange={(e) => setUnitFractional(e.target.checked)}
                label={t('labels.allowFractional')}
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                leftIcon="add"
                loading={createUnitMutation.isPending}
              >
                {t('actions.addCustomUnit')}
              </Button>
            </form>
          )}
        </Card>
      </div>

      {toastMsg && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] md:bottom-6">
          <Toast variant="success" message={toastMsg} onDismiss={() => setToastMsg(null)} />
        </div>
      )}
    </div>
  );
}
