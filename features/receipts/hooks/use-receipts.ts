'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import {
  fetchReceipts,
  fetchReceiptsByFiscalYear,
  fetchReceiptsByVehicle,
  streamReceipts,
  streamReceiptsByFiscalYear,
} from '@/features/receipts/api/bill-resource.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import {
  selectFiscalYearManagement,
  type FiscalYearManagementDocument,
} from '@/features/settings/api/fiscal-year-management.api';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import { streamWithThrottledFlush } from '@/lib/api/stream-resource';
import { receiptsKeys } from '@/lib/query/query-keys';

export interface UseReceiptsOptions {
  enabled?: boolean;
  fiscalYear?: string;
}

function useBootstrapFiscalYearSettings(): FiscalYearManagementDocument | undefined {
  const { bootstrap } = useBootstrapContext();
  return useMemo(() => {
    const doc = buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved);
    return doc ? selectFiscalYearManagement(doc) : undefined;
  }, [bootstrap?.settingsResolved]);
}

export function useReceipts(options?: UseReceiptsOptions) {
  const queryClient = useQueryClient();
  const fiscalYearSettings = useBootstrapFiscalYearSettings();
  const requestedFiscalYear = options?.fiscalYear?.trim() ?? '';
  const isFiscalYearScoped = Boolean(requestedFiscalYear && requestedFiscalYear !== 'all');

  const activeQueryKey = isFiscalYearScoped
    ? receiptsKeys.byFiscalYear(requestedFiscalYear)
    : receiptsKeys.lists();

  const query = useQuery({
    queryKey: activeQueryKey,
    queryFn: ({ signal }) => {
      if (typeof window === 'undefined') {
        return isFiscalYearScoped
          ? fetchReceiptsByFiscalYear(requestedFiscalYear, { signal, fiscalYearSettings })
          : fetchReceipts(signal, fiscalYearSettings);
      }

      return streamWithThrottledFlush<ReceiptRecord[]>({
        signal,
        onFlush: (batchRecords) => queryClient.setQueryData(activeQueryKey, batchRecords),
        run: (onBatch) => (
          isFiscalYearScoped
            ? streamReceiptsByFiscalYear(requestedFiscalYear, {
                signal,
                fiscalYearSettings,
                onBatch,
              })
            : streamReceipts({
                signal,
                fiscalYearSettings,
                onBatch,
              })
        ),
      });
    },
    enabled: options?.enabled ?? true,
  });

  const records = useMemo(() => query.data ?? [], [query.data]);

  const ensureRecords = useCallback(() => {
    return queryClient.fetchQuery({
      queryKey: receiptsKeys.lists(),
      queryFn: ({ signal }) => fetchReceipts(signal, fiscalYearSettings),
      staleTime: 0,
    });
  }, [fiscalYearSettings, queryClient]);

  return {
    records,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error instanceof Error ? query.error.message : null,
    reload: () => query.refetch(),
    ensureRecords,
  };
}

export interface VehicleReceiptTarget {
  vehicleNumber?: string;
  vehicleId?: string;
  alternateVehicleNumbers?: string[];
  alternateVehicleIds?: string[];
}

export function useVehicleReceipts(vehicle: VehicleReceiptTarget | null | undefined) {
  const queryClient = useQueryClient();
  const fiscalYearSettings = useBootstrapFiscalYearSettings();
  const vehicleNumber = vehicle?.vehicleNumber?.trim() ?? '';
  const vehicleId = vehicle?.vehicleId?.trim() ?? '';
  const hasTarget = Boolean(vehicleNumber || vehicleId);

  const query = useQuery({
    queryKey: receiptsKeys.byVehicle(vehicleNumber, vehicleId),
    queryFn: ({ signal }) => fetchReceiptsByVehicle(vehicleNumber, vehicleId, {
      signal,
      fiscalYearSettings,
    }),
    enabled: hasTarget,
  });

  const records = useMemo(() => {
    if (!hasTarget) return [];
    return query.data ?? [];
  }, [hasTarget, query.data]);

  const ensureRecordsForVehicle = useCallback(async (target?: VehicleReceiptTarget | null) => {
    const targetNumber = (target?.vehicleNumber ?? vehicleNumber).trim();
    const targetId = (target?.vehicleId ?? vehicleId).trim();
    const alternateVehicleNumbers = Array.from(new Set(
      (target?.alternateVehicleNumbers ?? [])
        .map((value) => value.trim())
        .filter((value) => value && value !== targetNumber),
    ));
    const alternateVehicleIds = Array.from(new Set(
      (target?.alternateVehicleIds ?? [])
        .map((value) => value.trim())
        .filter((value) => value && value !== targetId),
    ));
    if (!targetNumber && !targetId && alternateVehicleNumbers.length === 0 && alternateVehicleIds.length === 0) {
      return [];
    }

    const hasAlternates = alternateVehicleNumbers.length > 0 || alternateVehicleIds.length > 0;
    const queryKey = hasAlternates
      ? [
          ...receiptsKeys.byVehicle(targetNumber, targetId),
          alternateVehicleNumbers.join(','),
          alternateVehicleIds.join(','),
        ] as const
      : receiptsKeys.byVehicle(targetNumber, targetId);

    const recordsResult = await queryClient.fetchQuery({
      queryKey,
      queryFn: ({ signal }) => fetchReceiptsByVehicle(targetNumber, targetId, {
        signal,
        fiscalYearSettings,
        ...(alternateVehicleNumbers.length > 0 ? { alternateVehicleNumbers } : {}),
        ...(alternateVehicleIds.length > 0 ? { alternateVehicleIds } : {}),
      }),
      staleTime: 0,
    });
    if (hasAlternates && (targetNumber || targetId)) {
      queryClient.setQueryData(receiptsKeys.byVehicle(targetNumber, targetId), recordsResult);
    }
    return recordsResult;
  }, [fiscalYearSettings, queryClient, vehicleId, vehicleNumber]);

  return {
    records,
    isLoading: hasTarget ? query.isLoading : false,
    isFetching: hasTarget ? query.isFetching : false,
    error: hasTarget && query.error instanceof Error ? query.error.message : null,
    reload: () => query.refetch(),
    ensureRecordsForVehicle,
  };
}
