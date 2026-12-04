import type {
  BillingRecord,
  CollectionItem,
  DashboardActivity,
  IncomeTrendPoint,
  VehicleSegment,
} from '@/features/dashboard/data/dashboard-data';
import type { DashboardStatistics } from '@/features/dashboard/services/dashboard-statistics.service';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface DashboardOverviewData {
  fiscalYear: string;
  statistics: DashboardStatistics;
  blacklistedCount: number;
  totalIncome: number;
  paidReceiptsCount: number;
  incomeTrend: IncomeTrendPoint[];
  growthPct: number | null;
  vehicleBreakdown: VehicleSegment[];
  allVehicleSegments: VehicleSegment[];
  vehicleBreakdownTotalTypes?: number;
  recentBillings: BillingRecord[];
  feeHeadSummary: CollectionItem[];
  paymentMethodSummary: CollectionItem[];
  systemActivities: DashboardActivity[];
}

const VEHICLE_SEGMENT_COLORS = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#64748b'];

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

function readText(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function toCollectionShares(entries: Array<{ label: string; amount: number }>): CollectionItem[] {
  const merged = new Map<string, number>();
  for (const entry of entries) {
    const label = entry.label.trim() || 'अन्य';
    merged.set(label, (merged.get(label) ?? 0) + entry.amount);
  }
  const aggregated = Array.from(merged.entries()).map(([label, amount]) => ({ label, amount }));
  const total = aggregated.reduce((sum, entry) => sum + entry.amount, 0);
  return aggregated.map((entry) => ({
    label: entry.label,
    amount: entry.amount,
    share: total > 0 ? Math.round((entry.amount / total) * 100) : 0,
  }));
}

function toVehicleSegments(
  entries: Array<{ label: string; count: number; color?: string; isOther?: boolean }>,
): VehicleSegment[] {
  const merged = new Map<string, { count: number; color?: string; isOther?: boolean }>();
  for (const entry of entries) {
    const label = entry.label.trim() || 'अन्य';
    const existing = merged.get(label);
    if (existing) {
      existing.count += entry.count;
      if (!existing.color && entry.color) existing.color = entry.color;
      if (entry.isOther) existing.isOther = true;
    } else {
      merged.set(label, { count: entry.count, color: entry.color, isOther: entry.isOther });
    }
  }
  const aggregated = Array.from(merged.entries()).map(([label, val]) => ({
    label,
    count: val.count,
    color: val.color,
    isOther: val.isOther,
  }));
  const total = aggregated.reduce((sum, entry) => sum + entry.count, 0);
  return aggregated.map((entry, index) => ({
    label: entry.label,
    count: entry.count,
    share: total > 0 ? Math.round((entry.count / total) * 100) : 0,
    color: entry.color || VEHICLE_SEGMENT_COLORS[index % VEHICLE_SEGMENT_COLORS.length],
    ...(entry.isOther ? { isOther: true } : {}),
  }));
}

export function normalizeDashboardOverviewPayload(
  payload: unknown,
  fallbackFiscalYear = '',
): DashboardOverviewData | null {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;
  const kpis = asRecord(parseJsonIfString(data.kpis ?? data.statistics ?? data.summary));
  if (!kpis) return null;

  const statistics: DashboardStatistics = {
    members: readNumber(kpis, ['totalMembers', 'total_users_year', 'total_users', 'members']),
    activeMembers: readNumber(kpis, ['activeMembers', 'total_active_users_year', 'total_active_users']),
    newSubscriptions: readNumber(kpis, ['newSubscriptions', 'newMembers', 'new_users_year', 'new_users']),
    inactiveMembers: readNumber(kpis, ['inactiveMembers', 'total_inactive_users_year', 'total_inactive_users']),
    displacedMembers: readNumber(kpis, ['displacedMembers', 'displaced_users_year', 'displaced_users']),
  };

  const blacklistedCount = readNumber(kpis, ['blacklistedMembers', 'blacklisted', 'blacklistedCount']);
  const totalIncome = readNumber(kpis, ['totalCollectionAmount', 'totalIncome', 'totalCollection', 'totalAmount']);
  const paidReceiptsCount = readNumber(kpis, ['totalReceiptsCount', 'paidReceiptsCount', 'paidBillsCount']);

  const rawTrend = Array.isArray(data.incomeTrend) ? data.incomeTrend : [];
  const trendTotals = new Map<string, number>();
  for (const rawEntry of rawTrend) {
    const entry = asRecord(rawEntry);
    if (!entry) continue;
    const label = readText(entry, ['label', 'month', 'name'], '—');
    const amount = readNumber(entry, ['amount', 'total']);
    trendTotals.set(label, (trendTotals.get(label) ?? 0) + amount);
  }
  const incomeTrend: IncomeTrendPoint[] = Array.from(trendTotals.entries()).map(([label, amount]) => ({
    label,
    amount,
  }));

  const rawGrowth = data.growthPct;
  const growthPct = typeof rawGrowth === 'number' && Number.isFinite(rawGrowth) ? rawGrowth : null;

  const rawVehicles = Array.isArray(data.vehicleBreakdown) ? data.vehicleBreakdown : [];
  const vehicleSegments = toVehicleSegments(
    rawVehicles
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => entry !== null)
      .map((entry) => ({
        label: readText(entry, ['label', 'vehicleType', 'category', 'name'], 'अन्य'),
        count: readNumber(entry, ['count', 'total']),
        color: readText(entry, ['color']),
        isOther: entry.isOther === true || entry.is_other === true,
      })),
  );
  const rawTotalTypes = readNumber(data, ['vehicleBreakdownTotalTypes', 'vehicle_breakdown_total_types'], 0);
  const vehicleBreakdownTotalTypes = rawTotalTypes > 0 ? Math.floor(rawTotalTypes) : undefined;

  const rawFeeHeads = Array.isArray(data.feeHeadSummary) ? data.feeHeadSummary : [];
  const feeHeadSummary = toCollectionShares(
    rawFeeHeads
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => entry !== null)
      .map((entry) => ({
        label: readText(entry, ['name', 'label', 'title'], 'अन्य'),
        amount: readNumber(entry, ['amount', 'total']),
      })),
  );

  const rawPaymentMethods = Array.isArray(data.paymentMethods) ? data.paymentMethods : [];
  const paymentMethodSummary = toCollectionShares(
    rawPaymentMethods
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => entry !== null)
      .map((entry) => ({
        label: readText(entry, ['method', 'label', 'name'], 'अन्य'),
        amount: readNumber(entry, ['amount', 'total']),
      })),
  );

  const rawRecent = Array.isArray(data.recentBillings) ? data.recentBillings : [];
  const recentBillings: BillingRecord[] = rawRecent
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => entry !== null)
    .map((entry) => {
      const statusRaw = readText(entry, ['status'], 'PAID').toUpperCase();
      const status: BillingRecord['status'] = statusRaw === 'PAID'
        ? 'paid'
        : statusRaw === 'CANCELLED'
          ? 'overdue'
          : 'pending';
      return {
        invoice: readText(entry, ['receiptNumber', 'invoice', 'id'], '—'),
        member: readText(entry, ['customerName', 'ownerName', 'member', 'vehicleNumber'], '—'),
        service: readText(entry, ['service', 'vehicleNumber', 'paymentMethod'], 'सदस्यता बिल'),
        amount: statusRaw === 'CANCELLED' ? 0 : readNumber(entry, ['totalAmount', 'amount', 'total']),
        date: readText(entry, ['billingDate', 'paymentDate', 'date'], '—'),
        status,
      };
    });

  const rawActivities = Array.isArray(data.systemActivities) ? data.systemActivities : [];
  const systemActivities: DashboardActivity[] = rawActivities.length > 0
    ? rawActivities
        .map((entry) => asRecord(entry))
        .filter((entry): entry is JsonRecord => entry !== null)
        .map((entry) => {
          const stateRaw = readText(entry, ['state'], 'info').toLowerCase();
          const state: DashboardActivity['state'] = stateRaw === 'success' || stateRaw === 'warning'
            ? stateRaw
            : 'info';
          return {
            title: readText(entry, ['title'], 'प्रणाली गतिविधि'),
            detail: readText(entry, ['detail', 'summary'], ''),
            time: readText(entry, ['time', 'timestamp'], '—'),
            state,
          };
        })
    : recentBillings.slice(0, 4).map((bill) => ({
        title: `रसिद ${bill.invoice}`,
        detail: `${bill.member} (${bill.service})`,
        time: bill.date,
        state: bill.status === 'paid' ? 'success' : bill.status === 'overdue' ? 'warning' : 'info',
      }));

  return {
    fiscalYear: readText(data, ['fiscalYear', 'fiscal_year'], fallbackFiscalYear),
    statistics,
    blacklistedCount,
    totalIncome,
    paidReceiptsCount,
    incomeTrend,
    growthPct,
    vehicleBreakdown: vehicleSegments.slice(0, 6),
    allVehicleSegments: vehicleSegments,
    ...(vehicleBreakdownTotalTypes ? { vehicleBreakdownTotalTypes } : {}),
    recentBillings,
    feeHeadSummary,
    paymentMethodSummary,
    systemActivities,
  };
}

export async function fetchDashboardOverview(
  params?: { fiscalYear?: string; branch?: string; fullBreakdown?: boolean },
  signal?: AbortSignal,
): Promise<DashboardOverviewData | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.dashboard.overview(params), { signal });
    return normalizeDashboardOverviewPayload(payload, params?.fiscalYear ?? '');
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
