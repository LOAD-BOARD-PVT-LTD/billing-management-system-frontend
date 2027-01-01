import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { resolveTenantHeaderValue } from '@/lib/api/request-context';
import { fetchAllResourceRows } from '@/lib/api/stream-resource';
import type { VatSettings } from '@/features/settings/api/vat-settings.api';
import type { LinkedFeeRule, LinkedFeeRulesSettings } from '@/features/settings/api/linked-fee-rules.api';
import type { ReceiptCancelWindow } from '@/features/settings/api/receipt-cancel-window.api';
import type { FiscalYearSelectorSettings } from '@/features/settings/api/fiscal-year-selector.api';
import type { InsuranceEligibilitySettings } from '@/features/settings/api/insurance-eligibility.api';
import {
  DEFAULT_MAHASANG_REPORT_SETTINGS,
  normalizeMahasangReportSettings,
  type MahasangReportSettings,
} from '@/features/settings/utils/mahasang-report-settings';
import type { ArrearsRuleSettings } from '@/features/vehicle/compliance/api/arrears-settings.api';
import {
  DEFAULT_SMS_SETTINGS,
  validateSmsTemplatesSettings,
} from '@/features/notifications/utils/notification-settings-validation';
import type { SmsTemplatesSettings } from '@/features/notifications/types';
import { formatNepaliFiscalYearLabel, parseFiscalYear } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

export const GROUPED_SETTINGS_SCHEMA_VERSION = 1 as const;

export type BillingFiscalYearAccessStatus = 'OPEN' | 'CLOSED';

export interface BillingFiscalYearControlEntry {
  fiscalYear: string;
  status: BillingFiscalYearAccessStatus;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface BillingFiscalYearAccessSettings {
  previousYear: BillingFiscalYearControlEntry | null;
  nextYear: BillingFiscalYearControlEntry | null;
}

export interface GroupedFiscalYearPreferences {
  selector: FiscalYearSelectorSettings;
  billingAccess: BillingFiscalYearAccessSettings;
}

export interface LodbodIntegrationSettings {
  restrictFeeHeads: boolean;
  allowedFeeHeadIds: string[];
}

export type ReceiptTemplatePreset = 'classic_standard' | 'modern_bordered' | 'compact_thermal' | 'lumbini_official';

export type ReceiptPageSize = 'A5' | 'A4';

export function getDefaultReceiptPageSize(layout: ReceiptTemplatePreset): ReceiptPageSize {
  return layout === 'lumbini_official' ? 'A4' : 'A5';
}

export function normalizeReceiptPageSize(
  value: unknown,
  layout: ReceiptTemplatePreset = 'classic_standard',
): ReceiptPageSize {
  if (typeof value === 'string') {
    const upper = value.trim().toUpperCase();
    if (upper === 'A4') return 'A4';
    if (upper === 'A5') return 'A5';
  }
  return getDefaultReceiptPageSize(layout);
}

export const LUMBINI_DEFAULT_NOTICE_LINES: readonly string[] = [
  'संघबाट दुर्घटना सुविधा प्राप्त गर्न दर्ता, मासिक शुल्क तथा तेश्रो पक्ष बीमा अनिवार्य गरिएको छ।',
  'मासिक शुल्कको म्याद समाप्त हुनासाथ पुनः मासिक शुल्क काट्नुहोला अन्यथा संघ जवाफदेही हुने छैन।',
  'संघको बसन्तपुर धर्मकाटाँमा अनिवार्य तौल गराउनुपर्नेछ। अन्यथा संघबाट दुर्घटना सुविधाबाट बन्चित हुने छ।',
  'बिलबुक, जाँचपास, परमिट कागज पत्र फेल भएको खण्डमा जवाफदेही स्वयम् गाडी धनीको हुनेछ, संघको जवाफदेही हुनेछैन।',
];

export interface ReceiptTemplateContactBranch {
  name: string;
  phones: string;
}

export interface ReceiptTemplateSettings {
  layout: ReceiptTemplatePreset;
  pageSize: ReceiptPageSize;
  organizationNameOverride: string;
  organizationNameEnglish: string;
  officeAddressOverride: string;
  regionalOfficeText: string;
  emailOverride: string;
  organizationPurpose: string;
  receiptTitle: string;
  showLogo: boolean;
  showPanNumber: boolean;
  showRegistrationNumber: boolean;
  showBranchContacts: boolean;
  showWatermark: boolean;
  contactBranches: ReceiptTemplateContactBranch[];
  noticeTitle: string;
  noticeLines: string[];
  footerNote: string;
}

export const DEFAULT_RECEIPT_TEMPLATE_SETTINGS: ReceiptTemplateSettings = {
  layout: 'classic_standard',
  pageSize: 'A5',
  organizationNameOverride: '',
  organizationNameEnglish: '',
  officeAddressOverride: '',
  regionalOfficeText: '',
  emailOverride: '',
  organizationPurpose: 'सदस्यता / सदस्यता नवीकरण / हितकोष शुल्क',
  receiptTitle: 'नगदी रसिद',
  showLogo: true,
  showPanNumber: true,
  showRegistrationNumber: true,
  showBranchContacts: true,
  showWatermark: true,
  contactBranches: [],
  noticeTitle: 'नोट:',
  noticeLines: [],
  footerNote: '',
};

export const SANGH_CODE_PATTERN = /^[A-Z0-9-]{2,16}$/u;

export function normalizeSanghCode(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

export function sanitizeSanghCodeInput(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9-]/gu, '').slice(0, 16);
}

