'use client';

import { useEffect, useState } from 'react';

import {
  fetchLoginTenantBranding,
  isLookupEligibleEmail,
  readCachedLoginTenantBranding,
  type LoginTenantBranding,
} from '@/features/auth/api/login-tenant-branding';

interface LookupState {
  email: string;
  branding: LoginTenantBranding | null;
  cleared: boolean;
}

export function useLoginTenantBranding(
  email: string,
  debounceMs = 300,
): { branding: LoginTenantBranding | null; isLookingUp: boolean } {
  const normalizedEmail = email.trim().toLowerCase();
  const isEligible = isLookupEligibleEmail(normalizedEmail);
  const [lookupState, setLookupState] = useState<LookupState | null>(null);

  useEffect(() => {
    if (!isEligible) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchLoginTenantBranding(normalizedEmail, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        if (result.status === 'found') {
          setLookupState({ email: normalizedEmail, branding: result.branding, cleared: false });
          return;
        }
        if (result.status === 'not_found') {
          setLookupState({ email: normalizedEmail, branding: null, cleared: true });
          return;
        }
        setLookupState({ email: normalizedEmail, branding: null, cleared: false });
      });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [debounceMs, isEligible, normalizedEmail]);

  if (!isEligible) {
    return { branding: null, isLookingUp: false };
  }

  if (lookupState?.email === normalizedEmail) {
    if (lookupState.branding) {
      return { branding: lookupState.branding, isLookingUp: false };
    }
    if (lookupState.cleared) {
      return { branding: null, isLookingUp: false };
    }
    return {
      branding: readCachedLoginTenantBranding(normalizedEmail),
      isLookingUp: false,
    };
  }

  const cachedBranding = readCachedLoginTenantBranding(normalizedEmail);
  return {
    branding: cachedBranding,
    isLookingUp: !cachedBranding,
  };
}
