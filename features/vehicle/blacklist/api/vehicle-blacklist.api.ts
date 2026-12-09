import type { BillingVehicle } from '@/features/billing/model/types';
import {
  readVehicleResource,
  updateVehicleResource,
  type VehicleResourceDocument,
} from '@/features/billing/api/vehicle-resource.api';
import { endpoints } from '@/lib/api/endpoints';
import { searchResourceFast } from '@/lib/api/stream-resource';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import type { VehicleBlacklistRecord, VehicleStatusMetadata } from '@/features/vehicle/blacklist';
import { dedupeVehicleBlacklistRecords } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';

type JsonRecord = Record<string, unknown>;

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

function parseExternalContent(value: unknown): JsonRecord {
  if (value === undefined || value === null) return {};
  if (typeof value === 'string') {
    try {
      const parsed = asRecord(JSON.parse(value));
      if (parsed) return parsed;
    } catch {
      throw new Error('VehicleResource external_content is not valid JSON.');
    }
    throw new Error('VehicleResource external_content is not a JSON object.');
  }
  const record = asRecord(value);
  if (!record) throw new Error('VehicleResource external_content is not an object.');
  return record;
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

function getOwnerDetails(content: JsonRecord): JsonRecord | null {
  const owners = Array.isArray(content.Owners)
    ? content.Owners.map(asRecord).filter((owner): owner is JsonRecord => owner !== null)
    : [];
  return owners.find((owner) => asText(owner.Type).toLowerCase() === 'main owner') ?? owners[0] ?? null;
}

function mapResourceToStatusRecord(value: unknown): VehicleBlacklistRecord {
  const root = asRecord(value);
  const innerContent = asRecord(root?.inner_content ?? root?.innerContent);
  if (!root || !innerContent) throw new Error('VehicleResource metadata search returned a malformed resource.');
  if ((root.resource_name ?? root.resourceName) !== 'VehicleResource') {
    throw new Error('Vehicle status search returned a resource other than VehicleResource.');
  }
  const externalContent = parseExternalContent(root.external_content ?? root.externalContent);
  const metadata = parseMetadata({
    ...innerContent,
    ...asRecord(externalContent.metadata),
    ...asRecord(root.metadata),
    ...asRecord(innerContent.metadata),
    ...(root.status !== undefined ? { status: root.status } : {}),
  });
  const vehicleId = asText(innerContent.VehicleId);
  const resourceId = asText(root.id);
  if (!vehicleId || !resourceId) {
    throw new Error('VehicleResource is missing its resource id or TQMS VehicleId.');
  }
  const owner = getOwnerDetails(innerContent);
  return {
    id: resourceId,
    vehicleId,
    vehicleNumber: asText(innerContent.VehicleNumber ?? innerContent.NormalizedVehicleNumber),
    vehicleType: asText(innerContent.VehicleType),
    ownerName: asText(owner?.Name),
    phone: asText(owner?.Phone),
    branch: asText(owner?.SanghBranch),
    performedBy: metadata.performedBy ?? null,
    ...metadata,
  };
}

function unwrapResourceRows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload.flatMap(unwrapResourceRows);
  const record = asRecord(payload);
  if (!record) return [];
  if (record.resource_name === 'VehicleResource' || record.resourceName === 'VehicleResource') {
    return [record];
  }
  for (const key of ['items', 'Items', 'records', 'Records', 'resources', 'Resources', 'data', 'Data', 'result', 'Result']) {
    const nested = record[key];
    if (Array.isArray(nested)) return nested.flatMap(unwrapResourceRows);
    if (asRecord(nested)) {
      const rows = unwrapResourceRows(nested);
      if (rows.length) return rows;
    }
  }
  if (asRecord(record.inner_content ?? record.innerContent)) return [record];
  return [];
}

async function searchBlacklistedVehicles(signal?: AbortSignal): Promise<VehicleBlacklistRecord[]> {
  const payload = await searchResourceFast(endpoints.resources.vehicle, {
    field: 'status',
    value: 'BLACKLISTED',
    limit: 'all',
    signal,
  });
  return unwrapResourceRows(payload).map(mapResourceToStatusRecord);
}

export async function fetchVehicleBlacklist(signal?: AbortSignal, branchName = ''): Promise<VehicleBlacklistRecord[]> {
  const records = await searchBlacklistedVehicles(signal);
  if (records.length === 0) return [];
  return dedupeVehicleBlacklistRecords(records
    .filter((record) => record.isBlacklisted)
    .filter((record) => matchesTqmsSanghBranch(record.branch, branchName)))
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