export function validateSanghCode(value: string): string | null {
  const normalized = normalizeSanghCode(value);
  if (!normalized) {
    return 'Sangh code is required (e.g. NRB, LMB, PKR).';
  }
  if (!SANGH_CODE_PATTERN.test(normalized)) {
    return 'Sangh code must be 2–16 uppercase letters, numbers, or hyphens (e.g. NRB, LMB, PKR).';
  }
  return null;
}

export interface GroupedSettingsContent {
  SanghBranch: string;
  sanghCode?: string;
  schemaVersion: 1;
  logoUrl?: string;
  fiscalYear: GroupedFiscalYearPreferences;
  arrears: ArrearsRuleSettings;
  linkedFeeRules: LinkedFeeRulesSettings;
  vat: VatSettings;
  smsSettings: SmsTemplatesSettings;
  insuranceEligibility: InsuranceEligibilitySettings;
  receiptCancelWindow: ReceiptCancelWindow;
  receiptTemplate: ReceiptTemplateSettings;
  displacedTagging: {
    enabled: boolean;
  };
  generalBilling: {
    enabled: boolean;
  };
  lodbodIntegration: LodbodIntegrationSettings;
  mahasangReport: MahasangReportSettings;
}

export interface GroupedSettingsDocument {
  resourceId: string | null;
  settings: GroupedSettingsContent;
  rawRecords: JsonRecord[];
  needsMigration: boolean;
}

export type JsonRecord = Record<string, unknown>;

export const DEFAULT_GROUPED_SETTINGS: GroupedSettingsContent = {
  SanghBranch: '',
  schemaVersion: 1,
  fiscalYear: {
    selector: {
      yearsBack: 4,
      yearsForward: 1,
      archivedYears: [],
    },
    billingAccess: {
      previousYear: null,
      nextYear: null,
    },
  },
  arrears: {
    paidExpired: { enabled: false, feeHeadId: '' },
    monthlyPaid: { enabled: false, fiscalYear: '', feeHeadId: '' },
  },
  linkedFeeRules: {
    enabled: false,
    rules: [],
  },
  vat: {
    enabled: false,
    rate: 13,
    billingEntityIds: [],
  },
  smsSettings: DEFAULT_SMS_SETTINGS,
  insuranceEligibility: {
    enabled: false,
    ruleIds: [],
    minPaidRules: 1,
  },
  receiptCancelWindow: {
    enabled: false,
    hours: 24,
  },
  receiptTemplate: DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  displacedTagging: {
    enabled: true,
  },
  generalBilling: {
    enabled: false,
  },
  lodbodIntegration: {
    restrictFeeHeads: false,
    allowedFeeHeadIds: [],
  },
  mahasangReport: DEFAULT_MAHASANG_REPORT_SETTINGS,
};

export function asSettingRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

export function parseSettingJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

export function extractSettingRows(value: unknown, errorMessage = 'सेटिङ पढ्न सकिएन।'): JsonRecord[] {
  const parsed = parseSettingJson(value);
  if (Array.isArray(parsed)) {
    return parsed.flatMap((item) => {
      const record = asSettingRecord(item);
      return record ? [record] : Array.isArray(item) ? extractSettingRows(item, errorMessage) : [];
    });
  }
  const record = asSettingRecord(parsed);
  if (!record) throw new Error(errorMessage);
  for (const key of ['data', 'items', 'results', 'resources', 'records', 'result']) {
    if (record[key] !== undefined) return extractSettingRows(record[key], errorMessage);
  }
  if (record.resource_name === 'SettingResource' || record.resourceName === 'SettingResource') return [record];
  if (record.inner_content !== undefined || record.innerContent !== undefined) return [record];
  throw new Error(errorMessage);
}

export function getSettingResourceId(record: JsonRecord): string | null {
  for (const [key, value] of Object.entries(record)) {
    if (!['id', 'resourceid', 'resource_id', 'settingid', 'setting_id'].includes(key.toLocaleLowerCase())) continue;
    if (typeof value === 'string' || typeof value === 'number') {
      const normalized = String(value).trim();
      if (normalized) return normalized;
    }
  }
  return null;
}

export function extractResponseResourceId(value: unknown): string | null {
  const parsed = parseSettingJson(value);
  if (Array.isArray(parsed)) return parsed.length ? extractResponseResourceId(parsed[0]) : null;
  const record = asSettingRecord(parsed);
  if (!record) return null;
  const id = getSettingResourceId(record);
  if (id) return id;
  for (const key of ['data', 'result', 'resource', 'record', 'setting']) {
    const nestedId = extractResponseResourceId(record[key]);
    if (nestedId) return nestedId;
  }
  return null;
}

function normalizeBranch(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeScopedSanghBranch(value: unknown): string {
  const trimmed = normalizeBranch(value);
  return trimmed && trimmed.toLowerCase() !== 'all' ? trimmed : '';
}

function normalizeBranchKey(value: unknown): string {
  return normalizeBranch(value).replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function normalizeFiscalYearLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const parsed = parseFiscalYear(value.trim());
  return parsed !== null ? formatNepaliFiscalYearLabel(parsed) : null;
}

function normalizeBillingFiscalYearControlEntry(raw: unknown): BillingFiscalYearControlEntry | null {
  const record = asSettingRecord(raw);
  if (!record) return null;
  const fiscalYear = normalizeFiscalYearLabel(record.fiscalYear);
  if (!fiscalYear) return null;
  const updatedAt = typeof record.updatedAt === 'string' && record.updatedAt.trim()
    ? record.updatedAt.trim()
    : null;
  const updatedBy = typeof record.updatedBy === 'string' && record.updatedBy.trim()
    ? record.updatedBy.trim()
    : null;
  return {
    fiscalYear,
    status: record.status === 'OPEN' ? 'OPEN' : 'CLOSED',
    updatedAt,
    updatedBy,
  };
}

function normalizeLinkedFeeRulesList(raw: unknown): LinkedFeeRule[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): LinkedFeeRule[] => {
    const rule = asSettingRecord(item);
    if (!rule || typeof rule.id !== 'string') return [];
    const fiscalYear = typeof rule.fiscalYear === 'string'
      ? rule.fiscalYear
      : typeof rule.fiscalYearId === 'string'
        ? rule.fiscalYearId
        : '';
    if (
      typeof rule.sourceFeeHeadId !== 'string'
      || typeof rule.linkedFeeHeadId !== 'string'
      || typeof rule.active !== 'boolean'
      || typeof rule.oncePerFiscalYear !== 'boolean'
    ) {
      return [];
    }
    return [{
      id: rule.id,
      fiscalYear,
      sourceFeeHeadId: rule.sourceFeeHeadId,
      linkedFeeHeadId: rule.linkedFeeHeadId,
      active: rule.active,
      oncePerFiscalYear: rule.oncePerFiscalYear,
    }];
  });
}

