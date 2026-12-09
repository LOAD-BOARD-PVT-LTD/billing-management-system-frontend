'use client';

import { useCallback } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  fetchVehicleComplianceArrears,
  fetchVehicleOwnersList,
  fetchVehiclesList,
  type VehicleComplianceProjectedPage,
  type VehicleComplianceQueryParams,
  type VehicleOwnersProjectedPage,
  type VehicleOwnersQueryParams,
  type VehiclesProjectedPage,
  type VehiclesProjectedQueryParams,
} from '@/features/vehicle/api/vehicles-projected.api';
import { vehicleResourceKeys } from '@/lib/query/query-keys';

export function useVehiclesProjectedList(
  params: VehiclesProjectedQueryParams = {},
  enabled = true,
) {
  return useQuery<VehiclesProjectedPage | null>({
    queryKey: vehicleResourceKeys.projectedList(params),
    queryFn: ({ signal }) => fetchVehiclesList(params, signal),
    enabled,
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
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function usePrefetchVehicleDetail() {
  return useCallback((_vehicleResourceId: string | number) => {}, []);
}
