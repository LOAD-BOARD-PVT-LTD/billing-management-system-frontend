'use client';

import { useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  MessageSquare,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useOrganization } from '@/contexts/organization-context';
import { exportReportExcel, exportReportPdf, type ReportExportTemplate } from '@/shared/report-export';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useAuth } from '@/contexts/auth-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useMemberVehicles } from '@/features/members/hooks/use-member-vehicles';
import {
  fetchSmsTemplatesV1,
  sendBulkSmsV1,
  type BulkSmsV1Payload,
} from '@/features/notifications/api/sms-v1.api';
import { useCan } from '@/features/permissions/hooks/useCan';
import { isAdminOrSuperAdminRole } from '@/features/permissions/utils/normalize-permissions';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import { buildReportBranchOptions } from '@/features/reports/utils/report-filter-options';
import { resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import {
  ArrearsDetailDialog,
  ArrearsReceiptDialog,
  ArrearsSmsDialog,
} from '@/features/vehicle/compliance/components/ArrearsActionModals';
import { VehicleComplianceFilters } from '@/features/vehicle/compliance/components/VehicleComplianceFilters';
import { useArrearsRuleSettings } from '@/features/vehicle/compliance/hooks/useArrearsRuleSettings';
import { usePageTqmsCompliance } from '@/features/vehicle/compliance/hooks/usePageTqmsCompliance';
import {
  DEFAULT_ARREARS_FILTERS,
  matchesUnpaidAge,
  matchesVehicleTypes,
  normalizeComplianceDate,
  type ArrearsFiltersState,
} from '@/features/vehicle/compliance/utils/arrears-filters';
import {
  getArrearsListRows,
  matchesArrearsBranch,
  type ArrearsListRow,
  type ArrearsView,
} from '@/features/vehicle/compliance/utils/arrears-list';
import {
  collectArrearsVehicleTypeOptions,
  DOCUMENT_STATUS_LABELS,
  formatArrearsDateBs,
  formatArrearsReceiptNumber,
  getArrearsOwnerDisplayLines,
  getDocumentComplianceStatus,
  getDocumentDetailColumnMeta,
  getDocumentDetailDisplay,
  mergeArrearsRowWithTqmsDetails,
  resolveDocumentPeriodForRow,
  sortArrearsRows,
  type ArrearsSortColumn,
  type ArrearsSortDirection,
  type DocumentComplianceStatus,
  type DocumentViewKey,
} from '@/features/vehicle/compliance/utils/arrears-table-helpers';
import { useVehicleComplianceProjectedList } from '@/features/vehicle/hooks/useVehiclesProjected';
import { useTqmsVehicleTypes } from '@/features/vehicle/mappings/tqms-vehicle-type/hooks/useTqmsVehicleTypes';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { smsKeys } from '@/lib/query/query-keys';
import { getNepaliFiscalYear } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { toNepaliDigits } from '@/utils/numbers';

const DOCUMENT_OPTIONS = [
  { value: 'insurance', label: 'बीमा' },
  { value: 'bluebook', label: 'ब्लुबुक' },
  { value: 'checkPass', label: 'जाँचपास' },
  { value: 'routePermit', label: 'रुट परमिट' },
] as const;

const VIEW_OPTIONS: { value: ArrearsView; label: string }[] = [
  { value: 'membership', label: 'सदस्यता' },
  { value: 'neverBilled', label: 'कहिल्यै बिल नतिरेको' },
  { value: 'paidExpired', label: 'तिरेको तर म्याद सकिएको' },
  { value: 'monthlyPaid', label: 'मासिक तिरेको' },
  ...DOCUMENT_OPTIONS,
];

function DocumentStatusBadge({ status }: { status: DocumentComplianceStatus }) {
  const pillClassName =
    status === 'valid'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : status === 'expired'
        ? 'border-destructive/20 bg-destructive/10 text-destructive'
        : 'border-border/70 bg-muted text-muted-foreground';

  return (
    <Badge
      variant="outline"
      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${pillClassName}`}
    >
      {DOCUMENT_STATUS_LABELS[status]}
    </Badge>
  );
}

function SortableHeaderButton({
  label,
  column,
  activeColumn,
  direction,
  onToggle,
}: {
  label: string;
  column: ArrearsSortColumn;
  activeColumn: ArrearsSortColumn;
  direction: ArrearsSortDirection;
  onToggle: (column: ArrearsSortColumn) => void;
}) {
  const isActive = activeColumn === column;
  const Icon = isActive
    ? direction === 'asc'
      ? ArrowUp
      : ArrowDown
    : ArrowUpDown;

  return (
    <button
      type="button"
      onClick={() => onToggle(column)}
      className="inline-flex items-center gap-1 text-left font-medium text-foreground/90 transition-colors hover:text-foreground"
    >
      <span>{label}</span>
      <Icon
        aria-hidden="true"
        className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-foreground' : 'text-muted-foreground/70'}`}
      />
    </button>
  );
}

