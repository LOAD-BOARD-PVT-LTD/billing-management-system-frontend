import {
  updateVehicleResource,
  type VehicleResourceDocument,
} from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import { cleanVehicleInnerContent } from '@/features/reconciliation/utils/reconciliation-helpers';
import { recordVehicleHistory } from '@/features/vehicle/history/api/vehicle-history.api';
import type {
  VehicleHistoryChangedField,
  VehicleHistoryChangeType,
} from '@/features/vehicle/history/types/vehicle-history.types';
import { canonicalizeVehicleNumber } from './vehicle-identity-matcher';

export type LinkPhysicalVehicleInput = {
  tqmsVehicle: BillingVehicle;
  existingResource: VehicleResourceDocument;
  performedBy: string;
  reason?: string;
  timestamp?: string;
};

export type LinkPhysicalVehicleResult = {
  resourceId: string;
  previousVehicleId: string;
  newVehicleId: string;
  previousVehicleNumber: string;
  newVehicleNumber: string;
  changeType: VehicleHistoryChangeType;
  isBlacklisted: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toDbIdValue(id: string): string | number {
  const trimmed = id.trim();
  return /^\d+$/u.test(trimmed) ? Number(trimmed) : trimmed;
}

function collectTags(metadataList: Array<Record<string, unknown> | null>, fallbackTags: unknown): string[] {
  const tags = new Set<string>();
  const addFrom = (raw: unknown) => {
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        tags.add(item.trim());
      }
    }
  };
  for (const meta of metadataList) {
    addFrom(meta?.tags);
  }
  addFrom(fallbackTags);
  return [...tags];
}

function detectBlacklistedFlag(
  existingResource: VehicleResourceDocument,
  tags: readonly string[],
): boolean {
  const innerMeta = asRecord(existingResource.innerContent.metadata);
  const extMeta = asRecord(existingResource.externalContent.metadata);
  const rootMeta = asRecord(existingResource.resource.metadata);

  return (
    existingResource.innerContent.isBlacklisted === true
    || innerMeta?.isBlacklisted === true
    || extMeta?.isBlacklisted === true
    || rootMeta?.isBlacklisted === true
    || tags.some((tag) => tag.toLocaleLowerCase() === 'blacklisted')
  );
}

/**
 * Links a recreated or renamed TQMS vehicle to an existing VehicleResource while
 * preserving blacklist/status metadata and recording VehicleHistoryResource.
 * Never creates, modifies, or deletes historical BillResource documents.
 */
