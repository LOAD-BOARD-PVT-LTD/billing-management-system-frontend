'use client';

import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CarFront, Download, ExternalLink, RefreshCw, Search, Users } from 'lucide-react';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { useMemberVehicles } from '@/features/members/hooks/use-member-vehicles';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { useVehicleOwnersProjectedList } from '@/features/vehicle/hooks/useVehiclesProjected';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { exportReportExcel, type ReportExportTemplate } from '@/shared/report-export';
import { toNepaliDigits } from '@/utils/numbers';
import { getOptionalTqmsUrl } from '@/lib/config/tqms';

type OwnerGroupVehicle = Pick<MemberVehicleDetails, 'vehicleId' | 'vehicleNumber' | 'tqmsVehicleType'>;

type OwnerGroup = {
  key: string;
  name: string;
  type: string;
  phone: string;
  identityNumber: string;
  address: string;
  vehicles: OwnerGroupVehicle[];
};

function ownerKey(owner: {
  name: string;
  identityNumber: string;
  phone: string;
  address: string;
}) {
  const name = owner.name.trim().toLocaleLowerCase();
  const identity = owner.identityNumber.trim().toLocaleLowerCase();
  if (identity) return `identity:${identity}`;

  const phone = owner.phone.trim().toLocaleLowerCase();
  if (phone) return `phone:${name}:${phone}`;

  return `name:${name}:${owner.address.trim().toLocaleLowerCase()}`;
}

function groupVehicles(vehicles: MemberVehicleDetails[]): OwnerGroup[] {
  const groups = new Map<string, OwnerGroup>();
  for (const vehicle of vehicles) {
    const ownerEntries = vehicle.owners && vehicle.owners.length > 0
      ? vehicle.owners
      : [{
          name: vehicle.sawariDhaniName,
          type: vehicle.ownerType,
          phone: vehicle.phone,
          identityNumber: vehicle.identityNumber,
          address: vehicle.address,
        }];

    for (const owner of ownerEntries) {
      const key = ownerKey(owner);
      const group = groups.get(key);
      if (group) {
        const alreadyIncluded = group.vehicles.some(
          (entry) => (vehicle.vehicleId && entry.vehicleId === vehicle.vehicleId)
            || (!vehicle.vehicleId && entry.vehicleNumber === vehicle.vehicleNumber),
        );
        if (!alreadyIncluded) {
          group.vehicles.push(vehicle);
        }
        if (!group.phone && owner.phone) group.phone = owner.phone;
        if (!group.identityNumber && owner.identityNumber) group.identityNumber = owner.identityNumber;
        if (!group.address && owner.address) group.address = owner.address;
        if (!group.type && owner.type) group.type = owner.type;
        continue;
      }

      groups.set(key, {
        key,
        name: owner.name || '—',
        type: owner.type,
        phone: owner.phone,
        identityNumber: owner.identityNumber,
        address: owner.address,
        vehicles: [vehicle],
      });
    }
  }

  return [...groups.values()].sort((left, right) => left.name.localeCompare(right.name, 'ne'));
}

function downloadOwnerCsv(owners: OwnerGroup[], organizationName: string) {
  const template: ReportExportTemplate<OwnerGroup> = {
    id: 'tqms-owner-directory',
    filename: 'tqms-owner-directory',
    sheetName: 'TQMS सवारी धनी',
    orientation: 'landscape',
    header: {
      organizationName,
      title: 'TQMS सवारी धनी निर्देशिका',
    },
    columns: [
      { id: 'serial', label: 'सि.नं.', width: 32, align: 'center', pdfValue: (_r, i) => toNepaliDigits(i + 1), excelValue: (_r, i) => i + 1 },
      { id: 'name', label: 'नाम', width: 110, pdfValue: (o) => o.name || '-' },
      { id: 'type', label: 'धनी प्रकार', width: 65, pdfValue: (o) => o.type || '-' },
      { id: 'phone', label: 'फोन नम्बर', width: 68, pdfValue: (o) => o.phone || '-' },
      { id: 'identityNumber', label: 'पहिचान नम्बर', width: 75, pdfValue: (o) => o.identityNumber || '-' },
      { id: 'address', label: 'ठेगाना', width: 95, pdfValue: (o) => o.address || '-' },
      { id: 'count', label: 'कुल सवारी', width: 45, align: 'center', pdfValue: (o) => toNepaliDigits(o.vehicles.length), excelValue: (o) => o.vehicles.length },
      { id: 'vehicles', label: 'सवारी नम्बरहरू', width: 140, pdfValue: (o) => o.vehicles.map((v) => v.vehicleNumber || v.vehicleId).join(', ') },
    ],
    summaryFooter: (rows) => [{ label: `जम्मा सवारी धनी: ${toNepaliDigits(rows.length)} जना` }],
  };
  exportReportExcel(template, owners);
}

