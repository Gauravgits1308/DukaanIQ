import { useEffect, useState } from 'react';
import { HealthStatusCard } from './components/HealthStatusCard';
import { clientEnv, type Locale } from './config/env';
import { translations } from './i18n';
import { formatIndianNumber, formatInrFromPaise } from './lib/format';
import { useTheme, type ThemeMode } from './theme/themeContext';

const LOCALE_STORAGE_KEY = 'dukaaniq-locale';
const SAMPLE_BILL_PAISE = 12_345_650;
const SAMPLE_UNITS_SOLD = 123_456;

function getInitialLocale(): Locale {
  if (typeof window === 'undefined') {
    return clientEnv.defaultLocale;
  }
  const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  return stored === 'hi' || stored === 'en' ? stored : clientEnv.defaultLocale;
}

export function App() {
  const { mode, setMode } = useTheme();
  const [locale, setLocale] = useState<Locale>(getInitialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  }, [locale]);

  const messages = translations[locale];
  const themeOptions: { value: ThemeMode; label: string }[] = [
    { value: 'light', label: messages.themeLight },
    { value: 'dark', label: messages.themeDark },
    { value: 'system', label: messages.themeSystem },
  ];

  return (
    <div className="min-h-screen bg-[var(--surface-page)] text-[var(--text-primary)] transition-colors">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--surface-card)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#145a43] text-lg font-extrabold text-white shadow-sm">
              D<span className="text-[#e6a23c]">Q</span>
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight">
                <span className="text-[#145a43] dark:text-[#6fd1ae]">Dukaan</span>
                <span className="text-[#e6a23c]">IQ</span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">{messages.tagline}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5 text-xs"
              role="group"
              aria-label={messages.languageLabel}
            >
              {(['en', 'hi'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setLocale(option)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                    locale === option
                      ? 'bg-[#145a43] text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {option === 'en' ? 'EN' : 'हिं'}
                </button>
              ))}
            </div>

            <div
              className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5 text-xs"
              role="group"
              aria-label={messages.themeLabel}
            >
              {themeOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setMode(option.value)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                    mode === option.value
                      ? 'bg-[#145a43] text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-5 py-10">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-7 shadow-sm">
          <span className="inline-block rounded-full bg-[#e6a23c]/20 px-3 py-1 text-xs font-semibold text-[#8c5a0d] dark:text-[#f2be6b]">
            {messages.phaseBadge}
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
            {messages.heroTitle}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--text-secondary)] sm:text-base">
            {messages.heroDescription}
          </p>
        </section>

        <HealthStatusCard messages={messages} />

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-sm">
          <h2 className="text-lg font-semibold">{messages.readinessTitle}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-[var(--surface-muted)] p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                {messages.readinessCurrencyLabel}
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[#145a43] dark:text-[#6fd1ae]">
                {formatInrFromPaise(SAMPLE_BILL_PAISE, locale)}
              </p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {messages.readinessCurrencyHint}
              </p>
            </div>
            <div className="rounded-xl bg-[var(--surface-muted)] p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                {messages.readinessQuantityLabel}
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[#145a43] dark:text-[#6fd1ae]">
                {formatIndianNumber(SAMPLE_UNITS_SOLD, locale)}
              </p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {messages.readinessQuantityHint}
              </p>
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-sm">
            <h2 className="text-base font-semibold text-[#145a43] dark:text-[#6fd1ae]">
              {messages.scopeBuiltTitle}
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
              {messages.scopeBuiltItems.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#145a43] dark:bg-[#6fd1ae]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-sm">
            <h2 className="text-base font-semibold text-[#8c5a0d] dark:text-[#f2be6b]">
              {messages.scopeNextTitle}
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
              {messages.scopeNextItems.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#e6a23c]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
    </div>
  );
}
export default App;
