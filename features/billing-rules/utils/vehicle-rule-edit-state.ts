import type { BillingRule } from '@/features/billing-rules/model/types';

export interface RetainedEditingRule {
  editRuleId: string;
  rule: BillingRule;
}

export function decodeEditRuleId(editRuleId?: string): string | undefined {
  if (!editRuleId) return undefined;
  try {
    return decodeURIComponent(editRuleId);
  } catch {
    return editRuleId;
  }
}

export function resolveActiveEditingRule(params: {
  editRuleId?: string;
  rules: readonly BillingRule[];
  retainedRule: RetainedEditingRule | null;
}): {
  normalizedEditRuleId?: string;
  liveEditingRule: BillingRule | null;
  editingRule: BillingRule | null;
} {
  const { editRuleId, rules, retainedRule } = params;
  const normalizedEditRuleId = decodeEditRuleId(editRuleId);
  if (!normalizedEditRuleId) {
    return {
      normalizedEditRuleId: undefined,
      liveEditingRule: null,
      editingRule: null,
    };
  }

  const liveEditingRule = rules.find(
    (rule) => rule.id === normalizedEditRuleId || rule.id === editRuleId,
  ) ?? null;

  const matchesRetained = retainedRule !== null
    && (retainedRule.editRuleId === normalizedEditRuleId || retainedRule.editRuleId === editRuleId);

  return {
    normalizedEditRuleId,
    liveEditingRule,
    editingRule: liveEditingRule ?? (matchesRetained ? retainedRule.rule : null),
  };
}

export function resolveVehicleMatrixRuleIds(params: {
  rows: ReadonlyArray<{ id: string; vehicleCategoryId: string }>;
  columns: ReadonlyArray<{ id: string; feeHeadId: string; sourceRuleId?: string }>;
  initialRule?: BillingRule | null;
  allYearRules: readonly BillingRule[];
  yearRules: readonly BillingRule[];
  createId?: () => string;
}): Map<string, string> {
  const {
    rows,
    columns,
    initialRule,
    allYearRules,
    yearRules,
    createId = () => crypto.randomUUID(),
  } = params;

  const matchedExistingByCell = new Map<string, BillingRule>();
  const matchedExistingRuleIds = new Set<string>();

  if (initialRule) {
    for (const row of rows) {
      for (const column of columns) {
        const existingActive = allYearRules.find((rule) =>
          rule.status === 'ACTIVE'
          && rule.feeHeadId === column.feeHeadId
          && rule.vehicleCategoryId === row.vehicleCategoryId,
        ) ?? allYearRules.find((rule) =>
          rule.id === initialRule.id
          && rule.feeHeadId === column.feeHeadId
          && rule.vehicleCategoryId === row.vehicleCategoryId,
        );
        if (existingActive) {
          matchedExistingByCell.set(`${row.id}::${column.id}`, existingActive);
          matchedExistingRuleIds.add(existingActive.id);
        }
      }
    }
  }

  const assignedByCell = new Map<string, string>();
  const usedRuleIds = new Set<string>();

  for (const row of rows) {
    for (const column of columns) {
      const cellKey = `${row.id}::${column.id}`;
      const existingActive = matchedExistingByCell.get(cellKey);
      if (existingActive && !usedRuleIds.has(existingActive.id)) {
        assignedByCell.set(cellKey, existingActive.id);
        usedRuleIds.add(existingActive.id);
        continue;
      }

      if (
        initialRule
        && row.vehicleCategoryId === initialRule.vehicleCategoryId
        && column.sourceRuleId
        && !matchedExistingRuleIds.has(column.sourceRuleId)
        && !usedRuleIds.has(column.sourceRuleId)
        && yearRules.some((rule) => rule.id === column.sourceRuleId)
      ) {
        assignedByCell.set(cellKey, column.sourceRuleId);
        usedRuleIds.add(column.sourceRuleId);
        continue;
      }

      const generatedId = createId();
      assignedByCell.set(cellKey, generatedId);
      usedRuleIds.add(generatedId);
    }
  }

  return assignedByCell;
}
