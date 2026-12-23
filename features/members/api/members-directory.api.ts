import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isNotFoundError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString } from '@/lib/api/resource-utils';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import type { MemberListRecord, MemberStatus } from '@/features/members/model/member';
import type { MemberCounts } from '@/features/members/utils/member-calculations';
import { isActiveMemberRecord } from '@/features/members/utils/member-calculations';
import type { MemberTab } from '@/features/members/components/MembersTabs';
import { getReceiptVehicleOwners } from '@/features/receipts/utils/receipt-owners';
import { normalizeVehicleNumber } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';

export type MemberDirectoryTab = Exclude<MemberTab, 'blacklisted'>;

export interface MemberDirectorySummary {
  counts: Partial<Pick<MemberCounts, 'total' | 'active' | 'new' | 'inactive' | 'displaced'>>;
  records: Partial<MemberListRecord>[] | null;
  vehicleIdentifiers: string[] | null;
}

export interface MemberDirectoryCategoryResult {
  count: number | null;
  records: Partial<MemberListRecord>[] | null;
  vehicleIdentifiers: string[] | null;
}

type JsonRecord = Record<string, unknown>;

const ROW_COLLECTION_KEYS = ['items', 'members', 'users', 'vehicles', 'records', 'rows', 'data', 'result'] as const;

const SUMMARY_COUNT_KEYS = {
  total: ['total_users', 'total', 'totalUsers', 'totalMembers', 'members'],
  active: ['total_active_users', 'active', 'totalActiveUsers', 'activeUsers', 'activeMembers'],
  new: ['new_users', 'new', 'newUsers', 'newMembers', 'newSubscriptions'],
  inactive: ['total_inactive_users', 'inactive', 'inactive_year', 'totalInactiveUsers', 'inactiveMembers'],
  displaced: ['displaced_users', 'displaced', 'displacedUsers', 'displacedMembers'],
} as const;

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function pickText(records: ReadonlyArray<JsonRecord | null>, keys: readonly string[]): string {
  for (const record of records) {
    if (!record) continue;
    for (const key of keys) {
      const value = text(record[key]);
      if (value) return value;
    }
  }
  return '';
}

