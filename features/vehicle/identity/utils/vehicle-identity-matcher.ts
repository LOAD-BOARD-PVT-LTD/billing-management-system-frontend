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

const PROVINCIAL_ALIAS_MAP: Record<string, string> = (() => {
  const entries: Array<[string, string[]]> = [
    ['province1', ['p1', 'p01', 'pr1', 'pr01', 'pro1', 'pro01', 'pra1', 'pra01', 'pradesh1', 'pradesh01', 'province1', 'province01', 'state1', 'state01', 'no1', 'no01', 'pradeshno1', 'pradeshno01', 'provinceno1', 'provinceno01', 'stateno1', 'stateno01', 'kop', 'kopra', 'kopradesh', 'koship', 'koshipra', 'koshipradesh', 'koshiprovince', 'koshistate', 'koshi']],
    ['province2', ['p2', 'p02', 'pr2', 'pr02', 'pro2', 'pro02', 'pra2', 'pra02', 'pradesh2', 'pradesh02', 'province2', 'province02', 'state2', 'state02', 'no2', 'no02', 'pradeshno2', 'pradeshno02', 'provinceno2', 'provinceno02', 'stateno2', 'stateno02', 'map', 'mapra', 'mapradesh', 'madheshp', 'madheshpra', 'madheshpradesh', 'madheshprovince', 'madheshstate', 'madhesh', 'madeshp', 'madeshpra', 'madeshpradesh', 'madeshprovince', 'madeshstate', 'madesh']],
    ['province3', ['p3', 'p03', 'pr3', 'pr03', 'pro3', 'pro03', 'pra3', 'pra03', 'pradesh3', 'pradesh03', 'province3', 'province03', 'state3', 'state03', 'no3', 'no03', 'pradeshno3', 'pradeshno03', 'provinceno3', 'provinceno03', 'stateno3', 'stateno03', 'bap', 'bapra', 'bapradesh', 'bagmatip', 'bagmatipra', 'bagmatipradesh', 'bagmatiprovince', 'bagmatistate', 'bagmati']],
    ['province4', ['p4', 'p04', 'pr4', 'pr04', 'pro4', 'pro04', 'pra4', 'pra04', 'pradesh4', 'pradesh04', 'province4', 'province04', 'state4', 'state04', 'no4', 'no04', 'pradeshno4', 'pradeshno04', 'provinceno4', 'provinceno04', 'stateno4', 'stateno04', 'gap', 'gapra', 'gapradesh', 'gandakip', 'gandakipra', 'gandakipradesh', 'gandakiprovince', 'gandakistate', 'gandaki']],
    ['province5', ['p5', 'p05', 'pr5', 'pr05', 'pro5', 'pro05', 'pra5', 'pra05', 'pradesh5', 'pradesh05', 'province5', 'province05', 'state5', 'state05', 'no5', 'no05', 'pradeshno5', 'pradeshno05', 'provinceno5', 'provinceno05', 'stateno5', 'stateno05', 'lup', 'lupra', 'lupradesh', 'lumbinip', 'lumbinipra', 'lumbinipradesh', 'lumbiniprovince', 'lumbinistate', 'lumbini']],
    ['province6', ['p6', 'p06', 'pr6', 'pr06', 'pro6', 'pro06', 'pra6', 'pra06', 'pradesh6', 'pradesh06', 'province6', 'province06', 'state6', 'state06', 'no6', 'no06', 'pradeshno6', 'pradeshno06', 'provinceno6', 'provinceno06', 'stateno6', 'stateno06', 'kap', 'kapra', 'kapradesh', 'karnalip', 'karnalipra', 'karnalipradesh', 'karnaliprovince', 'karnalistate', 'karnali']],
    ['province7', ['p7', 'p07', 'pr7', 'pr07', 'pro7', 'pro07', 'pra7', 'pra07', 'pradesh7', 'pradesh07', 'province7', 'province07', 'state7', 'state07', 'no7', 'no07', 'pradeshno7', 'pradeshno07', 'provinceno7', 'provinceno07', 'stateno7', 'stateno07', 'sup', 'supa', 'supap', 'supra', 'supapra', 'supapradesh', 'sudurpashchimp', 'sudurpashchimpra', 'sudurpashchimpradesh', 'sudurpashchimprovince', 'sudurpashchimstate', 'sudurpashchim', 'sudurpaschimp', 'sudurpaschimpra', 'sudurpaschimpradesh', 'sudurpaschimprovince', 'sudurpaschimstate', 'sudurpaschim']],
  ];
  const map: Record<string, string> = {};
  for (const [canonical, aliases] of entries) {
    for (const alias of aliases) map[alias] = canonical;
  }
  return map;
})();

