'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  saveFiscalYearSelectorSettings,
  selectFiscalYearSelectorSettings,
  type FiscalYearSelectorSettings,
} from '@/features/settings/api/fiscal-year-selector.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';
import { billingRulesKeys } from '@/lib/query/query-keys';

export function useFiscalYearSelectorSettings() {
  const queryClient = useQueryClient();
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectFiscalYearSelectorSettings);
  const saveMutation = useMutation({
    mutationFn: async (settings: FiscalYearSelectorSettings) => {
      if (!query.data) throw new Error('आर्थिक वर्ष चयनकर्ता सेटिङ लोड भएको छैन।');
      return saveFiscalYearSelectorSettings(settings, query.data);
    },
    onSuccess: async () => {
      await invalidateSettings();
      await queryClient.invalidateQueries({ queryKey: billingRulesKeys.config() });
    },
  });

  return {
    document: query.data,
    settings: query.data?.settings ?? null,
    isLoading: query.isLoading,
    isSaving: saveMutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : saveMutation.error instanceof Error ? saveMutation.error.message : null,
    reload: () => query.refetch(),
    save: (settings: FiscalYearSelectorSettings) => saveMutation.mutateAsync(settings),
  };
}
