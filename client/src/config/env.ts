export type Locale = 'en' | 'hi';

const rawApiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
const rawLocale = (import.meta.env.VITE_DEFAULT_LOCALE as string | undefined) ?? 'en';

export const clientEnv = {
  apiBaseUrl: rawApiBaseUrl.replace(/\/+$/, ''),
  defaultLocale: (rawLocale === 'hi' ? 'hi' : 'en') as Locale,
};
