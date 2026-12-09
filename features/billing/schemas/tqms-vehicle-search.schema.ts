import { z } from 'zod';
import type { BillingVehicle } from '../model/types';
import { resolveTqmsVehicleOwners } from '../utils/resolve-tqms-vehicle-owners';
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
	return Boolean(normalizedQuery) && normalizedCandidate.includes(normalizedQuery);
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

type CacheMatchEntry = {
	record: JsonRecord;
	vehicle: BillingVehicle;
	cacheId: string | null;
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

	const { parsedCount: parsedTqmsCount, vehicles: tqmsVehicles } = parseVehicleRows(
		collections.tqmsRows,
		vehicleNumber,
	);
	if (collections.tqmsRows.length > 0 && parsedTqmsCount === 0) {
		throw new Error('TQMS vehicle search returned results in an unsupported format.');
	}

	const caches = collections.cacheRows.flatMap((row) => {
		const record = asRecord(row);
		const vehicle = toBillingVehicle(row);
		return record && vehicle
			? [{
				raw: record,
				record: getVehicleResourceContent(record),
				vehicle,
				cacheId: text(record.cache_id ?? record.id) || null,
				hasValidBill: Boolean(
					(record.has_valid_bill === true || record.hasValidBill === true)
					&& text(record.valid_bill_resource_id ?? record.validBillResourceId),
				),
				validBillResourceId: text(record.valid_bill_resource_id ?? record.validBillResourceId) || null,
				validBillCount: typeof (record.valid_bill_count ?? record.validBillCount) === 'number'
					? Number(record.valid_bill_count ?? record.validBillCount)
					: (record.has_valid_bill === true || record.hasValidBill === true) ? 1 : 0,
			}]
			: [];
	});
	if (caches.length !== collections.cacheRows.length) {
		throw new Error('TQMS vehicle search returned an unsupported cache record.');
	}

	const matchedCacheIds = new Set<string>();
	const matchedTqmsIds = new Set<string>();
	const matchedNumbers = new Set<string>();

	const tqmsMatches: TqmsVehicleSearchMatch[] = tqmsVehicles.map((tqmsVehicle) => {
		const tqmsId = normalizedIdentity(tqmsVehicle.tqmsVehicleId);
		const tqmsNumber = normalizedIdentity(tqmsVehicle.vehicleNumber);
		if (tqmsId) matchedTqmsIds.add(tqmsId);
		if (tqmsNumber) matchedNumbers.add(tqmsNumber);
		const idMatches = tqmsId
			? caches.filter(({ vehicle }) => normalizedIdentity(vehicle.tqmsVehicleId) === tqmsId)
			: [];
		const numberMatches = idMatches.length > 0
			? idMatches
			: caches.filter(({ vehicle }) => normalizedIdentity(vehicle.vehicleNumber) === tqmsNumber);
		const cache = selectLatestCacheEntry(numberMatches);
		if (cache?.cacheId) matchedCacheIds.add(cache.cacheId);
		return {
			tqmsVehicle,
			cacheVehicle: cache?.vehicle ?? null,
			cacheRecord: cache?.record ?? null,
			cacheId: cache?.cacheId ?? null,
			isInTqms: true,
		};
	});

	const validBillCandidates = caches.filter((entry) => {
		if (!entry.hasValidBill || !entry.validBillResourceId) return false;
		if (entry.cacheId && matchedCacheIds.has(entry.cacheId)) return false;
		const entryTqmsId = normalizedIdentity(entry.vehicle.tqmsVehicleId);
		const entryNumber = normalizedIdentity(entry.vehicle.vehicleNumber);
		return !((entryTqmsId && matchedTqmsIds.has(entryTqmsId)) || (entryNumber && matchedNumbers.has(entryNumber)));
	});
	const directCacheMatches = validBillCandidates.filter((entry) => (
		matchesVehicleQuery(entry.vehicle.vehicleNumber, vehicleNumber)
	));
	const selectedCacheCandidates = directCacheMatches.length > 0 ? directCacheMatches : validBillCandidates;

	const validBillCacheOnlyEntries = new Map<string, typeof caches[number]>();
	for (const entry of selectedCacheCandidates) {
		const entryTqmsId = normalizedIdentity(entry.vehicle.tqmsVehicleId);
		const entryNumber = normalizedIdentity(entry.vehicle.vehicleNumber);
		const groupKey = entryTqmsId || entryNumber || entry.cacheId || '';
		if (!groupKey) continue;
		const current = validBillCacheOnlyEntries.get(groupKey);
		if (!current) {
			validBillCacheOnlyEntries.set(groupKey, entry);
			continue;
		}
		const preferred = selectLatestCacheEntry([current, entry]);
		if (preferred) {
			validBillCacheOnlyEntries.set(groupKey, preferred as typeof caches[number]);
		}
	}

	const cacheOnlyMatches: TqmsVehicleSearchMatch[] = Array.from(validBillCacheOnlyEntries.values()).map((cache) => {
		const resolvedVehicle: BillingVehicle = {
			...cache.vehicle,
			...(cache.cacheId ? { cacheId: cache.cacheId, vehicleResourceId: cache.cacheId } : {}),
		};
		return {
			tqmsVehicle: resolvedVehicle,
			cacheVehicle: resolvedVehicle,
			cacheRecord: cache.record,
			cacheId: cache.cacheId,
			isInTqms: false,
			hasValidBill: true,
			validBillResourceId: cache.validBillResourceId,
			validBillCount: cache.validBillCount,
		};
	});

	return [...tqmsMatches, ...cacheOnlyMatches];
}

export function parseTqmsVehicleSearchResponse(payload: unknown, vehicleNumber: string): BillingVehicle[] {
	return parseTqmsVehicleSearchMatches(payload, vehicleNumber)
		.map((match) => match.tqmsVehicle);
}
