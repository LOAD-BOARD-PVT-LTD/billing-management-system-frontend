import type { BillingVehicle } from '@/features/billing/model/types';
import {
  readVehicleResource,
  updateVehicleResource,
  type VehicleResourceDocument,
} from '@/features/billing/api/vehicle-resource.api';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import type { VehicleBlacklistRecord, VehicleStatusMetadata } from '@/features/vehicle/blacklist';
import { dedupeVehicleBlacklistRecords } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';
import { getNepaliFiscalYear } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

type JsonRecord = Record<string, unknown>;

const BLACKLIST_PAGE_SIZE = 100;
const MAX_BLACKLIST_PAGES = 50;

const EMPTY_METADATA: VehicleStatusMetadata = {
  isBlacklisted: false,
  blacklistedReason: null,
  blacklistedAt: null,
  blacklistSource: 'tqms',
  tags: [],
};

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function parseMetadata(value: unknown): VehicleStatusMetadata {
  if (value === undefined || value === null) return { ...EMPTY_METADATA, tags: [] };
  const metadata = asRecord(value);
  if (!metadata) throw new Error('VehicleResource metadata must be an object.');
  if (metadata.isBlacklisted !== undefined && typeof metadata.isBlacklisted !== 'boolean') {
    throw new Error('VehicleResource metadata.isBlacklisted must be a boolean.');
  }
  const tags = metadata.tags ?? [];
  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')) {
    throw new Error('VehicleResource metadata.tags must be a list of strings.');
  }
  const isStatusBlacklisted = asText(metadata.status).toUpperCase() === 'BLACKLISTED';
  return {
    isBlacklisted: metadata.isBlacklisted === true || isStatusBlacklisted,
    blacklistedReason: asText(metadata.blacklistedReason) || null,
    blacklistedAt: asText(metadata.blacklistedAt) || null,
    blacklistRemovalReason: asText(metadata.blacklistRemovalReason) || null,
    blacklistSource: metadata.blacklistSource === 'billing-member' ? 'billing-member' : 'tqms',
    tags: [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))],
    performedBy: asText(metadata.performedBy) || null,
  };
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

