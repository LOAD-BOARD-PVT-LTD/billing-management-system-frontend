'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { canonicalizeFiscalYearLabel } from '@/features/billing-rules/api/billingRuleResource';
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
import type { GroupedSettingsDocument } from '@/features/settings/api/grouped-settings.api';
import { streamWithThrottledFlush } from '@/lib/api/stream-resource';
import { receiptsKeys, settingsKeys } from '@/lib/query/query-keys';

const RECEIPTS_GC_TIME = typeof window === 'undefined' ? Infinity : 30 * 60 * 1000;

function normalizeVehicleMatchKey(value: string | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase().replace(/[^a-z0-9]/gu, '');
}

function getCachedFiscalYearManagement(
  queryClient: ReturnType<typeof useQueryClient>,
): FiscalYearManagementDocument | undefined {
  const grouped = queryClient.getQueryData<GroupedSettingsDocument>(settingsKeys.grouped());
  return grouped ? selectFiscalYearManagement(grouped) : undefined;
}

function receiptMatchesVehicle(
  receipt: ReceiptRecord,
  vehicleNumber: string,
  vehicleId: string,
): boolean {
  const targetNumber = normalizeVehicleMatchKey(vehicleNumber);
  const receiptNumber = normalizeVehicleMatchKey(receipt.vehicleNumber);
  if (targetNumber && receiptNumber && targetNumber === receiptNumber) {
    return true;
  }
  const normalizedVehicleId = vehicleId.trim().toLocaleLowerCase();
  const receiptVehicleId = (receipt.bill?.content?.vehicle?.id ?? '').trim().toLocaleLowerCase();
  return Boolean(normalizedVehicleId && receiptVehicleId && normalizedVehicleId === receiptVehicleId);
}

function receiptMatchesFiscalYear(receipt: ReceiptRecord, fiscalYear: string): boolean {
  const target = canonicalizeFiscalYearLabel(fiscalYear) ?? fiscalYear.trim();
  if (!target || target === 'all') return true;
  const candidate = canonicalizeFiscalYearLabel(receipt.fiscalYear || receipt.bill?.content?.fiscalYear)
    ?? receipt.fiscalYear
    ?? receipt.bill?.content?.fiscalYear
    ?? '';
  return candidate.trim() === target;
}

export interface UseReceiptsOptions {
  enabled?: boolean;
  fiscalYear?: string;
}

