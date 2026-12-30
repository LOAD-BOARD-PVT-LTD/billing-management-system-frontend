'use client';

import { useMutation } from '@tanstack/react-query';
import { useCallback } from 'react';

import { useOptionalTenantContext } from '@/contexts/tenant-context';
import type { LodbodIntegrationSettings } from '@/features/settings/api/grouped-settings.api';
import {
  DEFAULT_LODBOD_INTEGRATION_SETTINGS,
  saveLodbodIntegrationSettings,
  selectLodbodIntegrationSettings,
} from '@/features/settings/api/lodbod-integration.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export function useLodbodIntegrationSettings(explicitSanghBranch?: string) {
  const tenantContext = useOptionalTenantContext();
  const sanghBranch = explicitSanghBranch?.trim() || tenantContext?.sanghBranch?.trim() || undefined;
  const query = useGroupedSettingsQuery(selectLodbodIntegrationSettings, {
    requireLodbodIntegration: true,
  });
  const invalidateSettingsCache = useInvalidateSettingsCache();

  const saveMutation = useMutation({
    mutationFn: (nextSettings: LodbodIntegrationSettings) => saveLodbodIntegrationSettings(
      nextSettings,
      query.data ?? {
        resourceId: null,
        settings: DEFAULT_LODBOD_INTEGRATION_SETTINGS,
      },
      sanghBranch,
    ),
    onSuccess: async () => {
      await invalidateSettingsCache();
    },
  });

  const reload = useCallback(() => query.refetch(), [query]);
  const save = useCallback(
    (nextSettings: LodbodIntegrationSettings) => saveMutation.mutateAsync(nextSettings),
    [saveMutation],
  );

  return {
    settings: query.data?.settings ?? DEFAULT_LODBOD_INTEGRATION_SETTINGS,
    resourceId: query.data?.resourceId ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isSaving: saveMutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : saveMutation.error instanceof Error
        ? saveMutation.error.message
        : null,
    reload,
    save,
  };
}
