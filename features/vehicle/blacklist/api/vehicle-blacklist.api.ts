import type { BillingVehicle } from '@/features/billing/model/types';
import {
  extractEditableVehicleTags,
  readVehicleResource,
} from '@/features/billing/api/vehicle-resource.api';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isNotFoundError } from '@/lib/api/errors';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import type { VehicleBlacklistRecord, VehicleStatusMetadata } from '@/features/vehicle/blacklist';
import {
  parseVehicleBlacklistHistory,
  type BlacklistHistorySummary,
} from '@/features/vehicle/blacklist/utils/blacklist-history';
import { dedupeVehicleBlacklistRecords } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';

type JsonRecord = Record<string, unknown>;

const BLACKLIST_PAGE_SIZE = 50;
const MAX_BLACKLIST_PAGES = 50;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function readOptionalNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function readTextField(record: JsonRecord, keys: readonly string[]): string {
  for (const key of keys) {
    const text = asText(record[key]);
    if (text) return text;
  }
  return '';
}

function readStringTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((tag) => (typeof tag === 'string' ? tag.trim() : '')).filter(Boolean))];
}

function normalizeBlacklistSource(
  rawSource: unknown,
  memberNumber: string,
): 'billing-member' | 'tqms' {
  const normalized = asText(rawSource).toLowerCase();
  if (normalized === 'billing-member' || normalized === 'billing' || normalized === 'member') {
    return 'billing-member';
  }
  if (normalized === 'tqms' || normalized === 'non-member') {
    return 'tqms';
  }
  return memberNumber ? 'billing-member' : 'tqms';
}

function extractPatchedVersion(payload: unknown): number | null {
  const root = asRecord(payload);
  if (!root) return null;
  const data = asRecord(root.data ?? root.Data) ?? root;
  return readOptionalNumber(data.version);
}

export function mapMemberBlacklistRowToRecord(value: unknown): VehicleBlacklistRecord | null {
  const row = asRecord(value);
  if (!row) return null;

  const metadata = asRecord(row.metadata);
  const opMetadata = asRecord(row.operationalMetadata ?? row.operational_metadata);
  const vehicleId = readTextField(row, ['vehicleId', 'vehicle_id']);
  const vehicleNumber = readTextField(row, ['vehicleNumber', 'vehicle_number']);
  if (!vehicleId && !vehicleNumber) {
    return null;
  }

  const vehicleResourceId = readTextField(row, [
    'vehicleResourceId',
    'vehicle_resource_id',
    'cacheId',
    'cache_id',
    'id',
  ]);
  const id = vehicleResourceId || vehicleId;
  const memberNumber = readTextField(row, ['memberNumber', 'member_number']);
  const billNumber = readTextField(row, ['billNumber', 'bill_number']);
  const statusText = asText(row.status).toUpperCase();
  const rawTags = readStringTags(
    row.currentTags ?? row.current_tags ?? row.tags ?? metadata?.tags ?? opMetadata?.tags,
  );
  const lowerTags = new Set(rawTags.map((tag) => tag.toLocaleLowerCase()));
  const isBlacklisted = (
    row.isBlacklisted === true
    || row.is_blacklisted === true
    || statusText === 'BLACKLISTED'
    || metadata?.isBlacklisted === true
    || opMetadata?.isBlacklisted === true
    || lowerTags.has('blacklisted')
    || lowerTags.has('कालोसूची')
  );

  const blacklistSource = normalizeBlacklistSource(
    row.blacklistSource ?? row.blacklist_source ?? metadata?.blacklistSource ?? opMetadata?.blacklistSource,
    memberNumber,
  );

  const blacklistedBy = asText(
    row.blacklistedBy
    ?? row.blacklisted_by
    ?? opMetadata?.blacklistedBy
    ?? metadata?.blacklistedBy
    ?? row.performedBy
    ?? row.performed_by
    ?? opMetadata?.performedBy
    ?? metadata?.performedBy
    ?? row.updatedBy
    ?? row.updated_by
    ?? opMetadata?.updatedBy
    ?? metadata?.updatedBy
    ?? row.createdBy
    ?? row.created_by
    ?? row.billIssuer
    ?? row.userName
    ?? row.user_name,
  ) || null;

  const tags = rawTags;

  const expectedVersion = readOptionalNumber(row.version ?? metadata?.version);

  return {
    id,
    ...(vehicleResourceId ? { vehicleResourceId } : {}),
    memberNumber,
    billNumber,
    vehicleId: vehicleId || id,
    vehicleNumber,
    vehicleType: readTextField(row, ['vehicleType', 'vehicle_type', 'tqmsVehicleType', 'tqms_vehicle_type']),
    ownerName: readTextField(row, ['ownerName', 'sawariDhaniName', 'owner_name', 'sanchalakName', 'operatorName']),
    phone: asText(row.phone),
    branch: readTextField(row, ['branchName', 'branch_name', 'branch', 'sanghBranch', 'sangh_branch']),
    blacklistedBy,
    performedBy: blacklistedBy,
    isBlacklisted,
    blacklistedReason: asText(
      row.blacklistedReason
      ?? row.blacklisted_reason
      ?? opMetadata?.blacklistedReason
      ?? metadata?.blacklistedReason
      ?? row.reason
      ?? opMetadata?.reason
      ?? metadata?.reason,
    ) || null,
    blacklistedAt: asText(
      row.blacklistedAt
      ?? row.blacklisted_at
      ?? opMetadata?.blacklistedAt
      ?? metadata?.blacklistedAt
      ?? row.taggedAt
      ?? row.tagged_at
      ?? opMetadata?.taggedAt
      ?? metadata?.taggedAt
      ?? row.updatedAt
      ?? row.updated_at
      ?? opMetadata?.updatedAt
      ?? metadata?.updatedAt
      ?? row.createdAt
      ?? row.created_at,
    ) || null,
    blacklistRemovalReason: asText(
      row.blacklistRemovalReason
      ?? row.blacklist_removal_reason
      ?? opMetadata?.blacklistRemovalReason
      ?? metadata?.blacklistRemovalReason,
    ) || null,
    blacklistSource,
    tags,
    ...(expectedVersion !== null ? { expectedVersion } : {}),
  };
}

