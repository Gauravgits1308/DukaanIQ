import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { clientEnv, type Locale } from '../config/env';
import { en } from './locales/en';
import { hi } from './locales/hi';

export const LOCALE_STORAGE_KEY = 'dukaaniq-locale';

export const I18N_NAMESPACES = [
  'common',
  'auth',
  'dashboard',
  'inventory',
  'pos',
  'purchases',
  'customers',
  'analytics',
  'staff',
  'subscription',
  'settings',
  'admin',
] as const;

export type I18nNamespace = (typeof I18N_NAMESPACES)[number];

function getInitialLocale(): Locale {
  if (typeof window === 'undefined') {
    return clientEnv.defaultLocale;
  }
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'en' || stored === 'hi') {
      return stored;
    }
  } catch {
    // Ignore storage access errors.
  }
  return clientEnv.defaultLocale;
}

const initialLocale = getInitialLocale();

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources: {
      en,
      hi,
    },
    lng: initialLocale,
    fallbackLng: 'en',
    ns: [...I18N_NAMESPACES],
    defaultNS: 'common',
    interpolation: {
      escapeValue: false,
    },
  });
}

function applyDocumentLocale(locale: Locale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

applyDocumentLocale(initialLocale);

export async function setAppLocale(locale: Locale): Promise<void> {
  await i18n.changeLanguage(locale);
  applyDocumentLocale(locale);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage access errors.
    }
  }
}

export default i18n;
