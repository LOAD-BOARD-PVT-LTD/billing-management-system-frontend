import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';
import {
	parseTqmsVehicleDetailsResponse,
	parseTqmsVehicleDocumentsResponse,
	type TqmsVehicleDetails,
	type TqmsVehicleDocument,
} from '../../../billing/schemas/tqms-vehicle-details.schema';
import { mergeTqmsVehicleDetailsWithDocuments } from '../utils/tqms-vehicle-compliance';

export type BatchComplianceDocumentType = 'insurance' | 'bluebook' | 'checkPass' | 'routePermit';

function readText(record: JsonRecord | null, keys: readonly string[]): string | undefined {
	if (!record) return undefined;
	for (const key of keys) {
		const value = record[key];
		if (typeof value === 'string' && value.trim()) return value.trim();
		if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	}
	return undefined;
}

function normalizeDatePeriod(raw: unknown): NonNullable<TqmsVehicleDetails['Compliance']>['Bluebook'] | undefined {
	const rec = asRecord(parseJsonIfString(raw));
	if (!rec) return undefined;
	const issued = asRecord(parseJsonIfString(rec.Issued ?? rec.issued));
	const expires = asRecord(parseJsonIfString(rec.Expires ?? rec.expires));
	const StartBs = readText(rec, ['StartBs', 'startBs', 'start_bs', 'IssuedBs', 'issuedBs', 'ValidFromBs', 'validFromBs', 'DateFromBs'])
		?? readText(issued, ['Bs', 'bs'])
		?? null;
	const StartAd = readText(rec, ['StartAd', 'startAd', 'start_ad', 'IssuedAd', 'issuedAd', 'IssuedDate', 'issuedDate', 'ValidFromAd', 'validFromAd', 'ValidFrom', 'validFrom', 'DateFromAd', 'DateFrom', 'dateFrom'])
		?? readText(issued, ['Ad', 'ad'])
		?? null;
	const ExpiryBs = readText(rec, ['ExpiryBs', 'expiryBs', 'expiry_bs', 'ExpiresBs', 'expiresBs', 'ValidUntilBs', 'validUntilBs', 'DateToBs'])
		?? readText(expires, ['Bs', 'bs'])
		?? null;
	const ExpiryAd = readText(rec, ['ExpiryAd', 'expiryAd', 'expiry_ad', 'ExpiresAd', 'expiresAd', 'ExpiryDate', 'expiryDate', 'expiry_date', 'ValidUntilAd', 'validUntilAd', 'ValidUntil', 'validUntil', 'valid_until', 'DateToAd', 'DateTo', 'dateTo'])
		?? readText(expires, ['Ad', 'ad'])
		?? null;
	const DownloadUrl = readText(rec, ['DownloadUrl', 'downloadUrl', 'download_url', 'documentUrl']) ?? null;
	if (!StartBs && !StartAd && !ExpiryBs && !ExpiryAd && !DownloadUrl) return undefined;
	return { StartBs, StartAd, ExpiryBs, ExpiryAd, DownloadUrl };
}

