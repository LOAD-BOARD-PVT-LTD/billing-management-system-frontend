import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
	parseTqmsVehicleSearchMatches,
	type TqmsVehicleSearchMatch,
} from '../../../billing/schemas/tqms-vehicle-search.schema';
import type { BillingVehicle } from '../../../billing/model/types';

export async function searchTqmsVehicleMatches(
	vehicleNumber: string,
	signal?: AbortSignal,
): Promise<TqmsVehicleSearchMatch[]> {
  const query = vehicleNumber.trim();
  if (!query) return [];

  const payload = await apiClient.post<unknown>(
    endpoints.tqms.searchVehicles,
    { page: 1, page_size: 20, vehicle_number: query, status: 'ACTIVE' },
    { signal },
  );
  return parseTqmsVehicleSearchMatches(payload, query);
}

export async function searchTqmsVehicles(
	vehicleNumber: string,
	signal?: AbortSignal,
): Promise<BillingVehicle[]> {
  const matches = await searchTqmsVehicleMatches(vehicleNumber, signal);
  return matches.map((match) => match.tqmsVehicle);
}
