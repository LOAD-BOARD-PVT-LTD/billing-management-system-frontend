'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  fetchVehicleHistoryByIdentifier,
  fetchVehicleHistoryList,
  recordVehicleHistory,
} from '@/features/vehicle/history/api/vehicle-history.api';
import type { RecordVehicleHistoryInput } from '@/features/vehicle/history/types/vehicle-history.types';
import { vehicleHistoryKeys } from '@/lib/query/query-keys';

export function useVehicleHistoryList(enabled = true) {
  return useQuery({
    queryKey: vehicleHistoryKeys.list(),
    queryFn: ({ signal }) => fetchVehicleHistoryList(signal),
    enabled,
  });
}

export function useVehicleHistoryByIdentifier(identifier: string, enabled = true) {
  const trimmed = identifier.trim();
  return useQuery({
    queryKey: vehicleHistoryKeys.byIdentifier(trimmed),
    queryFn: ({ signal }) => fetchVehicleHistoryByIdentifier(trimmed, signal),
    enabled: enabled && Boolean(trimmed),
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