function normalizeBatchItemDetails(
	raw: unknown,
	fallbackVehicleNumber?: string,
): { vehicleNumber: string; details: TqmsVehicleDetails } | null {
	const root = asRecord(parseJsonIfString(raw));
	if (!root) return null;
	const data = asRecord(parseJsonIfString(root.Data ?? root.data)) ?? root;
	const vehicleNumber = readText(data, ['VehicleNumber', 'vehicleNumber', 'vehicle_number'])
		?? readText(root, ['VehicleNumber', 'vehicleNumber', 'vehicle_number'])
		?? fallbackVehicleNumber?.trim();
	if (!vehicleNumber) return null;

	const rawCompliance = asRecord(parseJsonIfString(data.Compliance ?? data.compliance));
	const insuranceRec = asRecord(parseJsonIfString(rawCompliance?.Insurance ?? rawCompliance?.insurance));
	const checkPassPeriod = normalizeDatePeriod(rawCompliance?.CheckPass ?? rawCompliance?.checkPass ?? rawCompliance?.check_pass);
	const routePermitRec = asRecord(parseJsonIfString(rawCompliance?.RoutePermit ?? rawCompliance?.routePermit ?? rawCompliance?.route_permit));
	const bluebookPeriod = normalizeDatePeriod(
		rawCompliance?.Bluebook
		?? rawCompliance?.BlueBook
		?? rawCompliance?.bluebook
		?? rawCompliance?.blueBook
		?? rawCompliance?.blue_book
		?? data.Bluebook
		?? data.BlueBook
		?? data.bluebook,
	);

	const insuranceBase = normalizeDatePeriod(insuranceRec);
	const Company = readText(insuranceRec, ['Company', 'company']) ?? null;
	const PolicyNumber = readText(insuranceRec, ['PolicyNumber', 'policyNumber', 'policy_number']) ?? null;
	const PolicyType = readText(insuranceRec, ['PolicyType', 'policyType', 'policy_type']) ?? null;
	const Insurance = insuranceBase || Company || PolicyNumber || PolicyType
		? {
			Company,
			PolicyNumber,
			PolicyType,
			StartBs: insuranceBase?.StartBs ?? null,
			StartAd: insuranceBase?.StartAd ?? null,
			ExpiryBs: insuranceBase?.ExpiryBs ?? null,
			ExpiryAd: insuranceBase?.ExpiryAd ?? null,
			DownloadUrl: insuranceBase?.DownloadUrl ?? null,
		}
		: undefined;

	const routeBase = normalizeDatePeriod(routePermitRec);
	const Route = readText(routePermitRec, ['Route', 'route']) ?? null;
	const RoutePermit = routeBase || Route
		? {
			Route,
			StartBs: routeBase?.StartBs ?? null,
			StartAd: routeBase?.StartAd ?? null,
			ExpiryBs: routeBase?.ExpiryBs ?? null,
			ExpiryAd: routeBase?.ExpiryAd ?? null,
			DownloadUrl: routeBase?.DownloadUrl ?? null,
		}
		: undefined;

	const rawOwners = data.Owners ?? data.owners;
	const baseDetails: TqmsVehicleDetails = {
		VehicleId: (data.VehicleId ?? data.vehicleId ?? data.vehicle_id) as string | number | null | undefined,
		VehicleNumber: vehicleNumber,
		...(Array.isArray(rawOwners) ? { Owners: rawOwners } : {}),
		...(Insurance || checkPassPeriod || RoutePermit || bluebookPeriod
			? {
				Compliance: {
					...(Insurance ? { Insurance } : {}),
					...(checkPassPeriod ? { CheckPass: checkPassPeriod } : {}),
					...(RoutePermit ? { RoutePermit } : {}),
					...(bluebookPeriod ? { Bluebook: bluebookPeriod } : {}),
				},
			}
			: {}),
		...(bluebookPeriod ? { Bluebook: bluebookPeriod } : {}),
	};

	const rawDocs = data.Documents ?? data.documents ?? data.vehicleDocuments ?? data.VehicleDocuments;
	const documents = rawDocs ? parseTqmsVehicleDocumentsResponse(rawDocs) : [];
	return {
		vehicleNumber,
		details: mergeTqmsVehicleDetailsWithDocuments(baseDetails, documents),
	};
}

