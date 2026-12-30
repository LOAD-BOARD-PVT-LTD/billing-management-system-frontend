'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FilterX, RefreshCw } from 'lucide-react';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Button } from '@/components/ui/button';
import { FiscalYearSelect } from '@/components/common/filters/FiscalYearSelect';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { ReportExportActions } from '@/features/reports/components/ReportExportActions';
import { ReportPageShell } from '@/features/reports/components/ReportPageShell';
import { REPORT_FILTER_ITEM_CLASS, REPORT_FILTER_ROW_CLASS } from '@/features/reports/components/ReportFiltersCard';
import { ReportSearchBar } from '@/features/reports/components/ReportSearchBar';
import { ReportHighlightText } from '@/features/reports/components/ReportSearchHighlight';
import { VehicleCategoryReportColumnMenu } from '@/features/reports/components/VehicleCategoryReportColumnMenu';
import { useVehicleCategoryReportColumns } from '@/features/reports/hooks/use-vehicle-category-report-columns';
import {
  VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS,
  type VehicleCategoryReportColumnId,
} from '@/features/reports/utils/vehicle-category-report-columns';
import { matchReportRow } from '@/features/reports/utils/report-search';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useCan } from '@/features/permissions';
import { useFilterVisibility } from '@/features/permissions/hooks/useFilterVisibility';
import { useBillingRules } from '@/features/billing-rules/hooks/useBillingRules';
import { useIncomeReportFilters } from '@/features/reports/hooks/use-income-report-filters';
import { useReportHeaderDetails } from '@/features/reports/hooks/use-report-header-details';
import { useReportBranchScope } from '@/features/reports/hooks/useReportBranchScope';
import { resolveIncomeReportBranchBehavior } from '@/features/reports/utils/report-branch-scope';
import { useReportFilterOptions, useServerVehicleCategoryReport } from '@/features/reports/hooks/useServerReports';
import type { ServerReportQueryParams } from '@/features/reports/api/reports-v1.api';
import { normalizeServerVehicleCategoryRows } from '@/features/reports/utils/server-report-rows';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { useVehicleTypes } from '@/features/vehicle/type/hooks/useVehicleTypes';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { formatReportAmount, formatReportDate, normalizeReportKey, resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { fetchBatchTqmsVehicleCompliance } from '@/features/vehicle/tqms/api/tqms-vehicle-details.api';
import {
  formatTqmsDateToBs,
  normalizeDocumentType,
} from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import type { TqmsVehicleDetails } from '@/features/billing/schemas/tqms-vehicle-details.schema';
import { createVehicleCategoryReportTemplate } from '@/features/reports/templates/report-templates';
import { exportReportExcel, exportReportPdf } from '@/shared/report-export';
import { hasValidIncomeReportDateRange } from '@/features/reports/utils/income-report-filters';
import {
  buildReportBranchOptions,
  buildReportFeeHeadOptions,
  buildReportFiscalYearOptions,
} from '@/features/reports/utils/report-filter-options';
import type { IncomeReportFilters } from '@/features/reports/types/income-report';
import { toNepaliDigits } from '@/utils/numbers';

const PAGE_SIZE_OPTIONS = [25, 50, 100];

type VehicleIncomeRow = {
  receipt: ReceiptRecord;
  category: string;
  vehicleType: string;
  route: string;
  routePermitExpiry: string;
  operatorName: string;
  ownerName: string;
  ownerPhone: string;
  membershipIncome: number;
  otherIncome: number;
  total: number;
};

type Option = { value: string; label: string };

function toDateValue(value: string): Date | undefined {
  if (!value) return undefined;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function fromDateValue(date: Date | undefined): string {
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function textValue(record: Record<string, unknown> | null, ...keys: string[]): string {
  for (const key of keys) {
    const value = record?.[key];
    if (typeof value === 'string' || typeof value === 'number') {
      const normalized = String(value).trim();
      if (normalized) return normalized;
    }
  }
  return '';
}

function buildVehicleCategoryMap(categories: VehicleTypeRecord[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const category of categories) {
    for (const type of category.vehicleTypes) {
      const key = normalizeReportKey(type);
      if (key && !map.has(key)) {
        map.set(key, category.category);
      }
    }
  }
  return map;
}

function getRoutePermit(receipt: ReceiptRecord) {
  const content = asRecord(receipt.resourceContent);
  const vehicle = asRecord(content?.vehicle);
  const compliance = asRecord(vehicle?.Compliance ?? vehicle?.compliance ?? content?.Compliance ?? content?.compliance);
  const routePermit = asRecord(
    compliance?.RoutePermit
    ?? compliance?.routePermit
    ?? compliance?.route_permit
    ?? vehicle?.RoutePermit
    ?? vehicle?.routePermit
    ?? content?.RoutePermit
    ?? content?.routePermit,
  );
  const rawDocs = vehicle?.Documents ?? vehicle?.documents ?? content?.Documents ?? content?.documents;
  const routeDoc = Array.isArray(rawDocs)
    ? rawDocs
      .map((entry) => asRecord(entry))
      .find((entry) => entry && normalizeDocumentType(textValue(entry, 'Type', 'type')) === 'ROUTE_PERMIT')
    : null;
  const docExpires = asRecord(routeDoc?.Expires ?? routeDoc?.expires);
  const expiryBs = textValue(routePermit, 'ExpiryBs', 'expiryBs', 'expiry_bs')
    || textValue(docExpires, 'Bs', 'bs');
  const expiryAd = textValue(routePermit, 'ExpiryAd', 'expiryAd', 'expiry_ad', 'expiryDate', 'ExpiryDate', 'validUntil', 'ValidUntil')
    || textValue(docExpires, 'Ad', 'ad');
  const route = textValue(routePermit, 'Route', 'route', 'routeName', 'RouteName')
    || textValue(vehicle, 'route', 'Route')
    || receipt.bill.content.vehicle.route?.trim()
    || '';
  return {
    route,
    expiry: formatTqmsDateToBs(expiryBs, expiryAd, { fallback: '' }),
  };
}

function hydrateRowRoutePermit(
  row: VehicleIncomeRow,
  complianceMap: ReadonlyMap<string, TqmsVehicleDetails> | null | undefined,
): VehicleIncomeRow {
  if (!complianceMap || complianceMap.size === 0) return row;
  if (row.route !== '—' && row.routePermitExpiry !== '—') return row;
  const plateKey = normalizeReportKey(row.receipt.vehicleNumber);
  if (!plateKey) return row;
  let matched: TqmsVehicleDetails | undefined;
  for (const [key, details] of complianceMap.entries()) {
    if (normalizeReportKey(key) === plateKey) {
      matched = details;
      break;
    }
  }
  if (!matched) return row;
  const permit = matched.Compliance?.RoutePermit;
  const nextRoute = row.route === '—' ? (permit?.Route?.trim() || '—') : row.route;
  const nextExpiry = row.routePermitExpiry === '—'
    ? formatTqmsDateToBs(permit?.ExpiryBs, permit?.ExpiryAd, { fallback: '—' })
    : row.routePermitExpiry;
  if (nextRoute === row.route && nextExpiry === row.routePermitExpiry) return row;
  return { ...row, route: nextRoute, routePermitExpiry: nextExpiry };
}

function makeRows(receipts: ReceiptRecord[], categories: VehicleTypeRecord[]): VehicleIncomeRow[] {
  const categoryByTypeKey = buildVehicleCategoryMap(categories);
  return receipts.map((receipt) => {
    const bill = receipt.bill.content;
    const routePermit = getRoutePermit(receipt);
    const operator = asRecord(asRecord(receipt.resourceContent)?.vehicle);
    const paidAmount = receipt.status === 'PAID' ? receipt.totalAmount : 0;
    const typeKey = normalizeReportKey(bill.vehicle.vehicleType);
    const resolvedCategory = !typeKey
      ? 'वर्ग उपलब्ध छैन'
      : categoryByTypeKey.get(typeKey) ?? 'वर्गीकृत नभएको';
    return {
      receipt,
      category: resolvedCategory,
      vehicleType: bill.vehicle.vehicleType || '—',
      route: routePermit.route || '—',
      routePermitExpiry: routePermit.expiry || '—',
      operatorName: textValue(operator, 'operatorName', 'driverName', 'operator', 'driver'),
      ownerName: bill.vehicle.ownerName || '—',
      ownerPhone: receipt.customerPhone
        || bill.vehicle.smsPhone
        || bill.vehicle.phone
        || textValue(operator, 'ownerPhone', 'phone', 'phoneNumber', 'mobile', 'contactNumber')
        || '—',
      membershipIncome: paidAmount,
      otherIncome: 0,
      total: paidAmount,
    };
  });
}

function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) {
  return (
    <div className={REPORT_FILTER_ITEM_CLASS}>
      <label htmlFor={id} className="block text-[11px] font-medium leading-tight text-foreground">{label}</label>
      <Select value={value || 'all'} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-8 bg-background px-2.5 py-1 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">सबै</SelectItem>
          {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

function ReportFilters({
  filters,
  fiscalYears,
  branches,
  feeHeads,
  categories,
  vehicleTypes,
  category,
  vehicleType,
  isFiltered,
  isRefreshing = false,
  showBranchFilter = true,
  onUpdate,
  onCategoryChange,
  onVehicleTypeChange,
  onClear,
  onGenerate,
  actions,
}: {
  filters: IncomeReportFilters;
  fiscalYears: string[];
  branches: string[];
  feeHeads: Option[];
  categories: string[];
  vehicleTypes: string[];
  category: string;
  vehicleType: string;
  isFiltered: boolean;
  isRefreshing?: boolean;
  showBranchFilter?: boolean;
  onUpdate: (key: keyof IncomeReportFilters, value: string) => void;
  onCategoryChange: (value: string) => void;
  onVehicleTypeChange: (value: string) => void;
  onClear: () => void;
  onGenerate: () => void;
  actions?: ReactNode;
}) {
  const fiscalYearOptions = fiscalYears.map((year) => ({ value: year, label: toNepaliDigits(year) }));
  const categoryOptions = categories.map((value) => ({ value, label: value }));
  const typeOptions = vehicleTypes.map((value) => ({ value, label: value }));
  return (
    <section aria-label="सवारी वर्गअनुसार रिपोर्ट फिल्टर" className="rounded-xl border border-border/80 bg-card px-3 py-1.5 shadow-sm sm:px-3.5 sm:py-2">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-sm font-semibold">रिपोर्ट फिल्टर</h2>
          <p className="text-[11px] text-muted-foreground">सवारी वर्गअनुसार छानेर मासिक आम्दानी रिपोर्ट हेर्नुहोस्।</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isFiltered ? (
            <Button type="button" size="sm" variant="ghost" onClick={onClear} className="h-7 gap-1 px-2 text-xs text-muted-foreground">
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" /> फिल्टर हटाउनुहोस्
            </Button>
          ) : null}
          <Button type="button" size="sm" onClick={onGenerate} disabled={isRefreshing} className="h-7 gap-1.5 px-2.5 text-xs">
            <RefreshCw className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" /> रिपोर्ट तयार गर्नुहोस्
          </Button>
          {actions}
        </div>
      </div>
      <div className={REPORT_FILTER_ROW_CLASS}>
        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label className="block text-[11px] font-medium leading-tight text-foreground" htmlFor="vehicle-report-fiscal-year">वित्तीय वर्ष</label>
          <FiscalYearSelect id="vehicle-report-fiscal-year" className="[&>label]:hidden h-8 px-2.5 py-1 text-xs" value={filters.fiscalYear} onChange={(value) => onUpdate('fiscalYear', value)} optionsOverride={fiscalYearOptions} includeAllOption />
        </div>
        {showBranchFilter ? (
          <FilterSelect id="vehicle-report-branch" label="शाखा" value={filters.branch} options={branches.map((value) => ({ value, label: value }))} onChange={(value) => onUpdate('branch', value)} />
        ) : null}
        <FilterSelect id="vehicle-report-fee-head" label="आम्दानी शीर्षक" value={filters.feeHead} options={feeHeads} onChange={(value) => onUpdate('feeHead', value)} />
        <FilterSelect id="vehicle-report-category" label="वाहन श्रेणी" value={category} options={categoryOptions} onChange={onCategoryChange} />
        <FilterSelect id="vehicle-report-type" label="सवारी साधन प्रकार" value={vehicleType} options={typeOptions} onChange={onVehicleTypeChange} />
        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label htmlFor="vehicle-report-date-from" className="block text-[11px] font-medium leading-tight text-foreground">बाट मिति</label>
          <NepaliDatePicker id="vehicle-report-date-from" className="h-8 px-2.5 py-1 text-xs" value={toDateValue(filters.dateFrom)} onChange={(date) => onUpdate('dateFrom', fromDateValue(date))} placeholder="मिति छान्नुहोस्" />
        </div>
        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label htmlFor="vehicle-report-date-to" className="block text-[11px] font-medium leading-tight text-foreground">सम्म मिति</label>
          <NepaliDatePicker id="vehicle-report-date-to" className="h-8 px-2.5 py-1 text-xs" value={toDateValue(filters.dateTo)} onChange={(date) => onUpdate('dateTo', fromDateValue(date))} placeholder="मिति छान्नुहोस्" />
        </div>
      </div>
    </section>
  );
}

function getRowTotals(rows: VehicleIncomeRow[]) {
  return rows.reduce((totals, row) => ({
    membership: totals.membership + row.membershipIncome,
    other: totals.other + row.otherIncome,
    total: totals.total + row.total,
  }), { membership: 0, other: 0, total: 0 });
}

export function VehicleCategoryReportPage() {
  const { user: authUser } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const branchesQuery = useBranches({ requireCompleteDetails: false });
  const { showBranchFilter } = useFilterVisibility();
  const canReadReceipts = useCan('BillResource', 'READ');
  const canReadBillingRules = useCan('BillingRuleResource', 'READ');
  const branchScope = useReportBranchScope();
  const { filters, updateFilter, clearFilters, isFiltered } = useIncomeReportFilters();
  const branchBehavior = useMemo(
    () => resolveIncomeReportBranchBehavior({
      branchScope,
      canShowCrossBranchFilter: showBranchFilter,
      selectedBranchFilter: filters.branch,
    }),
    [branchScope, filters.branch, showBranchFilter],
  );
  const reportFilters = useMemo(
    () => ({ ...filters, branch: branchBehavior.effectiveFilterBranch }),
    [branchBehavior.effectiveFilterBranch, filters],
  );
  const validDateRange = hasValidIncomeReportDateRange(filters);
  const serverQueryParams: ServerReportQueryParams = useMemo(() => ({
    page: 1,
    pageSize: 500,
    fiscalYear: filters.fiscalYear !== 'all' ? filters.fiscalYear : undefined,
    branch: branchBehavior.apiBranch,
    feeHead: filters.feeHead !== 'all' ? filters.feeHead : undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
  }), [branchBehavior.apiBranch, filters]);
  const filterOptionsQuery = useReportFilterOptions(
    isProjectedApiEnabled,
    undefined,
    undefined,
    branchBehavior.apiBranch,
  );
  const serverQuery = useServerVehicleCategoryReport(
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
  const billingRules = useBillingRules({ enabled: shouldRunLegacy && canReadBillingRules });
  const receiptsQuery = useReceipts({
    enabled: shouldRunLegacy && canReadReceipts && branchScope.status === 'ready',
  });
  const vehicleTypeQuery = useVehicleTypes();
  const { toast } = useToast();
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState('all');
  const [tableSearch, setTableSearch] = useState('');
  const [includeHeader, setIncludeHeader] = useState(true);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const { visibleColumns, applyColumns } = useVehicleCategoryReportColumns();
  const activeColumns = useMemo(() => {
    const visibleSet = new Set(visibleColumns);
    return VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS.filter((column) => visibleSet.has(column.id));
  }, [visibleColumns]);
  const header = useReportHeaderDetails(
    'सवारी वर्गअनुसार मासिक आम्दानी रिपोर्ट',
    filters.dateFrom,
    filters.dateTo,
    branchBehavior.headerBranch,
  );

  const scopedReceipts = useMemo(
    () => receiptsQuery.records.filter((receipt) => branchScope.matchesReceipt(receipt)),
    [branchScope, receiptsQuery.records],
  );
  const branches = useMemo(
    () => (branchScope.isAssignedBranchUser
      ? (branchScope.branchName ? [branchScope.branchName] : [])
      : buildReportBranchOptions({
          receipts: scopedReceipts,
          systemBranches: branchesQuery.records,
          serverBranches: filterOptionsQuery.data?.branches,
          authUser,
          includeAllBranches: branchBehavior.includeAllBranches,
        })),
    [
      authUser,
      branchBehavior.includeAllBranches,
      branchScope.branchName,
      branchScope.isAssignedBranchUser,
      branchesQuery.records,
      filterOptionsQuery.data?.branches,
      scopedReceipts,
    ],
  );
  const fiscalYears = useMemo(() => {
    const fallbackYears = buildReportFiscalYearOptions({
      bootstrapFiscalYears: [
        bootstrap?.fiscalYears?.currentFiscalYear ?? '',
        ...(bootstrap?.fiscalYears?.selectableYears ?? []),
      ],
      fiscalYears: billingRules.config.fiscalYears,
      receipts: scopedReceipts,
    });
    if (canUseServerRows && filterOptionsQuery.data && filterOptionsQuery.data.fiscalYears.length > 0) {
      return Array.from(new Set([...filterOptionsQuery.data.fiscalYears, ...fallbackYears]))
        .sort((left, right) => left.localeCompare(right, 'ne'));
    }
    return fallbackYears;
  }, [
    billingRules.config.fiscalYears,
    bootstrap?.fiscalYears?.currentFiscalYear,
    bootstrap?.fiscalYears?.selectableYears,
    canUseServerRows,
    filterOptionsQuery.data,
    scopedReceipts,
  ]);
  const feeHeads = useMemo(() => (
    canUseServerRows && filterOptionsQuery.data && filterOptionsQuery.data.feeHeads.length > 0
      ? filterOptionsQuery.data.feeHeads.map((name) => ({ value: name, label: name }))
      : buildReportFeeHeadOptions({
          billingRuleFeeHeads: billingRules.config.feeHeads,
          fiscalYears: billingRules.config.fiscalYears,
          receipts: scopedReceipts,
          selectedFiscalYear: filters.fiscalYear,
        })
  ), [
    billingRules.config.feeHeads,
    billingRules.config.fiscalYears,
    canUseServerRows,
    filterOptionsQuery.data,
    filters.fiscalYear,
    scopedReceipts,
  ]);
  const categories = useMemo(
    () => Array.from(new Set(vehicleTypeQuery.records.map((record) => record.category)))
      .sort((first, second) => first.localeCompare(second, 'ne')),
    [vehicleTypeQuery.records],
  );
  const availableTypes = useMemo(
    () => Array.from(new Set(vehicleTypeQuery.records
      .filter((record) => categoryFilter === 'all' || record.category === categoryFilter)
      .flatMap((record) => record.vehicleTypes)))
      .sort((first, second) => first.localeCompare(second, 'ne')),
    [categoryFilter, vehicleTypeQuery.records],
  );
  const serverRows = useMemo(() => {
    if (!canUseServerRows) return [];
    const fallbackBranch = branchScope.isAssignedBranchUser ? branchScope.branchName ?? '' : '';
    return normalizeServerVehicleCategoryRows(serverQuery.data?.rows ?? [], fallbackBranch)
      .filter((row) => (!row.branchId && !row.branchName) || branchScope.matchesBranch(row.branchId, row.branchName));
  }, [branchScope, canUseServerRows, serverQuery.data?.rows]);
  const legacyRows = useMemo(
    () => (canUseServerRows ? [] : makeRows(scopedReceipts, vehicleTypeQuery.records)),
    [canUseServerRows, scopedReceipts, vehicleTypeQuery.records],
  );
  const allFilteredRows = useMemo(() => {
    if (!validDateRange) return [];
    const branchKey = reportFilters.branch !== 'all' ? normalizeReportKey(reportFilters.branch) : '';
    const matchesBranch = (branchId?: string, branchName?: string) => {
      if (!branchKey) return true;
      const rowBranchName = normalizeReportKey(branchName ?? '');
      const rowBranchId = normalizeReportKey(branchId ?? '');
      if (!rowBranchName && !rowBranchId) return true;
      return rowBranchName === branchKey || rowBranchId === branchKey;
    };
    if (canUseServerRows) {
      return serverRows.filter((row) => {
        const date = row.receipt.billingDate;
        return matchesBranch(row.branchId, row.branchName || row.receipt.branchName)
          && (categoryFilter === 'all' || row.category === categoryFilter)
          && (vehicleTypeFilter === 'all' || row.vehicleType === vehicleTypeFilter)
          && (!reportFilters.dateFrom || !date || date >= reportFilters.dateFrom)
          && (!reportFilters.dateTo || !date || date <= reportFilters.dateTo);
      });
    }
    return legacyRows.filter((row) => {
      const receipt = row.receipt;
      const date = receipt.billingDate;
      return (reportFilters.fiscalYear === 'all' || receipt.fiscalYear === reportFilters.fiscalYear)
        && matchesBranch(receipt.bill.content.branch?.id, receipt.branchName)
        && (reportFilters.feeHead === 'all' || receipt.bill.content.items.some((item) => item.feeHeadId === reportFilters.feeHead || item.title === reportFilters.feeHead))
        && (categoryFilter === 'all' || row.category === categoryFilter)
        && (vehicleTypeFilter === 'all' || row.vehicleType === vehicleTypeFilter)
        && (!reportFilters.dateFrom || date >= reportFilters.dateFrom)
        && (!reportFilters.dateTo || date <= reportFilters.dateTo);
    });
  }, [canUseServerRows, categoryFilter, legacyRows, reportFilters.branch, reportFilters.dateFrom, reportFilters.dateTo, reportFilters.feeHead, reportFilters.fiscalYear, serverRows, validDateRange, vehicleTypeFilter]);

  const { searchedRows, exactMatchRowIds } = useMemo(() => {
    if (!tableSearch.trim()) {
      return { searchedRows: allFilteredRows, exactMatchRowIds: new Set<string>() };
    }
    const nextRows: VehicleIncomeRow[] = [];
    const nextExactIds = new Set<string>();
    for (const row of allFilteredRows) {
      const result = matchReportRow([
        row.receipt.vehicleNumber,
        row.vehicleType,
        row.category,
        row.route,
        row.routePermitExpiry,
        row.routePermitExpiry === '—' ? '' : formatReportDate(row.routePermitExpiry),
        row.operatorName,
        row.ownerName,
        row.ownerPhone,
        row.receipt.bill.content.note,
        row.receipt.receiptNumber,
        row.membershipIncome,
        formatReportAmount(row.membershipIncome),
        row.otherIncome,
        formatReportAmount(row.otherIncome),
        row.total,
        formatReportAmount(row.total),
        row.receipt.paymentMethod,
        row.receipt.billingDate,
        formatReportDate(row.receipt.billingDate),
        row.receipt.bill.content.periodStart,
        formatReportDate(row.receipt.bill.content.periodStart),
        row.receipt.bill.content.periodEnd,
        formatReportDate(row.receipt.bill.content.periodEnd),
      ], tableSearch);
      if (!result.matched) continue;
      nextRows.push(row);
      if (result.isExactMatch) {
        nextExactIds.add(row.receipt.id);
      }
    }
    return { searchedRows: nextRows, exactMatchRowIds: nextExactIds };
  }, [allFilteredRows, tableSearch]);

  const pageCount = Math.max(1, Math.ceil(searchedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const rawPageRows = useMemo(
    () => searchedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [searchedRows, currentPage, pageSize],
  );
  const platesMissingRoutePermit = useMemo(
    () => Array.from(new Set(
      rawPageRows
        .filter((row) => row.route === '—' || row.routePermitExpiry === '—')
        .map((row) => row.receipt.vehicleNumber.trim())
        .filter(Boolean),
    )).slice(0, 50),
    [rawPageRows],
  );
  const routePermitBatchQuery = useQuery({
    queryKey: ['reports', 'vehicle-category', 'route-permit-batch', platesMissingRoutePermit],
    queryFn: ({ signal }) => fetchBatchTqmsVehicleCompliance(platesMissingRoutePermit, 'routePermit', signal),
    enabled: platesMissingRoutePermit.length > 0 && branchScope.status === 'ready',
    staleTime: 60_000,
  });
  const pageRows = useMemo(
    () => rawPageRows.map((row) => hydrateRowRoutePermit(row, routePermitBatchQuery.data)),
    [rawPageRows, routePermitBatchQuery.data],
  );
  const pageTotals = useMemo(() => getRowTotals(pageRows), [pageRows]);
  const filteredTotals = useMemo(() => getRowTotals(searchedRows), [searchedRows]);
  const serverErrorMessage = serverQuery.error instanceof Error ? serverQuery.error.message : null;
  const error = branchScope.message
    || (canUseServerRows ? null : (canReadReceipts ? (receiptsQuery.error || serverErrorMessage) : serverErrorMessage))
    || vehicleTypeQuery.loadError;
  const isLoading = branchScope.isLoading
    || (canUseServerRows
      ? (serverQuery.isLoading && !serverQuery.data)
      : ((isProjectedApiEnabled && serverQuery.isLoading)
        || (shouldRunLegacy && canReadReceipts && receiptsQuery.isLoading && receiptsQuery.records.length === 0)))
    || vehicleTypeQuery.isLoading;

  const updateReportFilter = (key: keyof IncomeReportFilters, value: string) => {
    updateFilter(key, value);
    setPage(1);
  };
  const clearReportFilters = () => {
    clearFilters();
    setCategoryFilter('all');
    setVehicleTypeFilter('all');
    setTableSearch('');
    setPage(1);
  };
  const createExportContext = async () => {
    const mergedCompliance = new Map<string, TqmsVehicleDetails>(routePermitBatchQuery.data ?? []);
    const remainingPlates = Array.from(new Set(
      allFilteredRows
        .filter((row) => row.route === '—' || row.routePermitExpiry === '—')
        .map((row) => row.receipt.vehicleNumber.trim())
        .filter((plate) => plate && !Array.from(mergedCompliance.keys()).some(
          (key) => normalizeReportKey(key) === normalizeReportKey(plate),
        )),
    ));
    for (let i = 0; i < remainingPlates.length; i += 50) {
      const chunk = remainingPlates.slice(i, i + 50);
      try {
        const batch = await fetchBatchTqmsVehicleCompliance(chunk, 'routePermit');
        if (!batch) break;
        for (const [key, value] of batch.entries()) {
          mergedCompliance.set(key, value);
        }
      } catch {
        break;
      }
    }
    const hydratedExportRows = allFilteredRows.map((row) => hydrateRowRoutePermit(row, mergedCompliance));
    return {
      rows: hydratedExportRows.map((row) => ({
        vehicleNumber: row.receipt.vehicleNumber,
        finalDigits: resolveVehicleFinalDigits(row.receipt.vehicleNumber, row.receipt.finalDigits),
        vehicleType: row.vehicleType,
        route: row.route,
        routePermitExpiry: row.routePermitExpiry,
        ownerName: row.ownerName,
        ownerPhone: row.ownerPhone === '—' ? '' : row.ownerPhone,
        operatorName: row.operatorName,
        note: row.receipt.bill.content.note,
        receiptNumber: row.receipt.receiptNumber,
        membershipIncome: row.membershipIncome,
        otherIncome: row.otherIncome,
        total: row.total,
        periodMonths: row.receipt.bill.content.billingMonths,
        paymentMethod: row.receipt.paymentMethod,
        billingDate: row.receipt.billingDate,
        periodStart: row.receipt.bill.content.periodStart,
        periodEnd: row.receipt.bill.content.periodEnd,
      })),
      template: createVehicleCategoryReportTemplate({
        header: header.details,
        visibleColumns,
        includeHeader,
        includeFinalDigits: true,
      }),
    };
  };
  const exportCsv = async () => {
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

  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const isRefreshing = isManualRefreshing
    || (canUseServerRows ? serverQuery.isFetching : (serverQuery.isFetching || receiptsQuery.isFetching))
    || vehicleTypeQuery.isFetching;

  const refreshReportData = async (resetToFirstPage = false) => {
    if (isRefreshing) return;
    if (resetToFirstPage) {
      setPage(1);
    }
    setIsManualRefreshing(true);
    try {
      await Promise.allSettled([
        isProjectedApiEnabled ? serverQuery.refetch() : Promise.resolve(),
        isProjectedApiEnabled ? filterOptionsQuery.refetch() : Promise.resolve(),
        shouldRunLegacy && canReadReceipts ? receiptsQuery.reload() : Promise.resolve(),
      ]);
      await vehicleTypeQuery.reload().catch((cause: unknown) => {
        toast({
          title: resetToFirstPage ? 'रिपोर्ट ताजा गर्न सकिएन' : 'सवारी वर्ग विवरण लोड गर्न सकिएन',
          description: cause instanceof Error ? cause.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
          variant: 'destructive',
        });
      });
    } finally {
      setIsManualRefreshing(false);
    }
  };
  const retry = () => {
    void refreshReportData(false);
  };
  const onGenerate = () => {
    void refreshReportData(true);
  };

  return (
    <section className="space-y-2.5 pb-6">
      <ReportPageShell
        title="सवारी वर्गअनुसार रिपोर्ट"
        description="वित्तीय वर्ष, आम्दानी शीर्षक, सवारी वर्ग र मितिअनुसार मासिक आम्दानी विवरण।"
        details={header.details}
        detailsError={header.error || vehicleTypeQuery.loadError || undefined}
        includeHeaderDetails={includeHeader}
        onIncludeHeaderDetailsChange={setIncludeHeader}
      />
      {error ? (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
          <span>रिपोर्ट लोड गर्न सकिएन: {error}</span>
          <Button type="button" variant="outline" size="sm" onClick={retry} disabled={isRefreshing} className="gap-2">
            <RefreshCw className={`size-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" /> पुनः प्रयास
          </Button>
        </div>
      ) : null}

      <ReportFilters
        filters={reportFilters}
        fiscalYears={fiscalYears}
        branches={branches}
        feeHeads={feeHeads}
        categories={categories}
        vehicleTypes={availableTypes}
        category={categoryFilter}
        vehicleType={vehicleTypeFilter}
        isFiltered={isFiltered || categoryFilter !== 'all' || vehicleTypeFilter !== 'all'}
        isRefreshing={isRefreshing}
        showBranchFilter={branchBehavior.showBranchFilter}
        onUpdate={updateReportFilter}
        onCategoryChange={(value) => {
          setCategoryFilter(value);
          setVehicleTypeFilter('all');
          setPage(1);
        }}
        onVehicleTypeChange={(value) => {
          setVehicleTypeFilter(value);
          setPage(1);
        }}
        onClear={clearReportFilters}
        onGenerate={onGenerate}
        actions={(
          <ReportExportActions
            onRefresh={retry}
            isRefreshing={isRefreshing}
            onExportCsv={() => void exportCsv()}
            onExportPdf={() => void exportPdf()}
            exportDisabled={isLoading || Boolean(error) || allFilteredRows.length === 0}
            isExportingPdf={isExportingPdf}
          />
        )}
      />
      {!validDateRange ? (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          मिति दायरा मान्य छैन। सुरु मिति अन्तिम मितिभन्दा पछाडि हुन मिल्दैन।
        </p>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm" aria-label="सवारी वर्गअनुसार आम्दानी विवरण">
        <div className="flex flex-col gap-2 border-b border-border px-3 py-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 shrink-0">
            <h2 className="text-sm font-semibold leading-snug">मासिक आम्दानी विवरण</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
            <ReportSearchBar
              id="vehicle-category-report-search"
              value={tableSearch}
              onChange={(value) => {
                setTableSearch(value);
                setPage(1);
              }}
              placeholder="गाडी नं., रसिद नं., धनीको नाम, फोन, रुट परमिट वा रकम खोज्नुहोस्..."
              totalCount={searchedRows.length}
              exactMatchCount={exactMatchRowIds.size}
              isLoading={isLoading || Boolean(error)}
              countLabel="फिल्टरसँग मिल्ने रसिद"
            />
            <span className="whitespace-nowrap rounded-full bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary">
              पृष्ठ {toNepaliDigits(currentPage)} / {toNepaliDigits(pageCount)}
            </span>
            <VehicleCategoryReportColumnMenu
              visibleColumns={visibleColumns}
              onApply={applyColumns}
              triggerClassName="h-8 gap-1.5 px-2.5 text-xs"
            />
          </div>
        </div>
        {(() => {
          const headerClassByColumn: Record<VehicleCategoryReportColumnId, string> = {
            serial: 'w-14 text-center',
            vehicleNumber: 'min-w-32',
            vehicleType: 'min-w-32',
            route: 'min-w-28',
            routePermitExpiry: 'min-w-36',
            ownerName: 'min-w-48',
            ownerPhone: 'min-w-28',
            note: 'min-w-36',
            receiptNumber: 'min-w-32',
            membershipIncome: 'min-w-32 text-right',
            otherIncome: 'min-w-32 text-right',
            total: 'min-w-32 text-right',
            periodMonths: 'min-w-24 text-center',
            paymentMethod: 'min-w-28',
            billingDate: 'min-w-32',
            periodStart: 'min-w-32',
            periodEnd: 'min-w-32',
          };
          const summaryIds = new Set<VehicleCategoryReportColumnId>(['membershipIncome', 'otherIncome', 'total']);
          const firstSummaryIndex = activeColumns.findIndex((column) => summaryIds.has(column.id));

          const renderBodyCell = (row: VehicleIncomeRow, rowNumber: number, columnId: VehicleCategoryReportColumnId) => {
            switch (columnId) {
              case 'serial':
                return <TableCell key={columnId} className="text-center tabular-nums">{toNepaliDigits(rowNumber)}</TableCell>;
              case 'vehicleNumber':
                return (
                  <TableCell key={columnId} className="font-medium whitespace-nowrap">
                    <ReportHighlightText text={row.receipt.vehicleNumber} query={tableSearch} />
                  </TableCell>
                );
              case 'vehicleType':
                return (
                  <TableCell key={columnId} className="whitespace-normal">
                    <ReportHighlightText text={row.vehicleType} query={tableSearch} />
                  </TableCell>
                );
              case 'route':
                return (
                  <TableCell key={columnId}>
                    <ReportHighlightText text={row.route} query={tableSearch} />
                  </TableCell>
                );
              case 'routePermitExpiry':
                return (
                  <TableCell key={columnId} className="whitespace-nowrap">
                    <ReportHighlightText
                      text={row.routePermitExpiry === '—' ? '—' : formatReportDate(row.routePermitExpiry)}
                      query={tableSearch}
                    />
                  </TableCell>
                );
              case 'ownerName':
                return (
                  <TableCell key={columnId} className="whitespace-normal">
                    {row.operatorName ? (
                      <span className="block text-xs text-muted-foreground">
                        संचालक: <ReportHighlightText text={row.operatorName} query={tableSearch} />
                      </span>
                    ) : null}
                    <span className="block text-xs">
                      धनीको नाम: <ReportHighlightText text={row.ownerName} query={tableSearch} />
                    </span>
                  </TableCell>
                );
              case 'ownerPhone':
                return (
                  <TableCell key={columnId} className="whitespace-nowrap">
                    <ReportHighlightText text={row.ownerPhone} query={tableSearch} />
                  </TableCell>
                );
              case 'note':
                return (
                  <TableCell key={columnId} className="max-w-48 truncate" title={row.receipt.bill.content.note}>
                    <ReportHighlightText text={row.receipt.bill.content.note || '—'} query={tableSearch} />
                  </TableCell>
                );
              case 'receiptNumber':
                return (
                  <TableCell key={columnId} className="whitespace-nowrap">
                    <ReportHighlightText text={toNepaliDigits(row.receipt.receiptNumber)} query={tableSearch} />
                  </TableCell>
                );
              case 'membershipIncome':
                return (
                  <TableCell key={columnId} className="text-right tabular-nums">
                    <ReportHighlightText text={formatReportAmount(row.membershipIncome)} query={tableSearch} />
                  </TableCell>
                );
              case 'otherIncome':
                return (
                  <TableCell key={columnId} className="text-right tabular-nums">
                    <ReportHighlightText text={formatReportAmount(row.otherIncome)} query={tableSearch} />
                  </TableCell>
                );
              case 'total':
                return (
                  <TableCell key={columnId} className="text-right font-semibold tabular-nums">
                    <ReportHighlightText text={formatReportAmount(row.total)} query={tableSearch} />
                  </TableCell>
                );
              case 'periodMonths':
                return (
                  <TableCell key={columnId} className="text-center tabular-nums">
                    {row.receipt.bill.content.billingMonths ? toNepaliDigits(row.receipt.bill.content.billingMonths) : '—'}
                  </TableCell>
                );
              case 'paymentMethod':
                return (
                  <TableCell key={columnId}>
                    <ReportHighlightText text={row.receipt.paymentMethod || '—'} query={tableSearch} />
                  </TableCell>
                );
              case 'billingDate':
                return (
                  <TableCell key={columnId} className="whitespace-nowrap">
                    <ReportHighlightText text={formatReportDate(row.receipt.billingDate)} query={tableSearch} />
                  </TableCell>
                );
              case 'periodStart':
                return (
                  <TableCell key={columnId} className="whitespace-nowrap">
                    <ReportHighlightText text={formatReportDate(row.receipt.bill.content.periodStart)} query={tableSearch} />
                  </TableCell>
                );
              case 'periodEnd':
                return (
                  <TableCell key={columnId} className="whitespace-nowrap">
                    <ReportHighlightText text={formatReportDate(row.receipt.bill.content.periodEnd)} query={tableSearch} />
                  </TableCell>
                );
            }
          };

          const renderSummaryRow = (
            label: string,
            totals: { membership: number; other: number; total: number },
            className: string,
          ) => {
            if (firstSummaryIndex === -1) {
              return (
                <TableRow className={className}>
                  <TableCell colSpan={activeColumns.length} className="text-right">
                    {label}: {formatReportAmount(totals.total)}
                  </TableCell>
                </TableRow>
              );
            }
            const trailingColumns = activeColumns.slice(firstSummaryIndex);
            return (
              <TableRow className={className}>
                {firstSummaryIndex > 0 ? <TableCell colSpan={firstSummaryIndex}>{label}</TableCell> : null}
                {trailingColumns.map((column) => {
                  if (column.id === 'membershipIncome') {
                    return <TableCell key={column.id} className="text-right tabular-nums">{formatReportAmount(totals.membership)}</TableCell>;
                  }
                  if (column.id === 'otherIncome') {
                    return <TableCell key={column.id} className="text-right tabular-nums">{formatReportAmount(totals.other)}</TableCell>;
                  }
                  if (column.id === 'total') {
                    return <TableCell key={column.id} className="text-right tabular-nums">{formatReportAmount(totals.total)}</TableCell>;
                  }
                  return <TableCell key={column.id} className="text-center">—</TableCell>;
                })}
              </TableRow>
            );
          };

          return (
            <Table aria-label="सवारी वर्गअनुसार मासिक आम्दानी रिपोर्ट" className="min-w-max">
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  {activeColumns.map((column) => (
                    <TableHead key={column.id} className={headerClassByColumn[column.id]}>
                      {column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow><TableCell colSpan={activeColumns.length} className="h-36 text-center text-sm text-muted-foreground">रिपोर्ट विवरण लोड हुँदैछ...</TableCell></TableRow>
                ) : error ? (
                  <TableRow><TableCell colSpan={activeColumns.length} className="h-36 text-center text-sm text-destructive">रिपोर्ट लोड भएन। माथिको पुनः प्रयास विकल्प प्रयोग गर्नुहोस्।</TableCell></TableRow>
                ) : pageRows.length === 0 ? (
                  <TableRow><TableCell colSpan={activeColumns.length} className="h-36 text-center text-sm text-muted-foreground">छानिएका फिल्टरसँग मिल्ने विवरण भेटिएन।</TableCell></TableRow>
                ) : (
                  pageRows.map((row, index) => (
                    <TableRow
                      key={row.receipt.id}
                      className={exactMatchRowIds.has(row.receipt.id)
                        ? 'report-exact-row-blink'
                        : index % 2 === 1 ? 'bg-muted/20' : undefined}
                    >
                      {activeColumns.map((column) =>
                        renderBodyCell(row, (currentPage - 1) * pageSize + index + 1, column.id),
                      )}
                    </TableRow>
                  ))
                )}
                {!isLoading && !error && searchedRows.length > 0 ? (
                  <>
                    {renderSummaryRow('यस पृष्ठको जम्मा', pageTotals, 'bg-muted/70 font-semibold')}
                    {renderSummaryRow('छानिएका सबै रेकर्डको जम्मा', filteredTotals, 'bg-primary/5 font-semibold text-primary')}
                  </>
                ) : null}
              </TableBody>
            </Table>
          );
        })()}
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
          pageSizeSelectId="vehicle-report-page-size"
          labels={{ ariaLabel: 'रिपोर्ट पृष्ठहरू' }}
        />
      </section>
    </section>
  );
}
