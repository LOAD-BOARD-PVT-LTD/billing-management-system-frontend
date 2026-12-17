'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Download, FileDown, RefreshCw } from 'lucide-react';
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
import { ReportHeader } from '@/features/reports/components/ReportHeader';
import { ReportSearchBar } from '@/features/reports/components/ReportSearchBar';
import { IncomeReportTable, type IncomeReportSortKey } from '@/features/reports/components/IncomeReportTable';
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
} from '@/features/reports/templates/amdani-report.template';
import { filterIncomeReportRows, getIncomeReportExportLabel, hasValidIncomeReportDateRange } from '@/features/reports/utils/income-report-filters';
import {
  buildReportBranchOptions,
  buildReportFeeHeadOptions,
  buildReportFiscalYearOptions,
  buildReportUserOptions,
} from '@/features/reports/utils/report-filter-options';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { useBillsList } from '@/features/receipts/hooks/use-bills-list';
import { asRecord } from '@/lib/api/resource-utils';
import { resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { formatReportDate } from '@/features/reports/utils/report-format';
import { matchReportRow } from '@/features/reports/utils/report-search';
import { exportReportExcel, exportReportPdf } from '@/shared/report-export';
import type { IncomeReportFilters as IncomeReportFilterValues, IncomeReportRow } from '@/features/reports/types/income-report';
import type { SortDirection } from '@/components/data-tables/DataTableColumnHeader';
import { formatCurrency, toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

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

function sortValue(row: IncomeReportRow, column: IncomeReportSortKey): string | number {
  const value = row[column];
  return typeof value === 'number' ? value : String(value ?? '');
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
  const { isProjectedApiEnabled } = useBootstrapContext();
  const branchesQuery = useBranches();
  const usersQuery = useUsers();
  const { showBranchFilter } = useFilterVisibility();
  const canReadReceipts = useCan('BillResource', 'READ');
  const branchScope = useReportBranchScope();
  const billingRules = useBillingRules();
  const { filters, updateFilter, clearFilters, isFiltered } = useIncomeReportFilters();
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
    user: 'all',
  }), [branchBehavior.effectiveFilterBranch, filters]);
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
  const [sortColumn, setSortColumn] = useState<IncomeReportSortKey>('paymentDate');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const validDateRange = hasValidIncomeReportDateRange(filters);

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
    billType: filters.billType !== 'all' ? filters.billType : undefined,
    feeHead: filters.feeHead !== 'all' ? filters.feeHead : undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    dateBasis: filters.dateBasis,
    search: debouncedSearch || undefined,
  }), [branchBehavior.apiBranch, debouncedSearch, filters, page, pageSize]);

  const filterOptionsQuery = useReportFilterOptions(isProjectedApiEnabled);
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
  const needsPhoneHydration = canReadReceipts
    && canUseServerRows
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
  const hydratedServerIncomeRows = useMemo(
    () => hydrateIncomeRowsCustomerPhone(serverIncomeRows, billsPhoneQuery.data?.rows),
    [billsPhoneQuery.data?.rows, serverIncomeRows],
  );
  const shouldRunLegacy = !isProjectedApiEnabled
    || (!serverQuery.isLoading && (!serverQuery.data || serverQuery.isError || !canUseServerRows));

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
        uniqueByReceipt.set(row.receiptId, row);
      }
    }
    return Array.from(uniqueByReceipt.values());
  }, [filteredRows]);
  const exportHeader = header.details;
  const sortedRows = useMemo(() => {
    if (canUseServerRows) return hydratedServerIncomeRows;
    if (!sortDirection) return receiptRows;
    const direction = sortDirection === 'asc' ? 1 : -1;
    return [...receiptRows].sort((first, second) => {
      const left = sortValue(first, sortColumn);
      const right = sortValue(second, sortColumn);
      return (typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right), 'ne')) * direction;
    });
  }, [canUseServerRows, hydratedServerIncomeRows, receiptRows, sortColumn, sortDirection]);

  const { searchedRows, exactMatchRowIds } = useMemo(() => {
    if (!tableSearch.trim()) {
      return { searchedRows: sortedRows, exactMatchRowIds: new Set<string>() };
    }
    const nextRows: IncomeReportRow[] = [];
    const nextExactIds = new Set<string>();
    for (const row of sortedRows) {
      const result = matchReportRow([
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
      ], tableSearch);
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

  const { fiscalYears, branches, users, feeHeads } = useMemo(() => {
    const resolvedBranches = branchScope.isAssignedBranchUser
      ? (branchScope.branchName ? [branchScope.branchName] : [])
      : (canUseServerRows && filterOptionsQuery.data && filterOptionsQuery.data.branches.length > 0
          ? filterOptionsQuery.data.branches
          : buildReportBranchOptions({
              receipts: scopedReceipts,
              systemBranches: branchesQuery.records,
              authUser,
              systemUsers: usersQuery.records,
              includeAllBranches: branchBehavior.includeAllBranches,
            }));

    if (canUseServerRows && filterOptionsQuery.data) {
      return {
        fiscalYears: filterOptionsQuery.data.fiscalYears.length > 0
          ? filterOptionsQuery.data.fiscalYears
          : buildReportFiscalYearOptions({ fiscalYears: billingRules.config.fiscalYears, receipts: scopedReceipts }),
        branches: resolvedBranches,
        users: buildReportUserOptions({
          receipts: scopedReceipts,
          systemUsers: usersQuery.records,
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
  const reload = canUseServerRows ? () => serverQuery.refetch() : legacyReload;
  const isRefreshing = isManualRefreshing || (canUseServerRows ? serverQuery.isFetching : legacyFetching);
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
    const exportRows = canUseServerRows
      ? buildAmdaniExportRowsFromIncomeRows(
          hydrateIncomeRowsCustomerPhone(
            (await fetchAllServerReportRows(fetchServerIncomeReport, serverQueryParams))
              .map((entry, index) => normalizeServerIncomeRow(entry, index))
              .filter((entry): entry is IncomeReportRow => entry !== null)
              .filter((entry) => branchScope.matchesBranch(entry.branchId, entry.branchName))
              .filter((entry) => branchScope.isAssignedBranchUser || matchesSelectedBranch(entry, filters.branch)),
            billsPhoneQuery.data?.rows,
          ),
        )
      : buildAmdaniExportRows(scopedReceipts, sortedRows.map((row) => row.receiptId));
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
    <section className="space-y-4 pb-8">
      <header className="rounded-xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-slate-50 p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-800">आम्दानी प्रतिवेदन</span>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">आम्दानी रिपोर्ट</h1>
            <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">छानिएको अवधिको रसिद-आधारित आम्दानी तथा सङ्कलन विवरण हेर्नुहोस्।</p>
          </div>
          <ReportHeader
            details={header.details}
            includeInExport={includeHeaderDetails}
            onIncludeInExportChange={setIncludeHeaderDetails}
            detailsError={header.error}
          />
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-sky-100 pt-3">
          <Button type="button" variant="outline" size="sm" className="h-9 gap-2 bg-white" onClick={() => void handleRefresh()} disabled={isRefreshing}>
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />ताजा गर्नुहोस्
          </Button>
          <IncomeReportColumnMenu visibleColumns={visibleColumns} onApply={applyColumns} />
          <Button type="button" variant="outline" size="sm" className="h-9 gap-2 bg-white" onClick={() => void exportExcel()} disabled={isTableLoading || Boolean(error) || sortedRows.length === 0}>
            <Download className="h-4 w-4" aria-hidden="true" />Excel मा निर्यात
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-9 gap-2 bg-white" onClick={() => void exportPdf()} disabled={isTableLoading || Boolean(error) || sortedRows.length === 0 || isExportingPdf} loading={isExportingPdf}>
            <FileDown className="h-4 w-4" aria-hidden="true" />PDF मा निर्यात
          </Button>
        </div>
      </header>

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
        showUserFilter={false}
        onUpdate={updateReportFilter}
        onClear={() => { clearFilters(); setTableSearch(''); setPage(1); }}
      />

      {!validDateRange ? (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          मिति दायरा मान्य छैन। सुरु मिति अन्तिम मितिभन्दा पछाडि हुन मिल्दैन।
        </div>
      ) : null}

      <section className="rounded-xl border border-border/80 bg-card p-4 shadow-sm sm:p-5" aria-label="आम्दानी विवरण तालिका">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">आम्दानी विवरण तालिका</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">शुल्क विवरणमा item रकम र त्यसको रसिद जम्मा छुट्टाछुट्टै देखाइएको छ।</p>
          </div>
          <span className="text-xs text-muted-foreground" aria-live="polite">कुल रेकर्ड: {isTableLoading || error ? '—' : toNepaliDigits(totalRowsCount)}</span>
        </div>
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
          className="mb-3"
        />
        <IncomeReportTable
          rows={pageRows}
          allRows={searchedRows}
          visibleColumns={visibleColumns}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSort={(column, direction) => { setSortColumn(column); setSortDirection(direction); }}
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
          className="mt-4"
        />
      </section>
    </section>
  );
}
