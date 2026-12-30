'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useCan } from '@/features/permissions';
import { useFilterVisibility } from '@/features/permissions/hooks/useFilterVisibility';
import { useBillingRules } from '@/features/billing-rules/hooks/useBillingRules';
import { IncomeReportColumnMenu } from '@/features/reports/components/IncomeReportColumnMenu';
import { IncomeReportFilters } from '@/features/reports/components/IncomeReportFilters';
import { ReportExportActions } from '@/features/reports/components/ReportExportActions';
import { ReportPageShell } from '@/features/reports/components/ReportPageShell';
import { ReportSearchBar } from '@/features/reports/components/ReportSearchBar';
import { IncomeReportTable, summarizeIncomeReportRows, type IncomeReportSortKey, type IncomeReportSummaryTotals } from '@/features/reports/components/IncomeReportTable';
import { useIncomeReportColumns } from '@/features/reports/hooks/use-income-report-columns';
import { useIncomeReport } from '@/features/reports/hooks/use-income-report';
import { useIncomeReportFilters } from '@/features/reports/hooks/use-income-report-filters';
import { useReportHeaderDetails } from '@/features/reports/hooks/use-report-header-details';
import { resolveIncomeReportBranchBehavior } from '@/features/reports/utils/report-branch-scope';
import { useReportBranchScope } from '@/features/reports/hooks/useReportBranchScope';
import { useReportFilterOptions, useServerIncomeReport } from '@/features/reports/hooks/useServerReports';
import {
  fetchAllServerReportRows,
  fetchServerIncomeReport,
  type ServerReportQueryParams,
} from '@/features/reports/api/reports-v1.api';
import {
  buildAmdaniExportRows,
  buildAmdaniExportRowsFromIncomeRows,
  createAmdaniReportTemplate,
  resolveAmdaniRemarks,
} from '@/features/reports/templates/amdani-report.template';
import {
  filterIncomeReportRows,
  getIncomeReportExportLabel,
  hasValidIncomeReportDateRange,
  resolveIncomeReportSortOnDateFilterChange,
  sortIncomeReportRows,
  type IncomeReportSortState,
} from '@/features/reports/utils/income-report-filters';
import {
  buildReportBranchOptions,
  buildReportFeeHeadOptions,
  buildReportFiscalYearOptions,
  buildReportUserOptions,
} from '@/features/reports/utils/report-filter-options';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { fetchAllBillsList } from '@/features/receipts/api/bills-list.api';
import { useBillsList } from '@/features/receipts/hooks/use-bills-list';
import { reportsKeys } from '@/lib/query/query-keys';
import { asRecord } from '@/lib/api/resource-utils';
import { resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { formatReportDate } from '@/features/reports/utils/report-format';
import { matchReportRow } from '@/features/reports/utils/report-search';
import { exportReportExcel, exportReportPdf } from '@/shared/report-export';
import type { IncomeReportFilters as IncomeReportFilterValues, IncomeReportRow } from '@/features/reports/types/income-report';
import type { SortDirection } from '@/components/data-tables/DataTableColumnHeader';
import { formatCurrency, toEnglishDigits } from '@/utils/numbers';

const PAGE_SIZE_OPTIONS = [15, 25, 50, 100];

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

function normalizeServerIncomeRow(raw: unknown, index: number): IncomeReportRow | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const receiptId = readServerText(rec, ['receiptId', 'billId', 'id']);
  const receiptNumber = readServerText(rec, ['receiptNumber', 'billNumber', 'receiptNo']);
  if (!receiptId && !receiptNumber) return null;
  const billingTypeRaw = readServerText(rec, ['billingType'], 'MEMBERSHIP').toUpperCase();
  const billingType: IncomeReportRow['billingType'] = billingTypeRaw === 'GENERAL' ? 'GENERAL' : 'MEMBERSHIP';
  const statusRaw = readServerText(rec, ['status'], 'PAID').toUpperCase();
  const status: IncomeReportRow['status'] = statusRaw === 'CANCELLED' ? 'CANCELLED' : statusRaw === 'PENDING' ? 'PENDING' : 'PAID';
  const totalAmount = readServerNumber(rec, ['receiptTotal', 'totalAmount', 'amount']);
  return {
    id: readServerText(rec, ['id'], receiptId || receiptNumber || String(index)),
    receiptId: receiptId || receiptNumber || String(index),
    billingType,
    receiptNumber,
    paymentDate: readServerText(rec, ['paymentDate', 'paidAt', 'billingDate']),
    billingDate: readServerText(rec, ['billingDate', 'paymentDate']),
    periodStart: readServerText(rec, ['periodStart', 'fromDate']),
    periodEnd: readServerText(rec, ['periodEnd', 'toDate']),
    billingMonths: readServerNumber(rec, ['billingMonths', 'months'], 0),
    customerName: readServerText(rec, ['customerName', 'ownerName', 'memberName']),
    customerPhone: readServerText(rec, ['customerPhone', 'customer_phone', 'ownerPhone', 'owner_phone', 'phone', 'smsPhone', 'sms_phone']),
    operatorName: readServerText(rec, ['operatorName']),
    vehicleNumber: readServerText(rec, ['vehicleNumber']),
    finalDigits: resolveVehicleFinalDigits(
      readServerText(rec, ['vehicleNumber']),
      readServerText(rec, ['finalDigits', 'final_digits']),
    ),
    vehicleType: readServerText(rec, ['vehicleType']),
    branchId: readServerText(rec, ['branchId', 'branch_id']),
    branchName: readServerText(rec, ['branchName', 'branch']),
    userName: readServerText(rec, ['userName', 'collectedBy']),
    fiscalYear: readServerText(rec, ['fiscalYear']),
    paymentMethod: readServerText(rec, ['paymentMethod']),
    note: readServerText(rec, ['note', 'remarks']),
    feeHeadId: readServerText(rec, ['feeHeadId']),
    feeTitle: readServerText(rec, ['feeTitle', 'feeHeads']),
    billingEntity: readServerText(rec, ['billingEntity']),
    amount: readServerNumber(rec, ['amount'], totalAmount),
    membershipIncome: readServerNumber(rec, ['membershipIncome']),
    otherIncome: readServerNumber(rec, ['otherIncome']),
    receiptTotal: totalAmount,
    status,
  };
}

