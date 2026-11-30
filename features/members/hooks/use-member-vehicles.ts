'use client';

import { useCallback } from 'react';
import { parseMemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { useTqmsSanghBranchFilter } from '@/features/settings/hooks/useTqmsSanghBranchFilter';
import { useVehicleResourceList } from '@/features/vehicle/hooks/useVehicleResourceList';

export function useMemberVehicles() {
  const branchFilter = useTqmsSanghBranchFilter();
  const selectVehicles = useCallback(
    (payload: unknown) => parseMemberVehicleDetails(payload)
      .filter((vehicle) => matchesTqmsSanghBranch(vehicle.branch, branchFilter.branchName)),
    [branchFilter.branchName],
  );
  const query = useVehicleResourceList(selectVehicles, {
    enabled: !branchFilter.isLoading && !branchFilter.error,
    staleTime: Infinity,
  });

  return {
    vehicles: query.data ?? [],
    isLoading: branchFilter.isLoading || query.isLoading,
    isRefreshing: query.isFetching && !query.isLoading,
    lastSyncedAt: query.dataUpdatedAt ? new Date(query.dataUpdatedAt) : null,
    error: branchFilter.error ?? (query.error instanceof Error ? query.error.message : null),
    reload: () => query.refetch(),
    branchFilter: branchFilter.branchName,
  };
}
