'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { DataTableColumnHeader } from '@/components/data-tables/DataTableColumnHeader';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { IncomeReportFilters } from '@/features/reports/components/IncomeReportFilters';
import { FeeHeadWiseReportColumnMenu } from '@/features/reports/components/FeeHeadWiseReportColumnMenu';
import { ReportExportActions } from '@/features/reports/components/ReportExportActions';
import { ReportPageShell } from '@/features/reports/components/ReportPageShell';
import { ReportSearchBar } from '@/features/reports/components/ReportSearchBar';
import { ReportHighlightText } from '@/features/reports/components/ReportSearchHighlight';
import { matchReportRow } from '@/features/reports/utils/report-search';
import { useFeeHeadWiseReportColumns } from '@/features/reports/hooks/use-fee-head-report-columns';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useCan } from '@/features/permissions';
import { useFilterVisibility } from '@/features/permissions/hooks/useFilterVisibility';
import { useIncomeReportFilters } from '@/features/reports/hooks/use-income-report-filters';
import { useReportHeaderDetails } from '@/features/reports/hooks/use-report-header-details';
import { useReportBranchScope } from '@/features/reports/hooks/useReportBranchScope';
import { useReportFilterOptions, useServerFeeHeadReport } from '@/features/reports/hooks/useServerReports';
import type { ServerReportQueryParams } from '@/features/reports/api/reports-v1.api';
import {
  extractServerConfiguredFeeHeads,
  normalizeServerFeeHeadRows,
} from '@/features/reports/utils/server-report-rows';
import { useBillingRules } from '@/features/billing-rules/hooks/useBillingRules';
import type { FeeHead, FiscalYear } from '@/features/billing-rules/model/types';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { mapIncomeReportRows } from '@/features/reports/services/income-report.service';
import {
  createFeeHeadWiseReportTemplate,
  formatFeeHeadWiseRemark,
  getFeeHeadWiseVatExcludedTotal,
  isFeeHeadWiseBillExcluded,
} from '@/features/reports/templates/report-templates';
import { exportReportExcel, exportReportPdf } from '@/shared/report-export';
import {
  filterIncomeReportRows,
  hasValidIncomeReportDateRange,
  resolveIncomeReportSortOnDateFilterChange,
} from '@/features/reports/utils/income-report-filters';
import {
  buildReportBranchOptions,
  buildReportFiscalYearOptions,
  buildReportUserOptions,
} from '@/features/reports/utils/report-filter-options';
import { formatReportAmount, formatReportDate, resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import {
  groupFeeHeadReportRowsByDate,
  sortFeeHeadReportRows,
  type FeeHeadReceiptSortDirection,
} from '@/features/reports/utils/fee-head-report-sort';
import { toNepaliDigits } from '@/utils/numbers';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

type FeeHeadReportRow = {
  receipt: ReceiptRecord;
  rowNumber: number;
  amounts: Record<string, number>;
};

const PAGE_SIZE_OPTIONS = [15, 25, 50, 100];

function resolveFiscalYear(
  fiscalYears: FiscalYear[],
  value: string,
): FiscalYear | undefined {
  if (!value || value === 'all') return undefined;
  return fiscalYears.find((year) => year.id === value || year.name === value || year.code === value);
}

function getFeeHeadNumber(index: number): string {
  return String(index + 1);
}

function formatReportCurrency(amount: number): string {
  return `रु ${formatReportAmount(amount)}`;
}

function getOperatorName(receipt: ReceiptRecord): string {
  const vehicle = receipt.resourceContent?.vehicle;
  if (!vehicle || typeof vehicle !== 'object' || Array.isArray(vehicle)) return '';
  const record = vehicle as Record<string, unknown>;
  for (const key of ['operatorName', 'driverName', 'operator', 'driver']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

const HARD_EXCLUDED_FEE_HEAD_STATUSES = new Set(['AMENDED', 'VOID']);

function isFeeHeadWiseHardExcluded(receipt: ReceiptRecord): boolean {
  const status = String(receipt.status ?? '').trim().toUpperCase();
  if (HARD_EXCLUDED_FEE_HEAD_STATUSES.has(status)) return true;
  const rawBillStatus = String((receipt.bill as { status?: unknown })?.status ?? '').trim().toUpperCase();
  if (rawBillStatus && HARD_EXCLUDED_FEE_HEAD_STATUSES.has(rawBillStatus)) return true;
  const contentStatus = String(
    (receipt.resourceContent as { status?: unknown } | undefined)?.status ?? '',
  ).trim().toUpperCase();
  return Boolean(contentStatus && HARD_EXCLUDED_FEE_HEAD_STATUSES.has(contentStatus));
}

function makeReportRows(receipts: ReceiptRecord[], feeHeads: FeeHead[]): FeeHeadReportRow[] {
  const feeHeadIds = new Set(feeHeads.map((feeHead) => feeHead.id));
  return receipts
    .filter((receipt) => !isFeeHeadWiseHardExcluded(receipt))
    .map((receipt, index) => {
      if (isFeeHeadWiseBillExcluded(receipt)) {
        return {
          receipt: receipt.totalAmount === 0 ? receipt : { ...receipt, totalAmount: 0 },
          rowNumber: index + 1,
          amounts: {},
        };
      }
      const amounts: Record<string, number> = {};
      receipt.bill.content.items.forEach((item) => {
        if (!feeHeadIds.has(item.feeHeadId)) return;
        amounts[item.feeHeadId] = (amounts[item.feeHeadId] ?? 0) + item.amount;
      });
      const vatExcludedTotal = getFeeHeadWiseVatExcludedTotal(receipt);
      return {
        receipt: vatExcludedTotal === receipt.totalAmount
          ? receipt
          : { ...receipt, totalAmount: vatExcludedTotal },
        rowNumber: index + 1,
        amounts,
      };
    });
}

function totalsForRows(rows: FeeHeadReportRow[], feeHeads: FeeHead[]) {
  const amounts: Record<string, number> = {};
  let total = 0;
  rows.forEach(({ receipt, amounts: rowAmounts }) => {
    if (isFeeHeadWiseBillExcluded(receipt)) return;
    feeHeads.forEach((feeHead) => {
      amounts[feeHead.id] = (amounts[feeHead.id] ?? 0) + (rowAmounts[feeHead.id] ?? 0);
    });
    total += getFeeHeadWiseVatExcludedTotal(receipt);
  });
  return { amounts, total };
}

function FeeHeadList({ feeHeads, allFeeHeads }: { feeHeads: FeeHead[]; allFeeHeads: FeeHead[] }) {
  if (feeHeads.length === 0) {
    return <p className="text-xs text-muted-foreground">यस वित्तीय वर्षका लागि शुल्क शीर्षक कन्फिगर गरिएको छैन।</p>;
  }

  return (
    <ol className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2 lg:grid-cols-3">
      {feeHeads.map((feeHead, index) => {
        const originalIndex = allFeeHeads.findIndex((configuredHead) => configuredHead.id === feeHead.id);
        return (
          <li key={feeHead.id} className="flex min-w-0 gap-1.5">
            <span className="shrink-0 font-medium tabular-nums">
              {toNepaliDigits(getFeeHeadNumber(originalIndex >= 0 ? originalIndex : index))}.
            </span>
            <span className="truncate" title={feeHead.name}>{feeHead.name}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function FeeHeadWiseReportPage() {
  const { toast } = useToast();
  const { user: authUser } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const canReadReceipts = useCan('BillResource', 'READ');
  const canReadBillingRules = useCan('BillingRuleResource', 'READ');
  const branchesQuery = useBranches({ requireCompleteDetails: false });
  const { showBranchFilter, showUserFilter } = useFilterVisibility();
  const branchScope = useReportBranchScope();
  const { filters, updateFilter, clearFilters, isFiltered } = useIncomeReportFilters();
  const canShowBranchFilter = !branchScope.isAssignedBranchUser && showBranchFilter;
  const canShowUserFilter = !branchScope.isAssignedBranchUser && showUserFilter;
  const effectiveBranch = branchScope.isAssignedBranchUser ? 'all' : filters.branch;
  const effectiveUser = canShowUserFilter ? filters.user : 'all';
  const reportFilters = useMemo(() => ({
    ...filters,
    branch: effectiveBranch,
    user: effectiveUser,
    feeHead: 'all',
  }), [effectiveBranch, effectiveUser, filters]);
  const apiBranch = branchScope.isAssignedBranchUser
    ? (branchScope.branchName || branchScope.branchId || undefined)
    : (effectiveBranch !== 'all' ? effectiveBranch : undefined);
  const validDateRange = hasValidIncomeReportDateRange(filters);
  const hasDateFilter = Boolean(filters.dateFrom || filters.dateTo);
  const [receiptSortState, setReceiptSortState] = useState<{
    direction: 'asc' | 'desc';
    manualReceiptSort: boolean;
  }>(() => ({
    direction: hasDateFilter ? 'asc' : 'desc',
    manualReceiptSort: false,
  }));
  const receiptNumberSort = receiptSortState.direction;
  const prevHasDateFilterRef = useRef(hasDateFilter);

  useEffect(() => {
    const prevHasDateFilter = prevHasDateFilterRef.current;
    if (prevHasDateFilter === hasDateFilter) return;
    prevHasDateFilterRef.current = hasDateFilter;
    setReceiptSortState((prev) => {
      const next = resolveIncomeReportSortOnDateFilterChange(
        {
          column: 'receiptNumber',
          direction: prev.direction,
          manualOverride: prev.manualReceiptSort,
        },
        prevHasDateFilter,
        hasDateFilter,
        'receiptNumber',
      );
      return {
        direction: next.direction ?? (hasDateFilter ? 'asc' : 'desc'),
        manualReceiptSort: next.manualOverride,
      };
    });
  }, [hasDateFilter]);

  const serverQueryParams: ServerReportQueryParams = useMemo(() => ({
    page: 1,
    pageSize: 500,
    fiscalYear: filters.fiscalYear !== 'all' ? filters.fiscalYear : undefined,
    branch: apiBranch,
    user: effectiveUser !== 'all' ? effectiveUser : undefined,
    billType: filters.billType !== 'all' ? filters.billType : undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    dateBasis: filters.dateBasis,
  }), [apiBranch, effectiveUser, filters]);
  const filterOptionsQuery = useReportFilterOptions(
    isProjectedApiEnabled,
    undefined,
    filters.fiscalYear,
    apiBranch,
  );
  const serverQuery = useServerFeeHeadReport(
    serverQueryParams,
    isProjectedApiEnabled && validDateRange && branchScope.status === 'ready',
  );
  const canUseServerRows = Boolean(
    isProjectedApiEnabled
    && branchScope.status === 'ready'
    && serverQuery.data
    && !serverQuery.isError,
  );
  const shouldRunLegacy = !bootstrapLoading && (
    !isProjectedApiEnabled
    || (!serverQuery.isLoading && (!serverQuery.data || serverQuery.isError))
  );
  const usersQuery = useUsers({ enabled: shouldRunLegacy });
  const shouldLoadBillingRules = shouldRunLegacy && canReadBillingRules;
  const billingRules = useBillingRules({ enabled: shouldLoadBillingRules });
  const receiptsQuery = useReceipts({
    enabled: shouldRunLegacy && canReadReceipts && branchScope.status === 'ready',
  });
  const header = useReportHeaderDetails(
    'शीर्षक अनुसार रिपोर्ट',
    filters.dateFrom,
    filters.dateTo,
    branchScope.isAssignedBranchUser
      ? branchScope.branchName ?? ''
      : (effectiveBranch === 'all' ? '' : effectiveBranch),
  );
  const [includeHeader, setIncludeHeader] = useState(true);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [tableSearch, setTableSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const handleReceiptNumberSortChange = (next: FeeHeadReceiptSortDirection) => {
    setReceiptSortState({
      direction: next ?? 'asc',
      manualReceiptSort: true,
    });
    setPage(1);
  };
  const { visibleColumns, applyColumns } = useFeeHeadWiseReportColumns();
  const visibleColumnSet = useMemo(() => new Set(visibleColumns), [visibleColumns]);
  const showReceiptNumber = visibleColumnSet.has('receiptNumber');
  const showVehicleNumber = visibleColumnSet.has('vehicleNumber');
  const showFinalDigits = visibleColumnSet.has('finalDigits');
  const showVehicleType = visibleColumnSet.has('vehicleType');
  const showOwnerName = visibleColumnSet.has('ownerName');
  const showFeeHeadAmounts = visibleColumnSet.has('feeHeadAmounts');
  const showTotal = visibleColumnSet.has('total');
  const showNote = visibleColumnSet.has('note');

  const scopedReceipts = useMemo(
    () => receiptsQuery.records.filter((receipt) => branchScope.matchesReceipt(receipt)),
    [branchScope, receiptsQuery.records],
  );
  const rawRows = useMemo(() => mapIncomeReportRows(scopedReceipts), [scopedReceipts]);
  const optionFiscalYears = useMemo(() => buildReportFiscalYearOptions({
    bootstrapFiscalYears: [
      bootstrap?.fiscalYears?.currentFiscalYear ?? '',
      ...(bootstrap?.fiscalYears?.selectableYears ?? []),
    ],
    fiscalYears: billingRules.config.fiscalYears,
    receipts: scopedReceipts,
  }), [
    billingRules.config.fiscalYears,
    bootstrap?.fiscalYears?.currentFiscalYear,
    bootstrap?.fiscalYears?.selectableYears,
    scopedReceipts,
  ]);

  const optionBranches = useMemo(
    () => (branchScope.isAssignedBranchUser
      ? (branchScope.branchName ? [branchScope.branchName] : [])
      : buildReportBranchOptions({
          receipts: scopedReceipts,
          systemBranches: branchesQuery.records,
          serverBranches: filterOptionsQuery.data?.branches,
          authUser,
          systemUsers: usersQuery.records,
          includeAllBranches: !branchScope.isAssignedBranchUser,
        })),
    [
      authUser,
      branchScope.branchName,
      branchScope.isAssignedBranchUser,
      branchesQuery.records,
      filterOptionsQuery.data?.branches,
      scopedReceipts,
      usersQuery.records,
    ],
  );
  const optionUsers = useMemo(
    () => buildReportUserOptions({
      receipts: scopedReceipts,
      systemUsers: usersQuery.records,
      serverUsers: filterOptionsQuery.data?.users,
      systemBranches: branchesQuery.records,
      selectedBranch: effectiveBranch,
    }),
    [
      branchesQuery.records,
      effectiveBranch,
      filterOptionsQuery.data?.users,
      scopedReceipts,
      usersQuery.records,
    ],
  );

  const selectedFiscalYear = resolveFiscalYear(billingRules.config.fiscalYears, filters.fiscalYear);
  const legacyConfiguredFeeHeads = useMemo(() => {
    const filtered = billingRules.config.feeHeads
      .filter((feeHead) => feeHead.status !== 'INACTIVE')
      .filter((feeHead) => !selectedFiscalYear || feeHead.fiscalYear === selectedFiscalYear.id);
    const sorted = filtered
      .map((feeHead, index) => ({ feeHead, index }))
      .sort((left, right) => {
        const leftOrder = left.feeHead.displayOrder;
        const rightOrder = right.feeHead.displayOrder;
        if (leftOrder !== undefined && rightOrder !== undefined && leftOrder !== rightOrder) {
          return leftOrder - rightOrder;
        }
        if (leftOrder !== undefined && rightOrder === undefined) return -1;
        if (leftOrder === undefined && rightOrder !== undefined) return 1;
        return left.index - right.index;
      })
      .map((entry) => entry.feeHead);
    const byId = new Map<string, FeeHead>();
    for (const feeHead of sorted) {
      byId.set(feeHead.id, feeHead);
    }
    return Array.from(byId.values());
  }, [billingRules.config.feeHeads, selectedFiscalYear]);
  const configuredFeeHeads = useMemo(() => {
    if (!canUseServerRows) return legacyConfiguredFeeHeads;
    return extractServerConfiguredFeeHeads(
      serverQuery.data,
      legacyConfiguredFeeHeads,
      selectedFiscalYear?.id ?? filters.fiscalYear,
    );
  }, [canUseServerRows, filters.fiscalYear, legacyConfiguredFeeHeads, selectedFiscalYear?.id, serverQuery.data]);
  const filteredReceipts = useMemo(() => {
    if (!validDateRange) return [];
    const matchingReceiptIds = new Set(
      filterIncomeReportRows(rawRows, reportFilters, usersQuery.records).map((row) => row.receiptId),
    );
    return scopedReceipts
      .filter((receipt) => !isFeeHeadWiseHardExcluded(receipt))
      .filter((receipt) => matchingReceiptIds.has(receipt.id))
      .filter((receipt) => (
        !selectedFiscalYear
        || receipt.bill.content.fiscalYear === selectedFiscalYear.id
        || receipt.bill.content.fiscalYearName === selectedFiscalYear.name
        || receipt.fiscalYear === selectedFiscalYear.name
      ));
  }, [rawRows, reportFilters, scopedReceipts, selectedFiscalYear, usersQuery.records, validDateRange]);

  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branchesQuery.records) {
      if (branch.id && branch.name) map.set(branch.id.trim().toLocaleLowerCase(), branch.name.trim());
      if (branch.code && branch.name) map.set(branch.code.trim().toLocaleLowerCase(), branch.name.trim());
    }
    return map;
  }, [branchesQuery.records]);

  const serverRows = useMemo(() => {
    if (!canUseServerRows || !validDateRange) return [];
    const fallbackBranch = branchScope.isAssignedBranchUser ? branchScope.branchName ?? '' : '';
    return normalizeServerFeeHeadRows(serverQuery.data?.rows ?? [], fallbackBranch)
      .filter((row) => !isFeeHeadWiseHardExcluded(row.receipt))
      .filter((row) => (!row.branchId && !row.branchName) || branchScope.matchesBranch(row.branchId, row.branchName))
      .map((row, index) => {
        const resolvedBranchName = row.receipt.branchName
          || (row.branchId ? branchNameById.get(row.branchId.trim().toLocaleLowerCase()) : undefined)
          || fallbackBranch;
        const receiptWithBranch = resolvedBranchName && !row.receipt.branchName
          ? {
              ...row.receipt,
              branchName: resolvedBranchName,
              bill: {
                ...row.receipt.bill,
                content: {
                  ...row.receipt.bill.content,
                  branch: { ...row.receipt.bill.content.branch, name: resolvedBranchName },
                },
              },
            }
          : row.receipt;
        if (isFeeHeadWiseBillExcluded(receiptWithBranch)) {
          return {
            receipt: receiptWithBranch.totalAmount === 0 ? receiptWithBranch : { ...receiptWithBranch, totalAmount: 0 },
            rowNumber: index + 1,
            amounts: {},
          };
        }
        return {
          receipt: receiptWithBranch,
          rowNumber: index + 1,
          amounts: row.amounts,
        };
      });
  }, [branchNameById, branchScope, canUseServerRows, serverQuery.data?.rows, validDateRange]);

  const legacyRows = useMemo(
    () => (canUseServerRows ? [] : makeReportRows(filteredReceipts, configuredFeeHeads)),
    [canUseServerRows, configuredFeeHeads, filteredReceipts],
  );
  const allRows = useMemo(
    () => sortFeeHeadReportRows(
      canUseServerRows ? serverRows : legacyRows,
      receiptNumberSort,
      { manualReceiptSort: receiptSortState.manualReceiptSort },
    ).map((row, index) => ({ ...row, rowNumber: index + 1 })),
    [canUseServerRows, legacyRows, receiptNumberSort, receiptSortState.manualReceiptSort, serverRows],
  );
  const { searchedRows, exactMatchRowIds } = useMemo(() => {
    if (!tableSearch.trim()) {
      return { searchedRows: allRows, exactMatchRowIds: new Set<string>() };
    }
    const nextRows: FeeHeadReportRow[] = [];
    const nextExactIds = new Set<string>();
    for (const row of allRows) {
      const feeFields = configuredFeeHeads.flatMap((feeHead) => {
        const amt = row.amounts[feeHead.id] ?? 0;
        return amt !== 0 ? [feeHead.name, amt, formatReportAmount(amt)] : [];
      });
      const result = matchReportRow([
        row.receipt.receiptNumber,
        row.receipt.vehicleNumber,
        resolveVehicleFinalDigits(row.receipt.vehicleNumber, row.receipt.finalDigits),
        row.receipt.customerName,
        getOperatorName(row.receipt),
        row.receipt.bill.content.vehicle.address,
        row.receipt.bill.content.vehicle.vehicleType,
        row.receipt.billingDate,
        formatReportDate(row.receipt.billingDate),
        row.receipt.totalAmount,
        formatReportAmount(row.receipt.totalAmount),
        formatFeeHeadWiseRemark(row.receipt),
        ...feeFields,
      ], tableSearch);
      if (!result.matched) continue;
      nextRows.push(row);
      if (result.isExactMatch) {
        nextExactIds.add(row.receipt.id);
      }
    }
    return { searchedRows: nextRows, exactMatchRowIds: nextExactIds };
  }, [allRows, configuredFeeHeads, tableSearch]);

  const visibleFeeHeads = useMemo(() => {
    const amounts = totalsForRows(searchedRows, configuredFeeHeads).amounts;
    return configuredFeeHeads.filter((feeHead) =>
      (amounts[feeHead.id] ?? 0) !== 0,
    );
  }, [configuredFeeHeads, searchedRows]);
  const pageCount = Math.max(1, Math.ceil(searchedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = searchedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    .map((row, index) => ({ ...row, rowNumber: (currentPage - 1) * pageSize + index + 1 }));
  const pageTotals = useMemo(() => totalsForRows(pageRows, visibleFeeHeads), [pageRows, visibleFeeHeads]);
  const allTotals = useMemo(() => totalsForRows(searchedRows, visibleFeeHeads), [searchedRows, visibleFeeHeads]);

  const updateReportFilter = (key: Parameters<typeof updateFilter>[0], value: string) => {
    updateFilter(key, value);
    setPage(1);
  };

  const activeFiscalYearLabel = selectedFiscalYear?.name
    ?? (filters.fiscalYear && filters.fiscalYear !== 'all' ? filters.fiscalYear : '');
  const legendTitle = activeFiscalYearLabel
    ? `${activeFiscalYearLabel} का सबै शुल्क शीर्षक`
    : 'सबै शुल्क शीर्षक';
  const createExportContext = () => ({
    rows: searchedRows.map((row, index) => ({
      ...row,
      rowNumber: index + 1,
      operatorName: getOperatorName(row.receipt),
    })),
    template: createFeeHeadWiseReportTemplate({
      header: header.details,
      visibleFeeHeads,
      allFeeHeads: configuredFeeHeads,
      visibleColumns,
      includeHeader,
      legendTitle,
    }),
  });
  const exportCsv = () => {
    try {
      const { template, rows } = createExportContext();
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
      const { template, rows } = createExportContext();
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

  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const isRefreshing = isManualRefreshing
    || (canUseServerRows ? serverQuery.isFetching : (serverQuery.isFetching || receiptsQuery.isFetching))
    || (shouldLoadBillingRules && billingRules.isFetching);
  const retry = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      await Promise.allSettled([
        isProjectedApiEnabled ? serverQuery.refetch() : Promise.resolve(),
        isProjectedApiEnabled ? filterOptionsQuery.refetch() : Promise.resolve(),
        shouldRunLegacy && canReadReceipts ? receiptsQuery.reload() : Promise.resolve(),
        shouldLoadBillingRules ? billingRules.load() : Promise.resolve(),
      ]);
    } finally {
      setIsManualRefreshing(false);
    }
  };
  const serverErrorMessage = serverQuery.error instanceof Error ? serverQuery.error.message : null;
  const error = branchScope.message
    || (canUseServerRows ? null : (canReadReceipts ? (receiptsQuery.error || serverErrorMessage) : serverErrorMessage))
    || (shouldLoadBillingRules ? billingRules.error : null);
  const isLoading = branchScope.isLoading
    || (canUseServerRows
      ? (serverQuery.isLoading && !serverQuery.data)
      : ((isProjectedApiEnabled && serverQuery.isLoading)
        || (shouldRunLegacy && canReadReceipts && receiptsQuery.isLoading && receiptsQuery.records.length === 0)))
    || (shouldLoadBillingRules && billingRules.isLoading);
  const leadingColumnCount = 1
    + (showReceiptNumber ? 1 : 0)
    + (showVehicleNumber ? 1 : 0)
    + (showFinalDigits ? 1 : 0)
    + (showVehicleType ? 1 : 0)
    + (showOwnerName ? 1 : 0);
  const headerColumns = leadingColumnCount
    + (showFeeHeadAmounts ? visibleFeeHeads.length : 0)
    + (showTotal ? 1 : 0)
    + (showNote ? 1 : 0);

  const renderSummaryRow = (
    key: string,
    label: string,
    totals: { amounts: Record<string, number>; total: number },
    className: string,
  ) => {
    if (!showFeeHeadAmounts && !showTotal) {
      return (
        <TableRow key={key} className={className}>
          <TableCell colSpan={headerColumns} className="text-right">
            {label}: {formatReportCurrency(totals.total)}
          </TableCell>
        </TableRow>
      );
    }
    return (
      <TableRow key={key} className={className}>
        <TableCell colSpan={leadingColumnCount} className="text-right">{label}</TableCell>
        {showFeeHeadAmounts ? visibleFeeHeads.map((feeHead) => (
          <TableCell key={feeHead.id} className="text-right tabular-nums">
            {formatReportCurrency(totals.amounts[feeHead.id] ?? 0)}
          </TableCell>
        )) : null}
        {showTotal ? (
          <TableCell className="text-right tabular-nums">{formatReportCurrency(totals.total)}</TableCell>
        ) : null}
        {showNote ? <TableCell /> : null}
      </TableRow>
    );
  };

  return (
    <section className="space-y-2.5 pb-6">
      <ReportPageShell
        title="शीर्षक अनुसार रिपोर्ट"
        description="वित्तीय वर्षका शुल्क शीर्षकअनुसार रसिद र बिल रकमको विवरण।"
        details={header.details}
        detailsError={header.error}
        includeHeaderDetails={includeHeader}
        onIncludeHeaderDetailsChange={setIncludeHeader}
      />

      {error ? (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />रिपोर्ट लोड गर्न सकिएन: {error}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void retry()} disabled={isRefreshing} className="gap-2">
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />पुनः प्रयास
          </Button>
        </div>
      ) : null}

      <IncomeReportFilters
        filters={reportFilters}
        fiscalYears={optionFiscalYears}
        branches={optionBranches}
        users={optionUsers}
        feeHeads={[]}
        isFiltered={isFiltered}
        showBranchFilter={canShowBranchFilter}
        showUserFilter={canShowUserFilter}
        showFeeHeadFilter={false}
        onUpdate={updateReportFilter}
        onClear={() => {
          clearFilters();
          setTableSearch('');
          setReceiptSortState({ direction: 'desc', manualReceiptSort: false });
          setPage(1);
        }}
        actions={(
          <ReportExportActions
            onRefresh={() => void retry()}
            isRefreshing={isRefreshing}
            onExportCsv={exportCsv}
            onExportPdf={() => void exportPdf()}
            exportDisabled={isLoading || Boolean(error) || searchedRows.length === 0}
            isExportingPdf={isExportingPdf}
          />
        )}
        onGenerate={() => {
          setPage(1);
          if (isProjectedApiEnabled) {
            void serverQuery.refetch();
          }
          if (shouldRunLegacy && canReadReceipts) {
            void receiptsQuery.reload();
          }
          if (shouldLoadBillingRules) {
            void billingRules.load();
          }
        }}
      />

      {!validDateRange ? (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          मिति दायरा मान्य छैन। सुरु मिति अन्तिम मितिभन्दा पछाडि हुन मिल्दैन।
        </p>
      ) : null}

      <section className="rounded-xl border border-border/80 bg-card p-3 shadow-sm" aria-label="शीर्षक अनुसार रिपोर्ट तालिका">
        <div className="mb-2 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold leading-snug">शीर्षक अनुसार रसिद विवरण</h2>
            <p className="text-[11px] leading-snug text-muted-foreground">मिति अनुसार समूहबद्ध रसिद विवरण र शुल्क शीर्षकको जम्मा।</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
            <ReportSearchBar
              id="fee-head-report-search"
              value={tableSearch}
              onChange={(value) => {
                setTableSearch(value);
                setPage(1);
              }}
              placeholder="रसिद नं., सवारी नं., अन्तिम अंक, धनी/संचालक, शाखा, शुल्क शीर्षक वा रकम खोज्नुहोस्..."
              totalCount={searchedRows.length}
              exactMatchCount={exactMatchRowIds.size}
              isLoading={isLoading || Boolean(error)}
              countLabel="जम्मा रेकर्ड"
            />
            <Select
              value={receiptNumberSort}
              onValueChange={(value) => {
                handleReceiptNumberSortChange(value === 'asc' ? 'asc' : 'desc');
              }}
            >
              <SelectTrigger className="h-8 w-auto min-w-44 text-xs" aria-label="रसिद नं. क्रम">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="desc">रसिद नं.: घट्दो क्रम</SelectItem>
                <SelectItem value="asc">रसिद नं.: बढ्दो क्रम</SelectItem>
              </SelectContent>
            </Select>
            <FeeHeadWiseReportColumnMenu
              visibleColumns={visibleColumns}
              onApply={applyColumns}
              triggerClassName="h-8 gap-1.5 px-2.5 text-xs"
            />
          </div>
        </div>
        <Table aria-label="शीर्षक अनुसार रसिद विवरण" className="min-w-max" containerClassName="rounded-md border-border/80">
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-14 text-center">सि.नं.</TableHead>
                {showReceiptNumber ? (
                  <TableHead className="min-w-28">
                    <DataTableColumnHeader
                      label="रसिद नं."
                      sortDirection={receiptNumberSort}
                      onSortChange={handleReceiptNumberSortChange}
                    />
                  </TableHead>
                ) : null}
                {showVehicleNumber ? <TableHead className="min-w-32">गाडी नं.</TableHead> : null}
                {showFinalDigits ? <TableHead className="min-w-24 text-center">अन्तिम अंक</TableHead> : null}
                {showVehicleType ? <TableHead className="min-w-28">सवारी प्रकार</TableHead> : null}
                {showOwnerName ? <TableHead className="min-w-44">धनीको नाम</TableHead> : null}
                {showFeeHeadAmounts ? visibleFeeHeads.map((feeHead, visibleIndex) => {
                  const legendIndex = configuredFeeHeads.findIndex((configuredHead) => configuredHead.id === feeHead.id);
                  return (
                    <TableHead key={feeHead.id} className="min-w-28 text-right">
                      <span className="block text-[10px] text-muted-foreground">
                        {toNepaliDigits(getFeeHeadNumber(legendIndex >= 0 ? legendIndex : visibleIndex))}
                      </span>
                      {feeHead.name}
                    </TableHead>
                  );
                }) : null}
                {showTotal ? <TableHead className="min-w-28 text-right">जम्मा</TableHead> : null}
                {showNote ? <TableHead className="min-w-36">कैफियत</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={headerColumns} className="py-10 text-center text-sm text-muted-foreground">रिपोर्ट लोड हुँदैछ...</TableCell></TableRow>
              ) : error ? (
                <TableRow><TableCell colSpan={headerColumns} className="py-10 text-center text-sm text-destructive">रिपोर्ट विवरण उपलब्ध छैन। पुनः प्रयास गर्नुहोस्।</TableCell></TableRow>
              ) : pageRows.length === 0 ? (
                <TableRow><TableCell colSpan={headerColumns} className="py-10 text-center text-sm text-muted-foreground">छानिएका फिल्टरसँग मिल्ने विवरण भेटिएन।</TableCell></TableRow>
              ) : (
                (() => {
                  const dateGroups = groupFeeHeadReportRowsByDate(pageRows, true);
                  return dateGroups.map(({ date, rows: dateRows }, groupIndex) => {
                    const dateTotals = totalsForRows(dateRows, visibleFeeHeads);
                    return [
                      <TableRow key={`date-${date}-${groupIndex}`} className="bg-muted/60">
                        <TableCell colSpan={headerColumns} className="py-2 font-semibold">
                          बिलिङ मिति: {formatReportDate(date)}
                        </TableCell>
                      </TableRow>,
                      ...dateRows.map((row) => {
                        const finalDigits = resolveVehicleFinalDigits(row.receipt.vehicleNumber, row.receipt.finalDigits);
                        return (
                          <TableRow
                            key={row.receipt.id}
                            className={exactMatchRowIds.has(row.receipt.id) ? 'report-exact-row-blink' : undefined}
                          >
                            <TableCell className="text-center tabular-nums">{toNepaliDigits(row.rowNumber)}</TableCell>
                            {showReceiptNumber ? (
                              <TableCell className="whitespace-nowrap">
                                <ReportHighlightText text={toNepaliDigits(row.receipt.receiptNumber)} query={tableSearch} />
                              </TableCell>
                            ) : null}
                            {showVehicleNumber ? (
                              <TableCell className="whitespace-nowrap">
                                <ReportHighlightText text={row.receipt.vehicleNumber} query={tableSearch} />
                              </TableCell>
                            ) : null}
                            {showFinalDigits ? (
                              <TableCell className="text-center font-mono tabular-nums whitespace-nowrap">
                                <ReportHighlightText text={finalDigits || '—'} query={tableSearch} />
                              </TableCell>
                            ) : null}
                            {showVehicleType ? (
                              <TableCell>
                                <ReportHighlightText text={row.receipt.bill.content.vehicle.vehicleType || '—'} query={tableSearch} />
                              </TableCell>
                            ) : null}
                            {showOwnerName ? (
                              <TableCell>
                                <span className="block font-medium">
                                  <ReportHighlightText text={row.receipt.customerName || '—'} query={tableSearch} />
                                </span>
                                {getOperatorName(row.receipt) ? (
                                  <span className="block text-xs text-muted-foreground">
                                    संचालक: <ReportHighlightText text={getOperatorName(row.receipt)} query={tableSearch} />
                                  </span>
                                ) : null}
                                {row.receipt.bill.content.vehicle.address ? (
                                  <span className="block text-xs text-muted-foreground">
                                    <ReportHighlightText
                                      text={toNepaliDigits(row.receipt.bill.content.vehicle.address)}
                                      query={tableSearch}
                                    />
                                  </span>
                                ) : null}
                              </TableCell>
                            ) : null}
                            {showFeeHeadAmounts ? visibleFeeHeads.map((feeHead) => (
                              <TableCell key={feeHead.id} className="text-right tabular-nums">
                                {(row.amounts[feeHead.id] ?? 0) !== 0 ? (
                                  <ReportHighlightText text={formatReportCurrency(row.amounts[feeHead.id])} query={tableSearch} />
                                ) : '—'}
                              </TableCell>
                            )) : null}
                            {showTotal ? (
                              <TableCell className="text-right font-medium tabular-nums">
                                <ReportHighlightText text={formatReportCurrency(getFeeHeadWiseVatExcludedTotal(row.receipt))} query={tableSearch} />
                              </TableCell>
                            ) : null}
                            {showNote ? (
                              <TableCell className="max-w-56 break-words whitespace-normal" title={formatFeeHeadWiseRemark(row.receipt)}>
                                <ReportHighlightText text={formatFeeHeadWiseRemark(row.receipt) || '—'} query={tableSearch} />
                              </TableCell>
                            ) : null}
                          </TableRow>
                        );
                      }),
                      renderSummaryRow(`subtotal-${date}-${groupIndex}`, 'मिति जम्मा', dateTotals, 'bg-muted/30 font-medium'),
                    ];
                  });
                })()
              )}
              {!isLoading && !error && searchedRows.length > 0 ? (
                <>
                  {renderSummaryRow('page-total', 'यस पृष्ठको जम्मा', pageTotals, 'bg-sky-50 font-semibold text-sky-950')}
                  {renderSummaryRow('all-total', 'छानिएका सबै रेकर्डको जम्मा', allTotals, 'bg-emerald-50 font-semibold text-emerald-950')}
                </>
              ) : null}
            </TableBody>
          </Table>
        <DataTablePagination
          page={currentPage}
          pageSize={pageSize}
          total={searchedRows.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          labels={{ ariaLabel: 'शीर्षक अनुसार रिपोर्ट पृष्ठहरू' }}
          className="mt-3"
        />
      </section>

      <section className="rounded-xl border border-border/80 bg-card p-4 shadow-sm" aria-label="सबै शुल्क शीर्षक">
        <h2 className="mb-2 text-sm font-semibold">
          {legendTitle}
        </h2>
        <FeeHeadList feeHeads={configuredFeeHeads} allFeeHeads={configuredFeeHeads} />
      </section>
    </section>
  );
}
