'use client';

import { useCallback } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  fetchVehicleComplianceArrears,
  fetchVehicleOwnersList,
  fetchVehicleResourceById,
  fetchVehiclesList,
  type VehicleComplianceProjectedPage,
  type VehicleComplianceQueryParams,
  type VehicleOwnersProjectedPage,
  type VehicleOwnersQueryParams,
  type VehiclesProjectedPage,
  type VehiclesProjectedQueryParams,
} from '@/features/vehicle/api/vehicles-projected.api';
import { vehicleResourceKeys } from '@/lib/query/query-keys';

const VEHICLES_PROJECTED_GC_TIME = typeof window === 'undefined' ? Infinity : 10 * 60 * 1000;

export function useVehiclesProjectedList(
  params: VehiclesProjectedQueryParams = {},
  enabled = true,
) {
  return useQuery<VehiclesProjectedPage | null>({
    queryKey: vehicleResourceKeys.projectedList(params),
    queryFn: ({ signal }) => fetchVehiclesList(params, signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: VEHICLES_PROJECTED_GC_TIME,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useVehicleOwnersProjectedList(
  params: VehicleOwnersQueryParams = {},
  enabled = true,
) {
  return useQuery<VehicleOwnersProjectedPage | null>({
    queryKey: vehicleResourceKeys.owners(params),
    queryFn: ({ signal }) => fetchVehicleOwnersList(params, signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: VEHICLES_PROJECTED_GC_TIME,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useVehicleComplianceProjectedList(
  params: VehicleComplianceQueryParams = {},
  enabled = true,
) {
  return useQuery<VehicleComplianceProjectedPage | null>({
    queryKey: vehicleResourceKeys.complianceArrears(params),
    queryFn: ({ signal }) => fetchVehicleComplianceArrears(params, signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: VEHICLES_PROJECTED_GC_TIME,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function usePrefetchVehicleDetail() {
  const queryClient = useQueryClient();

  return useCallback(
    (vehicleResourceId: string | number) => {
      const normalized = String(vehicleResourceId).trim();
      if (!normalized) return;
      void queryClient.prefetchQuery({
        queryKey: vehicleResourceKeys.detail(normalized),
        queryFn: ({ signal }) => fetchVehicleResourceById(normalized, signal),
        staleTime: 5 * 60 * 1000,
        gcTime: VEHICLES_PROJECTED_GC_TIME,
      });
    },
    [queryClient],
  );
}
