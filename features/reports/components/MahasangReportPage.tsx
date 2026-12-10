'use client';

import { useMemo, useState } from 'react';
import type { DataTableColumn } from '@/components/data-tables/DataTable';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useBillingRules } from '@/features/billing-rules/hooks/useBillingRules';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import { getMemberOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import {
  fetchAllServerReportRows,
  fetchServerMahasangReport,
  type ServerReportQueryParams,
} from '@/features/reports/api/reports-v1.api';
import { MahasangReportColumnMenu } from '@/features/reports/components/MahasangReportColumnMenu';
import { ReportDataTable } from '@/features/reports/components/ReportDataTable';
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
import { formatReportAmount, formatReportDate, resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { buildMahasangRows, sortMahasangReportRows } from '@/features/reports/utils/summary-reports';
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
  const unique: MahasangReportRow[] = [];
  for (const row of rows) {
    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);
    unique.push(row);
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
    branchName: readServerText(rec, ['branchName', 'branch']),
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
  const { isProjectedApiEnabled } = useBootstrapContext();
  const branchesQuery = useBranches();
  const usersQuery = useUsers();
  const billingRules = useBillingRules();
  const vehicleTypesQuery = useVehicleTypes();
  const mahasangSettings = useMahasangReportSettings();
  const branchScope = useReportBranchScope();

  const { filters, updateFilter, clearFilters, isFiltered } = useIncomeReportFilters();
  const reportFilters = useMemo(() => ({
    ...filters,
    user: 'all',
    ...(branchScope.isAssignedBranchUser ? { branch: 'all' } : {}),
  }), [branchScope.isAssignedBranchUser, filters]);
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
      : filters.branch === 'all' ? '' : filters.branch,
  );
  const { visibleColumns, applyColumns } = useMahasangReportColumns();
  const validDateRange = hasValidIncomeReportDateRange(filters);

  const serverQueryParams: ServerReportQueryParams = useMemo(() => ({
    page: 1,
    pageSize: 500,
    fiscalYear: filters.fiscalYear !== 'all' ? filters.fiscalYear : undefined,
    branch: branchScope.isAssignedBranchUser
      ? branchScope.branchId
      : filters.branch !== 'all' ? filters.branch : undefined,
    billType: filters.billType !== 'all' ? filters.billType : undefined,
    feeHead: filters.feeHead !== 'all' ? filters.feeHead : undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    dateBasis: filters.dateBasis,
    vehicleTypes: selectedVehicleTypes.length > 0 ? selectedVehicleTypes : undefined,
  }), [branchScope.branchId, branchScope.isAssignedBranchUser, filters, selectedVehicleTypes]);

  const waitForMahasangSettings = mahasangSettings.isLoading && selectedVehicleTypesOverride === null;
  const filterOptionsQuery = useReportFilterOptions(isProjectedApiEnabled);
  const serverQuery = useServerMahasangReport(
    serverQueryParams,
    isProjectedApiEnabled && validDateRange && branchScope.status === 'ready' && !waitForMahasangSettings,
  );

  const serverRows = useMemo(
    () => sortMahasangReportRows(
      dedupeMahasangReportRowsById(
        (serverQuery.data?.rows ?? [])
          .map((entry, idx) => normalizeServerMahasangRow(entry, idx))
          .filter((entry): entry is MahasangReportRow => entry !== null)
          .filter((entry) => branchScope.matchesBranch(entry.branchId, entry.branchName)),
      ),
      filters.dateBasis,
    ),
    [branchScope, filters.dateBasis, serverQuery.data?.rows],
  );
  const canUseServerRows = Boolean(
    isProjectedApiEnabled
    && branchScope.status === 'ready'
    && !waitForMahasangSettings
    && serverQuery.data
    && !serverQuery.isError
    && (serverQuery.data.rows.length === 0 || serverRows.length > 0),
  );
  const shouldRunLegacy = !isProjectedApiEnabled
    || (!waitForMahasangSettings && !serverQuery.isLoading && (!serverQuery.data || serverQuery.isError || !canUseServerRows));

  const { records, isLoading: legacyLoading, error: legacyError } = useReceipts({
    enabled: shouldRunLegacy && branchScope.status === 'ready',
  });
  const vehiclesQuery = useMemberVehicleResourceList(shouldRunLegacy && branchScope.status === 'ready');
  const scopedRecords = useMemo(
    () => records.filter((receipt) => branchScope.matchesReceipt(receipt)),
    [branchScope, records],
  );

  const filterOptions = useMemo(() => {
    const legacyOptions = buildMahasangFilterOptions({
      receipts: scopedRecords,
      systemBranches: branchesQuery.records,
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
    return {
      fiscalYears: filterOptionsQuery.data.fiscalYears.length > 0 ? filterOptionsQuery.data.fiscalYears : legacyOptions.fiscalYears,
      branches: filterOptionsQuery.data.branches.length > 0 ? filterOptionsQuery.data.branches : legacyOptions.branches,
      feeHeads: filterOptionsQuery.data.feeHeads.length > 0
        ? filterOptionsQuery.data.feeHeads.map((title) => ({ value: title, label: title }))
        : legacyOptions.feeHeads,
      vehicleTypes: filterOptionsQuery.data.vehicleTypes.length > 0 ? filterOptionsQuery.data.vehicleTypes : legacyOptions.vehicleTypes,
    };
  }, [
    authUser,
    billingRules.config.feeHeads,
    billingRules.config.fiscalYears,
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
        : buildMahasangRows(filteredReceipts, vehiclesQuery.data ?? [], { dateBasis: filters.dateBasis })
    ),
    [canUseServerRows, filteredReceipts, filters.dateBasis, serverRows, vehiclesQuery.data],
  );

  const error = canUseServerRows
    ? (serverQuery.error instanceof Error ? serverQuery.error.message : branchScope.message ?? null)
    : branchScope.message ?? legacyError;
  const isLoading = branchScope.isLoading || waitForMahasangSettings || (canUseServerRows
    ? serverQuery.isLoading
    : ((isProjectedApiEnabled && serverQuery.isLoading) || legacyLoading));

  const columns = useMemo<DataTableColumn<MahasangReportRow>[]>(() => {
    const allColumns: Record<MahasangReportColumnId, DataTableColumn<MahasangReportRow>> = {
      vehicleNumber: { id: 'vehicleNumber', header: 'गाडी नं.', cell: (row) => <ReportHighlightText text={row.vehicleNumber} query={tableSearch} /> },
      finalDigits: { id: 'finalDigits', header: 'अन्तिम अङ्क', cell: (row) => <ReportHighlightText text={toEnglishDigits(row.finalDigits || '') || '—'} query={tableSearch} /> },
      previousVehicleNumber: { id: 'previousVehicleNumber', header: 'पुरानो गाडी नं.', cell: (row) => <ReportHighlightText text={row.previousVehicleNumber} query={tableSearch} /> },
      vehicleType: { id: 'vehicleType', header: 'सवारी प्रकार', cell: (row) => <ReportHighlightText text={row.vehicleType} query={tableSearch} /> },
      ownerName: {
        id: 'ownerName',
        header: 'धनीको नाम',
        cell: (row) => (
          <div className="space-y-0.5">
            {getMemberOwnerDisplayLines(row.ownerName, row.operatorName).map((line) => (
              <p key={`${line.label}-${line.name}`} className="text-xs">
                {line.label ? <span className="text-muted-foreground">{line.label}</span> : null}
                {line.label ? ' ' : ''}<span className="font-medium"><ReportHighlightText text={line.name} query={tableSearch} />{line.suffix}</span>
              </p>
            ))}
          </div>
        ),
      },
      ownerPhone: { id: 'ownerPhone', header: 'धनीको फोन', cell: (row) => <ReportHighlightText text={row.ownerPhone} query={tableSearch} /> },
      note: { id: 'note', header: 'कैफियत', cell: (row) => <ReportHighlightText text={row.note} query={tableSearch} /> },
      receiptNumber: { id: 'receiptNumber', header: 'रसिद नं.', cell: (row) => <ReportHighlightText text={toNepaliDigits(row.receiptNumber)} query={tableSearch} /> },
      membershipIncome: { id: 'membershipIncome', header: 'सदस्यताबाट', cell: (row) => <ReportHighlightText text={formatReportAmount(row.membershipIncome)} query={tableSearch} /> },
      otherIncome: { id: 'otherIncome', header: 'अन्य आम्दानी', cell: (row) => <ReportHighlightText text={formatReportAmount(row.otherIncome)} query={tableSearch} /> },
      total: { id: 'total', header: 'जम्मा', cell: (row) => <ReportHighlightText text={formatReportAmount(row.total)} query={tableSearch} /> },
      periodMonths: { id: 'periodMonths', header: 'अवधि महिना', cell: (row) => <ReportHighlightText text={toNepaliDigits(row.periodMonths)} query={tableSearch} /> },
      paymentMethod: { id: 'paymentMethod', header: 'भुक्तानी तरिका', cell: (row) => <ReportHighlightText text={row.paymentMethod} query={tableSearch} /> },
      billingDate: { id: 'billingDate', header: 'का. मिति', cell: (row) => <ReportHighlightText text={formatReportDate(row.billingDate)} query={tableSearch} /> },
      periodStart: { id: 'periodStart', header: 'देखि', cell: (row) => <ReportHighlightText text={formatReportDate(row.periodStart)} query={tableSearch} /> },
      periodEnd: { id: 'periodEnd', header: 'सम्म', cell: (row) => <ReportHighlightText text={formatReportDate(row.periodEnd)} query={tableSearch} /> },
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
        (await fetchAllServerReportRows(fetchServerMahasangReport, serverQueryParams))
          .map((entry, idx) => normalizeServerMahasangRow(entry, idx))
          .filter((entry): entry is MahasangReportRow => entry !== null)
          .filter((entry) => branchScope.matchesBranch(entry.branchId, entry.branchName)),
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

  const hasAnyFilterApplied = isFiltered || selectedVehicleTypes.length > 0;
  const handleClearFilters = () => {
    clearFilters();
    setSelectedVehicleTypesOverride([]);
  };

  return (
    <section className="space-y-4 pb-8">
      <ReportPageShell
        title="महासंघ रिपोर्ट"
        description="वित्तीय वर्ष, शाखा, आम्दानी शीर्षक, सवारी प्रकार र मितिअनुसार सवारी बिल कारोबार, धनी/संचालक विवरण र आम्दानी हेर्नुहोस्।"
        details={header.details}
        detailsError={header.error}
        includeHeaderDetails={includeHeader}
        onIncludeHeaderDetailsChange={setIncludeHeader}
        onExportCsv={() => void exportCsv()}
        onExportPdf={() => void exportPdf()}
        isExportingPdf={isExportingPdf}
        exportDisabled={isTableLoading || Boolean(error) || rows.length === 0}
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
        filters={filters}
        fiscalYears={filterOptions.fiscalYears}
        branches={filterOptions.branches}
        feeHeads={filterOptions.feeHeads}
        vehicleTypes={filterOptions.vehicleTypes}
        selectedVehicleTypes={selectedVehicleTypes}
        vehicleTypeGroups={mahasangSettings.settings?.vehicleTypeGroups ?? []}
        defaultVehicleTypes={defaultVehicleTypes}
        showBranchFilter={!branchScope.isAssignedBranchUser}
        onVehicleTypesChange={setSelectedVehicleTypesOverride}
        isFiltered={hasAnyFilterApplied}
        onUpdate={updateFilter}
        onClear={handleClearFilters}
      />

      {!validDateRange ? (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          मिति दायरा मान्य छैन। सुरु मिति अन्तिम मितिभन्दा पछाडि हुन मिल्दैन।
        </p>
      ) : null}

      <section className="rounded-xl border border-border/80 bg-card p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">महासंघ कारोबार विवरण</h2>
            <p className="mt-1 text-xs text-muted-foreground">सि.नं. सधैँ देखिन्छ। मिलान अभिलेखमा भएको पुरानो गाडी नम्बर पनि देखाइन्छ।</p>
          </div>
          <MahasangReportColumnMenu visibleColumns={visibleColumns} onApply={applyColumns} />
        </div>
        <ReportDataTable
          rows={rows}
          columns={columns}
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
