'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  buildGroupedSettingsDocumentFromResolved,
  fetchGroupedSettingsDocument,
  hasResolvedGeneralBillingSetting,
  hasResolvedLodbodIntegrationSetting,
  hasResolvedReceiptTemplateSetting,
  type GroupedSettingsDocument,
} from '@/features/settings/api/grouped-settings.api';
import { bootstrapKeys, settingsKeys } from '@/lib/query/query-keys';

export interface UseGroupedSettingsQueryOptions {
  enabled?: boolean;
  sanghBranch?: string;
  requireFullDocument?: boolean;
  requireGeneralBilling?: boolean;
  requireLodbodIntegration?: boolean;
  requireReceiptTemplate?: boolean;
}

export function useGroupedSettingsQuery<TSelected = GroupedSettingsDocument>(
  select?: (document: GroupedSettingsDocument) => TSelected,
  options?: UseGroupedSettingsQueryOptions,
) {
  const {
    bootstrap,
    isLoading: bootstrapLoading,
    isFetching: bootstrapFetching,
    isUnauthenticated,
    error: bootstrapError,
    refetch: refetchBootstrap,
  } = useBootstrapContext();
  const tenantContext = useOptionalTenantContext();
  const rawExplicitBranch = options?.sanghBranch?.trim() ?? '';
  const explicitSanghBranch = (
    rawExplicitBranch && rawExplicitBranch.toLowerCase() !== 'all'
      ? rawExplicitBranch
      : undefined
  );
  const contextSanghBranch = tenantContext?.sanghBranch?.trim() || undefined;
  const sanghBranch = explicitSanghBranch ?? contextSanghBranch;
  const tenantKey = explicitSanghBranch || contextSanghBranch || tenantContext?.tenantId?.trim() || null;
  const bypassBootstrapCache = Boolean(explicitSanghBranch);
  const requireFullDocument = bypassBootstrapCache
    || options?.requireFullDocument === true
    || (
      options?.requireGeneralBilling === true
      && !hasResolvedGeneralBillingSetting(bootstrap?.settingsResolved)
    )
    || (
      options?.requireLodbodIntegration === true
      && !hasResolvedLodbodIntegrationSetting(bootstrap?.settingsResolved)
    )
    || (
      options?.requireReceiptTemplate === true
      && !hasResolvedReceiptTemplateSetting(bootstrap?.settingsResolved)
    );
  const resolvedDocument = useMemo(
    () => (requireFullDocument ? null : buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved)),
    [bootstrap?.settingsResolved, requireFullDocument],
  );
  const useResolvedBootstrap = !requireFullDocument && Boolean(resolvedDocument);
  const isEnabled = options?.enabled ?? true;
  const shouldFetchFallback = (
    isEnabled
    && !isUnauthenticated
    && (bypassBootstrapCache || !bootstrapLoading)
    && !useResolvedBootstrap
  );

  const queryKey = useMemo(() => {
    const baseQueryKey = useResolvedBootstrap ? settingsKeys.resolvedGrouped() : settingsKeys.grouped();
    if (explicitSanghBranch) {
      return [...baseQueryKey, 'branch', explicitSanghBranch] as const;
    }
    return tenantKey ? ([...baseQueryKey, tenantKey] as const) : baseQueryKey;
  }, [explicitSanghBranch, tenantKey, useResolvedBootstrap]);

  const query = useQuery<GroupedSettingsDocument, Error, TSelected>({
    queryKey,
    queryFn: () => fetchGroupedSettingsDocument(sanghBranch),
    enabled: shouldFetchFallback,
    select,
  });

  const selectedResolvedData = useMemo(() => {
    if (!useResolvedBootstrap || !resolvedDocument) return undefined;
    return (select ? select(resolvedDocument) : resolvedDocument) as TSelected;
  }, [resolvedDocument, select, useResolvedBootstrap]);

  const refetchFromBootstrap = useCallback(async () => {
    const result = await refetchBootstrap();
    return {
      ...query,
      data: selectedResolvedData,
      error: result.error instanceof Error ? result.error : null,
    };
  }, [query, refetchBootstrap, selectedResolvedData]);

  return useMemo(() => {
    if (useResolvedBootstrap) {
      return {
        ...query,
        data: selectedResolvedData,
        isLoading: false,
        isPending: false,
        isFetching: bootstrapFetching,
        isError: false,
        error: null,
        isSuccess: true,
        status: 'success',
        refetch: refetchFromBootstrap,
      } as unknown as UseQueryResult<TSelected, Error>;
    }

    if (!bypassBootstrapCache && isEnabled && !isUnauthenticated && bootstrapLoading) {
      return {
        ...query,
        isLoading: true,
        isPending: true,
        isFetching: true,
        error: bootstrapError,
      } as UseQueryResult<TSelected, Error>;
    }

    return query;
  }, [
    bootstrapError,
    bootstrapFetching,
    bootstrapLoading,
    bypassBootstrapCache,
    isEnabled,
    isUnauthenticated,
    query,
    refetchFromBootstrap,
    selectedResolvedData,
    useResolvedBootstrap,
  ]);
}

export function useResolvedSettingsQuery(enabled = true) {
  const {
    bootstrap,
    isLoading: bootstrapLoading,
    isFetching: bootstrapFetching,
    isUnauthenticated,
    refetch: refetchBootstrap,
  } = useBootstrapContext();
  const hasBootstrapResolved = Boolean(bootstrap?.settingsResolved);
  const shouldFetchFallback = enabled && !isUnauthenticated && !bootstrapLoading && !hasBootstrapResolved;

  const query = useQuery<Record<string, unknown>, Error>({
    queryKey: settingsKeys.resolved(),
    queryFn: () => apiClient.get<Record<string, unknown>>(endpoints.settings.resolved),
    enabled: shouldFetchFallback,
  });

  const bootstrapData = (bootstrap?.settingsResolved ?? undefined) as Record<string, unknown> | undefined;
  const refetchFromBootstrap = useCallback(async () => {
    const result = await refetchBootstrap();
    return {
      ...query,
      data: bootstrapData,
      error: result.error instanceof Error ? result.error : null,
    };
  }, [bootstrapData, query, refetchBootstrap]);

  return useMemo(() => {
    if (hasBootstrapResolved) {
      return {
        ...query,
        data: bootstrapData,
        isLoading: false,
        isPending: false,
        isFetching: bootstrapFetching,
        isError: false,
        error: null,
        isSuccess: true,
        status: 'success',
        refetch: refetchFromBootstrap,
      } as unknown as UseQueryResult<Record<string, unknown>, Error>;
    }

    if (enabled && !isUnauthenticated && bootstrapLoading) {
      return {
        ...query,
        isLoading: true,
        isPending: true,
        isFetching: true,
      } as UseQueryResult<Record<string, unknown>, Error>;
    }

    return query;
  }, [
    bootstrapData,
    bootstrapFetching,
    bootstrapLoading,
    enabled,
    hasBootstrapResolved,
    isUnauthenticated,
    query,
    refetchFromBootstrap,
  ]);
}

export function useInvalidateSettingsCache() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: settingsKeys.grouped() }),
      queryClient.invalidateQueries({ queryKey: settingsKeys.resolvedGrouped() }),
      queryClient.invalidateQueries({ queryKey: settingsKeys.resolved() }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]);
  }, [queryClient]);
}
