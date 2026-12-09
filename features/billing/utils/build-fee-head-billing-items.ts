import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import { getDefaultBillingEntityId } from '@/features/administration/billing-entities/utils/billing-entity-default';
import type { BillingRule, FeeHead } from '@/features/billing-rules/model/types';
import { sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import type { BillingLine } from '@/features/billing/model/types';

export function calculateBillingRuleAmount(
  rule: BillingRule,
  billingMonths: number,
): number {
  if (rule.frequency !== 'PERIODIC' || rule.period !== 'MONTH') return rule.amount;
  const months = Number.isFinite(billingMonths)
    ? Math.min(12, Math.max(1, Math.trunc(billingMonths)))
    : 1;
  return rule.amount * months;
}

export function buildFeeHeadBillingItems(
  feeHeads: FeeHead[],
  rules: BillingRule[],
  billingEntities: BillingEntityRecord[],
  itemOverrides: Record<string, Partial<BillingLine>>,
  billingMonths = 1,
): BillingLine[] {
  const activeBillingEntities = billingEntities.filter((entity) => entity.status === 'ACTIVE');
  const defaultBillingEntityId = getDefaultBillingEntityId(billingEntities);
  const defaultBillingEntity = activeBillingEntities.find((entity) => entity.id === defaultBillingEntityId);
  return sortFeeHeadsByDisplayOrder(feeHeads).flatMap((feeHead): BillingLine[] => {
    const feeHeadRules = rules.filter((rule) => rule.feeHeadId === feeHead.id);
    if (feeHeadRules.length === 0) {
      const id = `unconfigured-${feeHead.id}`;
      return [{
        id,
        title: feeHead.name,
        feeHeadId: feeHead.id,
        amount: 0,
        entity: defaultBillingEntity?.entity ?? '',
        entityId: defaultBillingEntityId,
        isUnconfigured: true,
        ...itemOverrides[id],
      }];
    }

    return feeHeadRules.map((rule) => {
      const matchedActiveEntity = rule.billingEntityId
        ? activeBillingEntities.find((entity) => entity.id === rule.billingEntityId)
        : undefined;
      const resolvedEntity = matchedActiveEntity ?? defaultBillingEntity;
      const ruleBillingMonths = itemOverrides[rule.id]?.billingMonths ?? billingMonths;
      const hasMonthlyBilling = rule.frequency === 'PERIODIC' && rule.period === 'MONTH';
      return {
        id: rule.id,
        ruleId: rule.id,
        title: feeHead.name,
        feeHeadId: feeHead.id,
        frequency: rule.frequency,
        period: rule.period,
        validity: rule.validity,
        amount: calculateBillingRuleAmount(rule, ruleBillingMonths),
        ...(hasMonthlyBilling ? { billingMonths: ruleBillingMonths } : {}),
        ...itemOverrides[rule.id],
        entity: resolvedEntity?.entity ?? '',
        entityId: resolvedEntity?.id ?? rule.billingEntityId ?? '',
      };
    });
  });
}
