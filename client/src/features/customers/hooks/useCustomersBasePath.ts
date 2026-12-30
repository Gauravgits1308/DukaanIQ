import { useLocation, useParams } from 'react-router';

/**
 * Keeps Customers & Khata navigation inside the active panel
 * (`/app/:shopId/customers` for Owner/Manager or `/staff/:shopId/customers` for Staff).
 */
export function useCustomersBasePath(): string {
  const { shopId } = useParams<{ shopId: string }>();
  const { pathname } = useLocation();
  const panel = pathname.startsWith('/staff/') ? '/staff' : '/app';
  return `${panel}/${shopId ?? 'demo'}/customers`;
}
