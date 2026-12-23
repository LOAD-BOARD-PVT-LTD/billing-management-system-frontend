import { toEnglishDigits } from '@/utils/numbers';

export type FeeHeadReceiptSortDirection = 'asc' | 'desc' | null;

const naturalCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function normalizeFeeHeadReceiptNumber(value: string | null | undefined): string {
  return toEnglishDigits(String(value ?? '')).trim();
}

function compareText(left: string, right: string): number {
  return naturalCollator.compare(left, right);
}

function compareReceiptNumbers(left: string, right: string, multiplier: 1 | -1): number {
  const leftNormalized = normalizeFeeHeadReceiptNumber(left);
  const rightNormalized = normalizeFeeHeadReceiptNumber(right);
  if (!leftNormalized && !rightNormalized) return 0;
  if (!leftNormalized) return 1;
  if (!rightNormalized) return -1;
  return compareText(leftNormalized, rightNormalized) * multiplier;
}

export function sortFeeHeadReportRows<
  T extends { receipt: { id: string; billingDate: string; receiptNumber: string } },
>(
  rows: readonly T[],
  sortDirection: FeeHeadReceiptSortDirection,
  options?: { chronologicalFifo?: boolean },
): T[] {
  const copy = [...rows];
  if (sortDirection === null) {
    if (options?.chronologicalFifo) {
      return copy.sort((first, second) => (
        first.receipt.billingDate.localeCompare(second.receipt.billingDate)
        || compareReceiptNumbers(first.receipt.receiptNumber, second.receipt.receiptNumber, 1)
        || compareText(first.receipt.id, second.receipt.id)
      ));
    }
    return copy.sort((first, second) => (
      second.receipt.billingDate.localeCompare(first.receipt.billingDate)
      || compareReceiptNumbers(first.receipt.receiptNumber, second.receipt.receiptNumber, -1)
      || compareText(second.receipt.id, first.receipt.id)
    ));
  }

  const multiplier: 1 | -1 = sortDirection === 'asc' ? 1 : -1;
  return copy.sort((first, second) => (
    compareReceiptNumbers(first.receipt.receiptNumber, second.receipt.receiptNumber, multiplier)
    || first.receipt.billingDate.localeCompare(second.receipt.billingDate) * multiplier
    || compareText(first.receipt.id, second.receipt.id) * multiplier
  ));
}

export function groupFeeHeadReportRowsByDate<
  T extends { receipt: { billingDate: string } },
>(
  rows: readonly T[],
  preserveRowOrder: boolean,
): Array<{ date: string; rows: T[] }> {
  if (preserveRowOrder) {
    const groups: Array<{ date: string; rows: T[] }> = [];
    for (const row of rows) {
      const date = row.receipt.billingDate || '';
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.date === date) {
        lastGroup.rows.push(row);
      } else {
        groups.push({ date, rows: [row] });
      }
    }
    return groups;
  }

  const map = new Map<string, T[]>();
  for (const row of rows) {
    const date = row.receipt.billingDate || '';
    const existing = map.get(date);
    if (existing) {
      existing.push(row);
    } else {
      map.set(date, [row]);
    }
  }
  return Array.from(map.entries()).map(([date, groupedRows]) => ({
    date,
    rows: groupedRows,
  }));
}