export async function linkPhysicalVehicleIdentity(
  input: LinkPhysicalVehicleInput,
): Promise<LinkPhysicalVehicleResult> {
  const { tqmsVehicle, existingResource, performedBy } = input;
  const timestamp = input.timestamp ?? new Date().toISOString();
  const actor = performedBy.trim() || 'System';

  const existingInner = cleanVehicleInnerContent(existingResource.innerContent);
  const existingExternal = { ...existingResource.externalContent };

  const previousVehicleId = String(existingInner.VehicleId ?? existingResource.id ?? '').trim();
  const newVehicleId = (tqmsVehicle.tqmsVehicleId || previousVehicleId).trim();
  const previousVehicleNumber = String(
    existingInner.VehicleNumber ?? existingInner.NormalizedVehicleNumber ?? '',
  ).trim();
  const newVehicleNumber = (tqmsVehicle.vehicleNumber || previousVehicleNumber).trim();

  const innerMeta = asRecord(existingInner.metadata);
  const extMeta = asRecord(existingExternal.metadata);
  const rootMeta = asRecord(existingResource.resource.metadata);
  const preservedTags = collectTags([innerMeta, extMeta, rootMeta], existingInner.tags);
  const isBlacklisted = detectBlacklistedFlag(existingResource, preservedTags);

  if (isBlacklisted && !preservedTags.some((tag) => tag.toLocaleLowerCase() === 'blacklisted')) {
    preservedTags.push('blacklisted');
  }

  const nextInnerMetadata: Record<string, unknown> = {
    ...(innerMeta ?? {}),
    ...(preservedTags.length > 0 ? { tags: preservedTags } : {}),
    ...(isBlacklisted ? { isBlacklisted: true } : {}),
  };

  const tqmsContent = cleanVehicleInnerContent(tqmsVehicle.resourceContent ?? {});
  const nextInnerContent: Record<string, unknown> = {
    ...existingInner,
    ...(tqmsContent.VehicleType || tqmsVehicle.vehicleType
      ? { VehicleType: tqmsContent.VehicleType ?? tqmsVehicle.vehicleType }
      : {}),
    ...(Array.isArray(tqmsContent.Owners) && tqmsContent.Owners.length > 0
      ? { Owners: tqmsContent.Owners }
      : {}),
    ...(tqmsContent.sanghBranch || tqmsVehicle.branch
      ? { sanghBranch: tqmsContent.sanghBranch ?? tqmsVehicle.branch }
      : {}),
    ...(tqmsContent.Registration ? { Registration: tqmsContent.Registration } : {}),
    VehicleId: newVehicleId,
    VehicleNumber: newVehicleNumber,
    NormalizedVehicleNumber: newVehicleNumber,
    ...(Object.keys(nextInnerMetadata).length > 0 ? { metadata: nextInnerMetadata } : {}),
    ...(isBlacklisted ? { isBlacklisted: true } : {}),
  };

  const changedFields: VehicleHistoryChangedField[] = [];
  if (previousVehicleId !== newVehicleId) {
    changedFields.push({
      field: 'tqmsVehicleId',
      before: previousVehicleId,
      after: newVehicleId,
    });
  }
  if (previousVehicleNumber !== newVehicleNumber) {
    changedFields.push({
      field: 'vehicleNumber',
      before: previousVehicleNumber,
      after: newVehicleNumber,
    });
  }

  const auditReason = input.reason?.trim() || 'उही भौतिक सवारी लिंक गरियो';
  const existingAudit = Array.isArray(existingExternal.reconciliationAudit)
    ? existingExternal.reconciliationAudit
    : [];

  const nextExternalContent: Record<string, unknown> = {
    ...existingExternal,
    ...(isBlacklisted
      ? {
          metadata: {
            ...(extMeta ?? {}),
            isBlacklisted: true,
            tags: preservedTags,
          },
        }
      : {}),
    reconciliationAudit: [
      ...existingAudit,
      {
        action: 'IDENTITY_LINK',
        timestamp,
        performedBy: actor,
        reason: auditReason,
        changedFields: changedFields.map((diff) => ({
          field: diff.field,
          label: diff.field,
          oldValue: String(diff.before ?? ''),
          newValue: String(diff.after ?? ''),
        })),
      },
    ],
  };

  await updateVehicleResource(existingResource, nextInnerContent, nextExternalContent);

  const existingUid = [existingInner.vehicleUid, existingExternal.vehicleUid].find(
    (value): value is string => typeof value === 'string' && Boolean(value.trim()),
  );
  const vehicleUid = existingUid?.trim() || `VUID-${previousVehicleId || existingResource.id}`;

  const changeType: VehicleHistoryChangeType = previousVehicleId !== newVehicleId
    ? 'IDENTITY_CHANGE'
    : canonicalizeVehicleNumber(previousVehicleNumber) !== canonicalizeVehicleNumber(newVehicleNumber)
      ? 'VEHICLE_NUMBER_CHANGE'
      : 'UPDATE';

  await recordVehicleHistory({
    vehicleUid,
    previousDbId: toDbIdValue(existingResource.id),
    newDbId: toDbIdValue(existingResource.id),
    previousVehicleId,
    newVehicleId,
    previousVehicleNumber,
    newVehicleNumber,
    changeType,
    reason: `[IDENTITY_LINK] ${auditReason}`,
    changedBy: actor,
    timestamp,
    changedFields,
    snapshot: cleanVehicleInnerContent(nextInnerContent),
  });

  return {
    resourceId: existingResource.id,
    previousVehicleId,
    newVehicleId,
    previousVehicleNumber,
    newVehicleNumber,
    changeType,
    isBlacklisted,
  };
}