function downloadArrearsReport(
  format: 'excel' | 'pdf',
  rows: ArrearsListRow[],
  view: ArrearsView,
  organizationName: string,
  documentKey: DocumentViewKey | null,
) {
  const detailMeta = documentKey ? getDocumentDetailColumnMeta(documentKey) : null;
  const viewLabel = VIEW_OPTIONS.find((option) => option.value === view)?.label ?? 'सदस्यता';
  const baseColumns: ReportExportTemplate<ArrearsListRow>['columns'] = [
    { id: 'serial', label: 'क्र.सं.', width: 32, align: 'center', pdfValue: (_r, i) => toNepaliDigits(i + 1), excelValue: (_r, i) => i + 1 },
    { id: 'vehicleNumber', label: 'सवारी नम्बर', width: 85, pdfValue: (r) => r.vehicleNumber || '-' },
    {
      id: 'finalDigits',
      label: 'अन्तिम अंक',
      width: 44,
      align: 'center',
      pdfValue: (r) => resolveVehicleFinalDigits(r.vehicleNumber) || '-',
      excelValue: (r) => resolveVehicleFinalDigits(r.vehicleNumber) || '-',
    },
    { id: 'vehicleType', label: 'सवारी प्रकार', width: 65, pdfValue: (r) => r.vehicleType || '-' },
    { id: 'ownerName', label: 'धनीको नाम', width: 100, pdfValue: (r) => r.ownerName || '-' },
    { id: 'operatorName', label: 'संचालक', width: 95, pdfValue: (r) => r.operatorName || '-' },
    { id: 'phone', label: 'फोन नम्बर', width: 65, pdfValue: (r) => r.phone || '-' },
  ];

  const includeDocumentDetailColumn = Boolean(
    documentKey && documentKey !== 'bluebook' && documentKey !== 'checkPass',
  );
  const trailingColumns: ReportExportTemplate<ArrearsListRow>['columns'] = documentKey && detailMeta
    ? [
        {
          id: 'expiryDate',
          label: 'म्याद मिति',
          width: 65,
          align: 'center',
          pdfValue: (r) => {
            const period = resolveDocumentPeriodForRow(r, documentKey);
            return formatArrearsDateBs(period?.expiryBs || period?.expiryAd || r.expiryDate);
          },
        },
        ...(includeDocumentDetailColumn
          ? [{
              id: 'documentDetail',
              label: detailMeta.header,
              width: 95,
              pdfValue: (r: ArrearsListRow) => {
                const period = resolveDocumentPeriodForRow(r, documentKey);
                return getDocumentDetailDisplay(period, documentKey).primary;
              },
            }]
          : []),
        {
          id: 'status',
          label: 'स्थिति',
          width: 55,
          align: 'center',
          pdfValue: (r) => {
            const period = resolveDocumentPeriodForRow(r, documentKey);
            return DOCUMENT_STATUS_LABELS[getDocumentComplianceStatus(period, r.documentStatus)];
          },
        },
      ]
    : [
        { id: 'receiptNumber', label: 'अन्तिम बिल नं.', width: 60, pdfValue: (r) => formatArrearsReceiptNumber(r.receiptNumber) },
        { id: 'billingDate', label: 'अन्तिम बिल मिति', width: 65, align: 'center', pdfValue: (r) => formatArrearsDateBs(r.billingDate) },
        { id: 'expiryDate', label: 'सम्म मिति', width: 65, align: 'center', pdfValue: (r) => formatArrearsDateBs(r.expiryDate) },
      ];

  const template: ReportExportTemplate<ArrearsListRow> = {
    id: `bakyauda-myad-${view}`,
    filename: `bakyauda-myad-${view}`,
    sheetName: 'बक्यौता म्याद सूची',
    orientation: 'landscape',
    header: {
      organizationName,
      title: `बक्यौता / म्याद समाप्त सवारी सूची (${viewLabel})`,
    },
    columns: [...baseColumns, ...trailingColumns],
    summaryFooter: (list) => [{ label: `जम्मा सवारी: ${toNepaliDigits(list.length)} वटा` }],
  };

  if (format === 'pdf') {
    exportReportPdf(template, rows);
    return;
  }
  exportReportExcel(template, rows);
}

function parseArrearsView(raw: string): ArrearsView {
  return VIEW_OPTIONS.some((option) => option.value === raw) ? (raw as ArrearsView) : 'membership';
}

function filterDocumentViewRows(options: {
  rows: ArrearsListRow[];
  documentKey: DocumentViewKey | null;
  filters: Pick<ArrearsFiltersState, 'statusFilter' | 'dateFrom' | 'dateTo' | 'unpaidAge'>;
  loadingVehicles: Set<string>;
  useProjected: boolean;
  skipLoadingRows: boolean;
}): ArrearsListRow[] {
  const { rows, documentKey, filters, loadingVehicles, useProjected, skipLoadingRows } = options;
  return rows.filter((row) => {
    if (!documentKey) return true;
    if (useProjected && row.complianceHydrated) {
      return true;
    }
    const isLoadingRow = skipLoadingRows && loadingVehicles.has(row.vehicleNumber.trim());
    if (useProjected && isLoadingRow) {
      return true;
    }
    if (!useProjected && isLoadingRow && filters.statusFilter !== 'all') {
      return false;
    }
    const period = resolveDocumentPeriodForRow(row, documentKey);
    if (filters.statusFilter !== 'all' && getDocumentComplianceStatus(period, row.documentStatus) !== filters.statusFilter) {
      return false;
    }
    const rawExpiry = period?.expiryAd || period?.expiryBs || row.expiryDate;
    if (filters.dateFrom || filters.dateTo) {
      const normalizedExpiry = normalizeComplianceDate(rawExpiry);
      if (!normalizedExpiry) return false;
      if (filters.dateFrom && normalizedExpiry < filters.dateFrom) return false;
      if (filters.dateTo && normalizedExpiry > filters.dateTo) return false;
    }
    if (filters.unpaidAge !== 'all' && !matchesUnpaidAge(rawExpiry, filters.unpaidAge)) {
      return false;
    }
    return true;
  });
}

