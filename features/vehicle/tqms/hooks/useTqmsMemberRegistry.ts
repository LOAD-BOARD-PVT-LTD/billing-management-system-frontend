'use client';

import { useCallback } from 'react';

import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { useTqmsSanghBranchFilter } from '@/features/settings/hooks/useTqmsSanghBranchFilter';
import { useVehicleResourceList } from '@/features/vehicle/hooks/useVehicleResourceList';
import {
  isEligibleTqmsRegistryVehicle,
  parseTqmsMemberRegistry,
} from '@/features/vehicle/tqms/api/tqms-member-registry.api';

export function useTqmsMemberRegistry(enabled = true) {
  const branchFilter = useTqmsSanghBranchFilter({ enabled });
  const selectRegistry = useCallback(
    (payload: unknown) => parseTqmsMemberRegistry(payload, branchFilter.branchName)
      .filter((vehicle) => matchesTqmsSanghBranch(vehicle.branch, branchFilter.branchName))
      .filter((vehicle) => isEligibleTqmsRegistryVehicle(vehicle, { requireActiveStatus: false })),
    [branchFilter.branchName],
  );
  const query = useVehicleResourceList(selectRegistry, {
    enabled: enabled && !branchFilter.error,
  });

  const vehicles = query.data ?? [];
  return {
    vehicles,
    isLoading: (branchFilter.isLoading || query.isLoading) && vehicles.length === 0,
    isRefreshing: query.isFetching && !query.isLoading,
    error: branchFilter.error ?? (query.error instanceof Error ? query.error.message : null),
    reload: query.refetch,
    branchFilter: branchFilter.branchName,
  };
}