function unwrapMemberListPage(payload: unknown): {
  rows: unknown[];
  total: number | null;
  totalPages: number | null;
} {
  if (Array.isArray(payload)) {
    return { rows: payload, total: payload.length, totalPages: 1 };
  }
  const root = asRecord(payload);
  if (!root) {
    return { rows: [], total: 0, totalPages: 1 };
  }
  const data = asRecord(root.data ?? root.Data) ?? root;
  const rows = Array.isArray(data.rows)
    ? data.rows
    : Array.isArray(data.items)
      ? data.items
      : Array.isArray(root.rows)
        ? root.rows
        : Array.isArray(root.items)
          ? root.items
          : [];
  const totalRaw = Number(data.total ?? root.total);
  const totalPagesRaw = Number(data.totalPages ?? data.total_pages ?? root.totalPages ?? root.total_pages);
  return {
    rows,
    total: Number.isFinite(totalRaw) && totalRaw >= 0 ? totalRaw : null,
    totalPages: Number.isFinite(totalPagesRaw) && totalPagesRaw > 0 ? totalPagesRaw : null,
  };
}

async function fetchBlacklistedMembers(
  fiscalYear?: string,
  signal?: AbortSignal,
): Promise<VehicleBlacklistRecord[]> {
  const collected: VehicleBlacklistRecord[] = [];
  const normalizedFiscalYear = fiscalYear?.trim();
  for (let page = 1; page <= MAX_BLACKLIST_PAGES; page += 1) {
    const payload = await apiClient.get<unknown>(
      endpoints.members.list({
        tab: 'all_blacklisted',
        ...(normalizedFiscalYear ? { fiscalYear: normalizedFiscalYear } : {}),
        page,
        pageSize: BLACKLIST_PAGE_SIZE,
      }),
      { signal },
    );
    const { rows, total, totalPages } = unwrapMemberListPage(payload);
    for (const row of rows) {
      const mapped = mapMemberBlacklistRowToRecord(row);
      if (mapped) collected.push(mapped);
    }
    if (rows.length === 0) break;
    if (totalPages !== null) {
      if (page >= totalPages) break;
      continue;
    }
    if (total !== null) {
      if (collected.length >= total) break;
      continue;
    }
    if (rows.length < BLACKLIST_PAGE_SIZE) break;
  }
  return collected;
}

