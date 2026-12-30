import {
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  normalizeReceiptTemplateRecord,
  updateGroupedSettingsSection,
  type GroupedSettingsDocument,
  type ReceiptTemplateSettings,
} from '@/features/settings/api/grouped-settings.api';

export function selectReceiptTemplateSettings(
  document: GroupedSettingsDocument,
): ReceiptTemplateSettings {
  return document.settings.receiptTemplate ?? {
    ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
    contactBranches: [],
  };
}

export function normalizeReceiptTemplateSettings(
  input: Partial<ReceiptTemplateSettings>,
): ReceiptTemplateSettings {
  return normalizeReceiptTemplateRecord(input);
}

export function validateReceiptTemplateSettings(
  input: ReceiptTemplateSettings,
): string | null {
  const title = input.receiptTitle.trim();
  if (!title) {
    return 'Receipt title is required.';
  }
  if (title.length > 80) {
    return 'Receipt title must be 80 characters or fewer.';
  }
  if (input.footerNote.trim().length > 240) {
    return 'Footer note must be 240 characters or fewer.';
  }
  return null;
}

export async function saveReceiptTemplateSettings(
  nextTemplate: ReceiptTemplateSettings,
  sanghBranch?: string,
): Promise<{ resourceId: string; settings: ReceiptTemplateSettings }> {
  const normalized = normalizeReceiptTemplateSettings(nextTemplate);
  const validationError = validateReceiptTemplateSettings(normalized);
  if (validationError) {
    throw new Error(validationError);
  }
  const result = await updateGroupedSettingsSection(
    (current) => ({
      ...current,
      receiptTemplate: normalized,
    }),
    sanghBranch ? { sanghBranch } : undefined,
  );
  return {
    resourceId: result.resourceId,
    settings: result.settings.receiptTemplate,
  };
}
