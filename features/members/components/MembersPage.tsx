'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DEFAULT_PAGE_SIZE } from '@/components/data-tables/DataTablePagination';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useMembers } from '@/features/members/hooks/use-members';
import { useMembersCounts, useMembersProjectedList } from '@/features/members/hooks/use-members-projected';
import { useMembersDirectory } from '@/features/members/hooks/use-members-directory';
import { useMemberVehicles } from '@/features/members/hooks/use-member-vehicles';
import { useMemberColumns } from '@/features/members/hooks/use-member-columns';
import {
  formatVehicleTagLabel,
  readVehicleTags,
  updateVehicleTags,
  type VehicleEditableTags,
  type VehicleManagementTag,
} from '@/features/billing/api/vehicle-resource.api';
import { resolveMembersWithDirectory } from '@/features/members/api/members-directory.api';
import type { MemberListRecord } from '@/features/members/model/member';
import { calculateMembers, isActiveMemberRecord } from '@/features/members/utils/member-calculations';
import { exportMembers } from '@/features/members/utils/export-members';
import { useFiscalYearManagement } from '@/features/settings/hooks/useFiscalYearManagement';
import { useDisplacedTaggingSetting } from '@/features/settings/hooks/useDisplacedTaggingSetting';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import { useVehicleBlacklist } from '@/features/vehicle/blacklist/hooks/useVehicleBlacklist';
import { useVehicleTypes } from '@/features/vehicle/type/hooks/useVehicleTypes';
import { useTqmsVehicleTypes } from '@/features/vehicle/mappings/tqms-vehicle-type/hooks/useTqmsVehicleTypes';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { memberKeys } from '@/lib/query/member-keys';
import { billingKeys, dashboardKeys, vehicleBlacklistKeys, vehicleResourceKeys } from '@/lib/query/query-keys';

import { MembersDialogs } from '@/features/members/components/MembersDialogs';
import { MembersHeader } from '@/features/members/components/MembersHeader';
import { MembersTable } from '@/features/members/components/MembersTable';
import { MembersTabs, type MemberTab } from '@/features/members/components/MembersTabs';
import { MembersToolbar } from '@/features/members/components/MembersToolbar';
import { useToast } from '@/components/ui/use-toast';
import { formatFiscalYearForDisplay } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { toNepaliDigits } from '@/utils/numbers';

const VALID_MEMBER_TABS: readonly MemberTab[] = ['all', 'active', 'new', 'inactive', 'displaced', 'blacklisted'];

function parseMemberTab(raw: string): MemberTab {
  return (VALID_MEMBER_TABS as readonly string[]).includes(raw) ? (raw as MemberTab) : 'all';
}