function normalizeLodbodIntegrationSettings(raw: unknown): LodbodIntegrationSettings {
  const record = asSettingRecord(raw);
  if (!record) {
    return {
      restrictFeeHeads: false,
      allowedFeeHeadIds: [],
    };
  }
  const restrictFeeHeads = typeof record.restrictFeeHeads === 'boolean'
    ? record.restrictFeeHeads
    : typeof record.enabled === 'boolean'
      ? record.enabled
      : false;
  const rawIds = Array.isArray(record.allowedFeeHeadIds) ? record.allowedFeeHeadIds : [];
  const allowedFeeHeadIds: string[] = [];
  const seen = new Set<string>();
  for (const item of rawIds) {
    if (typeof item !== 'string' && typeof item !== 'number') continue;
    const trimmed = String(item).trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    allowedFeeHeadIds.push(trimmed);
  }
  return {
    restrictFeeHeads,
    allowedFeeHeadIds,
  };
}

function normalizeReceiptTemplatePreset(value: unknown): ReceiptTemplatePreset {
  if (
    value === 'modern_bordered'
    || value === 'compact_thermal'
    || value === 'lumbini_official'
    || value === 'classic_standard'
  ) {
    return value;
  }
  return 'classic_standard';
}

function normalizeReceiptTemplateNoticeLines(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 10);
}

function normalizeReceiptTemplateContactBranches(value: unknown): ReceiptTemplateContactBranch[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      const rec = asSettingRecord(entry);
      if (!rec) return null;
      const name = typeof rec.name === 'string' ? rec.name.trim() : '';
      const phones = typeof rec.phones === 'string'
        ? rec.phones.trim()
        : Array.isArray(rec.phoneNumbers)
          ? rec.phoneNumbers
            .filter((phone): phone is string => typeof phone === 'string' && Boolean(phone.trim()))
            .map((phone) => phone.trim())
            .join(', ')
          : '';
      if (!name && !phones) return null;
      return { name, phones };
    })
    .filter((entry): entry is ReceiptTemplateContactBranch => entry !== null);
}

export function normalizeReceiptTemplateRecord(raw: unknown): ReceiptTemplateSettings {
  const rec = asSettingRecord(raw);
  if (!rec) {
    return {
      ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
      contactBranches: [],
      noticeLines: [],
    };
  }
  const readStr = (key: string, fallback: string) => (
    typeof rec[key] === 'string' ? (rec[key] as string).trim() : fallback
  );
  const readBool = (key: string, fallback: boolean) => (
    typeof rec[key] === 'boolean' ? (rec[key] as boolean) : fallback
  );
  const layout = normalizeReceiptTemplatePreset(rec.layout);
  return {
    layout,
    pageSize: normalizeReceiptPageSize(rec.pageSize, layout),
    organizationNameOverride: readStr('organizationNameOverride', ''),
    organizationNameEnglish: readStr('organizationNameEnglish', ''),
    officeAddressOverride: readStr('officeAddressOverride', ''),
    regionalOfficeText: readStr('regionalOfficeText', ''),
    emailOverride: readStr('emailOverride', ''),
    organizationPurpose: readStr('organizationPurpose', DEFAULT_RECEIPT_TEMPLATE_SETTINGS.organizationPurpose),
    receiptTitle: readStr('receiptTitle', DEFAULT_RECEIPT_TEMPLATE_SETTINGS.receiptTitle) || DEFAULT_RECEIPT_TEMPLATE_SETTINGS.receiptTitle,
    showLogo: readBool('showLogo', true),
    showPanNumber: readBool('showPanNumber', true),
    showRegistrationNumber: readBool('showRegistrationNumber', true),
    showBranchContacts: readBool('showBranchContacts', true),
    showWatermark: readBool('showWatermark', true),
    contactBranches: normalizeReceiptTemplateContactBranches(rec.contactBranches),
    noticeTitle: readStr('noticeTitle', DEFAULT_RECEIPT_TEMPLATE_SETTINGS.noticeTitle) || DEFAULT_RECEIPT_TEMPLATE_SETTINGS.noticeTitle,
    noticeLines: normalizeReceiptTemplateNoticeLines(rec.noticeLines),
    footerNote: readStr('footerNote', ''),
  };
}

