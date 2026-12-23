'use client';

import { useCallback, useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';

import type { TqmsVehicleDetails } from '@/features/billing/schemas/tqms-vehicle-details.schema';
import type { ArrearsListRow } from '@/features/vehicle/compliance/utils/arrears-list';
import {
  hasSufficientDocumentCompliance,
  tqmsDetailsToVehicleCompliance,
  type DocumentViewKey,
} from '@/features/vehicle/compliance/utils/arrears-table-helpers';
import {
  fetchBatchTqmsVehicleCompliance,
  getTqmsVehicleDetails,
} from '@/features/vehicle/tqms/api/tqms-vehicle-details.api';
import { billingKeys } from '@/lib/query/query-keys';

function createAbortError(): Error {
  if (typeof DOMException === 'function') {
    return new DOMException('Aborted', 'AbortError');
  }
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

export function createConcurrencyLimiter(maxConcurrent: number) {
  const limit = Math.max(1, Math.floor(maxConcurrent));
  let activeCount = 0;
  const waiters: Array<() => void> = [];

  const release = () => {
    activeCount = Math.max(0, activeCount - 1);
    const next = waiters.shift();
    if (next) {
      next();
    }
  };

  async function acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (activeCount < limit) {
      activeCount += 1;
      return;
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const grant = () => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        activeCount += 1;
        resolve();
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        const idx = waiters.indexOf(grant);
        if (idx !== -1) {
          waiters.splice(idx, 1);
        }
        reject(createAbortError());
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      waiters.push(grant);
    });
  }

  async function run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await acquire(signal);
    try {
      return await task();
    } finally {
      release();
    }
  }

  return { run };
}

export const tqmsComplianceLimiter = createConcurrencyLimiter(5);

export function usePageTqmsCompliance({
  rows,
  documentKey,
  enabled,
}: {
  rows: readonly ArrearsListRow[];
  documentKey: DocumentViewKey | null;
  enabled: boolean;
}) {
  const vehicleNumbersToHydrate = useMemo(() => {
    if (!enabled || !documentKey) return [];
    const unique = new Set<string>();
    for (const row of rows) {
      const plate = row.vehicleNumber.trim();
      if (!plate || /[/\\]/u.test(plate)) continue;
      if (hasSufficientDocumentCompliance(row, documentKey)) continue;
      unique.add(plate);
    }
    return [...unique];
  }, [documentKey, enabled, rows]);

  const useBatchEndpoint = Boolean(enabled && documentKey && vehicleNumbersToHydrate.length > 1);
  const batchPlates = useMemo(
    () => (useBatchEndpoint ? vehicleNumbersToHydrate.slice(0, 50) : []),
    [useBatchEndpoint, vehicleNumbersToHydrate],
  );
  const batchQuery = useQuery({
    queryKey: [...billingKeys.all, 'tqms-batch-compliance', documentKey ?? 'none', ...batchPlates],
    queryFn: ({ signal }) => (
      documentKey
        ? fetchBatchTqmsVehicleCompliance(batchPlates, documentKey, signal)
        : Promise.resolve(null)
    ),
    enabled: useBatchEndpoint && batchPlates.length > 1,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const fallbackVehicleNumbers = useMemo(() => {
    if (vehicleNumbersToHydrate.length === 0) return [];
    if (!useBatchEndpoint) return vehicleNumbersToHydrate;
    if (batchQuery.isPending) return [];
    const batchData = batchQuery.data;
    if (!batchData) return vehicleNumbersToHydrate;
    return vehicleNumbersToHydrate.filter((plate) => {
      const batchDetails = batchData.get(plate);
      if (!batchDetails) return true;
      if (!documentKey) return false;
      const period = tqmsDetailsToVehicleCompliance(batchDetails)[documentKey];
      return !period.expiryBs && !period.expiryAd;
    });
  }, [batchQuery.data, batchQuery.isPending, documentKey, useBatchEndpoint, vehicleNumbersToHydrate]);

  const results = useQueries({
    queries: fallbackVehicleNumbers.map((vehicleNumber) => ({
      queryKey: billingKeys.tqmsVehicleDetails(vehicleNumber),
      queryFn: ({ signal }: { signal: AbortSignal }) => (
        tqmsComplianceLimiter.run(() => getTqmsVehicleDetails(vehicleNumber, signal), signal)
      ),
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });

  const detailsByVehicle = useMemo(() => {
    const map = new Map<string, TqmsVehicleDetails>();
    if (batchQuery.data) {
      for (const [vehicleNumber, details] of batchQuery.data.entries()) {
        map.set(vehicleNumber, details);
      }
    }
    fallbackVehicleNumbers.forEach((vehicleNumber, index) => {
      const data = results[index]?.data;
      if (data) {
        map.set(vehicleNumber, data);
      }
    });
    return map;
  }, [batchQuery.data, fallbackVehicleNumbers, results]);

  const loadingVehicles = useMemo(() => {
    const set = new Set<string>();
    if (useBatchEndpoint && batchQuery.isPending) {
      for (const plate of batchPlates) {
        set.add(plate);
      }
    }
    fallbackVehicleNumbers.forEach((vehicleNumber, index) => {
      const query = results[index];
      if (query && query.isPending && !query.data) {
        set.add(vehicleNumber);
      }
    });
    return set;
  }, [batchPlates, batchQuery.isPending, fallbackVehicleNumbers, results, useBatchEndpoint]);

  const isHydratingAny = useMemo(
    () => (
      (useBatchEndpoint && batchQuery.isFetching && !batchQuery.data)
      || results.some((query) => query.isFetching && !query.data)
    ),
    [batchQuery.data, batchQuery.isFetching, results, useBatchEndpoint],
  );

  const refetchAll = useCallback(async () => {
    await Promise.allSettled([
      ...(useBatchEndpoint ? [batchQuery.refetch()] : []),
      ...results.map((query) => query.refetch()),
    ]);
  }, [batchQuery, results, useBatchEndpoint]);

  return {
    detailsByVehicle,
    loadingVehicles,
    isHydratingAny,
    refetchAll,
  };
}