function mapMemberBlacklistRowToRecord(value: unknown): VehicleBlacklistRecord | null {
  const row = asRecord(value);
  if (!row) return null;

  const metadata = asRecord(row.metadata);
  const vehicleId = readTextField(row, ['vehicleId', 'vehicle_id']);
  const vehicleNumber = readTextField(row, ['vehicleNumber', 'vehicle_number']);
  if (!vehicleId && !vehicleNumber) {
    return null;
  }

  const id = readTextField(row, ['vehicleResourceId', 'vehicle_resource_id', 'cacheId', 'cache_id', 'id']) || vehicleId;
  const memberNumber = readTextField(row, ['memberNumber', 'member_number']);
  const statusText = asText(row.status).toUpperCase();
  const isBlacklisted = (
    row.isBlacklisted === true
    || row.is_blacklisted === true
    || statusText === 'BLACKLISTED'
    || metadata?.isBlacklisted === true
  );

  const rawSource = asText(row.blacklistSource ?? row.blacklist_source ?? metadata?.blacklistSource);
  const blacklistSource: 'billing-member' | 'tqms' = rawSource === 'billing-member'
    ? 'billing-member'
    : rawSource === 'tqms'
      ? 'tqms'
      : memberNumber
        ? 'billing-member'
        : 'tqms';

  const tags = readStringTags(
    row.currentTags ?? row.current_tags ?? row.tags ?? metadata?.tags,
  );

  return {
    id,
    vehicleId: vehicleId || id,
    vehicleNumber,
    vehicleType: readTextField(row, ['vehicleType', 'vehicle_type', 'tqmsVehicleType', 'tqms_vehicle_type']),
    ownerName: readTextField(row, ['ownerName', 'sawariDhaniName', 'owner_name', 'sanchalakName', 'operatorName']),
    phone: asText(row.phone),
    branch: readTextField(row, ['branchName', 'branch', 'sanghBranch', 'sangh_branch']),
    performedBy: asText(row.performedBy ?? row.performed_by ?? metadata?.performedBy) || null,
    isBlacklisted,
    blacklistedReason: asText(row.blacklistedReason ?? row.blacklisted_reason ?? metadata?.blacklistedReason) || null,
    blacklistedAt: asText(row.blacklistedAt ?? row.blacklisted_at ?? metadata?.blacklistedAt) || null,
    blacklistRemovalReason: asText(
      row.blacklistRemovalReason ?? row.blacklist_removal_reason ?? metadata?.blacklistRemovalReason,
    ) || null,
    blacklistSource,
    tags,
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
  fiscalYear: string,
  signal?: AbortSignal,
): Promise<VehicleBlacklistRecord[]> {
  const collected: VehicleBlacklistRecord[] = [];
  for (let page = 1; page <= MAX_BLACKLIST_PAGES; page += 1) {
    const payload = await apiClient.get<unknown>(
      endpoints.members.list({
        fiscalYear,
        tab: 'blacklisted',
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
  const resolvedFiscalYear = fiscalYear?.trim() || getNepaliFiscalYear(new Date());
  const records = await fetchBlacklistedMembers(resolvedFiscalYear, signal);
  if (records.length === 0) return [];
  return dedupeVehicleBlacklistRecords(records
    .filter((record) => record.isBlacklisted)
    .filter((record) => !record.branch || matchesTqmsSanghBranch(record.branch, branchName)))
    .sort((left, right) => (right.blacklistedAt ?? '').localeCompare(left.blacklistedAt ?? ''));
}

function updateManagedTags(tags: string[], isBlacklisted: boolean): string[] {
  const customTags = tags.filter((tag) => tag.toLowerCase() !== 'blacklisted');
  return [...new Set([
    ...customTags,
    ...(isBlacklisted ? ['blacklisted'] : []),
  ])];
}

async function saveMetadata(
  resource: VehicleResourceDocument,
  metadataInput: VehicleStatusMetadata,
): Promise<void> {
  const metadata = parseMetadata(metadataInput);
  const innerContent = { ...resource.innerContent };
  const existingMetadata = {
    ...asRecord(resource.externalContent.metadata),
    ...asRecord(resource.resource.metadata),
    ...asRecord(innerContent.metadata),
  };
  const tags = updateManagedTags(metadata.tags, metadata.isBlacklisted);
  const { isBlacklisted, ...metadataFields } = metadata;
  delete existingMetadata.isBlacklisted;
  innerContent.metadata = {
    ...existingMetadata,
    ...metadataFields,
    tags,
  };
  innerContent.isBlacklisted = isBlacklisted;
  if (isBlacklisted) {
    innerContent.status = 'BLACKLISTED';
  } else if (asText(innerContent.status).toUpperCase() === 'BLACKLISTED') {
    delete innerContent.status;
  }
  await updateVehicleResource(resource, innerContent, resource.externalContent);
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
}): Promise<void> {
  const vehicleId = input.vehicleId.trim();
  if (!vehicleId) throw new Error('The selected vehicle is missing its TQMS VehicleId.');
  if (!input.blacklistedReason.trim()) {
    throw new Error('A blacklisting reason is required.');
  }
  const resource = await readVehicleResource(vehicleId, input.vehicleNumber, input.vehicleResourceId);
  const currentMetadata = parseMetadata({
    ...resource.innerContent,
    ...asRecord(resource.externalContent.metadata),
    ...asRecord(resource.resource.metadata),
    ...asRecord(resource.innerContent.metadata),
  });
  if (currentMetadata.isBlacklisted) throw new Error('This vehicle is already blacklisted.');
  await saveMetadata(resource, {
    ...currentMetadata,
    isBlacklisted: true,
    blacklistedReason: input.blacklistedReason.trim(),
    blacklistedAt: input.at,
    tags: [...currentMetadata.tags, ...input.tags],
    performedBy: input.performedBy,
    blacklistSource: input.blacklistSource,
  });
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
  });
}

export async function createMemberVehicleBlacklist(input: {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  blacklistedReason: string;
  at: string;
  performedBy: string | null;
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
}): Promise<void> {
  if (!input.vehicleId.trim()) throw new Error('A TQMS VehicleId is required to update vehicle metadata.');
  const resource = await readVehicleResource(
    input.vehicleId,
    input.vehicleNumber,
    input.vehicleResourceId,
  );
  const existingMetadata = parseMetadata({
    ...resource.innerContent,
    ...asRecord(resource.externalContent.metadata),
    ...asRecord(resource.resource.metadata),
    ...asRecord(resource.innerContent.metadata),
  });
  const metadata = { ...existingMetadata, ...input.metadata, performedBy: input.performedBy };
  if (existingMetadata.isBlacklisted && !metadata.isBlacklisted) {
    const removalReason = metadata.blacklistRemovalReason?.trim();
    if (!removalReason) {
      throw new Error('A reason for removing the vehicle from the blacklist is required.');
    }
    metadata.blacklistRemovalReason = removalReason;
  }
  if (!metadata.isBlacklisted) {
    metadata.blacklistedReason = null;
    metadata.blacklistedAt = null;
  }
  await saveMetadata(resource, metadata);
}

export async function removeMemberVehicleBlacklist(input: {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  blacklistRemovalReason: string;
  performedBy: string | null;
}): Promise<void> {
  if (!input.vehicleId.trim()) throw new Error('A TQMS VehicleId is required to update vehicle metadata.');
  const blacklistRemovalReason = input.blacklistRemovalReason.trim();
  if (!blacklistRemovalReason || blacklistRemovalReason.length > 300) {
    throw new Error('A reason for removing the vehicle from the blacklist is required (1-300 characters).');
  }
  const resource = await readVehicleResource(
    input.vehicleId,
    input.vehicleNumber,
    input.vehicleResourceId,
  );
  const existingMetadata = parseMetadata({
    ...resource.innerContent,
    ...asRecord(resource.externalContent.metadata),
    ...asRecord(resource.resource.metadata),
    ...asRecord(resource.innerContent.metadata),
  });
  await saveMetadata(resource, {
    ...existingMetadata,
    isBlacklisted: false,
    blacklistedReason: null,
    blacklistedAt: null,
    blacklistRemovalReason,
    performedBy: input.performedBy,
  });
}
