'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  fetchGroupedSettingsDocument,
  type GroupedSettingsDocument,
} from '@/features/settings/api/grouped-settings.api';
import { bootstrapKeys, settingsKeys } from '@/lib/query/query-keys';

export interface UseGroupedSettingsQueryOptions {
  enabled?: boolean;
  requireFullDocument?: boolean;
}

export function useGroupedSettingsQuery<TSelected = GroupedSettingsDocument>(
  select?: (document: GroupedSettingsDocument) => TSelected,
  options?: UseGroupedSettingsQueryOptions,
) {
  const tenantContext = useOptionalTenantContext();
  const sanghBranch = tenantContext?.sanghBranch?.trim() || undefined;
  const tenantKey = sanghBranch || tenantContext?.tenantId?.trim() || null;
  const queryKey = useMemo(
    () => (tenantKey ? ([...settingsKeys.grouped(), tenantKey] as const) : settingsKeys.grouped()),
    [tenantKey],
  );

  return useQuery<GroupedSettingsDocument, Error, TSelected>({
    queryKey,
    queryFn: () => fetchGroupedSettingsDocument(sanghBranch),
    enabled: options?.enabled ?? true,
    select,
  });
}

export function useResolvedSettingsQuery(enabled = true) {
  return useQuery({
    queryKey: settingsKeys.resolved(),
    queryFn: () => apiClient.get<Record<string, unknown>>(endpoints.settings.resolved),
    enabled,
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
