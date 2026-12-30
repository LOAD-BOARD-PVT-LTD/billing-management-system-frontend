'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Columns3, Download, FileDown, RefreshCw, Search, X } from 'lucide-react';
import type { DataTableColumn } from '@/components/data-tables/DataTable';
import { DataTable, type DataTableColumn as DataTableColumnType } from '@/components/data-tables/DataTable';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TableCell, TableFooter, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { parseMemberVehicleDetails, type MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { calculateMembers } from '@/features/members/utils/member-calculations';
import { useTqmsVehicleDetails } from '@/features/billing/hooks/useTqmsVehicleDetails';
import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import { useFiscalYearManagement } from '@/features/settings/hooks/useFiscalYearManagement';
import { useVehicleReceipts } from '@/features/receipts/hooks/use-receipts';
import { searchMemberTransactionVehicles } from '@/features/reports/api/reports-v1.api';
import { searchVehicleResourcesByField } from '@/features/vehicle/api/vehicle-resource-stream.api';
import type { MemberTransactionRow } from '@/features/reports/types/summary-reports';
import {
  buildMemberTransactionCandidates,
  buildMemberTransactionProfile,
  buildMemberTransactionProfileEntries,
  isReportableMemberTransactionReceipt,
  resolveMemberTransactionOwners,
  summarizeMemberTransactionRows,
  type MemberTransactionCandidate,
  type MemberTransactionSummaryTotals,
} from '@/features/reports/utils/member-transaction-report';
import { formatReportAmount, formatReportDate, normalizeReportKey } from '@/features/reports/utils/report-format';
import { ReportSearchBar } from '@/features/reports/components/ReportSearchBar';
import { ReportHighlightText } from '@/features/reports/components/ReportSearchHighlight';
import { matchReportRow } from '@/features/reports/utils/report-search';
import { createMemberTransactionReportTemplate } from '@/features/reports/templates/report-templates';
import { exportReportExcel, exportReportPdf } from '@/shared/report-export';
import { useReportHeaderDetails } from '@/features/reports/hooks/use-report-header-details';
import { useReportBranchScope } from '@/features/reports/hooks/useReportBranchScope';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { formatTqmsPeriodToBs } from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import { reportsKeys, vehicleResourceKeys } from '@/lib/query/query-keys';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

const DEBOUNCE_MS = 250;

const REPORT_COLUMNS = [
  { id: 'date', label: 'मिति', defaultVisible: true },
  { id: 'periodEnd', label: 'मिति सम्म', defaultVisible: true },
  { id: 'receiptNumber', label: 'रसिद नं.', defaultVisible: true },
  { id: 'details', label: 'कैफियत', defaultVisible: true },
  { id: 'amount', label: 'रकम रु.', defaultVisible: true },
  { id: 'extra', label: 'जम्मा मध्ये अतिरिक्त', defaultVisible: true },
] as const;

type ReportColumnId = (typeof REPORT_COLUMNS)[number]['id'];

function formatComplianceDate(
  startBs?: string | number | null,
  startAd?: string | number | null,
  expiryBs?: string | number | null,
  expiryAd?: string | number | null,
): string {
  return formatTqmsPeriodToBs(startBs, startAd, expiryBs, expiryAd, {
    style: 'range',
    separator: ' - ',
    fallback: '—',
  });
}

function getBranchRemark(row: MemberTransactionRow): string {
  return row.receipt.branchName?.trim() || row.receipt.bill.content.branch?.name?.trim() || '—';
}

function getExtraAmount(_row: MemberTransactionRow): number {
  void _row;
  return 0;
}

export function MemberTransactionReportPage() {
  const branchScope = useReportBranchScope();
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const { fiscalYears, error: fiscalYearsError } = useFiscalYearManagement();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [hasEditedSearch, setHasEditedSearch] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [manualCandidateInfo, setManualCandidateInfo] = useState<Omit<MemberTransactionCandidate, 'transactions'> | null>(null);
  const { state: urlQueryState, setQueryValues: setUrlQueryValues } = useUrlQueryState({
    vehicle: '',
    vehicleNumber: '',
    vehicleId: '',
    search: '',
  });
  const urlPrefillVehicle = toEnglishDigits(
    (urlQueryState.vehicle || urlQueryState.vehicleNumber || urlQueryState.search || '').trim(),
  );
  const urlPrefillVehicleId = urlQueryState.vehicleId.trim();
  const activeSearchInput = hasEditedSearch ? search : (urlPrefillVehicle || search);
  const activeDebouncedSearch = hasEditedSearch ? debouncedSearch : (urlPrefillVehicle || debouncedSearch);
  const selectedCandidateInfo = useMemo<Omit<MemberTransactionCandidate, 'transactions'> | null>(() => {
    if (manualCandidateInfo) return manualCandidateInfo;
    if (!urlPrefillVehicle) return null;
    return {
      id: normalizeReportKey(urlPrefillVehicle),
      vehicleNumber: urlPrefillVehicle,
      memberNumber: urlPrefillVehicleId,
      ownerName: '',
      phone: '',
      address: '',
      vehicleType: '',
      branchName: '',
    };
  }, [manualCandidateInfo, urlPrefillVehicle, urlPrefillVehicleId]);
  const selectedCandidateId = selectedCandidateInfo?.id ?? '';
  const selectedCandidateInScope = Boolean(
    selectedCandidateInfo
    && (
      selectedCandidateInfo.branchName
        ? branchScope.matchesBranch(undefined, selectedCandidateInfo.branchName)
        : branchScope.status === 'ready'
    ),
  );
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const [visibleColumns, setVisibleColumns] = useState<ReportColumnId[]>(
    REPORT_COLUMNS.filter((column) => column.defaultVisible).map((column) => column.id),
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [tableSearch, setTableSearch] = useState('');
  const header = useReportHeaderDetails('सदस्यता तथा कारोबार रिपोर्ट');

  useEffect(() => {
    if (!hasEditedSearch) return;
    const trimmed = search.trim();
    const timerId = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setHighlightedIndex(0);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timerId);
  }, [hasEditedSearch, search]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  const activeFiscalYearId = fiscalYears.find((year) => year.isDefault)?.id
    ?? fiscalYears.find((year) => year.status === 'ACTIVE')?.id
    ?? '';

  const candidateSearchQuery = useQuery({
    queryKey: [...reportsKeys.memberSearch(activeDebouncedSearch), branchScope.branchId ?? 'all'],
    queryFn: async ({ signal }): Promise<MemberTransactionCandidate[]> => {
      const mergedByKey = new Map<string, MemberTransactionCandidate>();
      const registerCandidate = (candidate: MemberTransactionCandidate, preferIncoming = false) => {
        const key = normalizeReportKey(toEnglishDigits(candidate.vehicleNumber));
        if (!key) return;
        const existing = mergedByKey.get(key);
        if (!existing) {
          mergedByKey.set(key, candidate);
          return;
        }
        mergedByKey.set(key, {
          ...existing,
          memberNumber: existing.memberNumber || candidate.memberNumber,
          ownerName: preferIncoming
            ? (candidate.ownerName || existing.ownerName)
            : (existing.ownerName || candidate.ownerName),
          phone: preferIncoming
            ? (candidate.phone || existing.phone)
            : (existing.phone || candidate.phone),
          address: preferIncoming
            ? (candidate.address || existing.address)
            : (existing.address || candidate.address),
          vehicleType: preferIncoming
            ? (candidate.vehicleType || existing.vehicleType)
            : (existing.vehicleType || candidate.vehicleType),
          branchName: preferIncoming
            ? (candidate.branchName || existing.branchName)
            : (existing.branchName || candidate.branchName),
        });
      };

      if (activeDebouncedSearch.length >= 1) {
        const [serverResult, vehicleResult] = await Promise.allSettled([
          searchMemberTransactionVehicles(activeDebouncedSearch, signal),
          searchVehicleResourcesByField('VehicleNumber', activeDebouncedSearch, 20, signal),
        ]);

        if (serverResult.status === 'fulfilled') {
          for (const match of serverResult.value) {
            if (!branchScope.matchesBranch(undefined, match.branch)) continue;
            const vehicleNumber = toEnglishDigits(match.vehicleNumber);
            const id = normalizeReportKey(vehicleNumber);
            if (!id) continue;
            registerCandidate({
              id,
              vehicleNumber,
              memberNumber: match.vehicleId || '',
              ownerName: match.ownerName || match.operatorName || '',
              phone: toEnglishDigits(match.phone || ''),
              address: '',
              vehicleType: match.vehicleType || '',
              branchName: match.branch || '',
              transactions: [],
            }, false);
          }
        }

        if (vehicleResult.status === 'fulfilled') {
          const parsedVehicles = parseMemberVehicleDetails(vehicleResult.value);
          for (const vehicle of parsedVehicles) {
            if (!branchScope.matchesBranch(undefined, vehicle.branch)) continue;
            const vehicleNumber = toEnglishDigits(vehicle.vehicleNumber);
            const id = normalizeReportKey(vehicleNumber);
            if (!id) continue;
            registerCandidate({
              id,
              vehicleNumber,
              memberNumber: '',
              ownerName: vehicle.sawariDhaniName || vehicle.sanchalakName || '',
              phone: toEnglishDigits(vehicle.phone || ''),
              address: vehicle.address || '',
              vehicleType: vehicle.tqmsVehicleType || '',
              branchName: vehicle.branch || '',
              transactions: [],
            }, true);
          }
        }

        if (
          mergedByKey.size === 0
          && serverResult.status === 'rejected'
          && vehicleResult.status === 'rejected'
        ) {
          throw serverResult.reason instanceof Error
            ? serverResult.reason
            : new Error('सदस्य खोज्न सकिएन।');
        }
      }

      return Array.from(mergedByKey.values())
        .sort((first, second) => first.vehicleNumber.localeCompare(second.vehicleNumber, 'ne'));
    },
    enabled: activeDebouncedSearch.length >= 1 && branchScope.status === 'ready',
  });

  const matchingCandidates = (candidateSearchQuery.data ?? [])
    .filter((candidate) => branchScope.matchesBranch(undefined, candidate.branchName));

  const vehicleReceiptsQuery = useVehicleReceipts(
    selectedCandidateInScope && selectedCandidateInfo
      ? { vehicleNumber: selectedCandidateInfo.vehicleNumber }
      : null,
  );
  const selectedVehicleQuery = useQuery({
    queryKey: vehicleResourceKeys.search('VehicleNumber', selectedCandidateInfo?.vehicleNumber ?? '', 20),
    queryFn: async ({ signal }): Promise<MemberVehicleDetails | null> => {
      const targetKey = normalizeReportKey(toEnglishDigits(selectedCandidateInfo?.vehicleNumber ?? ''));
      if (!targetKey) return null;
      const rows = await searchVehicleResourcesByField(
        'VehicleNumber',
        selectedCandidateInfo?.vehicleNumber ?? '',
        20,
        signal,
      );
      const parsed = parseMemberVehicleDetails(rows);
      return parsed.find(
        (vehicle) => normalizeReportKey(toEnglishDigits(vehicle.vehicleNumber)) === targetKey,
      ) ?? parsed[0] ?? null;
    },
    enabled: selectedCandidateInScope && Boolean(selectedCandidateInfo?.vehicleNumber),
  });

  const records = vehicleReceiptsQuery.records.filter((receipt) => branchScope.matchesReceipt(receipt));
  const memberReceipts = useMemo(
    () => records.filter(isReportableMemberTransactionReceipt),
    [records],
  );
  const rawSelectedVehicle = selectedVehicleQuery.data ?? undefined;
  const selectedVehicle = rawSelectedVehicle
    && (!rawSelectedVehicle.branch || branchScope.matchesBranch(undefined, rawSelectedVehicle.branch))
    ? rawSelectedVehicle
    : undefined;
  const enrichedSelectedCandidateInfo = useMemo(() => {
    if (!selectedCandidateInfo) return null;
    if (!selectedVehicle) return selectedCandidateInfo;
    return {
      ...selectedCandidateInfo,
      ownerName: selectedVehicle.sawariDhaniName || selectedVehicle.sanchalakName || selectedCandidateInfo.ownerName,
      phone: toEnglishDigits(selectedVehicle.phone || '') || selectedCandidateInfo.phone,
      address: selectedVehicle.address || selectedCandidateInfo.address,
      vehicleType: selectedVehicle.tqmsVehicleType || selectedCandidateInfo.vehicleType,
      branchName: selectedVehicle.branch || selectedCandidateInfo.branchName,
    };
  }, [selectedCandidateInfo, selectedVehicle]);
  const memberVehiclesError = selectedVehicleQuery.error instanceof Error
    ? selectedVehicleQuery.error.message
    : null;
  const isLoading = branchScope.isLoading || (selectedCandidateInScope && vehicleReceiptsQuery.isLoading);
  const isSearchingCandidates = candidateSearchQuery.isFetching;
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const isRefreshing = isManualRefreshing
    || vehicleReceiptsQuery.isFetching
    || selectedVehicleQuery.isFetching;

  const error = branchScope.message ?? vehicleReceiptsQuery.error
    ?? (candidateSearchQuery.error instanceof Error ? candidateSearchQuery.error.message : null);

  const memberDetails = useMemo(
    () => (
      selectedCandidateInScope && selectedCandidateInfo && memberReceipts.length > 0
        ? calculateMembers(memberReceipts, fiscalYears, activeFiscalYearId, [], []).records
        : []
    ),
    [selectedCandidateInScope, selectedCandidateInfo, memberReceipts, fiscalYears, activeFiscalYearId],
  );
  const selectedRows = useMemo<MemberTransactionRow[]>(() => {
    if (!selectedCandidateInScope || !selectedCandidateInfo) return [];
    const candidatesFromReceipts = buildMemberTransactionCandidates(memberReceipts, [], memberDetails);
    const matched = candidatesFromReceipts.find(
      (candidate) => candidate.id === normalizeReportKey(toEnglishDigits(selectedCandidateInfo.vehicleNumber)),
    );
    if (matched) return matched.transactions;
    return memberReceipts.map((receipt) => ({
        id: receipt.id,
        receipt,
        feeTitles: receipt.bill.content.items.map((item) => item.title).filter(Boolean).join(', ') || '—',
        phone: toEnglishDigits(receipt.customerPhone || receipt.bill.content.vehicle.phone || '') || '—',
        memberNumber: selectedCandidateInfo.memberNumber || '—',
        previousVehicleNumber: '—',
      }));
  }, [memberDetails, memberReceipts, selectedCandidateInScope, selectedCandidateInfo]);

  const selectedCandidate: MemberTransactionCandidate | undefined = selectedCandidateInScope && enrichedSelectedCandidateInfo
    ? { ...enrichedSelectedCandidateInfo, transactions: selectedRows }
    : undefined;
  const { details: tqmsVehicle, error: tqmsVehicleError, reload: tqmsVehicleReload } = useTqmsVehicleDetails(selectedCandidate?.vehicleNumber ?? '');

  const handleRefresh = async () => {
    if (!selectedCandidate || isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      await Promise.allSettled([
        vehicleReceiptsQuery.reload(),
        selectedVehicleQuery.refetch(),
        tqmsVehicleReload(),
      ]);
    } finally {
      setIsManualRefreshing(false);
    }
  };
  const insurance = tqmsVehicle?.Compliance?.Insurance;
  const checkPass = tqmsVehicle?.Compliance?.CheckPass;
  const bluebook = tqmsVehicle?.Compliance?.Bluebook ?? tqmsVehicle?.Compliance?.BlueBook
    ?? tqmsVehicle?.Bluebook ?? tqmsVehicle?.BlueBook;
  const latestReceipt = [...selectedRows].sort((a, b) =>
    b.receipt.paymentDate.localeCompare(a.receipt.paymentDate),
  )[0]?.receipt;
  const tqmsOwnersInput = tqmsVehicle?.Owners ?? tqmsVehicle?.owners;
  const tqmsResolvedOwners = resolveTqmsVehicleOwners(tqmsOwnersInput);
  const resolvedOwners = resolveMemberTransactionOwners({
    receiptOwnerName: latestReceipt?.bill.content.vehicle.ownerName,
    receiptOperatorName: latestReceipt?.bill.content.vehicle.operatorName,
    memberVehicleDhaniName: selectedVehicle?.sawariDhaniName,
    memberVehicleSanchalakName: selectedVehicle?.sanchalakName,
    tqmsOwners: tqmsOwnersInput,
    candidateOwnerName: selectedCandidate?.ownerName,
  });
  const printDate = latestReceipt?.lastPrintedAt
    ? formatReportDate(latestReceipt.lastPrintedAt)
    : formatReportDate(new Date().toISOString().slice(0, 10));
  const profileInput = selectedCandidate
    ? {
      vehicleNumber: toEnglishDigits(selectedVehicle?.vehicleNumber || selectedCandidate.vehicleNumber),
      ownerName: resolvedOwners.dhaniName,
      operatorName: resolvedOwners.sanchalakName,
      phone: toEnglishDigits(
        tqmsResolvedOwners.phone
        || selectedVehicle?.phone
        || selectedCandidate.phone
        || latestReceipt?.customerPhone
        || '',
      ),
      insuranceNumber: insurance?.PolicyNumber ?? '',
      address: tqmsResolvedOwners.ownerAddress
        || selectedVehicle?.address
        || selectedCandidate.address
        || latestReceipt?.bill.content.vehicle.address
        || '',
      insuranceDate: formatComplianceDate(insurance?.StartBs, insurance?.StartAd, insurance?.ExpiryBs, insurance?.ExpiryAd),
      printDate,
      vehicleType: selectedVehicle?.tqmsVehicleType || selectedCandidate.vehicleType,
      checkpassDate: formatComplianceDate(checkPass?.StartBs, checkPass?.StartAd, checkPass?.ExpiryBs, checkPass?.ExpiryAd),
      bluebookDate: formatComplianceDate(bluebook?.StartBs, bluebook?.StartAd, bluebook?.ExpiryBs, bluebook?.ExpiryAd),
      insuranceCompany: insurance?.Company ?? '',
    }
    : null;
  const selectedProfileEntries = profileInput ? buildMemberTransactionProfileEntries(profileInput) : [];
  const selectedProfile = profileInput ? buildMemberTransactionProfile(profileInput) : [];
  const { filteredTransactionRows, exactMatchRowIds } = useMemo(() => {
    if (!tableSearch.trim()) {
      return { filteredTransactionRows: selectedRows, exactMatchRowIds: new Set<string>() };
    }
    const nextRows: MemberTransactionRow[] = [];
    const nextExactIds = new Set<string>();
    for (const row of selectedRows) {
      const extraAmount = getExtraAmount(row);
      const result = matchReportRow([
        row.receipt.paymentDate,
        formatReportDate(row.receipt.paymentDate),
        row.receipt.validUntil,
        formatReportDate(row.receipt.validUntil),
        row.receipt.receiptNumber,
        getBranchRemark(row),
        row.feeTitles,
        row.receipt.totalAmount,
        formatReportAmount(row.receipt.totalAmount),
        extraAmount,
        formatReportAmount(extraAmount),
      ], tableSearch);
      if (!result.matched) continue;
      nextRows.push(row);
      if (result.isExactMatch) {
        nextExactIds.add(row.id);
      }
    }
    return { filteredTransactionRows: nextRows, exactMatchRowIds: nextExactIds };
  }, [selectedRows, tableSearch]);

  const pageCount = Math.max(1, Math.ceil(filteredTransactionRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filteredTransactionRows
    .slice((currentPage - 1) * pageSize, currentPage * pageSize)
    .map((row, index) => ({ ...row, displayNumber: (currentPage - 1) * pageSize + index + 1 }));
  const pageTotals = summarizeMemberTransactionRows(pageRows);
  const allTotals = summarizeMemberTransactionRows(filteredTransactionRows);

  const columns = useMemo<DataTableColumn<MemberTransactionRow>[]>(() => {
    const allColumns: Record<ReportColumnId, DataTableColumnType<MemberTransactionRow>> = {
      date: {
        id: 'date',
        header: 'मिति',
        cell: (row) => <ReportHighlightText text={formatReportDate(row.receipt.paymentDate)} query={tableSearch} />,
      },
      periodEnd: {
        id: 'periodEnd',
        header: 'मिति सम्म',
        cell: (row) => <ReportHighlightText text={formatReportDate(row.receipt.validUntil)} query={tableSearch} />,
      },
      receiptNumber: {
        id: 'receiptNumber',
        header: 'रसिद नं.',
        cell: (row) => <ReportHighlightText text={toNepaliDigits(row.receipt.receiptNumber)} query={tableSearch} />,
      },
      details: {
        id: 'details',
        header: 'कैफियत',
        cell: (row) => <ReportHighlightText text={getBranchRemark(row)} query={tableSearch} />,
      },
      amount: {
        id: 'amount',
        header: <div className="text-right">रकम रु.</div>,
        cell: (row) => (
          <div className="text-right tabular-nums">
            <ReportHighlightText text={formatReportAmount(row.receipt.totalAmount)} query={tableSearch} />
          </div>
        ),
        cellClassName: 'text-right',
      },
      extra: {
        id: 'extra',
        header: <div className="text-right">जम्मा मध्ये अतिरिक्त</div>,
        cell: (row) => (
          <div className="text-right tabular-nums">
            <ReportHighlightText text={formatReportAmount(getExtraAmount(row))} query={tableSearch} />
          </div>
        ),
        cellClassName: 'text-right',
      },
    };
    return [
      { id: 'serial', header: 'सि.नं.', cell: (row) => toNepaliDigits(row.displayNumber ?? 0), headerClassName: 'w-16' },
      ...visibleColumns.map((column) => allColumns[column]),
    ];
  }, [tableSearch, visibleColumns]);

  const firstSummaryIndex = columns.findIndex((column) => column.id === 'amount' || column.id === 'extra');
  const renderSummaryRow = (
    label: string,
    totals: MemberTransactionSummaryTotals,
    rowClassName: string,
  ) => (
    <TableRow className={rowClassName}>
      <TableCell colSpan={firstSummaryIndex} className="text-right font-semibold text-foreground">
        {label}
      </TableCell>
      {columns.slice(firstSummaryIndex).map((column) => {
        if (column.id === 'amount' || column.id === 'extra') {
          return (
            <TableCell key={column.id} className="whitespace-nowrap text-right font-semibold tabular-nums text-foreground">
              {formatReportAmount(totals[column.id])}
            </TableCell>
          );
        }
        return (
          <TableCell key={column.id} className="text-center text-muted-foreground">
            —
          </TableCell>
        );
      })}
    </TableRow>
  );
  const tableFooter = firstSummaryIndex > 0 ? (
    <TableFooter>
      {renderSummaryRow(
        'यस पृष्ठको जम्मा',
        pageTotals,
        'bg-muted/40 font-semibold text-foreground hover:bg-muted/40',
      )}
      {renderSummaryRow(
        'छानिएका सबै रेकर्डको जम्मा',
        allTotals,
        'bg-card font-semibold text-foreground hover:bg-card',
      )}
    </TableFooter>
  ) : null;

  const normalizedSearch = activeSearchInput.trim();
  const isDebouncing = normalizedSearch.length > 0 && normalizedSearch !== activeDebouncedSearch;

  const selectCandidate = (candidate: MemberTransactionCandidate) => {
    const { transactions: _ignoredTransactions, ...candidateSummary } = candidate;
    void _ignoredTransactions;
    setManualCandidateInfo(candidateSummary);
    setHasEditedSearch(true);
    setSearch(candidate.vehicleNumber);
    setDebouncedSearch(candidate.vehicleNumber);
    setUrlQueryValues({
      vehicle: candidate.vehicleNumber,
      vehicleId: candidate.memberNumber || '',
      vehicleNumber: '',
      search: '',
    });
    setDropdownOpen(false);
    setTableSearch('');
    setPage(1);
  };

  const handleSearchChange = (value: string) => {
    setHasEditedSearch(true);
    setSearch(value);
    setHighlightedIndex(0);
    setDropdownOpen(Boolean(value.trim()));
  };

  const handleClearSearch = () => {
    setHasEditedSearch(true);
    setSearch('');
    setDebouncedSearch('');
    setManualCandidateInfo(null);
    setUrlQueryValues({ vehicle: '', vehicleId: '', vehicleNumber: '', search: '' });
    setDropdownOpen(false);
    setHighlightedIndex(0);
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextSearch = activeSearchInput.trim();
    if (!nextSearch) {
      setDropdownOpen(false);
      return;
    }
    setHasEditedSearch(true);
    setDebouncedSearch(nextSearch);
    if (nextSearch === activeDebouncedSearch && matchingCandidates.length === 1) {
      selectCandidate(matchingCandidates[0]);
      return;
    }
    if (dropdownOpen && matchingCandidates[highlightedIndex]) {
      selectCandidate(matchingCandidates[highlightedIndex]);
      return;
    }
    setDropdownOpen(true);
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setDropdownOpen(false);
      return;
    }
    if (!matchingCandidates.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setDropdownOpen(true);
      setHighlightedIndex((prev) => (prev + 1) % matchingCandidates.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setDropdownOpen(true);
      setHighlightedIndex((prev) => (prev - 1 + matchingCandidates.length) % matchingCandidates.length);
    } else if (event.key === 'Enter' && dropdownOpen && matchingCandidates[highlightedIndex]) {
      event.preventDefault();
      selectCandidate(matchingCandidates[highlightedIndex]);
    }
  };

  const buildMemberExport = () => {
    if (!selectedCandidate) return null;
    const rows = selectedRows.map((row) => ({
      paymentDate: row.receipt.paymentDate,
      validUntil: row.receipt.validUntil,
      receiptNumber: row.receipt.receiptNumber,
      remarks: getBranchRemark(row),
      totalAmount: row.receipt.totalAmount,
      extraAmount: 0,
    }));
    const template = createMemberTransactionReportTemplate({
      header: header.details,
      filename: `membership-transaction-${selectedCandidate.vehicleNumber.replace(/[^\p{L}\p{N}-]/gu, '-')}`,
      profile: selectedProfile,
      includeHeader: true,
    });
    return { rows, template };
  };

  const exportCsv = () => {
    const payload = buildMemberExport();
    if (!payload) return;
    exportReportExcel(payload.template, payload.rows);
  };

  const exportPdf = async () => {
    const payload = buildMemberExport();
    if (!payload || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await exportReportPdf(payload.template, payload.rows);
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
      <section className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-sm sm:p-6">
        <form onSubmit={submitSearch} className="flex flex-col gap-2 sm:flex-row">
          <div ref={searchContainerRef} className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={activeSearchInput}
              onChange={(event) => handleSearchChange(event.target.value)}
              onFocus={() => { if (normalizedSearch) setDropdownOpen(true); }}
              onKeyDown={handleSearchKeyDown}
              placeholder="सवारी नम्बर, धनीको नाम, फोन नम्बर, वा सदस्य नम्बर खोज्नुहोस्"
              aria-label="सवारी नम्बर, धनीको नाम, फोन नम्बर, वा सदस्य नम्बर खोज्नुहोस्"
              aria-expanded={dropdownOpen && Boolean(normalizedSearch)}
              aria-autocomplete="list"
              className={`h-10 pl-9 ${activeSearchInput ? 'pr-9' : ''}`}
            />
            {activeSearchInput ? (
              <button
                type="button"
                aria-label="खोज हटाउनुहोस्"
                onClick={handleClearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}

            {dropdownOpen && normalizedSearch ? (
              <div
                role="listbox"
                aria-label="सदस्य खोज नतिजा"
                className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-border bg-popover shadow-lg"
              >
                <div className="flex items-center justify-between border-b border-border/70 bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
                  <span>{isDebouncing || isSearchingCandidates ? 'खोज्दैछ...' : `खोज परिणाम: ${toNepaliDigits(matchingCandidates.length)}`}</span>
                  <span className="hidden sm:inline">सदस्य छान्नुहोस्</span>
                </div>
                {isSearchingCandidates || isDebouncing ? (
                  <p role="status" className="px-3 py-4 text-center text-xs text-muted-foreground">कारोबार खोज्दैछ...</p>
                ) : matchingCandidates.length > 0 ? (
                  <div className="max-h-72 divide-y divide-border/50 overflow-y-auto">
                    {matchingCandidates.map((candidate, index) => {
                      const isSelected = candidate.id === selectedCandidateId;
                      const isHighlighted = index === highlightedIndex;
                      return (
                        <button
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          key={candidate.id}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            selectCandidate(candidate);
                          }}
                          onMouseEnter={() => setHighlightedIndex(index)}
                          className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors ${
                            isHighlighted || isSelected ? 'bg-accent text-accent-foreground' : 'hover:bg-muted/60'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2">
                              <span className="font-semibold text-foreground">{candidate.vehicleNumber}</span>
                              {candidate.memberNumber ? (
                                <span className="text-xs text-muted-foreground">({candidate.memberNumber})</span>
                              ) : null}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {candidate.ownerName || '—'}
                              {candidate.phone ? ` | ${candidate.phone}` : ''}
                              {candidate.branchName ? ` | ${candidate.branchName}` : ''}
                            </p>
                          </div>
                          {isSelected ? <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                    “{debouncedSearch || normalizedSearch}” का लागि सदस्य वा कारोबार भेटिएन।
                  </p>
                )}
              </div>
            ) : null}
          </div>
          <Button type="submit" className="h-10 gap-2" disabled={!normalizedSearch || isLoading}>
            <Search className="h-4 w-4" aria-hidden="true" />खोज्नुहोस्
          </Button>
          <Button type="button" variant="outline" className="h-10 gap-2" onClick={() => void handleRefresh()} disabled={!selectedCandidate || isRefreshing}>
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />ताजा गर्नुहोस्
          </Button>
          <Button type="button" variant="outline" className="h-10 gap-2" onClick={exportCsv} disabled={!selectedCandidate || selectedRows.length === 0}>
            <Download className="h-4 w-4" aria-hidden="true" />Excel निकाल्नुहोस्
          </Button>
          <Button type="button" variant="outline" className="h-10 gap-2" onClick={() => void exportPdf()} disabled={!selectedCandidate || selectedRows.length === 0 || isExportingPdf} loading={isExportingPdf}>
            <FileDown className="h-4 w-4" aria-hidden="true" />PDF निकाल्नुहोस्
          </Button>
        </form>
        {(isLoading || error) ? (
          <div className="flex justify-end border-t border-border pt-3">
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {isLoading ? 'कारोबार लोड हुँदैछ...' : error ? 'कारोबार उपलब्ध छैन' : ''}
            </span>
          </div>
        ) : null}
      </section>

      {error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">कारोबार इतिहास लोड गर्न सकिएन: {error}</p> : null}
      {(fiscalYearsError || memberVehiclesError) ? (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          थप सदस्य/सवारी विवरण लोड भएन; उपलब्ध कारोबार विवरणबाट खोजी जारी छ।
        </p>
      ) : null}

      <section className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-sm sm:p-6">
        <div className="text-center">
          <h1 className="text-xl font-bold tracking-tight text-foreground">{header.details.organizationName || '—'}</h1>
          <p className="mt-1 text-sm text-muted-foreground">हेटौंडा ४, पारिजातपथ</p>
          <h2 className="mt-2 text-lg font-semibold text-foreground">{header.details.reportTitle}</h2>
        </div>

        {!selectedCandidate ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            रिपोर्ट हेर्न सवारी नम्बर, धनीको नाम, फोन नम्बर वा सदस्य नम्बर खोज्नुहोस्।
          </p>
        ) : (
          <>
            <div className="grid gap-x-6 gap-y-2 border-t border-border/60 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {selectedProfileEntries.map((entry) => {
                const isMultiLineOwner = entry.lines.length > 1;
                return (
                  <div key={entry.key} className="space-y-0.5">
                    {entry.lines.map((line) => (
                      <p key={line.label}>
                        <span className={isMultiLineOwner ? 'text-muted-foreground' : 'text-foreground'}>
                          {line.label}:
                        </span>{' '}
                        <span className="font-normal text-foreground">{line.value || '—'}</span>
                      </p>
                    ))}
                  </div>
                );
              })}
            </div>
            {tqmsVehicleError ? <p role="status" className="text-xs text-amber-700">TQMS का बीमा तथा अनुपालन विवरण लोड भएन: {tqmsVehicleError}</p> : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">कारोबार इतिहास</h3>
              <div className="flex items-center gap-3 text-sm">
                <span className="text-muted-foreground">{toNepaliDigits(selectedRows.length)} कारोबार</span>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button type="button" variant="outline" size="sm" className="gap-2">
                      <Columns3 className="h-4 w-4" aria-hidden="true" />Columns
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-56 space-y-2">
                    <p className="text-sm font-semibold">कुन column देखाउने?</p>
                    {REPORT_COLUMNS.map((column) => (
                      <label key={column.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={visibleColumns.includes(column.id)}
                          onCheckedChange={(checked) => setVisibleColumns((current) => checked === true
                            ? [...current, column.id]
                            : current.filter((value) => value !== column.id))}
                        />
                        {column.label}
                      </label>
                    ))}
                  </PopoverContent>
                </Popover>
              </div>
            </div>
            <ReportSearchBar
              id="member-transaction-table-search"
              value={tableSearch}
              onChange={(value) => {
                setTableSearch(value);
                setPage(1);
              }}
              placeholder="रसिद नं., मिति, कैफियत वा रकम खोज्नुहोस्..."
              totalCount={filteredTransactionRows.length}
              exactMatchCount={exactMatchRowIds.size}
              isLoading={isLoading}
              countLabel="कारोबार"
            />
            <DataTable
              columns={columns}
              data={pageRows}
              getRowId={(row) => row.id}
              getRowClassName={(row) => (exactMatchRowIds.has(row.id) ? 'report-exact-row-blink' : undefined)}
              isLoading={isLoading}
              loadingLabel="सदस्य कारोबार इतिहास लोड हुँदैछ..."
              emptyState={{ title: 'कारोबार इतिहास भेटिएन', description: 'यस सदस्यका लागि BillResource कारोबार उपलब्ध छैन।' }}
              tableClassName="min-w-[760px]"
              containerClassName="rounded-md border-border/80"
              footer={tableFooter}
            />
            <DataTablePagination
              page={currentPage}
              pageSize={pageSize}
              total={filteredTransactionRows.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              labels={{ ariaLabel: 'सदस्य कारोबार रिपोर्ट पृष्ठहरू' }}
            />
          </>
        )}
      </section>
    </section>
  );
}