function normalizePlateKey(plate: string): string {
	return plate.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

export async function fetchBatchTqmsVehicleCompliance(
	vehicleNumbers: readonly string[],
	documentType: BatchComplianceDocumentType,
	signal?: AbortSignal,
): Promise<Map<string, TqmsVehicleDetails> | null> {
	const requested = Array.from(new Set(
		vehicleNumbers
			.map((plate) => plate.trim())
			.filter((plate) => Boolean(plate) && !/[/\\]/u.test(plate)),
	)).slice(0, 50);

	if (requested.length === 0) {
		return new Map();
	}

	const requestedByNormalized = new Map(requested.map((plate) => [normalizePlateKey(plate), plate]));

	let payload: unknown;
	try {
		payload = await apiClient.post<unknown>(
			endpoints.tqms.batchCompliance,
			{ vehicleNumbers: requested, documentType },
			{ signal },
		);
	} catch (error) {
		if (isApiError(error) && (error.status === 404 || error.status === 405 || error.status === 501)) {
			return null;
		}
		if (error instanceof Error && /Request failed \((?:404|405|501)\)/iu.test(error.message)) {
			return null;
		}
		throw error;
	}

	const result = new Map<string, TqmsVehicleDetails>();
	const parsed = parseJsonIfString(payload);
	const root = asRecord(parsed);
	const unwrapped = asRecord(parseJsonIfString(root?.data ?? root?.Data)) ?? root;

	const candidates: Array<{ raw: unknown; fallbackPlate?: string }> = [];
	if (Array.isArray(parsed)) {
		for (const item of parsed) candidates.push({ raw: item });
	} else if (unwrapped) {
		const arrayCandidate = unwrapped.items ?? unwrapped.results ?? unwrapped.rows ?? unwrapped.vehicles ?? unwrapped.data ?? unwrapped.Data;
		if (Array.isArray(arrayCandidate)) {
			for (const item of arrayCandidate) candidates.push({ raw: item });
		} else {
			const mapCandidate = asRecord(unwrapped.complianceByVehicle ?? unwrapped.results ?? unwrapped.items ?? unwrapped.vehicles);
			if (mapCandidate) {
				for (const [plateKey, item] of Object.entries(mapCandidate)) {
					candidates.push({ raw: item, fallbackPlate: plateKey });
				}
			}
		}
	}

	for (const { raw, fallbackPlate } of candidates) {
		const normalized = normalizeBatchItemDetails(raw, fallbackPlate);
		if (!normalized) continue;
		const canonicalKey = requestedByNormalized.get(normalizePlateKey(normalized.vehicleNumber)) ?? normalized.vehicleNumber;
		result.set(canonicalKey, normalized.details);
	}

	return result;
}

export async function getTqmsVehicleDocuments(
	vehicleNumber: string,
	signal?: AbortSignal,
): Promise<TqmsVehicleDocument[]> {
	const normalizedVehicleNumber = vehicleNumber.trim();
	if (!normalizedVehicleNumber) {
		return [];
	}

	const payload = await apiClient.get<unknown>(
		endpoints.tqms.vehicleDocuments(normalizedVehicleNumber),
		{ signal },
	);
	return parseTqmsVehicleDocumentsResponse(payload);
}

export async function getTqmsVehicleDetails(
	vehicleNumber: string,
	signal?: AbortSignal,
): Promise<TqmsVehicleDetails> {
	const normalizedVehicleNumber = vehicleNumber.trim();
	if (!normalizedVehicleNumber) {
		throw new Error('Vehicle number is required to load TQMS vehicle details.');
	}

	const [detailsResult, documentsResult] = await Promise.allSettled([
		apiClient.get<unknown>(
			endpoints.tqms.vehicleDetails(normalizedVehicleNumber),
			{ signal },
		),
		getTqmsVehicleDocuments(normalizedVehicleNumber, signal),
	]);

	if (detailsResult.status === 'rejected') {
		throw detailsResult.reason;
	}

	const details = parseTqmsVehicleDetailsResponse(detailsResult.value);
	const fetchedDocs = documentsResult.status === 'fulfilled' ? documentsResult.value : [];
	const detailsRec = details as Record<string, unknown>;
	const rawEmbeddedDocs = details.Documents
		?? detailsRec.documents
		?? detailsRec.vehicleDocuments
		?? detailsRec.VehicleDocuments;
	const embeddedDocs = rawEmbeddedDocs ? parseTqmsVehicleDocumentsResponse(rawEmbeddedDocs) : [];
	const documents = fetchedDocs.length > 0 ? fetchedDocs : embeddedDocs;
	return mergeTqmsVehicleDetailsWithDocuments(details, documents);
}
