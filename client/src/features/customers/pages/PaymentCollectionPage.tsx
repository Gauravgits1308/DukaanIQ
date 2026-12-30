import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Button } from '../../../components/ui/Button';
import { getCustomerApi } from '../api/customersApi';
import { CustomersAccessGuard } from '../components/CustomersAccessGuard';
import { CustomersSubNav } from '../components/CustomersSubNav';
import { PaymentCollectionForm } from '../components/PaymentCollectionForm';
import { useCustomersBasePath } from '../hooks/useCustomersBasePath';

export function PaymentCollectionPage() {
  const { t } = useTranslation('customers');
  const { shopId = '' } = useParams<{ shopId: string }>();
  const [searchParams] = useSearchParams();
  const initialCustomerId = searchParams.get('customerId') ?? '';
  const base = useCustomersBasePath();

  // Only uses customers.read — safe for Cashiers (never fetches ledger/receivables).
  const customerQuery = useQuery({
    queryKey: ['customers', shopId, 'detail', initialCustomerId],
    queryFn: () => getCustomerApi(shopId, initialCustomerId),
    enabled: Boolean(shopId && initialCustomerId),
  });

  return (
    <CustomersAccessGuard permission="customers.payments.collect">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              {t('payments.pageTitle')}
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">{t('payments.pageSubtitle')}</p>
          </div>
          <Link to={base}>
            <Button variant="secondary" size="sm" leftIcon="arrow_back">
              {t('actions.back')}
            </Button>
          </Link>
        </div>

        <CustomersSubNav />

        {initialCustomerId && customerQuery.isLoading ? (
          <LoadingState />
        ) : (
          <PaymentCollectionForm
            shopId={shopId}
            initialCustomer={customerQuery.data?.customer ?? null}
          />
        )}
      </div>
    </CustomersAccessGuard>
  );
}
