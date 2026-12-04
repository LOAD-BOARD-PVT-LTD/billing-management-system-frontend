'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  fetchVehicleHistoryByIdentifier,
  fetchVehicleHistoryList,
  recordVehicleHistory,
} from '@/features/vehicle/history/api/vehicle-history.api';
import type { RecordVehicleHistoryInput } from '@/features/vehicle/history/types/vehicle-history.types';
import { vehicleHistoryKeys } from '@/lib/query/query-keys';

const CLIENT_VEHICLE_HISTORY_GC_TIME = typeof window === 'undefined' ? Infinity : 10 * 60 * 1000;

export function useVehicleHistoryList(enabled = true) {
  return useQuery({
    queryKey: vehicleHistoryKeys.list(),
    queryFn: ({ signal }) => fetchVehicleHistoryList(signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: CLIENT_VEHICLE_HISTORY_GC_TIME,
  });
}

export function useVehicleHistoryByIdentifier(identifier: string, enabled = true) {
  const trimmed = identifier.trim();
  return useQuery({
    queryKey: vehicleHistoryKeys.byIdentifier(trimmed),
    queryFn: ({ signal }) => fetchVehicleHistoryByIdentifier(trimmed, signal),
    enabled: enabled && Boolean(trimmed),
    staleTime: 60 * 1000,
    gcTime: CLIENT_VEHICLE_HISTORY_GC_TIME,
  });
}

export function useRecordVehicleHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordVehicleHistoryInput) => recordVehicleHistory(input),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: vehicleHistoryKeys.all });
      const identifiers = [
        variables.vehicleNumber,
        variables.previousVehicleNumber,
        variables.newVehicleNumber,
        variables.vehicleUid,
        variables.vehicleId !== undefined && variables.vehicleId !== null ? String(variables.vehicleId) : undefined,
        variables.previousVehicleId !== undefined && variables.previousVehicleId !== null ? String(variables.previousVehicleId) : undefined,
        variables.newVehicleId !== undefined && variables.newVehicleId !== null ? String(variables.newVehicleId) : undefined,
      ];
      for (const candidate of identifiers) {
        const trimmed = candidate?.trim();
        if (trimmed) {
          void queryClient.invalidateQueries({
            queryKey: vehicleHistoryKeys.byIdentifier(trimmed),
          });
        }
      }
    },
  });
}
