'use client';

import { useCallback, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  buildGroupedSettingsDocumentFromResolved,
  fetchGroupedSettingsDocument,
  type GroupedSettingsDocument,
} from '@/features/settings/api/grouped-settings.api';
import { bootstrapKeys, settingsKeys } from '@/lib/query/query-keys';

const SETTINGS_STALE_TIME = 30 * 60 * 1000;
const SETTINGS_GC_TIME = typeof window === 'undefined' ? Infinity : 30 * 60 * 1000;

export interface UseGroupedSettingsQueryOptions {
  enabled?: boolean;
  requireFullDocument?: boolean;
}

export function useGroupedSettingsQuery<TSelected = GroupedSettingsDocument>(
  select?: (document: GroupedSettingsDocument) => TSelected,
  options?: UseGroupedSettingsQueryOptions,
) {
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const queryClient = useQueryClient();
  const tenantContext = useOptionalTenantContext();
  const sanghBranch = tenantContext?.sanghBranch?.trim() || undefined;
  const tenantKey = sanghBranch || tenantContext?.tenantId?.trim() || null;
  const requireFullDocument = options?.requireFullDocument === true;
  const resolvedDocument = useMemo(
    () => (requireFullDocument ? null : buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved)),
    [bootstrap?.settingsResolved, requireFullDocument],
  );
  const useResolvedBootstrap = !requireFullDocument && Boolean(resolvedDocument);
  const queryEnabled = (options?.enabled ?? true) && !useResolvedBootstrap && (
    requireFullDocument ? true : !bootstrapLoading
  );
  const queryKey = useMemo(() => {
    const baseQueryKey = useResolvedBootstrap ? settingsKeys.resolvedGrouped() : settingsKeys.grouped();
    return tenantKey ? ([...baseQueryKey, tenantKey] as const) : baseQueryKey;
  }, [tenantKey, useResolvedBootstrap]);

  useEffect(() => {
    if (useResolvedBootstrap && resolvedDocument) {
      queryClient.setQueryData(queryKey, resolvedDocument);
    }
  }, [queryClient, queryKey, resolvedDocument, useResolvedBootstrap]);

  return useQuery<GroupedSettingsDocument, Error, TSelected>({
    queryKey,
    queryFn: () => (
      useResolvedBootstrap && resolvedDocument
        ? Promise.resolve(resolvedDocument)
        : fetchGroupedSettingsDocument(sanghBranch)
    ),
    enabled: queryEnabled,
    ...(useResolvedBootstrap && resolvedDocument
      ? { initialData: resolvedDocument, initialDataUpdatedAt: Date.now() }
      : {}),
    staleTime: SETTINGS_STALE_TIME,
    gcTime: SETTINGS_GC_TIME,
    select,
  });
}

export function useResolvedSettingsQuery(enabled = true) {
  return useQuery({
    queryKey: settingsKeys.resolved(),
    queryFn: () => apiClient.get<Record<string, unknown>>(endpoints.settings.resolved),
    enabled,
    staleTime: SETTINGS_STALE_TIME,
    gcTime: SETTINGS_GC_TIME,
  });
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
