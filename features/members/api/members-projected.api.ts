import { extractEditableVehicleTags } from '@/features/billing/api/vehicle-resource.api';
import type { MemberTab } from '@/features/members/components/MembersTabs';
import type { MemberListRecord, MemberStatus } from '@/features/members/model/member';
import type { MemberCounts } from '@/features/members/utils/member-calculations';
import { parseTqmsDateToGregorian } from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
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

function resolveExpiryActiveStatus(expiryDate: string): 'ACTIVE' | 'INACTIVE' | null {
  const parsed = parseTqmsDateToGregorian(expiryDate);
  if (!parsed) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  return expiry >= today ? 'ACTIVE' : 'INACTIVE';
}

function collectRawTags(row: JsonRecord, metadataRec: JsonRecord | null, opMetadataRec: JsonRecord | null): string[] {
  const sources = [
    row.currentTags,
    row.current_tags,
    row.tags,
    metadataRec?.tags,
    opMetadataRec?.tags,
  ];
  const collected: string[] = [];
  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const tag of source) {
      if (typeof tag === 'string' && tag.trim()) {
        collected.push(tag.trim());
      }
    }
  }
  const singleManagementTag = readText(row, ['managementTag', 'management_tag'])
    || readText(metadataRec, ['managementTag', 'management_tag'])
    || readText(opMetadataRec, ['managementTag', 'management_tag']);
  if (singleManagementTag) {
    collected.push(singleManagementTag);
  }
  return Array.from(new Set(collected));
}

