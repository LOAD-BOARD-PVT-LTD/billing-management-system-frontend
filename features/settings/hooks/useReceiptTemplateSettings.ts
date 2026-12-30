'use client';

import { useMutation } from '@tanstack/react-query';

import {
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  type ReceiptTemplateSettings,
} from '@/features/settings/api/grouped-settings.api';
import {
  saveReceiptTemplateSettings,
  selectReceiptTemplateSettings,
} from '@/features/settings/api/receipt-template.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export interface UseReceiptTemplateSettingsOptions {
  enabled?: boolean;
  sanghBranch?: string;
}

export function useReceiptTemplateSettings(
  options?: UseReceiptTemplateSettingsOptions,
) {
  const invalidateSettingsCache = useInvalidateSettingsCache();
  const query = useGroupedSettingsQuery(selectReceiptTemplateSettings, {
    enabled: options?.enabled,
    requireReceiptTemplate: true,
  });

  const saveMutation = useMutation({
    mutationFn: (nextTemplate: ReceiptTemplateSettings) => (
      saveReceiptTemplateSettings(nextTemplate, options?.sanghBranch)
    ),
    onSuccess: async () => {
      await invalidateSettingsCache();
    },
  });

  return {
    template: query.data ?? {
      ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
      contactBranches: [],
    },
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isSaving: saveMutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : saveMutation.error instanceof Error
        ? saveMutation.error.message
        : null,
    save: saveMutation.mutateAsync,
    reload: query.refetch,
  };
}
