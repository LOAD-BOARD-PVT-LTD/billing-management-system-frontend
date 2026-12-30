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
    noticeLines: [],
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
  if (input.organizationNameEnglish.trim().length > 160) {
    return 'English organization name must be 160 characters or fewer.';
  }
  if (input.emailOverride.trim().length > 120) {
    return 'Email override must be 120 characters or fewer.';
  }
  if (input.noticeTitle.trim().length > 40) {
    return 'Notice heading must be 40 characters or fewer.';
  }
  if (input.noticeLines.length > 10) {
    return 'Notice box supports at most 10 lines.';
  }
  if (input.noticeLines.some((line) => line.trim().length > 260)) {
    return 'Each notice line must be 260 characters or fewer.';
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
