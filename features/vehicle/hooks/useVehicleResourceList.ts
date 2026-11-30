'use client';

import { useQuery } from '@tanstack/react-query';

import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isNotFoundError } from '@/lib/api/errors';
import { parseMemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { vehicleResourceKeys } from '@/lib/query/query-keys';

export async function fetchRawVehicleResources(signal?: AbortSignal): Promise<unknown> {
  try {
    return await apiClient.get<unknown>(endpoints.resources.vehicle.list(), { signal });
  } catch (error) {
    if (isNotFoundError(error)) {
      return [];
    }
    throw error;
  }
}

export function useVehicleResourceList<TSelected = unknown>(
  select?: (payload: unknown) => TSelected,
  options?: { enabled?: boolean; staleTime?: number },
) {
  return useQuery<unknown, Error, TSelected>({
    queryKey: vehicleResourceKeys.list(),
    queryFn: ({ signal }) => fetchRawVehicleResources(signal),
    enabled: options?.enabled ?? true,
    staleTime: options?.staleTime ?? 2 * 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
    select,
  });
}

export function useMemberVehicleResourceList(enabled = true) {
  return useVehicleResourceList(parseMemberVehicleDetails, {
    enabled,
    staleTime: Infinity,
  });
}
