import { normalizeFiscalYear } from '@/features/billing-rules/utils/fee-head-name-validation';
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

export interface LinkedFeeRule {
  id: string;
  fiscalYear: string;
  sourceFeeHeadId: string;
  linkedFeeHeadId: string;
  active: boolean;
  oncePerFiscalYear: boolean;
}

export interface LinkedFeeRulesSettings {
  enabled: boolean;
  rules: LinkedFeeRule[];
}

export interface LinkedFeeRulesDocument {
  resourceId: string | null;
  settings: LinkedFeeRulesSettings;
}

export const DEFAULT_LINKED_FEE_RULES_SETTINGS: LinkedFeeRulesSettings = {
  enabled: false,
  rules: [],
};

function parseLegacySettings(value: JsonRecord): LinkedFeeRulesSettings | null {
  const content = asSettingRecord(parseSettingJson(value.inner_content ?? value.innerContent));
  if (content?.key !== 'linked-fee-rules') return null;
  if (typeof content.enabled !== 'boolean' || !Array.isArray(content.rules)) {
    throw new Error('जोडिएको शुल्क नियमको सुरक्षित गरिएको विवरण अमान्य छ।');
  }
  const rules = content.rules.map((item): LinkedFeeRule => {
    const rule = asSettingRecord(item);
    const ruleFiscalYear = typeof rule?.fiscalYear === 'string'
      ? rule.fiscalYear
      : typeof rule?.['fiscalYearId'] === 'string'
        ? rule['fiscalYearId']
        : null;
    if (!rule
      || typeof rule.id !== 'string'
      || ruleFiscalYear === null
      || typeof rule.sourceFeeHeadId !== 'string'
      || typeof rule.linkedFeeHeadId !== 'string'
      || typeof rule.active !== 'boolean'
      || typeof rule.oncePerFiscalYear !== 'boolean') {
      throw new Error('जोडिएको शुल्क नियमको एउटा विवरण अमान्य छ।');
    }
    return {
      id: rule.id,
      fiscalYear: ruleFiscalYear,
      sourceFeeHeadId: rule.sourceFeeHeadId,
      linkedFeeHeadId: rule.linkedFeeHeadId,
      active: rule.active,
      oncePerFiscalYear: rule.oncePerFiscalYear,
    };
  });
  return { enabled: content.enabled, rules };
}

export function validateLinkedFeeRules(settings: LinkedFeeRulesSettings): void {
  const seenPairs = new Set<string>();
  for (const rule of settings.rules) {
    if (!rule.fiscalYear || !rule.sourceFeeHeadId || !rule.linkedFeeHeadId) {
      throw new Error('प्रत्येक नियममा आर्थिक वर्ष, स्रोत शुल्क र जोडिने शुल्क छान्नुहोस्।');
    }
    if (rule.sourceFeeHeadId === rule.linkedFeeHeadId) {
      throw new Error('स्रोत शुल्क र जोडिने शुल्क एउटै हुन मिल्दैन।');
    }
    const pairKey = `${normalizeFiscalYear(rule.fiscalYear)}:${rule.sourceFeeHeadId.trim()}:${rule.linkedFeeHeadId.trim()}`;
    if (seenPairs.has(pairKey)) {
      throw new Error('एउटै आर्थिक वर्षमा उस्तै जोडिएको शुल्क नियम दोहोरिएको छ।');
    }
    seenPairs.add(pairKey);
  }
}

export function selectLinkedFeeRules(grouped: GroupedSettingsDocument): LinkedFeeRulesDocument {
  if (grouped.rawRecords.length === 0 || findGroupedSettingRecord(grouped.rawRecords)) {
    return {
      resourceId: grouped.resourceId,
      settings: grouped.settings.linkedFeeRules,
    };
  }

  const matches = grouped.rawRecords
    .map((value) => ({ resourceId: getSettingResourceId(value), settings: parseLegacySettings(value) }))
    .filter((value): value is { resourceId: string | null; settings: LinkedFeeRulesSettings } => value.settings !== null);
  if (matches.length > 1) throw new Error('एकभन्दा बढी जोडिएको शुल्क नियम सेटिङ भेटिए।');
  return matches[0] ?? { resourceId: null, settings: DEFAULT_LINKED_FEE_RULES_SETTINGS };
}

export async function fetchLinkedFeeRules(sanghBranch?: string): Promise<LinkedFeeRulesDocument> {
  return selectLinkedFeeRules(await fetchGroupedSettingsDocument(sanghBranch));
}

export async function saveLinkedFeeRules(
  settings: LinkedFeeRulesSettings,
  current: LinkedFeeRulesDocument,
  sanghBranch?: string,
): Promise<LinkedFeeRulesDocument> {
  validateLinkedFeeRules(settings);
  const saved = await updateGroupedSettingsSection(
    (grouped) => ({ ...grouped, linkedFeeRules: settings }),
    { sanghBranch, resourceIdHint: current.resourceId },
  );
  return { resourceId: saved.resourceId, settings };
}
