'use client';

import { useMutation } from '@tanstack/react-query';

import {
  saveLinkedFeeRules,
  selectLinkedFeeRules,
  type LinkedFeeRulesSettings,
} from '@/features/settings/api/linked-fee-rules.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export function useLinkedFeeRules() {
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectLinkedFeeRules);
  const saveMutation = useMutation({
    mutationFn: async (settings: LinkedFeeRulesSettings) => {
      if (!query.data) throw new Error('जोडिएको शुल्क नियम सेटिङ लोड भएको छैन।');
      return saveLinkedFeeRules(settings, query.data);
    },
    onSuccess: invalidateSettings,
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
    save: (settings: LinkedFeeRulesSettings) => saveMutation.mutateAsync(settings),
  };
}
