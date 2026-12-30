import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Button } from '../../../components/ui/Button';
import { getCustomerApi, getShopCreditPolicyApi } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { ManualUdhaarForm } from '../components/ManualUdhaarForm';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

export function RecordUdhaarPage() {
  const { t } = useTranslation('customers');
  const { shopId = '' } = useParams<{ shopId: string }>();
  const [searchParams] = useSearchParams();
  const initialCustomerId = searchParams.get('customerId') ?? '';
  const base = useCustomersBasePath();

  const policyQuery = useQuery({
    queryKey: ['customers', shopId, 'policy'],
    queryFn: () => getShopCreditPolicyApi(shopId),
    enabled: Boolean(shopId),
  });

  const customerQuery = useQuery({
    queryKey: ['customers', shopId, 'detail', initialCustomerId],
    queryFn: () => getCustomerApi(shopId, initialCustomerId),
    enabled: Boolean(shopId && initialCustomerId),
  });

  return (
    <CustomersAccessGuard permission="customers.udhaar.manual">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('udhaar.pageTitle')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('udhaar.pageSubtitle')}</p>
          </div>
          <Link to={base}>
            <Button variant="secondary" size="sm" leftIcon="arrow_back">
              {t('actions.back')}
            </Button>
          </Link>
        </div>

        <CustomersSubNav />

        {policyQuery.isLoading || (initialCustomerId && customerQuery.isLoading) ? (
          <LoadingState />
        ) : policyQuery.isError ? (
          <ErrorState
            description={
              policyQuery.error instanceof Error
                ? policyQuery.error.message
                : t('errors.loadFailed')
            }
            onRetry={() => void policyQuery.refetch()}
          />
        ) : (
          <ManualUdhaarForm
            shopId={shopId}
            policyEnabled={Boolean(policyQuery.data?.allowStandaloneManualUdhaar)}
            initialCustomer={customerQuery.data?.customer ?? null}
          />
        )}
      </div>
    </CustomersAccessGuard>
  );
}
