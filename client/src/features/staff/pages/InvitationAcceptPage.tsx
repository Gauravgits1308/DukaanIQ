import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import type {
  AcceptStaffInvitationResponse,
  StaffInvitationPreviewResponse,
} from '@dukaaniq/contracts';
import type { Locale } from '../../../config/env';
import { Alert } from '../../../components/feedback/Alert';
import { ErrorState } from '../../../components/feedback/ErrorState';
import { LoadingState } from '../../../components/feedback/LoadingState';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { useAuth } from '../../auth/context/authContext';
import { ApiClientError } from '../../../lib/apiClient';
import { formatDateTimeIST } from '../../../lib/format';
import { acceptStaffInvitationApi, previewStaffInvitationApi } from '../api/staffApi';
import { getRoleBadgeVariant } from '../utils/staffPermissions';

const TOKEN_FREE_INVITE_PATH = '/invite';

export function InvitationAcceptPage() {
  const { t, i18n } = useTranslation('staff');
  const locale: Locale = i18n.language === 'hi' ? 'hi' : 'en';
  const { token: routeToken } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { status: authStatus, user, refreshSession } = useAuth();

  // Keep raw token strictly in transient in-memory state; never persist in URL, query cache, or browser storage.
  const [activeToken, setActiveToken] = useState<string>(() => routeToken ?? '');
  const tokenRef = useRef<string>(routeToken ?? '');
  const [preview, setPreview] = useState<StaffInvitationPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(() => Boolean(routeToken));
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<AcceptStaffInvitationResponse | null>(null);

  // Enforce a restrictive referrer policy while this page is active.
  useEffect(() => {
    const existing = document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    const previousContent = existing?.getAttribute('content') ?? null;
    const meta = existing ?? document.createElement('meta');
    if (!existing) {
      meta.setAttribute('name', 'referrer');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', 'no-referrer');

    return () => {
      if (existing) {
        if (previousContent === null) {
          existing.removeAttribute('content');
        } else {
          existing.setAttribute('content', previousContent);
        }
      } else {
        meta.remove();
      }
    };
  }, []);

  // Capture route token in memory and immediately strip it from the browser URL via replace semantics.
  useEffect(() => {
    if (!routeToken) return;
    setActiveToken(routeToken);
    tokenRef.current = routeToken;
    setPreview(null);
    setPreviewError(null);
    setAcceptError(null);
    setAccepted(null);
    setPreviewLoading(true);
    navigate(TOKEN_FREE_INVITE_PATH, { replace: true });
  }, [routeToken, navigate]);

  // Clear mutable token ref on unmount (preserving React state across StrictMode remounts).
  useEffect(() => {
    tokenRef.current = activeToken;
    return () => {
      tokenRef.current = '';
    };
  }, [activeToken]);

  // Preview invitation only after the URL has been replaced with the token-free route.
  useEffect(() => {
    let cancelled = false;
    if (routeToken || !activeToken || accepted) {
      if (!routeToken && !activeToken && !accepted) {
        setPreviewLoading(false);
      }
      return;
    }

    setPreviewLoading(true);
    setPreviewError(null);

    previewStaffInvitationApi(activeToken)
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview(null);
          // Clear transient raw token immediately when the invitation is invalid/expired/revoked.
          setActiveToken('');
          tokenRef.current = '';
          setPreviewError(
            err instanceof ApiClientError ? err.message : t('acceptPage.invalidDescription'),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [routeToken, activeToken, accepted, t]);

  const handleAccept = async () => {
    const tokenToAccept = tokenRef.current || activeToken;
    if (!tokenToAccept || accepting) return;
    setAccepting(true);
    setAcceptError(null);
    try {
      const res = await acceptStaffInvitationApi(tokenToAccept);
      setAccepted(res);
      // Clear transient raw token immediately once accepted.
      setActiveToken('');
      tokenRef.current = '';
      await refreshSession();
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : t('errors.actionFailed');
      if (err instanceof ApiClientError && err.code === 'STAFF_INVITATION_INVALID') {
        setActiveToken('');
        tokenRef.current = '';
        setPreview(null);
        setPreviewError(message);
      } else {
        setAcceptError(message);
      }
    } finally {
      setAccepting(false);
    }
  };

  return (
    <div className="w-full max-w-lg">
      <Card className="space-y-5">
        <CardHeader>
          <div>
            <CardTitle>{t('acceptPage.title')}</CardTitle>
            <CardDescription>{t('acceptPage.subtitle')}</CardDescription>
          </div>
        </CardHeader>

        {accepted ? (
          <div className="space-y-4">
            <Alert variant="success" title={t('acceptPage.successTitle')}>
              {t('acceptPage.successDescription', { role: t(`roles.${accepted.membership.role}`) })}
            </Alert>
            <Link to={`/app/${accepted.membership.shopId}/dashboard`}>
              <Button variant="primary" size="md" className="w-full">
                {t('acceptPage.goToShop')}
              </Button>
            </Link>
          </div>
        ) : previewLoading ? (
          <LoadingState variant="skeleton" rows={3} />
        ) : previewError ? (
          <div className="space-y-4">
            <ErrorState title={t('acceptPage.invalidTitle')} description={previewError} />
            <Link to="/welcome">
              <Button variant="secondary" size="sm" className="w-full">
                {t('acceptPage.backHome')}
              </Button>
            </Link>
          </div>
        ) : !preview ? (
          <div className="space-y-4">
            <ErrorState
              title={t('acceptPage.missingTokenTitle')}
              description={t('acceptPage.missingTokenDescription')}
            />
            <Link to="/welcome">
              <Button variant="secondary" size="sm" className="w-full">
                {t('acceptPage.backHome')}
              </Button>
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <dl className="space-y-2 rounded-[var(--radius-md)] border border-outline-variant bg-surface-container-low p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-on-surface-variant">{t('acceptPage.shopLabel')}</dt>
                <dd className="font-semibold text-on-surface">{preview.shopName}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-on-surface-variant">{t('fields.role')}</dt>
                <dd>
                  <Badge variant={getRoleBadgeVariant(preview.role)} dot>
                    {t(`roles.${preview.role}`)}
                  </Badge>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-on-surface-variant">{t('fields.email')}</dt>
                <dd className="font-mono text-on-surface">{preview.maskedEmail}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-on-surface-variant">{t('fields.expiresAt')}</dt>
                <dd className="font-mono tabular-nums text-on-surface">
                  {formatDateTimeIST(preview.expiresAt, locale)}
                </dd>
              </div>
            </dl>

            <Alert variant="info">{t('acceptPage.verificationRequirement')}</Alert>

            {acceptError && <Alert variant="error">{acceptError}</Alert>}

            {authStatus !== 'authenticated' || !user ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Link to="/auth/login" state={{ from: TOKEN_FREE_INVITE_PATH }} className="flex-1">
                  <Button variant="primary" size="md" className="w-full">
                    {t('acceptPage.signInToAccept')}
                  </Button>
                </Link>
                <Link
                  to="/auth/register"
                  state={{ from: TOKEN_FREE_INVITE_PATH }}
                  className="flex-1"
                >
                  <Button variant="secondary" size="md" className="w-full">
                    {t('acceptPage.createAccount')}
                  </Button>
                </Link>
              </div>
            ) : !user.emailVerified ? (
              <Alert variant="warning" title={t('acceptPage.emailUnverifiedTitle')}>
                {t('acceptPage.emailUnverifiedDescription')}
              </Alert>
            ) : (
              <Button
                variant="primary"
                size="md"
                className="w-full"
                loading={accepting}
                onClick={() => void handleAccept()}
              >
                {t('acceptPage.acceptAction')}
              </Button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