function isGroupedSettingContent(content: JsonRecord | null): content is JsonRecord {
  if (!content) return false;
  if (typeof content.key === 'string') return false;
  return (
    typeof content.schemaVersion === 'number'
    || typeof content.SanghBranch === 'string'
    || typeof content.sanghCode === 'string'
    || typeof content.sangh_code === 'string'
    || content.integrations !== undefined
    || content.fiscalYear !== undefined
    || content.billing !== undefined
    || content.notifications !== undefined
    || content.insurance !== undefined
    || content.receipts !== undefined
    || content.reports !== undefined
    || content.vehicleManagement !== undefined
    || content.arrears !== undefined
    || content.linkedFeeRules !== undefined
    || content.vat !== undefined
    || content.smsSettings !== undefined
    || content.insuranceEligibility !== undefined
    || content.receiptCancelWindow !== undefined
    || content.receiptTemplate !== undefined
    || content.displacedTagging !== undefined
    || content.generalBilling !== undefined
    || content.lodbodIntegration !== undefined
    || content.mahasangReport !== undefined
  );
}

function mergeGroupedContent(content: JsonRecord, record?: JsonRecord): GroupedSettingsContent {
  const integrationsRaw = asSettingRecord(content.integrations);
  const tqmsRaw = asSettingRecord(integrationsRaw?.tqms);
  const lodbodRaw = asSettingRecord(integrationsRaw?.lodbod) ?? asSettingRecord(content.lodbodIntegration);
  const billingRaw = asSettingRecord(content.billing);
  const notificationsRaw = asSettingRecord(content.notifications);
  const insuranceOuterRaw = asSettingRecord(content.insurance);
  const receiptsRaw = asSettingRecord(content.receipts);
  const reportsRaw = asSettingRecord(content.reports);
  const vehicleManagementRaw = asSettingRecord(content.vehicleManagement);

  const fiscalYearRaw = asSettingRecord(content.fiscalYear);
  const selectorRaw = asSettingRecord(fiscalYearRaw?.selector);
  const billingAccessRaw = asSettingRecord(fiscalYearRaw?.billingAccess);
  const arrearsRaw = asSettingRecord(billingRaw?.arrears) ?? asSettingRecord(content.arrears);
  const paidExpiredRaw = asSettingRecord(arrearsRaw?.paidExpired);
  const monthlyPaidRaw = asSettingRecord(arrearsRaw?.monthlyPaid);
  const linkedFeeRulesRaw = asSettingRecord(billingRaw?.linkedFeeRules) ?? asSettingRecord(content.linkedFeeRules);
  const vatRaw = asSettingRecord(billingRaw?.vat) ?? asSettingRecord(content.vat);
  const smsRaw = asSettingRecord(notificationsRaw?.sms) ?? asSettingRecord(content.smsSettings);
  const insuranceRaw = asSettingRecord(insuranceOuterRaw?.eligibility) ?? asSettingRecord(content.insuranceEligibility);
  const cancelRaw = asSettingRecord(receiptsRaw?.cancellation) ?? asSettingRecord(content.receiptCancelWindow);
  const receiptTemplateRaw = asSettingRecord(receiptsRaw?.template) ?? asSettingRecord(content.receiptTemplate);
  const mahasangRaw = asSettingRecord(reportsRaw?.mahasang) ?? asSettingRecord(content.mahasangReport);
  const displacedRaw = asSettingRecord(vehicleManagementRaw?.displacedTagging) ?? asSettingRecord(content.displacedTagging);
  const generalBillingRaw = asSettingRecord(billingRaw?.generalBilling) ?? asSettingRecord(content.generalBilling);
  const generalBillingEnabled = typeof generalBillingRaw?.enabled === 'boolean'
    ? generalBillingRaw.enabled
    : typeof billingRaw?.generalBilling === 'boolean'
      ? billingRaw.generalBilling
      : typeof content.generalBilling === 'boolean'
        ? content.generalBilling
        : false;

  let smsSettings = DEFAULT_SMS_SETTINGS;
  if (smsRaw) {
    try {
      smsSettings = validateSmsTemplatesSettings(smsRaw);
    } catch {
      smsSettings = DEFAULT_SMS_SETTINGS;
    }
  }

  const monthlyFiscalYear = typeof monthlyPaidRaw?.fiscalYear === 'string'
    ? monthlyPaidRaw.fiscalYear
    : typeof monthlyPaidRaw?.fiscalYearId === 'string'
      ? monthlyPaidRaw.fiscalYearId
      : '';
  const hasLogoUrl = typeof content.logoUrl === 'string' || typeof content.logo_url === 'string';
  const rawLogoUrl = typeof content.logoUrl === 'string'
    ? content.logoUrl.trim()
    : typeof content.logo_url === 'string'
      ? content.logo_url.trim()
      : '';

  const rawSanghCode = normalizeSanghCode(
    content.sanghCode ?? content.sangh_code ?? tqmsRaw?.sanghCode ?? tqmsRaw?.sangh_code,
  );

  return {
    SanghBranch: normalizeScopedSanghBranch(
      tqmsRaw?.SanghBranch
      || tqmsRaw?.sanghBranch
      || content.SanghBranch
      || content.sanghBranch
      || record?.sanghBranch
      || record?.SanghBranch,
    ),
    ...(rawSanghCode ? { sanghCode: rawSanghCode } : {}),
    schemaVersion: 1,
    ...(hasLogoUrl ? { logoUrl: rawLogoUrl } : {}),
    fiscalYear: {
      selector: {
        yearsBack: typeof selectorRaw?.yearsBack === 'number' ? selectorRaw.yearsBack : DEFAULT_GROUPED_SETTINGS.fiscalYear.selector.yearsBack,
        yearsForward: typeof selectorRaw?.yearsForward === 'number' ? selectorRaw.yearsForward : DEFAULT_GROUPED_SETTINGS.fiscalYear.selector.yearsForward,
        archivedYears: Array.isArray(selectorRaw?.archivedYears)
          ? selectorRaw.archivedYears.filter((y): y is string => typeof y === 'string')
          : DEFAULT_GROUPED_SETTINGS.fiscalYear.selector.archivedYears,
      },
      billingAccess: {
        previousYear: normalizeBillingFiscalYearControlEntry(billingAccessRaw?.previousYear),
        nextYear: normalizeBillingFiscalYearControlEntry(billingAccessRaw?.nextYear),
      },
    },
    arrears: {
      paidExpired: {
        enabled: typeof paidExpiredRaw?.enabled === 'boolean' ? paidExpiredRaw.enabled : false,
        feeHeadId: typeof paidExpiredRaw?.feeHeadId === 'string' ? paidExpiredRaw.feeHeadId : '',
        ...(typeof paidExpiredRaw?.billingRuleId === 'string' ? { billingRuleId: paidExpiredRaw.billingRuleId } : {}),
      },
      monthlyPaid: {
        enabled: typeof monthlyPaidRaw?.enabled === 'boolean' ? monthlyPaidRaw.enabled : false,
        fiscalYear: monthlyFiscalYear,
        feeHeadId: typeof monthlyPaidRaw?.feeHeadId === 'string' ? monthlyPaidRaw.feeHeadId : '',
        ...(typeof monthlyPaidRaw?.billingRuleId === 'string' ? { billingRuleId: monthlyPaidRaw.billingRuleId } : {}),
      },
    },
    linkedFeeRules: {
      enabled: typeof linkedFeeRulesRaw?.enabled === 'boolean' ? linkedFeeRulesRaw.enabled : false,
      rules: normalizeLinkedFeeRulesList(linkedFeeRulesRaw?.rules),
    },
    vat: {
      enabled: typeof vatRaw?.enabled === 'boolean' ? vatRaw.enabled : false,
      rate: typeof vatRaw?.rate === 'number' && Number.isFinite(vatRaw.rate) ? vatRaw.rate : 13,
      billingEntityIds: Array.isArray(vatRaw?.billingEntityIds)
        ? [...new Set(vatRaw.billingEntityIds.filter((id): id is string => typeof id === 'string'))]
        : [],
    },
    smsSettings,
    insuranceEligibility: {
      enabled: typeof insuranceRaw?.enabled === 'boolean' ? insuranceRaw.enabled : false,
      ruleIds: Array.isArray(insuranceRaw?.ruleIds)
        ? [...new Set(insuranceRaw.ruleIds.filter((id): id is string => typeof id === 'string'))]
        : [],
      minPaidRules: typeof insuranceRaw?.minPaidRules === 'number' && Number.isInteger(insuranceRaw.minPaidRules) && insuranceRaw.minPaidRules >= 1
        ? insuranceRaw.minPaidRules
        : 1,
    },
    receiptCancelWindow: {
      enabled: typeof cancelRaw?.enabled === 'boolean' ? cancelRaw.enabled : false,
      hours: typeof cancelRaw?.hours === 'number' && Number.isFinite(cancelRaw.hours) && cancelRaw.hours > 0
        ? cancelRaw.hours
        : 24,
    },
    receiptTemplate: normalizeReceiptTemplateRecord(receiptTemplateRaw),
    displacedTagging: {
      enabled: typeof displacedRaw?.enabled === 'boolean' ? displacedRaw.enabled : true,
    },
    generalBilling: {
      enabled: generalBillingEnabled,
    },
    lodbodIntegration: normalizeLodbodIntegrationSettings(lodbodRaw),
    mahasangReport: normalizeMahasangReportSettings(mahasangRaw),
  };
}

