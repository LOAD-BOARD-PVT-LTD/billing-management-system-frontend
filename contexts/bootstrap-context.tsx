'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import {
  fetchSessionBootstrap,
  type BootstrapPayload,
} from '@/features/bootstrap/api/bootstrap.api';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import {
  accessKeys,
  administrationKeys,
  bootstrapKeys,
  permissionsKeys,
  settingsKeys,
} from '@/lib/query/query-keys';
import type { User } from '@/types/auth';

export interface BootstrapContextValue {
  bootstrap: BootstrapPayload | null;
  isLoading: boolean;
  isProjectedApiEnabled: boolean;
}

const DEFAULT_BOOTSTRAP_CONTEXT: BootstrapContextValue = {
  bootstrap: null,
  isLoading: false,
  isProjectedApiEnabled: process.env.NEXT_PUBLIC_ENABLE_PROJECTED_API === 'true',
};

const BootstrapContext = createContext<BootstrapContextValue>(DEFAULT_BOOTSTRAP_CONTEXT);
const BOOTSTRAP_GC_TIME = typeof window === 'undefined' ? Infinity : 30 * 60 * 1000;

export function seedBootstrapCaches(
  queryClient: QueryClient,
  bootstrap: BootstrapPayload | null,
  user: Pick<User, 'id' | 'tenantId' | 'role'> | null | undefined,
): void {
  if (!bootstrap || !user) return;
  const updatedAt = Date.now();
  if (bootstrap.permissions) {
    queryClient.setQueryData(
      permissionsKeys.me(user.id, user.tenantId, user.role),
      bootstrap.permissions,
      { updatedAt },
    );
  }
  if (bootstrap.access) {
    queryClient.setQueryData(accessKeys.selectableBranches(), bootstrap.access, { updatedAt });
  }
  if (bootstrap.hasCompleteBranchDetails && bootstrap.branches.length > 0) {
    queryClient.setQueryData(administrationKeys.branches(), bootstrap.branches, { updatedAt });
  }
  if (bootstrap.hasBillingEntities) {
    queryClient.setQueryData(administrationKeys.billingEntities(), bootstrap.billingEntities, { updatedAt });
  }
  if (bootstrap.settingsResolved) {
    queryClient.setQueryData(settingsKeys.resolved(), bootstrap.settingsResolved, { updatedAt });
    const resolvedGrouped = buildGroupedSettingsDocumentFromResolved(bootstrap.settingsResolved);
    if (resolvedGrouped) {
      queryClient.setQueryData(settingsKeys.resolvedGrouped(), resolvedGrouped, { updatedAt });
    }
  }
  if (bootstrap.fiscalYears) {
    queryClient.setQueryData(
      settingsKeys.fiscalYearSelector(),
      {
        currentFiscalYear: bootstrap.fiscalYears.currentFiscalYear,
        selectableYears: bootstrap.fiscalYears.selectableYears,
        archivedYears: bootstrap.fiscalYears.archivedYears,
        allWindowYears: bootstrap.fiscalYears.selectableYears,
        yearsBack: 4,
        yearsForward: 1,
      },
      { updatedAt },
    );
  }
}

export function BootstrapProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, authReady } = useAuth();
  const queryClient = useQueryClient();

  const enabled = authReady && isAuthenticated && Boolean(user);
  const query = useQuery<BootstrapPayload | null>({
    queryKey: bootstrapKeys.session(user?.id, user?.tenantId),
    queryFn: async ({ signal }) => {
      const payload = await fetchSessionBootstrap(signal, user);
      seedBootstrapCaches(queryClient, payload, user);
      return payload;
    },
    enabled,
    staleTime: 5 * 60 * 1000,
    gcTime: BOOTSTRAP_GC_TIME,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  const bootstrap = isAuthenticated ? (query.data ?? null) : null;

  useEffect(() => {
    if (!bootstrap || !user) return;
    if (
      (bootstrap.permissions && !queryClient.getQueryData(permissionsKeys.me(user.id, user.tenantId, user.role)))
      || (bootstrap.access && !queryClient.getQueryData(accessKeys.selectableBranches()))
      || (bootstrap.hasCompleteBranchDetails && bootstrap.branches.length > 0 && !queryClient.getQueryData(administrationKeys.branches()))
      || (bootstrap.hasBillingEntities && !queryClient.getQueryData(administrationKeys.billingEntities()))
      || (bootstrap.settingsResolved && !queryClient.getQueryData(settingsKeys.resolved()))
    ) {
      seedBootstrapCaches(queryClient, bootstrap, user);
    }
  }, [bootstrap, queryClient, user]);

  const isLoading = enabled && query.isLoading;
  const isProjectedApiEnabled = Boolean(bootstrap) || process.env.NEXT_PUBLIC_ENABLE_PROJECTED_API === 'true';

  const value = useMemo<BootstrapContextValue>(
    () => ({
      bootstrap,
      isLoading,
      isProjectedApiEnabled,
    }),
    [bootstrap, isLoading, isProjectedApiEnabled],
  );

  return (
    <BootstrapContext.Provider value={value}>
      {children}
    </BootstrapContext.Provider>
  );
}

export function useBootstrapContext(): BootstrapContextValue {
  return useContext(BootstrapContext);
}