function lastSyncLabel(date: Date | null) {
  if (!date) return 'अहिलेसम्म sync भएको छैन';
  return `अन्तिम sync: ${date.toLocaleString('en-GB')}`;
}

export function TqmsOwnerDirectoryPage() {
  const { organization } = useOrganization();
  const tenant = useOptionalTenantContext();
  const { isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const { state: queryState, setQueryValues } = useUrlQueryState({
    search: '',
    page: '1',
    pageSize: String(DEFAULT_PAGE_SIZE),
  });
  const page = Math.max(1, Number.parseInt(queryState.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(queryState.pageSize, 10) || DEFAULT_PAGE_SIZE);
  const setPage = (nextPage: number) => setQueryValues({ page: String(Math.max(1, nextPage)) });
  const setPageSize = (nextSize: number) => setQueryValues({ pageSize: String(Math.max(1, nextSize)), page: '1' });
  const [search, setSearch] = useState(queryState.search);
  const debouncedSearch = useDebouncedValue(search, 300);
  const syncedUrlSearchRef = useRef(queryState.search);
  const [expandedOwner, setExpandedOwner] = useState<string | null>(null);

  useEffect(() => {
    if (queryState.search !== syncedUrlSearchRef.current) {
      syncedUrlSearchRef.current = queryState.search;
      setSearch(queryState.search);
    }
  }, [queryState.search]);

  useEffect(() => {
    const trimmed = debouncedSearch.trim();
    if (trimmed !== syncedUrlSearchRef.current) {
      syncedUrlSearchRef.current = trimmed;
      setQueryValues({ search: trimmed, page: '1' });
    }
  }, [debouncedSearch, setQueryValues]);

  const projectedQuery = useVehicleOwnersProjectedList({
    page,
    pageSize,
    search: debouncedSearch.trim() || undefined,
  }, isProjectedApiEnabled);
  const useProjected = Boolean(isProjectedApiEnabled && projectedQuery.data);
  const shouldRunLegacy = !bootstrapLoading && (!isProjectedApiEnabled || (!projectedQuery.isLoading && !projectedQuery.data));

  const {
    vehicles: sanghVehicles,
    branchFilter,
    isLoading: legacyLoading,
    isRefreshing: legacyRefreshing,
    lastSyncedAt: legacyLastSyncedAt,
    error: legacyError,
    reload: legacyReload,
  } = useMemberVehicles(shouldRunLegacy);
  const lastSyncedAt = useProjected
    ? (projectedQuery.dataUpdatedAt ? new Date(projectedQuery.dataUpdatedAt) : null)
    : legacyLastSyncedAt;

  const deferredSearch = useDeferredValue(search);
  const indexedOwnerGroups = useMemo(
    () => (shouldRunLegacy
      ? groupVehicles(sanghVehicles).map((owner) => ({
          owner,
          searchText: [
            owner.name,
            owner.type,
            owner.phone,
            owner.identityNumber,
            owner.address,
            ...owner.vehicles.flatMap((vehicle) => [vehicle.vehicleId, vehicle.vehicleNumber, vehicle.tqmsVehicleType]),
          ].join(' ').toLocaleLowerCase(),
        }))
      : []),
    [sanghVehicles, shouldRunLegacy],
  );
  const ownerGroups = useMemo(
    () => (useProjected && projectedQuery.data
      ? projectedQuery.data.rows
      : indexedOwnerGroups.map((entry) => entry.owner)),
    [indexedOwnerGroups, projectedQuery.data, useProjected],
  );
  const filteredOwners = useMemo(() => {
    if (useProjected && projectedQuery.data) return projectedQuery.data.rows;
    const term = deferredSearch.trim().toLocaleLowerCase();
    if (!term) return ownerGroups;
    return indexedOwnerGroups
      .filter((entry) => entry.searchText.includes(term))
      .map((entry) => entry.owner);
  }, [deferredSearch, indexedOwnerGroups, ownerGroups, projectedQuery.data, useProjected]);

  const totalOwnersCount = useProjected && projectedQuery.data
    ? projectedQuery.data.totalOwners
    : ownerGroups.length;
  const filteredOwnersCount = useProjected && projectedQuery.data
    ? projectedQuery.data.totalOwners
    : filteredOwners.length;
  const vehicleCount = useProjected && projectedQuery.data
    ? projectedQuery.data.totalVehicles
    : sanghVehicles.length;
  const pageCount = Math.max(1, Math.ceil(filteredOwnersCount / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageOwners = useProjected && projectedQuery.data
    ? projectedQuery.data.rows
    : filteredOwners.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const isLoading = useProjected
    ? (projectedQuery.isLoading && !projectedQuery.data)
    : ((isProjectedApiEnabled && projectedQuery.isLoading) || legacyLoading);
  const isRefreshing = useProjected ? projectedQuery.isFetching : legacyRefreshing;
  const error = useProjected
    ? (projectedQuery.error instanceof Error ? projectedQuery.error.message : null)
    : legacyError;
  const reload = useProjected ? () => projectedQuery.refetch() : legacyReload;
  const activeBranchDisplay = tenant?.sanghBranch?.trim() || branchFilter || 'सबै शाखा';
  const addOwnerUrl = getOptionalTqmsUrl('/admin/vehicle/owner/new');

  return (
    <section className="space-y-4 pb-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">सवारी धनी विवरण</h1>
        <p className="mt-1 text-sm text-muted-foreground">TQMS मा भएका धनी र उनीहरूसँग सम्बन्धित सवारी हेर्नुहोस्।</p>
      </header>

      <Card className="space-y-3 rounded-lg border-border/80 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <Users aria-hidden="true" className="size-4 text-primary" />
            सवारी धनी विवरण
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-right">
              {addOwnerUrl ? (
                <Button asChild variant="secondary" size="sm" className="h-9 gap-2">
                  <a href={addOwnerUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink aria-hidden="true" className="size-4" /> Add Owner
                  </a>
                </Button>
              ) : (
                <>
                  <Button type="button" disabled variant="secondary" size="sm" className="h-9 gap-2">
                    <ExternalLink aria-hidden="true" className="size-4" /> Add Owner
                  </Button>
                  <p className="mt-1 text-[11px] text-muted-foreground">TQMS URL कन्फिगर गरिएको छैन।</p>
                </>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-2"
              onClick={() => downloadOwnerCsv(filteredOwners, organization.nameNepali)}
              disabled={filteredOwners.length === 0}
            >
              <Download aria-hidden="true" className="size-4" /> Excel निकाल्नुहोस्
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-9 gap-2" onClick={() => void reload()} disabled={isRefreshing}>
              <RefreshCw aria-hidden="true" className={`size-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              ताजा गर्नुहोस्
            </Button>
          </div>
        </div>

        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="नाम वा फोन नम्बरबाट धनी खोज्नुहोस्"
            aria-label="नाम वा फोन नम्बरबाट धनी खोज्नुहोस्"
            className="h-10 pl-9"
          />
        </div>
        <div className="border-t border-border pt-2 text-xs text-muted-foreground">
          <p aria-live="polite">
            कुल धनी: <span className="font-semibold text-foreground">{toNepaliDigits(totalOwnersCount)}</span>
            {search.trim() ? ` · खोज नतिजा: ${toNepaliDigits(filteredOwnersCount)}` : ''}
            {' · सवारी: '}{toNepaliDigits(vehicleCount)}
          </p>
          <p className="mt-1">स्रोत: TQMS synced VehicleResource · {activeBranchDisplay} · {lastSyncLabel(lastSyncedAt)}</p>
        </div>
      </Card>

      {error ? (
        <Card role="alert" className="p-4 text-sm text-destructive">
          सवारी धनी विवरण लोड गर्न सकिएन: {error}
          <Button type="button" variant="link" size="sm" onClick={() => void reload()}>फेरि प्रयास गर्नुहोस्</Button>
        </Card>
      ) : isLoading ? (
        <Card className="flex min-h-40 items-center justify-center p-6">
          <LoadingSpinner
            label="सवारी धनी विवरण लोड हुँदैछ..."
            description="TQMS synced data पढिँदैछ।"
          />
        </Card>
      ) : (
        <Card className="space-y-3 overflow-hidden rounded-lg border-border/80 p-3 shadow-sm sm:p-4">
          <Table className="min-w-[980px]">
              <TableHeader>
                <TableRow>
                  <TableHead>नाम</TableHead>
                  <TableHead>धनी प्रकार</TableHead>
                  <TableHead>फोन नम्बर</TableHead>
                  <TableHead>ठेगाना</TableHead>
                  <TableHead className="text-center">कुल सवारी</TableHead>
                  <TableHead className="text-right">कार्य</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageOwners.map((owner) => (
                  <Fragment key={owner.key}>
                    <TableRow className="align-middle">
                      <TableCell className="max-w-64 font-medium">
                        <p>{owner.name}</p>
                        {owner.vehicles.length > 0 ? (
                          <p className="mt-0.5 truncate text-[11px] font-normal text-muted-foreground" title={owner.vehicles.map((v) => v.vehicleNumber || v.vehicleId).join(', ')}>
                            {owner.vehicles.map((v) => v.vehicleNumber || v.vehicleId).join(', ')}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>{owner.type || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap">{owner.phone || '—'}</TableCell>
                      <TableCell className="max-w-72">{owner.address || '—'}</TableCell>
                      <TableCell className="text-center tabular-nums">{toNepaliDigits(owner.vehicles.length)}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 gap-2"
                          aria-expanded={expandedOwner === owner.key}
                          onClick={() => setExpandedOwner((current) => current === owner.key ? null : owner.key)}
                        >
                          <CarFront aria-hidden="true" className="size-4" />
                          {expandedOwner === owner.key ? 'लुकाउनुहोस्' : 'सवारी हेर्नुहोस्'}
                        </Button>
                      </TableCell>
                    </TableRow>
                    {expandedOwner === owner.key ? (
                      <TableRow className="bg-muted/20 hover:bg-muted/20">
                        <TableCell colSpan={6} className="p-3">
                          <h3 className="mb-2 text-xs font-semibold">{owner.name} का सवारीहरू</h3>
                          <Table className="text-xs" stickyHeader={false}>
                              <TableHeader>
                                <TableRow>
                                  <TableHead className="h-9 text-xs">सवारी नम्बर</TableHead>
                                  <TableHead className="h-9 text-xs">सवारी प्रकार</TableHead>
                                  <TableHead className="h-9 text-xs">सवारी ID</TableHead>
                                  <TableHead className="h-9 text-right text-xs">TQMS</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {owner.vehicles.map((vehicle) => {
                                  const vehicleUrl = getOptionalTqmsUrl(`/admin/vehicle/view/${encodeURIComponent(vehicle.vehicleId)}`);
                                  return (
                                    <TableRow key={vehicle.vehicleId}>
                                      <TableCell className="py-2 font-medium">{vehicle.vehicleNumber || '—'}</TableCell>
                                      <TableCell className="py-2">{vehicle.tqmsVehicleType || '—'}</TableCell>
                                      <TableCell className="py-2">{vehicle.vehicleId}</TableCell>
                                      <TableCell className="py-2 text-right">
                                        {vehicleUrl ? (
                                          <a
                                            href={vehicleUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-primary hover:underline"
                                          >
                                            <ExternalLink aria-hidden="true" className="size-3.5" /> हेर्नुहोस्
                                          </a>
                                        ) : (
                                          <span className="text-muted-foreground">—</span>
                                        )}
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                          </Table>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                ))}
                {pageOwners.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                      {search ? 'खोजसँग मिल्ने सवारी धनी भेटिएन।' : 'TQMS मा सवारी धनी उपलब्ध छैन।'}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
          </Table>
          <DataTablePagination
            page={currentPage}
            pageSize={pageSize}
            total={filteredOwnersCount}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            labels={{
              ariaLabel: 'सवारी धनी सूची पृष्ठ नेभिगेसन',
            }}
          />
        </Card>
      )}
    </section>
  );
}
