import type { BillingVehicle } from '@/features/billing/model/types';
import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import type { VehicleHistoryEntry } from '@/features/vehicle/history/types/vehicle-history.types';

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

export function toAsciiDigits(value: string): string {
  return value.replace(/[०-९]/gu, (digit) => DEVANAGARI_DIGITS[digit] ?? digit);
}

/**
 * Normalizes a vehicle plate across spaces, punctuation, case, Nepali digits,
 * and leading zeros in numeric runs (e.g., "BA-05-KHA-6441" === "BA 5 KHA 6441").
 */
export function canonicalizeVehicleNumber(value: string): string {
  return toAsciiDigits(String(value ?? ''))
    .trim()
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '')
    .replace(/0+(\d)/gu, '$1');
}

export function normalizePhoneNumber(value: string): string {
  const digits = toAsciiDigits(String(value ?? '')).replace(/\D/gu, '');
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

function normalizeText(value: string): string {
  return String(value ?? '').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(asString).filter(Boolean);
}

function collectHistoryAliases(entry: VehicleHistoryEntry): {
  ids: Set<string>;
  canonicalNumbers: Set<string>;
} {
  const raw = asRecord(entry.raw) ?? {};
  const inner = asRecord(raw.inner_content ?? raw.innerContent) ?? {};
  const ids = new Set<string>();
  const canonicalNumbers = new Set<string>();

  for (const idValue of [
    entry.vehicleId,
    asString(raw.currentVehicleId ?? inner.currentVehicleId),
    asString(raw.previousVehicleId ?? inner.previousVehicleId),
    asString(raw.newVehicleId ?? inner.newVehicleId),
    ...asStringList(raw.knownVehicleIds ?? inner.knownVehicleIds),
  ]) {
    const trimmed = idValue.trim().toLocaleLowerCase();
    if (trimmed) ids.add(trimmed);
  }

  for (const numberValue of [
    entry.vehicleNumber,
    entry.previousVehicleNumber,
    asString(raw.currentVehicleNumber ?? inner.currentVehicleNumber),
    asString(raw.newVehicleNumber ?? inner.newVehicleNumber),
    asString(raw.previousVehicleNumber ?? inner.previousVehicleNumber),
    ...asStringList(raw.knownVehicleNumbers ?? inner.knownVehicleNumbers),
    ...asStringList(raw.knownCanonicalVehicleNumbers ?? inner.knownCanonicalVehicleNumbers),
  ]) {
    const canonical = canonicalizeVehicleNumber(numberValue);
    if (canonical) canonicalNumbers.add(canonical);
  }

  return { ids, canonicalNumbers };
}

/**
 * Matches a vehicle against active blacklist records by TQMS VehicleId,
 * canonical vehicle number, or recorded VehicleHistory aliases.
 */
export function matchesBlacklistRecord(
  vehicle: Pick<BillingVehicle, 'tqmsVehicleId' | 'vehicleNumber'>,
  blacklistRecords: readonly VehicleBlacklistRecord[],
  historyRecords: readonly VehicleHistoryEntry[] = [],
): VehicleBlacklistRecord | null {
  const targetId = vehicle.tqmsVehicleId.trim().toLocaleLowerCase();
  const targetCanonicalNumber = canonicalizeVehicleNumber(vehicle.vehicleNumber);

  if (!targetId && !targetCanonicalNumber) {
    return null;
  }

  const activeRecords = blacklistRecords.filter((record) => record.isBlacklisted);
  for (const record of activeRecords) {
    const recordId = record.vehicleId.trim().toLocaleLowerCase();
    if (targetId && recordId && recordId === targetId) {
      return record;
    }
    const recordCanonical = canonicalizeVehicleNumber(record.vehicleNumber);
    if (targetCanonicalNumber && recordCanonical && recordCanonical === targetCanonicalNumber) {
      return record;
    }
  }

  if (historyRecords.length === 0) {
    return null;
  }

  for (const entry of historyRecords) {
    const { ids, canonicalNumbers } = collectHistoryAliases(entry);
    const targetInHistory = Boolean(
      (targetId && ids.has(targetId))
      || (targetCanonicalNumber && canonicalNumbers.has(targetCanonicalNumber)),
    );
    if (!targetInHistory) continue;

    for (const record of activeRecords) {
      const recordId = record.vehicleId.trim().toLocaleLowerCase();
      const recordCanonical = canonicalizeVehicleNumber(record.vehicleNumber);
      if (
        (recordId && ids.has(recordId))
        || (recordCanonical && canonicalNumbers.has(recordCanonical))
      ) {
        return record;
      }
    }
  }

  return null;
}

export function extractTrailingFourDigits(canonicalPlate: string): string {
  const match = canonicalPlate.match(/(\d+)(?!.*\d)/u);
  if (!match) return '';
  const digits = match[1];
  return digits.length >= 4 ? digits.slice(-4) : '';
}

export function levenshteinDistance(left: string, right: string): number {
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;

  let prev = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const curr = [i];
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    prev = curr;
  }
  return prev[right.length];
}