const ZONAL_ALIAS_MAP: Record<string, string> = {
  me: 'me',
  mechi: 'me',
  ko: 'ko',
  koshi: 'ko',
  sa: 'sa',
  sagarmatha: 'sa',
  ja: 'ja',
  janakpur: 'ja',
  ba: 'ba',
  bagmati: 'ba',
  na: 'na',
  narayani: 'na',
  ga: 'ga',
  gandaki: 'ga',
  lu: 'lu',
  lumbini: 'lu',
  dha: 'dha',
  dhau: 'dha',
  dhaulagiri: 'dha',
  ra: 'ra',
  rapti: 'ra',
  ka: 'ka',
  karnali: 'ka',
  bhe: 'bhe',
  bheri: 'bhe',
  se: 'se',
  seti: 'se',
  ma: 'ma',
  mahakali: 'ma',
};

const VEHICLE_CATEGORY_ALIAS_MAP: Record<string, string> = {
  ka: 'ka',
  kha: 'kha',
  ga: 'ga',
  gha: 'gha',
  nga: 'nga',
  na: 'nga',
  cha: 'cha',
  chha: 'chha',
  ja: 'ja',
  jha: 'jha',
  nya: 'nya',
  pa: 'pa',
  pha: 'pha',
  fa: 'pha',
  ba: 'ba',
  bha: 'bha',
  ma: 'ma',
  ya: 'ya',
  ra: 'ra',
  la: 'la',
  wa: 'wa',
  va: 'wa',
  sha: 'sha',
  sa: 'sha',
  ha: 'ha',
  cd: 'cd',
  un: 'un',
};

const DEVANAGARI_TOKEN_MAP: Record<string, string> = {
  'प्रदेश': 'pradesh',
  'प्र': 'pra',
  'नं': 'no',
  'न': 'no',
  'कोशी': 'koshi',
  'कोसी': 'koshi',
  'को': 'ko',
  'मधेश': 'madhesh',
  'मदेश': 'madhesh',
  'बागमती': 'bagmati',
  'बाग्मती': 'bagmati',
  'बा': 'ba',
  'गण्डकी': 'gandaki',
  'ग': 'ga',
  'लुम्बिनी': 'lumbini',
  'लु': 'lu',
  'कर्णाली': 'karnali',
  'सुदूरपश्चिम': 'sudurpashchim',
  'सुदुरपश्चिम': 'sudurpashchim',
  'सु': 'su',
  'मेची': 'mechi',
  'मे': 'me',
  'सगरमाथा': 'sagarmatha',
  'सा': 'sa',
  'जनकपुर': 'janakpur',
  'नारायणी': 'narayani',
  'ना': 'na',
  'धवलागिरी': 'dhaulagiri',
  'धौलागिरी': 'dhaulagiri',
  'धौ': 'dhau',
  'ध': 'dha',
  'राप्ती': 'rapti',
  'रा': 'ra',
  'भेरी': 'bheri',
  'भे': 'bhe',
  'सेती': 'seti',
  'से': 'se',
  'महाकाली': 'mahakali',
  'मा': 'ma',
  'का': 'ka',
  'गा': 'ga',
  'जा': 'ja',
  'पा': 'pa',
  'क': 'ka',
  'ख': 'kha',
  'घ': 'gha',
  'ङ': 'nga',
  'च': 'cha',
  'छ': 'chha',
  'ज': 'ja',
  'झ': 'jha',
  'ञ': 'nya',
  'प': 'pa',
  'फ': 'pha',
  'ब': 'ba',
  'भ': 'bha',
  'म': 'ma',
  'य': 'ya',
  'र': 'ra',
  'ल': 'la',
  'व': 'wa',
  'श': 'sha',
  'स': 'sa',
  'ह': 'ha',
};

