import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiClientError } from '../lib/apiClient';
import { fetchApiHealth, type HealthCheckResult } from '../lib/health';
import { StatusIndicator } from './data/StatusIndicator';
import { Alert } from './feedback/Alert';
import { Button } from './ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from './ui/Card';

type HealthState =
  | { status: 'loading' }
  | { status: 'success'; result: HealthCheckResult }
  | { status: 'error'; message: string };

export function HealthStatusCard() {
  const { t } = useTranslation('common');
  const [state, setState] = useState<HealthState>({ status: 'loading' });

  const checkHealth = useCallback(
    async (signal?: AbortSignal) => {
      setState({ status: 'loading' });
      try {
        const result = await fetchApiHealth(signal);
        setState({ status: 'success', result });
      } catch (error) {
        if (signal?.aborted) {
          return;
        }
        const message =
          error instanceof ApiClientError
            ? `${error.message} (${error.code})`
            : error instanceof Error
              ? error.message
              : t('health.error');
        setState({ status: 'error', message });
      }
    },
    [t],
  );

  useEffect(() => {
    const controller = new AbortController();
    void checkHealth(controller.signal);
    return () => controller.abort();
  }, [checkHealth]);

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{t('health.title')}</CardTitle>
          <CardDescription className="mt-1">{t('health.subtitle')}</CardDescription>
        </div>
        <div className="flex items-center gap-3">
          {state.status === 'success' && (
            <StatusIndicator tone="ok" label={t('health.connected')} />
          )}
          {state.status === 'loading' && (
            <StatusIndicator tone="pending" label={t('health.checking')} pulse />
          )}
          {state.status === 'error' && <StatusIndicator tone="error" label={t('health.error')} />}
          <Button
            variant="secondary"
            size="sm"
            leftIcon="refresh"
            onClick={() => void checkHealth()}
          >
            {t('health.recheck')}
          </Button>
        </div>
      </CardHeader>

      {state.status === 'success' && (
        <dl className="mt-5 grid grid-cols-1 gap-3 border-t border-outline-variant/70 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-[var(--radius-md)] bg-surface-container-low px-3.5 py-2.5">
            <dt className="text-xs text-on-surface-variant">{t('health.service')}</dt>
            <dd className="mt-0.5 font-medium tabular-nums">
              {state.result.data.service} v{state.result.data.version}
            </dd>
          </div>
          <div className="rounded-[var(--radius-md)] bg-surface-container-low px-3.5 py-2.5">
            <dt className="text-xs text-on-surface-variant">{t('health.environment')}</dt>
            <dd className="mt-0.5 font-medium">{state.result.data.environment}</dd>
          </div>
          <div className="rounded-[var(--radius-md)] bg-surface-container-low px-3.5 py-2.5">
            <dt className="text-xs text-on-surface-variant">{t('health.database')}</dt>
            <dd className="mt-0.5 font-medium">
              {t(`health.dbStatus.${state.result.data.database.status}`)}
            </dd>
          </div>
          <div className="rounded-[var(--radius-md)] bg-surface-container-low px-3.5 py-2.5">
            <dt className="text-xs text-on-surface-variant">{t('health.latency')}</dt>
            <dd className="mt-0.5 font-medium tabular-nums">{state.result.latencyMs} ms</dd>
          </div>
          <div className="rounded-[var(--radius-md)] bg-surface-container-low px-3.5 py-2.5">
            <dt className="text-xs text-on-surface-variant">{t('health.uptime')}</dt>
            <dd className="mt-0.5 font-medium tabular-nums">{state.result.data.uptimeSeconds}s</dd>
          </div>
          <div className="rounded-[var(--radius-md)] bg-surface-container-low px-3.5 py-2.5">
            <dt className="text-xs text-on-surface-variant">{t('health.requestId')}</dt>
            <dd className="mt-0.5 truncate font-mono text-xs">{state.result.data.requestId}</dd>
          </div>
        </dl>
      )}

      {state.status === 'error' && (
        <Alert variant="error" className="mt-4">
          {state.message}
        </Alert>
      )}
    </Card>
  );
}
