'use client';

import { useCallback } from 'react';
import { parseMemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { useTqmsSanghBranchFilter } from '@/features/settings/hooks/useTqmsSanghBranchFilter';
import { useVehicleResourceList } from '@/features/vehicle/hooks/useVehicleResourceList';

export function useMemberVehicles(enabled = true) {
  const branchFilter = useTqmsSanghBranchFilter();
  const selectVehicles = useCallback(
    (payload: unknown) => parseMemberVehicleDetails(payload)
      .filter((vehicle) => matchesTqmsSanghBranch(vehicle.branch, branchFilter.branchName)),
    [branchFilter.branchName],
  );
  const query = useVehicleResourceList(selectVehicles, {
    enabled: enabled && !branchFilter.error,
    staleTime: Infinity,
  });

  const vehicles = query.data ?? [];
  return {
    vehicles,
    isLoading: (branchFilter.isLoading || query.isLoading) && vehicles.length === 0,
    isRefreshing: query.isFetching && !query.isLoading,
    lastSyncedAt: query.dataUpdatedAt ? new Date(query.dataUpdatedAt) : null,
    error: branchFilter.error ?? (query.error instanceof Error ? query.error.message : null),
    reload: () => query.refetch(),
    branchFilter: branchFilter.branchName,
  };
}
