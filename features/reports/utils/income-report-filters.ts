import type { UserRecord } from '@/features/administration/users/types/user.types';
import type {
  IncomeReportBillType,
  IncomeReportDateBasis,
  IncomeReportFilters,
  IncomeReportRow,
} from '@/features/reports/types/income-report';
import { canonicalizeReportFiscalYear, matchesReportUserFilter } from '@/features/reports/utils/report-filter-options';
import { getReceiptBillIdSortValue } from '@/lib/receipts/receipt-bill-sort';
import { getNepaliFiscalYear } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { toEnglishDigits } from '@/utils/numbers';

export const CLEARED_DATE_FILTER_PARAM = 'none';

export function normalizeBillTypeFilter(rawValue: string | null | undefined): IncomeReportBillType {
  const normalized = (rawValue ?? '').trim().toUpperCase();
  if (normalized === 'MEMBERSHIP' || normalized === 'GENERAL') return normalized;
  return 'all';
}

export const INCOME_REPORT_FILTER_KEYS = [
  'fiscalYear',
  'branch',
  'user',
  'billType',
  'feeHead',
  'dateFrom',
  'dateTo',
  'dateBasis',
  'billingTitle',
] as const;

export function getDefaultReportDate(referenceDate: Date = new Date()): string {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const day = String(referenceDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidDateFilter(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function resolveDateFilterParam(rawValue: string | null, defaultDate: string): string {
  if (rawValue === null) return defaultDate;
  if (rawValue === CLEARED_DATE_FILTER_PARAM) return '';
  return isValidDateFilter(rawValue) ? rawValue : '';
}

export function readIncomeReportFilters(
  searchParams: URLSearchParams,
  referenceDate: Date = new Date(),
): IncomeReportFilters {
  const today = getDefaultReportDate(referenceDate);
  const dateBasis = searchParams.get('dateBasis');

  return {
    fiscalYear: searchParams.get('fiscalYear') || getNepaliFiscalYear(referenceDate),
    branch: searchParams.get('branch') || 'all',
    user: searchParams.get('user') || 'all',
    billType: normalizeBillTypeFilter(searchParams.get('billType')),
    feeHead: searchParams.get('billingTitle') || searchParams.get('feeHead') || 'all',
    dateFrom: resolveDateFilterParam(searchParams.get('dateFrom'), today),
    dateTo: resolveDateFilterParam(searchParams.get('dateTo'), today),
    dateBasis: dateBasis === 'billingDate' ? 'billingDate' : 'paymentDate',
  };
}

export function buildUpdatedIncomeReportSearchParams(
  currentParams: URLSearchParams,
  key: keyof IncomeReportFilters,
  value: string | IncomeReportDateBasis,
  referenceDate: Date = new Date(),
  options: { preserveFeeHeadOnFiscalYearChange?: boolean } = {},
): URLSearchParams {
  const next = new URLSearchParams(currentParams.toString());
  const normalizedValue = value.trim();

  if (key === 'fiscalYear') {
    const defaultDate = getDefaultReportDate(referenceDate);
    const defaultFiscalYear = getNepaliFiscalYear(referenceDate);
    if (!options.preserveFeeHeadOnFiscalYearChange) {
      next.delete('feeHead');
      next.delete('billingTitle');
    }
    const isNonCurrentFiscalYear = Boolean(normalizedValue)
      && canonicalizeReportFiscalYear(normalizedValue) !== canonicalizeReportFiscalYear(defaultFiscalYear);
    if (isNonCurrentFiscalYear) {
      // Clear pinned "today" defaults when switching to a past/other/all fiscal year so rows are not hidden.
      const currentFrom = currentParams.get('dateFrom');
      const currentTo = currentParams.get('dateTo');
      if (currentFrom === null || currentFrom === defaultDate) {
        next.set('dateFrom', CLEARED_DATE_FILTER_PARAM);
      }
      if (currentTo === null || currentTo === defaultDate) {
        next.set('dateTo', CLEARED_DATE_FILTER_PARAM);
      }
    }
  }
  if (key === 'branch') {
    next.delete('user');
  }
  if (key === 'billType') {
    const normalizedBillType = normalizeBillTypeFilter(normalizedValue);
    if (normalizedBillType === 'all') next.delete('billType');
    else next.set('billType', normalizedBillType);
    return next;
  }

  if (key === 'dateFrom' || key === 'dateTo') {
    const defaultDate = getDefaultReportDate(referenceDate);
    if (!normalizedValue) {
      next.set(key, CLEARED_DATE_FILTER_PARAM);
    } else if (normalizedValue === defaultDate) {
      next.delete(key);
    } else {
      next.set(key, normalizedValue);
    }
    if (normalizedValue && isValidDateFilter(normalizedValue)) {
      const currentFiscalYearParam = currentParams.get('fiscalYear');
      const activeFiscalYear = currentFiscalYearParam || getNepaliFiscalYear(referenceDate);
      if (activeFiscalYear !== 'all') {
        const [year, month, day] = normalizedValue.split('-').map(Number);
        const dateFiscalYear = getNepaliFiscalYear(new Date(Date.UTC(year, month - 1, day, 6, 0, 0)));
        if (canonicalizeReportFiscalYear(dateFiscalYear) !== canonicalizeReportFiscalYear(activeFiscalYear)) {
          next.set('fiscalYear', 'all');
        }
      }
    }
    return next;
  }

  const defaultValue = key === 'dateBasis'
    ? 'paymentDate'
    : key === 'fiscalYear'
      ? getNepaliFiscalYear(referenceDate)
      : 'all';
  if (normalizedValue === defaultValue || !normalizedValue) next.delete(key);
  else next.set(key, normalizedValue);
  return next;
}

export function isIncomeReportFiltered(
  searchParams: URLSearchParams,
  referenceDate: Date = new Date(),
): boolean {
  const today = getDefaultReportDate(referenceDate);
  const defaultFiscalYear = getNepaliFiscalYear(referenceDate);

  return INCOME_REPORT_FILTER_KEYS.some((key) => {
    const value = searchParams.get(key);
    if (!value) return false;
    if (key === 'dateFrom' || key === 'dateTo') return value !== today;
    if (key === 'dateBasis') return value !== 'paymentDate';
    if (key === 'fiscalYear') return value !== defaultFiscalYear;
    if (key === 'billType') return normalizeBillTypeFilter(value) !== 'all';
    return value !== 'all';
  });
}

export function hasValidIncomeReportDateRange(filters: IncomeReportFilters): boolean {
  return (!filters.dateFrom || isValidDateFilter(filters.dateFrom))
    && (!filters.dateTo || isValidDateFilter(filters.dateTo))
    && (!filters.dateFrom || !filters.dateTo || filters.dateFrom <= filters.dateTo);
}

export function filterIncomeReportRows(
  rows: IncomeReportRow[],
  filters: IncomeReportFilters,
  systemUsers: readonly Pick<UserRecord, 'name' | 'email'>[] = [],
): IncomeReportRow[] {
  if (!hasValidIncomeReportDateRange(filters)) return [];

  return rows.filter((row) => {
    const date = filters.dateBasis === 'billingDate' ? row.billingDate : row.paymentDate;
    return (filters.fiscalYear === 'all' || row.fiscalYear === filters.fiscalYear)
      && (filters.branch === 'all' || row.branchName === filters.branch)
      && matchesReportUserFilter(row.userName, filters.user, systemUsers)
      && (filters.billType === 'all' || row.billingType === filters.billType)
      && (filters.feeHead === 'all' || row.feeHeadId === filters.feeHead || row.feeTitle === filters.feeHead)
      && (!filters.dateFrom || date >= filters.dateFrom)
      && (!filters.dateTo || date <= filters.dateTo);
  });
}

export type IncomeReportSortState<TColumn extends string = string> = {
  column: TColumn;
  direction: 'asc' | 'desc' | null;
  manualOverride: boolean;
};

export function resolveIncomeReportSortOnDateFilterChange<TColumn extends string>(
  current: IncomeReportSortState<TColumn>,
  prevHasDateFilter: boolean,
  nextHasDateFilter: boolean,
  defaultColumn: TColumn,
): IncomeReportSortState<TColumn> {
  if (!prevHasDateFilter && nextHasDateFilter) {
    return { column: defaultColumn, direction: 'asc', manualOverride: false };
  }
  if (!current.manualOverride && prevHasDateFilter && !nextHasDateFilter) {
    return { column: defaultColumn, direction: 'desc', manualOverride: false };
  }
  return current;
}

export function sortIncomeReportRows(
  rows: readonly IncomeReportRow[],
  sortColumn: keyof Pick<
    IncomeReportRow,
    'vehicleNumber' | 'vehicleType' | 'customerName' | 'customerPhone' | 'receiptNumber' | 'membershipIncome' | 'otherIncome' | 'receiptTotal' | 'billingMonths' | 'paymentMethod' | 'paymentDate' | 'billingDate' | 'periodStart' | 'periodEnd'
  >,
  sortDirection: 'asc' | 'desc' | null,
): IncomeReportRow[] {
  if (!sortDirection) return [...rows];
  const direction = sortDirection === 'asc' ? 1 : -1;
  return [...rows].sort((first, second) => {
    const left = first[sortColumn];
    const right = second[sortColumn];
    let cmp = 0;
    if (typeof left === 'number' && typeof right === 'number') {
      cmp = left - right;
    } else if (sortColumn === 'receiptNumber') {
      const leftOrder = getReceiptBillIdSortValue(first.receiptNumber, first.receiptId);
      const rightOrder = getReceiptBillIdSortValue(second.receiptNumber, second.receiptId);
      if (leftOrder !== null && rightOrder !== null && leftOrder !== rightOrder) {
        cmp = leftOrder < rightOrder ? -1 : 1;
      } else {
        cmp = toEnglishDigits(String(left ?? '')).localeCompare(
          toEnglishDigits(String(right ?? '')),
          'en',
          { numeric: true, sensitivity: 'base' },
        );
      }
    } else {
      cmp = toEnglishDigits(String(left ?? '')).localeCompare(
        toEnglishDigits(String(right ?? '')),
        'ne',
        { numeric: true, sensitivity: 'base' },
      );
    }
    if (cmp !== 0) return cmp * direction;

    const firstOrder = getReceiptBillIdSortValue(first.receiptNumber, first.receiptId);
    const secondOrder = getReceiptBillIdSortValue(second.receiptNumber, second.receiptId);
    if (firstOrder !== null && secondOrder !== null && firstOrder !== secondOrder) {
      return (firstOrder < secondOrder ? -1 : 1) * direction;
    }
    return toEnglishDigits(first.receiptNumber).localeCompare(
      toEnglishDigits(second.receiptNumber),
      'en',
      { numeric: true, sensitivity: 'base' },
    ) * direction;
  });
}

export function getIncomeReportExportLabel(filters: IncomeReportFilters): string {
  const from = filters.dateFrom || 'all';
  const to = filters.dateTo || 'all';
  return `aamdani-report-${from}-to-${to}`;
}

export function getIncomeReportDateLabel(filters: IncomeReportFilters): string {
  if (filters.dateFrom && filters.dateTo) return `${filters.dateFrom} — ${filters.dateTo}`;
  if (filters.dateFrom) return `${filters.dateFrom} देखि`;
  if (filters.dateTo) return `${filters.dateTo} सम्म`;
  return 'सबै मिति';
}
