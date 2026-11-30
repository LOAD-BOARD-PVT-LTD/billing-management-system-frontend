'use client';

import { useMutation } from '@tanstack/react-query';

import {
  saveDisplacedTaggingSetting,
  selectDisplacedTaggingSetting,
} from '@/features/settings/api/displaced-tagging.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export function useDisplacedTaggingSetting() {
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectDisplacedTaggingSetting);
  const mutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      if (!query.data) throw new Error('विस्थापित ट्याग सेटिङ लोड भएको छैन।');
      return saveDisplacedTaggingSetting(enabled, query.data);
    },
    onSuccess: invalidateSettings,
  });

  return {
    setting: query.data,
    enabled: query.data?.enabled ?? true,
    isLoading: query.isLoading,
    isSaving: mutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : mutation.error instanceof Error ? mutation.error.message : null,
    reload: () => query.refetch(),
    save: mutation.mutateAsync,
  };
}
