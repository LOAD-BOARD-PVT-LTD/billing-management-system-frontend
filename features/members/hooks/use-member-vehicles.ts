'use client';

import { useCallback } from 'react';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { parseMemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { useTqmsSanghBranchFilter } from '@/features/settings/hooks/useTqmsSanghBranchFilter';
import { useVehicleResourceList } from '@/features/vehicle/hooks/useVehicleResourceList';

export function useMemberVehicles(enabled = true) {
  const tenant = useOptionalTenantContext();
  const branchFilter = useTqmsSanghBranchFilter();
  const activeTenantBranch = tenant?.sanghBranch?.trim() || '';
  const hasActiveTenant = Boolean(activeTenantBranch || tenant?.tenantId?.trim());
  const effectiveBranchName = activeTenantBranch || branchFilter.branchName.trim();
  const selectVehicles = useCallback(
    (payload: unknown) => {
      if (hasActiveTenant && !effectiveBranchName) return [];
      return parseMemberVehicleDetails(payload)
        .filter((vehicle) => matchesTqmsSanghBranch(vehicle.branch, effectiveBranchName));
    },
    [effectiveBranchName, hasActiveTenant],
  );
  const query = useVehicleResourceList(selectVehicles, {
    enabled: enabled && !branchFilter.error,
  });

  const vehicles = query.data ?? [];
  return {
    vehicles,
    isLoading: (branchFilter.isLoading || query.isLoading) && vehicles.length === 0,
    isRefreshing: query.isFetching && !query.isLoading,
    lastSyncedAt: query.dataUpdatedAt ? new Date(query.dataUpdatedAt) : null,
    error: branchFilter.error ?? (query.error instanceof Error ? query.error.message : null),
    reload: () => query.refetch(),
    branchFilter: effectiveBranchName,
  };
}
