'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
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
import { getNepaliFiscalYear } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

export function useVehicleBlacklist(options?: { enabled?: boolean; fiscalYear?: string }) {
  const queryClient = useQueryClient();
  const { sanghBranch } = useTenantContext();
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const branchName = sanghBranch?.trim() ?? '';
  const fiscalYear = options?.fiscalYear?.trim()
    || bootstrap?.fiscalYears?.currentFiscalYear?.trim()
    || getNepaliFiscalYear(new Date());
  const requestedEnabled = options?.enabled ?? true;
  const queryEnabled = requestedEnabled && !bootstrapLoading;
  const invalidateBlacklistQueries = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.all }),
    queryClient.invalidateQueries({ queryKey: memberKeys.all }),
  ]);

  const query = useQuery({
    queryKey: vehicleBlacklistKeys.list(branchName, fiscalYear),
    queryFn: ({ signal }) => fetchVehicleBlacklist(signal, branchName, fiscalYear),
    enabled: queryEnabled,
  });
  const createMutation = useMutation({
    mutationFn: createVehicleBlacklist,
    onSuccess: invalidateBlacklistQueries,
  });
  const createMemberMutation = useMutation({
    mutationFn: createMemberVehicleBlacklist,
    onSuccess: invalidateBlacklistQueries,
  });
  const updateMutation = useMutation({
    mutationFn: updateVehicleBlacklist,
    onSuccess: invalidateBlacklistQueries,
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
    isLoading: query.isLoading || (requestedEnabled && bootstrapLoading),
    isRefreshing: query.isFetching && !query.isLoading,
    error: query.error instanceof Error ? query.error.message : null,
    reload: query.refetch,
    ensureRecords: () => queryClient.fetchQuery({
      queryKey: vehicleBlacklistKeys.list(branchName, fiscalYear),
      queryFn: ({ signal }) => fetchVehicleBlacklist(signal, branchName, fiscalYear),
      staleTime: 0,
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