export async function fetchVehicleBlacklist(
  signal?: AbortSignal,
  branchName = '',
  fiscalYear?: string,
): Promise<VehicleBlacklistRecord[]> {
  const resolvedFiscalYear = fiscalYear?.trim() || undefined;
  const resolvedBranch = branchName.trim();
  const records = await fetchBlacklistedMembers(resolvedFiscalYear, signal);
  if (records.length === 0) return [];
  return dedupeVehicleBlacklistRecords(records
    .filter((record) => record.isBlacklisted)
    .filter((record) => !resolvedBranch || !record.branch || matchesTqmsSanghBranch(record.branch, resolvedBranch)))
    .sort((left, right) => (right.blacklistedAt ?? '').localeCompare(left.blacklistedAt ?? ''));
}

export async function fetchVehicleBlacklistHistory(
  record: VehicleBlacklistRecord,
  signal?: AbortSignal,
): Promise<BlacklistHistorySummary> {
  const candidates = Array.from(
    new Set([record.vehicleId.trim(), record.vehicleNumber.trim()].filter(Boolean)),
  );
  for (const identifier of candidates) {
    try {
      const payload = await apiClient.get<unknown>(
        endpoints.vehicles.historyByIdentifier(identifier),
        { signal },
      );
      return parseVehicleBlacklistHistory(payload, record);
    } catch (error) {
      if (isNotFoundError(error)) {
        continue;
      }
      throw error;
    }
  }
  return parseVehicleBlacklistHistory(null, record);
}

async function resolveBlacklistTarget(input: {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  expectedVersion?: number | null;
}): Promise<{ resourceId: string; expectedVersion: number | null }> {
  const directResourceId = input.vehicleResourceId?.trim() ?? '';
  if (directResourceId) {
    return {
      resourceId: directResourceId,
      expectedVersion: input.expectedVersion ?? null,
    };
  }
  const resource = await readVehicleResource(
    input.vehicleId,
    input.vehicleNumber,
    undefined,
  );
  const resourceVersion = readOptionalNumber(resource.resource.version ?? resource.innerContent.version);
  return {
    resourceId: resource.id,
    expectedVersion: input.expectedVersion ?? resourceVersion,
  };
}

async function patchVehicleTagsIfNeeded(
  resourceId: string,
  tags: readonly string[],
  expectedVersion: number | null,
): Promise<void> {
  const editable = extractEditableVehicleTags(tags);
  await apiClient.patch<unknown>(endpoints.vehicles.patchTags(resourceId), {
    managementTag: editable.managementTags[0] ?? '',
    customTags: editable.customTags,
    ...(expectedVersion !== null ? { expectedVersion } : {}),
  });
}

function normalizedEditableTagKey(tags: readonly string[]): string {
  const editable = extractEditableVehicleTags(tags);
  return JSON.stringify({
    m: editable.managementTags,
    c: editable.customTags.map((tag) => tag.toLocaleLowerCase()).sort(),
  });
}

async function patchBlacklist(input: {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  isBlacklisted: boolean;
  reason?: string;
  expectedVersion?: number | null;
}): Promise<{ resourceId: string; version: number | null }> {
  const { resourceId, expectedVersion } = await resolveBlacklistTarget(input);
  const trimmedReason = input.reason?.trim() ?? '';
  const body: Record<string, unknown> = {
    isBlacklisted: input.isBlacklisted,
    ...(trimmedReason ? { reason: trimmedReason } : {}),
    ...(expectedVersion !== null ? { expectedVersion } : {}),
  };
  const response = await apiClient.patch<unknown>(
    endpoints.vehicles.patchBlacklist(resourceId),
    body,
  );
  return {
    resourceId,
    version: extractPatchedVersion(response),
  };
}

