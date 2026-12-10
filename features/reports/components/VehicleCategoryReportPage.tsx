'use client';

import { useMemo, useState } from 'react';
import { FilterX, RefreshCw } from 'lucide-react';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Button } from '@/components/ui/button';
import { FiscalYearSelect } from '@/components/common/filters/FiscalYearSelect';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { ReportPageShell } from '@/features/reports/components/ReportPageShell';
import { ReportSearchBar } from '@/features/reports/components/ReportSearchBar';
import { ReportHighlightText } from '@/features/reports/components/ReportSearchHighlight';
import { matchReportRow } from '@/features/reports/utils/report-search';
import { useBillingRules } from '@/features/billing-rules/hooks/useBillingRules';
import { useIncomeReportFilters } from '@/features/reports/hooks/use-income-report-filters';
import { useReportHeaderDetails } from '@/features/reports/hooks/use-report-header-details';
import { useReportBranchScope } from '@/features/reports/hooks/useReportBranchScope';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { useVehicleTypes } from '@/features/vehicle/type/hooks/useVehicleTypes';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { formatReportAmount, formatReportDate, normalizeReportKey, resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { formatTqmsDateToBs } from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import { createVehicleCategoryReportTemplate } from '@/features/reports/templates/report-templates';
import { exportReportExcel, exportReportPdf } from '@/shared/report-export';
import { hasValidIncomeReportDateRange } from '@/features/reports/utils/income-report-filters';
import {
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
  const compliance = asRecord(vehicle?.Compliance ?? vehicle?.compliance ?? content?.Compliance);
  const routePermit = asRecord(compliance?.RoutePermit ?? compliance?.routePermit ?? vehicle?.RoutePermit);
  const expiryBs = textValue(routePermit, 'ExpiryBs', 'expiryBs');
  const expiryAd = textValue(routePermit, 'ExpiryAd', 'expiryAd', 'expiryDate');
  return {
    route: textValue(routePermit, 'Route', 'route', 'routeName'),
    expiry: formatTqmsDateToBs(expiryBs, expiryAd, { fallback: '' }),
  };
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
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium leading-snug text-foreground">{label}</label>
      <Select value={value || 'all'} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-9 bg-background px-2.5 py-1.5 text-xs"><SelectValue /></SelectTrigger>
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
  showBranchFilter = true,
  onUpdate,
  onCategoryChange,
  onVehicleTypeChange,
  onClear,
  onGenerate,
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
  showBranchFilter?: boolean;
  onUpdate: (key: keyof IncomeReportFilters, value: string) => void;
  onCategoryChange: (value: string) => void;
  onVehicleTypeChange: (value: string) => void;
  onClear: () => void;
  onGenerate: () => void;
}) {
  const fiscalYearOptions = fiscalYears.map((year) => ({ value: year, label: toNepaliDigits(year) }));
  const categoryOptions = categories.map((value) => ({ value, label: value }));
  const typeOptions = vehicleTypes.map((value) => ({ value, label: value }));
  return (
    <section aria-label="सवारी वर्गअनुसार रिपोर्ट फिल्टर" className="rounded-xl border border-border/80 bg-card p-3 shadow-sm sm:p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-sm font-semibold">रिपोर्ट फिल्टर</h2>
          <p className="text-[11px] text-muted-foreground">सवारी वर्गअनुसार छानेर मासिक आम्दानी रिपोर्ट हेर्नुहोस्।</p>
        </div>
        <div className="flex items-center gap-1.5">
          {isFiltered ? (
            <Button type="button" size="sm" variant="ghost" onClick={onClear} className="h-7 gap-1 px-2 text-xs text-muted-foreground">
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" /> फिल्टर हटाउनुहोस्
            </Button>
          ) : null}
          <Button type="button" size="sm" onClick={onGenerate} className="h-7 gap-1.5 px-2.5 text-xs">
            <RefreshCw className="size-3.5" aria-hidden="true" /> रिपोर्ट तयार गर्नुहोस्
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
        <div className="min-w-0 space-y-1.5">
          <label className="block text-xs font-medium leading-snug text-foreground" htmlFor="vehicle-report-fiscal-year">वित्तीय वर्ष</label>
          <FiscalYearSelect id="vehicle-report-fiscal-year" className="[&>label]:hidden h-9 px-2.5 py-1.5 text-xs" value={filters.fiscalYear} onChange={(value) => onUpdate('fiscalYear', value)} optionsOverride={fiscalYearOptions} includeAllOption />
        </div>
        {showBranchFilter ? (
          <FilterSelect id="vehicle-report-branch" label="शाखा" value={filters.branch} options={branches.map((value) => ({ value, label: value }))} onChange={(value) => onUpdate('branch', value)} />
        ) : null}
        <FilterSelect id="vehicle-report-fee-head" label="आम्दानी शीर्षक" value={filters.feeHead} options={feeHeads} onChange={(value) => onUpdate('feeHead', value)} />
        <FilterSelect id="vehicle-report-category" label="वाहन श्रेणी" value={category} options={categoryOptions} onChange={onCategoryChange} />
        <FilterSelect id="vehicle-report-type" label="सवारी साधन प्रकार" value={vehicleType} options={typeOptions} onChange={onVehicleTypeChange} />
        <div className="min-w-0 space-y-1.5">
          <label htmlFor="vehicle-report-date-from" className="block text-xs font-medium leading-snug text-foreground">बाट मिति</label>
          <NepaliDatePicker id="vehicle-report-date-from" className="h-9 px-2.5 py-1.5 text-xs" value={toDateValue(filters.dateFrom)} onChange={(date) => onUpdate('dateFrom', fromDateValue(date))} placeholder="मिति छान्नुहोस्" />
        </div>
        <div className="min-w-0 space-y-1.5">
          <label htmlFor="vehicle-report-date-to" className="block text-xs font-medium leading-snug text-foreground">सम्म मिति</label>
          <NepaliDatePicker id="vehicle-report-date-to" className="h-9 px-2.5 py-1.5 text-xs" value={toDateValue(filters.dateTo)} onChange={(date) => onUpdate('dateTo', fromDateValue(date))} placeholder="मिति छान्नुहोस्" />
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
  const branchScope = useReportBranchScope();
  const billingRules = useBillingRules();
  const receiptsQuery = useReceipts({ enabled: branchScope.status === 'ready' });
  const vehicleTypeQuery = useVehicleTypes();
  const { filters, updateFilter, clearFilters, isFiltered } = useIncomeReportFilters();
  const reportFilters = useMemo(() => ({ ...filters, branch: 'all' }), [filters]);
  const { toast } = useToast();
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState('all');
  const [tableSearch, setTableSearch] = useState('');
  const [includeHeader, setIncludeHeader] = useState(true);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const header = useReportHeaderDetails(
    'सवारी वर्गअनुसार मासिक आम्दानी रिपोर्ट',
    filters.dateFrom,
    filters.dateTo,
    branchScope.isAssignedBranchUser ? branchScope.branchName ?? '' : '',
  );
  const validDateRange = hasValidIncomeReportDateRange(filters);

  const scopedReceipts = useMemo(
    () => receiptsQuery.records.filter((receipt) => branchScope.matchesReceipt(receipt)),
    [branchScope, receiptsQuery.records],
  );
  const fiscalYears = useMemo(() => buildReportFiscalYearOptions({
    fiscalYears: billingRules.config.fiscalYears,
    receipts: scopedReceipts,
  }), [billingRules.config.fiscalYears, scopedReceipts]);
  const feeHeads = useMemo(() => buildReportFeeHeadOptions({
    billingRuleFeeHeads: billingRules.config.feeHeads,
    fiscalYears: billingRules.config.fiscalYears,
    receipts: scopedReceipts,
    selectedFiscalYear: filters.fiscalYear,
  }), [billingRules.config.feeHeads, billingRules.config.fiscalYears, filters.fiscalYear, scopedReceipts]);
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
  const reportRows = useMemo(
    () => makeRows(scopedReceipts, vehicleTypeQuery.records),
    [scopedReceipts, vehicleTypeQuery.records],
  );
  const allFilteredRows = useMemo(() => reportRows.filter((row) => {
    const receipt = row.receipt;
    const date = receipt.billingDate;
    return validDateRange
      && (reportFilters.fiscalYear === 'all' || receipt.fiscalYear === reportFilters.fiscalYear)
      && (reportFilters.feeHead === 'all' || receipt.bill.content.items.some((item) => item.feeHeadId === reportFilters.feeHead || item.title === reportFilters.feeHead))
      && (categoryFilter === 'all' || row.category === categoryFilter)
      && (vehicleTypeFilter === 'all' || row.vehicleType === vehicleTypeFilter)
      && (!reportFilters.dateFrom || date >= reportFilters.dateFrom)
      && (!reportFilters.dateTo || date <= reportFilters.dateTo);
  }), [categoryFilter, reportFilters.dateFrom, reportFilters.dateTo, reportFilters.feeHead, reportFilters.fiscalYear, reportRows, validDateRange, vehicleTypeFilter]);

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
  const pageRows = useMemo(
    () => searchedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [searchedRows, currentPage, pageSize],
  );
  const pageTotals = useMemo(() => getRowTotals(pageRows), [pageRows]);
  const filteredTotals = useMemo(() => getRowTotals(searchedRows), [searchedRows]);
  const error = branchScope.message || receiptsQuery.error || vehicleTypeQuery.loadError;
  const isLoading = branchScope.isLoading
    || (receiptsQuery.isLoading && receiptsQuery.records.length === 0)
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
  const createExportContext = () => ({
    rows: allFilteredRows.map((row) => ({
      vehicleNumber: row.receipt.vehicleNumber,
      finalDigits: resolveVehicleFinalDigits(row.receipt.vehicleNumber, row.receipt.finalDigits),
      vehicleType: row.vehicleType,
      route: row.route,
      routePermitExpiry: row.routePermitExpiry,
      ownerName: row.ownerName,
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
      includeHeader,
    }),
  });
  const exportCsv = () => {
    const { template, rows } = createExportContext();
    exportReportExcel(template, rows);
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

  const retry = () => {
    void receiptsQuery.reload();
    void vehicleTypeQuery.reload().catch((cause: unknown) => {
      toast({
        title: 'सवारी वर्ग विवरण लोड गर्न सकिएन',
        description: cause instanceof Error ? cause.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    });
  };
  const onGenerate = () => {
    setPage(1);
    void receiptsQuery.reload();
    void vehicleTypeQuery.reload().catch((cause: unknown) => {
      toast({
        title: 'रिपोर्ट ताजा गर्न सकिएन',
        description: cause instanceof Error ? cause.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    });
  };

  return (
    <section className="space-y-4 pb-8">
      <ReportPageShell
        title="सवारी वर्गअनुसार रिपोर्ट"
        description="वित्तीय वर्ष, आम्दानी शीर्षक, सवारी वर्ग र मितिअनुसार मासिक आम्दानी विवरण।"
        details={header.details}
        detailsError={header.error || vehicleTypeQuery.loadError || undefined}
        includeHeaderDetails={includeHeader}
        onIncludeHeaderDetailsChange={setIncludeHeader}
        onExportCsv={exportCsv}
        onExportPdf={() => void exportPdf()}
        isExportingPdf={isExportingPdf}
        exportDisabled={isLoading || Boolean(error) || allFilteredRows.length === 0}
      />
      {error ? (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
          <span>रिपोर्ट लोड गर्न सकिएन: {error}</span>
          <Button type="button" variant="outline" size="sm" onClick={retry} className="gap-2">
            <RefreshCw className="size-3.5" aria-hidden="true" /> पुनः प्रयास
          </Button>
        </div>
      ) : null}

      <ReportFilters
        filters={reportFilters}
        fiscalYears={fiscalYears}
        branches={[]}
        feeHeads={feeHeads}
        categories={categories}
        vehicleTypes={availableTypes}
        category={categoryFilter}
        vehicleType={vehicleTypeFilter}
        isFiltered={isFiltered || categoryFilter !== 'all' || vehicleTypeFilter !== 'all'}
        showBranchFilter={false}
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
      />
      {!validDateRange ? (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          मिति दायरा मान्य छैन। सुरु मिति अन्तिम मितिभन्दा पछाडि हुन मिल्दैन।
        </p>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm" aria-label="सवारी वर्गअनुसार आम्दानी विवरण">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-base font-semibold">मासिक आम्दानी विवरण</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">फिल्टरसँग मिल्ने रसिद: {isLoading || error ? '—' : toNepaliDigits(searchedRows.length)}</p>
          </div>
          <span className="rounded-full bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
            पृष्ठ {toNepaliDigits(currentPage)} / {toNepaliDigits(pageCount)}
          </span>
        </div>
        <div className="border-b border-border/70 px-4 py-3">
          <ReportSearchBar
            id="vehicle-category-report-search"
            value={tableSearch}
            onChange={(value) => {
              setTableSearch(value);
              setPage(1);
            }}
            placeholder="गाडी नं., रसिद नं., धनीको नाम, रुट परमिट वा रकम खोज्नुहोस्..."
            totalCount={searchedRows.length}
            exactMatchCount={exactMatchRowIds.size}
            isLoading={isLoading || Boolean(error)}
            countLabel="फिल्टरसँग मिल्ने रसिद"
          />
        </div>
        <Table aria-label="सवारी वर्गअनुसार मासिक आम्दानी रिपोर्ट" className="min-w-[1900px]">
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead className="w-14 text-center">सि.नं.</TableHead>
                <TableHead className="min-w-32">गाडी नं.</TableHead>
                <TableHead className="min-w-32">सवारी प्रकार</TableHead>
                <TableHead className="min-w-28">रुट परमिट</TableHead>
                <TableHead className="min-w-36">रुट परमिट म्याद समाप्ति मिति</TableHead>
                <TableHead className="min-w-48">धनीको नाम</TableHead>
                <TableHead className="min-w-36">कैफियत</TableHead>
                <TableHead className="min-w-32">रसिद नं.</TableHead>
                <TableHead className="min-w-32 text-right">सदस्यताबाट</TableHead>
                <TableHead className="min-w-32 text-right">अन्य आम्दानी</TableHead>
                <TableHead className="min-w-32 text-right">जम्मा</TableHead>
                <TableHead className="min-w-24 text-center">अवधि महिना</TableHead>
                <TableHead className="min-w-28">भुक्तानी तरिका</TableHead>
                <TableHead className="min-w-32">का. मिति</TableHead>
                <TableHead className="min-w-32">देखि</TableHead>
                <TableHead className="min-w-32">सम्म</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={16} className="h-36 text-center text-sm text-muted-foreground">रिपोर्ट विवरण लोड हुँदैछ...</TableCell></TableRow>
              ) : error ? (
                <TableRow><TableCell colSpan={16} className="h-36 text-center text-sm text-destructive">रिपोर्ट लोड भएन। माथिको पुनः प्रयास विकल्प प्रयोग गर्नुहोस्।</TableCell></TableRow>
              ) : pageRows.length === 0 ? (
                <TableRow><TableCell colSpan={16} className="h-36 text-center text-sm text-muted-foreground">छानिएका फिल्टरसँग मिल्ने विवरण भेटिएन।</TableCell></TableRow>
              ) : (
                pageRows.map((row, index) => (
                  <TableRow
                    key={row.receipt.id}
                    className={exactMatchRowIds.has(row.receipt.id)
                      ? 'report-exact-row-blink'
                      : index % 2 === 1 ? 'bg-muted/20' : undefined}
                  >
                    <TableCell className="text-center tabular-nums">{toNepaliDigits((currentPage - 1) * pageSize + index + 1)}</TableCell>
                    <TableCell className="font-medium">
                      <ReportHighlightText text={row.receipt.vehicleNumber} query={tableSearch} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <ReportHighlightText text={row.vehicleType} query={tableSearch} />
                    </TableCell>
                    <TableCell>
                      <ReportHighlightText text={row.route} query={tableSearch} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <ReportHighlightText text={row.routePermitExpiry === '—' ? '—' : formatReportDate(row.routePermitExpiry)} query={tableSearch} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {row.operatorName ? (
                        <span className="block text-xs text-muted-foreground">
                          संचालक: <ReportHighlightText text={row.operatorName} query={tableSearch} />
                        </span>
                      ) : null}
                      <span className="block text-xs">
                        धनीको नाम: <ReportHighlightText text={row.ownerName} query={tableSearch} />
                      </span>
                    </TableCell>
                    <TableCell className="max-w-48 truncate" title={row.receipt.bill.content.note}>
                      <ReportHighlightText text={row.receipt.bill.content.note || '—'} query={tableSearch} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <ReportHighlightText text={toNepaliDigits(row.receipt.receiptNumber)} query={tableSearch} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <ReportHighlightText text={formatReportAmount(row.membershipIncome)} query={tableSearch} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <ReportHighlightText text={formatReportAmount(row.otherIncome)} query={tableSearch} />
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      <ReportHighlightText text={formatReportAmount(row.total)} query={tableSearch} />
                    </TableCell>
                    <TableCell className="text-center tabular-nums">{row.receipt.bill.content.billingMonths ? toNepaliDigits(row.receipt.bill.content.billingMonths) : '—'}</TableCell>
                    <TableCell>
                      <ReportHighlightText text={row.receipt.paymentMethod || '—'} query={tableSearch} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <ReportHighlightText text={formatReportDate(row.receipt.billingDate)} query={tableSearch} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <ReportHighlightText text={formatReportDate(row.receipt.bill.content.periodStart)} query={tableSearch} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <ReportHighlightText text={formatReportDate(row.receipt.bill.content.periodEnd)} query={tableSearch} />
                    </TableCell>
                  </TableRow>
                ))
              )}
              {!isLoading && !error && searchedRows.length > 0 ? (
                <>
                  <TableRow className="bg-muted/70 font-semibold">
                    <TableCell colSpan={8}>यस पृष्ठको जम्मा</TableCell>
                    <TableCell className="text-right tabular-nums">{formatReportAmount(pageTotals.membership)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatReportAmount(pageTotals.other)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatReportAmount(pageTotals.total)}</TableCell>
                    <TableCell colSpan={5} className="text-center">—</TableCell>
                  </TableRow>
                  <TableRow className="bg-primary/5 font-semibold text-primary">
                    <TableCell colSpan={8}>छानिएका सबै रेकर्डको जम्मा</TableCell>
                    <TableCell className="text-right tabular-nums">{formatReportAmount(filteredTotals.membership)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatReportAmount(filteredTotals.other)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatReportAmount(filteredTotals.total)}</TableCell>
                    <TableCell colSpan={5} className="text-center">—</TableCell>
                  </TableRow>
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
          pageSizeSelectId="vehicle-report-page-size"
          labels={{ ariaLabel: 'रिपोर्ट पृष्ठहरू' }}
        />
      </section>
    </section>
  );
}