function buildMigratedSettingsFromLegacyRows(
  rows: JsonRecord[],
  preferredBranch?: string,
): { resourceId: string | null; settings: GroupedSettingsContent } {
  const merged: GroupedSettingsContent = structuredClone(DEFAULT_GROUPED_SETTINGS);
  let branchResourceId: string | null = null;

  for (const record of rows) {
    const content = asSettingRecord(parseSettingJson(record.inner_content ?? record.innerContent));
    if (!content) continue;
    const recordId = getSettingResourceId(record);
    const key = typeof content.key === 'string' ? content.key : '';

    if (key === 'tqms-sangh-branch-filter') {
      const branchName = normalizeBranch(content.branchName);
      if (!preferredBranch || normalizeBranchKey(branchName) === normalizeBranchKey(preferredBranch)) {
        merged.SanghBranch = branchName;
        branchResourceId = recordId;
      }
      continue;
    }

    if (key === 'organization-vat') {
      if (typeof content.enabled === 'boolean' && typeof content.rate === 'number' && Array.isArray(content.billingEntityIds)) {
        merged.vat = {
          enabled: content.enabled,
          rate: content.rate,
          billingEntityIds: [...new Set(content.billingEntityIds.filter((id): id is string => typeof id === 'string'))],
        };
      }
      continue;
    }

    if (key === 'arrears-list-rules') {
      const paidExpired = asSettingRecord(content.paidExpired);
      const monthlyPaid = asSettingRecord(content.monthlyPaid);
      if (paidExpired && monthlyPaid) {
        merged.arrears = {
          paidExpired: {
            enabled: paidExpired.enabled === true,
            feeHeadId: typeof paidExpired.feeHeadId === 'string' ? paidExpired.feeHeadId : '',
            ...(typeof paidExpired.billingRuleId === 'string' ? { billingRuleId: paidExpired.billingRuleId } : {}),
          },
          monthlyPaid: {
            enabled: monthlyPaid.enabled === true,
            fiscalYear: typeof monthlyPaid.fiscalYear === 'string'
              ? monthlyPaid.fiscalYear
              : typeof monthlyPaid.fiscalYearId === 'string'
                ? monthlyPaid.fiscalYearId
                : '',
            feeHeadId: typeof monthlyPaid.feeHeadId === 'string' ? monthlyPaid.feeHeadId : '',
            ...(typeof monthlyPaid.billingRuleId === 'string' ? { billingRuleId: monthlyPaid.billingRuleId } : {}),
          },
        };
      }
      continue;
    }

    if (key === 'linked-fee-rules') {
      if (typeof content.enabled === 'boolean' && Array.isArray(content.rules)) {
        merged.linkedFeeRules = {
          enabled: content.enabled,
          rules: normalizeLinkedFeeRulesList(content.rules),
        };
      }
      continue;
    }

    if (key === 'fiscal-year-selector') {
      const yearsBack = Number(content.yearsBack);
      const yearsForward = Number(content.yearsForward);
      if (Number.isInteger(yearsBack) && Number.isInteger(yearsForward) && Array.isArray(content.archivedYears)) {
        merged.fiscalYear.selector = {
          yearsBack,
          yearsForward,
          archivedYears: content.archivedYears.filter((y): y is string => typeof y === 'string'),
        };
      }
      continue;
    }

    if (key === 'notification-management') {
      try {
        merged.smsSettings = validateSmsTemplatesSettings({ templates: content.templates });
      } catch {
        // Ignore invalid legacy notification settings
      }
      continue;
    }

    if (key === 'insurance-eligibility') {
      if (typeof content.enabled === 'boolean' && Array.isArray(content.ruleIds) && typeof content.minPaidRules === 'number') {
        merged.insuranceEligibility = {
          enabled: content.enabled,
          ruleIds: [...new Set(content.ruleIds.filter((id): id is string => typeof id === 'string'))],
          minPaidRules: content.minPaidRules,
        };
      }
      continue;
    }

    if (key === 'receipt-cancel-window') {
      if (typeof content.enabled === 'boolean' && typeof content.hours === 'number') {
        merged.receiptCancelWindow = {
          enabled: content.enabled,
          hours: content.hours,
        };
      }
      continue;
    }

    if (key === 'displaced-tagging') {
      if (typeof content.enabled === 'boolean') {
        merged.displacedTagging = { enabled: content.enabled };
      }
      continue;
    }

    if (key === 'general-billing') {
      if (typeof content.enabled === 'boolean') {
        merged.generalBilling = { enabled: content.enabled };
      }
      continue;
    }
  }

  if (preferredBranch && !merged.SanghBranch) {
    merged.SanghBranch = normalizeBranch(preferredBranch);
  }

  return { resourceId: branchResourceId, settings: merged };
}

