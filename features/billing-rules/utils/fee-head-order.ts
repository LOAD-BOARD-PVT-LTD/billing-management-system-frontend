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
 * Places fee heads activated by newly added Common rules at the last displayOrder
 * and newly added Vehicle Type rules at the top (lowest non-negative displayOrder)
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

  const newlyActivatedByYear = new Map<string, { vehicleType: string[]; common: string[] }>();
  const seenNew = new Set<string>();
  for (const rule of nextRules) {
    const fiscalYearKey = resolveFiscalYearKey(rule.fiscalYear);
    const key = `${rule.feeHeadId}::${fiscalYearKey}`;
    if (existingKeys.has(key) || seenNew.has(key)) continue;
    seenNew.add(key);
    let bucket = newlyActivatedByYear.get(fiscalYearKey);
    if (!bucket) {
      bucket = { vehicleType: [], common: [] };
      newlyActivatedByYear.set(fiscalYearKey, bucket);
    }
    if (rule.scope === 'VEHICLE_TYPE') {
      bucket.vehicleType.push(rule.feeHeadId);
    } else {
      bucket.common.push(rule.feeHeadId);
    }
  }

  if (newlyActivatedByYear.size === 0) return feeHeads;

  const assignedOrderByIndex = new Map<number, number>();
  const hasFiniteOrder = (value: unknown): value is number => (
    typeof value === 'number' && Number.isFinite(value)
  );

  for (const [fiscalYearKey, bucket] of newlyActivatedByYear.entries()) {
    const newIdSet = new Set([...bucket.vehicleType, ...bucket.common]);
    const indexByFeeHeadId = new Map<string, number>();
    const otherYearFeeHeads: Array<{ index: number; feeHead: FeeHead }> = [];

    feeHeads.forEach((feeHead, index) => {
      const fhYearKey = resolveFiscalYearKey(feeHead.fiscalYear);
      const isDirectYearMatch = fhYearKey === fiscalYearKey;
      const isLegacyNullMatch = feeHead.fiscalYear === null && newIdSet.has(feeHead.id);
      if (!isDirectYearMatch && !isLegacyNullMatch) return;

      if (newIdSet.has(feeHead.id)) {
        if (!indexByFeeHeadId.has(feeHead.id)) {
          indexByFeeHeadId.set(feeHead.id, index);
        }
        return;
      }
      otherYearFeeHeads.push({ index, feeHead });
    });

    let minOrder = Number.POSITIVE_INFINITY;
    let maxOrder = -1;
    const orderedOtherYearFeeHeads: Array<{ index: number; displayOrder: number }> = [];
    for (const item of otherYearFeeHeads) {
      if (!hasFiniteOrder(item.feeHead.displayOrder)) continue;
      const order = item.feeHead.displayOrder;
      if (order < minOrder) minOrder = order;
      if (order > maxOrder) maxOrder = order;
      orderedOtherYearFeeHeads.push({ index: item.index, displayOrder: order });
    }

    const vehicleCount = bucket.vehicleType.length;
    if (vehicleCount > 0) {
      if (minOrder >= vehicleCount) {
        const start = Number.isFinite(minOrder) ? minOrder - vehicleCount : 0;
        bucket.vehicleType.forEach((feeHeadId, idx) => {
          const targetIndex = indexByFeeHeadId.get(feeHeadId);
          if (targetIndex === undefined) return;
          const assigned = start + idx;
          assignedOrderByIndex.set(targetIndex, assigned);
          if (assigned > maxOrder) maxOrder = assigned;
        });
      } else {
        bucket.vehicleType.forEach((feeHeadId, idx) => {
          const targetIndex = indexByFeeHeadId.get(feeHeadId);
          if (targetIndex === undefined) return;
          assignedOrderByIndex.set(targetIndex, idx);
          if (idx > maxOrder) maxOrder = idx;
        });

        orderedOtherYearFeeHeads.sort((left, right) => (
          left.displayOrder - right.displayOrder || left.index - right.index
        ));
        let nextFree = vehicleCount;
        for (const item of orderedOtherYearFeeHeads) {
          if (item.displayOrder >= nextFree) break;
          assignedOrderByIndex.set(item.index, nextFree);
          if (nextFree > maxOrder) maxOrder = nextFree;
          nextFree += 1;
        }
      }
    }

    if (bucket.common.length > 0) {
      let nextOrder = Math.max(0, maxOrder) + 1;
      for (const item of otherYearFeeHeads) {
        const itemKey = `${item.feeHead.id}::${fiscalYearKey}`;
        if (!existingKeys.has(itemKey) || hasFiniteOrder(item.feeHead.displayOrder)) continue;
        assignedOrderByIndex.set(item.index, nextOrder);
        nextOrder += 1;
      }
      for (const feeHeadId of bucket.common) {
        const targetIndex = indexByFeeHeadId.get(feeHeadId);
        if (targetIndex === undefined) continue;
        assignedOrderByIndex.set(targetIndex, nextOrder);
        nextOrder += 1;
      }
    }
  }

  if (assignedOrderByIndex.size === 0) return feeHeads;

  let changed = false;
  const updated = feeHeads.map((feeHead, index) => {
    const assignedOrder = assignedOrderByIndex.get(index);
    if (assignedOrder === undefined || feeHead.displayOrder === assignedOrder) {
      return feeHead;
    }
    changed = true;
    return { ...feeHead, displayOrder: assignedOrder };
  });

  return changed ? updated : feeHeads;
}