function hasServerCustomerPhoneField(rows: readonly unknown[] | undefined): boolean {
  if (!rows || rows.length === 0) return false;
  return rows.some((entry) => {
    const rec = asRecord(entry);
    return Boolean(rec && ('customer_phone' in rec || 'customerPhone' in rec));
  });
}

function matchIncomeReportRow(row: IncomeReportRow, query: string) {
  return matchReportRow([
    row.receiptNumber,
    row.vehicleNumber,
    row.finalDigits,
    row.vehicleType,
    row.customerName,
    row.operatorName,
    row.customerPhone,
    row.note,
    row.paymentMethod,
    row.branchName,
    row.feeTitle,
    row.paymentDate,
    formatReportDate(row.paymentDate),
    row.periodStart,
    formatReportDate(row.periodStart),
    row.periodEnd,
    formatReportDate(row.periodEnd),
    row.membershipIncome,
    formatCurrency(row.membershipIncome),
    row.otherIncome,
    formatCurrency(row.otherIncome),
    row.receiptTotal,
    formatCurrency(row.receiptTotal),
  ], query);
}

function matchesSelectedBranch(row: IncomeReportRow, branch: string): boolean {
  if (!branch || branch === 'all') return true;
  const target = branch.trim().toLocaleLowerCase();
  return [row.branchId, row.branchName]
    .some((value) => String(value ?? '').trim().toLocaleLowerCase() === target);
}

function hydrateIncomeRowsCustomerPhone(
  incomeRows: readonly IncomeReportRow[],
  phoneBills: readonly {
    id: string;
    receiptNumber: string;
    vehicleNumber: string;
    customerPhone?: string;
    bill: { content: { vehicle: { smsPhone?: string; phone?: string } } };
  }[] | undefined,
): IncomeReportRow[] {
  if (!phoneBills || phoneBills.length === 0) return [...incomeRows];
  const phoneByReceiptId = new Map<string, string>();
  const phoneByReceiptNumber = new Map<string, string>();
  const phoneByVehicleNumber = new Map<string, string>();
  for (const billRow of phoneBills) {
    const phone = billRow.customerPhone
      || billRow.bill.content.vehicle.smsPhone
      || billRow.bill.content.vehicle.phone
      || '';
    if (!phone) continue;
    if (billRow.id && !phoneByReceiptId.has(billRow.id)) phoneByReceiptId.set(billRow.id, phone);
    if (billRow.receiptNumber && !phoneByReceiptNumber.has(billRow.receiptNumber)) {
      phoneByReceiptNumber.set(billRow.receiptNumber, phone);
    }
    if (billRow.vehicleNumber && !phoneByVehicleNumber.has(billRow.vehicleNumber)) {
      phoneByVehicleNumber.set(billRow.vehicleNumber, phone);
    }
  }
  return incomeRows.map((row) => {
    if (row.customerPhone) return row;
    const hydratedPhone = phoneByReceiptId.get(row.receiptId)
      ?? phoneByReceiptNumber.get(row.receiptNumber)
      ?? phoneByVehicleNumber.get(row.vehicleNumber)
      ?? '';
    return hydratedPhone ? { ...row, customerPhone: hydratedPhone } : row;
  });
}