async function addVehicleToBlacklist(input: {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  blacklistedReason: string;
  tags: string[];
  at: string;
  performedBy: string | null;
  blacklistSource: 'billing-member' | 'tqms';
  expectedVersion?: number | null;
}): Promise<void> {
  const vehicleId = input.vehicleId.trim();
  if (!vehicleId) throw new Error('The selected vehicle is missing its TQMS VehicleId.');
  const reason = input.blacklistedReason.trim();
  if (!reason) {
    throw new Error('A blacklisting reason is required.');
  }
  const { resourceId, version } = await patchBlacklist({
    vehicleId,
    vehicleNumber: input.vehicleNumber,
    vehicleResourceId: input.vehicleResourceId,
    isBlacklisted: true,
    reason,
    expectedVersion: input.expectedVersion,
  });
  const editable = extractEditableVehicleTags(input.tags);
  if (editable.allTags.length > 0) {
    await patchVehicleTagsIfNeeded(resourceId, editable.allTags, version);
  }
}

export async function createVehicleBlacklist(input: {
  vehicle: BillingVehicle;
  blacklistedReason: string;
  tags: string[];
  at: string;
  performedBy: string | null;
}): Promise<void> {
  await addVehicleToBlacklist({
    vehicleId: input.vehicle.tqmsVehicleId,
    vehicleNumber: input.vehicle.vehicleNumber,
    vehicleResourceId: input.vehicle.vehicleResourceId || input.vehicle.cacheId,
    blacklistedReason: input.blacklistedReason,
    tags: input.tags,
    at: input.at,
    performedBy: input.performedBy,
    blacklistSource: 'tqms',
    expectedVersion: input.vehicle.vehicleResourceVersion ?? null,
  });
}

export async function createMemberVehicleBlacklist(input: {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  blacklistedReason: string;
  at: string;
  performedBy: string | null;
  expectedVersion?: number | null;
}): Promise<void> {
  await addVehicleToBlacklist({
    ...input,
    tags: [],
    blacklistSource: 'billing-member',
  });
}

export async function updateVehicleBlacklist(input: {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  metadata: VehicleStatusMetadata;
  performedBy: string | null;
  existingTags?: readonly string[];
  wasBlacklisted?: boolean;
  expectedVersion?: number | null;
}): Promise<void> {
  if (!input.vehicleId.trim()) throw new Error('A TQMS VehicleId is required to update vehicle metadata.');
  const { metadata } = input;
  let reason = '';
  if (metadata.isBlacklisted) {
    reason = metadata.blacklistedReason?.trim() ?? '';
    if (!reason) {
      throw new Error('A blacklisting reason is required.');
    }
  } else if (input.wasBlacklisted !== false) {
    const removalReason = metadata.blacklistRemovalReason?.trim() ?? '';
    if (!removalReason) {
      throw new Error('A reason for removing the vehicle from the blacklist is required.');
    }
    reason = removalReason;
  }
  const { resourceId, version } = await patchBlacklist({
    vehicleId: input.vehicleId,
    vehicleNumber: input.vehicleNumber,
    vehicleResourceId: input.vehicleResourceId,
    isBlacklisted: metadata.isBlacklisted,
    reason,
    expectedVersion: input.expectedVersion ?? metadata.expectedVersion ?? null,
  });
  if (
    input.existingTags !== undefined
    && normalizedEditableTagKey(metadata.tags) !== normalizedEditableTagKey(input.existingTags)
  ) {
    await patchVehicleTagsIfNeeded(resourceId, metadata.tags, version);
  }
}

export async function removeMemberVehicleBlacklist(input: {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  blacklistRemovalReason: string;
  performedBy: string | null;
  expectedVersion?: number | null;
}): Promise<void> {
  if (!input.vehicleId.trim()) throw new Error('A TQMS VehicleId is required to update vehicle metadata.');
  const blacklistRemovalReason = input.blacklistRemovalReason.trim();
  if (!blacklistRemovalReason || blacklistRemovalReason.length > 300) {
    throw new Error('A reason for removing the vehicle from the blacklist is required (1-300 characters).');
  }
  await patchBlacklist({
    vehicleId: input.vehicleId,
    vehicleNumber: input.vehicleNumber,
    vehicleResourceId: input.vehicleResourceId,
    isBlacklisted: false,
    reason: blacklistRemovalReason,
    expectedVersion: input.expectedVersion ?? null,
  });
}