export function MembersPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const { organization } = useOrganization();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { visibleColumns, applyColumns } = useMemberColumns();

  const { state: queryState, setQueryValues } = useUrlQueryState({
    tab: 'all',
    fiscalYear: '',
    search: '',
    page: '1',
    pageSize: String(DEFAULT_PAGE_SIZE),
  });
  const tab = parseMemberTab(queryState.tab);
  const fiscalYearOverride = queryState.fiscalYear;
  const page = Math.max(1, Number.parseInt(queryState.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(queryState.pageSize, 10) || DEFAULT_PAGE_SIZE);
  const [search, setSearch] = useState(queryState.search);
  const debouncedSearch = useDebouncedValue(search, 300);
  const syncedUrlSearchRef = useRef(queryState.search);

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

  const setTab = (nextTab: MemberTab) => setQueryValues({ tab: nextTab, page: '1' });
  const setFiscalYearOverride = (nextFiscalYear: string) => setQueryValues({ fiscalYear: nextFiscalYear, page: '1' });
  const setPage = (nextPage: number) => setQueryValues({ page: String(Math.max(1, nextPage)) });
  const setPageSize = (nextSize: number) => setQueryValues({ pageSize: String(Math.max(1, nextSize)), page: '1' });

  const {
    fiscalYears,
    isLoading: fiscalYearsLoading,
    error: fiscalYearsError,
    reload: reloadFiscalYears,
  } = useFiscalYearManagement();

  const sortedFiscalYears = useMemo(
    () => [...fiscalYears].sort((left, right) => right.startDate.localeCompare(left.startDate)),
    [fiscalYears],
  );
  const defaultFiscalYear = sortedFiscalYears.find((year) => year.isDefault)
    ?? sortedFiscalYears.find((year) => year.status === 'ACTIVE')
    ?? sortedFiscalYears[0];
  const fiscalYear = fiscalYearOverride || defaultFiscalYear?.id || bootstrap?.fiscalYears?.currentFiscalYear || '';
  const selectedFiscalYear = sortedFiscalYears.find((year) => year.id === fiscalYear);
  const apiFiscalYear = selectedFiscalYear?.code?.trim()
    || selectedFiscalYear?.name?.trim()
    || fiscalYear
    || undefined;
  const hasBootstrapFiscalYears = Boolean(bootstrap?.fiscalYears?.currentFiscalYear);
  const fiscalYearReady = !bootstrapLoading && (!fiscalYearsLoading || hasBootstrapFiscalYears) && Boolean(apiFiscalYear);

  const countsQuery = useMembersCounts(apiFiscalYear, isProjectedApiEnabled && fiscalYearReady);
  const projectedListQuery = useMembersProjectedList({
    tab,
    fiscalYear: apiFiscalYear,
    search: debouncedSearch.trim() || undefined,
    page,
    pageSize,
  }, isProjectedApiEnabled && fiscalYearReady);

  const useProjectedMembers = Boolean(isProjectedApiEnabled && countsQuery.data && projectedListQuery.data);
  const hasUnresolvedStatusRows = Boolean(
    useProjectedMembers
    && projectedListQuery.data?.rows.some((row) => (
      (row.isBlacklisted && row.billingStatus === 'BLACKLISTED')
      || (row.isDisplaced && row.billingStatus === 'DISPLACED')
    )),
  );
  const activeMembersLookupQuery = useMembersProjectedList(
    {
      tab: 'active',
      fiscalYear: apiFiscalYear,
      page: 1,
      pageSize: Math.max(countsQuery.data?.counts.active ?? 0, 100),
    },
    useProjectedMembers && tab !== 'active' && tab !== 'inactive' && hasUnresolvedStatusRows,
  );
  const activeProjectedVehicleIds = useMemo(
    () => (
      activeMembersLookupQuery.data
        ? new Set(activeMembersLookupQuery.data.rows.map((row) => row.vehicleId))
        : null
    ),
    [activeMembersLookupQuery.data],
  );
  const shouldRunLegacy = fiscalYearReady && (
    !isProjectedApiEnabled
    || (!countsQuery.isLoading && !projectedListQuery.isLoading && (!countsQuery.data || !projectedListQuery.data))
  );

  const { records: receipts, isLoading: receiptsLoading, error: receiptsError, reload: reloadReceipts } = useReceipts({
    enabled: shouldRunLegacy,
  });
  const {
    records: blacklistedVehicles,
    isLoading: blacklistLoading,
    error: blacklistError,
    reload: reloadBlacklist,
    createMemberRecord,
    removeMemberRecord,
    isSaving: blacklistSaving,
  } = useVehicleBlacklist({ enabled: shouldRunLegacy });
  const {
    memberResources,
    isLoading: memberResourcesLoading,
    error: memberResourcesError,
    reload: reloadMemberResources,
    tagDisplaced,
    removeDisplaced,
    isSaving: memberSaving,
  } = useMembers({ enabled: shouldRunLegacy });
  const {
    vehicles: memberVehicles,
    isLoading: memberVehiclesLoading,
    error: memberVehiclesError,
    reload: reloadMemberVehicles,
  } = useMemberVehicles(shouldRunLegacy);
  const billingVehicleTypesQuery = useVehicleTypes({ enabled: shouldRunLegacy });
  const tqmsVehicleTypesQuery = useTqmsVehicleTypes(shouldRunLegacy);
  const { enabled: displacedTaggingEnabled } = useDisplacedTaggingSetting();
  const billingVehicleTypes = billingVehicleTypesQuery.records;
  const tqmsVehicleTypes = tqmsVehicleTypesQuery.data;

  const [detail, setDetail] = useState<MemberListRecord | null>(null);
  const [blacklistTarget, setBlacklistTarget] = useState<MemberListRecord | null>(null);
  const [removeBlacklistTarget, setRemoveBlacklistTarget] = useState<MemberListRecord | null>(null);
  const [memberTagsByVehicleId, setMemberTagsByVehicleId] = useState<Record<string, string[]>>({});
  const [isSavingTags, setIsSavingTags] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const {
    summary: membersDirectorySummary,
    category: membersDirectoryCategory,
    isLoading: membersDirectoryLoading,
    reload: reloadMembersDirectory,
  } = useMembersDirectory({
    tab,
    fiscalYear: apiFiscalYear,
    enabled: fiscalYearReady && shouldRunLegacy,
  });

  const calculation = useMemo(
    () => (shouldRunLegacy
      ? calculateMembers(receipts, fiscalYears, fiscalYear, memberResources, blacklistedVehicles, memberVehicles)
      : {
          records: [],
          counts: { total: 0, active: 0, new: 0, inactive: 0, displaced: 0, blacklisted: 0, nonMemberBlacklisted: 0 },
        }),
    [shouldRunLegacy, receipts, fiscalYears, fiscalYear, memberResources, blacklistedVehicles, memberVehicles],
  );
  const vehicleDetailsById = useMemo(
    () => new Map(memberVehicles.map((vehicle) => [vehicle.vehicleId, vehicle])),
    [memberVehicles],
  );
  const { tqmsTypeById, tqmsTypeByNameOrCode } = useMemo(() => {
    const byId = new Map<string, (typeof tqmsVehicleTypes)[number]>();
    const byNameOrCode = new Map<string, (typeof tqmsVehicleTypes)[number]>();
    for (const type of tqmsVehicleTypes) {
      const normalizedId = type.id.trim().toLocaleLowerCase();
      if (normalizedId && !byId.has(normalizedId)) byId.set(normalizedId, type);
      for (const candidate of [type.name, type.code]) {
        const key = candidate?.trim().toLocaleLowerCase();
        if (key && !byNameOrCode.has(key)) byNameOrCode.set(key, type);
      }
    }
    return { tqmsTypeById: byId, tqmsTypeByNameOrCode: byNameOrCode };
  }, [tqmsVehicleTypes]);

  const billingTypeByTqmsId = useMemo(() => {
    const categories = new Map<string, string>();
    for (const category of billingVehicleTypes) {
      for (const typeId of category.vehicleTypes) {
        categories.set(typeId.trim().toLocaleLowerCase(), category.category);
      }
    }
    return new Map(
      tqmsVehicleTypes.map((type) => {
        const billingType = categories.get(type.id.trim().toLocaleLowerCase()) ?? '';
        return [type.id.trim().toLocaleLowerCase(), billingType] as const;
      }),
    );
  }, [billingVehicleTypes, tqmsVehicleTypes]);
  const memberRecords = useMemo(
    () => (shouldRunLegacy
      ? calculation.records.map((record) => {
          const vehicle = vehicleDetailsById.get(record.vehicleId);
          const tqmsType = vehicle?.tqmsVehicleTypeId
            ? tqmsTypeById.get(vehicle.tqmsVehicleTypeId.trim().toLocaleLowerCase())
            : vehicle?.tqmsVehicleType
              ? tqmsTypeByNameOrCode.get(vehicle.tqmsVehicleType.trim().toLocaleLowerCase())
              : undefined;
          return {
            ...record,
            tqmsVehicleType: tqmsType?.name || vehicle?.tqmsVehicleType || record.tqmsVehicleType,
            vehicleType: tqmsType
              ? billingTypeByTqmsId.get(tqmsType.id.trim().toLocaleLowerCase()) ?? ''
              : '',
            sanchalakName: vehicle?.sanchalakName || record.ownerName,
            sawariDhaniName: vehicle?.sawariDhaniName || record.ownerName,
            ownerCount: vehicle?.ownerCount ?? 1,
            ownerName: vehicle?.sawariDhaniName || record.ownerName,
            phone: vehicle?.phone || record.phone,
            email: vehicle?.email || record.email || '',
            address: vehicle?.address || record.address,
            registrationDate: record.registrationDate || record.periodStart || record.billingDate || '',
            tags: memberTagsByVehicleId[record.vehicleId] ?? vehicle?.tags ?? record.tags ?? [],
          };
        })
      : []),
    [billingTypeByTqmsId, calculation.records, memberTagsByVehicleId, shouldRunLegacy, tqmsTypeById, tqmsTypeByNameOrCode, vehicleDetailsById],
  );
  const legacyDirectory = useMemo(
    () => (useProjectedMembers
      ? { counts: countsQuery.data?.counts ?? calculation.counts, records: [] as MemberListRecord[] }
      : resolveMembersWithDirectory({
          tab,
          calculatedRecords: memberRecords,
          calculatedCounts: calculation.counts,
          vehicleDetailsById,
          summary: membersDirectorySummary,
          category: membersDirectoryCategory,
        })),
    [
      calculation.counts,
      countsQuery.data?.counts,
      memberRecords,
      membersDirectoryCategory,
      membersDirectorySummary,
      tab,
      useProjectedMembers,
      vehicleDetailsById,
    ],
  );
  const resolvedCounts = useMemo(() => {
    const baseCounts = (useProjectedMembers && countsQuery.data)
      ? countsQuery.data.counts
      : legacyDirectory.counts;
    if (useProjectedMembers && projectedListQuery.data && !debouncedSearch.trim() && tab === 'displaced') {
      return {
        ...baseCounts,
        displaced: projectedListQuery.data.total,
      };
    }
    return baseCounts;
  }, [countsQuery.data, debouncedSearch, legacyDirectory.counts, projectedListQuery.data, tab, useProjectedMembers]);
  const tabRecords = useMemo(
    () => (useProjectedMembers ? [] : legacyDirectory.records),
    [legacyDirectory.records, useProjectedMembers],
  );
  const projectedError = isProjectedApiEnabled
    ? ((countsQuery.error instanceof Error ? countsQuery.error.message : null)
      || (projectedListQuery.error instanceof Error ? projectedListQuery.error.message : null))
    : null;
  const combinedError = useProjectedMembers
    ? (projectedError || fiscalYearsError)
    : (receiptsError || fiscalYearsError || blacklistError || memberResourcesError
      || memberVehiclesError || billingVehicleTypesQuery.loadError || tqmsVehicleTypesQuery.loadError);
  const isLoading = useProjectedMembers
    ? (countsQuery.isLoading || (projectedListQuery.isLoading && !projectedListQuery.data))
    : ((isProjectedApiEnabled && (countsQuery.isLoading || projectedListQuery.isLoading))
      || (tabRecords.length === 0 && (
        membersDirectoryLoading
        || memberVehiclesLoading
        || receiptsLoading
        || fiscalYearsLoading
        || blacklistLoading
        || memberResourcesLoading
        || billingVehicleTypesQuery.isLoading
        || tqmsVehicleTypesQuery.isLoading
      )));
  const deferredSearch = useDeferredValue(search);
  const sortedSearchableRecords = useMemo(
    () => [...tabRecords]
      .sort((left, right) => left.ownerName.localeCompare(right.ownerName, 'ne'))
      .map((record) => ({
        record,
        searchText: [
          record.memberNumber,
          record.vehicleId,
          record.ownerName,
          record.sanchalakName,
          record.sawariDhaniName,
          record.phone,
          record.email,
          record.address,
          record.vehicleNumber,
          record.vehicleType,
          record.tqmsVehicleType,
          ...(record.tags ?? []).flatMap((tag) => [tag, formatVehicleTagLabel(tag)]),
        ].filter(Boolean).join(' ').toLocaleLowerCase(),
      })),
    [tabRecords],
  );
  const filteredRecords = useMemo(() => {
    if (useProjectedMembers && projectedListQuery.data) {
      return projectedListQuery.data.rows
        .filter((row) => tab !== 'active' || isActiveMemberRecord(row))
        .filter((row) => tab !== 'inactive' || (!row.isBlacklisted && !row.isDisplaced))
        .map((row) => {
          const isUnresolvedStatus = (row.isBlacklisted && row.billingStatus === 'BLACKLISTED')
            || (row.isDisplaced && row.billingStatus === 'DISPLACED');
          const resolvedStatus = (
            isUnresolvedStatus && activeProjectedVehicleIds !== null
          )
            ? (activeProjectedVehicleIds.has(row.vehicleId)
              ? { billingStatus: 'ACTIVE' as const, isActive: true }
              : { billingStatus: 'INACTIVE' as const, isActive: false })
            : {};
          return {
            ...row,
            ...resolvedStatus,
            ...(memberTagsByVehicleId[row.vehicleId]
              ? { tags: memberTagsByVehicleId[row.vehicleId] }
              : {}),
          };
        });
    }
    const normalizedSearch = deferredSearch.trim().toLocaleLowerCase();
    if (!normalizedSearch) {
      return sortedSearchableRecords.map((entry) => entry.record);
    }
    return sortedSearchableRecords
      .filter((entry) => entry.searchText.includes(normalizedSearch))
      .map((entry) => entry.record);
  }, [activeProjectedVehicleIds, deferredSearch, memberTagsByVehicleId, projectedListQuery.data, sortedSearchableRecords, tab, useProjectedMembers]);
  const totalFilteredCount = useProjectedMembers && projectedListQuery.data
    ? projectedListQuery.data.total
    : filteredRecords.length;
  const pageCount = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRecords = useMemo(() => {
    const baseSlice = useProjectedMembers && projectedListQuery.data
      ? filteredRecords
      : filteredRecords.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    return baseSlice.map((row) => (
      memberTagsByVehicleId[row.vehicleId]
        ? { ...row, tags: memberTagsByVehicleId[row.vehicleId] }
        : row
    ));
  }, [currentPage, filteredRecords, memberTagsByVehicleId, pageSize, projectedListQuery.data, useProjectedMembers]);
  const reload = () => {
    if (useProjectedMembers) {
      return Promise.all([
        countsQuery.refetch(),
        projectedListQuery.refetch(),
        reloadFiscalYears(),
      ]);
    }
    return Promise.all([
      reloadReceipts(),
      reloadFiscalYears(),
      reloadBlacklist(),
      reloadMemberResources(),
      reloadMemberVehicles(),
      reloadMembersDirectory(),
    ]);
  };
  const isRefreshing = isManualRefreshing || (
    useProjectedMembers
      ? (countsQuery.isFetching || projectedListQuery.isFetching)
      : isLoading
  );
  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      await reload();
    } catch (refreshError) {
      toast({
        title: 'सदस्य विवरण पुनः लोड गर्न सकिएन',
        description: refreshError instanceof Error ? refreshError.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    } finally {
      setIsManualRefreshing(false);
    }
  };
  const resetPage = () => setPage(1);

  const invalidateMemberQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: memberKeys.all }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.all }),
      queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
    ]);
  };

  const handleLoadMemberTags = async (record: MemberListRecord): Promise<VehicleEditableTags> => {
    const tags = await readVehicleTags(
      record.vehicleId,
      record.vehicleNumber,
      record.vehicleResourceId || record.cacheId,
    );
    setMemberTagsByVehicleId((prev) => ({
      ...prev,
      [record.vehicleId]: tags.allTags,
    }));
    return tags;
  };

  const handleSaveMemberTags = async (
    record: MemberListRecord,
    next: { managementTags: VehicleManagementTag[]; customTags: string[] },
  ): Promise<VehicleEditableTags> => {
    setIsSavingTags(true);
    try {
      const saved = await updateVehicleTags(
        record.vehicleId,
        record.vehicleNumber,
        next,
        record.vehicleResourceId || record.cacheId,
      );
      setMemberTagsByVehicleId((prev) => ({
        ...prev,
        [record.vehicleId]: saved.allTags,
      }));
      toast({ title: 'ट्याग सुरक्षित भयो।' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: memberKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.all }),
        queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
        queryClient.invalidateQueries({ queryKey: billingKeys.all }),
      ]);
      return saved;
    } catch (error) {
      toast({
        title: 'ट्याग सुरक्षित गर्न सकिएन',
        description: error instanceof Error ? error.message : 'पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
      throw error;
    } finally {
      setIsSavingTags(false);
    }
  };

  const handleQuickRemoveTag = async (record: MemberListRecord, tagToRemove: string) => {
    try {
      const current = await handleLoadMemberTags(record);
      const nextManagement = current.managementTags.filter((tag) => tag !== tagToRemove);
      const nextCustom = current.customTags.filter((tag) => tag !== tagToRemove);
      await handleSaveMemberTags(record, {
        managementTags: nextManagement,
        customTags: nextCustom,
      });
    } catch {
      // Errors are surfaced via toast inside handleSaveMemberTags or fallback below.
    }
  };

  const handleTagDisplaced = async (record: MemberListRecord) => {
    if (!displacedTaggingEnabled) return;
    try {
      await tagDisplaced({
        vehicleId: record.vehicleId,
        vehicleNumber: record.vehicleNumber,
        vehicleResourceId: record.vehicleResourceId || record.cacheId,
        reason: 'प्रयोगकर्ताद्वारा विस्थापित',
        taggedAt: new Date().toISOString(),
        performedBy: user?.email ?? null,
      });
      toast({ title: 'विस्थापित ट्याग लगाइयो।' });
    } catch (error) {
      toast({
        title: 'विस्थापित ट्याग लगाउन सकिएन',
        description: error instanceof Error ? error.message : 'पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const handleRemoveDisplaced = async (record: MemberListRecord) => {
    if (!displacedTaggingEnabled) return;
    try {
      await removeDisplaced({
        vehicleId: record.vehicleId,
        vehicleNumber: record.vehicleNumber,
        vehicleResourceId: record.vehicleResourceId || record.cacheId,
      });
      toast({ title: 'विस्थापित ट्याग हटाइयो।' });
    } catch (error) {
      toast({
        title: 'विस्थापित ट्याग हटाउन सकिएन',
        description: error instanceof Error ? error.message : 'पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const handleTagBlacklist = async (record: MemberListRecord, reason: string) => {
    try {
      await createMemberRecord({
        vehicleId: record.vehicleId,
        vehicleNumber: record.vehicleNumber,
        vehicleResourceId: record.vehicleResourceId || record.cacheId,
        blacklistedReason: reason,
        at: new Date().toISOString(),
        performedBy: user?.email ?? null,
      });
      toast({ title: 'सदस्य सवारी कालोसूचीमा राखियो।' });
      setBlacklistTarget(null);
      await invalidateMemberQueries();
    } catch (error) {
      toast({
        title: 'सवारीलाई कालोसूचीमा राख्न सकिएन',
        description: error instanceof Error ? error.message : 'पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const handleRemoveBlacklist = async (record: MemberListRecord, reason: string) => {
    try {
      await removeMemberRecord({
        vehicleId: record.vehicleId,
        vehicleNumber: record.vehicleNumber,
        vehicleResourceId: record.vehicleResourceId || record.cacheId,
        blacklistRemovalReason: reason,
        performedBy: user?.email ?? null,
      });
      toast({ title: 'सवारीलाई कालोसूचीबाट हटाइयो।' });
      setRemoveBlacklistTarget(null);
      await invalidateMemberQueries();
    } catch (error) {
      toast({
        title: 'सवारीलाई कालोसूचीबाट हटाउन सकिएन',
        description: error instanceof Error ? error.message : 'पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const resolvedDetail = useMemo(
    () => (detail
      ? { ...detail, tags: memberTagsByVehicleId[detail.vehicleId] ?? detail.tags }
      : null),
    [detail, memberTagsByVehicleId],
  );

  return (
    <section className="space-y-5">
      <MembersHeader fiscalYearName={defaultFiscalYear ? formatFiscalYearForDisplay(defaultFiscalYear.code ?? defaultFiscalYear.name) : (bootstrap?.fiscalYears?.currentFiscalYear ? formatFiscalYearForDisplay(bootstrap.fiscalYears.currentFiscalYear) : 'आर्थिक वर्ष')} />
      <MembersTabs
        counts={resolvedCounts}
        selected={tab}
        onSelect={(selectedTab) => { setTab(selectedTab); resetPage(); }}
      />
      {resolvedCounts.nonMemberBlacklisted > 0 ? (
        <div className="flex justify-end">
          <Button asChild type="button" variant="link" size="sm" className="h-auto px-0 text-sm">
            <Link href="/dashboard/vehicle-blacklist">
              थप {toNepaliDigits(resolvedCounts.nonMemberBlacklisted)} गैर-सदस्य गाडीहरू हेर्नुहोस्
            </Link>
          </Button>
        </div>
      ) : null}
      <Card className="overflow-hidden rounded-xl shadow-sm hover:shadow-sm">
        <MembersToolbar
          fiscalYears={sortedFiscalYears}
          fiscalYear={fiscalYear}
          fiscalYearName={selectedFiscalYear ? formatFiscalYearForDisplay(selectedFiscalYear.code ?? selectedFiscalYear.name) : 'आर्थिक वर्ष'}
          totalCount={resolvedCounts.total}
          visibleCount={totalFilteredCount}
          search={search}
          isLoading={isLoading}
          isRefreshing={isRefreshing}
          canExport={filteredRecords.length > 0}
          visibleColumns={visibleColumns}
          onSearchChange={(value) => { setSearch(value); resetPage(); }}
          onFiscalYearChange={(value) => { setFiscalYearOverride(value); resetPage(); }}
          onExport={() => exportMembers(filteredRecords, organization.nameNepali)}
          onReload={() => void handleRefresh()}
          onColumnsChange={applyColumns}
        />
        <MembersTable
          records={pageRecords}
          isLoading={isLoading}
          isSaving={memberSaving || blacklistSaving || memberResourcesLoading || isSavingTags}
          displacedTaggingEnabled={displacedTaggingEnabled}
          error={combinedError}
          page={currentPage}
          pageSize={pageSize}
          total={totalFilteredCount}
          visibleColumns={visibleColumns}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          onView={setDetail}
          onTagDisplaced={(record) => { void handleTagDisplaced(record); }}
          onRemoveDisplaced={(record) => { void handleRemoveDisplaced(record); }}
          onTagBlacklist={setBlacklistTarget}
          onRemoveBlacklist={setRemoveBlacklistTarget}
          onLoadTags={handleLoadMemberTags}
          onSaveTags={handleSaveMemberTags}
          onQuickRemoveTag={handleQuickRemoveTag}
          onOpenBlacklist={() => router.push('/dashboard/vehicle-blacklist')}
          onRetry={() => { void reload(); }}
        />
      </Card>
      <MembersDialogs
        key={`${displacedTaggingEnabled}:${blacklistTarget?.vehicleId ?? ''}:${removeBlacklistTarget?.vehicleId ?? ''}`}
        detail={resolvedDetail}
        blacklistTarget={blacklistTarget}
        removeBlacklistTarget={removeBlacklistTarget}
        isSaving={memberSaving || blacklistSaving}
        onCloseDetail={() => setDetail(null)}
        onCloseBlacklist={() => setBlacklistTarget(null)}
        onCloseRemoveBlacklist={() => setRemoveBlacklistTarget(null)}
        onConfirmBlacklist={handleTagBlacklist}
        onConfirmRemoveBlacklist={handleRemoveBlacklist}
        onRequestRemoveBlacklist={(record) => {
          setDetail(null);
          setRemoveBlacklistTarget(record);
        }}
        onOpenBlacklist={() => router.push('/dashboard/vehicle-blacklist')}
      />
    </section>
  );
}