function parsePositiveIntInRange(token: string, max: number, maxDigits: number): number | null {
  if (!/^\d+$/u.test(token) || token.length > maxDigits) return null;
  const value = Number.parseInt(token, 10);
  return Number.isInteger(value) && value >= 1 && value <= max ? value : null;
}

function transliteratePlateToken(token: string): string {
  const lower = token.toLocaleLowerCase();
  return DEVANAGARI_TOKEN_MAP[lower] ?? lower;
}

function tokenizePlateForCanonicalization(rawAscii: string): string[] {
  const rawTokens = rawAscii
    .replace(/[-./]+/gu, ' ')
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  const tokens: string[] = [];
  for (const token of rawTokens) {
    // Split Devanagari text joined directly with ASCII digits (e.g. "प्र1" -> ["प्र", "1"], "प्रदेश1" -> ["प्रदेश", "1"]).
    const devDigitSplit = token.match(/^([^\x00-\x7F]+)(\d+)$/u);
    if (devDigitSplit) {
      tokens.push(transliteratePlateToken(devDigitSplit[1]), devDigitSplit[2]);
    } else {
      tokens.push(transliteratePlateToken(token));
    }
  }
  return tokens;
}

function resolveProvincialAlias(tokens: readonly string[]): string | null {
  const joined = tokens.join('').toLocaleLowerCase();
  if (!/^[a-z0-9]+$/u.test(joined)) return null;
  return PROVINCIAL_ALIAS_MAP[joined] ?? null;
}

function parseStructuredPlateKey(rawAscii: string): string | null {
  const tokens = tokenizePlateForCanonicalization(rawAscii);
  if (tokens.length < 4) return null;

  const regNumber = parsePositiveIntInRange(tokens[tokens.length - 1], 9999, 4);
  if (regNumber === null) return null;

  const category = VEHICLE_CATEGORY_ALIAS_MAP[tokens[tokens.length - 2].toLocaleLowerCase()];
  if (!category) return null;

  const groupCode = parsePositiveIntInRange(tokens[tokens.length - 3], 999, 3);
  if (groupCode === null) return null;

  const prefixTokens = tokens.slice(0, tokens.length - 3);
  if (prefixTokens.length === 0) return null;

  if (prefixTokens.length === 1) {
    const zonalKey = prefixTokens[0].toLocaleLowerCase();
    if (!/^[a-z0-9]+$/u.test(zonalKey)) return null;
    const zone = ZONAL_ALIAS_MAP[zonalKey];
    if (!zone) return null;
    return `${zone}${groupCode}${category}${regNumber}`;
  }

  const officeToken = prefixTokens[prefixTokens.length - 1];
  const directOffice = parsePositiveIntInRange(officeToken, 999, 3);
  if (directOffice !== null) {
    const province = resolveProvincialAlias(prefixTokens.slice(0, prefixTokens.length - 1));
    if (!province) return null;
    return `${province}${directOffice}${groupCode}${category}${regNumber}`;
  }

  // Handle compact forms like "Ko.Pra01-02-CHA-1234" -> ["ko", "pra01", "02", "cha", "1234"].
  const compactOfficeMatch = officeToken.match(/^([a-z]+)(\d{1,3})$/u);
  if (compactOfficeMatch) {
    const office = parsePositiveIntInRange(compactOfficeMatch[2], 999, 3);
    if (office !== null) {
      const province = resolveProvincialAlias([
        ...prefixTokens.slice(0, prefixTokens.length - 1),
        compactOfficeMatch[1],
      ]);
      if (province) {
        return `${province}${office}${groupCode}${category}${regNumber}`;
      }
    }
  }

  return null;
}

/**
 * Normalizes a vehicle plate across spaces, dots, hyphens, case, Nepali digits,
 * Devanagari category/province terms, shorthand provincial prefixes (P1-P7),
 * and leading zeros in numeric runs, matching backend `narayani-plate` rules
 * while keeping 4-token zonal plates distinct from 5-token provincial plates.
 */
export function canonicalizeVehicleNumber(value: string): string {
  const ascii = toAsciiDigits(String(value ?? '')).trim();
  if (!ascii) return '';
  const structured = parseStructuredPlateKey(ascii);
  if (structured) return structured;
  return ascii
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
