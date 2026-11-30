'use client';

import { useMutation } from '@tanstack/react-query';
import {
  saveMahasangReportSettings,
  selectMahasangReportSettings,
  type MahasangReportSettings,
} from '@/features/settings/api/mahasang-report-settings.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export function useMahasangReportSettings() {
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectMahasangReportSettings);

  const mutation = useMutation({
    mutationFn: async (settings: MahasangReportSettings) => {
      if (!query.data) throw new Error('महासंघ रिपोर्ट सेटिङ लोड भएको छैन।');
      return saveMahasangReportSettings(settings, query.data);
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
    save: (settings: MahasangReportSettings) => mutation.mutateAsync(settings),
  };
}