export type SimilarPhysicalVehicleCandidate = {
  key: string;
  source: 'blacklist' | 'billing-resource';
  isBlacklisted: boolean;
  blacklistedReason: string | null;
  vehicleId: string;
  resourceId?: string;
  vehicleNumber: string;
  vehicleType: string;
  ownerName: string;
  phone: string;
  branch: string;
  score: number;
  reasons: string[];
};

export function buildVerifiedDistinctKey(
  tqmsVehicle: Pick<BillingVehicle, 'tqmsVehicleId' | 'vehicleNumber'>,
  candidateKey: string,
): string {
  const idPart = tqmsVehicle.tqmsVehicleId.trim().toLocaleLowerCase();
  const numberPart = canonicalizeVehicleNumber(tqmsVehicle.vehicleNumber);
  return `${idPart}|${numberPart}::${candidateKey}`;
}

type OwnerSignals = {
  ownerIds: Set<string>;
  citizenshipNumbers: Set<string>;
  phones: Set<string>;
  names: Set<string>;
};

function extractOwnerSignals(params: {
  ownerName?: string;
  operatorName?: string;
  phone?: string;
  smsPhone?: string;
  resourceContent?: Record<string, unknown>;
}): OwnerSignals {
  const ownerIds = new Set<string>();
  const citizenshipNumbers = new Set<string>();
  const phones = new Set<string>();
  const names = new Set<string>();

  for (const name of [params.ownerName, params.operatorName]) {
    const normalized = normalizeText(name ?? '');
    if (normalized) names.add(normalized);
  }
  for (const phone of [params.phone, params.smsPhone]) {
    const normalized = normalizePhoneNumber(phone ?? '');
    if (normalized.length >= 7) phones.add(normalized);
  }

  const rawOwners = params.resourceContent?.Owners ?? params.resourceContent?.owners;
  if (Array.isArray(rawOwners)) {
    for (const item of rawOwners) {
      const owner = asRecord(item);
      if (!owner) continue;
      const ownerId = asString(owner.OwnerId ?? owner.ownerId ?? owner.DhaniId ?? owner.dhaniId);
      if (ownerId && ownerId !== '0') ownerIds.add(ownerId.toLocaleLowerCase());
      const citizenship = normalizeText(asString(owner.CitizenshipNumber ?? owner.citizenshipNumber));
      if (citizenship) citizenshipNumbers.add(citizenship);
      const phone = normalizePhoneNumber(asString(owner.Phone ?? owner.phone));
      if (phone.length >= 7) phones.add(phone);
      const name = normalizeText(asString(owner.Name ?? owner.name));
      if (name) names.add(name);
    }
  }

  return { ownerIds, citizenshipNumbers, phones, names };
}

function hasIntersection(left: Set<string>, right: Set<string>): boolean {
  for (const value of left) {
    if (right.has(value)) return true;
  }
  return false;
}