function toMemberListRecord(row: JsonRecord, params?: MembersProjectedListParams): MemberListRecord {
  const metadataRec = asRecord(row.metadata);
  const opMetadataRec = asRecord(row.operationalMetadata ?? row.operational_metadata);
  const vehicleId = readText(row, ['vehicleId', 'vehicle_id']);
  const ownerName = readText(row, ['ownerName', 'sawariDhaniName', 'sawari_dhani_name', 'owner_name'], '—');
  const sanchalakName = readText(row, ['sanchalakName', 'sanchalak_name', 'operatorName', 'operator_name'], ownerName);
  const paperOwnerName = readText(row, ['paperOwnerName', 'paper_owner_name', 'sawariDhaniName', 'sawari_dhani_name'], ownerName);
  const citizenshipNumber = readText(row, ['citizenshipNumber', 'citizenship_number', 'identityNumber', 'identity_number']);
  const expiryDate = readText(row, ['expiryDate', 'validUntil', 'periodEnd', 'valid_until']);
  const status = normalizeMemberStatus(readText(row, ['status'], 'ACTIVE'));
  const rawBillingStatus = readText(row, ['billingStatus', 'billing_status']);
  const isDisplacedOrBlacklisted = status === 'DISPLACED' || status === 'BLACKLISTED';
  const explicitActive = row.isActive === true || row.is_active === true;
  const explicitInactive = row.isActive === false || row.is_active === false;
  const explicitNew = row.isNew === true || row.is_new === true;
  const billingStatus = rawBillingStatus
    ? normalizeMemberStatus(rawBillingStatus)
    : isDisplacedOrBlacklisted
      ? (explicitActive
        ? 'ACTIVE'
        : explicitNew
          ? 'NEW'
          : params?.tab === 'active'
            ? 'ACTIVE'
            : params?.tab === 'inactive'
              ? 'INACTIVE'
              : explicitInactive
                ? 'INACTIVE'
                : resolveExpiryActiveStatus(expiryDate) ?? status)
      : status;
  const registrationDate = readText(row, ['registrationDate', 'registration_date', 'periodStart', 'period_start']);
  const billingDate = readText(row, ['billingDate', 'billing_date']);
  const periodStart = readText(row, ['periodStart', 'period_start'], registrationDate);
  const fiscalYear = readText(row, ['fiscalYear', 'fiscal_year']);
  const fiscalYearName = readText(row, ['fiscalYearName', 'fiscal_year_name'], fiscalYear);
  const branchName = readText(row, ['branchName', 'branch_name', 'branch', 'sanghBranch', 'sangh_branch']);
  const billNumber = readText(row, ['billNumber', 'bill_number', 'receiptNumber', 'receipt_number']);
  const billIssuer = readText(row, ['billIssuer', 'bill_issuer', 'createdByName', 'created_by_name']);
  const displacedReason = readText(row, ['displacedReason', 'displaced_reason'])
    || readText(opMetadataRec, ['displacedReason', 'displaced_reason'])
    || readText(metadataRec, ['displacedReason', 'displaced_reason']);
  const displacedAt = readText(row, ['displacedAt', 'displaced_at'])
    || readText(opMetadataRec, ['displacedAt', 'displaced_at'])
    || readText(metadataRec, ['displacedAt', 'displaced_at']);
  const displacedBy = readText(row, ['displacedBy', 'displaced_by'])
    || readText(opMetadataRec, ['displacedBy', 'displaced_by'])
    || readText(metadataRec, ['displacedBy', 'displaced_by']);
  const blacklistedReason = readText(row, ['blacklistedReason', 'blacklisted_reason'])
    || readText(opMetadataRec, ['blacklistedReason', 'blacklisted_reason'])
    || readText(metadataRec, ['blacklistedReason', 'blacklisted_reason']);
  const blacklistedAt = readText(row, ['blacklistedAt', 'blacklisted_at'])
    || readText(opMetadataRec, ['blacklistedAt', 'blacklisted_at'])
    || readText(metadataRec, ['blacklistedAt', 'blacklisted_at']);
  const blacklistedBy = readText(row, ['blacklistedBy', 'blacklisted_by', 'performedBy', 'performed_by'])
    || readText(opMetadataRec, ['blacklistedBy', 'blacklisted_by'])
    || readText(metadataRec, ['blacklistedBy', 'blacklisted_by', 'performedBy']);
  const blacklistSource = readText(row, ['blacklistSource', 'blacklist_source'])
    || readText(opMetadataRec, ['blacklistSource', 'blacklist_source'])
    || readText(metadataRec, ['blacklistSource', 'blacklist_source']);
  const blacklistRemovalReason = readText(row, ['blacklistRemovalReason', 'blacklist_removal_reason'])
    || readText(opMetadataRec, ['blacklistRemovalReason', 'blacklist_removal_reason'])
    || readText(metadataRec, ['blacklistRemovalReason', 'blacklist_removal_reason']);
  const rawTagStrings = collectRawTags(row, metadataRec, opMetadataRec);
  const editableTags = extractEditableVehicleTags(rawTagStrings);
  const vehicleResourceId = readText(row, ['vehicleResourceId', 'vehicle_resource_id', 'cacheId', 'cache_id', 'id']);
  const cacheId = readText(row, ['cacheId', 'cache_id', 'vehicleResourceId', 'vehicle_resource_id', 'id']);
  return {
    vehicleId: vehicleId || readText(row, ['vehicleNumber', 'id']),
    vehicleResourceId,
    cacheId,
    memberNumber: readText(row, ['memberNumber', 'member_number'], vehicleId || '—'),
    vehicleNumber: readText(row, ['currentVehicleNumber', 'current_vehicle_number', 'vehicleNumber', 'vehicle_number']),
    tqmsVehicleType: readText(row, ['tqmsVehicleType', 'tqms_vehicle_type']),
    ownerName,
    sanchalakName,
    sawariDhaniName: readText(row, ['sawariDhaniName', 'sawari_dhani_name', 'paperOwnerName', 'paper_owner_name'], ownerName),
    ...(paperOwnerName ? { paperOwnerName } : {}),
    ...(citizenshipNumber ? { citizenshipNumber } : {}),
    ownerCount: readNumber(row, ['ownerCount', 'owner_count'], 1),
    phone: readText(row, ['phone']),
    email: readText(row, ['email']),
    address: readText(row, ['address']),
    registrationDate,
    vehicleType: readText(row, ['vehicleType', 'vehicle_type']),
    branchName,
    branchCode: readText(row, ['branchCode', 'BranchCode']),
    fiscalYear,
    fiscalYearName,
    billingDate,
    periodStart,
    expiryDate,
    billNumber,
    billIssuer,
    paidAt: readText(row, ['paidAt', 'paid_at'], billingDate),
    totalAmount: readNumber(row, ['totalAmount', 'total'], 0),
    isActive: status === 'ACTIVE' || billingStatus === 'ACTIVE' || Boolean(row.isActive ?? row.is_active),
    isNew: status === 'NEW' || Boolean(row.isNew ?? row.is_new),
    isDisplaced: status === 'DISPLACED' || Boolean(row.isDisplaced ?? row.is_displaced ?? row.displaced),
    isBlacklisted: status === 'BLACKLISTED' || Boolean(row.isBlacklisted ?? row.is_blacklisted ?? row.blacklisted),
    ...(displacedReason ? { displacedReason } : {}),
    ...(displacedAt ? { displacedAt } : {}),
    ...(displacedBy ? { displacedBy } : {}),
    ...(blacklistedReason ? { blacklistedReason } : {}),
    ...(blacklistedAt ? { blacklistedAt } : {}),
    ...(blacklistedBy ? { blacklistedBy } : {}),
    ...(blacklistSource ? { blacklistSource } : {}),
    ...(blacklistRemovalReason ? { blacklistRemovalReason } : {}),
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
