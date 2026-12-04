import { endpoints } from '@/lib/api/endpoints';
import {
  fetchAllResourceRows,
  searchResourceFast,
  streamReadResource,
} from '@/lib/api/stream-resource';

/**
 * Canonical VehicleResource fetcher shared by registry and member views.
 */
export async function fetchRawVehicleResources(signal?: AbortSignal): Promise<unknown[]> {
  return await fetchAllResourceRows(endpoints.resources.vehicle, { signal });
}

/**
 * Progressive SSE VehicleResource streamer for incremental first-paint rendering.
 */
export async function streamRawVehicleResources(options?: {
  batchSize?: number;
  signal?: AbortSignal;
  onBatch?: (rows: unknown[]) => void;
}): Promise<unknown[]> {
  return await streamReadResource(endpoints.resources.vehicle, {
    batchSize: options?.batchSize ?? 100,
    offset: 'none',
    batchCount: 'all',
    signal: options?.signal,
    onBatch: options?.onBatch ? (accumulated) => options.onBatch?.(accumulated) : undefined,
  });
}

/**
 * Targeted indexed lookup for VehicleResource records by field/value.
 */
export async function searchVehicleResourcesByField(
  field: string,
  value: string,
  limit = 20,
  signal?: AbortSignal,
): Promise<unknown[]> {
  const normalizedValue = value.trim();
  if (!normalizedValue) return [];
  return await searchResourceFast(endpoints.resources.vehicle, {
    field,
    value: normalizedValue,
    limit,
    signal,
  });
}

/**
 * Direct indexed VehicleResource lookup by field/value using the /search route.
 */
export async function queryVehicleResourcesByField(
  field: string,
  value: string,
  options?: { searchLimit?: number | 'all'; signal?: AbortSignal },
): Promise<unknown[]> {
  const normalizedValue = value.trim();
  if (!normalizedValue) return [];
  return await searchResourceFast(endpoints.resources.vehicle, {
    field,
    value: normalizedValue,
    limit: options?.searchLimit ?? 'all',
    signal: options?.signal,
  });
}
