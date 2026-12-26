import { useLocation, useParams } from 'react-router';

/**
 * Returns the active inventory route base path, preserving whether the user
 * is inside the Shop Owner shell (`/app/:shopId`) or Staff shell (`/staff/:shopId`).
 */
export function useInventoryBasePath(): string {
  const { shopId } = useParams<{ shopId: string }>();
  const { pathname } = useLocation();
  const prefix = pathname.startsWith('/staff/') ? '/staff' : '/app';
  return `${prefix}/${shopId ?? 'demo'}/inventory`;
}
