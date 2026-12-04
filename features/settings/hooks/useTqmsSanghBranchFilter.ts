'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  saveTqmsSanghBranchFilter,
  selectTqmsSanghBranchFilter,
} from '@/features/settings/api/tqms-sangh-branch-filter.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';
import { billingKeys, vehicleResourceKeys } from '@/lib/query/query-keys';

export function useTqmsSanghBranchFilter(options?: { enabled?: boolean }) {
  const queryClient = useQueryClient();
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectTqmsSanghBranchFilter, options);
  const saveMutation = useMutation({
    mutationFn: async (branchName: string) => {
      if (!query.data) throw new Error('TQMS संघ शाखा फिल्टर सेटिङ लोड भएको छैन।');
      return saveTqmsSanghBranchFilter(branchName, query.data);
    },
    onSuccess: async () => {
      await Promise.all([
        invalidateSettings(),
        queryClient.invalidateQueries({ queryKey: billingKeys.all }),
        queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
      ]);
    },
  });

  return {
    document: query.data,
    branchName: query.data?.branchName ?? '',
    isLoading: query.isLoading,
    loadError: query.error instanceof Error ? query.error.message : null,
    isSaving: saveMutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : saveMutation.error instanceof Error ? saveMutation.error.message : null,
    reload: () => query.refetch(),
    save: saveMutation.mutateAsync,
  };
}
