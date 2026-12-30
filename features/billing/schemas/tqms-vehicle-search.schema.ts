import { z } from 'zod';
import type { BillingVehicle } from '../model/types';
import { resolveTqmsVehicleOwners } from '../utils/resolve-tqms-vehicle-owners';
import { canonicalizeVehicleNumber } from '@/features/vehicle/identity/utils/vehicle-identity-matcher';
import { toEnglishDigits } from '@/utils/numbers';

const tqmsOwnerSchema = z.object({
	Name: z.string().nullish(),
	Phone: z.union([z.string(), z.number()]).nullish(),
	Address: z.string().nullish(),
	SanghBranch: z.string().nullish(),
	Type: z.string().nullish(),
}).passthrough();

const tqmsVehicleSchema = z.object({
	VehicleId: z.union([z.string(), z.number()]).nullish(),
	VehicleTypeId: z.union([z.string(), z.number()]).nullish(),
	VehicleTypeID: z.union([z.string(), z.number()]).nullish(),
	TQMSVehicleTypeId: z.union([z.string(), z.number()]).nullish(),
	vehicleCategoryId: z.union([z.string(), z.number()]).nullish(),
	VehicleCategoryId: z.union([z.string(), z.number()]).nullish(),
	vehicle_category_id: z.union([z.string(), z.number()]).nullish(),
	vehicleCategoryName: z.string().nullish(),
	VehicleCategoryName: z.string().nullish(),
	vehicle_category_name: z.string().nullish(),
	VehicleNumber: z.string().nullish(),
	NormalizedVehicleNumber: z.string().nullish(),
	VehicleType: z.string().nullish(),
	Owners: z.array(tqmsOwnerSchema).nullish(),
}).passthrough();

type JsonRecord = Record<string, unknown>;

export type TqmsVehicleSearchMatch = {
	tqmsVehicle: BillingVehicle;
	cacheVehicle: BillingVehicle | null;
	cacheRecord: JsonRecord | null;
	cacheId: string | null;
	vehicleUid?: string | null;
	version?: number | null;
	reconciliationHint?: string | null;
	confirmedVehicleNumber?: string | null;
	previousVehicleNumber?: string | null;
	tqmsSyncedAt?: string | null;
	isInTqms?: boolean;
	hasValidBill?: boolean;
	validBillResourceId?: string | null;
	validBillCount?: number;
};

function asRecord(value: unknown): JsonRecord | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? value as JsonRecord
		: null;
}

function extractVehicleRows(payload: unknown): unknown[] {
	let current = payload;
	for (let depth = 0; depth < 6; depth += 1) {
		if (Array.isArray(current)) return current;
		const record = asRecord(current);
		if (!record) break;
		if ('VehicleId' in record || 'VehicleNumber' in record) return [record];
		const next = record.Data ?? record.data ?? record.items ?? record.results;
		if (next === undefined) break;
		current = next;
	}

	throw new Error('TQMS vehicle search returned an unsupported response.');
}

function extractSearchCollections(payload: unknown): {
	cacheRows: unknown[];
	tqmsRows: unknown[];
} | null {
	let current = payload;
	for (let depth = 0; depth < 6; depth += 1) {
		const record = asRecord(current);
		if (!record) return null;
		const cacheRows = record.cache_results ?? record.cacheResults;
		const tqmsRows = record.tqms_results ?? record.tqmsResults;
		if (Array.isArray(cacheRows) || Array.isArray(tqmsRows)) {
			return {
				cacheRows: Array.isArray(cacheRows) ? cacheRows : [],
				tqmsRows: Array.isArray(tqmsRows) ? tqmsRows : [],
			};
		}
		const next = record.Data ?? record.data ?? record.result ?? record.Result;
		if (next === undefined) return null;
		current = next;
	}
	return null;
}

function text(value: unknown): string {
	return typeof value === 'string' || typeof value === 'number'
		? String(value).trim()
		: '';
}