function evaluateCandidateSimilarity(params: {
  tqmsVehicle: BillingVehicle;
  tqmsSignals: OwnerSignals;
  tqmsCanonicalPlate: string;
  tqmsTrailing4: string;
  tqmsVehicleType: string;
  candidate: {
    key: string;
    source: 'blacklist' | 'billing-resource';
    isBlacklisted: boolean;
    blacklistedReason: string | null;
    vehicleId: string;
    resourceId?: string;
    vehicleNumber: string;
    vehicleType: string;
    ownerName: string;
    phone: string;
    branch: string;
    ownerSignals: OwnerSignals;
  };
}): SimilarPhysicalVehicleCandidate | null {
  const {
    tqmsVehicle,
    tqmsSignals,
    tqmsCanonicalPlate,
    tqmsTrailing4,
    tqmsVehicleType,
    candidate,
  } = params;

  const targetId = tqmsVehicle.tqmsVehicleId.trim().toLocaleLowerCase();
  const candidateId = candidate.vehicleId.trim().toLocaleLowerCase();
  const candidateCanonicalPlate = canonicalizeVehicleNumber(candidate.vehicleNumber);

  // Exact matches are already handled by Step 1 deterministic matching.
  if (
    (targetId && candidateId && targetId === candidateId)
    || (tqmsCanonicalPlate && candidateCanonicalPlate && tqmsCanonicalPlate === candidateCanonicalPlate)
  ) {
    return null;
  }

  const reasons: string[] = [];
  let score = 0;
  let hasOwnerSignal = false;
  let hasPlateSimilarity = false;

  if (
    hasIntersection(tqmsSignals.ownerIds, candidate.ownerSignals.ownerIds)
    || hasIntersection(tqmsSignals.citizenshipNumbers, candidate.ownerSignals.citizenshipNumbers)
  ) {
    hasOwnerSignal = true;
    score += 50;
    reasons.push('समान धनी ID / नागरिकता');
  }
  if (hasIntersection(tqmsSignals.phones, candidate.ownerSignals.phones)) {
    hasOwnerSignal = true;
    score += 45;
    reasons.push('समान फोन नम्बर');
  }
  if (hasIntersection(tqmsSignals.names, candidate.ownerSignals.names)) {
    hasOwnerSignal = true;
    score += 30;
    reasons.push('समान धनी नाम');
  }

  const candidateTrailing4 = extractTrailingFourDigits(candidateCanonicalPlate);
  if (tqmsTrailing4 && candidateTrailing4 && tqmsTrailing4 === candidateTrailing4) {
    hasPlateSimilarity = true;
    score += 40;
    reasons.push(`मिल्दो अन्तिम ४ अंक (${tqmsTrailing4})`);
  } else if (
    tqmsCanonicalPlate.length >= 5
    && candidateCanonicalPlate.length >= 5
    && levenshteinDistance(tqmsCanonicalPlate, candidateCanonicalPlate) <= 2
  ) {
    hasPlateSimilarity = true;
    score += 35;
    reasons.push('मिल्दोजुल्दो सवारी नम्बर');
  }

  const candidateType = normalizeText(candidate.vehicleType);
  const sameVehicleType = Boolean(tqmsVehicleType && candidateType && tqmsVehicleType === candidateType);
  if (sameVehicleType) {
    score += 15;
    reasons.push('समान सवारी प्रकार');
  }

  const highConfidence = hasOwnerSignal && hasPlateSimilarity;
  const mediumConfidence = hasOwnerSignal && sameVehicleType && candidate.isBlacklisted;
  if (!highConfidence && !mediumConfidence) {
    return null;
  }

  return {
    key: candidate.key,
    source: candidate.source,
    isBlacklisted: candidate.isBlacklisted,
    blacklistedReason: candidate.blacklistedReason,
    vehicleId: candidate.vehicleId,
    resourceId: candidate.resourceId,
    vehicleNumber: candidate.vehicleNumber,
    vehicleType: candidate.vehicleType,
    ownerName: candidate.ownerName,
    phone: candidate.phone,
    branch: candidate.branch,
    score,
    reasons,
  };
}

function isResourceBlacklisted(resource: VehicleResourceDocument): {
  isBlacklisted: boolean;
  reason: string | null;
} {
  const innerMeta = asRecord(resource.innerContent.metadata);
  const extMeta = asRecord(resource.externalContent.metadata);
  const rootMeta = asRecord(resource.resource.metadata);
  const tags = [
    ...asStringList(innerMeta?.tags),
    ...asStringList(extMeta?.tags),
    ...asStringList(rootMeta?.tags),
    ...asStringList(resource.innerContent.tags),
  ].map((tag) => tag.toLocaleLowerCase());

  const flagged = (
    resource.innerContent.isBlacklisted === true
    || innerMeta?.isBlacklisted === true
    || extMeta?.isBlacklisted === true
    || rootMeta?.isBlacklisted === true
    || tags.includes('blacklisted')
  );
  const reason = (
    asString(innerMeta?.blacklistedReason)
    || asString(extMeta?.blacklistedReason)
    || asString(rootMeta?.blacklistedReason)
    || null
  );
  return { isBlacklisted: flagged, reason };
}

function isMarkedDistinctInResource(
  resource: VehicleResourceDocument,
  tqmsVehicleId: string,
  canonicalPlate: string,
): boolean {
  const entries = resource.externalContent.verifiedDistinctFrom;
  if (!Array.isArray(entries)) return false;
  const targetId = tqmsVehicleId.trim().toLocaleLowerCase();
  return entries.some((entry) => {
    const record = asRecord(entry);
    if (!record) return false;
    const entryId = asString(record.tqmsVehicleId).toLocaleLowerCase();
    const entryPlate = canonicalizeVehicleNumber(asString(record.vehicleNumber));
    return Boolean(
      (targetId && entryId && entryId === targetId)
      || (canonicalPlate && entryPlate && entryPlate === canonicalPlate),
    );
  });
}

