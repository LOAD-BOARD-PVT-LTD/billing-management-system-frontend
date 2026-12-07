'use client';

import { useMutation } from '@tanstack/react-query';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import {
  saveArrearsRuleSettings,
  selectArrearsRuleSettings,
  type ArrearsRuleSettings,
} from '@/features/vehicle/compliance/api/arrears-settings.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export function useArrearsRuleSettings() {
  const tenantContext = useOptionalTenantContext();
  const sanghBranch = tenantContext?.sanghBranch?.trim() || undefined;
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectArrearsRuleSettings);
  const mutation = useMutation({
    mutationFn: async (settings: ArrearsRuleSettings) => {
      if (!query.data) throw new Error('बक्यौता नियम सेटिङ लोड भएको छैन।');
      return saveArrearsRuleSettings(settings, query.data, sanghBranch);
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
    save: (settings: ArrearsRuleSettings) => mutation.mutateAsync(settings),
  };
}
