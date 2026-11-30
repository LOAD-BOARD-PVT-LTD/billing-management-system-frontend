'use client';

import { useMutation } from '@tanstack/react-query';

import {
  saveReceiptCancelWindow,
  selectReceiptCancelWindow,
  type ReceiptCancelWindow,
} from '@/features/settings/api/receipt-cancel-window.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export function useReceiptCancelWindow() {
  const invalidateSettings = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectReceiptCancelWindow);
  const saveMutation = useMutation({
    mutationFn: async (policy: ReceiptCancelWindow) => {
      if (!query.data) throw new Error('रसिद रद्द समय सीमा सेटिङ लोड भएको छैन।');
      return saveReceiptCancelWindow(policy, query.data);
    },
    onSuccess: invalidateSettings,
  });

  return {
    document: query.data,
    policy: query.data?.policy ?? null,
    isLoading: query.isLoading,
    isSaving: saveMutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : saveMutation.error instanceof Error ? saveMutation.error.message : null,
    reload: () => query.refetch(),
    save: (policy: ReceiptCancelWindow) => saveMutation.mutate(policy),
  };
}
