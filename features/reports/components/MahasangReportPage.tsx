'use client';

import { useMemo, useState } from 'react';
import type { DataTableColumn } from '@/components/data-tables/DataTable';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useCan } from '@/features/permissions';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useBillingRules } from '@/features/billing-rules/hooks/useBillingRules';
import { useFilterVisibility } from '@/features/permissions/hooks/useFilterVisibility';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import { getMemberOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import {
  fetchAllServerReportRows,
  fetchServerMahasangReport,
  type ServerReportQueryParams,
} from '@/features/reports/api/reports-v1.api';
import { MahasangReportColumnMenu } from '@/features/reports/components/MahasangReportColumnMenu';
import { ReportDataTable } from '@/features/reports/components/ReportDataTable';
import { ReportExportActions } from '@/features/reports/components/ReportExportActions';
import { ReportFiltersCard } from '@/features/reports/components/ReportFiltersCard';
import { ReportPageShell } from '@/features/reports/components/ReportPageShell';
import { ReportHighlightText } from '@/features/reports/components/ReportSearchHighlight';
import { useIncomeReportFilters } from '@/features/reports/hooks/use-income-report-filters';
import { useMahasangReportColumns } from '@/features/reports/hooks/use-mahasang-report-columns';
import { useReportBranchScope } from '@/features/reports/hooks/useReportBranchScope';
import { useReportHeaderDetails } from '@/features/reports/hooks/use-report-header-details';
import { useReportFilterOptions, useServerMahasangReport } from '@/features/reports/hooks/useServerReports';
import { createMahasangReportTemplate } from '@/features/reports/templates/report-templates';
import type { MahasangReportRow } from '@/features/reports/types/summary-reports';
import { hasValidIncomeReportDateRange } from '@/features/reports/utils/income-report-filters';
import {
  MAHASANG_REPORT_COLUMN_OPTIONS,
  type MahasangReportColumnId,
} from '@/features/reports/utils/mahasang-report-columns';
import {
  buildMahasangFilterOptions,
  filterMahasangReceipts,
} from '@/features/reports/utils/mahasang-report-filters';
import { formatReportAmount, formatReportDate, normalizeReportKey, resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import {
  buildMahasangRows,
  computeMahasangSpanMonths,
  mergeMahasangPeriodMonths,
  sortMahasangReportRows,
} from '@/features/reports/utils/summary-reports';
import { resolveDefaultMahasangVehicleTypes } from '@/features/settings/api/mahasang-report-settings.api';
import { useMahasangReportSettings } from '@/features/settings/hooks/useMahasangReportSettings';
import { useMemberVehicleResourceList } from '@/features/vehicle/hooks/useVehicleResourceList';
import { useVehicleTypes } from '@/features/vehicle/type/hooks/useVehicleTypes';
import { asRecord } from '@/lib/api/resource-utils';
import { exportReportExcel, exportReportPdf } from '@/shared/report-export';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

function readServerText(record: Record<string, unknown>, keys: readonly string[], fallback = ''): string {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return fallback;
}

function readServerNumber(record: Record<string, unknown>, keys: readonly string[], fallback = 0): number {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim()) {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function dedupeMahasangReportRowsById(rows: readonly MahasangReportRow[]): MahasangReportRow[] {
  const seenIds = new Set<string>();
  const byVehicleKey = new Map<string, MahasangReportRow>();
  const unique: MahasangReportRow[] = [];
  for (const row of rows) {
    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);
    const singleSpanMonths = computeMahasangSpanMonths(row.periodStart, row.periodEnd);
    const normalizedRowMonths = singleSpanMonths === 0 ? 0 : Math.max(0, row.periodMonths || 0);
    const vehicleKey = normalizeReportKey(row.vehicleNumber);
    if (!vehicleKey || vehicleKey === '—' || vehicleKey === '-') {
      unique.push({ ...row, periodMonths: normalizedRowMonths });
      continue;
    }
    const existing = byVehicleKey.get(vehicleKey);
    if (!existing) {
      const copy = { ...row, periodMonths: normalizedRowMonths };
      byVehicleKey.set(vehicleKey, copy);
      unique.push(copy);
      continue;
    }
    existing.membershipIncome += row.membershipIncome;
    existing.otherIncome += row.otherIncome;
    existing.total += row.total;
    if (row.periodStart && (!existing.periodStart || row.periodStart < existing.periodStart)) {
      existing.periodStart = row.periodStart;
    }
    if (row.periodEnd && (!existing.periodEnd || row.periodEnd > existing.periodEnd)) {
      existing.periodEnd = row.periodEnd;
    }
    existing.periodMonths = mergeMahasangPeriodMonths(
      existing.periodMonths,
      normalizedRowMonths,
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
  return unique;
}

export function normalizeServerMahasangRow(raw: unknown, index: number): MahasangReportRow | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const receiptNumber = readServerText(rec, ['receiptNumber', 'receipt_number', 'billNumber', 'bill_number', 'receiptNo', 'receipt_no']);
  const vehicleNumber = readServerText(rec, ['vehicleNumber', 'registrationNumber']);
  if (!receiptNumber && !vehicleNumber) return null;
  const membershipIncome = readServerNumber(rec, ['membershipIncome']);
  const otherIncome = readServerNumber(rec, ['otherIncome']);
  const billingDate = readServerText(rec, ['billingDate', 'billing_date', 'paymentDate', 'payment_date', 'paidAt', 'paid_at']);
  const paymentDate = readServerText(rec, ['paymentDate', 'payment_date', 'paidAt', 'paid_at', 'billingDate', 'billing_date']);
  const createdAt = readServerText(rec, ['createdAt', 'created_at', 'paidAt', 'paid_at']);
  return {
    id: readServerText(rec, ['id', 'receiptId', 'receipt_id', 'billId', 'bill_id'], receiptNumber || vehicleNumber || String(index)),
    vehicleNumber,
    finalDigits: resolveVehicleFinalDigits(
      vehicleNumber,
      readServerText(rec, ['finalDigits', 'final_digits']),
    ),
    branchId: readServerText(rec, ['branchId', 'branch_id']),
    branchName: readServerText(rec, ['branchName', 'branch_name', 'branch', 'sanghBranch', 'sangh_branch']),
    previousVehicleNumber: readServerText(rec, ['previousVehicleNumber', 'oldVehicleNumber']),
    vehicleType: readServerText(rec, ['vehicleType']),
    ownerName: readServerText(rec, ['ownerName', 'customerName']),
    operatorName: readServerText(rec, ['operatorName']),
    ownerPhone: readServerText(rec, ['ownerPhone', 'phone']),
    note: readServerText(rec, ['note', 'remarks']),
    receiptNumber,
    membershipIncome,
    otherIncome,
    total: readServerNumber(rec, ['total', 'totalAmount'], membershipIncome + otherIncome),
    periodMonths: readServerNumber(rec, ['periodMonths', 'billingMonths'], 0),
    paymentMethod: readServerText(rec, ['paymentMethod']),
    billingDate,
    paymentDate,
    createdAt,
    periodStart: readServerText(rec, ['periodStart', 'period_start', 'fromDate', 'from_date']),
    periodEnd: readServerText(rec, ['periodEnd', 'period_end', 'toDate', 'to_date']),
  };
}

export function MahasangReportPage() {
  const { toast } = useToast();
  const { user: authUser } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const canReadBillingRules = useCan('BillingRuleResource', 'READ');
  const branchesQuery = useBranches({ requireCompleteDetails: false });
  const { showBranchFilter } = useFilterVisibility();
  const mahasangSettings = useMahasangReportSettings();
  const branchScope = useReportBranchScope();

  const { filters, updateFilter, clearFilters, isFiltered } = useIncomeReportFilters({
    preserveFeeHeadOnFiscalYearChange: true,
  });
  const [selectedBranchesOverride, setSelectedBranchesOverride] = useState<string[] | null>(null);
  const selectedBranches = useMemo(() => {
    if (branchScope.isAssignedBranchUser) return [];
    if (selectedBranchesOverride !== null) return selectedBranchesOverride;
    if (filters.branch && filters.branch !== 'all') {
      return filters.branch.split(',').map((item) => item.trim()).filter(Boolean);
    }
    return [];
  }, [branchScope.isAssignedBranchUser, filters.branch, selectedBranchesOverride]);
  const reportFilters = useMemo(() => ({
    ...filters,
    user: 'all',
    ...(branchScope.isAssignedBranchUser
      ? { branch: 'all', branches: [] }
      : { branches: selectedBranches, branch: selectedBranches.length === 1 ? selectedBranches[0] : 'all' }),
  }), [branchScope.isAssignedBranchUser, filters, selectedBranches]);
  const [selectedVehicleTypesOverride, setSelectedVehicleTypesOverride] = useState<string[] | null>(null);
  const [tableSearch, setTableSearch] = useState('');
  const [includeHeader, setIncludeHeader] = useState(true);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const defaultVehicleTypes = useMemo(
    () => resolveDefaultMahasangVehicleTypes(mahasangSettings.settings),
    [mahasangSettings.settings],
  );
  const selectedVehicleTypes = selectedVehicleTypesOverride ?? defaultVehicleTypes;

  const header = useReportHeaderDetails(
    'महासंघ रिपोर्ट',
    filters.dateFrom,
    filters.dateTo,
    branchScope.isAssignedBranchUser
      ? branchScope.branchName ?? ''
      : selectedBranches.length === 0 ? '' : selectedBranches.join(', '),
  );
  const { visibleColumns, applyColumns } = useMahasangReportColumns();
  const validDateRange = hasValidIncomeReportDateRange(filters);

  const waitForMahasangSettings = mahasangSettings.isLoading && selectedVehicleTypesOverride === null;
  const filterOptionsQuery = useReportFilterOptions(isProjectedApiEnabled, 'mahasang', filters.fiscalYear);

  const resolvedFeeHead = useMemo(() => {
    if (filters.feeHead === 'all') return 'all';
    const opts = filterOptionsQuery.data?.feeHeadOptions?.length
      ? filterOptionsQuery.data.feeHeadOptions
      : (filterOptionsQuery.data?.feeHeads ?? []).map((title) => ({ value: title, label: title }));
    if (opts.some((opt) => opt.value === filters.feeHead)) return filters.feeHead;
    // When switching FY in the 2-mode Mahasangh dropdown, keep Membership Renewal mapped cleanly.
    if (opts.length === 1) return opts[0].value;
    return filters.feeHead;
  }, [filterOptionsQuery.data, filters.feeHead]);

  const effectiveFilters = useMemo(
    () => (resolvedFeeHead === filters.feeHead ? filters : { ...filters, feeHead: resolvedFeeHead }),
    [filters, resolvedFeeHead],
  );

  const selectedBranchMatchTokens = useMemo(() => {
    const tokens = new Set<string>();
    for (const selected of selectedBranches) {
      const key = selected.trim().toLocaleLowerCase();
      if (!key) continue;
      tokens.add(key);
      for (const branch of branchesQuery.records) {
        const candidates = [branch.id, branch.code, branch.name]
          .map((item) => String(item ?? '').trim().toLocaleLowerCase())
          .filter(Boolean);
        if (candidates.includes(key)) {
          candidates.forEach((token) => tokens.add(token));
        }
      }
    }
    return tokens;
  }, [branchesQuery.records, selectedBranches]);

  const matchesSelectedBranches = useMemo(
    () => (entry: Pick<MahasangReportRow, 'branchId' | 'branchName'>) => {
      if (branchScope.isAssignedBranchUser || selectedBranchMatchTokens.size === 0) return true;
      const entryTokens = [entry.branchId, entry.branchName]
        .map((item) => String(item ?? '').trim().toLocaleLowerCase())
        .filter(Boolean);
      if (entryTokens.length === 0) return true;
      return entryTokens.some((token) => selectedBranchMatchTokens.has(token));
    },
    [branchScope.isAssignedBranchUser, selectedBranchMatchTokens],
  );

  const serverQueryParams: ServerReportQueryParams = useMemo(() => ({
    page: 1,
    pageSize: 200,
    fiscalYear: filters.fiscalYear || 'all',
    ...(branchScope.isAssignedBranchUser
      ? { branch: branchScope.branchId }
      : {
          ...(selectedBranches.length === 1 ? { branch: selectedBranches[0] } : {}),
          ...(selectedBranches.length > 0 ? { branches: selectedBranches } : {}),
        }),
    billType: filters.billType !== 'all' ? filters.billType : undefined,
    feeHead: resolvedFeeHead !== 'all' ? resolvedFeeHead : undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    dateBasis: filters.dateBasis,
    sortDir: 'asc',
    vehicleTypes: selectedVehicleTypes,
  }), [branchScope.branchId, branchScope.isAssignedBranchUser, filters, resolvedFeeHead, selectedBranches, selectedVehicleTypes]);

  const serverQuery = useServerMahasangReport(
    serverQueryParams,
    isProjectedApiEnabled && validDateRange && branchScope.status === 'ready' && !waitForMahasangSettings,
  );

  const scopeFilteredServerRows = useMemo(
    () => (serverQuery.data?.rows ?? [])
      .map((entry, idx) => normalizeServerMahasangRow(entry, idx))
      .filter((entry): entry is MahasangReportRow => entry !== null)
      .filter((entry) => (!entry.branchId && !entry.branchName) || branchScope.matchesBranch(entry.branchId, entry.branchName)),
    [branchScope, serverQuery.data?.rows],
  );
  const serverRows = useMemo(
    () => sortMahasangReportRows(
      dedupeMahasangReportRowsById(
        scopeFilteredServerRows.filter(matchesSelectedBranches),
      ),
      filters.dateBasis,
    ),
    [filters.dateBasis, matchesSelectedBranches, scopeFilteredServerRows],
  );
  const canUseServerRows = Boolean(
    isProjectedApiEnabled
    && branchScope.status === 'ready'
    && !waitForMahasangSettings
    && serverQuery.data
    && !serverQuery.isError
    && (serverQuery.data.rows.length === 0 || scopeFilteredServerRows.length > 0),
  );
  const shouldRunLegacy = !bootstrapLoading && (
    !isProjectedApiEnabled
    || (!waitForMahasangSettings && !serverQuery.isLoading && (!serverQuery.data || serverQuery.isError || !canUseServerRows))
  );
  const usersQuery = useUsers({ enabled: shouldRunLegacy });
  const needsVehicleTypesFallback = shouldRunLegacy
    || Boolean(filterOptionsQuery.isFetched && !filterOptionsQuery.isFetching && !(filterOptionsQuery.data?.vehicleTypes?.length));
  const vehicleTypesQuery = useVehicleTypes({ enabled: needsVehicleTypesFallback });
  const billingRules = useBillingRules({ enabled: shouldRunLegacy && canReadBillingRules });

  const { records, isLoading: legacyLoading, isFetching: legacyFetching, error: legacyError, reload: legacyReload } = useReceipts({
    enabled: shouldRunLegacy && branchScope.status === 'ready',
  });
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const isRefreshing = isManualRefreshing || (canUseServerRows ? serverQuery.isFetching : legacyFetching);
  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      await Promise.allSettled([
        canUseServerRows ? serverQuery.refetch() : legacyReload(),
        filterOptionsQuery.refetch(),
      ]);
    } finally {
      setIsManualRefreshing(false);
    }
  };
  const vehiclesQuery = useMemberVehicleResourceList(shouldRunLegacy && branchScope.status === 'ready');
  const scopedRecords = useMemo(
    () => records.filter((receipt) => branchScope.matchesReceipt(receipt)),
    [branchScope, records],
  );

  const bootstrapCurrentFiscalYear = bootstrap?.fiscalYears?.currentFiscalYear;
  const bootstrapSelectableFiscalYears = bootstrap?.fiscalYears?.selectableYears;

  const filterOptions = useMemo(() => {
    const legacyOptions = buildMahasangFilterOptions({
      receipts: scopedRecords,
      systemBranches: branchesQuery.records,
      serverBranches: filterOptionsQuery.data?.branches,
      billingRuleFeeHeads: billingRules.config.feeHeads,
      fiscalYears: billingRules.config.fiscalYears,
      selectedFiscalYear: filters.fiscalYear,
      authUser,
      systemUsers: usersQuery.records,
      vehicleTypeRecords: vehicleTypesQuery.records,
      memberVehicles: vehiclesQuery.data ?? [],
      settings: mahasangSettings.settings,
    });
    if (!canUseServerRows || !filterOptionsQuery.data) {
      return legacyOptions;
    }
    const mergedFiscalYears = Array.from(new Set([
      ...filterOptionsQuery.data.fiscalYears,
      ...(bootstrapCurrentFiscalYear ? [bootstrapCurrentFiscalYear] : []),
      ...(bootstrapSelectableFiscalYears ?? []),
      ...legacyOptions.fiscalYears,
    ].filter(Boolean))).sort((left, right) => left.localeCompare(right, 'ne'));
    return {
      fiscalYears: mergedFiscalYears.length > 0 ? mergedFiscalYears : legacyOptions.fiscalYears,
      branches: legacyOptions.branches,
      feeHeads: filterOptionsQuery.data.feeHeadOptions?.length > 0
        ? filterOptionsQuery.data.feeHeadOptions
        : filterOptionsQuery.data.feeHeads.length > 0
          ? filterOptionsQuery.data.feeHeads.map((title) => ({ value: title, label: title }))
          : legacyOptions.feeHeads,
      vehicleTypes: filterOptionsQuery.data.vehicleTypes.length > 0 ? filterOptionsQuery.data.vehicleTypes : legacyOptions.vehicleTypes,
    };
  }, [
    authUser,
    billingRules.config.feeHeads,
    billingRules.config.fiscalYears,
    bootstrapCurrentFiscalYear,
    bootstrapSelectableFiscalYears,
    branchesQuery.records,
    canUseServerRows,
    filterOptionsQuery.data,
    filters.fiscalYear,
    mahasangSettings.settings,
    scopedRecords,
    usersQuery.records,
    vehicleTypesQuery.records,
    vehiclesQuery.data,
  ]);

  const filteredReceipts = useMemo(
    () => (shouldRunLegacy ? filterMahasangReceipts(scopedRecords, { ...reportFilters, vehicleTypes: selectedVehicleTypes }) : []),
    [reportFilters, scopedRecords, selectedVehicleTypes, shouldRunLegacy],
  );

  const rows = useMemo(
    () => (
      canUseServerRows
        ? serverRows
        : buildMahasangRows(filteredReceipts, vehiclesQuery.data ?? [], {
            dateBasis: filters.dateBasis,
            feeHead: filters.feeHead,
            dateFrom: filters.dateFrom,
            dateTo: filters.dateTo,
            aggregateByVehicle: true,
          })
    ),
    [canUseServerRows, filteredReceipts, filters.dateBasis, filters.dateFrom, filters.dateTo, filters.feeHead, serverRows, vehiclesQuery.data],
  );

  const error = canUseServerRows
    ? (serverQuery.error instanceof Error ? serverQuery.error.message : branchScope.message ?? null)
    : branchScope.message ?? legacyError;
  const isLoading = branchScope.isLoading || waitForMahasangSettings || (canUseServerRows
    ? serverQuery.isLoading
    : ((isProjectedApiEnabled && serverQuery.isLoading) || legacyLoading));

  const columns = useMemo<DataTableColumn<MahasangReportRow>[]>(() => {
    const allColumns: Record<MahasangReportColumnId, DataTableColumn<MahasangReportRow>> = {
      vehicleNumber: {
        id: 'vehicleNumber',
        header: 'गाडी नं.',
        cell: (row) => <span className="whitespace-nowrap font-medium"><ReportHighlightText text={row.vehicleNumber} query={tableSearch} /></span>,
        headerClassName: 'min-w-36',
      },
      finalDigits: {
        id: 'finalDigits',
        header: 'अन्तिम अङ्क',
        cell: (row) => <span className="whitespace-nowrap tabular-nums"><ReportHighlightText text={toEnglishDigits(row.finalDigits || '') || '—'} query={tableSearch} /></span>,
        headerClassName: 'min-w-24 text-center',
        cellClassName: 'text-center',
      },
      previousVehicleNumber: {
        id: 'previousVehicleNumber',
        header: 'पुरानो गाडी नं.',
        cell: (row) => <span className="whitespace-nowrap"><ReportHighlightText text={row.previousVehicleNumber} query={tableSearch} /></span>,
        headerClassName: 'min-w-32',
      },
      vehicleType: {
        id: 'vehicleType',
        header: 'सवारी प्रकार',
        cell: (row) => <span className="block max-w-44 break-words"><ReportHighlightText text={row.vehicleType} query={tableSearch} /></span>,
        headerClassName: 'min-w-32',
      },
      ownerName: {
        id: 'ownerName',
        header: 'धनीको नाम',
        cell: (row) => (
          <div className="max-w-52 space-y-0.5 [overflow-wrap:anywhere]">
            {getMemberOwnerDisplayLines(row.ownerName, row.operatorName).map((line) => (
              <p key={`${line.label}-${line.name}`} className="text-xs leading-snug">
                {line.label ? <span className="text-muted-foreground">{line.label}</span> : null}
                {line.label ? ' ' : ''}<span className="font-medium"><ReportHighlightText text={line.name} query={tableSearch} />{line.suffix}</span>
              </p>
            ))}
          </div>
        ),
        headerClassName: 'min-w-44',
      },
      ownerPhone: {
        id: 'ownerPhone',
        header: 'धनीको फोन',
        cell: (row) => <span className="whitespace-nowrap tabular-nums"><ReportHighlightText text={row.ownerPhone} query={tableSearch} /></span>,
        headerClassName: 'min-w-32 text-center',
        cellClassName: 'text-center',
      },
      note: {
        id: 'note',
        header: 'कैफियत',
        cell: (row) => <span className="block max-w-48 break-words [overflow-wrap:anywhere] text-xs"><ReportHighlightText text={row.note} query={tableSearch} /></span>,
        headerClassName: 'min-w-32',
      },
      receiptNumber: {
        id: 'receiptNumber',
        header: 'रसिद नं.',
        cell: (row) => <span className="whitespace-nowrap font-medium"><ReportHighlightText text={toNepaliDigits(row.receiptNumber)} query={tableSearch} /></span>,
        headerClassName: 'min-w-28 text-center',
        cellClassName: 'text-center',
      },
      membershipIncome: {
        id: 'membershipIncome',
        header: 'सदस्यताबाट',
        cell: (row) => <span className="block whitespace-nowrap text-right tabular-nums"><ReportHighlightText text={formatReportAmount(row.membershipIncome)} query={tableSearch} /></span>,
        headerClassName: 'min-w-28 text-right',
        cellClassName: 'text-right',
      },
      otherIncome: {
        id: 'otherIncome',
        header: 'अन्य आम्दानी',
        cell: (row) => <span className="block whitespace-nowrap text-right tabular-nums"><ReportHighlightText text={formatReportAmount(row.otherIncome)} query={tableSearch} /></span>,
        headerClassName: 'min-w-28 text-right',
        cellClassName: 'text-right',
      },
      total: {
        id: 'total',
        header: 'जम्मा',
        cell: (row) => <span className="block whitespace-nowrap text-right font-medium tabular-nums"><ReportHighlightText text={formatReportAmount(row.total)} query={tableSearch} /></span>,
        headerClassName: 'min-w-28 text-right',
        cellClassName: 'text-right',
      },
      periodMonths: {
        id: 'periodMonths',
        header: 'अवधि महिना',
        cell: (row) => <span className="block whitespace-nowrap text-center tabular-nums"><ReportHighlightText text={toNepaliDigits(row.periodMonths)} query={tableSearch} /></span>,
        headerClassName: 'min-w-24 text-center',
        cellClassName: 'text-center',
      },
      paymentMethod: {
        id: 'paymentMethod',
        header: 'भुक्तानी तरिका',
        cell: (row) => <span className="whitespace-nowrap"><ReportHighlightText text={row.paymentMethod} query={tableSearch} /></span>,
        headerClassName: 'min-w-28 text-center',
        cellClassName: 'text-center',
      },
      billingDate: {
        id: 'billingDate',
        header: 'का. मिति',
        cell: (row) => <span className="whitespace-nowrap"><ReportHighlightText text={formatReportDate(row.billingDate)} query={tableSearch} /></span>,
        headerClassName: 'min-w-28 text-center',
        cellClassName: 'text-center',
      },
      periodStart: {
        id: 'periodStart',
        header: 'देखि',
        cell: (row) => <span className="whitespace-nowrap"><ReportHighlightText text={formatReportDate(row.periodStart)} query={tableSearch} /></span>,
        headerClassName: 'min-w-28 text-center',
        cellClassName: 'text-center',
      },
      periodEnd: {
        id: 'periodEnd',
        header: 'सम्म',
        cell: (row) => <span className="whitespace-nowrap"><ReportHighlightText text={formatReportDate(row.periodEnd)} query={tableSearch} /></span>,
        headerClassName: 'min-w-28 text-center',
        cellClassName: 'text-center',
      },
    };
    return visibleColumns.map((id) => allColumns[id]);
  }, [tableSearch, visibleColumns]);
  const buildExportTemplate = () => {
    const exportLabels = Object.fromEntries(
      MAHASANG_REPORT_COLUMN_OPTIONS.map((column) => [column.id, column.label]),
    ) as Record<MahasangReportColumnId, string>;
    return createMahasangReportTemplate({
      header: header.details,
      visibleColumns,
      columnLabels: exportLabels,
      includeHeader,
    });
  };
  const getExportRows = async () => {
    if (!canUseServerRows) return rows;
    return sortMahasangReportRows(
      dedupeMahasangReportRowsById(
        (await fetchAllServerReportRows(fetchServerMahasangReport, { ...serverQueryParams, pageSize: 200 }))
          .map((entry, idx) => normalizeServerMahasangRow(entry, idx))
          .filter((entry): entry is MahasangReportRow => entry !== null)
          .filter((entry) => (!entry.branchId && !entry.branchName) || branchScope.matchesBranch(entry.branchId, entry.branchName))
          .filter(matchesSelectedBranches),
      ),
      filters.dateBasis,
    );
  };
  const exportCsv = async () => {
    try {
      exportReportExcel(buildExportTemplate(), await getExportRows());
    } catch (cause) {
      toast({
        title: 'Excel निर्यात सुरु गर्न सकिएन',
        description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };
  const exportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await exportReportPdf(buildExportTemplate(), await getExportRows());
    } catch (cause) {
      toast({
        title: 'PDF निर्यात सुरु गर्न सकिएन',
        description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };
  const hasVehicleData = (vehiclesQuery.data?.length ?? 0) > 0;
  const isTableLoading = waitForMahasangSettings || (canUseServerRows
    ? (serverQuery.isLoading && !serverQuery.data)
    : ((isLoading && records.length === 0) || (vehiclesQuery.isLoading && !hasVehicleData)));

  const hasAnyFilterApplied = isFiltered || selectedVehicleTypes.length > 0 || selectedBranches.length > 0;
  const handleClearFilters = () => {
    clearFilters();
    setSelectedVehicleTypesOverride([]);
    setSelectedBranchesOverride([]);
  };

  return (
    <section className="space-y-2.5 pb-6">
      <ReportPageShell
        title="महासंघ रिपोर्ट"
        description="वित्तीय वर्ष, शाखा, आम्दानी शीर्षक, सवारी प्रकार र मितिअनुसार सवारी बिल कारोबार, धनी/संचालक विवरण र आम्दानी हेर्नुहोस्।"
        details={header.details}
        detailsError={header.error}
        includeHeaderDetails={includeHeader}
        onIncludeHeaderDetailsChange={setIncludeHeader}
      />

      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          रिपोर्ट लोड गर्न सकिएन: {error}
        </p>
      ) : null}

      {vehiclesQuery.error instanceof Error ? (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          सवारी मिलान विवरण लोड भएन; उपलब्ध बिलको सवारी नम्बर मात्र देखाइएको छ। ({vehiclesQuery.error.message})
        </p>
      ) : null}

      <ReportFiltersCard
        idPrefix="mahasang"
        ariaLabel="महासंघ रिपोर्ट फिल्टर"
        filters={effectiveFilters}
        fiscalYears={filterOptions.fiscalYears}
        branches={filterOptions.branches}
        selectedBranches={selectedBranches}
        onBranchesChange={(next) => {
          setSelectedBranchesOverride(next);
          if (next.length === 0 && filters.branch !== 'all') {
            updateFilter('branch', 'all');
          }
        }}
        feeHeads={filterOptions.feeHeads}
        vehicleTypes={filterOptions.vehicleTypes}
        selectedVehicleTypes={selectedVehicleTypes}
        vehicleTypeGroups={mahasangSettings.settings?.vehicleTypeGroups ?? []}
        defaultVehicleTypes={defaultVehicleTypes}
        showBranchFilter={!branchScope.isAssignedBranchUser && showBranchFilter}
        onVehicleTypesChange={setSelectedVehicleTypesOverride}
        isFiltered={hasAnyFilterApplied}
        onUpdate={updateFilter}
        onClear={handleClearFilters}
        actions={(
          <ReportExportActions
            onRefresh={() => void handleRefresh()}
            isRefreshing={isRefreshing}
            onExportCsv={() => void exportCsv()}
            onExportPdf={() => void exportPdf()}
            exportDisabled={isTableLoading || Boolean(error) || rows.length === 0}
            isExportingPdf={isExportingPdf}
          />
        )}
      />

      {!validDateRange ? (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          मिति दायरा मान्य छैन। सुरु मिति अन्तिम मितिभन्दा पछाडि हुन मिल्दैन।
        </p>
      ) : null}

      <section className="rounded-xl border border-border/80 bg-card p-3 shadow-sm">
        <ReportDataTable
          rows={rows}
          columns={columns}
          toolbarPrefix={(
            <div>
              <h2 className="text-sm font-semibold leading-snug">महासंघ कारोबार विवरण</h2>
              <p className="text-[11px] leading-snug text-muted-foreground">सि.नं. सधैँ देखिन्छ। मिलान अभिलेखमा भएको पुरानो गाडी नम्बर पनि देखाइन्छ।</p>
            </div>
          )}
          toolbarActions={(
            <MahasangReportColumnMenu
              visibleColumns={visibleColumns}
              onApply={applyColumns}
              triggerClassName="h-8 gap-1.5 px-2.5 text-xs"
            />
          )}
          searchId="mahasang-report-search"
          search={tableSearch}
          onSearchChange={setTableSearch}
          searchLabel="गाडी नं., रसिद नं., धनीको नाम, फोन वा मिति खोज्नुहोस्..."
          searchFields={(row) => [
            row.vehicleNumber,
            row.finalDigits,
            row.previousVehicleNumber,
            row.vehicleType,
            row.ownerName,
            row.operatorName,
            row.ownerPhone,
            row.note,
            row.receiptNumber,
            row.paymentMethod,
            formatReportDate(row.billingDate),
            formatReportDate(row.periodStart),
            formatReportDate(row.periodEnd),
            row.membershipIncome,
            row.otherIncome,
            row.total,
            formatReportAmount(row.total),
          ]}
          searchableText={(row) => `${row.vehicleNumber} ${row.previousVehicleNumber} ${row.ownerName} ${row.operatorName} ${row.ownerPhone} ${row.receiptNumber} ${row.vehicleType} ${row.note}`}
          getRowId={(row) => row.id}
          isLoading={isTableLoading}
          loadingLabel="महासंघ रिपोर्ट लोड हुँदैछ..."
          emptyTitle="कारोबार भेटिएन"
          emptyDescription={hasAnyFilterApplied ? 'छानिएका फिल्टरसँग मिल्ने कारोबार उपलब्ध छैन।' : 'BillResource मा कुनै कारोबार उपलब्ध छैन।'}
        />
      </section>
    </section>
  );
}
