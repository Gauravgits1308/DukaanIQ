import type { Locale } from '../config/env';

export interface Messages {
  tagline: string;
  phaseBadge: string;
  heroTitle: string;
  heroDescription: string;
  themeLabel: string;
  themeLight: string;
  themeDark: string;
  themeSystem: string;
  languageLabel: string;
  healthTitle: string;
  healthSubtitle: string;
  healthChecking: string;
  healthConnected: string;
  healthError: string;
  healthRecheck: string;
  labelService: string;
  labelEnvironment: string;
  labelDatabase: string;
  labelLatency: string;
  labelUptime: string;
  labelRequestId: string;
  dbStatus: {
    not_configured: string;
    disconnected: string;
    connecting: string;
    connected: string;
    disconnecting: string;
  };
  readinessTitle: string;
  readinessCurrencyLabel: string;
  readinessCurrencyHint: string;
  readinessQuantityLabel: string;
  readinessQuantityHint: string;
  scopeTitle: string;
  scopeBuiltTitle: string;
  scopeBuiltItems: string[];
  scopeNextTitle: string;
  scopeNextItems: string[];
}

export const translations: Record<Locale, Messages> = {
  en: {
    tagline: 'Multi-tenant Retail SaaS for India',
    phaseBadge: 'Phase 1 • Project Foundation',
    heroTitle: 'Built for reliable daily store operations.',
    heroDescription:
      'The monorepo foundation is live with typed API communication, light/dark/system themes, bilingual UI support, and INR formatting from integer paise.',
    themeLabel: 'Theme',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeSystem: 'System',
    languageLabel: 'Language',
    healthTitle: 'Backend API Health',
    healthSubtitle: 'Live check via GET /api/v1/health',
    healthChecking: 'Checking backend connection…',
    healthConnected: 'Connected',
    healthError: 'Backend unreachable',
    healthRecheck: 'Recheck',
    labelService: 'Service',
    labelEnvironment: 'Environment',
    labelDatabase: 'MongoDB',
    labelLatency: 'Latency',
    labelUptime: 'Uptime',
    labelRequestId: 'Request ID',
    dbStatus: {
      not_configured: 'Not configured (Phase 1 default)',
      disconnected: 'Disconnected',
      connecting: 'Connecting…',
      connected: 'Connected',
      disconnecting: 'Disconnecting…',
    },
    readinessTitle: 'India-Ready Formatting Foundation',
    readinessCurrencyLabel: 'Sample Bill Total (paise → INR)',
    readinessCurrencyHint: 'Stored as 12345650 paise (integer minor units)',
    readinessQuantityLabel: 'Sample Monthly Units Sold',
    readinessQuantityHint: 'Indian lakh/crore grouping via Intl.NumberFormat',
    scopeTitle: 'Milestone Boundaries',
    scopeBuiltTitle: 'Ready in Phase 1',
    scopeBuiltItems: [
      'Modular monorepo (client, server, ml-service, docs)',
      'Express + TypeScript API with validated env and error handler',
      'Live frontend-to-backend health check via Vite dev proxy',
      'Theme, English/Hindi dictionary, and INR formatting foundations',
    ],
    scopeNextTitle: 'Deferred to Later Phases',
    scopeNextItems: [
      'Authentication, sessions, and invitations',
      'Multi-tenant shop isolation and RBAC enforcement',
      'Inventory ledger, POS billing, and Razorpay subscriptions',
      'FastAPI demand forecasting and reorder models',
    ],
  },
  hi: {
    tagline: 'भारत के लिए मल्टी-टेनेंट रिटेल SaaS',
    phaseBadge: 'फ़ेज़ 1 • प्रोजेक्ट फ़ाउंडेशन',
    heroTitle: 'दुकान के रोज़मर्रा के कामों के लिए भरोसेमंद आधार।',
    heroDescription:
      'यह फ़ाउंडेशन टाइप्ड API कनेक्शन, लाइट/डार्क/सिस्टम थीम, हिंदी-अंग्रेज़ी UI और पैसे (integer paise) से INR फ़ॉर्मेटिंग के साथ तैयार है।',
    themeLabel: 'थीम',
    themeLight: 'लाइट',
    themeDark: 'डार्क',
    themeSystem: 'सिस्टम',
    languageLabel: 'भाषा',
    healthTitle: 'बैकएंड API स्थिति',
    healthSubtitle: 'GET /api/v1/health से लाइव जाँच',
    healthChecking: 'बैकएंड कनेक्शन जाँचा जा रहा है…',
    healthConnected: 'कनेक्टेड',
    healthError: 'बैकएंड उपलब्ध नहीं है',
    healthRecheck: 'फिर से जाँचें',
    labelService: 'सर्विस',
    labelEnvironment: 'एनवायरनमेंट',
    labelDatabase: 'MongoDB',
    labelLatency: 'लेटेंसी',
    labelUptime: 'अपटाइम',
    labelRequestId: 'रिक्वेस्ट ID',
    dbStatus: {
      not_configured: 'कॉन्फ़िगर नहीं है (फ़ेज़ 1 डिफ़ॉल्ट)',
      disconnected: 'डिस्कनेक्टेड',
      connecting: 'कनेक्ट हो रहा है…',
      connected: 'कनेक्टेड',
      disconnecting: 'डिस्कनेक्ट हो रहा है…',
    },
    readinessTitle: 'भारत के लिए तैयार फ़ॉर्मेटिंग आधार',
    readinessCurrencyLabel: 'उदाहरण बिल राशि (पैसे → INR)',
    readinessCurrencyHint: '12345650 पैसे (integer minor units) के रूप में संग्रहित',
    readinessQuantityLabel: 'मासिक बिक्री इकाइयाँ (उदाहरण)',
    readinessQuantityHint: 'Intl.NumberFormat द्वारा भारतीय संख्या समूह',
    scopeTitle: 'फ़ेज़ 1 की सीमा',
    scopeBuiltTitle: 'फ़ेज़ 1 में तैयार',
    scopeBuiltItems: [
      'मॉड्यूलर मोनोरेपो (client, server, ml-service, docs)',
      'Express + TypeScript API, env वैलिडेशन और एरर हैंडलर',
      'Vite प्रॉक्सी के ज़रिए लाइव फ़्रंटएंड-बैकएंड हेल्थ चेक',
      'थीम, हिंदी/अंग्रेज़ी डिक्शनरी और INR फ़ॉर्मेटिंग आधार',
    ],
    scopeNextTitle: 'अगले फ़ेज़ के लिए',
    scopeNextItems: [
      'ऑथेंटिकेशन, सेशन और स्टाफ़ आमंत्रण',
      'मल्टी-टेनेंट शॉप आइसोलेशन और RBAC सुरक्षा',
      'इन्वेंटरी लेजर, POS बिलिंग और Razorpay सब्सक्रिप्शन',
      'FastAPI डिमांड फ़ोरकास्टिंग और रीऑर्डर मॉडल',
    ],
  },
};