export interface GroupedSettingsRequestOptions {
  sanghBranch?: string;
  headers?: HeadersInit;
  errorMessage?: string;
}

function normalizeHeaders(headers?: HeadersInit): Record<string, string> {
  if (!headers) return {};
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const result: Record<string, string> = {};
    headers.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }
  if (Array.isArray(headers)) {
    const result: Record<string, string> = {};
    for (const [key, value] of headers) {
      if (key) result[key] = value;
    }
    return result;
  }
  return Object.fromEntries(
    Object.entries(headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

function buildSanghHeaders(
  sanghBranch?: string,
  extraHeaders?: HeadersInit,
): Record<string, string> | undefined {
  const merged = normalizeHeaders(extraHeaders);
  const trimmed = sanghBranch?.trim() ?? '';
  if (trimmed && trimmed.toLowerCase() !== 'all') {
    const tenantHeader = resolveTenantHeaderValue({ sanghBranch: trimmed });
    if (!merged['X-Sangh-Branch'] && !merged['x-sangh-branch']) {
      merged['X-Sangh-Branch'] = trimmed;
    }
    if (tenantHeader && !merged['X-Tenant-Id'] && !merged['x-tenant-id']) {
      merged['X-Tenant-Id'] = tenantHeader;
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

export async function fetchSettingRows(
  errorMessageOrOptions?: string | GroupedSettingsRequestOptions,
  options?: Omit<GroupedSettingsRequestOptions, 'errorMessage'>,
): Promise<JsonRecord[]> {
  const resolvedOptions: GroupedSettingsRequestOptions = typeof errorMessageOrOptions === 'string'
    ? { errorMessage: errorMessageOrOptions, ...options }
    : (errorMessageOrOptions ?? options ?? {});
  const headers = buildSanghHeaders(resolvedOptions.sanghBranch, resolvedOptions.headers);
  const rows = await fetchAllResourceRows(
    endpoints.resources.setting,
    headers ? { headers } : undefined,
  );
  return extractSettingRows(rows, resolvedOptions.errorMessage);
}

export function findGroupedSettingRecord(
  rows: JsonRecord[],
  sanghBranch?: string,
): { resourceId: string | null; settings: GroupedSettingsContent } | null {
  const grouped = rows
    .map((record) => {
      const content = asSettingRecord(parseSettingJson(record.inner_content ?? record.innerContent));
      if (!isGroupedSettingContent(content)) return null;
      const resourceId = getSettingResourceId(record);
      return { resourceId, content, settings: mergeGroupedContent(content, record) };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (grouped.length === 0) return null;

  const targetBranch = normalizeBranchKey(normalizeScopedSanghBranch(sanghBranch));
  if (targetBranch) {
    const exactMatch = grouped.find((item) => normalizeBranchKey(item.settings.SanghBranch) === targetBranch);
    if (exactMatch) {
      return { resourceId: exactMatch.resourceId, settings: exactMatch.settings };
    }
    const emptyBranchFallback = grouped.find((item) => !normalizeBranchKey(item.settings.SanghBranch));
    if (emptyBranchFallback) {
      return { resourceId: emptyBranchFallback.resourceId, settings: emptyBranchFallback.settings };
    }
    return grouped.length === 1
      ? { resourceId: grouped[0].resourceId, settings: grouped[0].settings }
      : null;
  }

  const withBranch = grouped.find((item) => Boolean(normalizeBranchKey(item.settings.SanghBranch)));
  const selected = withBranch ?? grouped[0];
  return { resourceId: selected.resourceId, settings: selected.settings };
}

export function hasResolvedGeneralBillingSetting(
  resolved: JsonRecord | null | undefined,
): boolean {
  const record = resolved ?? null;
  if (!record) return false;
  const billingRaw = asSettingRecord(record.billing);
  const generalBillingRaw = asSettingRecord(billingRaw?.generalBilling)
    ?? asSettingRecord(record.generalBilling);
  return (
    typeof generalBillingRaw?.enabled === 'boolean'
    || typeof billingRaw?.generalBilling === 'boolean'
    || typeof record.generalBilling === 'boolean'
  );
}

export function hasResolvedLodbodIntegrationSetting(
  resolved: JsonRecord | null | undefined,
): boolean {
  const record = resolved ?? null;
  if (!record) return false;
  const integrationsRaw = asSettingRecord(record.integrations);
  const lodbodRaw = asSettingRecord(integrationsRaw?.lodbod)
    ?? asSettingRecord(record.lodbodIntegration);
  if (!lodbodRaw) return false;
  return (
    typeof lodbodRaw.restrictFeeHeads === 'boolean'
    || typeof lodbodRaw.enabled === 'boolean'
    || Array.isArray(lodbodRaw.allowedFeeHeadIds)
  );
}

export function hasResolvedReceiptTemplateSetting(
  resolved: JsonRecord | null | undefined,
): boolean {
  const record = resolved ?? null;
  if (!record) return false;
  const receiptsRaw = asSettingRecord(record.receipts);
  const templateRaw = asSettingRecord(receiptsRaw?.template)
    ?? asSettingRecord(record.receiptTemplate);
  return Boolean(templateRaw);
}

export function buildGroupedSettingsDocumentFromResolved(
  resolved: JsonRecord | null | undefined,
): GroupedSettingsDocument | null {
  const record = resolved ?? null;
  if (!record || !isGroupedSettingContent(record)) {
    return null;
  }
  const resourceId = getSettingResourceId(record);
  return {
    resourceId,
    settings: mergeGroupedContent(record),
    rawRecords: [{ ...(resourceId ? { id: resourceId } : {}), inner_content: record }],
    needsMigration: false,
  };
}

export async function fetchGroupedSettingsDocument(
  sanghBranch?: string,
  options?: { headers?: HeadersInit },
): Promise<GroupedSettingsDocument> {
  const scopedBranch = normalizeScopedSanghBranch(sanghBranch);
  const rawRecords = await fetchSettingRows({ sanghBranch: scopedBranch || undefined, headers: options?.headers });
  const match = findGroupedSettingRecord(rawRecords, scopedBranch || undefined);
  if (match) {
    return {
      resourceId: match.resourceId,
      settings: match.settings,
      rawRecords,
      needsMigration: false,
    };
  }

  const migrated = buildMigratedSettingsFromLegacyRows(rawRecords, scopedBranch || undefined);
  const hasLegacyRecords = rawRecords.some((record) => {
    const content = asSettingRecord(parseSettingJson(record.inner_content ?? record.innerContent));
    return typeof content?.key === 'string' && content.key !== 'billing-sms-phone';
  });

  if (hasLegacyRecords || migrated.resourceId) {
    return {
      resourceId: migrated.resourceId,
      settings: migrated.settings,
      rawRecords,
      needsMigration: true,
    };
  }

  return {
    resourceId: null,
    settings: {
      ...DEFAULT_GROUPED_SETTINGS,
      SanghBranch: scopedBranch,
    },
    rawRecords,
    needsMigration: false,
  };
}

function serializeGroupedInnerContent(settings: GroupedSettingsContent): JsonRecord {
  const normalizedSanghCode = normalizeSanghCode(settings.sanghCode);
  return {
    schemaVersion: 1,
    ...(normalizedSanghCode ? { sanghCode: normalizedSanghCode } : {}),
    ...(settings.logoUrl !== undefined ? { logoUrl: settings.logoUrl.trim() } : {}),
    integrations: {
      tqms: {
        SanghBranch: settings.SanghBranch,
      },
      lodbod: {
        restrictFeeHeads: settings.lodbodIntegration.restrictFeeHeads,
        allowedFeeHeadIds: [...new Set(
          settings.lodbodIntegration.allowedFeeHeadIds
            .map((id) => id.trim())
            .filter(Boolean),
        )],
      },
    },
    fiscalYear: {
      selector: settings.fiscalYear.selector,
      billingAccess: settings.fiscalYear.billingAccess,
    },
    billing: {
      vat: settings.vat,
      arrears: {
        monthlyPaid: {
          enabled: settings.arrears.monthlyPaid.enabled,
          fiscalYear: settings.arrears.monthlyPaid.fiscalYear,
          ...(settings.arrears.monthlyPaid.feeHeadId
            ? { feeHeadId: settings.arrears.monthlyPaid.feeHeadId }
            : settings.arrears.monthlyPaid.billingRuleId
              ? { billingRuleId: settings.arrears.monthlyPaid.billingRuleId }
              : { feeHeadId: '' }),
        },
        paidExpired: settings.arrears.paidExpired,
      },
      linkedFeeRules: {
        enabled: settings.linkedFeeRules.enabled,
        rules: settings.linkedFeeRules.rules.map((rule) => ({
          id: rule.id,
          active: rule.active,
          fiscalYear: rule.fiscalYear,
          linkedFeeHeadId: rule.linkedFeeHeadId,
          sourceFeeHeadId: rule.sourceFeeHeadId,
          oncePerFiscalYear: rule.oncePerFiscalYear,
        })),
      },
      generalBilling: settings.generalBilling,
    },
    notifications: {
      sms: {
        enabled: settings.smsSettings.enabled,
        provider: settings.smsSettings.provider,
        apiKey: settings.smsSettings.apiKey,
        apiSecret: settings.smsSettings.apiSecret,
        senderId: settings.smsSettings.senderId,
        baseUrl: settings.smsSettings.baseUrl,
        defaultCountryCode: settings.smsSettings.defaultCountryCode,
        webhookUrl: settings.smsSettings.webhookUrl,
        templates: settings.smsSettings.templates,
      },
    },
    insurance: {
      eligibility: settings.insuranceEligibility,
    },
    receipts: {
      cancellation: settings.receiptCancelWindow,
      template: normalizeReceiptTemplateRecord(settings.receiptTemplate),
    },
    reports: {
      mahasang: settings.mahasangReport,
    },
    vehicleManagement: {
      displacedTagging: settings.displacedTagging,
    },
  };
}

export async function saveGroupedSettingsDocument(
  nextSettings: GroupedSettingsContent,
  currentResourceId: string | null,
  options?: { sanghBranch?: string; headers?: HeadersInit },
): Promise<{ resourceId: string; settings: GroupedSettingsContent }> {
  const scopedOptionBranch = normalizeScopedSanghBranch(options?.sanghBranch);
  const scopedSettingsBranch = normalizeScopedSanghBranch(nextSettings.SanghBranch);
  const normalizedSettings: GroupedSettingsContent = {
    ...nextSettings,
    SanghBranch: scopedSettingsBranch || scopedOptionBranch,
    ...(nextSettings.sanghCode !== undefined ? { sanghCode: normalizeSanghCode(nextSettings.sanghCode) } : {}),
    schemaVersion: 1,
    ...(nextSettings.logoUrl !== undefined ? { logoUrl: nextSettings.logoUrl.trim() } : {}),
    receiptTemplate: normalizeReceiptTemplateRecord(nextSettings.receiptTemplate),
    fiscalYear: {
      ...nextSettings.fiscalYear,
      billingAccess: {
        previousYear: normalizeBillingFiscalYearControlEntry(nextSettings.fiscalYear.billingAccess?.previousYear),
        nextYear: normalizeBillingFiscalYearControlEntry(nextSettings.fiscalYear.billingAccess?.nextYear),
      },
    },
  };

  const request = {
    resource_name: 'SettingResource',
    inner_content: serializeGroupedInnerContent(normalizedSettings),
    external_content: null,
  };

  const headers = buildSanghHeaders(
    scopedOptionBranch || normalizedSettings.SanghBranch || undefined,
    options?.headers,
  );
  const requestInit = headers ? { headers } : undefined;

  if (currentResourceId) {
    const id = /^\d+$/u.test(currentResourceId) ? Number(currentResourceId) : currentResourceId;
    await apiClient.put<void>(
      endpoints.resources.setting.update(currentResourceId),
      { ...request, id },
      requestInit,
    );
    return { resourceId: currentResourceId, settings: normalizedSettings };
  }

  const created = await apiClient.post<unknown>(
    endpoints.resources.setting.create(),
    request,
    requestInit,
  );
  const resourceId = extractResponseResourceId(created);
  if (!resourceId) throw new Error('सेटिङ सुरक्षित गर्दा resource ID प्राप्त भएन।');
  return { resourceId, settings: normalizedSettings };
}

export async function updateGroupedSettingsSection(
  update: (current: GroupedSettingsContent) => GroupedSettingsContent,
  options?: { sanghBranch?: string; resourceIdHint?: string | null; headers?: HeadersInit },
): Promise<{ resourceId: string; settings: GroupedSettingsContent }> {
  const scopedOptionBranch = normalizeScopedSanghBranch(options?.sanghBranch);
  const doc = await fetchGroupedSettingsDocument(scopedOptionBranch || undefined, { headers: options?.headers });
  const existingGrouped = findGroupedSettingRecord(doc.rawRecords, scopedOptionBranch || doc.settings.SanghBranch);
  const targetResourceId = existingGrouped?.resourceId ?? doc.resourceId ?? options?.resourceIdHint ?? null;
  const updated = update(doc.settings);
  const nextSettings: GroupedSettingsContent =
    scopedOptionBranch && !normalizeScopedSanghBranch(updated.SanghBranch)
      ? { ...updated, SanghBranch: scopedOptionBranch }
      : updated;
  return saveGroupedSettingsDocument(nextSettings, targetResourceId, {
    sanghBranch: scopedOptionBranch || normalizeScopedSanghBranch(nextSettings.SanghBranch) || undefined,
    headers: options?.headers,
  });
}

export async function saveTenantSanghCode(
  sanghCode: string,
  sanghBranch?: string,
): Promise<{ resourceId: string; sanghCode: string }> {
  const normalized = normalizeSanghCode(sanghCode);
  const validationError = validateSanghCode(normalized);
  if (validationError) {
    throw new Error(validationError);
  }
  const result = await updateGroupedSettingsSection(
    (current) => ({
      ...current,
      sanghCode: normalized,
    }),
    sanghBranch ? { sanghBranch } : undefined,
  );
  return {
    resourceId: result.resourceId,
    sanghCode: result.settings.sanghCode ?? normalized,
  };
}