export function VehicleCompliancePage() {
  const pathname = usePathname();
  const { toast } = useToast();
  const { user: authUser } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const { organization } = useOrganization();
  const branchesQuery = useBranches({ requireCompleteDetails: false });
  const arrearsSettingsQuery = useArrearsRuleSettings();
  const canManageSms = useCan('SettingResource', 'MANAGE_SMS') || isAdminOrSuperAdminRole(authUser?.role);
  const isUnpaidListRoute = !pathname || pathname === '/dashboard/unpaid-list' || pathname.startsWith('/dashboard/unpaid-list/');

  const { state: queryState, setQueryValues } = useUrlQueryState({
    view: 'membership',
    page: '1',
    pageSize: String(DEFAULT_PAGE_SIZE),
  });
  const viewType = parseArrearsView(queryState.view);
  const setViewType = (nextView: ArrearsView) => setQueryValues({ view: nextView, page: '1' });
  const page = Math.max(1, Number.parseInt(queryState.page, 10) || 1);
  const setPage = (nextPage: number) => {
    setSelectedKeys(new Set());
    setBulkSmsConfirmOpen(false);
    setQueryValues({ page: String(Math.max(1, nextPage)) });
  };
  const pageSize = Math.max(1, Number.parseInt(queryState.pageSize, 10) || DEFAULT_PAGE_SIZE);
  const setPageSize = (nextSize: number) => {
    setSelectedKeys(new Set());
    setBulkSmsConfirmOpen(false);
    setQueryValues({ pageSize: String(Math.max(1, nextSize)), page: '1' });
  };

  const [filters, setFilters] = useState(DEFAULT_ARREARS_FILTERS);
  const [sortColumn, setSortColumn] = useState<ArrearsSortColumn>('vehicleNumber');
  const [sortDirection, setSortDirection] = useState<ArrearsSortDirection>('asc');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [selectedBulkTemplateId, setSelectedBulkTemplateId] = useState('');
  const [bulkSmsConfirmOpen, setBulkSmsConfirmOpen] = useState(false);
  const [detailRow, setDetailRow] = useState<ArrearsListRow | null>(null);
  const [receiptRow, setReceiptRow] = useState<ArrearsListRow | null>(null);
  const [smsRows, setSmsRows] = useState<ArrearsListRow[] | null>(null);

  const debouncedSearch = useDebouncedValue(filters.search, 300);
  const isDocumentView = ['insurance', 'bluebook', 'routePermit', 'checkPass'].includes(viewType);
  const isRuleDrivenView = viewType === 'paidExpired' || viewType === 'monthlyPaid';
  const documentKey = isDocumentView ? (viewType as DocumentViewKey) : null;
  const listRuleDisabled =
    (viewType === 'paidExpired' && (
      !arrearsSettingsQuery.settings?.paidExpired.enabled
      || (!arrearsSettingsQuery.settings?.paidExpired.feeHeadId && !arrearsSettingsQuery.settings?.paidExpired.billingRuleId)
    ))
    || (viewType === 'monthlyPaid' && (
      !arrearsSettingsQuery.settings?.monthlyPaid.enabled
      || (!arrearsSettingsQuery.settings?.monthlyPaid.feeHeadId && !arrearsSettingsQuery.settings?.monthlyPaid.billingRuleId)
      || !arrearsSettingsQuery.settings?.monthlyPaid.fiscalYear
    ));

  const projectedQuery = useVehicleComplianceProjectedList({
    view: viewType,
    branch: filters.branch !== 'all' ? filters.branch : undefined,
    complianceStatus: isDocumentView && filters.statusFilter !== 'all' ? filters.statusFilter : undefined,
    overdueAge: filters.unpaidAge !== 'all' ? filters.unpaidAge : undefined,
    phoneFilter: filters.phoneFilter !== 'all' ? filters.phoneFilter : undefined,
    vehicleType: filters.vehicleTypes.length === 1 ? filters.vehicleTypes[0] : undefined,
    ...(filters.vehicleTypes.length > 1 ? { vehicleTypes: filters.vehicleTypes.join(',') } : {}),
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    search: debouncedSearch.trim() || undefined,
    sortBy: sortColumn,
    sortOrder: sortDirection,
    page,
    pageSize,
  }, isProjectedApiEnabled && !(isRuleDrivenView && !arrearsSettingsQuery.isLoading && listRuleDisabled));
  const isStaleProjectedView = Boolean(
    projectedQuery.isPlaceholderData
    || (projectedQuery.data?.view && projectedQuery.data.view !== viewType),
  );
  const useProjected = Boolean(isProjectedApiEnabled && projectedQuery.data);
  const shouldRunLegacy = !bootstrapLoading
    && (!isProjectedApiEnabled || (!projectedQuery.isLoading && !projectedQuery.data))
    && (!isRuleDrivenView || (!arrearsSettingsQuery.isLoading && !listRuleDisabled));

  const {
    vehicles,
    branchFilter,
    isLoading: legacyLoading,
    isRefreshing: legacyRefreshing,
    lastSyncedAt,
    error: legacyError,
    reload: legacyReload,
  } = useMemberVehicles(shouldRunLegacy);
  const rawBootstrapBranchId = bootstrap?.user?.branchId ?? bootstrap?.user?.branch_id;
  const bootstrapBranchId = typeof rawBootstrapBranchId === 'string' || typeof rawBootstrapBranchId === 'number'
    ? String(rawBootstrapBranchId).trim()
    : '';
  const usersQuery = useUsers({
    enabled: shouldRunLegacy && !authUser?.branchId?.trim() && !bootstrapBranchId,
  });
  const needsTqmsVehicleTypes = shouldRunLegacy
    || Boolean(projectedQuery.isFetched && !projectedQuery.isFetching && !(projectedQuery.data?.vehicleTypes?.length));
  const tqmsVehicleTypesQuery = useTqmsVehicleTypes(needsTqmsVehicleTypes);
  const receiptsQuery = useReceipts({ enabled: shouldRunLegacy });

  const scopedVehicles = vehicles;
  const isLoadingList = useProjected
    ? ((projectedQuery.isLoading && !projectedQuery.data) || arrearsSettingsQuery.isLoading)
    : ((isProjectedApiEnabled && projectedQuery.isLoading)
      || arrearsSettingsQuery.isLoading
      || (shouldRunLegacy && (legacyLoading || receiptsQuery.isLoading)));
  const isRefreshingList = useProjected ? projectedQuery.isFetching : legacyRefreshing;
  const reloadList = useProjected ? () => projectedQuery.refetch() : legacyReload;
  const combinedError = useProjected
    ? ((projectedQuery.error instanceof Error ? projectedQuery.error.message : null) || arrearsSettingsQuery.error)
    : (legacyError || receiptsQuery.error || arrearsSettingsQuery.error);

  const vehicleTypes = useMemo(
    () => collectArrearsVehicleTypeOptions({
      tqmsVehicleTypes: tqmsVehicleTypesQuery.data,
      projectedVehicleTypes: projectedQuery.data?.vehicleTypes,
      rows: projectedQuery.data?.rows,
      legacyVehicles: scopedVehicles,
      selectedVehicleTypes: filters.vehicleTypes,
    }),
    [
      filters.vehicleTypes,
      projectedQuery.data?.rows,
      projectedQuery.data?.vehicleTypes,
      scopedVehicles,
      tqmsVehicleTypesQuery.data,
    ],
  );
  const branches = useMemo(
    () => buildReportBranchOptions({
      receipts: receiptsQuery.records,
      systemBranches: branchesQuery.records,
      authUser,
      systemUsers: usersQuery.records,
    }),
    [authUser, branchesQuery.records, receiptsQuery.records, usersQuery.records],
  );

  const listRows = useMemo(() => (shouldRunLegacy
    ? getArrearsListRows({
        view: viewType,
        vehicles: scopedVehicles,
        receipts: receiptsQuery.records,
        paidExpiredFeeHeadId: arrearsSettingsQuery.settings?.paidExpired.feeHeadId ?? '',
        paidExpiredRuleId: arrearsSettingsQuery.settings?.paidExpired.billingRuleId ?? '',
        monthlyFiscalYear: arrearsSettingsQuery.settings?.monthlyPaid.fiscalYear ?? '',
        monthlyFeeHeadId: arrearsSettingsQuery.settings?.monthlyPaid.feeHeadId ?? '',
        monthlyRuleId: arrearsSettingsQuery.settings?.monthlyPaid.billingRuleId ?? '',
        branchFilter,
      })
    : []), [
    arrearsSettingsQuery.settings,
    branchFilter,
    receiptsQuery.records,
    scopedVehicles,
    shouldRunLegacy,
    viewType,
  ]);

  const filteredRows = useMemo(() => {
    if (useProjected && projectedQuery.data) {
      let projectedRows = projectedQuery.data.rows;
      if (viewType === 'membership') {
        projectedRows = projectedRows.filter((row) => Boolean(
          row.receiptId || row.receiptNumber.trim() || row.billingDate.trim() || row.totalAmount !== undefined,
        ));
      }
      if (filters.vehicleTypes.length > 0) {
        projectedRows = projectedRows.filter((row) => matchesVehicleTypes(row.vehicleType, filters.vehicleTypes));
      }
      return sortArrearsRows(projectedRows, sortColumn, sortDirection);
    }
    const term = filters.search.trim().toLocaleLowerCase();
    const matched = listRows
      .filter((row) => !term || [
        row.vehicleNumber,
        row.vehicleType,
        row.ownerName,
        row.operatorName,
        row.phone,
        row.receiptNumber,
      ].join(' ').toLocaleLowerCase().includes(term))
      .filter((row) => matchesVehicleTypes(row.vehicleType, filters.vehicleTypes))
      .filter((row) => filters.phoneFilter === 'all' || (filters.phoneFilter === 'hasPhone' ? Boolean(row.phone.trim()) : !row.phone.trim()))
      .filter((row) => matchesArrearsBranch(row.branch, filters.branch))
      .filter((row) => {
        if (isDocumentView || (!filters.dateFrom && !filters.dateTo)) return true;
        const date = normalizeComplianceDate(row.billingDate);
        return Boolean(date) && (!filters.dateFrom || date >= filters.dateFrom) && (!filters.dateTo || date <= filters.dateTo);
      })
      .filter((row) => isDocumentView || matchesUnpaidAge(row.expiryDate, filters.unpaidAge))
      .filter((row) => {
        if (!isDocumentView || filters.statusFilter === 'all' || !documentKey) return true;
        const period = resolveDocumentPeriodForRow(row, documentKey);
        return getDocumentComplianceStatus(period, row.documentStatus) === filters.statusFilter;
      });

    return sortArrearsRows(matched, sortColumn, sortDirection);
  }, [documentKey, filters, isDocumentView, listRows, projectedQuery.data, sortColumn, sortDirection, useProjected, viewType]);

  const totalRowsCount = useProjected && projectedQuery.data ? projectedQuery.data.total : filteredRows.length;
  const pageCount = Math.max(1, Math.ceil(totalRowsCount / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = useMemo(
    () => (
      useProjected && projectedQuery.data
        ? filteredRows
        : filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    ),
    [currentPage, filteredRows, pageSize, projectedQuery.data, useProjected],
  );

  const tqmsCompliance = usePageTqmsCompliance({
    rows: isStaleProjectedView ? [] : pageRows,
    documentKey,
    enabled: isDocumentView && !isLoadingList && !listRuleDisabled && !isStaleProjectedView,
  });

  const displayPageRows = useMemo(() => {
    if (!isDocumentView || !documentKey) {
      return pageRows;
    }

    const hydrated = pageRows.map((row) => (
      mergeArrearsRowWithTqmsDetails(
        row,
        documentKey,
        tqmsCompliance.detailsByVehicle.get(row.vehicleNumber.trim()),
      )
    ));

    const filteredDocRows = filterDocumentViewRows({
      rows: hydrated,
      documentKey,
      filters,
      loadingVehicles: tqmsCompliance.loadingVehicles,
      useProjected,
      skipLoadingRows: true,
    });

    if (sortColumn === 'expiryDate') {
      return sortArrearsRows(filteredDocRows, 'expiryDate', sortDirection);
    }

    return filteredDocRows;
  }, [
    documentKey,
    filters,
    isDocumentView,
    pageRows,
    sortColumn,
    sortDirection,
    tqmsCompliance.detailsByVehicle,
    tqmsCompliance.loadingVehicles,
    useProjected,
  ]);

  const exportRows = useMemo(() => {
    if (!isDocumentView || !documentKey) {
      return filteredRows;
    }

    const hydrated = filteredRows.map((row) => (
      mergeArrearsRowWithTqmsDetails(
        row,
        documentKey,
        tqmsCompliance.detailsByVehicle.get(row.vehicleNumber.trim()),
      )
    ));

    const filteredDocRows = filterDocumentViewRows({
      rows: hydrated,
      documentKey,
      filters,
      loadingVehicles: tqmsCompliance.loadingVehicles,
      useProjected,
      skipLoadingRows: false,
    });

    if (sortColumn === 'expiryDate') {
      return sortArrearsRows(filteredDocRows, 'expiryDate', sortDirection);
    }

    return filteredDocRows;
  }, [
    documentKey,
    filters,
    filteredRows,
    isDocumentView,
    sortColumn,
    sortDirection,
    tqmsCompliance.detailsByVehicle,
    tqmsCompliance.loadingVehicles,
    useProjected,
  ]);

  const toggleSort = (column: ArrearsSortColumn) => {
    if (sortColumn === column) {
      setSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
    setPage(1);
  };

  const allPageSelected = displayPageRows.length > 0 && displayPageRows.every((row) => selectedKeys.has(row.key));

  const toggleAllOnPage = (checked: boolean) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      for (const row of displayPageRows) {
        if (checked) next.add(row.key);
        else next.delete(row.key);
      }
      return next;
    });
  };

  const toggleRowSelection = (rowKey: string, checked: boolean) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (checked) next.add(rowKey);
      else next.delete(rowKey);
      return next;
    });
  };

  const selectedPageRows = displayPageRows.filter((row) => selectedKeys.has(row.key));
  const showBulkSmsBar = canManageSms && isUnpaidListRoute && selectedPageRows.length > 0;

  const bulkTemplatesQuery = useQuery({
    queryKey: smsKeys.templates(),
    queryFn: ({ signal }) => fetchSmsTemplatesV1(signal),
    enabled: canManageSms && isUnpaidListRoute && selectedPageRows.length > 0,
    retry: false,
  });
  const activeBulkTemplates = useMemo(
    () => (bulkTemplatesQuery.data ?? []).filter((template) => template.active),
    [bulkTemplatesQuery.data],
  );
  const effectiveBulkTemplateId = useMemo(() => {
    if (selectedBulkTemplateId && activeBulkTemplates.some((item) => item.id === selectedBulkTemplateId)) {
      return selectedBulkTemplateId;
    }
    return activeBulkTemplates[0]?.id ?? '';
  }, [activeBulkTemplates, selectedBulkTemplateId]);
  const selectedBulkTemplate = useMemo(
    () => activeBulkTemplates.find((item) => item.id === effectiveBulkTemplateId) ?? null,
    [activeBulkTemplates, effectiveBulkTemplateId],
  );
  const resolvedBulkFiscalYear = useMemo(() => (
    selectedPageRows.find((r) => r.fiscalYear?.trim())?.fiscalYear?.trim()
    || arrearsSettingsQuery.settings?.monthlyPaid.fiscalYear?.trim()
    || bootstrap?.fiscalYears?.currentFiscalYear?.trim()
    || getNepaliFiscalYear(new Date())
  ), [arrearsSettingsQuery.settings?.monthlyPaid.fiscalYear, bootstrap?.fiscalYears?.currentFiscalYear, selectedPageRows]);

  const bulkSmsMutation = useMutation({
    mutationFn: (payload: BulkSmsV1Payload) => sendBulkSmsV1(payload),
    onSuccess: (result) => {
      const parts = [`${toNepaliDigits(result.sentCount)} पठाइयो`];
      if (result.failedCount > 0) parts.push(`${toNepaliDigits(result.failedCount)} असफल`);
      if (result.skippedCount > 0) parts.push(`${toNepaliDigits(result.skippedCount)} छोडियो`);
      toast({
        title: 'Bulk SMS सम्पन्न भयो',
        description: parts.join(' · '),
      });
      setBulkSmsConfirmOpen(false);
      setSelectedKeys(new Set());
    },
    onError: (error) => {
      toast({
        title: 'Bulk SMS पठाउन असफल',
        description: error instanceof Error ? error.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    },
  });

  const handleConfirmBulkSmsSend = async () => {
    if (!canManageSms || !effectiveBulkTemplateId || selectedPageRows.length === 0 || bulkSmsMutation.isPending) {
      return;
    }
    await bulkSmsMutation.mutateAsync({
      templateId: effectiveBulkTemplateId,
      fiscalYear: resolvedBulkFiscalYear,
      vehicles: selectedPageRows.map((row) => ({
        vehicleNumber: row.vehicleNumber,
        vehicleId: row.vehicleId || row.vehicle?.vehicleId || row.vehicleNumber,
        amount: String(row.totalAmount ?? 0),
      })),
    });
  };

  const handleViewChange = (nextView: ArrearsView) => {
    const nextIsDoc = ['insurance', 'bluebook', 'checkPass', 'routePermit'].includes(nextView);
    if (nextIsDoc !== isDocumentView) {
      setFilters((current) => ({
        ...current,
        datePreset: 'all',
        dateFrom: '',
        dateTo: '',
        statusFilter: 'all',
      }));
    }
    if (nextIsDoc && (sortColumn === 'receiptNumber' || sortColumn === 'billingDate')) {
      setSortColumn('vehicleNumber');
      setSortDirection('asc');
    } else if (!nextIsDoc && sortColumn === 'expiryDate') {
      setSortColumn('vehicleNumber');
      setSortDirection('asc');
    }
    setSelectedKeys(new Set());
    setBulkSmsConfirmOpen(false);
    setViewType(nextView);
  };

  const clearFilters = () => {
    setFilters(DEFAULT_ARREARS_FILTERS);
    if (sortColumn === 'expiryDate') {
      setSortColumn('vehicleNumber');
      setSortDirection('asc');
    }
    setSelectedKeys(new Set());
    setBulkSmsConfirmOpen(false);
    setViewType('membership');
    setPage(1);
  };
  const hasFilters = Boolean(filters.search.trim())
    || viewType !== 'membership'
    || filters.statusFilter !== 'all'
    || filters.phoneFilter !== 'all'
    || filters.vehicleTypes.length > 0
    || filters.datePreset !== 'all'
    || Boolean(filters.dateFrom || filters.dateTo)
    || filters.branch !== 'all'
    || filters.unpaidAge !== 'all';
  const updateFilter = <K extends keyof ArrearsFiltersState>(key: K, value: ArrearsFiltersState[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setSelectedKeys(new Set());
    setBulkSmsConfirmOpen(false);
    setPage(1);
  };
  const isRefreshing = isRefreshingList || (isDocumentView && tqmsCompliance.isHydratingAny);
  const reload = async () => {
    await reloadList();
    if (isDocumentView) {
      await tqmsCompliance.refetchAll();
    }
  };
  const viewLabel = VIEW_OPTIONS.find((option) => option.value === viewType)?.label ?? 'सदस्यता';
  const documentDetailMeta = documentKey ? getDocumentDetailColumnMeta(documentKey) : null;
  const showDocumentDetailColumn = Boolean(
    isDocumentView && documentDetailMeta && documentKey !== 'bluebook' && documentKey !== 'checkPass',
  );
  const showViewActionButton =
    !['bluebook', 'checkPass', 'routePermit'].includes(viewType) && viewType !== 'neverBilled';
  const showReceiptActionButton = !isDocumentView && viewType !== 'neverBilled';
  const showTableSkeleton = isLoadingList || (isStaleProjectedView && projectedQuery.isFetching);
  const tableColSpan = isDocumentView ? (showDocumentDetailColumn ? 7 : 6) : 7;

  return (
    <section className="space-y-3 pb-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">बक्यौता / म्याद सूची</h1>
          <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
            कुल रेकर्ड: {toNepaliDigits(totalRowsCount)}
            {lastSyncedAt ? ` · अन्तिम sync ${lastSyncedAt.toLocaleString('ne-NP')}` : ''}
            {filters.branch !== 'all' ? ` · ${filters.branch}` : ''}
            {isDocumentView && tqmsCompliance.isHydratingAny ? ' · TQMS कागजात जाँच हुँदैछ...' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">हेर्ने प्रकार</span>
          <Select
            value={viewType}
            onValueChange={(value) => handleViewChange(value as ArrearsView)}
          >
            <SelectTrigger className="h-9 min-w-48" aria-label="सूची हेर्ने प्रकार">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {VIEW_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-2"
            onClick={() => downloadArrearsReport('excel', exportRows, viewType, organization.nameNepali, documentKey)}
            disabled={exportRows.length === 0}
          >
            <Download aria-hidden="true" className="size-4" />
            Excel निर्यात
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-2"
            onClick={() => downloadArrearsReport('pdf', exportRows, viewType, organization.nameNepali, documentKey)}
            disabled={exportRows.length === 0}
          >
            <FileText aria-hidden="true" className="size-4" />
            PDF निर्यात
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-9"
            aria-label="सवारी विवरण ताजा गर्नुहोस्"
            title="सवारी विवरण ताजा गर्नुहोस्"
            onClick={() => void reload()}
            disabled={isRefreshing}
          >
            <RefreshCw aria-hidden="true" className={`size-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </header>

      <VehicleComplianceFilters
        filters={filters}
        vehicleTypes={vehicleTypes}
        branches={branches}
        isDocumentView={isDocumentView}
        hasFilters={hasFilters}
        onUpdate={updateFilter}
        onClear={clearFilters}
      />

      {showBulkSmsBar ? (
        <div
          role="region"
          aria-label="Bulk SMS पठाउने पट्टी"
          className="space-y-2.5 rounded-lg border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-semibold text-foreground">
                {toNepaliDigits(selectedPageRows.length)} सवारी छानिएका छन्
              </span>
              <Select
                value={effectiveBulkTemplateId}
                onValueChange={(value) => {
                  setSelectedBulkTemplateId(value);
                  setBulkSmsConfirmOpen(false);
                }}
                disabled={bulkTemplatesQuery.isLoading || bulkSmsMutation.isPending || activeBulkTemplates.length === 0}
              >
                <SelectTrigger className="h-8 min-w-52 bg-white text-xs" aria-label="Bulk SMS टेम्प्लेट छान्नुहोस्">
                  <SelectValue
                    placeholder={
                      bulkTemplatesQuery.isLoading
                        ? 'टेम्प्लेट लोड हुँदैछ...'
                        : 'SMS टेम्प्लेट छान्नुहोस्'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {activeBulkTemplates.map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-[11px] text-muted-foreground">
                आ.व.: {toNepaliDigits(resolvedBulkFiscalYear)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                className="gap-1.5"
                disabled={!effectiveBulkTemplateId || bulkSmsMutation.isPending || bulkTemplatesQuery.isLoading}
                onClick={() => setBulkSmsConfirmOpen(true)}
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                Bulk SMS पठाउनुहोस्
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={bulkSmsMutation.isPending}
                onClick={() => {
                  setBulkSmsConfirmOpen(false);
                  setSelectedKeys(new Set());
                }}
              >
                छनौट हटाउनुहोस्
              </Button>
            </div>
          </div>

          {bulkTemplatesQuery.error instanceof Error ? (
            <p role="alert" className="text-[11px] text-destructive">
              SMS टेम्प्लेट लोड गर्न सकिएन: {bulkTemplatesQuery.error.message}
            </p>
          ) : null}

          {bulkSmsConfirmOpen && selectedBulkTemplate ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-white px-3 py-2">
              <p className="text-xs text-foreground">
                टेम्प्लेट <strong>{selectedBulkTemplate.name}</strong> प्रयोग गरी{' '}
                <strong>{toNepaliDigits(selectedPageRows.length)}</strong> सवारीमा (आ.व.{' '}
                {toNepaliDigits(resolvedBulkFiscalYear)}) Bulk SMS पठाउने हो?
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={bulkSmsMutation.isPending}
                  onClick={() => setBulkSmsConfirmOpen(false)}
                >
                  <X className="mr-1 h-3 w-3" aria-hidden="true" />
                  रद्द गर्नुहोस्
                </Button>
                <Button
                  type="button"
                  size="xs"
                  className="gap-1.5"
                  disabled={bulkSmsMutation.isPending}
                  loading={bulkSmsMutation.isPending}
                  onClick={() => void handleConfirmBulkSmsSend()}
                >
                  <Send className="h-3 w-3" aria-hidden="true" />
                  <CheckCircle2 className="sr-only" aria-hidden="true" />
                  पठाउने पुष्टि गर्नुहोस्
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <Card className="overflow-hidden rounded-lg border-border/80 bg-white shadow-sm">
        {combinedError ? (
          <p role="alert" className="m-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            सूची विवरण लोड गर्न सकिएन: {combinedError}
          </p>
        ) : !showTableSkeleton && listRuleDisabled ? (
          <div className="m-4 rounded-md border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
            <p className="text-sm font-medium">{viewLabel} सूचीका लागि नियम सक्रिय छैन।</p>
            <p className="mt-1 text-xs text-muted-foreground">एडमिन सेटिङ्सबाट नियम सक्रिय गरी बिलिङ नियम छान्नुहोस्।</p>
            <Button asChild size="sm" variant="outline" className="mt-3">
              <Link href="/dashboard/settings?tab=billing-rules">एडमिन सेटिङ्स खोल्नुहोस्</Link>
            </Button>
          </div>
        ) : (
          <Table className="min-w-[860px]" containerClassName="rounded-md border-border">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-11 w-24 pl-4">
                  <div className="flex items-center gap-2.5">
                    {canManageSms ? (
                      <Checkbox
                        checked={allPageSelected}
                        disabled={showTableSkeleton}
                        onCheckedChange={(checked) => {
                          setBulkSmsConfirmOpen(false);
                          toggleAllOnPage(checked === true);
                        }}
                        aria-label="यस पृष्ठका सबै सवारी छान्नुहोस्"
                        className="rounded-full"
                      />
                    ) : null}
                    <span className="font-medium text-foreground/90">क्र.सं.</span>
                  </div>
                </TableHead>
                <TableHead className="h-11 min-w-44">
                  <SortableHeaderButton
                    label="सवारी नम्बर"
                    column="vehicleNumber"
                    activeColumn={sortColumn}
                    direction={sortDirection}
                    onToggle={toggleSort}
                  />
                </TableHead>
                <TableHead className="h-11 min-w-60">
                  <SortableHeaderButton
                    label="धनीको नाम"
                    column="ownerName"
                    activeColumn={sortColumn}
                    direction={sortDirection}
                    onToggle={toggleSort}
                  />
                </TableHead>
                {isDocumentView && documentDetailMeta ? (
                  <>
                    <TableHead className="h-11 w-32">
                      <SortableHeaderButton
                        label="म्याद मिति"
                        column="expiryDate"
                        activeColumn={sortColumn}
                        direction={sortDirection}
                        onToggle={toggleSort}
                      />
                    </TableHead>
                    {showDocumentDetailColumn ? (
                      <TableHead className="h-11 min-w-48 font-medium text-foreground/90">
                        {documentDetailMeta.header}
                      </TableHead>
                    ) : null}
                    <TableHead className="h-11 w-28 font-medium text-foreground/90">
                      स्थिति
                    </TableHead>
                  </>
                ) : (
                  <>
                    <TableHead className="h-11 w-28">
                      <SortableHeaderButton
                        label="अन्तिम बिल नं."
                        column="receiptNumber"
                        activeColumn={sortColumn}
                        direction={sortDirection}
                        onToggle={toggleSort}
                      />
                    </TableHead>
                    <TableHead className="h-11 w-32">
                      <SortableHeaderButton
                        label="अन्तिम बिल मिति"
                        column="billingDate"
                        activeColumn={sortColumn}
                        direction={sortDirection}
                        onToggle={toggleSort}
                      />
                    </TableHead>
                    <TableHead className="h-11 w-32 font-medium text-foreground/90">
                      सम्म मिति
                    </TableHead>
                  </>
                )}
                <TableHead className="h-11 pr-4 text-right font-medium text-foreground/90">
                  कार्य
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody aria-busy={showTableSkeleton || undefined}>
              {showTableSkeleton ? (
                <>
                  <TableRow className="sr-only">
                    <TableCell colSpan={tableColSpan} role="status">
                      बक्यौता तथा म्याद विवरण लोड हुँदैछ...
                    </TableCell>
                  </TableRow>
                  {Array.from({ length: 5 }, (_, skeletonIndex) => (
                    <TableRow
                      key={`arrears-skeleton-${skeletonIndex}`}
                      className={skeletonIndex % 2 === 1 ? 'bg-muted/20 hover:bg-muted/20' : 'hover:bg-transparent'}
                    >
                      <TableCell className="py-4 pl-4">
                        <div className="flex items-center gap-2.5">
                          {canManageSms ? (
                            <span className="h-4 w-4 shrink-0 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                          ) : null}
                          <span className="h-3.5 w-6 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                        </div>
                      </TableCell>
                      <TableCell className="py-4">
                        <span className="block h-3.5 w-36 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                      </TableCell>
                      <TableCell className="py-4">
                        <span className="block h-3.5 w-32 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                      </TableCell>
                      {isDocumentView && documentDetailMeta ? (
                        <>
                          <TableCell className="py-4">
                            <span className="block h-3.5 w-24 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                          </TableCell>
                          {showDocumentDetailColumn ? (
                            <TableCell className="py-4">
                              <span className="block h-3.5 w-32 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                            </TableCell>
                          ) : null}
                          <TableCell className="py-4">
                            <span className="block h-5 w-16 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                          </TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell className="py-4">
                            <span className="block h-3.5 w-16 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                          </TableCell>
                          <TableCell className="py-4">
                            <span className="block h-3.5 w-24 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                          </TableCell>
                          <TableCell className="py-4">
                            <span className="block h-3.5 w-24 animate-pulse rounded-full bg-muted/80" aria-hidden="true" />
                          </TableCell>
                        </>
                      )}
                      <TableCell className="py-4 pr-4 text-right">
                        <span className="ml-auto block h-8 w-14 animate-pulse rounded-lg bg-muted/70" aria-hidden="true" />
                      </TableCell>
                    </TableRow>
                  ))}
                </>
              ) : (
                <>
                  {displayPageRows.map((row, index) => {
                const isSelected = selectedKeys.has(row.key);
                const ownerLines = getArrearsOwnerDisplayLines(row.ownerName, row.operatorName);
                const serialNumber = toNepaliDigits((currentPage - 1) * pageSize + index + 1);
                const isRowHydrating = Boolean(
                  isDocumentView && tqmsCompliance.loadingVehicles.has(row.vehicleNumber.trim()),
                );
                const docPeriod = isDocumentView && documentKey
                  ? resolveDocumentPeriodForRow(row, documentKey)
                  : null;
                const docStatus = isDocumentView && documentKey
                  ? getDocumentComplianceStatus(docPeriod, row.documentStatus)
                  : null;
                const docDetail = isDocumentView && documentKey
                  ? getDocumentDetailDisplay(docPeriod, documentKey)
                  : null;
                const expiryDisplay = isDocumentView
                  ? formatArrearsDateBs(docPeriod?.expiryBs || docPeriod?.expiryAd || row.expiryDate)
                  : formatArrearsDateBs(row.expiryDate);

                return (
                  <TableRow key={row.key} className="align-middle hover:bg-muted/20">
                    <TableCell className="py-3.5 pl-4">
                      <div className="flex items-center gap-2.5">
                        {canManageSms ? (
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => {
                              setBulkSmsConfirmOpen(false);
                              toggleRowSelection(row.key, checked === true);
                            }}
                            aria-label={`${row.vehicleNumber || serialNumber} छान्नुहोस्`}
                            className="rounded-full"
                          />
                        ) : null}
                        <span className="text-sm text-muted-foreground tabular-nums">
                          {serialNumber}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="py-3.5">
                      <p className="font-semibold leading-snug text-foreground">
                        {row.vehicleNumber || '—'}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {row.vehicleType || '—'}
                      </p>
                    </TableCell>
                    <TableCell className="py-3.5">
                      <div className="space-y-0.5">
                        {ownerLines.map((ownerLine) => (
                          <p key={`${ownerLine.label}:${ownerLine.name}`} className="text-sm leading-snug">
                            {ownerLine.label ? (
                              <span className="text-muted-foreground">{ownerLine.label} </span>
                            ) : null}
                            <span className="font-medium text-foreground">{ownerLine.name}</span>
                          </p>
                        ))}
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {row.phone || '—'}
                        </p>
                      </div>
                    </TableCell>
                    {isDocumentView && docDetail && docStatus ? (
                      isRowHydrating ? (
                        <>
                          <TableCell className="py-3.5 whitespace-nowrap">
                            <span className="inline-block h-4 w-24 animate-pulse rounded bg-muted" aria-hidden="true" />
                          </TableCell>
                          {showDocumentDetailColumn ? (
                            <TableCell className="py-3.5">
                              <span className="inline-block h-4 w-36 animate-pulse rounded bg-muted" aria-hidden="true" />
                            </TableCell>
                          ) : null}
                          <TableCell className="py-3.5 whitespace-nowrap">
                            <Badge variant="outline" className="rounded-full border-border/70 bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                              जाँच हुँदैछ...
                            </Badge>
                          </TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell className="py-3.5 whitespace-nowrap text-sm font-medium text-foreground tabular-nums">
                            {expiryDisplay}
                          </TableCell>
                          {showDocumentDetailColumn ? (
                            <TableCell className="py-3.5 text-sm text-foreground">
                              <div className="flex items-center gap-1.5">
                                <div>
                                  <p className="font-normal leading-snug text-foreground">
                                    {docDetail.primary}
                                  </p>
                                  {docDetail.secondary && documentKey !== 'routePermit' ? (
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                      {docDetail.secondary}
                                    </p>
                                  ) : null}
                                </div>
                                {docDetail.downloadUrl && showViewActionButton ? (
                                  <a
                                    href={docDetail.downloadUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`${row.vehicleNumber} कागजात खोल्नुहोस्`}
                                    title="कागजात खोल्नुहोस्"
                                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-primary hover:bg-primary/10"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                  </a>
                                ) : null}
                              </div>
                            </TableCell>
                          ) : null}
                          <TableCell className="py-3.5 whitespace-nowrap">
                            <DocumentStatusBadge status={docStatus} />
                          </TableCell>
                        </>
                      )
                    ) : (
                      <>
                        <TableCell className="py-3.5 whitespace-nowrap text-sm font-medium text-foreground tabular-nums">
                          {formatArrearsReceiptNumber(row.receiptNumber)}
                        </TableCell>
                        <TableCell className="py-3.5 whitespace-nowrap text-sm font-medium text-foreground tabular-nums">
                          {formatArrearsDateBs(row.billingDate)}
                        </TableCell>
                        <TableCell className="py-3.5 whitespace-nowrap text-sm font-medium text-foreground tabular-nums">
                          {expiryDisplay}
                        </TableCell>
                      </>
                    )}
                    <TableCell className="py-3.5 pr-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {showViewActionButton ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`${row.vehicleNumber} विवरण हेर्नुहोस्`}
                            title="विवरण हेर्नुहोस्"
                            onClick={() => setDetailRow(row)}
                          >
                            <Eye className="h-4 w-4 text-foreground/80" aria-hidden="true" />
                          </Button>
                        ) : null}
                        {showReceiptActionButton ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`${row.vehicleNumber} रसिद हेर्नुहोस्`}
                            title="रसिद हेर्नुहोस्"
                            onClick={() => setReceiptRow(row)}
                          >
                            <FileText className="h-4 w-4 text-foreground/80" aria-hidden="true" />
                          </Button>
                        ) : null}
                        {canManageSms ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`${row.vehicleNumber} SMS पठाउनुहोस्`}
                            title="SMS पठाउनुहोस्"
                            onClick={() => setSmsRows([row])}
                          >
                            <MessageSquare className="h-4 w-4 text-foreground/80" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
                  {displayPageRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={tableColSpan} className="h-24 text-center text-sm text-muted-foreground">
                        {listRuleDisabled
                          ? 'एडमिन सेटिङ्सबाट यस सूचीको नियम सक्रिय गर्नुहोस्।'
                          : isDocumentView && tqmsCompliance.isHydratingAny
                            ? 'TQMS कागजात विवरण जाँच हुँदैछ...'
                            : 'फिल्टरसँग मिल्ने सवारी भेटिएन।'}
                      </TableCell>
                    </TableRow>
                  ) : null}
                </>
              )}
            </TableBody>
          </Table>
        )}

        {!showTableSkeleton && !combinedError && !listRuleDisabled ? (
          <div className="border-t border-border p-3">
            <DataTablePagination
              page={currentPage}
              pageSize={pageSize}
              total={totalRowsCount}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              labels={{
                ariaLabel: 'सवारी सूची पृष्ठ',
              }}
            />
          </div>
        ) : null}
      </Card>

      <ArrearsDetailDialog
        row={detailRow}
        open={Boolean(detailRow)}
        onOpenChange={(open) => {
          if (!open) setDetailRow(null);
        }}
      />
      <ArrearsReceiptDialog
        row={receiptRow}
        open={Boolean(receiptRow)}
        onOpenChange={(open) => {
          if (!open) setReceiptRow(null);
        }}
      />
      {canManageSms ? (
        <ArrearsSmsDialog
          rows={smsRows ?? []}
          open={Boolean(smsRows)}
          onOpenChange={(open) => {
            if (!open) setSmsRows(null);
          }}
        />
      ) : null}
    </section>
  );
}
