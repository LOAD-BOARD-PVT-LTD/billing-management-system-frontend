'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  fetchGroupedSettingsDocument,
  type GroupedSettingsDocument,
} from '@/features/settings/api/grouped-settings.api';
import { settingsKeys } from '@/lib/query/query-keys';

const SETTINGS_GC_TIME = typeof window === 'undefined' ? Infinity : 15 * 60 * 1000;

export function useGroupedSettingsQuery<TSelected = GroupedSettingsDocument>(
  select?: (document: GroupedSettingsDocument) => TSelected,
) {
  return useQuery<GroupedSettingsDocument, Error, TSelected>({
    queryKey: settingsKeys.grouped(),
    queryFn: () => fetchGroupedSettingsDocument(),
    staleTime: 2 * 60 * 1000,
    gcTime: SETTINGS_GC_TIME,
    select,
  });
}

export function useResolvedSettingsQuery(enabled = true) {
  return useQuery({
    queryKey: settingsKeys.resolved(),
    queryFn: () => apiClient.get<Record<string, unknown>>(endpoints.settings.resolved),
    enabled,
    staleTime: 2 * 60 * 1000,
    gcTime: SETTINGS_GC_TIME,
  });
}

export function useInvalidateSettingsCache() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: settingsKeys.grouped() }),
      queryClient.invalidateQueries({ queryKey: settingsKeys.resolved() }),
    ]);
  }, [queryClient]);
}
