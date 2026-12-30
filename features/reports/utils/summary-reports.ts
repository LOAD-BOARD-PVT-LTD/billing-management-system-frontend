import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import type { IncomeReportDateBasis } from '@/features/reports/types/income-report';
import type { FeeHeadSummaryRow, MahasangReportRow, VehicleCategorySummaryRow } from '@/features/reports/types/summary-reports';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { normalizeReportKey, resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { getReceiptBillIdSortValue } from '@/lib/receipts/receipt-bill-sort';
import { bikramSambatStringToGregorianIsoDate } from '@/utils/nepali-calender-dates/nepali-date';
import { getNepaliDateParts } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { toEnglishDigits } from '@/utils/numbers';

export function buildFeeHeadSummary(receipts: ReceiptRecord[]): FeeHeadSummaryRow[] {
  const groups = new Map<string, FeeHeadSummaryRow & { receiptIds: Set<string> }>();
  receipts.forEach((receipt) => {
    receipt.bill.content.items.forEach((item) => {
      const key = item.feeHeadId || item.title || 'unknown';
      const group = groups.get(key) ?? {
        id: key,
        feeHeadId: item.feeHeadId || '—',
        feeTitle: item.title || 'शीर्षक उपलब्ध छैन',
        transactionCount: 0,
        itemCount: 0,
        amount: 0,
        receiptIds: new Set<string>(),
      };
      group.itemCount += 1;
      if (receipt.status === 'PAID') group.amount += item.amount;
      group.receiptIds.add(receipt.id);
      groups.set(key, group);
    });
  });
  return Array.from(groups.values())
    .map(({ receiptIds, ...row }) => ({ ...row, transactionCount: receiptIds.size }))
    .sort((first, second) => first.feeTitle.localeCompare(second.feeTitle, 'ne'));
}

function categoryForVehicleType(vehicleType: string, categories: VehicleTypeRecord[]): string {
  const typeKey = normalizeReportKey(vehicleType);
  if (!typeKey) return 'वर्ग उपलब्ध छैन';
  return categories.find((category) => category.vehicleTypes.some((type) => normalizeReportKey(type) === typeKey))?.category
    ?? 'वर्गीकृत नभएको';
}

export function buildVehicleCategorySummary(
  receipts: ReceiptRecord[],
  categories: VehicleTypeRecord[],
): VehicleCategorySummaryRow[] {
  const groups = new Map<string, VehicleCategorySummaryRow & { vehicles: Set<string>; receipts: Set<string> }>();
  receipts.forEach((receipt) => {
    const category = categoryForVehicleType(receipt.bill.content.vehicle.vehicleType, categories);
    const group = groups.get(category) ?? {
      id: category,
      category,
      vehicleCount: 0,
      transactionCount: 0,
      amount: 0,
      vehicles: new Set<string>(),
      receipts: new Set<string>(),
    };
    const vehicleKey = normalizeReportKey(receipt.vehicleNumber) || receipt.id;
    group.vehicles.add(vehicleKey);
    if (!group.receipts.has(receipt.id)) {
      group.receipts.add(receipt.id);
      if (receipt.status === 'PAID') group.amount += receipt.totalAmount;
    }
    groups.set(category, group);
  });
  return Array.from(groups.values())
    .map(({ vehicles, receipts: receiptIds, ...row }) => ({
      ...row,
      vehicleCount: vehicles.size,
      transactionCount: receiptIds.size,
    }))
    .sort((first, second) => first.category.localeCompare(second.category, 'ne'));
}

function parseChronologicalDateDayMs(rawValue?: string): number | null {
  const normalized = toEnglishDigits((rawValue ?? '').trim());
  if (!normalized || normalized === '-' || normalized === '—') return null;

  const ymdMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/u.exec(normalized);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (year >= 2060) {
      try {
        const adIso = bikramSambatStringToGregorianIsoDate(`${year}-${month}-${day}`);
        const [adYear, adMonth, adDay] = adIso.split('-').map(Number);
        if (Number.isFinite(adYear) && Number.isFinite(adMonth) && Number.isFinite(adDay)) {
          return Date.UTC(adYear, adMonth - 1, adDay);
        }
      } catch {
        // Fall through to generic Date parsing when BS conversion is out of range.
      }
    } else if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const utcMs = Date.UTC(year, month - 1, day);
      if (Number.isFinite(utcMs)) return utcMs;
    }
  }

  const parsedMs = Date.parse(normalized);
  if (Number.isNaN(parsedMs)) return null;
  const parsedDate = new Date(parsedMs);
  return Date.UTC(parsedDate.getUTCFullYear(), parsedDate.getUTCMonth(), parsedDate.getUTCDate());
}

