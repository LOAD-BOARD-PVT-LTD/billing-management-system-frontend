'use client';

import { useCallback } from 'react';

import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { useTqmsSanghBranchFilter } from '@/features/settings/hooks/useTqmsSanghBranchFilter';
import { useVehicleResourceList } from '@/features/vehicle/hooks/useVehicleResourceList';
import {
  isEligibleTqmsRegistryVehicle,
  parseTqmsMemberRegistry,
} from '@/features/vehicle/tqms/api/tqms-member-registry.api';

export function useTqmsMemberRegistry(enabled = true) {
  const tenant = useOptionalTenantContext();
  const tenantBranch = tenant?.sanghBranch?.trim() ?? '';
  const branchFilter = useTqmsSanghBranchFilter({ enabled: enabled && !tenantBranch });
  const effectiveBranchName = tenantBranch || branchFilter.branchName;
  const selectRegistry = useCallback(
    (payload: unknown) => parseTqmsMemberRegistry(payload, effectiveBranchName)
      .filter((vehicle) => matchesTqmsSanghBranch(vehicle.branch, effectiveBranchName))
      .filter((vehicle) => isEligibleTqmsRegistryVehicle(vehicle, { requireActiveStatus: false })),
    [effectiveBranchName],
  );
  const query = useVehicleResourceList(selectRegistry, {
    enabled: enabled && (Boolean(tenantBranch) || !branchFilter.error),
  });

  const vehicles = query.data ?? [];
  return {
    vehicles,
    isLoading: ((!tenantBranch && branchFilter.isLoading) || query.isLoading) && vehicles.length === 0,
    isRefreshing: query.isFetching && !query.isLoading,
    error: (!tenantBranch ? branchFilter.error : null) ?? (query.error instanceof Error ? query.error.message : null),
    reload: query.refetch,
    branchFilter: effectiveBranchName,
  };
}
