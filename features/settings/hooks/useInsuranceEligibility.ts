'use client';

import { useMutation } from '@tanstack/react-query';
import {
  saveInsuranceEligibilitySettings,
  selectInsuranceEligibilitySettings,
  type InsuranceEligibilitySettings,
} from '@/features/settings/api/insurance-eligibility.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export function useInsuranceEligibility() {
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectInsuranceEligibilitySettings);
  const mutation = useMutation({
    mutationFn: async (settings: InsuranceEligibilitySettings) => {
      if (!query.data) throw new Error('Insurance eligibility सेटिङ लोड भएको छैन।');
      return saveInsuranceEligibilitySettings(settings, query.data);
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
    save: (settings: InsuranceEligibilitySettings) => mutation.mutateAsync(settings),
  };
}
