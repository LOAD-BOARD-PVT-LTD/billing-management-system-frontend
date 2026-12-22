import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { logger } from '@/lib/observability/logger';
import { fetchAllResourceRows } from '@/lib/api/stream-resource';
import {
  readVehicleAttachments,
  updateVehicleAttachments,
  updateVehicleDisplacement,
} from '@/features/billing/api/vehicle-resource.api';
import type { MemberResourceInput, MemberResourceRecord } from '@/features/members/model/member';
import { parseStoredFileReferences, type StoredFileReference } from '@/shared/files';

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  if (typeof value === 'string') {
    try {
      return asRecord(JSON.parse(value) as unknown);
    } catch {
      throw new Error('MemberResource contains invalid JSON.');
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function unwrapRows(value: unknown): unknown[] {
  if (typeof value === 'string') {
    try {
      return unwrapRows(JSON.parse(value) as unknown);
    } catch {
      throw new Error('Could not read MemberResource list: invalid JSON.');
    }
  }
  if (Array.isArray(value)) return value.flatMap(unwrapRows);
  const record = asRecord(value);
  if (!record) throw new Error('Could not read MemberResource list.');
  if (record.resource_name === 'MemberResource' || record.resourceName === 'MemberResource') return [record];
  for (const key of ['data', 'items', 'results', 'resources', 'records', 'result']) {
    if (record[key] !== undefined) return unwrapRows(record[key]);
  }
  if (record.inner_content || record.innerContent) return [record];
  return [];
}

export function parseMemberResource(value: unknown): MemberResourceRecord {
  const resource = asRecord(value);
  const innerContent = asRecord(resource?.inner_content ?? resource?.innerContent);
  const resourceName = text(resource?.resource_name ?? resource?.resourceName);
  if (resourceName && resourceName !== 'MemberResource') {
    throw new Error(`Expected MemberResource, received ${resourceName}.`);
  }
  const id = text(resource?.id ?? resource?.ID);
  const vehicleId = text(innerContent?.vehicleId ?? innerContent?.VehicleId);
  const vehicleNumber = text(innerContent?.vehicleNumber ?? innerContent?.VehicleNumber);
  const statusText = text(innerContent?.status ?? innerContent?.Status).toUpperCase();
  const statusBeforeDisplaced = text(innerContent?.statusBeforeDisplaced).toUpperCase();
  const attachments = parseStoredFileReferences(innerContent?.attachments);
  const tags = Array.isArray(innerContent?.tags) ? innerContent.tags.map(text) : [];
  const isDisplaced = innerContent?.isDisplaced === true
    || statusText === 'DISPLACED'
    || tags.some((tag) => tag.toLowerCase() === 'displaced');
  const isBlacklisted = innerContent?.isBlacklisted === true
    || statusText === 'BLACKLISTED'
    || (isDisplaced && statusBeforeDisplaced === 'BLACKLISTED')
    || tags.some((tag) => tag.toLowerCase() === 'blacklisted');
  if (!resource || !innerContent || !id || !vehicleId) {
    throw new Error('MemberResource record is missing its ID or vehicle ID.');
  }
  return {
    id,
    vehicleId,
    vehicleNumber,
    status: text(innerContent.status ?? innerContent.Status),
    isDisplaced,
    isBlacklisted,
    reason: text(innerContent.reason),
    taggedAt: text(innerContent.taggedAt ?? innerContent.tagged_at),
    performedBy: text(innerContent.performedBy ?? innerContent.performed_by) || null,
    createdForDisplacement: innerContent.createdForDisplacement === true,
    statusBeforeDisplaced: text(innerContent.statusBeforeDisplaced),
    ...(attachments.length > 0 ? { attachments } : {}),
    resource,
    innerContent,
  };
}

function isMissingResources(error: unknown): boolean {
  return error instanceof Error
    && /Request failed \(404\).*(?:No resources found for resource name|No resources found for search query)/iu.test(error.message);
}

function parseMemberResourcesSafely(rows: readonly unknown[]): MemberResourceRecord[] {
  const parsed: MemberResourceRecord[] = [];
  let skippedCount = 0;
  let sampleError = '';
  for (const row of rows) {
    try {
      parsed.push(parseMemberResource(row));
    } catch (error) {
      skippedCount += 1;
      if (!sampleError && error instanceof Error) {
        sampleError = error.message;
      }
    }
  }
  if (skippedCount > 0) {
    logger.warn('Skipped incomplete MemberResource rows missing vehicleId or id', {
      skippedCount,
      totalCount: rows.length,
      sampleError,
    });
  }
  return parsed;
}

export async function fetchMemberResources(signal?: AbortSignal): Promise<MemberResourceRecord[]> {
  const payload = await fetchAllResourceRows(endpoints.resources.member, { signal });
  return parseMemberResourcesSafely(unwrapRows(payload));
}

export async function searchMemberResources(field: string, value: string, limit = 50): Promise<MemberResourceRecord[]> {
  let payload: unknown;
  try {
    payload = await apiClient.get<unknown>(endpoints.resources.member.search(field, value, limit));
  } catch (error) {
    if (isMissingResources(error)) return [];
    throw error;
  }
  return parseMemberResourcesSafely(unwrapRows(payload));
}

export async function tagMemberDisplaced(input: MemberResourceInput): Promise<void> {
  const vehicleId = input.vehicleId.trim();
  if (!vehicleId) throw new Error('A TQMS vehicle ID is required to tag a vehicle as displaced.');
  const reason = input.reason?.trim() ?? '';
  if (!reason) throw new Error('A reason is required to tag a vehicle as displaced.');
  await updateVehicleDisplacement(vehicleId, input.vehicleNumber, {
    isDisplaced: true,
    reason,
    taggedAt: input.taggedAt,
    performedBy: input.performedBy,
  }, input.vehicleResourceId);
}

export async function removeMemberDisplaced(
  record: Pick<MemberResourceInput, 'vehicleId' | 'vehicleNumber' | 'vehicleResourceId'>,
): Promise<void> {
  const vehicleId = record.vehicleId.trim();
  if (!vehicleId) throw new Error('A TQMS vehicle ID is required to remove the displaced tag.');
  await updateVehicleDisplacement(
    vehicleId,
    record.vehicleNumber,
    { isDisplaced: false },
    record.vehicleResourceId,
  );
}

export async function readMemberAttachments(
  vehicleId: string,
  vehicleNumber: string,
  vehicleResourceId?: string,
): Promise<StoredFileReference[]> {
  const normalizedVehicleId = vehicleId.trim();
  if (!normalizedVehicleId && !vehicleNumber.trim()) {
    throw new Error('A TQMS vehicle ID or vehicle number is required to read member attachments.');
  }
  return readVehicleAttachments(normalizedVehicleId, vehicleNumber, vehicleResourceId);
}

export async function updateMemberAttachments(
  vehicleId: string,
  vehicleNumber: string,
  attachments: readonly StoredFileReference[],
  vehicleResourceId?: string,
): Promise<void> {
  const normalizedVehicleId = vehicleId.trim();
  if (!normalizedVehicleId && !vehicleNumber.trim()) {
    throw new Error('A TQMS vehicle ID or vehicle number is required to update member attachments.');
  }
  await updateVehicleAttachments(normalizedVehicleId, vehicleNumber, attachments, vehicleResourceId);
}