function parseExactChronologicalTimestampMs(rawValue?: string): number | null {
  const normalized = toEnglishDigits((rawValue ?? '').trim());
  if (!normalized || normalized === '-' || normalized === '—') return null;
  if (!/[T\s]\d{1,2}:\d{2}/u.test(normalized)) return null;
  // parseBillResource synthesizes `YYYY-MM-DDT00:00:00` (without TZ) when a timestamp is absent.
  if (/^\d{4}-\d{2}-\d{2}T00:00:00$/u.test(normalized)) return null;
  const parsedMs = Date.parse(normalized);
  return Number.isNaN(parsedMs) ? null : parsedMs;
}

function resolvePrimaryChronologicalDate(
  row: Pick<MahasangReportRow, 'billingDate' | 'paymentDate'>,
  dateBasis: IncomeReportDateBasis,
): string {
  return dateBasis === 'billingDate'
    ? (row.billingDate || row.paymentDate || '')
    : (row.paymentDate || row.billingDate || '');
}

/**
 * Sorts Mahasangh report rows in FIFO chronological order (earliest receipt first).
 */
export function sortMahasangReportRows(
  rows: readonly MahasangReportRow[],
  dateBasis: IncomeReportDateBasis = 'paymentDate',
): MahasangReportRow[] {
  return [...rows].sort((first, second) => {
    const firstPrimaryDate = resolvePrimaryChronologicalDate(first, dateBasis);
    const secondPrimaryDate = resolvePrimaryChronologicalDate(second, dateBasis);
    const firstDayMs = parseChronologicalDateDayMs(firstPrimaryDate);
    const secondDayMs = parseChronologicalDateDayMs(secondPrimaryDate);

    if (firstDayMs !== secondDayMs) {
      if (firstDayMs === null) return 1;
      if (secondDayMs === null) return -1;
      return firstDayMs - secondDayMs;
    }

    const firstTimestampMs = parseExactChronologicalTimestampMs(first.createdAt || firstPrimaryDate);
    const secondTimestampMs = parseExactChronologicalTimestampMs(second.createdAt || secondPrimaryDate);
    if (firstTimestampMs !== null && secondTimestampMs !== null && firstTimestampMs !== secondTimestampMs) {
      return firstTimestampMs - secondTimestampMs;
    }

    const firstReceiptOrder = getReceiptBillIdSortValue(first.receiptNumber, first.id);
    const secondReceiptOrder = getReceiptBillIdSortValue(second.receiptNumber, second.id);
    if (firstReceiptOrder !== secondReceiptOrder) {
      if (firstReceiptOrder === null) return 1;
      if (secondReceiptOrder === null) return -1;
      return firstReceiptOrder < secondReceiptOrder ? -1 : 1;
    }

    const receiptCompare = toEnglishDigits(first.receiptNumber).localeCompare(
      toEnglishDigits(second.receiptNumber),
      'en',
      { numeric: true, sensitivity: 'base' },
    );
    if (receiptCompare !== 0) return receiptCompare;

    return toEnglishDigits(first.id).localeCompare(
      toEnglishDigits(second.id),
      'en',
      { numeric: true, sensitivity: 'base' },
    );
  });
}

const DAY_MS = 86_400_000;

