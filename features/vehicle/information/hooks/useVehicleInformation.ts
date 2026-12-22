'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  removeMemberDisplaced,
  tagMemberDisplaced,
} from '@/features/members/api/member-resource.api';
import {
  createMemberVehicleBlacklist,
  removeMemberVehicleBlacklist,
} from '@/features/vehicle/blacklist/api/vehicle-blacklist.api';
import {
  fetchVehicleInformationPage,
  type VehicleInformationQueryParams,
} from '@/features/vehicle/information/api/vehicle-information.api';
import { memberKeys } from '@/lib/query/member-keys';
import { dashboardKeys, vehicleBlacklistKeys, vehicleResourceKeys } from '@/lib/query/query-keys';

export const vehicleInformationKeys = {
  all: [...vehicleResourceKeys.all, 'information'] as const,
  list: (params: VehicleInformationQueryParams) => [...vehicleInformationKeys.all, params] as const,
};

export function useVehicleInformation(
  params: VehicleInformationQueryParams,
  options?: { enabled?: boolean },
) {
  const queryClient = useQueryClient();

  const invalidateAll = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: vehicleInformationKeys.all }),
    queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
    queryClient.invalidateQueries({ queryKey: memberKeys.all }),
    queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.all }),
    queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
  ]);

  const query = useQuery({
    queryKey: vehicleInformationKeys.list(params),
    queryFn: ({ signal }) => fetchVehicleInformationPage(params, signal),
    enabled: options?.enabled ?? true,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const blacklistMutation = useMutation({
    mutationFn: createMemberVehicleBlacklist,
    onSuccess: invalidateAll,
  });

  const unblacklistMutation = useMutation({
    mutationFn: removeMemberVehicleBlacklist,
    onSuccess: invalidateAll,
  });

  const displaceMutation = useMutation({
    mutationFn: tagMemberDisplaced,
    onSuccess: invalidateAll,
  });

  const undisplaceMutation = useMutation({
    mutationFn: removeMemberDisplaced,
    onSuccess: invalidateAll,
  });

  return {
    data: query.data ?? null,
    rows: query.data?.rows ?? [],
    total: query.data?.total ?? 0,
    isLoading: query.isLoading && !query.data,
    isRefreshing: query.isFetching && !query.isLoading,
    error: query.error instanceof Error ? query.error.message : null,
    reload: () => query.refetch(),
    blacklistVehicle: blacklistMutation.mutateAsync,
    unblacklistVehicle: unblacklistMutation.mutateAsync,
    displaceVehicle: displaceMutation.mutateAsync,
    undisplaceVehicle: undisplaceMutation.mutateAsync,
    isSaving: (
      blacklistMutation.isPending
      || unblacklistMutation.isPending
      || displaceMutation.isPending
      || undisplaceMutation.isPending
    ),
  };
}
