'use client';

import { useMutation } from '@tanstack/react-query';
import {
  saveVatSettings,
  selectVatSettings,
  type VatSettings,
} from '@/features/settings/api/vat-settings.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export function useVatSettings() {
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectVatSettings);
  const mutation = useMutation({
    mutationFn: async (settings: VatSettings) => {
      if (!query.data) throw new Error('VAT सेटिङ लोड भएको छैन।');
      return saveVatSettings(settings, query.data);
    },
    onSuccess: invalidateSettings,
  });

  return {
    document: query.data,
    settings: query.data?.settings,
    isLoading: query.isLoading,
    isSaving: mutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : mutation.error instanceof Error ? mutation.error.message : null,
    reload: () => query.refetch(),
    save: (settings: VatSettings) => mutation.mutateAsync(settings),
  };
}