export function computeMahasangSpanMonths(periodStart?: string, periodEnd?: string): number | null {
  const startMs = parseChronologicalDateDayMs(periodStart);
  const endMs = parseChronologicalDateDayMs(periodEnd);
  if (startMs === null || endMs === null) return null;
  if (endMs <= startMs || endMs - startMs <= DAY_MS) return 0;

  try {
    const startParts = getNepaliDateParts(new Date(startMs));
    const endParts = getNepaliDateParts(new Date(endMs));
    const months = (endParts.year - startParts.year) * 12 + (endParts.month - startParts.month) + 1;
    return Math.max(1, months);
  } catch {
    const startDate = new Date(startMs);
    const endDate = new Date(endMs);
    const months = (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12
      + (endDate.getUTCMonth() - startDate.getUTCMonth())
      + 1;
    return Math.max(1, months);
  }
}

export function mergeMahasangPeriodMonths(
  existingMonths: number,
  incomingMonths: number,
  periodStart?: string,
  periodEnd?: string,
): number {
  const spanMonths = computeMahasangSpanMonths(periodStart, periodEnd);
  const summed = Math.max(0, existingMonths) + Math.max(0, incomingMonths);
  if (spanMonths === 0) return 0;
  if (spanMonths !== null) {
    return summed > 0 ? Math.min(summed, spanMonths) : 0;
  }
  return summed;
}

const EXCLUDED_MAHASANG_STATUSES = new Set(['CANCELLED', 'CANCELED', 'AMENDED', 'VOID']);

function isExcludedMahasangReceipt(receipt: ReceiptRecord): boolean {
  const status = String(receipt.status ?? '').trim().toUpperCase();
  if (EXCLUDED_MAHASANG_STATUSES.has(status)) return true;
  const rawBillStatus = String((receipt.bill as { status?: unknown })?.status ?? '').trim().toUpperCase();
  return Boolean(rawBillStatus && EXCLUDED_MAHASANG_STATUSES.has(rawBillStatus));
}

function getMahasangFeeHeadAmount(receipt: ReceiptRecord, feeHead: string): number {
  const target = feeHead.trim();
  const targetKey = normalizeReportKey(target);
  return receipt.bill.content.items
    .filter((item) => item.feeHeadId === target || normalizeReportKey(item.title) === targetKey)
    .reduce((sum, item) => sum + (Number.isFinite(item.amount) ? item.amount : 0), 0);
}

export function buildMahasangRows(
  receipts: ReceiptRecord[],
  vehicles: Pick<MemberVehicleDetails, 'vehicleId' | 'vehicleNumber' | 'previousVehicleIds' | 'previousVehicleNumbers'>[] = [],
  options?: {
    dateBasis?: IncomeReportDateBasis;
    feeHead?: string;
    dateFrom?: string;
    dateTo?: string;
    aggregateByVehicle?: boolean;
  },
): MahasangReportRow[] {
  const vehiclesById = new Map<string, typeof vehicles[number]>();
  const vehiclesByPreviousId = new Map<string, typeof vehicles[number]>();
  const vehiclesByNumber = new Map<string, typeof vehicles[number]>();
  const vehiclesByPreviousNumber = new Map<string, typeof vehicles[number]>();
  for (const vehicle of vehicles) {
    const vehicleId = vehicle.vehicleId.trim().toLocaleLowerCase();
    const vehicleNumber = normalizeReportKey(vehicle.vehicleNumber);
    if (vehicleId) vehiclesById.set(vehicleId, vehicle);
    if (vehicleNumber) vehiclesByNumber.set(vehicleNumber, vehicle);
    for (const previousId of vehicle.previousVehicleIds ?? []) {
      const key = previousId.trim().toLocaleLowerCase();
      if (key) vehiclesByPreviousId.set(key, vehicle);
    }
    for (const previousNumber of vehicle.previousVehicleNumbers ?? []) {
      const key = normalizeReportKey(previousNumber);
      if (key) vehiclesByPreviousNumber.set(key, vehicle);
    }
  }

  const normalizedFeeHead = options?.feeHead && options.feeHead !== 'all' ? options.feeHead.trim() : '';

  const mappedRows = receipts
    .filter((receipt) => !isExcludedMahasangReceipt(receipt))
    .map((receipt) => {
      const bill = receipt.bill.content;
      const snapshotVehicleNumber = bill.vehicle.vehicleNumber || receipt.vehicleNumber;
      const vehicleId = bill.vehicle.id.trim().toLocaleLowerCase();
      const normalizedVehicleNumber = normalizeReportKey(snapshotVehicleNumber);
      const currentVehicle = vehiclesByPreviousId.get(vehicleId)
        ?? vehiclesByPreviousNumber.get(normalizedVehicleNumber)
        ?? vehiclesById.get(vehicleId)
        ?? vehiclesByNumber.get(normalizedVehicleNumber);
      const currentVehicleNumber = currentVehicle?.vehicleNumber || snapshotVehicleNumber;
      const previousVehicleNumber = normalizeReportKey(snapshotVehicleNumber) !== normalizeReportKey(currentVehicleNumber)
        ? snapshotVehicleNumber
        : currentVehicle?.previousVehicleNumbers?.at(-1) || '—';
      const total = receipt.status === 'PAID'
        ? (normalizedFeeHead ? getMahasangFeeHeadAmount(receipt, normalizedFeeHead) : receipt.totalAmount)
        : 0;
      const isOneTimeItems = bill.items.length > 0 && bill.items.every(
        (item) => String(item.frequency ?? '').trim().toUpperCase().replace(/[^A-Z]/gu, '') === 'ONETIME',
      );
      const singleSpanMonths = computeMahasangSpanMonths(bill.periodStart, bill.periodEnd);
      const periodMonths = receipt.billingType === 'GENERAL'
        || isOneTimeItems
        || singleSpanMonths === 0
        ? 0
        : Math.max(0, bill.billingMonths || 0);
      return {
        id: receipt.id,
        vehicleNumber: currentVehicleNumber,
        finalDigits: resolveVehicleFinalDigits(currentVehicleNumber)
          || resolveVehicleFinalDigits(receipt.vehicleNumber, receipt.finalDigits),
        previousVehicleNumber,
        vehicleType: bill.vehicle.vehicleType || '—',
        ownerName: receipt.customerName || bill.vehicle.ownerName || '—',
        operatorName: receipt.billingType === 'MEMBERSHIP' ? bill.vehicle.operatorName || '' : '',
        ownerPhone: receipt.customerPhone || bill.vehicle.smsPhone || bill.vehicle.phone || '—',
        note: bill.note || '—',
        receiptNumber: receipt.receiptNumber,
        membershipIncome: receipt.billingType === 'MEMBERSHIP' ? total : 0,
        otherIncome: receipt.billingType === 'GENERAL' ? total : 0,
        total,
        periodMonths,
        paymentMethod: bill.paymentMethod || '—',
        billingDate: bill.billingDate,
        paymentDate: receipt.paymentDate || bill.billingDate,
        createdAt: receipt.bill.createdAt || bill.paidAt || '',
        periodStart: bill.periodStart,
        periodEnd: bill.periodEnd,
      };
    });

  const sortedRows = sortMahasangReportRows(mappedRows, options?.dateBasis);
  const shouldAggregate = Boolean(options?.aggregateByVehicle || options?.dateFrom || options?.dateTo);
  if (!shouldAggregate) {
    return sortedRows;
  }

  const groupedByVehicle = new Map<string, MahasangReportRow>();
  for (const row of sortedRows) {
    const vehicleKey = normalizeReportKey(row.vehicleNumber) || row.id;
    const existing = groupedByVehicle.get(vehicleKey);
    if (!existing) {
      groupedByVehicle.set(vehicleKey, { ...row });
      continue;
    }
    const existingStartMs = parseChronologicalDateDayMs(existing.periodStart);
    const nextStartMs = parseChronologicalDateDayMs(row.periodStart);
    const existingEndMs = parseChronologicalDateDayMs(existing.periodEnd);
    const nextEndMs = parseChronologicalDateDayMs(row.periodEnd);
    existing.membershipIncome += row.membershipIncome;
    existing.otherIncome += row.otherIncome;
    existing.total += row.total;
    if (nextStartMs !== null && (existingStartMs === null || nextStartMs < existingStartMs)) {
      existing.periodStart = row.periodStart;
    }
    if (nextEndMs !== null && (existingEndMs === null || nextEndMs > existingEndMs)) {
      existing.periodEnd = row.periodEnd;
    }
    existing.periodMonths = mergeMahasangPeriodMonths(
      existing.periodMonths,
      row.periodMonths,
      existing.periodStart,
      existing.periodEnd,
    );
    if ((!existing.note || existing.note === '—') && row.note && row.note !== '—') {
      existing.note = row.note;
    }
    if ((!existing.ownerPhone || existing.ownerPhone === '—') && row.ownerPhone && row.ownerPhone !== '—') {
      existing.ownerPhone = row.ownerPhone;
    }
    if ((!existing.previousVehicleNumber || existing.previousVehicleNumber === '—') && row.previousVehicleNumber && row.previousVehicleNumber !== '—') {
      existing.previousVehicleNumber = row.previousVehicleNumber;
    }
  }

  return Array.from(groupedByVehicle.values());
}
