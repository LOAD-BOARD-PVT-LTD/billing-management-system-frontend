import type { BillingRule, FeeHead, FiscalYear } from '@/features/billing-rules/model/types';
import { sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import {
  updateGroupedSettingsSection,
  type GroupedSettingsDocument,
  type LodbodIntegrationSettings,
} from '@/features/settings/api/grouped-settings.api';

export type LodbodFeeHeadScope = 'COMMON' | 'VEHICLE_TYPE' | 'UNCONFIGURED';

export interface LodbodIntegrationDocument {
  resourceId: string | null;
  settings: LodbodIntegrationSettings;
}

export interface LodbodFeeHeadOption {
  id: string;
  name: string;
  code: string;
  fiscalYear: string | null;
  fiscalYearName: string;
  status: FeeHead['status'];
  isInactive: boolean;
  scope: LodbodFeeHeadScope;
  activeRuleCount: number;
  minAmount: number | null;
  maxAmount: number | null;
  vehicleCategoryNames: string[];
  displayOrder?: number;
}

export interface LodbodFeeHeadSelectionSummary {
  totalActiveCount: number;
  selectedCount: number;
  selectedOptions: LodbodFeeHeadOption[];
  staleSelectedIds: string[];
  commonSelectedCount: number;
  vehicleTypeSelectedCount: number;
}

export const DEFAULT_LODBOD_INTEGRATION_SETTINGS: LodbodIntegrationSettings = {
  restrictFeeHeads: false,
  allowedFeeHeadIds: [],
};

export function normalizeLodbodAllowedFeeHeadIds(ids: readonly string[]): string[] {
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

export function validateLodbodIntegrationSettings(
  settings: LodbodIntegrationSettings,
): LodbodIntegrationSettings {
  const allowedFeeHeadIds = normalizeLodbodAllowedFeeHeadIds(settings.allowedFeeHeadIds);
  if (settings.restrictFeeHeads && allowedFeeHeadIds.length === 0) {
    throw new Error('Lodbod API मा शुल्क शीर्षक सीमित गर्न कम्तीमा एउटा शुल्क शीर्षक छान्नुहोस्।');
  }
  return {
    restrictFeeHeads: settings.restrictFeeHeads === true,
    allowedFeeHeadIds,
  };
}

export function selectLodbodIntegrationSettings(
  grouped: GroupedSettingsDocument,
): LodbodIntegrationDocument {
  return {
    resourceId: grouped.resourceId,
    settings: {
      restrictFeeHeads: grouped.settings.lodbodIntegration.restrictFeeHeads === true,
      allowedFeeHeadIds: normalizeLodbodAllowedFeeHeadIds(
        grouped.settings.lodbodIntegration.allowedFeeHeadIds,
      ),
    },
  };
}

export async function saveLodbodIntegrationSettings(
  settings: LodbodIntegrationSettings,
  current: LodbodIntegrationDocument,
  sanghBranch?: string,
): Promise<LodbodIntegrationDocument> {
  const normalized = validateLodbodIntegrationSettings(settings);
  const saved = await updateGroupedSettingsSection(
    (grouped) => ({
      ...grouped,
      lodbodIntegration: normalized,
    }),
    {
      sanghBranch,
      resourceIdHint: current.resourceId,
    },
  );
  return {
    resourceId: saved.resourceId,
    settings: normalized,
  };
}

export function buildLodbodFeeHeadOptions(input: {
  feeHeads: FeeHead[];
  rules: BillingRule[];
  fiscalYears: FiscalYear[];
  vehicleCategories: VehicleTypeRecord[];
  selectedFeeHeadIds?: readonly string[];
}): LodbodFeeHeadOption[] {
  const selectedSet = new Set(normalizeLodbodAllowedFeeHeadIds(input.selectedFeeHeadIds ?? []));
  const fiscalYearNames = new Map(input.fiscalYears.map((year) => [year.id, year.name]));
  const categoryNames = new Map(input.vehicleCategories.map((cat) => [cat.id, cat.category]));
  const rulesByFeeHead = new Map<string, BillingRule[]>();

  for (const rule of input.rules) {
    if (rule.status !== 'ACTIVE') continue;
    const existing = rulesByFeeHead.get(rule.feeHeadId);
    if (existing) {
      existing.push(rule);
    } else {
      rulesByFeeHead.set(rule.feeHeadId, [rule]);
    }
  }

  const orderedHeads = sortFeeHeadsByDisplayOrder(input.feeHeads);
  const activeOptions: LodbodFeeHeadOption[] = [];
  const staleInactiveOptions: LodbodFeeHeadOption[] = [];

  for (const feeHead of orderedHeads) {
    const isInactive = feeHead.status === 'INACTIVE';
    if (isInactive && !selectedSet.has(feeHead.id)) continue;

    const matchingRules = rulesByFeeHead.get(feeHead.id) ?? [];
    const hasVehicleTypeRule = matchingRules.some((rule) => rule.scope === 'VEHICLE_TYPE');
    const hasCommonRule = matchingRules.some((rule) => rule.scope === 'COMMON');
    const scope: LodbodFeeHeadScope = hasVehicleTypeRule
      ? 'VEHICLE_TYPE'
      : hasCommonRule
        ? 'COMMON'
        : 'UNCONFIGURED';

    let minAmount: number | null = null;
    let maxAmount: number | null = null;
    const categoryNameSet = new Set<string>();

    for (const rule of matchingRules) {
      if (Number.isFinite(rule.amount)) {
        minAmount = minAmount === null ? rule.amount : Math.min(minAmount, rule.amount);
        maxAmount = maxAmount === null ? rule.amount : Math.max(maxAmount, rule.amount);
      }
      if (rule.scope === 'VEHICLE_TYPE') {
        const resolvedName = (
          (rule.vehicleCategoryId ? categoryNames.get(rule.vehicleCategoryId) : undefined)
          ?? rule.vehicleCategoryName
          ?? rule.vehicleCategoryId
          ?? ''
        ).trim();
        if (resolvedName) {
          categoryNameSet.add(resolvedName);
        }
      }
    }

    const option: LodbodFeeHeadOption = {
      id: feeHead.id,
      name: feeHead.name,
      code: feeHead.code ?? feeHead.id,
      fiscalYear: feeHead.fiscalYear,
      fiscalYearName: feeHead.fiscalYear
        ? (fiscalYearNames.get(feeHead.fiscalYear) ?? feeHead.fiscalYear)
        : 'सबै वर्ष',
      status: feeHead.status,
      isInactive,
      scope,
      activeRuleCount: matchingRules.length,
      minAmount,
      maxAmount,
      vehicleCategoryNames: Array.from(categoryNameSet),
      displayOrder: feeHead.displayOrder,
    };

    if (isInactive) {
      staleInactiveOptions.push(option);
    } else {
      activeOptions.push(option);
    }
  }

  return [...activeOptions, ...staleInactiveOptions];
}

export function summarizeLodbodFeeHeadSelection(
  options: readonly LodbodFeeHeadOption[],
  settings: LodbodIntegrationSettings,
): LodbodFeeHeadSelectionSummary {
  const normalizedIds = normalizeLodbodAllowedFeeHeadIds(settings.allowedFeeHeadIds);
  const optionById = new Map(options.map((option) => [option.id, option]));
  const totalActiveCount = options.filter((option) => !option.isInactive).length;

  const selectedOptions: LodbodFeeHeadOption[] = [];
  const staleSelectedIds: string[] = [];

  for (const id of normalizedIds) {
    const option = optionById.get(id);
    if (!option) {
      staleSelectedIds.push(id);
      continue;
    }
    selectedOptions.push(option);
    if (option.isInactive) {
      staleSelectedIds.push(id);
    }
  }

  const commonSelectedCount = selectedOptions.filter((option) => option.scope === 'COMMON').length;
  const vehicleTypeSelectedCount = selectedOptions.filter((option) => option.scope === 'VEHICLE_TYPE').length;

  return {
    totalActiveCount,
    selectedCount: normalizedIds.length,
    selectedOptions,
    staleSelectedIds,
    commonSelectedCount,
    vehicleTypeSelectedCount,
  };
}
