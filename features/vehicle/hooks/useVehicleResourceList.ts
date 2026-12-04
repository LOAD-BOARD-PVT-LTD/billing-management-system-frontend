'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { parseMemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import {
  fetchRawVehicleResources,
  searchVehicleResourcesByField,
  streamRawVehicleResources,
} from '@/features/vehicle/api/vehicle-resource-stream.api';
import { streamWithThrottledFlush } from '@/lib/api/stream-resource';
import { vehicleResourceKeys } from '@/lib/query/query-keys';

export { fetchRawVehicleResources, searchVehicleResourcesByField };

export function useVehicleResourceList<TSelected = unknown>(
  select?: (payload: unknown) => TSelected,
  options?: { enabled?: boolean; staleTime?: number },
) {
  const queryClient = useQueryClient();

  return useQuery<unknown, Error, TSelected>({
    queryKey: vehicleResourceKeys.list(),
    queryFn: ({ signal }) => {
      if (typeof window === 'undefined') {
        return fetchRawVehicleResources(signal);
      }
      return streamWithThrottledFlush<unknown[]>({
        signal,
        onFlush: (rows) => queryClient.setQueryData(vehicleResourceKeys.list(), rows),
        run: (emitBatch) => streamRawVehicleResources({
          batchSize: 100,
          signal,
          onBatch: emitBatch,
        }),
      });
    },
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