function normalizeLookupKey(value: string): string {
  return value.replace(/[^a-z0-9]/giu, '').toLowerCase();
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function findNamedNumericCount(value: unknown, keys: readonly string[], depth = 0): number | null {
  if (depth > 5) return null;
  const parsed = parseJsonIfString(value);
  const direct = toFiniteNumber(parsed);
  if (depth === 0 && direct !== null) return direct;

  const record = asRecord(parsed);
  if (!record) return null;

  const expected = new Set(keys.map(normalizeLookupKey));
  for (const [key, entry] of Object.entries(record)) {
    if (expected.has(normalizeLookupKey(key))) {
      const numeric = toFiniteNumber(entry);
      if (numeric !== null) return numeric;
    }
  }

  for (const containerKey of ['data', 'result', 'statistics', 'summary', 'members']) {
    if (record[containerKey] !== undefined) {
      const nested = findNamedNumericCount(record[containerKey], keys, depth + 1);
      if (nested !== null) return nested;
    }
  }
  return null;
}

function extractArrayRows(payload: unknown, depth = 0): unknown[] | null {
  if (depth > 5 || payload === undefined || payload === null) return null;
  const parsed = parseJsonIfString(payload);
  if (Array.isArray(parsed)) {
    if (parsed.length === 2 && Array.isArray(parsed[0]) && typeof parsed[1] === 'number') {
      return parsed[0];
    }
    return parsed;
  }

  const record = asRecord(parsed);
  if (!record) return null;

  for (const key of ROW_COLLECTION_KEYS) {
    if (record[key] === undefined) continue;
    const candidate = parseJsonIfString(record[key]);
    if (Array.isArray(candidate)) {
      return extractArrayRows(candidate, depth + 1);
    }
    if (asRecord(candidate)) {
      const nested = extractArrayRows(candidate, depth + 1);
      if (nested !== null) return nested;
    }
  }

  if (
    'vehicleId' in record || 'vehicle_id' in record || 'VehicleId' in record
    || 'vehicleNumber' in record || 'vehicle_number' in record || 'VehicleNumber' in record
    || 'memberNumber' in record || 'member_number' in record
    || 'inner_content' in record || 'innerContent' in record
  ) {
    return [record];
  }
  return null;
}

function normalizeMemberStatus(rawStatus: string, flags: {
  isBlacklisted?: boolean;
  isDisplaced?: boolean;
  isActive?: boolean;
  isNew?: boolean;
}, fallbackStatus: MemberStatus): MemberStatus {
  const upper = rawStatus.trim().toUpperCase();
  if (upper === 'BLACKLISTED' || flags.isBlacklisted) return 'BLACKLISTED';
  if (upper === 'DISPLACED' || flags.isDisplaced) return 'DISPLACED';
  if (upper === 'ACTIVE') return 'ACTIVE';
  if (upper === 'NEW') return 'NEW';
  if (upper === 'INACTIVE') return 'INACTIVE';
  if (flags.isActive) return 'ACTIVE';
  if (flags.isNew) return 'NEW';
  return fallbackStatus;
}

function normalizeMemberRow(raw: unknown, defaultStatus: MemberStatus = 'ACTIVE'): Partial<MemberListRecord> | null {
  const root = asRecord(parseJsonIfString(raw));
  if (!root) return null;

  const inner = asRecord(parseJsonIfString(root.inner_content ?? root.innerContent));
  const vehicle = asRecord(parseJsonIfString(root.vehicle ?? inner?.vehicle ?? root.Vehicle ?? inner?.Vehicle));
  const fiscal = asRecord(parseJsonIfString(root.fiscal ?? inner?.fiscal));
  const sources = [root, inner, vehicle, fiscal];

  const vehicleId = pickText(sources, ['vehicleId', 'vehicle_id', 'VehicleId', 'tqmsVehicleId', 'tqms_vehicle_id', 'id']);
  const vehicleNumber = pickText(sources, ['vehicleNumber', 'vehicle_number', 'VehicleNumber', 'NormalizedVehicleNumber']);
  const vehicleResourceId = pickText(sources, ['vehicleResourceId', 'vehicle_resource_id', 'cacheId', 'cache_id']);
  const memberNumber = pickText(sources, ['memberNumber', 'member_number', 'memberCode', 'member_code', 'membershipNumber']);

  const rawOwners = Array.isArray(inner?.Owners)
    ? inner.Owners.map((item) => asRecord(item)).filter((item): item is JsonRecord => item !== null)
    : Array.isArray(root.owners)
      ? root.owners.map((item) => asRecord(item)).filter((item): item is JsonRecord => item !== null)
      : [];
  const primaryOwner = rawOwners.find((owner) => text(owner.Type ?? owner.type).toLowerCase() === 'main owner')
    ?? rawOwners[1]
    ?? rawOwners[0]
    ?? null;
  const secondaryOwner = rawOwners.length > 1 ? rawOwners[0] : null;
  const ownerSources = [...sources, primaryOwner, secondaryOwner];

  const rawOwnerName = pickText(ownerSources, ['sawariDhaniName', 'ownerName', 'owner_name', 'customerName', 'customer_name', 'fullName', 'full_name', 'name', 'Name']);
  const rawOperatorName = pickText(sources, ['sanchalakName', 'operatorName', 'operator_name'])
    || (secondaryOwner && secondaryOwner !== primaryOwner ? text(secondaryOwner.Name ?? secondaryOwner.name) : '');
  const owners = getReceiptVehicleOwners(rawOwnerName, rawOperatorName);

  const tqmsVehicleType = pickText(sources, ['tqmsVehicleType', 'tqms_vehicle_type', 'VehicleType', 'vehicleTypeName', 'vehicle_type_name']);
  const vehicleType = pickText(sources, ['vehicleType', 'vehicle_type', 'billingVehicleType', 'category']);
  const phone = pickText(ownerSources, ['phone', 'Phone', 'phoneNumber', 'phone_number', 'mobile']);
  const email = pickText(ownerSources, ['email', 'Email', 'emailAddress', 'email_address']);
  const address = pickText(ownerSources, ['address', 'Address', 'ownerAddress', 'owner_address']);
  const registrationDate = pickText(sources, ['registrationDate', 'registration_date', 'registeredAt', 'registered_at', 'joinedAt', 'joined_at', 'periodStart', 'period_start', 'createdAt', 'created_at']);
  const billingDate = pickText(sources, ['billingDate', 'billing_date', 'paymentDate', 'payment_date']);
  const periodStart = pickText(sources, ['periodStart', 'period_start', 'startDate', 'start_date']);
  const expiryDate = pickText(sources, ['expiryDate', 'expiry_date', 'validUntil', 'valid_until', 'periodEnd', 'period_end']);
  const fiscalYear = pickText(sources, ['fiscalYear', 'fiscal_year', 'fiscalYearId', 'fiscal_year_id']);
  const fiscalYearName = pickText(sources, ['fiscalYearName', 'fiscal_year_name', 'fiscalYear', 'fiscal_year']);
  const billNumber = pickText(sources, ['billNumber', 'bill_number', 'receiptNumber', 'receipt_number']);
  const billIssuer = pickText(sources, ['billIssuer', 'bill_issuer', 'userName', 'user_name', 'issuer']);
  const rawStatus = pickText(sources, ['status', 'membershipStatus', 'membership_status', 'billingStatus', 'billing_status']);

  const isBlacklisted = Boolean(root.isBlacklisted ?? root.is_blacklisted ?? inner?.isBlacklisted ?? defaultStatus === 'BLACKLISTED');
  const isDisplaced = Boolean(root.isDisplaced ?? root.is_displaced ?? inner?.isDisplaced ?? defaultStatus === 'DISPLACED');
  const status = normalizeMemberStatus(rawStatus, {
    isBlacklisted,
    isDisplaced,
    isActive: root.isActive === true || root.is_active === true || defaultStatus === 'ACTIVE',
    isNew: root.isNew === true || root.is_new === true || defaultStatus === 'NEW',
  }, defaultStatus);

  const isActive = root.isActive !== undefined
    ? Boolean(root.isActive)
    : status === 'ACTIVE' && !isBlacklisted && !isDisplaced;
  const isNew = root.isNew !== undefined
    ? Boolean(root.isNew)
    : status === 'NEW';

  if (!vehicleId && !vehicleNumber && !memberNumber && !owners.dhaniName) {
    return null;
  }

  const explicitBillingStatus = pickText(sources, ['billingStatus', 'billing_status']).toUpperCase();
  const resolvedBillingStatus: MemberStatus = (
    explicitBillingStatus === 'ACTIVE' || explicitBillingStatus === 'NEW' || explicitBillingStatus === 'INACTIVE'
  )
    ? (explicitBillingStatus as MemberStatus)
    : (status === 'BLACKLISTED' || status === 'DISPLACED')
      ? (isActive ? 'ACTIVE' : isNew ? 'NEW' : defaultStatus)
      : status;

  return {
    ...(vehicleId ? { vehicleId } : {}),
    ...(vehicleResourceId ? { vehicleResourceId, cacheId: vehicleResourceId } : {}),
    ...(memberNumber ? { memberNumber } : {}),
    ...(vehicleNumber ? { vehicleNumber } : {}),
    ...(owners.dhaniName ? { ownerName: owners.dhaniName, sawariDhaniName: owners.dhaniName } : {}),
    ...(owners.sanchalakName ? { sanchalakName: owners.sanchalakName } : {}),
    ...(owners.dhaniName || owners.sanchalakName ? { ownerCount: owners.hasMultipleOwners ? 2 : 1 } : {}),
    ...(tqmsVehicleType ? { tqmsVehicleType } : {}),
    ...(vehicleType ? { vehicleType } : {}),
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(address ? { address } : {}),
    ...(registrationDate ? { registrationDate } : {}),
    ...(billingDate ? { billingDate } : {}),
    ...(periodStart ? { periodStart } : {}),
    ...(expiryDate ? { expiryDate } : {}),
    ...(fiscalYear ? { fiscalYear } : {}),
    ...(fiscalYearName ? { fiscalYearName } : {}),
    ...(billNumber ? { billNumber } : {}),
    ...(billIssuer ? { billIssuer } : {}),
    isActive,
    isNew,
    isDisplaced,
    isBlacklisted,
    billingStatus: resolvedBillingStatus,
    status,
  };
}

/**
 * Normalizes array, tuple, identifier-list, or count-only payloads from /api/v1/members/*.
 */
export function parseMembersDirectoryPayload(
  payload: unknown,
  defaultStatus: MemberStatus = 'ACTIVE',
  countKeys: readonly string[] = ['count', 'total', ...SUMMARY_COUNT_KEYS.total],
): MemberDirectoryCategoryResult {
  const rows = extractArrayRows(payload);
  const explicitCount = findNamedNumericCount(payload, countKeys);

  if (rows === null) {
    return {
      count: explicitCount,
      records: null,
      vehicleIdentifiers: null,
    };
  }

  if (rows.length === 0) {
    return {
      count: explicitCount ?? 0,
      records: [],
      vehicleIdentifiers: null,
    };
  }

  const allPrimitives = rows.every((item) => typeof item === 'string' || typeof item === 'number');
  if (allPrimitives) {
    const vehicleIdentifiers = Array.from(new Set(rows.map((item) => String(item).trim()).filter(Boolean)));
    return {
      count: explicitCount ?? vehicleIdentifiers.length,
      records: null,
      vehicleIdentifiers,
    };
  }

  const normalized = rows
    .map((row) => normalizeMemberRow(row, defaultStatus))
    .filter((item): item is Partial<MemberListRecord> => item !== null);

  return {
    count: explicitCount ?? normalized.length,
    records: normalized,
    vehicleIdentifiers: null,
  };
}

function isMissingOrUnsupported(error: unknown): boolean {
  return isNotFoundError(error)
    || (error instanceof Error && /Request failed \(404\)/iu.test(error.message));
}

export async function fetchMembersSummary(
  fiscalYear?: string,
  signal?: AbortSignal,
): Promise<MemberDirectorySummary> {
  const normalizedFy = fiscalYear?.trim() || undefined;
  let payload: unknown;
  try {
    payload = await apiClient.get<unknown>(endpoints.members.all(normalizedFy), { signal });
  } catch (error) {
    if (isMissingOrUnsupported(error)) {
      return { counts: {}, records: null, vehicleIdentifiers: null };
    }
    throw error;
  }

  const parsedList = parseMembersDirectoryPayload(payload, 'ACTIVE', SUMMARY_COUNT_KEYS.total);
  const counts: MemberDirectorySummary['counts'] = {};

  for (const [field, keys] of Object.entries(SUMMARY_COUNT_KEYS) as Array<[keyof typeof SUMMARY_COUNT_KEYS, readonly string[]]>) {
    const found = findNamedNumericCount(payload, keys);
    if (found !== null) counts[field] = found;
  }
  if (counts.total === undefined && parsedList.records !== null) {
    counts.total = parsedList.records.length;
  }

  return {
    counts,
    records: parsedList.records,
    vehicleIdentifiers: parsedList.vehicleIdentifiers,
  };
}

function getCategoryRouteConfig(tab: MemberDirectoryTab, fiscalYear?: string): {
  paths: string[];
  defaultStatus: MemberStatus;
  countKeys: readonly string[];
} {
  switch (tab) {
    case 'all':
      return {
        paths: [
          endpoints.members.totalUsers(fiscalYear),
          endpoints.members.total(fiscalYear),
          endpoints.members.all(fiscalYear),
        ],
        defaultStatus: 'ACTIVE',
        countKeys: ['count', ...SUMMARY_COUNT_KEYS.total],
      };
    case 'active':
      return {
        paths: [
          endpoints.members.totalActiveUsers(fiscalYear),
          endpoints.members.active(fiscalYear),
        ],
        defaultStatus: 'ACTIVE',
        countKeys: ['count', ...SUMMARY_COUNT_KEYS.active],
      };
    case 'new':
      return {
        paths: [
          endpoints.members.newUsers(fiscalYear),
          endpoints.members.new(fiscalYear),
        ],
        defaultStatus: 'NEW',
        countKeys: ['count', ...SUMMARY_COUNT_KEYS.new],
      };
    case 'inactive':
      return {
        paths: [
          endpoints.members.totalInactiveUsers(fiscalYear),
          endpoints.members.inactive(fiscalYear),
          endpoints.members.inactiveYear(fiscalYear),
        ],
        defaultStatus: 'INACTIVE',
        countKeys: ['count', ...SUMMARY_COUNT_KEYS.inactive],
      };
    case 'displaced':
      return {
        paths: [
          endpoints.members.displacedUsers(fiscalYear),
          endpoints.members.displaced(fiscalYear),
        ],
        defaultStatus: 'DISPLACED',
        countKeys: ['count', ...SUMMARY_COUNT_KEYS.displaced],
      };
  }
}

export async function fetchMembersByCategory(
  tab: MemberDirectoryTab,
  fiscalYear?: string,
  signal?: AbortSignal,
): Promise<MemberDirectoryCategoryResult> {
  const normalizedFy = fiscalYear?.trim() || undefined;
  const config = getCategoryRouteConfig(tab, normalizedFy);

  for (const path of config.paths) {
    try {
      const payload = await apiClient.get<unknown>(path, { signal });
      return parseMembersDirectoryPayload(payload, config.defaultStatus, config.countKeys);
    } catch (error) {
      if (!isMissingOrUnsupported(error)) throw error;
    }
  }

  return { count: null, records: null, vehicleIdentifiers: null };
}

function buildLookupMaps(
  calculatedRecords: readonly MemberListRecord[],
  vehicleDetailsById: ReadonlyMap<string, MemberVehicleDetails>,
) {
  const calcById = new Map<string, MemberListRecord>();
  const calcByNumber = new Map<string, MemberListRecord>();
  for (const record of calculatedRecords) {
    const idKey = record.vehicleId.trim().toLocaleLowerCase();
    if (idKey && !calcById.has(idKey)) calcById.set(idKey, record);
    const numKey = normalizeVehicleNumber(record.vehicleNumber);
    if (numKey && !calcByNumber.has(numKey)) calcByNumber.set(numKey, record);
  }

  const vehicleById = new Map<string, MemberVehicleDetails>();
  const vehicleByNumber = new Map<string, MemberVehicleDetails>();
  for (const vehicle of vehicleDetailsById.values()) {
    const idKey = vehicle.vehicleId.trim().toLocaleLowerCase();
    if (idKey && !vehicleById.has(idKey)) vehicleById.set(idKey, vehicle);
    const numKey = normalizeVehicleNumber(vehicle.vehicleNumber);
    if (numKey && !vehicleByNumber.has(numKey)) vehicleByNumber.set(numKey, vehicle);
  }
  for (const vehicle of vehicleDetailsById.values()) {
    for (const previousId of vehicle.previousVehicleIds ?? []) {
      const idKey = previousId.trim().toLocaleLowerCase();
      if (idKey && !vehicleById.has(idKey)) vehicleById.set(idKey, vehicle);
    }
    for (const previousNumber of vehicle.previousVehicleNumbers ?? []) {
      const numKey = normalizeVehicleNumber(previousNumber);
      if (numKey && !vehicleByNumber.has(numKey)) vehicleByNumber.set(numKey, vehicle);
    }
  }

  return { calcById, calcByNumber, vehicleById, vehicleByNumber };
}

function filterCalculatedByTab(records: readonly MemberListRecord[], tab: MemberTab): MemberListRecord[] {
  return records.filter((record) => {
    if (tab === 'active') return isActiveMemberRecord(record);
    if (tab === 'new') return record.isNew;
    if (tab === 'displaced') return record.isDisplaced;
    if (tab === 'blacklisted') return record.isBlacklisted;
    if (tab === 'inactive') return !record.isActive && !record.isDisplaced && !record.isBlacklisted;
    return true;
  });
}

function enrichBackendRecord(
  partial: Partial<MemberListRecord>,
  index: number,
  lookups: ReturnType<typeof buildLookupMaps>,
): MemberListRecord {
  const idKey = (partial.vehicleId ?? '').trim().toLocaleLowerCase();
  const numKey = normalizeVehicleNumber(partial.vehicleNumber ?? '');
  const calc = (idKey ? lookups.calcById.get(idKey) : undefined)
    ?? (numKey ? lookups.calcByNumber.get(numKey) : undefined);
  const vehicle = (idKey ? lookups.vehicleById.get(idKey) : undefined)
    ?? (numKey ? lookups.vehicleByNumber.get(numKey) : undefined);

  const vehicleId = vehicle?.vehicleId || partial.vehicleId || calc?.vehicleId || `member-${index + 1}`;
  const sawariDhaniName = vehicle?.sawariDhaniName || partial.sawariDhaniName || partial.ownerName || calc?.sawariDhaniName || calc?.ownerName || '';
  const sanchalakName = vehicle?.sanchalakName || partial.sanchalakName || calc?.sanchalakName || '';
  const ownerCount = vehicle?.ownerCount ?? partial.ownerCount ?? calc?.ownerCount ?? 1;
  const registrationDate = partial.registrationDate
    || calc?.registrationDate
    || partial.periodStart
    || calc?.periodStart
    || partial.billingDate
    || calc?.billingDate
    || '';

  return {
    vehicleId,
    vehicleResourceId: partial.vehicleResourceId || partial.cacheId || vehicle?.vehicleResourceId,
    cacheId: partial.cacheId || partial.vehicleResourceId || vehicle?.vehicleResourceId,
    memberNumber: partial.memberNumber || calc?.memberNumber || `ORG-${vehicleId}`,
    vehicleNumber: vehicle?.vehicleNumber || partial.vehicleNumber || calc?.vehicleNumber || '',
    tqmsVehicleType: vehicle?.tqmsVehicleType || partial.tqmsVehicleType || calc?.tqmsVehicleType || '',
    ownerName: sawariDhaniName || partial.ownerName || '',
    sanchalakName,
    sawariDhaniName,
    ownerCount,
    phone: vehicle?.phone || partial.phone || calc?.phone || '',
    email: vehicle?.email || partial.email || calc?.email || '',
    address: vehicle?.address || partial.address || calc?.address || '',
    registrationDate,
    vehicleType: partial.vehicleType || calc?.vehicleType || '',
    branchName: vehicle?.branch || partial.branchName || calc?.branchName || '',
    branchCode: partial.branchCode || calc?.branchCode || '',
    fiscalYear: partial.fiscalYear || calc?.fiscalYear || '',
    fiscalYearName: partial.fiscalYearName || calc?.fiscalYearName || '',
    billingDate: partial.billingDate || calc?.billingDate || '',
    periodStart: partial.periodStart || calc?.periodStart || '',
    expiryDate: partial.expiryDate || calc?.expiryDate || '',
    billNumber: partial.billNumber || calc?.billNumber || '',
    billIssuer: partial.billIssuer || calc?.billIssuer || '',
    paidAt: partial.paidAt || calc?.paidAt || '',
    totalAmount: partial.totalAmount ?? calc?.totalAmount ?? 0,
    isActive: partial.isActive ?? calc?.isActive ?? false,
    isNew: partial.isNew ?? calc?.isNew ?? false,
    isDisplaced: calc?.isDisplaced ?? vehicle?.isDisplaced ?? partial.isDisplaced ?? false,
    isBlacklisted: calc?.isBlacklisted ?? partial.isBlacklisted ?? false,
    billingStatus: (
      partial.billingStatus && partial.billingStatus !== 'DISPLACED' && partial.billingStatus !== 'BLACKLISTED'
        ? partial.billingStatus
        : calc?.billingStatus ?? partial.billingStatus ?? 'ACTIVE'
    ),
    status: calc?.isBlacklisted
      ? 'BLACKLISTED'
      : (calc?.isDisplaced || vehicle?.isDisplaced)
        ? 'DISPLACED'
        : partial.status ?? calc?.status ?? 'INACTIVE',
  };
}

/**
 * Merges /api/v1/members/* counts and list payloads with locally enriched billing & TQMS vehicle data.
 */
export function resolveMembersWithDirectory({
  tab,
  calculatedRecords,
  calculatedCounts,
  vehicleDetailsById,
  summary,
  category,
}: {
  tab: MemberTab;
  calculatedRecords: readonly MemberListRecord[];
  calculatedCounts: MemberCounts;
  vehicleDetailsById: ReadonlyMap<string, MemberVehicleDetails>;
  summary?: MemberDirectorySummary;
  category?: MemberDirectoryCategoryResult;
}): { counts: MemberCounts; records: MemberListRecord[] } {
  const counts: MemberCounts = {
    total: summary?.counts.total ?? calculatedCounts.total,
    active: summary?.counts.active ?? calculatedCounts.active,
    new: summary?.counts.new ?? calculatedCounts.new,
    inactive: summary?.counts.inactive ?? calculatedCounts.inactive,
    displaced: summary?.counts.displaced ?? calculatedCounts.displaced,
    blacklisted: calculatedCounts.blacklisted,
    nonMemberBlacklisted: calculatedCounts.nonMemberBlacklisted,
  };

  if (tab !== 'blacklisted' && category && category.count !== null) {
    const countKey = tab === 'all' ? 'total' : tab;
    counts[countKey] = category.count;
  }

  if (tab === 'blacklisted') {
    return { counts, records: filterCalculatedByTab(calculatedRecords, 'blacklisted') };
  }

  const activeRows = category?.records ?? (tab === 'all' ? summary?.records ?? null : null);
  if (activeRows !== null) {
    const lookups = buildLookupMaps(calculatedRecords, vehicleDetailsById);
    const records = activeRows.map((row, index) => enrichBackendRecord(row, index, lookups));
    return {
      counts,
      records: tab === 'active' || tab === 'inactive' ? filterCalculatedByTab(records, tab) : records,
    };
  }

  const activeIdentifiers = category?.vehicleIdentifiers ?? (tab === 'all' ? summary?.vehicleIdentifiers ?? null : null);
  if (activeIdentifiers !== null) {
    const allowedIds = new Set(activeIdentifiers.map((id) => id.trim().toLocaleLowerCase()).filter(Boolean));
    const allowedNumbers = new Set(activeIdentifiers.map((id) => normalizeVehicleNumber(id)).filter(Boolean));
    const records = calculatedRecords.filter((record) => (
        allowedIds.has(record.vehicleId.trim().toLocaleLowerCase())
        || allowedIds.has(record.memberNumber.trim().toLocaleLowerCase())
        || allowedNumbers.has(normalizeVehicleNumber(record.vehicleNumber))
      ));
    return { counts, records: tab === 'active' || tab === 'inactive' ? filterCalculatedByTab(records, tab) : records };
  }

  return {
    counts,
    records: filterCalculatedByTab(calculatedRecords, tab),
  };
}
