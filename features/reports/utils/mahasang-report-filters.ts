import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import type { FiscalYear } from '@/features/billing-rules/model/types';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { ReportFilterOption } from '@/features/reports/components/ReportFiltersCard';
import type { IncomeReportFilters } from '@/features/reports/types/income-report';
import { hasValidIncomeReportDateRange } from '@/features/reports/utils/income-report-filters';
import {
  buildReportBranchOptions,
  buildReportFeeHeadOptions,
  buildReportFiscalYearOptions,
  canonicalizeReportFiscalYear,
} from '@/features/reports/utils/report-filter-options';
import { normalizeReportKey } from '@/features/reports/utils/report-format';
import type { MahasangReportSettings } from '@/features/settings/api/mahasang-report-settings.api';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import type { User } from '@/types/auth';
import { bikramSambatStringToGregorianIsoDate } from '@/utils/nepali-calender-dates/nepali-date';
import { toEnglishDigits } from '@/utils/numbers';

export interface MahasangReportFilterValues extends IncomeReportFilters {
  vehicleTypes: string[];
  branches?: string[];
}

function normalizeBranchKey(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function normalizeOptionText(value: string | null | undefined): string {
  return String(value ?? '').trim();
}

export function buildMahasangFilterOptions(params: {
  receipts: readonly ReceiptRecord[];
  systemBranches?: readonly (Pick<BranchRecord, 'name'> & { id?: string; code?: string; status?: BranchRecord['status'] })[];
  serverBranches?: readonly string[];
  billingRuleFeeHeads?: readonly { id: string; title?: string; name?: string; fiscalYear?: string | null }[];
  fiscalYears?: readonly Pick<FiscalYear, 'id' | 'name' | 'code'>[];
  selectedFiscalYear?: string;
  authUser?: Pick<User, 'id' | 'email' | 'name' | 'role'> | null;
  systemUsers?: readonly Pick<UserRecord, 'id' | 'email' | 'name' | 'branchId' | 'branchName'>[];
  vehicleTypeRecords?: readonly Pick<VehicleTypeRecord, 'vehicleTypes'>[];
  memberVehicles?: readonly Pick<MemberVehicleDetails, 'tqmsVehicleType'>[];
  settings?: MahasangReportSettings | null;
}): {
  fiscalYears: string[];
  branches: string[];
  feeHeads: ReportFilterOption[];
  vehicleTypes: string[];
} {
  const {
    receipts,
    systemBranches = [],
    serverBranches = [],
    billingRuleFeeHeads = [],
    fiscalYears: configuredFiscalYears = [],
    selectedFiscalYear = 'all',
    authUser,
    systemUsers = [],
    vehicleTypeRecords = [],
    memberVehicles = [],
    settings,
  } = params;

  const fiscalYears = buildReportFiscalYearOptions({
    fiscalYears: configuredFiscalYears,
    receipts,
  });

  const branches = buildReportBranchOptions({
    receipts,
    systemBranches: systemBranches.map((branch) => ({
      id: branch.id ?? '',
      name: branch.name,
      ...(branch.code ? { code: branch.code } : {}),
      ...(branch.status ? { status: branch.status } : {}),
    })),
    serverBranches,
    authUser,
    systemUsers,
  });

  const feeHeads = buildReportFeeHeadOptions({
    billingRuleFeeHeads,
    fiscalYears: configuredFiscalYears,
    receipts,
    selectedFiscalYear,
  });

  const vehicleTypeByKey = new Map<string, string>();
  const addVehicleType = (raw: string | null | undefined) => {
    const trimmed = normalizeOptionText(raw);
    if (!trimmed || trimmed === '—' || trimmed === 'सवारी प्रकार उपलब्ध छैन') return;
    const key = normalizeReportKey(trimmed);
    if (key && !vehicleTypeByKey.has(key)) {
      vehicleTypeByKey.set(key, trimmed);
    }
  };

  for (const category of vehicleTypeRecords) {
    for (const typeName of category.vehicleTypes) addVehicleType(typeName);
  }
  for (const vehicle of memberVehicles) {
    addVehicleType(vehicle.tqmsVehicleType);
  }
  for (const receipt of receipts) {
    addVehicleType(receipt.bill.content.vehicle.vehicleType);
  }
  for (const typeName of settings?.defaultVehicleTypes ?? []) {
    addVehicleType(typeName);
  }
  for (const group of settings?.vehicleTypeGroups ?? []) {
    for (const typeName of group.vehicleTypes) addVehicleType(typeName);
  }

  const vehicleTypes = Array.from(vehicleTypeByKey.values()).sort((left, right) =>
    left.localeCompare(right, 'ne'),
  );

  return { fiscalYears, branches, feeHeads, vehicleTypes };
}

function toComparableIsoDate(raw: string | null | undefined): string {
  const cleaned = toEnglishDigits(String(raw ?? '').trim()).replace(/\//gu, '-');
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/u.exec(cleaned);
  if (!match) return '';
  const year = Number.parseInt(match[1], 10);
  const month = match[2].padStart(2, '0');
  const day = match[3].padStart(2, '0');
  const normalized = `${year}-${month}-${day}`;
  if (year >= 2050) {
    try {
      return bikramSambatStringToGregorianIsoDate(normalized);
    } catch {
      return normalized;
    }
  }
  return normalized;
}

export function filterMahasangReceipts(
  receipts: readonly ReceiptRecord[],
  filters: MahasangReportFilterValues,
): ReceiptRecord[] {
  if (!hasValidIncomeReportDateRange(filters)) return [];

  const selectedVehicleKeys = new Set(
    filters.vehicleTypes.map((item) => normalizeReportKey(item)).filter(Boolean),
  );
  const selectedBranchKeys = new Set(
    (filters.branches && filters.branches.length > 0
      ? filters.branches
      : filters.branch !== 'all'
        ? [filters.branch]
        : []
    ).map(normalizeBranchKey).filter(Boolean),
  );
  const feeHeadKey = filters.feeHead === 'all' ? '' : normalizeReportKey(filters.feeHead);
  const targetFiscalYear = filters.fiscalYear === 'all'
    ? ''
    : normalizeReportKey(canonicalizeReportFiscalYear(filters.fiscalYear));
  const filterDateFrom = toComparableIsoDate(filters.dateFrom);
  const filterDateTo = toComparableIsoDate(filters.dateTo);

  return receipts.filter((receipt) => {
    const status = String(receipt.status ?? '').trim().toUpperCase();
    const rawBillStatus = String((receipt.bill as { status?: unknown })?.status ?? '').trim().toUpperCase();
    if (
      status === 'CANCELLED'
      || status === 'CANCELED'
      || status === 'AMENDED'
      || status === 'VOID'
      || rawBillStatus === 'CANCELLED'
      || rawBillStatus === 'CANCELED'
      || rawBillStatus === 'AMENDED'
      || rawBillStatus === 'VOID'
    ) {
      return false;
    }

    if (targetFiscalYear) {
      const receiptFy = normalizeReportKey(
        canonicalizeReportFiscalYear(
          receipt.fiscalYear || receipt.bill.content.fiscalYear || receipt.bill.content.fiscalYearName,
        ),
      );
      if (receiptFy !== targetFiscalYear) {
        return false;
      }
    }

    if (selectedBranchKeys.size > 0) {
      const receiptBranchTokens = [
        receipt.branchName,
        receipt.bill.content.branch?.name,
        receipt.bill.content.branch?.id,
        receipt.bill.content.branch?.BranchCode,
      ].map((token) => normalizeBranchKey(String(token ?? ''))).filter(Boolean);
      if (!receiptBranchTokens.some((token) => selectedBranchKeys.has(token))) {
        return false;
      }
    }

    if (feeHeadKey) {
      const hasFeeHead = receipt.bill.content.items.some(
        (item) => item.feeHeadId === filters.feeHead || normalizeReportKey(item.title) === feeHeadKey,
      );
      if (!hasFeeHead) return false;
    }

    if (selectedVehicleKeys.size > 0) {
      const receiptVehicleKey = normalizeReportKey(receipt.bill.content.vehicle.vehicleType);
      if (!receiptVehicleKey || !selectedVehicleKeys.has(receiptVehicleKey)) {
        return false;
      }
    }

    if (filterDateFrom || filterDateTo) {
      if (filters.dateBasis === 'billingDate') {
        const periodStart = toComparableIsoDate(receipt.bill.content.periodStart || receipt.billingDate);
        const periodEnd = toComparableIsoDate(receipt.bill.content.periodEnd || receipt.validUntil || periodStart);
        if (filterDateFrom && (!periodEnd || periodEnd < filterDateFrom)) {
          return false;
        }
        if (filterDateTo && (!periodStart || periodStart > filterDateTo)) {
          return false;
        }
      } else {
        const paymentDate = toComparableIsoDate(receipt.paymentDate || receipt.billingDate);
        if (filterDateFrom && (!paymentDate || paymentDate < filterDateFrom)) {
          return false;
        }
        if (filterDateTo && (!paymentDate || paymentDate > filterDateTo)) {
          return false;
        }
      }
    }

    return true;
  });
}