export function IncomeReportPage() {
  const { user: authUser } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const branchesQuery = useBranches({ requireCompleteDetails: false });
  const { showBranchFilter, showUserFilter } = useFilterVisibility();
  const canReadReceipts = useCan('BillResource', 'READ');
  const canReadBillingRules = useCan('BillingRuleResource', 'READ');
  const branchScope = useReportBranchScope();
  const { filters, updateFilter, clearFilters, isFiltered } = useIncomeReportFilters();
  const canShowUserFilter = !branchScope.isAssignedBranchUser && showUserFilter;
  const branchBehavior = useMemo(
    () => resolveIncomeReportBranchBehavior({
      branchScope,
      canShowCrossBranchFilter: showBranchFilter,
      selectedBranchFilter: filters.branch,
    }),
    [branchScope, filters.branch, showBranchFilter],
  );
  const reportFilters = useMemo(() => ({
    ...filters,
    branch: branchBehavior.effectiveFilterBranch,
    user: canShowUserFilter ? filters.user : 'all',
  }), [branchBehavior.effectiveFilterBranch, canShowUserFilter, filters]);
  const header = useReportHeaderDetails(
    'दैनिक आम्दानी',
    filters.dateFrom,
    filters.dateTo,
    branchBehavior.headerBranch,
  );
  const { visibleColumns, applyColumns } = useIncomeReportColumns();
  const { toast } = useToast();
  const { state: queryState, setQueryValues } = useUrlQueryState({
    page: '1',
    pageSize: String(DEFAULT_PAGE_SIZE),
  });
  const page = Math.max(1, Number.parseInt(queryState.page, 10) || 1);
  const setPage = (nextPage: number) => setQueryValues({ page: String(Math.max(1, nextPage)) });
  const pageSize = Math.max(1, Number.parseInt(queryState.pageSize, 10) || DEFAULT_PAGE_SIZE);
  const setPageSize = (nextSize: number) => setQueryValues({ pageSize: String(Math.max(1, nextSize)), page: '1' });
  const [includeHeaderDetails, setIncludeHeaderDetails] = useState(true);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [tableSearch, setTableSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const hasDateFilter = Boolean(filters.dateFrom || filters.dateTo);
  const [sortState, setSortState] = useState<IncomeReportSortState<IncomeReportSortKey>>({
    column: 'paymentDate',
    direction: hasDateFilter ? 'asc' : 'desc',
    manualOverride: false,
  });
  const sortColumn = sortState.column;
  const effectiveSortBy = sortState.manualOverride ? sortColumn : filters.dateBasis;
  const sortDirection: SortDirection = sortState.direction;
  const prevHasDateFilterRef = useRef(hasDateFilter);
  const validDateRange = hasValidIncomeReportDateRange(filters);

  useEffect(() => {
    const prevHasDateFilter = prevHasDateFilterRef.current;
    if (prevHasDateFilter === hasDateFilter) return;
    prevHasDateFilterRef.current = hasDateFilter;
    setSortState((prev) => resolveIncomeReportSortOnDateFilterChange(
      prev,
      prevHasDateFilter,
      hasDateFilter,
      'paymentDate',
    ));
  }, [hasDateFilter]);

  useEffect(() => {
    const trimmed = toEnglishDigits(tableSearch.trim());
    const timerId = window.setTimeout(() => setDebouncedSearch(trimmed), 250);
    return () => window.clearTimeout(timerId);
  }, [tableSearch]);

  const serverQueryParams: ServerReportQueryParams = useMemo(() => ({
    page,
    pageSize,
    fiscalYear: filters.fiscalYear !== 'all' ? filters.fiscalYear : undefined,
    branch: branchBehavior.apiBranch,
    user: canShowUserFilter && filters.user !== 'all' ? filters.user : undefined,
    billType: filters.billType !== 'all' ? filters.billType : undefined,
    feeHead: filters.feeHead !== 'all' ? filters.feeHead : undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    dateBasis: filters.dateBasis,
    search: debouncedSearch || undefined,
    sortBy: effectiveSortBy,
    sortDir: sortDirection ?? 'asc',
  }), [branchBehavior.apiBranch, canShowUserFilter, debouncedSearch, effectiveSortBy, filters, page, pageSize, sortDirection]);

  const filterOptionsQuery = useReportFilterOptions(
    isProjectedApiEnabled,
    undefined,
    undefined,
    branchBehavior.apiBranch,
  );
  const serverQuery = useServerIncomeReport(
    serverQueryParams,
    isProjectedApiEnabled && validDateRange && branchScope.status === 'ready',
  );

  const normalizedServerIncomeRows = useMemo(
    () => (serverQuery.data?.rows ?? [])
      .map((entry, idx) => normalizeServerIncomeRow(entry, idx))
      .filter((entry): entry is IncomeReportRow => entry !== null),
    [serverQuery.data?.rows],
  );
  const serverIncomeRows = useMemo(
    () => normalizedServerIncomeRows
      .filter((entry) => branchScope.matchesBranch(entry.branchId, entry.branchName))
      .filter((entry) => branchScope.isAssignedBranchUser || matchesSelectedBranch(entry, filters.branch)),
    [branchScope, filters.branch, normalizedServerIncomeRows],
  );
  const hasScopedOutServerRows = branchScope.isAssignedBranchUser
    && normalizedServerIncomeRows.length > serverIncomeRows.length;
  const canUseServerRows = Boolean(
    isProjectedApiEnabled
    && branchScope.status === 'ready'
    && serverQuery.data
    && !serverQuery.isError
    && (serverQuery.data.rows.length === 0 || serverIncomeRows.length > 0),
  );
  const hasServerPhoneField = hasServerCustomerPhoneField(serverQuery.data?.rows);
  const needsPhoneHydration = canReadReceipts
    && canUseServerRows
    && !hasServerPhoneField
    && serverIncomeRows.some((row) => !row.customerPhone);
  const billsPhoneQuery = useBillsList({
    page: 1,
    pageSize: 500,
    fiscalYear: serverQueryParams.fiscalYear,
    branch: serverQueryParams.branch,
    dateFrom: serverQueryParams.dateFrom,
    dateTo: serverQueryParams.dateTo,
    includeFilterOptions: false,
  }, needsPhoneHydration);
  const allTotalsQueryParams: ServerReportQueryParams = useMemo(() => ({
    ...serverQueryParams,
    page: 1,
    pageSize: 200,
  }), [serverQueryParams]);
  const needsAllPagesTotals = Boolean(
    canUseServerRows
    && serverQuery.data
    && (serverQuery.data.total > serverQuery.data.rows.length || hasScopedOutServerRows),
  );
  const allServerTotalsQuery = useQuery({
    queryKey: [...reportsKeys.income(allTotalsQueryParams), 'all-totals'],
    queryFn: ({ signal }) => fetchAllServerReportRows(fetchServerIncomeReport, allTotalsQueryParams, signal),
    enabled: needsAllPagesTotals,
  });
  const shouldRunLegacy = !bootstrapLoading && (
    !isProjectedApiEnabled
    || (!serverQuery.isLoading && (!serverQuery.data || serverQuery.isError || !canUseServerRows))
  );
  const usersQuery = useUsers({ enabled: shouldRunLegacy });
  const billingRules = useBillingRules({ enabled: shouldRunLegacy && canReadBillingRules });
  const activeBillingTitle = useMemo(() => {
    if (filters.feeHead === 'all') return undefined;
    const serverOpt = filterOptionsQuery.data?.feeHeadOptions?.find((opt) => opt.value === filters.feeHead);
    if (serverOpt?.label) return serverOpt.label;
    const ruleHead = billingRules.config.feeHeads.find((head) => head.id === filters.feeHead);
    return ruleHead?.name || filters.feeHead;
  }, [billingRules.config.feeHeads, filterOptionsQuery.data?.feeHeadOptions, filters.feeHead]);
  const applyAmdaniRemark = useMemo(
    () => (row: IncomeReportRow): IncomeReportRow => ({
      ...row,
      note: resolveAmdaniRemarks({
        note: row.note,
        branchName: row.branchName,
        billingTitle: activeBillingTitle,
        fallback: '',
      }),
    }),
    [activeBillingTitle],
  );
  const hydratedServerIncomeRows = useMemo(
    () => hydrateIncomeRowsCustomerPhone(serverIncomeRows, billsPhoneQuery.data?.rows).map(applyAmdaniRemark),
    [applyAmdaniRemark, billsPhoneQuery.data?.rows, serverIncomeRows],
  );

  const {
    rows,
    receipts,
    isLoading: legacyLoading,
    isFetching: legacyFetching,
    error: legacyError,
    reload: legacyReload,
  } = useIncomeReport({ enabled: shouldRunLegacy && canReadReceipts && branchScope.status === 'ready' });

  const scopedReceipts = useMemo(
    () => receipts.filter((receipt) => branchScope.matchesReceipt(receipt)),
    [branchScope, receipts],
  );
  const scopedReceiptIds = useMemo(
    () => new Set(scopedReceipts.map((receipt) => receipt.id)),
    [scopedReceipts],
  );
  const scopedLegacyRows = useMemo(
    () => (branchScope.isAssignedBranchUser
      ? rows.filter((row) => scopedReceiptIds.has(row.receiptId))
      : rows),
    [branchScope.isAssignedBranchUser, rows, scopedReceiptIds],
  );
  const filteredRows = useMemo(
    () => (shouldRunLegacy
      ? filterIncomeReportRows(scopedLegacyRows, reportFilters, usersQuery.records)
      : []),
    [reportFilters, scopedLegacyRows, shouldRunLegacy, usersQuery.records],
  );
  const receiptRows = useMemo(() => {
    const uniqueByReceipt = new Map<string, IncomeReportRow>();
    for (const row of filteredRows) {
      if (!uniqueByReceipt.has(row.receiptId)) {
        uniqueByReceipt.set(row.receiptId, applyAmdaniRemark(row));
      }
    }
    return Array.from(uniqueByReceipt.values());
  }, [applyAmdaniRemark, filteredRows]);
  const exportHeader = header.details;
  const sortedRows = useMemo(() => {
    if (canUseServerRows) return hydratedServerIncomeRows;
    return sortIncomeReportRows(receiptRows, effectiveSortBy, sortDirection);
  }, [canUseServerRows, effectiveSortBy, hydratedServerIncomeRows, receiptRows, sortDirection]);

  const { searchedRows, exactMatchRowIds } = useMemo(() => {
    if (!tableSearch.trim()) {
      return { searchedRows: sortedRows, exactMatchRowIds: new Set<string>() };
    }
    const nextRows: IncomeReportRow[] = [];
    const nextExactIds = new Set<string>();
    for (const row of sortedRows) {
      const result = matchIncomeReportRow(row, tableSearch);
      if (!result.matched) continue;
      nextRows.push(row);
      if (result.isExactMatch) {
        nextExactIds.add(row.receiptId);
      }
    }
    return { searchedRows: nextRows, exactMatchRowIds: nextExactIds };
  }, [sortedRows, tableSearch]);

  const totalRowsCount = canUseServerRows && serverQuery.data
    ? (hasScopedOutServerRows || (tableSearch.trim() && searchedRows.length < sortedRows.length)
      ? searchedRows.length
      : serverQuery.data.total)
    : searchedRows.length;
  const pageCount = Math.max(1, Math.ceil(totalRowsCount / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const slice = canUseServerRows
      ? searchedRows
      : searchedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    return slice.map((row, index) => ({ ...row, displayNumber: (currentPage - 1) * pageSize + index + 1 }));
  }, [canUseServerRows, searchedRows, currentPage, pageSize]);

  const resolvedSummaryTotals = useMemo<IncomeReportSummaryTotals>(() => {
    if (!canUseServerRows) {
      return summarizeIncomeReportRows(searchedRows);
    }
    if (allServerTotalsQuery.data) {
      const normalizedAll = allServerTotalsQuery.data
        .map((entry, idx) => normalizeServerIncomeRow(entry, idx))
        .filter((entry): entry is IncomeReportRow => entry !== null)
        .filter((entry) => branchScope.matchesBranch(entry.branchId, entry.branchName))
        .filter((entry) => branchScope.isAssignedBranchUser || matchesSelectedBranch(entry, filters.branch));
      const matchedAll = !tableSearch.trim()
        ? normalizedAll
        : normalizedAll.filter((row) => matchIncomeReportRow(row, tableSearch).matched);
      return summarizeIncomeReportRows(matchedAll);
    }
    if (serverQuery.data && serverQuery.data.total <= serverQuery.data.rows.length) {
      return summarizeIncomeReportRows(searchedRows);
    }
    const pageTotals = summarizeIncomeReportRows(searchedRows);
    const serverSummary = serverQuery.data?.summary;
    if (!serverSummary || tableSearch.trim()) {
      return pageTotals;
    }
    const serverTotalIncome = readServerNumber(serverSummary, ['totalIncome', 'total_income', 'receiptTotal', 'total'], Number.NaN);
    const serverMembership = readServerNumber(serverSummary, ['membershipIncome', 'membership_income', 'totalMembership'], Number.NaN);
    const serverOther = readServerNumber(serverSummary, ['otherIncome', 'other_income', 'totalOther'], Number.NaN);
    return {
      membershipIncome: Number.isFinite(serverMembership) ? serverMembership : pageTotals.membershipIncome,
      otherIncome: Number.isFinite(serverOther) ? serverOther : pageTotals.otherIncome,
      receiptTotal: Number.isFinite(serverTotalIncome) ? serverTotalIncome : pageTotals.receiptTotal,
    };
  }, [
    allServerTotalsQuery.data,
    branchScope,
    canUseServerRows,
    filters.branch,
    searchedRows,
    serverQuery.data,
    tableSearch,
  ]);

  const bootstrapCurrentFiscalYear = bootstrap?.fiscalYears?.currentFiscalYear;
  const bootstrapSelectableFiscalYears = bootstrap?.fiscalYears?.selectableYears;

  const { fiscalYears, branches, users, feeHeads } = useMemo(() => {
    const resolvedBranches = branchScope.isAssignedBranchUser
      ? (branchScope.branchName ? [branchScope.branchName] : [])
      : buildReportBranchOptions({
          receipts: scopedReceipts,
          systemBranches: branchesQuery.records,
          serverBranches: filterOptionsQuery.data?.branches,
          authUser,
          systemUsers: usersQuery.records,
          includeAllBranches: branchBehavior.includeAllBranches,
        });

    if (canUseServerRows && filterOptionsQuery.data) {
      const mergedFiscalYears = Array.from(new Set([
        ...filterOptionsQuery.data.fiscalYears,
        ...(bootstrapCurrentFiscalYear ? [bootstrapCurrentFiscalYear] : []),
        ...(bootstrapSelectableFiscalYears ?? []),
        ...billingRules.config.fiscalYears.map((y) => y.name || y.code || y.id),
      ].filter(Boolean))).sort((left, right) => left.localeCompare(right, 'ne'));
      return {
        fiscalYears: mergedFiscalYears.length > 0
          ? mergedFiscalYears
          : buildReportFiscalYearOptions({
              bootstrapFiscalYears: [
                bootstrapCurrentFiscalYear ?? '',
                ...(bootstrapSelectableFiscalYears ?? []),
              ],
              fiscalYears: billingRules.config.fiscalYears,
              receipts: scopedReceipts,
            }),
        branches: resolvedBranches,
        users: buildReportUserOptions({
          receipts: scopedReceipts,
          systemUsers: usersQuery.records,
          serverUsers: filterOptionsQuery.data.users,
          systemBranches: branchesQuery.records,
          selectedBranch: reportFilters.branch,
        }),
        feeHeads: filterOptionsQuery.data.feeHeads.length > 0
          ? filterOptionsQuery.data.feeHeads.map((name) => ({ value: name, label: name }))
          : buildReportFeeHeadOptions({
              billingRuleFeeHeads: billingRules.config.feeHeads,
              fiscalYears: billingRules.config.fiscalYears,
              receipts: scopedReceipts,
              selectedFiscalYear: filters.fiscalYear,
            }),
      };
    }
    return {
      fiscalYears: buildReportFiscalYearOptions({
        bootstrapFiscalYears: [
          bootstrapCurrentFiscalYear ?? '',
          ...(bootstrapSelectableFiscalYears ?? []),
        ],
        fiscalYears: billingRules.config.fiscalYears,
        receipts: scopedReceipts,
      }),
      branches: resolvedBranches,
      users: buildReportUserOptions({
        receipts: scopedReceipts,
        systemUsers: usersQuery.records,
        systemBranches: branchesQuery.records,
        selectedBranch: reportFilters.branch,
      }),
      feeHeads: buildReportFeeHeadOptions({
        billingRuleFeeHeads: billingRules.config.feeHeads,
        fiscalYears: billingRules.config.fiscalYears,
        receipts: scopedReceipts,
        selectedFiscalYear: filters.fiscalYear,
      }),
    };
  }, [
    authUser,
    billingRules.config.feeHeads,
    billingRules.config.fiscalYears,
    bootstrapCurrentFiscalYear,
    bootstrapSelectableFiscalYears,
    branchBehavior.includeAllBranches,
    branchScope.branchName,
    branchScope.isAssignedBranchUser,
    branchesQuery.records,
    canUseServerRows,
    filterOptionsQuery.data,
    filters.fiscalYear,
    reportFilters.branch,
    scopedReceipts,
    usersQuery.records,
  ]);

  const updateReportFilter = (key: keyof IncomeReportFilterValues, value: string) => {
    updateFilter(key, value);
    setPage(1);
  };

  const isLoading = branchScope.isLoading
    || (canUseServerRows ? serverQuery.isLoading : ((isProjectedApiEnabled && serverQuery.isLoading) || legacyLoading));
  const error = branchScope.message ?? (canUseServerRows
    ? (serverQuery.error instanceof Error ? serverQuery.error.message : null)
    : legacyError);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const reload = async () => {
    if (canUseServerRows) {
      await Promise.allSettled([
        serverQuery.refetch(),
        filterOptionsQuery.refetch(),
        needsAllPagesTotals ? allServerTotalsQuery.refetch() : Promise.resolve(),
      ]);
      return;
    }
    await legacyReload();
  };
  const isRefreshing = isManualRefreshing || (canUseServerRows ? (serverQuery.isFetching || allServerTotalsQuery.isFetching) : legacyFetching);
  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      await reload();
    } finally {
      setIsManualRefreshing(false);
    }
  };
  const isTableLoading = canUseServerRows
    ? (serverQuery.isLoading && !serverQuery.data)
    : (branchScope.isLoading || (isLoading && filteredRows.length === 0));
  const createExportContext = async () => {
    let exportRows: ReturnType<typeof buildAmdaniExportRows>;
    if (canUseServerRows) {
      const rawAllRows = allServerTotalsQuery.data
        ?? await fetchAllServerReportRows(fetchServerIncomeReport, allTotalsQueryParams);
      const normalizedAllRows = rawAllRows
        .map((entry, index) => normalizeServerIncomeRow(entry, index))
        .filter((entry): entry is IncomeReportRow => entry !== null)
        .filter((entry) => branchScope.matchesBranch(entry.branchId, entry.branchName))
        .filter((entry) => branchScope.isAssignedBranchUser || matchesSelectedBranch(entry, filters.branch))
        .filter((row) => !tableSearch.trim() || matchIncomeReportRow(row, tableSearch).matched);

      let phoneBills = billsPhoneQuery.data?.rows;
      const exportHasServerPhone = hasServerCustomerPhoneField(rawAllRows) || hasServerPhoneField;
      const missingPhones = !exportHasServerPhone && normalizedAllRows.some((row) => !row.customerPhone);
      if (canReadReceipts && missingPhones && (!phoneBills || (billsPhoneQuery.data?.total ?? 0) > phoneBills.length)) {
        try {
          phoneBills = await fetchAllBillsList({
            fiscalYear: serverQueryParams.fiscalYear,
            branch: serverQueryParams.branch,
            dateFrom: serverQueryParams.dateFrom,
            dateTo: serverQueryParams.dateTo,
          });
        } catch {
          // Keep partial billsPhoneQuery rows if full bills fetch fails.
        }
      }
      const hydrated = hydrateIncomeRowsCustomerPhone(normalizedAllRows, phoneBills).map(applyAmdaniRemark);
      const sortedExportRows = sortIncomeReportRows(
        hydrated,
        effectiveSortBy,
        sortDirection ?? (filters.dateFrom || filters.dateTo ? 'asc' : null),
      );
      exportRows = buildAmdaniExportRowsFromIncomeRows(sortedExportRows, {
        billingTitle: activeBillingTitle,
      });
    } else {
      exportRows = buildAmdaniExportRows(
        scopedReceipts,
        searchedRows.map((row) => row.receiptId),
        { billingTitle: activeBillingTitle },
      );
    }
    return {
      rows: exportRows,
      template: createAmdaniReportTemplate({
        header: exportHeader,
        filename: getIncomeReportExportLabel(filters),
        includeHeader: includeHeaderDetails,
      }),
    };
  };

  const exportExcel = async () => {
    try {
      const { template, rows } = await createExportContext();
      exportReportExcel(template, rows);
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
      const { template, rows } = await createExportContext();
      await exportReportPdf(template, rows);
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

  return (
    <section className="space-y-2.5 pb-6">
      <ReportPageShell
        badgeLabel="आम्दानी प्रतिवेदन"
        title="आम्दानी रिपोर्ट"
        description="छानिएको अवधिको रसिद-आधारित आम्दानी तथा सङ्कलन विवरण हेर्नुहोस्।"
        details={header.details}
        detailsError={header.error}
        includeHeaderDetails={includeHeaderDetails}
        onIncludeHeaderDetailsChange={setIncludeHeaderDetails}
      />

      {error ? (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />आम्दानी विवरण लोड गर्न सकिएन: {error}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void reload()} className="gap-2"><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />पुनः प्रयास</Button>
        </div>
      ) : null}

      <IncomeReportFilters
        filters={reportFilters}
        fiscalYears={fiscalYears}
        branches={branches}
        users={users}
        feeHeads={feeHeads}
        isFiltered={isFiltered}
        showBranchFilter={branchBehavior.showBranchFilter}
        showUserFilter={canShowUserFilter}
        onUpdate={updateReportFilter}
        onClear={() => {
          clearFilters();
          setTableSearch('');
          setPage(1);
          setSortState({ column: 'paymentDate', direction: 'desc', manualOverride: false });
        }}
        actions={(
          <ReportExportActions
            onRefresh={() => void handleRefresh()}
            isRefreshing={isRefreshing}
            onExportCsv={() => void exportExcel()}
            onExportPdf={() => void exportPdf()}
            exportDisabled={isTableLoading || Boolean(error) || searchedRows.length === 0}
            isExportingPdf={isExportingPdf}
          />
        )}
      />

      {!validDateRange ? (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          मिति दायरा मान्य छैन। सुरु मिति अन्तिम मितिभन्दा पछाडि हुन मिल्दैन।
        </div>
      ) : null}

      <section className="rounded-xl border border-border/80 bg-card p-3 shadow-sm sm:p-3.5" aria-label="आम्दानी विवरण तालिका">
        <div className="mb-2 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold leading-snug">आम्दानी विवरण तालिका</h2>
            <p className="text-[11px] leading-snug text-muted-foreground">शुल्क विवरणमा item रकम र त्यसको रसिद जम्मा छुट्टाछुट्टै देखाइएको छ।</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
            <ReportSearchBar
              id="income-report-search"
              value={tableSearch}
              onChange={(value) => {
                setTableSearch(value);
                setPage(1);
              }}
              placeholder="रसिद नं., गाडी नं., धनीको नाम, फोन, मिति वा रकम खोज्नुहोस्..."
              totalCount={totalRowsCount}
              exactMatchCount={exactMatchRowIds.size}
              isLoading={isTableLoading || Boolean(error)}
              countLabel="कुल रेकर्ड"
            />
            <IncomeReportColumnMenu
              visibleColumns={visibleColumns}
              onApply={applyColumns}
              triggerClassName="h-8 gap-1.5 px-2.5 text-xs"
            />
          </div>
        </div>
        <IncomeReportTable
          rows={pageRows}
          allRows={searchedRows}
          summaryTotals={resolvedSummaryTotals}
          visibleColumns={visibleColumns}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSort={(column, direction) => {
            setSortState({ column, direction, manualOverride: true });
          }}
          isLoading={isTableLoading}
          searchQuery={tableSearch}
          exactMatchRowIds={exactMatchRowIds}
        />
        <DataTablePagination
          page={currentPage}
          pageSize={pageSize}
          total={totalRowsCount}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          labels={{ ariaLabel: 'आम्दानी रिपोर्ट पृष्ठहरू' }}
          className="mt-2.5"
        />
      </section>
    </section>
  );
}