export function findSimilarPhysicalVehicleCandidates(params: {
  tqmsVehicle: BillingVehicle;
  blacklistRecords?: readonly VehicleBlacklistRecord[];
  billingResources?: readonly VehicleResourceDocument[];
  verifiedDistinctKeys?: ReadonlySet<string>;
}): SimilarPhysicalVehicleCandidate[] {
  const {
    tqmsVehicle,
    blacklistRecords = [],
    billingResources = [],
    verifiedDistinctKeys = new Set<string>(),
  } = params;

  const tqmsSignals = extractOwnerSignals({
    ownerName: tqmsVehicle.ownerName,
    operatorName: tqmsVehicle.operatorName,
    phone: tqmsVehicle.phone || tqmsVehicle.smsPhone,
    smsPhone: tqmsVehicle.smsPhone,
    resourceContent: tqmsVehicle.resourceContent,
  });
  const tqmsCanonicalPlate = canonicalizeVehicleNumber(tqmsVehicle.vehicleNumber);
  const tqmsTrailing4 = extractTrailingFourDigits(tqmsCanonicalPlate);
  const tqmsVehicleType = normalizeText(tqmsVehicle.vehicleType);

  const candidates: SimilarPhysicalVehicleCandidate[] = [];
  const seenKeys = new Set<string>();

  for (const record of blacklistRecords) {
    if (!record.isBlacklisted) continue;
    const key = `bl:${record.id || record.vehicleId}:${canonicalizeVehicleNumber(record.vehicleNumber)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (verifiedDistinctKeys.has(buildVerifiedDistinctKey(tqmsVehicle, key))) continue;

    const evaluated = evaluateCandidateSimilarity({
      tqmsVehicle,
      tqmsSignals,
      tqmsCanonicalPlate,
      tqmsTrailing4,
      tqmsVehicleType,
      candidate: {
        key,
        source: 'blacklist',
        isBlacklisted: true,
        blacklistedReason: record.blacklistedReason,
        vehicleId: record.vehicleId,
        resourceId: record.id,
        vehicleNumber: record.vehicleNumber,
        vehicleType: record.vehicleType,
        ownerName: record.ownerName,
        phone: record.phone,
        branch: record.branch,
        ownerSignals: extractOwnerSignals({
          ownerName: record.ownerName,
          phone: record.phone,
        }),
      },
    });
    if (evaluated) candidates.push(evaluated);
  }

  for (const resource of billingResources) {
    const vehicleId = asString(resource.innerContent.VehicleId);
    const vehicleNumber = asString(resource.innerContent.VehicleNumber ?? resource.innerContent.NormalizedVehicleNumber);
    const canonicalPlate = canonicalizeVehicleNumber(vehicleNumber);
    if (!vehicleId && !canonicalPlate) continue;

    // Avoid duplicating a candidate already surfaced from blacklistRecords.
    const alreadyInBlacklist = blacklistRecords.some((record) => {
      if (!record.isBlacklisted) return false;
      const sameResource = Boolean(record.id && resource.id && record.id === resource.id);
      const sameId = Boolean(vehicleId && record.vehicleId.trim().toLocaleLowerCase() === vehicleId.toLocaleLowerCase());
      const samePlate = Boolean(canonicalPlate && canonicalizeVehicleNumber(record.vehicleNumber) === canonicalPlate);
      return sameResource || sameId || samePlate;
    });
    if (alreadyInBlacklist) continue;

    if (isMarkedDistinctInResource(resource, tqmsVehicle.tqmsVehicleId, tqmsCanonicalPlate)) {
      continue;
    }

    const key = `vr:${resource.id || vehicleId}:${canonicalPlate}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (verifiedDistinctKeys.has(buildVerifiedDistinctKey(tqmsVehicle, key))) continue;

    const resolvedOwners = resolveTqmsVehicleOwners(
      resource.innerContent.Owners ?? resource.innerContent.owners,
    );
    const blacklistMeta = isResourceBlacklisted(resource);

    const evaluated = evaluateCandidateSimilarity({
      tqmsVehicle,
      tqmsSignals,
      tqmsCanonicalPlate,
      tqmsTrailing4,
      tqmsVehicleType,
      candidate: {
        key,
        source: 'billing-resource',
        isBlacklisted: blacklistMeta.isBlacklisted,
        blacklistedReason: blacklistMeta.reason,
        vehicleId,
        resourceId: resource.id,
        vehicleNumber,
        vehicleType: asString(resource.innerContent.VehicleType),
        ownerName: resolvedOwners.ownerName,
        phone: resolvedOwners.phone,
        branch: asString(resource.innerContent.sanghBranch),
        ownerSignals: extractOwnerSignals({
          ownerName: resolvedOwners.ownerName,
          operatorName: resolvedOwners.operatorName,
          phone: resolvedOwners.phone,
          resourceContent: resource.innerContent,
        }),
      },
    });
    if (evaluated) candidates.push(evaluated);
  }

  return candidates.sort((left, right) => {
    if (left.isBlacklisted !== right.isBlacklisted) {
      return left.isBlacklisted ? -1 : 1;
    }
    return right.score - left.score;
  });
}