export function useReceipts(options?: UseReceiptsOptions) {
  const queryClient = useQueryClient();
  const requestedFiscalYear = options?.fiscalYear?.trim() ?? '';
  const isFiscalYearScoped = Boolean(requestedFiscalYear && requestedFiscalYear !== 'all');
  const cachedFullList = queryClient.getQueryData<ReceiptRecord[]>(receiptsKeys.lists());
  const useCachedListForFiscalYear = isFiscalYearScoped && Array.isArray(cachedFullList);

  const activeQueryKey = useCachedListForFiscalYear
    ? receiptsKeys.lists()
    : isFiscalYearScoped
      ? receiptsKeys.byFiscalYear(requestedFiscalYear)
      : receiptsKeys.lists();

  const query = useQuery({
    queryKey: activeQueryKey,
    queryFn: ({ signal }) => {
      const cachedFySettings = getCachedFiscalYearManagement(queryClient);
      if (typeof window === 'undefined') {
        return isFiscalYearScoped && !useCachedListForFiscalYear
          ? fetchReceiptsByFiscalYear(requestedFiscalYear, { signal, fiscalYearSettings: cachedFySettings })
          : fetchReceipts(signal, cachedFySettings);
      }

      return streamWithThrottledFlush<ReceiptRecord[]>({
        signal,
        onFlush: (batchRecords) => queryClient.setQueryData(activeQueryKey, batchRecords),
        run: (onBatch) => (
          isFiscalYearScoped && !useCachedListForFiscalYear
            ? streamReceiptsByFiscalYear(requestedFiscalYear, {
                signal,
                fiscalYearSettings: cachedFySettings,
                onBatch,
              })
            : streamReceipts({
                signal,
                fiscalYearSettings: cachedFySettings,
                onBatch,
              })
        ),
      });
    },
    enabled: options?.enabled ?? true,
    staleTime: 60 * 1000,
    gcTime: RECEIPTS_GC_TIME,
  });

  const records = useMemo(() => {
    const data = query.data ?? [];
    if (useCachedListForFiscalYear) {
      return data.filter((receipt) => receiptMatchesFiscalYear(receipt, requestedFiscalYear));
    }
    return data;
  }, [query.data, requestedFiscalYear, useCachedListForFiscalYear]);

  const ensureRecords = useCallback(() => {
    const cachedFySettings = getCachedFiscalYearManagement(queryClient);
    return queryClient.fetchQuery({
      queryKey: receiptsKeys.lists(),
      queryFn: ({ signal }) => fetchReceipts(signal, cachedFySettings),
      staleTime: 60 * 1000,
      gcTime: RECEIPTS_GC_TIME,
    });
  }, [queryClient]);

  return {
    records,
    isLoading: query.isLoading,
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
  const vehicleNumber = vehicle?.vehicleNumber?.trim() ?? '';
  const vehicleId = vehicle?.vehicleId?.trim() ?? '';
  const hasTarget = Boolean(vehicleNumber || vehicleId);
  const cachedFullList = queryClient.getQueryData<ReceiptRecord[]>(receiptsKeys.lists());
  const hasCachedFullList = Array.isArray(cachedFullList);

  const query = useQuery({
    queryKey: hasCachedFullList
      ? receiptsKeys.lists()
      : receiptsKeys.byVehicle(vehicleNumber, vehicleId),
    queryFn: ({ signal }) => {
      const cachedFySettings = getCachedFiscalYearManagement(queryClient);
      if (hasCachedFullList) {
        return fetchReceipts(signal, cachedFySettings);
      }
      return fetchReceiptsByVehicle(vehicleNumber, vehicleId, {
        signal,
        fiscalYearSettings: cachedFySettings,
      });
    },
    enabled: hasTarget,
    staleTime: 60 * 1000,
    gcTime: RECEIPTS_GC_TIME,
  });

  const records = useMemo(() => {
    if (!hasTarget) return [];
    const data = query.data ?? [];
    if (hasCachedFullList) {
      return data.filter((receipt) => receiptMatchesVehicle(receipt, vehicleNumber, vehicleId));
    }
    return data;
  }, [hasCachedFullList, hasTarget, query.data, vehicleId, vehicleNumber]);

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

    const freshFullList = queryClient.getQueryData<ReceiptRecord[]>(receiptsKeys.lists());
    const fullListState = queryClient.getQueryState(receiptsKeys.lists());
    const isFullListFresh = Boolean(
      Array.isArray(freshFullList)
      && fullListState
      && !fullListState.isInvalidated
      && (Date.now() - fullListState.dataUpdatedAt) < 60 * 1000,
    );
    if (isFullListFresh && freshFullList) {
      const candidateNumbers = [targetNumber, ...alternateVehicleNumbers].filter(Boolean);
      const candidateIds = [targetId, ...alternateVehicleIds].filter(Boolean);
      return freshFullList.filter((receipt) => (
        candidateNumbers.some((num) => receiptMatchesVehicle(receipt, num, ''))
        || candidateIds.some((id) => receiptMatchesVehicle(receipt, '', id))
      ));
    }

    const cachedFySettings = getCachedFiscalYearManagement(queryClient);
    const hasAlternates = alternateVehicleNumbers.length > 0 || alternateVehicleIds.length > 0;
    const queryKey = hasAlternates
      ? [
          ...receiptsKeys.byVehicle(targetNumber, targetId),
          alternateVehicleNumbers.join(','),
          alternateVehicleIds.join(','),
        ] as const
      : receiptsKeys.byVehicle(targetNumber, targetId);

    return queryClient.fetchQuery({
      queryKey,
      queryFn: ({ signal }) => fetchReceiptsByVehicle(targetNumber, targetId, {
        signal,
        fiscalYearSettings: cachedFySettings,
        ...(alternateVehicleNumbers.length > 0 ? { alternateVehicleNumbers } : {}),
        ...(alternateVehicleIds.length > 0 ? { alternateVehicleIds } : {}),
      }),
      staleTime: 0,
      gcTime: RECEIPTS_GC_TIME,
    });
  }, [queryClient, vehicleId, vehicleNumber]);

  return {
    records,
    isLoading: hasTarget ? query.isLoading : false,
    error: hasTarget && query.error instanceof Error ? query.error.message : null,
    reload: () => query.refetch(),
    ensureRecordsForVehicle,
  };
}
