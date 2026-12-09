import { z } from 'zod';
import { storedFileReferenceSchema } from '@/shared/files';

import type { BillingRule, BillingRuleConfig } from '@/features/billing-rules/model/types';
import {
  buildFiscalYearIdentityResolver,
  normalizeFiscalYear,
  type FiscalYearIdentityResolver,
} from '@/features/billing-rules/utils/fee-head-name-validation';
import { getPeriodForFrequency, getValidityForFrequency, validityOptionsByFrequency } from '@/features/billing-rules/utils/rule-period-policy';

export const feeHeadSchema = z.object({
  id: z.string().trim().min(1),
  code: z.string().trim().min(1, 'शुल्क कोड आवश्यक छ।'),
  name: z.string().trim().min(1, 'शुल्क शीर्षक आवश्यक छ।'),
  description: z.string().nullable().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

export const fiscalYearSchema = z.object({
  id: z.string().trim().min(1),
  code: z.string().trim().min(1, 'आर्थिक वर्ष कोड आवश्यक छ।'),
  name: z.string().trim().min(1, 'आर्थिक वर्ष नाम आवश्यक छ।'),
  startDate: z.string().trim().min(1, 'सुरु मिति आवश्यक छ।'),
  endDate: z.string().trim().min(1, 'अन्त्य मिति आवश्यक छ।'),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

export const billingRuleSchema = z.object({
  id: z.string().trim().min(1),
  feeHeadId: z.string().trim().min(1, 'शुल्क शीर्षक चयन गर्नुहोस्।'),
  fiscalYear: z.string().trim().min(1, 'आर्थिक वर्ष चयन गर्नुहोस्।'),
  billingEntityId: z.string().trim().min(1).nullable(),
  scope: z.enum(['COMMON', 'VEHICLE_TYPE']),
  vehicleCategoryId: z.string().trim().nullable().optional(),
  frequency: z.enum(['ONE_TIME', 'PERIODIC']),
  period: z.enum(['FISCAL_YEAR', 'MONTH']).nullable(),
  validity: z.enum(['SAME_DAY', 'END_OF_MONTH', 'END_OF_FISCAL_YEAR']),
  amount: z.number().nonnegative('रकम ० वा सोभन्दा बढी हुनुपर्छ।'),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  meetingDocument: storedFileReferenceSchema.optional(),
}).superRefine((rule, context) => {
  if (!validityOptionsByFrequency[rule.frequency].some((option) => option.value === rule.validity)) {
    context.addIssue({
      code: 'custom',
      message: rule.frequency === 'ONE_TIME'
        ? 'एकपटक शुल्कका लागि उही दिन वा आर्थिक वर्ष अन्त्य चयन गर्नुहोस्।'
        : 'आवधिक शुल्कका लागि उही दिन वा महिना अन्त्य चयन गर्नुहोस्।',
      path: ['validity'],
    });
  }
  const normalizedValidity = getValidityForFrequency(rule.frequency, rule.validity);
  if (rule.period !== getPeriodForFrequency(rule.frequency, normalizedValidity)) {
    context.addIssue({
      code: 'custom',
      message: 'शुल्कको अवधि आवृत्ति र मान्य अवधि अन्त्यसँग मिल्नुपर्छ।',
      path: ['period'],
    });
  }
});

export const billingRuleConfigSchema = z.object({
  version: z.number().int().nonnegative(),
  feeHeads: z.array(feeHeadSchema),
  fiscalYears: z.array(fiscalYearSchema),
  rules: z.array(billingRuleSchema),
});

export function validateBillingRuleRecord(rule: BillingRule): { isValid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  if (!rule.feeHeadId) errors.feeHeadId = 'शुल्क शीर्षक आवश्यक छ।';
  if (!rule.fiscalYear) errors.fiscalYear = 'आर्थिक वर्ष आवश्यक छ।';
  if (!rule.billingEntityId) errors.billingEntityId = 'Billing Entity चयन गर्नुहोस्।';
  if (rule.scope === 'VEHICLE_TYPE' && !rule.vehicleCategoryId) {
    errors.vehicleCategoryId = 'सवारी श्रेणी आवश्यक छ।';
  }
  if (rule.scope === 'COMMON' && rule.vehicleCategoryId) {
    errors.vehicleCategoryId = 'COMMON नियममा सवारी श्रेणी राख्न हुँदैन।';
  }
  if (!validityOptionsByFrequency[rule.frequency].some((option) => option.value === rule.validity)) {
    errors.validity = rule.frequency === 'ONE_TIME'
      ? 'एकपटक शुल्कका लागि उही दिन वा आर्थिक वर्ष अन्त्य चयन गर्नुहोस्।'
      : 'आवधिक शुल्कका लागि उही दिन वा महिना अन्त्य चयन गर्नुहोस्।';
  }
  const normalizedValidity = getValidityForFrequency(rule.frequency, rule.validity);
  if (rule.period !== getPeriodForFrequency(rule.frequency, normalizedValidity)) {
    errors.period = 'शुल्कको अवधि आवृत्ति र मान्य अवधि अन्त्यसँग मिल्नुपर्छ।';
  }
  if (rule.amount < 0) errors.amount = 'रकम शून्य वा सोभन्दा बढी हुनुपर्छ।';

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function duplicateRuleKey(
  rule: Pick<BillingRule, 'feeHeadId' | 'fiscalYear' | 'billingEntityId' | 'scope' | 'vehicleCategoryId'>,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): string {
  const fy = normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity);
  const feeHeadId = rule.feeHeadId.trim();
  const entityId = (rule.billingEntityId ?? '').trim() || 'NO_ENTITY';
  if (rule.scope === 'COMMON') {
    return [fy, 'COMMON', feeHeadId, entityId].join('|');
  }
  const vehicleCategoryId = (rule.vehicleCategoryId ?? '').trim() || 'NO_VEHICLE';
  return [fy, 'VEHICLE_TYPE', feeHeadId, vehicleCategoryId].join('|');
}

export function exactRuleDetailsKey(
  rule: Pick<BillingRule, 'feeHeadId' | 'fiscalYear' | 'billingEntityId' | 'scope' | 'vehicleCategoryId' | 'frequency' | 'period' | 'validity' | 'amount'>,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): string {
  const fy = normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity);
  const feeHeadId = rule.feeHeadId.trim();
  const vehicleCategoryId = rule.scope === 'COMMON'
    ? 'COMMON'
    : ((rule.vehicleCategoryId ?? '').trim() || 'NO_VEHICLE');
  const entityId = (rule.billingEntityId ?? '').trim() || 'NO_ENTITY';
  const normalizedValidity = getValidityForFrequency(rule.frequency, rule.validity);
  const normalizedPeriod = getPeriodForFrequency(rule.frequency, normalizedValidity) ?? 'NONE';
  const normalizedAmount = Number.isFinite(rule.amount)
    ? Number(rule.amount.toFixed(2))
    : rule.amount;

  return [
    fy,
    rule.scope,
    feeHeadId,
    vehicleCategoryId,
    entityId,
    rule.frequency,
    normalizedPeriod,
    normalizedValidity,
    String(normalizedAmount),
  ].join('|');
}

export function findDuplicateRule(
  rules: readonly BillingRule[],
  candidate: BillingRule,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): BillingRule | null {
  const activeKey = duplicateRuleKey(candidate, resolveFiscalYearIdentity);
  const exactKey = exactRuleDetailsKey(candidate, resolveFiscalYearIdentity);

  return rules.find((rule) => {
    if (rule.id === candidate.id) return false;
    if (
      candidate.status === 'ACTIVE'
      && rule.status === 'ACTIVE'
      && duplicateRuleKey(rule, resolveFiscalYearIdentity) === activeKey
    ) {
      return true;
    }
    return exactRuleDetailsKey(rule, resolveFiscalYearIdentity) === exactKey;
  }) ?? null;
}

export function findCrossScopeFeeHeadRule(
  rules: readonly BillingRule[],
  candidate: BillingRule,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): BillingRule | null {
  if (candidate.status !== 'ACTIVE') return null;
  const candidateFeeHeadId = candidate.feeHeadId.trim();
  const candidateYear = normalizeFiscalYear(candidate.fiscalYear, resolveFiscalYearIdentity);

  return rules.find((rule) =>
    rule.id !== candidate.id
    && rule.status === 'ACTIVE'
    && rule.feeHeadId.trim() === candidateFeeHeadId
    && normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity) === candidateYear
    && rule.scope !== candidate.scope,
  ) ?? null;
}

function isRuleCrossScopeChanged(
  current: BillingRule,
  previous: BillingRule | undefined,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): boolean {
  if (!previous) return true;
  if (previous.status === 'INACTIVE' && current.status === 'ACTIVE') return true;
  return (
    current.scope !== previous.scope
    || current.feeHeadId.trim() !== previous.feeHeadId.trim()
    || normalizeFiscalYear(current.fiscalYear, resolveFiscalYearIdentity)
      !== normalizeFiscalYear(previous.fiscalYear, resolveFiscalYearIdentity)
  );
}

function isRuleDuplicateCandidateChanged(
  current: BillingRule,
  previous: BillingRule | undefined,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): boolean {
  if (!previous) return true;
  if (previous.status === 'INACTIVE' && current.status === 'ACTIVE') return true;
  return (
    duplicateRuleKey(current, resolveFiscalYearIdentity)
      !== duplicateRuleKey(previous, resolveFiscalYearIdentity)
    || exactRuleDetailsKey(current, resolveFiscalYearIdentity)
      !== exactRuleDetailsKey(previous, resolveFiscalYearIdentity)
  );
}

export function assertNoCrossScopeFeeHeadRules(
  config: BillingRuleConfig,
  previousConfig?: BillingRuleConfig,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): void {
  const resolver = resolveFiscalYearIdentity ?? buildFiscalYearIdentityResolver(config.fiscalYears);
  const feeHeadNames = new Map(config.feeHeads.map((feeHead) => [feeHead.id, feeHead.name]));
  const previousById = previousConfig
    ? new Map(previousConfig.rules.map((rule) => [rule.id, rule]))
    : null;

  for (const rule of config.rules) {
    if (previousById && !isRuleCrossScopeChanged(rule, previousById.get(rule.id), resolver)) {
      continue;
    }
    if (!findCrossScopeFeeHeadRule(config.rules, rule, resolver)) continue;
    const feeHeadName = feeHeadNames.get(rule.feeHeadId) ?? rule.feeHeadId;
    throw new Error(`"${feeHeadName}" शुल्क शीर्षकलाई Common र Vehicle Type दुवै Billing Rule मा प्रयोग गर्न मिल्दैन।`);
  }
}

export function assertNoDuplicateBillingRules(
  config: BillingRuleConfig,
  previousConfig?: BillingRuleConfig,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): void {
  const resolver = resolveFiscalYearIdentity ?? buildFiscalYearIdentityResolver(config.fiscalYears);
  const feeHeadNames = new Map(config.feeHeads.map((feeHead) => [feeHead.id, feeHead.name]));
  const previousById = previousConfig
    ? new Map(previousConfig.rules.map((rule) => [rule.id, rule]))
    : null;

  for (const rule of config.rules) {
    if (previousById && !isRuleDuplicateCandidateChanged(rule, previousById.get(rule.id), resolver)) {
      continue;
    }
    if (!findDuplicateRule(config.rules, rule, resolver)) continue;
    const feeHeadName = feeHeadNames.get(rule.feeHeadId) ?? rule.feeHeadId;
    throw new Error(`"${feeHeadName}" शुल्क शीर्षकका लागि समान विवरण भएको बिलिङ नियम पहिले नै छ।`);
  }
}

export function validateBillingRuleConfig(config: BillingRuleConfig): { isValid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const resolver = buildFiscalYearIdentityResolver(config.fiscalYears);
  const feeHeadNames = new Map(config.feeHeads.map((feeHead) => [feeHead.id, feeHead.name]));

  for (const rule of config.rules) {
    const validation = validateBillingRuleRecord(rule);
    if (!validation.isValid) {
      errors[rule.id] = Object.values(validation.errors).join(' ');
      continue;
    }

    if (findCrossScopeFeeHeadRule(config.rules, rule, resolver)) {
      const feeHeadName = feeHeadNames.get(rule.feeHeadId) ?? rule.feeHeadId;
      errors[rule.id] = `"${feeHeadName}" शुल्क शीर्षकलाई Common र Vehicle Type दुवै Billing Rule मा प्रयोग गर्न मिल्दैन।`;
      continue;
    }

    const duplicate = findDuplicateRule(config.rules, rule, resolver);
    if (duplicate) {
      const feeHeadName = feeHeadNames.get(rule.feeHeadId) ?? rule.feeHeadId;
      errors[rule.id] = `"${feeHeadName}" शुल्क शीर्षकका लागि समान विवरण भएको बिलिङ नियम पहिले नै छ (${duplicate.id})।`;
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}
