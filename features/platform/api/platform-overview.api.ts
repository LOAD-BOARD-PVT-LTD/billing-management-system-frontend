import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface PlatformOverviewPayload {
  tenantCount: number;
  branchCount: number;
  userCount: number;
  activeBillsCount: number;
  raw: JsonRecord;
}

function readNumber(record: JsonRecord | null, keys: readonly string[], fallback = 0): number {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

export async function fetchPlatformOverview(
  signal?: AbortSignal,
): Promise<PlatformOverviewPayload | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.platform.overview, { signal });
    const root = asRecord(parseJsonIfString(payload));
    if (!root) return null;
    const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;
    return {
      tenantCount: readNumber(data, ['tenantCount', 'organizationsCount']),
      branchCount: readNumber(data, ['branchCount', 'totalBranches']),
      userCount: readNumber(data, ['userCount', 'totalUsers']),
      activeBillsCount: readNumber(data, ['activeBillsCount', 'totalBills']),
      raw: data,
    };
  } catch (error) {
    if (isApiError(error) && (error.status === 404 || error.status === 405 || error.status === 501)) {
      return null;
    }
    if (error instanceof Error && /Request failed \((?:404|405|501)\)/iu.test(error.message)) {
      return null;
    }
    throw error;
  }
}
