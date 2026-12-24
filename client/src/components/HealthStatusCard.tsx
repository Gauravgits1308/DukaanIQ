import { useCallback, useEffect, useState } from 'react';
import type { Messages } from '../i18n';
import { ApiClientError } from '../lib/apiClient';
import { fetchApiHealth, type HealthCheckResult } from '../lib/health';

type HealthState =
  | { status: 'loading' }
  | { status: 'success'; result: HealthCheckResult }
  | { status: 'error'; message: string };

export function HealthStatusCard({ messages }: { messages: Messages }) {
  const [state, setState] = useState<HealthState>({ status: 'loading' });

  const checkHealth = useCallback(async (signal?: AbortSignal) => {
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
            : 'Unable to reach API';
      setState({ status: 'error', message });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void checkHealth(controller.signal);
    return () => controller.abort();
  }, [checkHealth]);

  const badgeClasses =
    state.status === 'success'
      ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-300'
      : state.status === 'error'
        ? 'bg-red-100 text-red-900 dark:bg-red-950/70 dark:text-red-300'
        : 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300';

  const badgeLabel =
    state.status === 'success'
      ? messages.healthConnected
      : state.status === 'error'
        ? messages.healthError
        : messages.healthChecking;

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            {messages.healthTitle}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{messages.healthSubtitle}</p>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${badgeClasses}`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                state.status === 'success'
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : state.status === 'error'
                    ? 'bg-red-600 dark:bg-red-400'
                    : 'animate-pulse bg-amber-500'
              }`}
            />
            {badgeLabel}
          </span>
          <button
            type="button"
            onClick={() => void checkHealth()}
            className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:opacity-85"
          >
            {messages.healthRecheck}
          </button>
        </div>
      </div>

      {state.status === 'success' && (
        <dl className="mt-5 grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-5 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg bg-[var(--surface-muted)] px-3.5 py-2.5">
            <dt className="text-xs text-[var(--text-secondary)]">{messages.labelService}</dt>
            <dd className="mt-0.5 font-medium">
              {state.result.data.service} v{state.result.data.version}
            </dd>
          </div>
          <div className="rounded-lg bg-[var(--surface-muted)] px-3.5 py-2.5">
            <dt className="text-xs text-[var(--text-secondary)]">{messages.labelEnvironment}</dt>
            <dd className="mt-0.5 font-medium">{state.result.data.environment}</dd>
          </div>
          <div className="rounded-lg bg-[var(--surface-muted)] px-3.5 py-2.5">
            <dt className="text-xs text-[var(--text-secondary)]">{messages.labelDatabase}</dt>
            <dd className="mt-0.5 font-medium">
              {messages.dbStatus[state.result.data.database.status]}
            </dd>
          </div>
          <div className="rounded-lg bg-[var(--surface-muted)] px-3.5 py-2.5">
            <dt className="text-xs text-[var(--text-secondary)]">{messages.labelLatency}</dt>
            <dd className="mt-0.5 font-medium">{state.result.latencyMs} ms</dd>
          </div>
          <div className="rounded-lg bg-[var(--surface-muted)] px-3.5 py-2.5">
            <dt className="text-xs text-[var(--text-secondary)]">{messages.labelUptime}</dt>
            <dd className="mt-0.5 font-medium">{state.result.data.uptimeSeconds}s</dd>
          </div>
          <div className="rounded-lg bg-[var(--surface-muted)] px-3.5 py-2.5">
            <dt className="text-xs text-[var(--text-secondary)]">{messages.labelRequestId}</dt>
            <dd className="mt-0.5 truncate font-mono text-xs">{state.result.data.requestId}</dd>
          </div>
        </dl>
      )}

      {state.status === 'error' && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {state.message}
        </p>
      )}
    </section>
  );
}
