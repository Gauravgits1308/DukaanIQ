import { useLocation, useParams } from 'react-router';

/**
 * Keeps POS, Sales, Held Bills, and Returns navigation inside the active panel
 * (`/app/:shopId` for Owner/Manager or `/staff/:shopId` for Staff).
 */
export function usePosPanelPrefix(): string {
  const { shopId } = useParams<{ shopId: string }>();
  const { pathname } = useLocation();
  const panel = pathname.startsWith('/staff/') ? '/staff' : '/app';
  return `${panel}/${shopId ?? 'demo'}`;
}
