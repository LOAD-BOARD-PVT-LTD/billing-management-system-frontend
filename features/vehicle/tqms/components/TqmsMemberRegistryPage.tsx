'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, FileDown, Flag, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/data-tables/DataTable';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { ErrorState } from '@/components/feedback/ErrorState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import {
  extractEditableVehicleTags,
  formatVehicleTagLabel,
} from '@/features/billing/api/vehicle-resource.api';
import {
  fetchProjectedTqmsMemberRegistry,
  isEligibleTqmsRegistryVehicle,
} from '@/features/vehicle/tqms/api/tqms-member-registry.api';
import { useTqmsMemberRegistry } from '@/features/vehicle/tqms/hooks/useTqmsMemberRegistry';
import type { TqmsRegistryVehicle } from '@/features/vehicle/tqms/model/tqms-member-registry';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { vehicleResourceKeys } from '@/lib/query/query-keys';
import { exportReportExcel, exportReportPdf, type ReportExportTemplate } from '@/shared/report-export';
import { toNepaliDigits } from '@/utils/numbers';

const PAGE_SIZE_OPTIONS = [25, 50, 100];
type VehicleNumberSummary = {
  uniqueNumbers: string[];
  duplicateNumbers: Array<{ number: string; count: number }>;
};

function summarizeVehicleNumbers(rows: TqmsRegistryVehicle[]): VehicleNumberSummary {
  const numberGroups = new Map<string, { number: string; count: number }>();
  rows.forEach((row) => {
    const number = row.vehicleNumber.trim();
    const key = (row.normalizedVehicleNumber || number).trim().toLocaleLowerCase();
    if (!key || !number || number === '—') return;
    const existing = numberGroups.get(key);
    if (existing) existing.count += 1;
    else numberGroups.set(key, { number, count: 1 });
  });
  const groupedNumbers = [...numberGroups.values()].sort((left, right) => left.number.localeCompare(right.number, 'ne'));
  return {
    uniqueNumbers: groupedNumbers.map(({ number }) => number),
    duplicateNumbers: groupedNumbers.filter(({ count }) => count > 1),
  };
}

function downloadCsv(rows: TqmsRegistryVehicle[], organizationName: string) {
  const template: ReportExportTemplate<TqmsRegistryVehicle> = {
    id: 'tqms-member-registry',
    filename: 'tqms-member-registry',
    sheetName: 'TQMS सदस्य दर्ता',
    orientation: 'landscape',
    header: {
      organizationName,
      title: 'TQMS सदस्य दर्ता सूची',
    },
    columns: [
      { id: 'serial', label: 'सि.नं.', width: 32, align: 'center', pdfValue: (_r, i) => toNepaliDigits(i + 1), excelValue: (_r, i) => i + 1 },
      { id: 'vehicleNumber', label: 'सवारी नम्बर', width: 82, pdfValue: (r) => r.vehicleNumber || '-' },
      { id: 'vehicleType', label: 'सवारी प्रकार', width: 65, pdfValue: (r) => r.vehicleType || '-' },
      { id: 'operator', label: 'संचालक', width: 95, pdfValue: (r) => r.operatorName ?? r.vehicleOwnerName ?? '-' },
      { id: 'owner', label: 'सवारी धनी', width: 95, pdfValue: (r) => r.vehicleOwnerName || '-' },
      { id: 'paperOwner', label: 'कागजी धनी', width: 85, pdfValue: (r) => r.paperOwnerName || '-' },
      { id: 'phone', label: 'फोन नम्बर', width: 65, pdfValue: (r) => r.phone || '-' },
      { id: 'branch', label: 'संघ शाखा', width: 65, pdfValue: (r) => r.branch || '-' },
      { id: 'status', label: 'स्थिति', width: 50, align: 'center', pdfValue: (r) => r.status || '-' },
      { id: 'flags', label: 'कालोसूची / विस्थापित', width: 70, pdfValue: (r) => [r.isBlacklisted ? 'कालोसूची' : '', r.isDisplaced ? 'विस्थापित' : ''].filter(Boolean).join(', ') || '-' },
      { id: 'address', label: 'ठेगाना', width: 85, pdfValue: (r) => r.address || '-' },
      { id: 'citizenship', label: 'नागरिकता नम्बर', width: 70, pdfValue: (r) => r.citizenshipNumber || '-' },
    ],
    summaryFooter: (list) => [{ label: `जम्मा सवारी: ${toNepaliDigits(list.length)} वटा` }],
  };
  exportReportExcel(template, rows);
}

