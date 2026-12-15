import {
  asSettingRecord,
  fetchGroupedSettingsDocument,
  findGroupedSettingRecord,
  getSettingResourceId,
  parseSettingJson,
  updateGroupedSettingsSection,
  type GroupedSettingsDocument,
  type JsonRecord,
} from '@/features/settings/api/grouped-settings.api';

export interface ArrearsRuleSettings {
  paidExpired: {
    enabled: boolean;
    feeHeadId?: string;
    billingRuleId?: string;
  };
  monthlyPaid: {
    enabled: boolean;
    fiscalYear: string;
    feeHeadId?: string;
    billingRuleId?: string;
  };
}

export interface ArrearsRuleSettingsDocument {
  resourceId: string | null;
  settings: ArrearsRuleSettings;
}

export const DEFAULT_ARREARS_RULE_SETTINGS: ArrearsRuleSettings = {
  paidExpired: { enabled: false, feeHeadId: '' },
  monthlyPaid: { enabled: false, fiscalYear: '', feeHeadId: '' },
};

function parseLegacySettings(value: JsonRecord): ArrearsRuleSettings | null {
  const content = asSettingRecord(parseSettingJson(value.inner_content ?? value.innerContent));
  if (content?.key !== 'arrears-list-rules') return null;
  const paidExpired = asSettingRecord(content.paidExpired);
  const monthlyPaid = asSettingRecord(content.monthlyPaid);
  const monthlyFiscalYear = typeof monthlyPaid?.fiscalYear === 'string'
    ? monthlyPaid.fiscalYear
    : typeof monthlyPaid?.['fiscalYearId'] === 'string'
      ? monthlyPaid['fiscalYearId']
      : null;
  if (!paidExpired || !monthlyPaid
    || typeof paidExpired.enabled !== 'boolean'
    || (paidExpired.feeHeadId === undefined && typeof paidExpired.billingRuleId !== 'string')
    || (paidExpired.feeHeadId !== undefined && typeof paidExpired.feeHeadId !== 'string')
    || (paidExpired.billingRuleId !== undefined && typeof paidExpired.billingRuleId !== 'string')
    || typeof monthlyPaid.enabled !== 'boolean'
    || monthlyFiscalYear === null
    || (monthlyPaid.feeHeadId === undefined && typeof monthlyPaid.billingRuleId !== 'string')
    || (monthlyPaid.feeHeadId !== undefined && typeof monthlyPaid.feeHeadId !== 'string')
    || (monthlyPaid.billingRuleId !== undefined && typeof monthlyPaid.billingRuleId !== 'string')) {
    throw new Error('बक्यौता नियमको सुरक्षित गरिएको विवरण अमान्य छ।');
  }
  return {
    paidExpired: {
      enabled: paidExpired.enabled,
      feeHeadId: typeof paidExpired.feeHeadId === 'string' ? paidExpired.feeHeadId : '',
      ...(typeof paidExpired.billingRuleId === 'string' ? { billingRuleId: paidExpired.billingRuleId } : {}),
    },
    monthlyPaid: {
      enabled: monthlyPaid.enabled,
      fiscalYear: monthlyFiscalYear,
      feeHeadId: typeof monthlyPaid.feeHeadId === 'string' ? monthlyPaid.feeHeadId : '',
      ...(typeof monthlyPaid.billingRuleId === 'string' ? { billingRuleId: monthlyPaid.billingRuleId } : {}),
    },
  };
}

export function selectArrearsRuleSettings(
  grouped: GroupedSettingsDocument,
): ArrearsRuleSettingsDocument {
  if (grouped.rawRecords.length === 0 || findGroupedSettingRecord(grouped.rawRecords)) {
    return {
      resourceId: grouped.resourceId,
      settings: grouped.settings.arrears,
    };
  }

  const matches = grouped.rawRecords.flatMap((record): ArrearsRuleSettingsDocument[] => {
    const settings = parseLegacySettings(record);
    if (!settings) return [];
    const resourceId = getSettingResourceId(record);
    if (!resourceId) throw new Error('बक्यौता नियम सेटिङको resource ID भेटिएन।');
    return [{ resourceId, settings }];
  });
  if (matches.length > 1) throw new Error('बक्यौता नियमका एकभन्दा बढी सेटिङ भेटिए।');
  return matches[0] ?? { resourceId: null, settings: DEFAULT_ARREARS_RULE_SETTINGS };
}

export async function fetchArrearsRuleSettings(sanghBranch?: string): Promise<ArrearsRuleSettingsDocument> {
  return selectArrearsRuleSettings(await fetchGroupedSettingsDocument(sanghBranch));
}

export async function saveArrearsRuleSettings(
  settings: ArrearsRuleSettings,
  current: ArrearsRuleSettingsDocument,
  sanghBranch?: string,
): Promise<ArrearsRuleSettingsDocument> {
  if (settings.paidExpired.enabled && !settings.paidExpired.feeHeadId && !settings.paidExpired.billingRuleId) {
    throw new Error('तिरेको तर म्याद सकिएको सूचीका लागि शुल्क शीर्षक छान्नुहोस्।');
  }
  if (settings.monthlyPaid.enabled && (
    !settings.monthlyPaid.fiscalYear
    || (!settings.monthlyPaid.feeHeadId && !settings.monthlyPaid.billingRuleId)
  )) {
    throw new Error('मासिक तिरेको सूचीका लागि आर्थिक वर्ष र शुल्क शीर्षक छान्नुहोस्।');
  }

  const saved = await updateGroupedSettingsSection(
    (grouped) => ({ ...grouped, arrears: settings }),
    { sanghBranch, resourceIdHint: current.resourceId },
  );
  return { resourceId: saved.resourceId, settings };
}