function normalizedIdentity(value: unknown): string {
	return text(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function normalizedPlateKey(value: unknown): string {
	return canonicalizeVehicleNumber(text(value));
}

function getVehicleResourceContent(value: JsonRecord): JsonRecord {
	const content = { ...value };
	delete content.cache_id;
	delete content.source;
	delete content.is_in_billing;
	delete content.is_in_tqms;
	return content;
}

function toBillingVehicle(value: unknown): BillingVehicle | null {
	const result = tqmsVehicleSchema.safeParse(value);
	if (!result.success) return null;

	const vehicle = result.data;
	const vehicleNumber = text(vehicle.VehicleNumber) || text(vehicle.NormalizedVehicleNumber);
	if (!vehicleNumber) return null;

	const rawVehicle = vehicle as Record<string, unknown>;
	const vehicleType = text(vehicle.VehicleType);
	const tqmsVehicleTypeId = text(vehicle.VehicleTypeId)
		|| text(vehicle.VehicleTypeID)
		|| text(vehicle.TQMSVehicleTypeId)
		|| text(asRecord(rawVehicle.VehicleType)?.VehicleTypeId)
		|| text(asRecord(rawVehicle.VehicleType)?.vehicleTypeId);
	const vehicleCategoryId = text(
		vehicle.vehicleCategoryId ?? vehicle.VehicleCategoryId ?? vehicle.vehicle_category_id,
	);
	const vehicleCategoryName = text(
		vehicle.vehicleCategoryName ?? vehicle.VehicleCategoryName ?? vehicle.vehicle_category_name,
	);

	const resolvedOwners = resolveTqmsVehicleOwners(vehicle.Owners);

	return {
		id: text(vehicle.VehicleId) || vehicleNumber,
		tqmsVehicleId: text(vehicle.VehicleId),
		tqmsVehicleTypeId,
		...(vehicleCategoryId ? { vehicleCategoryId } : {}),
		...(vehicleCategoryName ? { vehicleCategoryName } : {}),
		vehicleNumber,
		vehicleType: vehicleType || 'सवारी प्रकार उपलब्ध छैन',
		ownerName: resolvedOwners.ownerName,
		operatorName: resolvedOwners.operatorName || undefined,
		phone: resolvedOwners.phone,
		smsPhone: resolvedOwners.phone,
		ownerAddress: resolvedOwners.ownerAddress,
		branch: resolvedOwners.branch || text(rawVehicle.sanghBranch ?? rawVehicle.SanghBranch ?? rawVehicle.sangh_branch),
		fiscalYear: '',
		billingDate: '',
		periodStart: '',
		periodEnd: '',
		billingMonths: 0,
		company: '',
		companyShare: '',
		rate: '',
		rateDate: '',
		previousPeriod: '',
		remainingPeriod: '',
		resourceContent: {
			...getVehicleResourceContent(rawVehicle),
			Owners: resolvedOwners.owners,
		},
	};
}

function matchesVehicleQuery(vehicleNumber: string, query: string): boolean {
	const trimmedQuery = toEnglishDigits(query.trim()).toLocaleLowerCase();
	if (!trimmedQuery) return false;
	const candidate = toEnglishDigits(vehicleNumber).toLocaleLowerCase();
	if (candidate.includes(trimmedQuery)) return true;
	const normalizedCandidate = normalizedIdentity(toEnglishDigits(vehicleNumber));
	const normalizedQuery = normalizedIdentity(toEnglishDigits(query));
	if (normalizedQuery && normalizedCandidate.includes(normalizedQuery)) return true;
	const canonicalCandidate = normalizedPlateKey(vehicleNumber);
	const canonicalQuery = normalizedPlateKey(query);
	return Boolean(canonicalQuery && canonicalCandidate && canonicalCandidate.includes(canonicalQuery));
}

function parseVehicleRows(rows: unknown[], vehicleNumber: string): {
	parsedCount: number;
	vehicles: BillingVehicle[];
} {
	const parsed = rows
		.map(toBillingVehicle)
		.filter((vehicle): vehicle is BillingVehicle => vehicle !== null);
	const matched = parsed.filter((vehicle) => matchesVehicleQuery(vehicle.vehicleNumber, vehicleNumber));
	return {
		parsedCount: parsed.length,
		vehicles: matched.length > 0 ? matched : parsed,
	};
}

function getCacheTimestamp(record: JsonRecord): number | null {
	const raw = record.updatedAt ?? record.updated_at ?? record.createdTime ?? record.createdAt ?? record.created_at;
	if (typeof raw !== 'string' && typeof raw !== 'number') return null;
	const parsed = Date.parse(String(raw));
	return Number.isNaN(parsed) ? null : parsed;
}

function getNumericCacheId(cacheId: string | null): number | null {
	return cacheId && /^\d+$/u.test(cacheId) ? Number(cacheId) : null;
}

function extractCacheTqmsSnapshot(cacheRecord: JsonRecord | null): JsonRecord | null {
	const snapshot = asRecord(cacheRecord?.tqmsSnapshot ?? cacheRecord?.tqms_snapshot);
	if (!snapshot) return null;
	const hasMeaningfulField = Boolean(
		text(snapshot.VehicleNumber)
		|| text(snapshot.NormalizedVehicleNumber)
		|| text(snapshot.VehicleId)
		|| text(snapshot.VehicleType)
		|| (Array.isArray(snapshot.Owners) && snapshot.Owners.length > 0),
	);
	return hasMeaningfulField ? snapshot : null;
}

const TQMS_ENRICHMENT_KEYS = [
	'VehicleTypeId',
	'VehicleTypeID',
	'TQMSVehicleTypeId',
	'vehicleCategoryId',
	'VehicleCategoryId',
	'vehicle_category_id',
	'vehicleCategoryName',
	'VehicleCategoryName',
	'vehicle_category_name',
	'billingCategory',
	'tqmsVehicleType',
	'reconciliationHint',
	'matchedCacheId',
	'matchedVehicleUid',
] as const;

function hasEnrichmentValue(value: unknown): boolean {
	if (typeof value === 'number') return Number.isFinite(value);
	if (typeof value === 'string') return value.trim().length > 0;
	return false;
}

function mergeTqmsRowWithSnapshot(
	tqmsRow: JsonRecord,
	snapshot: JsonRecord,
	cacheRecord: JsonRecord | null,
): JsonRecord {
	const tqmsNumber = normalizedPlateKey(tqmsRow.VehicleNumber ?? tqmsRow.NormalizedVehicleNumber);
	const cacheNumber = cacheRecord
		? normalizedPlateKey(cacheRecord.VehicleNumber ?? cacheRecord.NormalizedVehicleNumber)
		: '';
	const snapshotNumber = normalizedPlateKey(snapshot.VehicleNumber ?? snapshot.NormalizedVehicleNumber);
	const tqmsTimestamp = getCacheTimestamp(tqmsRow);
	const snapshotTimestamp = getCacheTimestamp(snapshot);
	const snapshotHasNewerPlateThanStaleTqms = Boolean(
		snapshotNumber
		&& cacheNumber
		&& snapshotNumber !== cacheNumber
		&& (!tqmsNumber || tqmsNumber === cacheNumber)
		&& !(tqmsTimestamp !== null && snapshotTimestamp !== null && tqmsTimestamp > snapshotTimestamp),
	);
	const snapshotIsExplicitlyNewer = Boolean(
		tqmsTimestamp !== null
		&& snapshotTimestamp !== null
		&& snapshotTimestamp > tqmsTimestamp
		&& tqmsNumber === cacheNumber,
	);
	const preferSnapshot = snapshotHasNewerPlateThanStaleTqms || snapshotIsExplicitlyNewer;

	const merged: JsonRecord = preferSnapshot
		? {
				...tqmsRow,
				...snapshot,
			}
		: {
				...snapshot,
				...tqmsRow,
			};

	if (preferSnapshot) {
		const snapshotPlate = text(snapshot.VehicleNumber);
		const snapshotNormalized = text(snapshot.NormalizedVehicleNumber);
		if (snapshotPlate && !snapshotNormalized) {
			merged.NormalizedVehicleNumber = snapshotPlate;
		}
	} else {
		const liveVehicleNumber = text(tqmsRow.VehicleNumber);
		const liveNormalized = text(tqmsRow.NormalizedVehicleNumber);
		if (liveVehicleNumber) {
			merged.VehicleNumber = liveVehicleNumber;
			if (!liveNormalized) merged.NormalizedVehicleNumber = liveVehicleNumber;
		}
	}

	for (const key of TQMS_ENRICHMENT_KEYS) {
		if (hasEnrichmentValue(merged[key])) continue;
		const primaryFallback = preferSnapshot ? tqmsRow[key] : snapshot[key];
		const secondaryFallback = preferSnapshot ? snapshot[key] : tqmsRow[key];
		if (hasEnrichmentValue(primaryFallback)) {
			merged[key] = primaryFallback;
		} else if (hasEnrichmentValue(secondaryFallback)) {
			merged[key] = secondaryFallback;
		} else if (cacheRecord && hasEnrichmentValue(cacheRecord[key])) {
			merged[key] = cacheRecord[key];
		}
	}

	return merged;
}

type CacheMatchEntry = {
	record: JsonRecord;
	vehicle: BillingVehicle;
	cacheId: string | null;
	tqmsSnapshot: JsonRecord | null;
};

function selectLatestCacheEntry(entries: CacheMatchEntry[]): CacheMatchEntry | null {
	if (entries.length === 0) return null;
	if (entries.length === 1) return entries[0];

	const ranked = entries.map((entry, index) => ({
		entry,
		index,
		timestamp: getCacheTimestamp(entry.record),
		numericId: getNumericCacheId(entry.cacheId),
	}));

	ranked.sort((left, right) => {
		if (left.timestamp !== null || right.timestamp !== null) {
			if (left.timestamp === null) return 1;
			if (right.timestamp === null) return -1;
			if (left.timestamp !== right.timestamp) return right.timestamp - left.timestamp;
		}
		if (left.numericId !== null && right.numericId !== null && left.numericId !== right.numericId) {
			return right.numericId - left.numericId;
		}
		return right.index - left.index;
	});

	return ranked[0]?.entry ?? null;
}

export function parseTqmsVehicleSearchMatches(
	payload: unknown,
	vehicleNumber: string,
): TqmsVehicleSearchMatch[] {
	const query = vehicleNumber.trim().toLocaleLowerCase();
	if (!query) return [];

	const collections = extractSearchCollections(payload);
	if (!collections) {
		const rows = extractVehicleRows(payload);
		const { parsedCount, vehicles: tqmsVehicles } = parseVehicleRows(rows, vehicleNumber);
		if (rows.length > 0 && parsedCount === 0) {
			throw new Error('TQMS vehicle search returned results in an unsupported format.');
		}
		return tqmsVehicles.map((tqmsVehicle) => ({
			tqmsVehicle,
			cacheVehicle: null,
			cacheRecord: null,
			cacheId: null,
		}));
	}

	const caches: CacheMatchEntry[] = collections.cacheRows.flatMap((row) => {
		const record = asRecord(row);
		const vehicle = toBillingVehicle(row);
		if (!record || !vehicle) return [];
		const cleanedRecord = getVehicleResourceContent(record);
		return [{
			record: cleanedRecord,
			vehicle,
			cacheId: text(record.cache_id ?? record.id) || null,
			tqmsSnapshot: extractCacheTqmsSnapshot(cleanedRecord),
		}];
	});
	if (caches.length !== collections.cacheRows.length) {
		throw new Error('TQMS vehicle search returned an unsupported cache record.');
	}

	const parsedTqmsEntries = collections.tqmsRows.flatMap((row) => {
		const raw = asRecord(row);
		const vehicle = toBillingVehicle(row);
		return raw && vehicle ? [{ raw, vehicle }] : [];
	});
	if (collections.tqmsRows.length > 0 && parsedTqmsEntries.length === 0) {
		throw new Error('TQMS vehicle search returned results in an unsupported format.');
	}

	const allMatches: TqmsVehicleSearchMatch[] = parsedTqmsEntries.length > 0
		? parsedTqmsEntries.map(({ raw, vehicle: baseTqmsVehicle }) => {
			const matchedCacheId = text(raw.matchedCacheId ?? raw.matched_cache_id);
			const tqmsId = normalizedIdentity(baseTqmsVehicle.tqmsVehicleId);
			const tqmsNumber = normalizedPlateKey(baseTqmsVehicle.vehicleNumber);

			const matchedByCacheId = matchedCacheId
				? caches.filter(({ cacheId }) => cacheId && cacheId === matchedCacheId)
				: [];
			const idMatches = matchedByCacheId.length > 0
				? matchedByCacheId
				: tqmsId
					? caches.filter(({ vehicle }) => normalizedIdentity(vehicle.tqmsVehicleId) === tqmsId)
					: [];
			const numberMatches = idMatches.length > 0
				? idMatches
				: caches.filter(({ vehicle, tqmsSnapshot }) => (
					normalizedPlateKey(vehicle.vehicleNumber) === tqmsNumber
					|| (tqmsSnapshot && normalizedPlateKey(tqmsSnapshot.VehicleNumber ?? tqmsSnapshot.NormalizedVehicleNumber) === tqmsNumber)
				));
			const cache = selectLatestCacheEntry(numberMatches);
			const effectiveRaw = cache?.tqmsSnapshot
				? mergeTqmsRowWithSnapshot(raw, cache.tqmsSnapshot, cache.record)
				: raw;
			const tqmsVehicle = (cache?.tqmsSnapshot ? toBillingVehicle(effectiveRaw) : null) ?? baseTqmsVehicle;

			const matchedVehicleUid = text(tqmsVehicle.resourceContent?.matchedVehicleUid)
				|| (cache ? text(cache.record.vehicleUid) : '')
				|| null;
			const versionRaw = cache ? Number(cache.record.version) : Number.NaN;
			const version = Number.isFinite(versionRaw) && versionRaw > 0 ? versionRaw : null;
			const reconciliationHint = text(tqmsVehicle.resourceContent?.reconciliationHint)
				|| (cache ? text(cache.record.reconciliationHint) : '')
				|| null;
			const confirmedVehicleNumber = text(raw.confirmedVehicleNumber ?? raw.confirmed_vehicle_number)
				|| (cache ? text(cache.record.confirmedVehicleNumber ?? cache.record.confirmed_vehicle_number) : '')
				|| (reconciliationHint === 'DIFF_DETECTED' ? tqmsVehicle.vehicleNumber : '')
				|| null;
			const previousVehicleNumber = text(raw.previousVehicleNumber ?? raw.previous_vehicle_number)
				|| (cache && normalizedPlateKey(cache.vehicle.vehicleNumber) !== normalizedPlateKey(tqmsVehicle.vehicleNumber)
					? cache.vehicle.vehicleNumber
					: '')
				|| null;
			const tqmsSyncedAt = text(cache?.tqmsSnapshot?.syncedAt)
				|| (cache ? text(cache.record.tqmsSyncedAt) : '')
				|| null;

			return {
				tqmsVehicle,
				cacheVehicle: cache?.vehicle ?? null,
				cacheRecord: cache?.record ?? null,
				cacheId: cache?.cacheId ?? null,
				vehicleUid: matchedVehicleUid,
				version,
				reconciliationHint,
				confirmedVehicleNumber,
				previousVehicleNumber,
				tqmsSyncedAt,
				isInTqms: true,
			};
		})
		: caches.map((cache) => {
			const effectiveRaw = cache.tqmsSnapshot
				? mergeTqmsRowWithSnapshot(cache.record, cache.tqmsSnapshot, cache.record)
				: cache.record;
			const tqmsVehicle = (cache.tqmsSnapshot ? toBillingVehicle(effectiveRaw) : null) ?? cache.vehicle;

			const matchedVehicleUid = text(tqmsVehicle.resourceContent?.matchedVehicleUid)
				|| text(cache.record.vehicleUid)
				|| null;
			const versionRaw = Number(cache.record.version);
			const version = Number.isFinite(versionRaw) && versionRaw > 0 ? versionRaw : null;
			const reconciliationHint = text(tqmsVehicle.resourceContent?.reconciliationHint)
				|| text(cache.record.reconciliationHint)
				|| null;
			const confirmedVehicleNumber = text(cache.record.confirmedVehicleNumber ?? cache.record.confirmed_vehicle_number)
				|| (reconciliationHint === 'DIFF_DETECTED' ? tqmsVehicle.vehicleNumber : '')
				|| null;
			const previousVehicleNumber = text(cache.record.previousVehicleNumber ?? cache.record.previous_vehicle_number)
				|| (normalizedPlateKey(cache.vehicle.vehicleNumber) !== normalizedPlateKey(tqmsVehicle.vehicleNumber)
					? cache.vehicle.vehicleNumber
					: '')
				|| null;
			const tqmsSyncedAt = text(cache.tqmsSnapshot?.syncedAt)
				|| text(cache.record.tqmsSyncedAt)
				|| null;

			return {
				tqmsVehicle,
				cacheVehicle: cache.vehicle,
				cacheRecord: cache.record,
				cacheId: cache.cacheId,
				vehicleUid: matchedVehicleUid,
				version,
				reconciliationHint,
				confirmedVehicleNumber,
				previousVehicleNumber,
				tqmsSyncedAt,
				isInTqms: Boolean(cache.tqmsSnapshot),
			};
		});

	const filteredMatches = allMatches.filter((match) => (
		matchesVehicleQuery(match.tqmsVehicle.vehicleNumber, vehicleNumber)
		|| (match.cacheVehicle !== null && matchesVehicleQuery(match.cacheVehicle.vehicleNumber, vehicleNumber))
	));
	return filteredMatches.length > 0 ? filteredMatches : allMatches;
}

export function parseTqmsVehicleSearchResponse(payload: unknown, vehicleNumber: string): BillingVehicle[] {
	return parseTqmsVehicleSearchMatches(payload, vehicleNumber)
		.map((match) => match.tqmsVehicle);
}
