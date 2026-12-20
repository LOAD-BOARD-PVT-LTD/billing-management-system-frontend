import type { ReceiptRecord, ReceiptSortDirection, ReceiptStatus } from '@/features/receipts/model/receipt';
import { getReceiptOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import { compareReceiptsLatestFirst } from '@/features/receipts/utils/receipt-search';
import { getReceiptBillIdSortValue } from '@/lib/receipts/receipt-bill-sort';
import { toEnglishDigits } from '@/utils/numbers';

const naturalCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

const STATUS_SORT_RANK: Record<ReceiptStatus, number> = {
  CANCELLED: 0,
  PENDING: 1,
  PAID: 2,
};

/**
 * Returns the effective display amount for a receipt.
 * Cancelled receipts always display as 0.00 regardless of stored DB totalAmount.
 */
export function getEffectiveReceiptAmount(receipt: ReceiptRecord): number {
  if (receipt.status === 'CANCELLED') {
    return 0;
  }
  return Number.isFinite(receipt.totalAmount) ? receipt.totalAmount : 0;
}

/**
 * Parses a receipt date string (AD ISO or BS YYYY-MM-DD / YYYY/MM/DD, with English or Devanagari digits)
 * into a monotonic numeric key for sorting without timezone drift.
 */
export function parseReceiptDateSortKey(raw: string | null | undefined): number | null {
  const normalized = toEnglishDigits(String(raw ?? ''))
    .trim()
    .replaceAll('/', '-');
  if (!normalized) {
    return null;
  }

  const ymdMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/u.exec(normalized);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (Number.isFinite(year) && Number.isFinite(month) && Number.isFinite(day)) {
      return year * 10000 + month * 100 + day;
    }
  }

  const timestamp = Date.parse(normalized);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function compareWithEmptyLast<T>(
  left: T | null | undefined,
  right: T | null | undefined,
  isEmpty: (value: T | null | undefined) => boolean,
  compareNonEmpty: (a: T, b: T) => number,
  direction: 1 | -1,
): number | null {
  const leftEmpty = isEmpty(left);
  const rightEmpty = isEmpty(right);
  if (leftEmpty && rightEmpty) return 0;
  if (leftEmpty) return 1;
  if (rightEmpty) return -1;
  return compareNonEmpty(left as T, right as T) * direction;
}

function isBlankString(value: string | null | undefined): boolean {
  return !value || !value.trim();
}

function isNullish(value: number | bigint | null | undefined): boolean {
  return value === null || value === undefined;
}

function compareNumericOrNaturalText(
  leftRaw: string,
  rightRaw: string,
  direction: 1 | -1,
): number {
  const isDigitsOnly = (value: string) => /^\d+$/u.test(value);
  if (isDigitsOnly(leftRaw) && isDigitsOnly(rightRaw)) {
    const leftNum = BigInt(leftRaw);
    const rightNum = BigInt(rightRaw);
    if (leftNum !== rightNum) {
      return (leftNum < rightNum ? -1 : 1) * direction;
    }
    const lex = leftRaw.localeCompare(rightRaw, 'en');
    if (lex !== 0) {
      return lex * direction;
    }
    return 0;
  }
  return naturalCollator.compare(leftRaw, rightRaw) * direction;
}

function compareColumnCore(
  left: ReceiptRecord,
  right: ReceiptRecord,
  sortColumn: string,
  direction: 1 | -1,
): number {
  switch (sortColumn) {
    case 'totalAmount': {
      const diff = getEffectiveReceiptAmount(left) - getEffectiveReceiptAmount(right);
      return diff === 0 ? 0 : (diff < 0 ? -1 : 1) * direction;
    }
    case 'status': {
      const leftRank = STATUS_SORT_RANK[left.status] ?? 99;
      const rightRank = STATUS_SORT_RANK[right.status] ?? 99;
      return (leftRank - rightRank) * direction;
    }
    case 'paymentDate': {
      const leftKey = parseReceiptDateSortKey(left.billingDate || left.paymentDate);
      const rightKey = parseReceiptDateSortKey(right.billingDate || right.paymentDate);
      return compareWithEmptyLast(
        leftKey,
        rightKey,
        isNullish,
        (a, b) => (a < b ? -1 : a > b ? 1 : 0),
        direction,
      ) ?? 0;
    }
    case 'validUntil': {
      const leftKey = parseReceiptDateSortKey(left.validUntil || left.bill?.content?.periodEnd);
      const rightKey = parseReceiptDateSortKey(right.validUntil || right.bill?.content?.periodEnd);
      return compareWithEmptyLast(
        leftKey,
        rightKey,
        isNullish,
        (a, b) => (a < b ? -1 : a > b ? 1 : 0),
        direction,
      ) ?? 0;
    }
    case 'vehicleNumber': {
      const leftVehicle = left.billingType === 'GENERAL'
        ? ''
        : toEnglishDigits(left.vehicleNumber || '').trim().replace(/\s+/gu, ' ');
      const rightVehicle = right.billingType === 'GENERAL'
        ? ''
        : toEnglishDigits(right.vehicleNumber || '').trim().replace(/\s+/gu, ' ');
      return compareWithEmptyLast(
        leftVehicle,
        rightVehicle,
        isBlankString,
        (a, b) => naturalCollator.compare(a, b),
        direction,
      ) ?? 0;
    }
    case 'finalDigits': {
      const leftDigits = toEnglishDigits(left.finalDigits || '').trim();
      const rightDigits = toEnglishDigits(right.finalDigits || '').trim();
      return compareWithEmptyLast(
        leftDigits,
        rightDigits,
        isBlankString,
        (a, b) => compareNumericOrNaturalText(a, b, 1),
        direction,
      ) ?? 0;
    }
    case 'memberNumber': {
      const leftMember = toEnglishDigits(
        left.memberNumber || (left.billingType === 'GENERAL' ? '' : left.bill?.content?.vehicle?.id || ''),
      ).trim();
      const rightMember = toEnglishDigits(
        right.memberNumber || (right.billingType === 'GENERAL' ? '' : right.bill?.content?.vehicle?.id || ''),
      ).trim();
      return compareWithEmptyLast(
        leftMember,
        rightMember,
        isBlankString,
        (a, b) => compareNumericOrNaturalText(a, b, 1),
        direction,
      ) ?? 0;
    }
    case 'receiptNumber': {
      const leftSeq = getReceiptBillIdSortValue(left.receiptNumber, left.bill?.id);
      const rightSeq = getReceiptBillIdSortValue(right.receiptNumber, right.bill?.id);
      const seqResult = compareWithEmptyLast(
        leftSeq,
        rightSeq,
        isNullish,
        (a, b) => (a < b ? -1 : a > b ? 1 : 0),
        direction,
      ) ?? 0;
      if (seqResult !== 0) {
        return seqResult;
      }
      const leftText = toEnglishDigits(left.receiptNumber || '').trim();
      const rightText = toEnglishDigits(right.receiptNumber || '').trim();
      return compareWithEmptyLast(
        leftText,
        rightText,
        isBlankString,
        (a, b) => naturalCollator.compare(a, b),
        direction,
      ) ?? 0;
    }
    case 'customer': {
      const readCustomerLabel = (receipt: ReceiptRecord) => {
        const lines = getReceiptOwnerDisplayLines(
          receipt.customerName || receipt.bill?.content?.vehicle?.ownerName || '',
          receipt.billingType === 'MEMBERSHIP' ? (receipt.bill?.content?.vehicle?.operatorName || '') : '',
          receipt.billingType === 'MEMBERSHIP' ? (receipt.bill?.content?.vehicle?.phone || '') : '',
        );
        const combined = lines
          .map((line) => `${line.label ? `${line.label} ` : ''}${line.name}${line.suffix}`)
          .join(' ')
          .trim();
        return combined === '—' ? '' : combined;
      };
      return compareWithEmptyLast(
        readCustomerLabel(left),
        readCustomerLabel(right),
        isBlankString,
        (a, b) => naturalCollator.compare(a, b),
        direction,
      ) ?? 0;
    }
    case 'billingType': {
      const leftLabel = left.billingType === 'GENERAL' ? 'सामान्य बिल' : 'सदस्यता बिल';
      const rightLabel = right.billingType === 'GENERAL' ? 'सामान्य बिल' : 'सदस्यता बिल';
      return naturalCollator.compare(leftLabel, rightLabel) * direction;
    }
    case 'fiscalYear': {
      const leftFy = toEnglishDigits(left.fiscalYear || '').trim();
      const rightFy = toEnglishDigits(right.fiscalYear || '').trim();
      return compareWithEmptyLast(
        leftFy,
        rightFy,
        isBlankString,
        (a, b) => naturalCollator.compare(a, b),
        direction,
      ) ?? 0;
    }
    case 'paymentMethod': {
      const leftMethod = (left.paymentMethod || '').trim();
      const rightMethod = (right.paymentMethod || '').trim();
      return compareWithEmptyLast(
        leftMethod,
        rightMethod,
        isBlankString,
        (a, b) => naturalCollator.compare(a, b),
        direction,
      ) ?? 0;
    }
    default: {
      const leftText = toEnglishDigits(left.receiptNumber || '').trim();
      const rightText = toEnglishDigits(right.receiptNumber || '').trim();
      return compareWithEmptyLast(
        leftText,
        rightText,
        isBlankString,
        (a, b) => naturalCollator.compare(a, b),
        direction,
      ) ?? 0;
    }
  }
}

export function compareReceiptRecords(
  left: ReceiptRecord,
  right: ReceiptRecord,
  sortColumn: string,
  sortDirection: 'asc' | 'desc',
): number {
  const direction: 1 | -1 = sortDirection === 'asc' ? 1 : -1;
  const primary = compareColumnCore(left, right, sortColumn, direction);
  if (primary !== 0) {
    return primary;
  }
  return compareReceiptsLatestFirst(left, right);
}

export function sortReceiptRecords(
  records: readonly ReceiptRecord[],
  sortColumn: string,
  sortDirection: ReceiptSortDirection,
): ReceiptRecord[] {
  if (!sortColumn || !sortDirection) {
    return [...records].sort(compareReceiptsLatestFirst);
  }
  return [...records].sort((left, right) => compareReceiptRecords(left, right, sortColumn, sortDirection));
}
