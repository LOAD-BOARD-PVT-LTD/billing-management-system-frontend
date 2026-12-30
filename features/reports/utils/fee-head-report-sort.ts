import { toEnglishDigits } from '@/utils/numbers';

export type FeeHeadReceiptSortDirection = 'asc' | 'desc' | null;

const naturalCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function normalizeFeeHeadReceiptNumber(value: string | null | undefined): string {
  return toEnglishDigits(String(value ?? '')).trim();
}

function compareText(left: string, right: string): number {
  return naturalCollator.compare(left, right);
}

export type FeeHeadReceiptSortKey =
  | { kind: 'numeric'; rank: 0; sequence: bigint; normalized: string }
  | { kind: 'prefixed'; rank: 1; normalized: string }
  | { kind: 'blank'; rank: 2; normalized: '' };

const NUMERIC_SEQUENCE_PATTERN = /^\d+(?:\.\d+)*$/u;

export function parseFeeHeadReceiptSortKey(value: string | null | undefined): FeeHeadReceiptSortKey {
  const normalized = normalizeFeeHeadReceiptNumber(value);
  if (!normalized) {
    return { kind: 'blank', rank: 2, normalized: '' };
  }
  if (NUMERIC_SEQUENCE_PATTERN.test(normalized)) {
    return {
      kind: 'numeric',
      rank: 0,
      sequence: BigInt(normalized.replace(/\./gu, '')),
      normalized,
    };
  }
  return { kind: 'prefixed', rank: 1, normalized };
}

export function compareFeeHeadReceiptNumbers(
  left: string | null | undefined,
  right: string | null | undefined,
  multiplier: 1 | -1,
): number {
  const leftKey = parseFeeHeadReceiptSortKey(left);
  const rightKey = parseFeeHeadReceiptSortKey(right);
  if (leftKey.rank !== rightKey.rank) {
    return leftKey.rank - rightKey.rank;
  }
  if (leftKey.kind === 'blank' && rightKey.kind === 'blank') {
    return 0;
  }
  if (leftKey.kind === 'numeric' && rightKey.kind === 'numeric') {
    const seqDiff = leftKey.sequence < rightKey.sequence
      ? -1
      : leftKey.sequence > rightKey.sequence
        ? 1
        : 0;
    const diff = seqDiff || compareText(leftKey.normalized, rightKey.normalized);
    return diff === 0 ? 0 : diff * multiplier;
  }
  const diff = compareText(leftKey.normalized, rightKey.normalized);
  return diff === 0 ? 0 : diff * multiplier;
}

export function sortFeeHeadReportRows<
  T extends { receipt: { id: string; billingDate: string; receiptNumber: string } },
>(
  rows: readonly T[],
  sortDirection: FeeHeadReceiptSortDirection,
  options?: { chronologicalFifo?: boolean; manualReceiptSort?: boolean },
): T[] {
  const copy = [...rows];
  const multiplier: 1 | -1 = sortDirection === 'asc' || (sortDirection === null && options?.chronologicalFifo)
    ? 1
    : -1;

  if (options?.manualReceiptSort) {
    return copy.sort((first, second) => (
      compareFeeHeadReceiptNumbers(first.receipt.receiptNumber, second.receipt.receiptNumber, multiplier)
      || first.receipt.billingDate.localeCompare(second.receipt.billingDate) * multiplier
      || compareText(first.receipt.id, second.receipt.id) * multiplier
    ));
  }

  return copy.sort((first, second) => (
    first.receipt.billingDate.localeCompare(second.receipt.billingDate) * multiplier
    || compareFeeHeadReceiptNumbers(first.receipt.receiptNumber, second.receipt.receiptNumber, multiplier)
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