export function TqmsMemberRegistryPage() {
  const { organization } = useOrganization();
  const { isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const { state: queryState, setQueryValues } = useUrlQueryState({
    search: '',
    page: '1',
    pageSize: String(DEFAULT_PAGE_SIZE),
  });
  const page = Math.max(1, Number.parseInt(queryState.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(queryState.pageSize, 10) || DEFAULT_PAGE_SIZE);
  const setPage = (nextPage: number) => setQueryValues({ page: String(Math.max(1, nextPage)) });
  const [search, setSearch] = useState(queryState.search);
  const debouncedInputSearch = useDebouncedValue(search, 300);
  const syncedUrlSearchRef = useRef(queryState.search);

  useEffect(() => {
    if (queryState.search !== syncedUrlSearchRef.current) {
      syncedUrlSearchRef.current = queryState.search;
      setSearch(queryState.search);
    }
  }, [queryState.search]);

  useEffect(() => {
    const trimmed = debouncedInputSearch.trim();
    if (trimmed !== syncedUrlSearchRef.current) {
      syncedUrlSearchRef.current = trimmed;
      setQueryValues({ search: trimmed, page: '1' });
    }
  }, [debouncedInputSearch, setQueryValues]);

  const [forceLegacyFallback, setForceLegacyFallback] = useState(false);
  const debouncedSearch = debouncedInputSearch.trim().toLocaleLowerCase();
  const projectedParams = useMemo(() => ({
    page,
    pageSize,
    ...(debouncedInputSearch.trim() ? { search: debouncedInputSearch.trim() } : {}),
  }), [debouncedInputSearch, page, pageSize]);
  const projectedQuery = useQuery({
    queryKey: [...vehicleResourceKeys.all, 'tqms-member-registry-projected', projectedParams],
    queryFn: ({ signal }) => fetchProjectedTqmsMemberRegistry(projectedParams, signal),
    enabled: isProjectedApiEnabled && !forceLegacyFallback,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const isProjectedEmpty = Boolean(
    projectedQuery.data
    && !debouncedInputSearch.trim()
    && projectedQuery.data.total === 0
    && projectedQuery.data.rows.length === 0,
  );
  useEffect(() => {
    if (isProjectedEmpty || projectedQuery.isError) {
      setForceLegacyFallback(true);
    }
  }, [isProjectedEmpty, projectedQuery.isError]);
  const useProjected = Boolean(
    isProjectedApiEnabled
    && !forceLegacyFallback
    && !isProjectedEmpty
    && !projectedQuery.isError
    && projectedQuery.data,
  );
  const shouldRunLegacy = !bootstrapLoading && (
    !isProjectedApiEnabled
    || forceLegacyFallback
    || isProjectedEmpty
    || projectedQuery.isError
    || (!projectedQuery.isLoading && !projectedQuery.data)
  );

  const {
    vehicles,
    branchFilter,
    isLoading: legacyIsLoading,
    isRefreshing: legacyRefreshing,
    error: legacyError,
    reload: legacyReload,
  } = useTqmsMemberRegistry(shouldRunLegacy);

  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const indexedActiveVehicles = useMemo(
    () => (shouldRunLegacy
      ? vehicles
          .filter((vehicle) => isEligibleTqmsRegistryVehicle(vehicle, { requireActiveStatus: false }))
          .map((vehicle) => ({
            vehicle,
            searchText: [
              vehicle.vehicleNumber,
              vehicle.normalizedVehicleNumber,
              vehicle.vehicleType,
              vehicle.vehicleOwnerName,
              vehicle.operatorName ?? '',
              vehicle.paperOwnerName ?? '',
              vehicle.citizenshipNumber,
              vehicle.phone,
              vehicle.branch,
              vehicle.status,
              vehicle.blacklistedReason ?? '',
              vehicle.displacedReason ?? '',
              ...(vehicle.tags ?? []),
            ].join(' ').toLocaleLowerCase(),
          }))
      : []),
    [shouldRunLegacy, vehicles],
  );

  const activeVehicles = useMemo(
    () => indexedActiveVehicles.map((entry) => entry.vehicle),
    [indexedActiveVehicles],
  );

  const filteredVehicles = useMemo(() => {
    if (useProjected && projectedQuery.data) return projectedQuery.data.rows;
    if (!debouncedSearch) return activeVehicles;
    return indexedActiveVehicles
      .filter((entry) => entry.searchText.includes(debouncedSearch))
      .map((entry) => entry.vehicle);
  }, [activeVehicles, debouncedSearch, indexedActiveVehicles, projectedQuery.data, useProjected]);

  const totalCount = useProjected && projectedQuery.data ? projectedQuery.data.total : filteredVehicles.length;
  const activeTotalCount = useProjected && projectedQuery.data ? projectedQuery.data.total : activeVehicles.length;
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(page, pageCount);
  const rows = useProjected && projectedQuery.data
    ? projectedQuery.data.rows
    : filteredVehicles.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const isLoading = useProjected
    ? (projectedQuery.isLoading && !projectedQuery.data)
    : ((isProjectedApiEnabled && projectedQuery.isLoading) || legacyIsLoading);
  const isRefreshing = useProjected ? projectedQuery.isFetching : legacyRefreshing;
  const error = useProjected
    ? (projectedQuery.error instanceof Error ? projectedQuery.error.message : null)
    : legacyError;
  const reload = useProjected
    ? () => projectedQuery.refetch()
    : () => {
        setForceLegacyFallback(false);
        return legacyReload();
      };
  const columns = useMemo<DataTableColumn<TqmsRegistryVehicle>[]>(() => [
    {
      id: 'vehicleNumber',
      header: 'सवारी नम्बर',
      cell: (vehicle) => (
        <div className="space-y-0.5">
          <p className="font-medium">{vehicle.vehicleNumber}</p>
          {vehicle.memberNumber ? (
            <p className="text-[11px] text-muted-foreground">सदस्य: {vehicle.memberNumber}</p>
          ) : null}
        </div>
      ),
      headerClassName: 'min-w-44',
    },
    {
      id: 'vehicleType',
      header: 'सवारी प्रकार',
      cell: (vehicle) => vehicle.vehicleType,
      headerClassName: 'min-w-32',
    },
    {
      id: 'owner',
      header: 'सवारी धनी / संचालक',
      cell: (vehicle) => {
        const showOperator = Boolean(
          vehicle.operatorName && vehicle.operatorName.trim() !== vehicle.vehicleOwnerName.trim(),
        );
        const showPaperOwner = Boolean(
          vehicle.paperOwnerName
          && vehicle.paperOwnerName.trim() !== vehicle.vehicleOwnerName.trim()
          && vehicle.paperOwnerName.trim() !== (vehicle.operatorName ?? '').trim(),
        );
        return (
          <div className="max-w-64 space-y-0.5">
            <p className="break-words">{vehicle.vehicleOwnerName}</p>
            {showOperator ? (
              <p className="break-words text-xs text-muted-foreground">संचालक: {vehicle.operatorName}</p>
            ) : null}
            {showPaperOwner ? (
              <p className="break-words text-xs text-muted-foreground">कागजी धनी: {vehicle.paperOwnerName}</p>
            ) : null}
            {vehicle.address ? (
              <p className="line-clamp-2 break-words text-[11px] text-muted-foreground">{vehicle.address}</p>
            ) : null}
          </div>
        );
      },
      headerClassName: 'min-w-52',
    },
    {
      id: 'citizenshipNumber',
      header: 'नागरिकता नं.',
      cell: (vehicle) => <span className="whitespace-nowrap">{vehicle.citizenshipNumber || '—'}</span>,
      headerClassName: 'min-w-32',
    },
    {
      id: 'phone',
      header: 'फोन नम्बर',
      cell: (vehicle) => <span className="whitespace-nowrap">{vehicle.phone || '—'}{vehicle.isDummyPhoneUsed ? <span className="ml-1 text-[10px] text-amber-700" title="TQMS ले dummy phone जनाएको छ">(dummy)</span> : null}</span>,
      headerClassName: 'min-w-32',
    },
    {
      id: 'branch',
      header: 'संघ शाखा',
      cell: (vehicle) => vehicle.branch || '—',
      headerClassName: 'min-w-32',
    },
    {
      id: 'status',
      header: 'स्थिति / ट्याग',
      cell: (vehicle) => {
        const statusUpper = vehicle.status.trim().toUpperCase();
        const editableTags = extractEditableVehicleTags(vehicle.tags ?? []).allTags;
        const statusClassName = statusUpper === 'ACTIVE'
          ? 'bg-emerald-50 text-emerald-700'
          : statusUpper === 'BLACKLISTED'
            ? 'bg-destructive/10 text-destructive'
            : statusUpper === 'DISPLACED'
              ? 'bg-amber-50 text-amber-800'
              : 'bg-slate-100 text-slate-700';
        return (
          <div className="flex flex-wrap items-center gap-1">
            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${statusClassName}`}>
              {vehicle.status || '—'}
            </span>
            {vehicle.isBlacklisted ? (
              <Badge
                variant="destructive"
                className="whitespace-nowrap rounded-full text-[11px]"
                title={vehicle.blacklistedReason ?? undefined}
                icon={<ShieldAlert className="size-3" aria-hidden="true" />}
              >
                कालोसूची
              </Badge>
            ) : null}
            {vehicle.isDisplaced ? (
              <Badge
                variant="outline"
                className="whitespace-nowrap rounded-full border-amber-300 bg-amber-50 text-[11px] text-amber-800"
                title={vehicle.displacedReason ?? undefined}
                icon={<Flag className="size-3 fill-current" aria-hidden="true" />}
              >
                विस्थापित
              </Badge>
            ) : null}
            {editableTags.map((tag) => (
              <Badge key={tag} variant="outline" className="text-[11px] font-normal">
                {formatVehicleTagLabel(tag)}
              </Badge>
            ))}
          </div>
        );
      },
      headerClassName: 'min-w-44',
    },
  ], []);

  const changePageSize = (value: number) => {
    setQueryValues({ pageSize: String(Math.max(1, value)), page: '1' });
  };

  const handleDownloadPdf = async () => {
    setIsDownloadingPdf(true);
    setPdfError(null);
    try {
      const vehicleNumberSummary = summarizeVehicleNumbers(filteredVehicles);
      if (vehicleNumberSummary.uniqueNumbers.length === 0 && vehicleNumberSummary.duplicateNumbers.length === 0) {
        throw new Error('डाउनलोड गर्न सवारी नम्बर उपलब्ध छैन।');
      }
      const duplicateCountByNumber = new Map(
        vehicleNumberSummary.duplicateNumbers.map((item) => [item.number, item.count]),
      );
      const pdfRows = vehicleNumberSummary.uniqueNumbers.map((number) => ({
        number,
        count: duplicateCountByNumber.get(number) ?? 1,
      }));
      const template: ReportExportTemplate<{ number: string; count: number }> = {
        id: 'tqms-unique-vehicle-numbers',
        filename: 'tqms-unique-vehicle-numbers',
        sheetName: 'सवारी नम्बर',
        orientation: 'portrait',
        header: {
          organizationName: organization.nameNepali,
          title: 'TQMS अद्वितीय सवारी नम्बर सूची',
          rightMeta: `दोहोरो नम्बर: ${toNepaliDigits(vehicleNumberSummary.duplicateNumbers.length)}`,
        },
        columns: [
          { id: 'serial', label: 'सि.नं.', width: 20, align: 'center', pdfValue: (_r, i) => toNepaliDigits(i + 1), excelValue: (_r, i) => i + 1 },
          { id: 'number', label: 'सवारी नम्बर', width: 65, pdfValue: (r) => r.number },
          { id: 'count', label: 'संख्या', width: 25, align: 'center', pdfValue: (r) => toNepaliDigits(r.count), excelValue: (r) => r.count },
        ],
        summaryFooter: () => [
          { label: `जम्मा अद्वितीय सवारी: ${toNepaliDigits(vehicleNumberSummary.uniqueNumbers.length)}` },
          { label: `दोहोरो सवारी नम्बर: ${toNepaliDigits(vehicleNumberSummary.duplicateNumbers.length)}` },
        ],
      };
      await exportReportPdf(template, pdfRows);
    } catch (cause) {
      setPdfError(cause instanceof Error ? cause.message : 'सवारी नम्बर PDF बनाउन सकिएन।');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <section className="space-y-5 pb-8">
      <header>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">TQMS सदस्य सूची</h1>
        <p className="mt-1 text-sm text-muted-foreground">TQMS मा दर्ता भएका सवारीसाधन र धनी विवरण खोज्नुहोस्।</p>
      </header>

      <Card className="space-y-4 rounded-lg border-border/80 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              placeholder="सवारी नम्बर, धनीको नाम, फोन वा शाखा खोज्नुहोस्"
              aria-label="TQMS सवारी खोज्नुहोस्"
              className="h-10 pl-9"
            />
          </div>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="outline" size="sm" className="h-10 gap-2" onClick={() => void reload()} disabled={isRefreshing}>
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">ताजा गर्नुहोस्</span>
              <span className="sm:hidden">ताजा</span>
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-10 gap-2" onClick={handleDownloadPdf} disabled={filteredVehicles.length === 0 || isDownloadingPdf}>
              <FileDown className="h-4 w-4" aria-hidden="true" />
              {isDownloadingPdf ? 'PDF तयार गर्दैछ…' : 'सवारी नम्बर PDF'}
            </Button>
            <Button type="button" size="sm" className="h-10 gap-2" onClick={() => downloadCsv(filteredVehicles, organization.nameNepali)} disabled={filteredVehicles.length === 0}>
              <Download className="h-4 w-4" aria-hidden="true" />Excel निकाल्नुहोस्
            </Button>
          </div>
        </div>
        {pdfError ? <p role="alert" className="text-sm text-destructive">{pdfError}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <p aria-live="polite">कुल दर्ता सवारी: <span className="font-semibold text-foreground">{toNepaliDigits(activeTotalCount)}</span>{debouncedSearch ? ` · खोज नतिजा: ${toNepaliDigits(totalCount)}` : ''}</p>
          <p>TQMS शाखा फिल्टर: {branchFilter || 'सबै शाखा'}</p>
        </div>
      </Card>

      {error ? <ErrorState title="TQMS सदस्य सूची लोड गर्न सकिएन" description={error} retryLabel="फेरि प्रयास गर्नुहोस्" onRetry={() => void reload()} /> : null}

      {!error ? (
        <Card className="overflow-hidden rounded-lg border-border/80 shadow-sm">
          <DataTable
            columns={columns}
            data={rows}
            getRowId={(vehicle) => vehicle.id}
            isLoading={isLoading}
            loadingLabel="TQMS सवारी सूची लोड हुँदैछ..."
            ariaLabel="TQMS सदस्य सवारी सूची"
            emptyState={{
              title: debouncedSearch ? 'खोजसँग मिल्ने सवारी भेटिएन' : 'TQMS सवारी भेटिएन',
              description: debouncedSearch ? 'अर्को सवारी नम्बर, धनीको नाम वा फोन खोज्नुहोस्।' : 'TQMS endpoint बाट सवारी सूची खाली आयो।',
            }}
            tableClassName="min-w-[850px]"
            containerClassName="rounded-none border-0"
          />
          <DataTablePagination
            page={currentPage}
            pageSize={pageSize}
            total={totalCount}
            onPageChange={setPage}
            onPageSizeChange={changePageSize}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            pageSizeSelectId="tqms-page-size"
            labels={{ ariaLabel: 'सदस्य सूची पृष्ठहरू' }}
          />
        </Card>
      ) : null}
    </section>
  );
}
