'use client';

import { useMutation } from '@tanstack/react-query';

import {
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  normalizeReceiptTemplateRecord,
  normalizeSanghCode,
  updateGroupedSettingsSection,
  type ReceiptTemplateSettings,
} from '@/features/settings/api/grouped-settings.api';
import {
  saveReceiptTemplateSettings,
  selectReceiptTemplateSettings,
  validateReceiptTemplateSettings,
} from '@/features/settings/api/receipt-template.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';

export interface UseReceiptTemplateSettingsOptions {
  enabled?: boolean;
  sanghBranch?: string;
}

export interface SaveReceiptTemplateOptions {
  clearLogoUrl?: boolean;
  sanghCode?: string;
}

interface SaveReceiptTemplateMutationInput {
  template: ReceiptTemplateSettings;
  clearLogoUrl?: boolean;
  sanghCode?: string;
}

export function useReceiptTemplateSettings(
  options?: UseReceiptTemplateSettingsOptions,
) {
  const invalidateSettingsCache = useInvalidateSettingsCache();
  const explicitSanghBranch = (
    options?.sanghBranch?.trim() && options.sanghBranch.trim().toLowerCase() !== 'all'
      ? options.sanghBranch.trim()
      : undefined
  );
  const query = useGroupedSettingsQuery(selectReceiptTemplateSettings, {
    enabled: options?.enabled,
    sanghBranch: explicitSanghBranch,
    requireReceiptTemplate: true,
  });

  const saveMutation = useMutation({
    mutationFn: async (input: SaveReceiptTemplateMutationInput) => {
      const hasSanghCodeUpdate = input.sanghCode !== undefined;
      if (input.clearLogoUrl || hasSanghCodeUpdate) {
        const normalized = normalizeReceiptTemplateRecord(input.template);
        const validationError = validateReceiptTemplateSettings(normalized);
        if (validationError) {
          throw new Error(validationError);
        }
        const result = await updateGroupedSettingsSection(
          (current) => ({
            ...current,
            receiptTemplate: normalized,
            ...(input.clearLogoUrl ? { logoUrl: '' } : {}),
            ...(hasSanghCodeUpdate ? { sanghCode: normalizeSanghCode(input.sanghCode) } : {}),
          }),
          explicitSanghBranch ? { sanghBranch: explicitSanghBranch } : undefined,
        );
        return {
          resourceId: result.resourceId,
          settings: result.settings.receiptTemplate,
        };
      }
      return saveReceiptTemplateSettings(input.template, explicitSanghBranch);
    },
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
    save: (nextTemplate: ReceiptTemplateSettings, saveOptions?: SaveReceiptTemplateOptions) => (
      saveMutation.mutateAsync({
        template: nextTemplate,
        clearLogoUrl: saveOptions?.clearLogoUrl,
        sanghCode: saveOptions?.sanghCode,
      })
    ),
    reload: query.refetch,
  };
}
