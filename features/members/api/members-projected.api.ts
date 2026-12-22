import { extractEditableVehicleTags } from '@/features/billing/api/vehicle-resource.api';
import type { MemberTab } from '@/features/members/components/MembersTabs';
import type { MemberListRecord, MemberStatus } from '@/features/members/model/member';
import type { MemberCounts } from '@/features/members/utils/member-calculations';
import { apiClient } from '@/lib/api/client';
import { endpoints, type QueryParamsRecord } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface MembersCountsResult {
  fiscalYear: string;
  counts: MemberCounts;
}

export interface MembersProjectedListPage {
  rows: MemberListRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MembersProjectedListParams extends QueryParamsRecord {
  tab?: MemberTab;
  fiscalYear?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: string;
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

function normalizeMemberStatus(raw: string): MemberStatus {
  const upper = raw.trim().toUpperCase();
  if (upper === 'NEW') return 'NEW';
  if (upper === 'DISPLACED') return 'DISPLACED';
  if (upper === 'INACTIVE') return 'INACTIVE';
  if (upper === 'BLACKLISTED') return 'BLACKLISTED';
  return 'ACTIVE';
}

export function normalizeMembersCountsPayload(payload: unknown): MembersCountsResult | null {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;

  // Guard against legacy wildcard /members/{fiscalYear} returning VehicleResource arrays under total_users.
  if (Array.isArray(data.total_users)) {
    return null;
  }

  const countsRecord = asRecord(parseJsonIfString(data.counts));
  if (!countsRecord) {
    return null;
  }

  return {
    fiscalYear: readText(data, ['fiscalYear', 'fiscal_year']),
    counts: {
      total: readNumber(countsRecord, ['total', 'totalUsers']),
      active: readNumber(countsRecord, ['active', 'activeUsers']),
      new: readNumber(countsRecord, ['new', 'newUsers']),
      inactive: readNumber(countsRecord, ['inactive', 'inactiveUsers']),
      displaced: readNumber(countsRecord, ['displaced', 'displacedUsers']),
      blacklisted: readNumber(countsRecord, ['blacklisted', 'blacklistedUsers']),
      nonMemberBlacklisted: readNumber(countsRecord, ['nonMemberBlacklisted']),
    },
  };
}

function toMemberListRecord(row: JsonRecord, params?: MembersProjectedListParams): MemberListRecord {
  const vehicleId = readText(row, ['vehicleId', 'vehicle_id']);
  const ownerName = readText(row, ['ownerName', 'sawariDhaniName', 'owner_name'], '—');
  const sanchalakName = readText(row, ['sanchalakName', 'operatorName'], ownerName);
  const status = normalizeMemberStatus(readText(row, ['status'], 'ACTIVE'));
  const rawBillingStatus = readText(row, ['billingStatus', 'billing_status']);
  const billingStatus = rawBillingStatus
    ? normalizeMemberStatus(rawBillingStatus)
    : status === 'DISPLACED' || status === 'BLACKLISTED'
      ? (row.isActive === true || row.is_active === true
        ? 'ACTIVE'
        : row.isNew === true || row.is_new === true
          ? 'NEW'
          : status === 'BLACKLISTED' && params?.tab === 'active'
            ? 'ACTIVE'
            : status === 'BLACKLISTED' && params?.tab === 'inactive'
              ? 'INACTIVE'
              : status)
      : status;
  const expiryDate = readText(row, ['expiryDate', 'validUntil', 'periodEnd', 'valid_until']);
  const registrationDate = readText(row, ['registrationDate', 'registration_date', 'periodStart']);
  const billingDate = readText(row, ['billingDate', 'billing_date']);
  const fiscalYear = readText(row, ['fiscalYear', 'fiscal_year']);
  const billNumber = readText(row, ['billNumber', 'receiptNumber', 'receipt_number']);
  const metadataRec = asRecord(row.metadata);
  const rawTagsSource = Array.isArray(row.currentTags)
    ? row.currentTags
    : Array.isArray(row.current_tags)
      ? row.current_tags
      : Array.isArray(row.tags)
        ? row.tags
        : Array.isArray(metadataRec?.tags)
          ? metadataRec.tags
          : [];
  const rawTagStrings = rawTagsSource
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const editableTags = extractEditableVehicleTags(rawTagStrings);
  const vehicleResourceId = readText(row, ['vehicleResourceId', 'vehicle_resource_id', 'cacheId', 'cache_id', 'id']);
  const cacheId = readText(row, ['cacheId', 'cache_id', 'vehicleResourceId', 'vehicle_resource_id', 'id']);
  return {
    vehicleId: vehicleId || readText(row, ['vehicleNumber', 'id']),
    vehicleResourceId,
    cacheId,
    memberNumber: readText(row, ['memberNumber', 'member_number'], vehicleId || '—'),
    vehicleNumber: readText(row, ['vehicleNumber', 'vehicle_number']),
    tqmsVehicleType: readText(row, ['tqmsVehicleType', 'tqms_vehicle_type']),
    ownerName,
    sanchalakName,
    sawariDhaniName: readText(row, ['sawariDhaniName'], ownerName),
    ownerCount: readNumber(row, ['ownerCount'], 1),
    phone: readText(row, ['phone']),
    email: readText(row, ['email']),
    address: readText(row, ['address']),
    registrationDate,
    vehicleType: readText(row, ['vehicleType', 'vehicle_type']),
    branchName: readText(row, ['branchName', 'branch', 'sanghBranch']),
    branchCode: readText(row, ['branchCode', 'BranchCode']),
    fiscalYear,
    fiscalYearName: readText(row, ['fiscalYearName'], fiscalYear),
    billingDate,
    periodStart: readText(row, ['periodStart'], registrationDate),
    expiryDate,
    billNumber,
    billIssuer: readText(row, ['billIssuer', 'createdByName']),
    paidAt: readText(row, ['paidAt'], billingDate),
    totalAmount: readNumber(row, ['totalAmount', 'total'], 0),
    isActive: status === 'ACTIVE' || billingStatus === 'ACTIVE' || Boolean(row.isActive ?? row.is_active),
    isNew: status === 'NEW' || Boolean(row.isNew),
    isDisplaced: status === 'DISPLACED' || Boolean(row.isDisplaced ?? row.displaced),
    isBlacklisted: status === 'BLACKLISTED' || Boolean(row.isBlacklisted ?? row.blacklisted),
    billingStatus,
    status,
    ...(editableTags.allTags.length > 0 ? { tags: editableTags.allTags } : {}),
  };
}

export function normalizeMembersProjectedListPayload(
  payload: unknown,
  params?: MembersProjectedListParams,
): MembersProjectedListPage | null {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;

  // Reject legacy wildcard payload (/members/{fiscalYear}) matching total_users array.
  if (Array.isArray(data.total_users)) {
    return null;
  }

  const rawRows = data.rows ?? data.items ?? root.rows;
  if (!Array.isArray(rawRows) || typeof data.total !== 'number') {
    return null;
  }

  return {
    rows: rawRows
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => entry !== null)
      .map((entry) => toMemberListRecord(entry, params)),
    total: data.total,
    page: readNumber(data, ['page'], params?.page ?? 1),
    pageSize: readNumber(data, ['pageSize', 'page_size'], params?.pageSize ?? 50),
  };
}

export async function fetchMembersCounts(
  fiscalYear?: string,
  signal?: AbortSignal,
): Promise<MembersCountsResult | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.members.counts({ fiscalYear }), { signal });
    return normalizeMembersCountsPayload(payload);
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

export async function fetchMembersProjectedList(
  params: MembersProjectedListParams = {},
  signal?: AbortSignal,
): Promise<MembersProjectedListPage | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.members.list(params), { signal });
    return normalizeMembersProjectedListPayload(payload, params);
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
