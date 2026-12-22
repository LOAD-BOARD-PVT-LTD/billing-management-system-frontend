import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface PlatformOverviewTenantSummary {
  sanghBranch: string;
  branchesCount: number;
  vehiclesCount: number;
  billsCount: number;
  collectionAmount: number;
  usersCount: number;
}

export interface PlatformOverviewIntegrations {
  sms: {
    enabled: boolean;
    provider: string;
    configured: boolean;
  };
  esewa: {
    enabled: boolean;
    receiptsCount: number;
  };
  tqms: {
    configured: boolean;
    sanghBranch: string;
    lastVehicleSyncAt: string | null;
  };
}

export interface PlatformOverviewActivity {
  totalActionLogs: number;
  recent24hActionLogs: number;
  lastActionAt: string | null;
  totalAuditEntries: number;
  recent24hAuditEntries: number;
  lastAuditAt: string | null;
}

export interface PlatformOverviewPayload {
  tenantCount: number;
  branchCount: number;
  userCount: number;
  activeBillsCount: number;
  tenantBranches: {
    totalTenants: number;
    tenants: PlatformOverviewTenantSummary[];
  };
  users: {
    totalUsers: number;
    byRole: Record<string, number>;
  };
  integrations: PlatformOverviewIntegrations;
  activity: PlatformOverviewActivity;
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

function readOptionalNumber(record: JsonRecord | null, keys: readonly string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function readString(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return fallback;
}

function readBoolean(record: JsonRecord | null, keys: readonly string[], fallback = false): boolean {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
  }
  return fallback;
}

function readNumberMap(value: unknown): Record<string, number> {
  const record = asRecord(value);
  if (!record) return {};
  const result: Record<string, number> = {};
  for (const [key, rawCount] of Object.entries(record)) {
    const parsed = typeof rawCount === 'number'
      ? rawCount
      : typeof rawCount === 'string'
        ? Number(rawCount.trim())
        : NaN;
    if (key.trim() && Number.isFinite(parsed)) {
      result[key] = parsed;
    }
  }
  return result;
}

export function normalizePlatformOverviewPayload(payload: unknown): PlatformOverviewPayload | null {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;

  const tenantBranchesRec = asRecord(data.tenantBranches);
  const rawTenants = Array.isArray(tenantBranchesRec?.tenants) ? tenantBranchesRec.tenants : [];
  const tenants: PlatformOverviewTenantSummary[] = rawTenants
    .map((entry) => {
      const rec = asRecord(entry);
      if (!rec) return null;
      return {
        sanghBranch: readString(rec, ['sanghBranch', 'branch', 'name']),
        branchesCount: readNumber(rec, ['branchesCount', 'branchCount']),
        vehiclesCount: readNumber(rec, ['vehiclesCount', 'vehicleCount']),
        billsCount: readNumber(rec, ['billsCount', 'billCount']),
        collectionAmount: readNumber(rec, ['collectionAmount', 'totalCollection']),
        usersCount: readNumber(rec, ['usersCount', 'userCount']),
      };
    })
    .filter((entry): entry is PlatformOverviewTenantSummary => entry !== null);

  const usersRec = asRecord(data.users);
  const usersByRole = readNumberMap(usersRec?.byRole);
  const totalUsers = readOptionalNumber(usersRec, ['totalUsers', 'total'])
    ?? readNumber(data, ['userCount', 'totalUsers']);

  const totalTenants = readOptionalNumber(tenantBranchesRec, ['totalTenants', 'total'])
    ?? (tenants.length > 0 ? tenants.length : null)
    ?? readNumber(data, ['tenantCount', 'organizationsCount']);

  const branchCount = tenants.length > 0
    ? tenants.reduce((sum, item) => sum + item.branchesCount, 0)
    : readNumber(data, ['branchCount', 'totalBranches']);

  const activeBillsCount = tenants.length > 0
    ? tenants.reduce((sum, item) => sum + item.billsCount, 0)
    : readNumber(data, ['activeBillsCount', 'totalBills']);

  const integrationsRec = asRecord(data.integrations);
  const smsRec = asRecord(integrationsRec?.sms);
  const esewaRec = asRecord(integrationsRec?.esewa);
  const tqmsRec = asRecord(integrationsRec?.tqms);

  const activityRec = asRecord(data.activity);

  return {
    tenantCount: totalTenants,
    branchCount,
    userCount: totalUsers,
    activeBillsCount,
    tenantBranches: {
      totalTenants,
      tenants,
    },
    users: {
      totalUsers,
      byRole: usersByRole,
    },
    integrations: {
      sms: {
        enabled: readBoolean(smsRec, ['enabled']),
        provider: readString(smsRec, ['provider']),
        configured: readBoolean(smsRec, ['configured']),
      },
      esewa: {
        enabled: readBoolean(esewaRec, ['enabled']),
        receiptsCount: readNumber(esewaRec, ['receiptsCount']),
      },
      tqms: {
        configured: readBoolean(tqmsRec, ['configured']),
        sanghBranch: readString(tqmsRec, ['sanghBranch']),
        lastVehicleSyncAt: readString(tqmsRec, ['lastVehicleSyncAt']) || null,
      },
    },
    activity: {
      totalActionLogs: readNumber(activityRec, ['totalActionLogs']),
      recent24hActionLogs: readNumber(activityRec, ['recent24hActionLogs']),
      lastActionAt: readString(activityRec, ['lastActionAt']) || null,
      totalAuditEntries: readNumber(activityRec, ['totalAuditEntries']),
      recent24hAuditEntries: readNumber(activityRec, ['recent24hAuditEntries']),
      lastAuditAt: readString(activityRec, ['lastAuditAt']) || null,
    },
    raw: data,
  };
}

export async function fetchPlatformOverview(
  signal?: AbortSignal,
): Promise<PlatformOverviewPayload | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.platform.overview, { signal });
    return normalizePlatformOverviewPayload(payload);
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
