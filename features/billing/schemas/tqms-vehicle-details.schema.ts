import { z } from 'zod';

const dateValueSchema = z.union([z.string(), z.number()]).nullish();

const bsAdDateSchema = z.object({
	Bs: dateValueSchema,
	bs: dateValueSchema,
	Ad: dateValueSchema,
	ad: dateValueSchema,
}).passthrough();

const datePeriodSchema = z.object({
	StartBs: dateValueSchema,
	StartAd: dateValueSchema,
	ExpiryBs: dateValueSchema,
	ExpiryAd: dateValueSchema,
	DownloadUrl: z.string().nullish(),
}).passthrough();

export const tqmsVehicleDocumentSchema = z.object({
	DocumentId: z.union([z.string(), z.number()]).nullish(),
	documentId: z.union([z.string(), z.number()]).nullish(),
	Type: z.string().nullish(),
	DocumentType: z.string().nullish(),
	type: z.string().nullish(),
	documentType: z.string().nullish(),
	Issued: bsAdDateSchema.nullish(),
	issued: bsAdDateSchema.nullish(),
	Expires: bsAdDateSchema.nullish(),
	expires: bsAdDateSchema.nullish(),
	DownloadUrl: z.string().nullish(),
	downloadUrl: z.string().nullish(),
	Checksum: z.string().nullish(),
}).passthrough();

export type TqmsVehicleDocument = z.infer<typeof tqmsVehicleDocumentSchema>;

const vehicleDetailsDataSchema = z.object({
	VehicleId: z.union([z.string(), z.number()]).nullish(),
	VehicleNumber: z.string().nullish(),
	Registration: z.object({
		Registered: bsAdDateSchema.nullish(),
		Status: z.string().nullish(),
	}).passthrough().nullish(),
	Compliance: z.object({
		Insurance: z.object({
			Company: z.string().nullish(),
			PolicyNumber: z.string().nullish(),
			PolicyType: z.string().nullish(),
			StartBs: dateValueSchema,
			StartAd: dateValueSchema,
			ExpiryBs: dateValueSchema,
			ExpiryAd: dateValueSchema,
			DownloadUrl: z.string().nullish(),
		}).passthrough().nullish(),
		CheckPass: datePeriodSchema.nullish(),
		RoutePermit: z.object({
			Route: z.string().nullish(),
			StartBs: dateValueSchema,
			StartAd: dateValueSchema,
			ExpiryBs: dateValueSchema,
			ExpiryAd: dateValueSchema,
			DownloadUrl: z.string().nullish(),
		}).passthrough().nullish(),
		Bluebook: datePeriodSchema.nullish(),
		BlueBook: datePeriodSchema.nullish(),
	}).passthrough().nullish(),
	Bluebook: datePeriodSchema.nullish(),
	BlueBook: datePeriodSchema.nullish(),
	Documents: z.array(tqmsVehicleDocumentSchema).optional(),
	documents: z.array(tqmsVehicleDocumentSchema).optional(),
	VehicleDocuments: z.array(tqmsVehicleDocumentSchema).optional(),
	vehicleDocuments: z.array(tqmsVehicleDocumentSchema).optional(),
	Metadata: z.object({
		LastSyncedAt: z.string().nullish(),
		SourceSystem: z.string().nullish(),
	}).passthrough().nullish(),
}).passthrough();

const vehicleDetailsResponseSchema = z.object({
	Code: z.union([z.string(), z.number()]).optional(),
	Message: z.string().optional(),
	Data: vehicleDetailsDataSchema,
}).passthrough();

export type TqmsVehicleDetails = z.infer<typeof vehicleDetailsDataSchema>;

export function parseTqmsVehicleDetailsResponse(payload: unknown): TqmsVehicleDetails {
	const result = vehicleDetailsResponseSchema.safeParse(payload);
	if (!result.success) {
		throw new Error('TQMS returned vehicle details in an unsupported format.');
	}

	return result.data.Data;
}

function extractRawDocumentsList(source: unknown): unknown[] | null {
	if (Array.isArray(source)) return source;
	if (!source || typeof source !== 'object') return null;
	const rec = source as Record<string, unknown>;
	for (const key of ['Documents', 'documents', 'Items', 'items', 'VehicleDocuments', 'vehicleDocuments']) {
		if (Array.isArray(rec[key])) return rec[key] as unknown[];
	}
	return null;
}

export function parseTqmsVehicleDocumentsResponse(payload: unknown): TqmsVehicleDocument[] {
	const rawList = Array.isArray(payload)
		? payload
		: payload && typeof payload === 'object'
			? (() => {
				const top = payload as Record<string, unknown>;
				const direct = extractRawDocumentsList(top);
				if (direct) return direct;
				const topData = top.Data ?? top.data;
				if (Array.isArray(topData)) return topData;
				if (topData && typeof topData === 'object') {
					const dataList = extractRawDocumentsList(topData);
					if (dataList) return dataList;
					const innerData = (topData as Record<string, unknown>).Data ?? (topData as Record<string, unknown>).data;
					if (Array.isArray(innerData)) return innerData;
					return extractRawDocumentsList(innerData);
				}
				return null;
			})()
			: null;

	if (!rawList) return [];

	return rawList.flatMap((entry) => {
		const parsed = tqmsVehicleDocumentSchema.safeParse(entry);
		return parsed.success ? [parsed.data] : [];
	});
}
