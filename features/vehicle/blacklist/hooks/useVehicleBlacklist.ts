'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createMemberVehicleBlacklist,
  createVehicleBlacklist,
  fetchVehicleBlacklist,
  removeMemberVehicleBlacklist,
  updateVehicleBlacklist,
} from '@/features/vehicle/blacklist/api/vehicle-blacklist.api';
import { useTenantContext } from '@/contexts/tenant-context';
import { memberKeys } from '@/lib/query/member-keys';
import { dashboardKeys, vehicleBlacklistKeys, vehicleResourceKeys } from '@/lib/query/query-keys';

const BLACKLIST_STALE_TIME = 5 * 60 * 1000;

export function useVehicleBlacklist(options?: { enabled?: boolean }) {
  const queryClient = useQueryClient();
  const { sanghBranch } = useTenantContext();
  const branchName = sanghBranch?.trim() ?? '';
  const query = useQuery({
    queryKey: vehicleBlacklistKeys.list(branchName),
    queryFn: ({ signal }) => fetchVehicleBlacklist(signal, branchName),
    enabled: options?.enabled ?? true,
    staleTime: BLACKLIST_STALE_TIME,
    gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
  });
  const createMutation = useMutation({
    mutationFn: createVehicleBlacklist,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.list(branchName) }),
  });
  const createMemberMutation = useMutation({
    mutationFn: createMemberVehicleBlacklist,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.list(branchName) }),
  });
  const updateMutation = useMutation({
    mutationFn: updateVehicleBlacklist,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.list(branchName) }),
  });
  const removeMemberMutation = useMutation({
    mutationFn: removeMemberVehicleBlacklist,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.all }),
        queryClient.invalidateQueries({ queryKey: memberKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
      ]);
    },
  });

  return {
    records: query.data ?? [],
    isLoading: query.isLoading,
    isRefreshing: query.isFetching && !query.isLoading,
    error: query.error instanceof Error ? query.error.message : null,
    reload: query.refetch,
    ensureRecords: () => queryClient.fetchQuery({
      queryKey: vehicleBlacklistKeys.list(branchName),
      queryFn: ({ signal }) => fetchVehicleBlacklist(signal, branchName),
      staleTime: BLACKLIST_STALE_TIME,
      gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
    }),
    createRecord: createMutation.mutateAsync,
    createMemberRecord: createMemberMutation.mutateAsync,
    updateRecord: updateMutation.mutateAsync,
    removeMemberRecord: removeMemberMutation.mutateAsync,
    isSaving: (
      createMutation.isPending
      || createMemberMutation.isPending
      || updateMutation.isPending
      || removeMemberMutation.isPending
    ),
  };
}
