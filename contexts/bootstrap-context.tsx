'use client';

import {
  createContext,
  useContext,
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
  isFetching: boolean;
  isUnauthenticated: boolean;
  error: Error | null;
  isProjectedApiEnabled: boolean;
  isVehicleReconciliationV2Enabled: boolean;
  refetch: () => Promise<{ error: unknown }>;
}

const DEFAULT_BOOTSTRAP_CONTEXT: BootstrapContextValue = {
  bootstrap: null,
  isLoading: false,
  isFetching: false,
  isUnauthenticated: false,
  error: null,
  isProjectedApiEnabled: process.env.NEXT_PUBLIC_ENABLE_PROJECTED_API === 'true',
  isVehicleReconciliationV2Enabled: false,
  refetch: async () => ({ error: null }),
};

const BootstrapContext = createContext<BootstrapContextValue>(DEFAULT_BOOTSTRAP_CONTEXT);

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

export interface BootstrapProviderProps {
  children: ReactNode;
  initialBootstrap?: BootstrapPayload | null;
}

export function BootstrapProvider({
  children,
  initialBootstrap = null,
}: BootstrapProviderProps) {
  const { user, isAuthenticated, authReady } = useAuth();
  const queryClient = useQueryClient();

  const enabled = authReady && isAuthenticated && Boolean(user);
  const isUnauthenticated = authReady && (!isAuthenticated || !user);
  const query = useQuery<BootstrapPayload | null>({
    queryKey: bootstrapKeys.session(user?.id, user?.tenantId),
    queryFn: async ({ signal }) => {
      const data = await fetchSessionBootstrap(signal, user);
      seedBootstrapCaches(queryClient, data, user);
      return data;
    },
    enabled,
    retry: false,
    refetchOnWindowFocus: true,
  });

  const bootstrap = isAuthenticated ? (query.data ?? initialBootstrap ?? null) : null;

  const isLoading = !authReady || (enabled && !bootstrap && (query.isPending || query.isLoading));
  const isFetching = enabled && query.isFetching;
  const error = query.error instanceof Error ? query.error : null;
  const isProjectedApiEnabled = Boolean(bootstrap) || process.env.NEXT_PUBLIC_ENABLE_PROJECTED_API === 'true';
  const isVehicleReconciliationV2Enabled = Boolean(bootstrap?.capabilities?.vehicleReconciliationV2);

  const value = useMemo<BootstrapContextValue>(
    () => ({
      bootstrap,
      isLoading,
      isFetching,
      isUnauthenticated,
      error,
      isProjectedApiEnabled,
      isVehicleReconciliationV2Enabled,
      refetch: query.refetch,
    }),
    [
      bootstrap,
      error,
      isFetching,
      isLoading,
      isProjectedApiEnabled,
      isUnauthenticated,
      isVehicleReconciliationV2Enabled,
      query.refetch,
    ],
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
