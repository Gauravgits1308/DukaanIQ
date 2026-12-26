import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CreateShopResponse } from '@dukaaniq/contracts';
import { useAuth } from '../../auth/context/authContext';
import { OnboardingContext, type OnboardingDraft } from './onboardingContext';

const DEFAULT_DRAFT: OnboardingDraft = {
  shopType: 'KIRANA_GENERAL',
  businessCategory: 'GROCERIES_STAPLES',
  state: 'Maharashtra',
  billingPreference: 'THERMAL_WHATSAPP',
  taxConfig: 'NON_GST',
  openingHours: '07:00 AM - 10:00 PM',
  weeklySchedule: 'Open all 7 days',
};

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const previousUserIdRef = useRef<string | null>(null);
  const [draft, setDraft] = useState<OnboardingDraft>(DEFAULT_DRAFT);
  const [createdResult, setCreatedResult] = useState<CreateShopResponse | null>(null);

  // Clear onboarding draft and created shop state when user logs out or switches accounts.
  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (previousUserIdRef.current !== null && previousUserIdRef.current !== currentUserId) {
      setDraft(DEFAULT_DRAFT);
      setCreatedResult(null);
    }
    previousUserIdRef.current = currentUserId;
  }, [user]);

  const updateDraft = (patch: Partial<OnboardingDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const clearDraft = () => {
    setDraft(DEFAULT_DRAFT);
  };

  return (
    <OnboardingContext.Provider
      value={{ draft, updateDraft, clearDraft, createdResult, setCreatedResult }}
    >
      {children}
    </OnboardingContext.Provider>
  );
}
