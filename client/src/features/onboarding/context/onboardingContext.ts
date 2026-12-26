import { createContext, useContext } from 'react';
import type { CreateShopRequest, CreateShopResponse } from '@dukaaniq/contracts';

export type OnboardingDraft = Partial<CreateShopRequest> & {
  ownerName?: string;
};

export interface OnboardingContextValue {
  draft: OnboardingDraft;
  updateDraft: (patch: Partial<OnboardingDraft>) => void;
  clearDraft: () => void;
  createdResult: CreateShopResponse | null;
  setCreatedResult: (result: CreateShopResponse | null) => void;
}

export const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function useOnboarding(): OnboardingContextValue {
  const context = useContext(OnboardingContext);
  if (!context) {
    throw new Error('useOnboarding must be used within an OnboardingProvider');
  }
  return context;
}
