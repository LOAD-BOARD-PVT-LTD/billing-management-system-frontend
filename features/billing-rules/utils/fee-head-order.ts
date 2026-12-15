import type { BillingRule, FeeHead } from '@/features/billing-rules/model/types';

export function sortFeeHeadsByDisplayOrder(feeHeads: FeeHead[]): FeeHead[] {
  return feeHeads
    .map((feeHead, index) => ({ feeHead, index }))
    .sort((left, right) => (
      (left.feeHead.displayOrder ?? Number.MAX_SAFE_INTEGER)
      - (right.feeHead.displayOrder ?? Number.MAX_SAFE_INTEGER)
      || left.index - right.index
    ))
    .map(({ feeHead }) => feeHead);
}

/**
 * Places fee heads activated by newly added Common or Vehicle Type rules at the last displayOrder
 * for their fiscal year by default, while preserving existing FeeHeadManager ordering.
 */
export function appendNewRuleFeeHeadsToDisplayOrder(
  feeHeads: FeeHead[],
  previousRules: BillingRule[],
  nextRules: BillingRule[],
  resolveFiscalYearKey: (value: string | null) => string = (value) => (value ?? '').trim(),
): FeeHead[] {
  const existingKeys = new Set(
    previousRules.map((rule) => `${rule.feeHeadId}::${resolveFiscalYearKey(rule.fiscalYear)}`),
  );

  const newlyActivatedOrder: Array<{ feeHeadId: string; fiscalYearKey: string }> = [];
  const seenNew = new Set<string>();
  for (const rule of nextRules) {
    const fiscalYearKey = resolveFiscalYearKey(rule.fiscalYear);
    const key = `${rule.feeHeadId}::${fiscalYearKey}`;
    if (existingKeys.has(key) || seenNew.has(key)) continue;
    seenNew.add(key);
    newlyActivatedOrder.push({ feeHeadId: rule.feeHeadId, fiscalYearKey });
  }

  if (newlyActivatedOrder.length === 0) return feeHeads;

  const maxOrderByYear = new Map<string, number>();
  for (const feeHead of feeHeads) {
    const fiscalYearKey = resolveFiscalYearKey(feeHead.fiscalYear);
    const key = `${feeHead.id}::${fiscalYearKey}`;
    if (seenNew.has(key)) continue;
    if (typeof feeHead.displayOrder !== 'number' || !Number.isFinite(feeHead.displayOrder)) continue;
    const prevMax = maxOrderByYear.get(fiscalYearKey) ?? 0;
    if (feeHead.displayOrder > prevMax) {
      maxOrderByYear.set(fiscalYearKey, feeHead.displayOrder);
    }
  }

  const nextOrderByFeeHeadKey = new Map<string, number>();
  for (const item of newlyActivatedOrder) {
    const nextOrder = (maxOrderByYear.get(item.fiscalYearKey) ?? 0) + 1;
    maxOrderByYear.set(item.fiscalYearKey, nextOrder);
    nextOrderByFeeHeadKey.set(`${item.feeHeadId}::${item.fiscalYearKey}`, nextOrder);
  }

  let changed = false;
  const updated = feeHeads.map((feeHead) => {
    const key = `${feeHead.id}::${resolveFiscalYearKey(feeHead.fiscalYear)}`;
    const assignedOrder = nextOrderByFeeHeadKey.get(key);
    if (assignedOrder === undefined || feeHead.displayOrder === assignedOrder) {
      return feeHead;
    }
    changed = true;
    return { ...feeHead, displayOrder: assignedOrder };
  });

  return changed ? updated : feeHeads;
}
