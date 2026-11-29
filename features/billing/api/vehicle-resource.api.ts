import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import type { BillingVehicle } from '@/features/billing/model/types';
import type { VehiclePhoneUpdateInput } from '@/features/billing/schemas/vehicle-phone-update.schema';
import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import {
	buildMetadataWithAttachments,
	extractResourceAttachments,
	type StoredFileReference,
} from '@/shared/files';

export type VehicleResourceDocument = {
	id: string;
	resource: Record<string, unknown>;
	innerContent: Record<string, unknown>;
	externalContent: Record<string, unknown>;
};

export const VEHICLE_MANAGEMENT_TAGS = ['swoyam', 'sangh'] as const;
export type VehicleManagementTag = (typeof VEHICLE_MANAGEMENT_TAGS)[number];

export type VehicleDisplacementInput = {
	isDisplaced: boolean;
	reason?: string;
	performedBy?: string | null;
	taggedAt?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? value as Record<string, unknown>
		: null;
}

function unwrapResource(value: unknown): unknown {
	let current = value;
	for (let depth = 0; depth < 6; depth += 1) {
		const record = asRecord(current);
		if (!record) return current;
		if (record.resource_name === 'VehicleResource' || record.resourceName === 'VehicleResource') return current;
		const nested = record.data ?? record.Data ?? record.result ?? record.Result
			?? record.resource ?? record.Resource ?? record.item ?? record.Item;
		if (nested === undefined) return current;
		current = nested;
	}
	return current;
}

function parseExternalContent(value: unknown): Record<string, unknown> {
	if (value === undefined || value === null) return {};
	if (typeof value === 'string') {
		try {
			const parsed = asRecord(JSON.parse(value));
			if (parsed) return parsed;
		} catch {
			// A non-JSON external_content value cannot safely be merged.
		}
		throw new Error('VehicleResource external_content is not a valid object.');
	}
	const record = asRecord(value);
	if (!record) throw new Error('VehicleResource external_content is not an object.');
	return record;
}

function getResourceCreatedAt(value: unknown): number | null {
	const root = asRecord(unwrapResource(value));
	if (!root) return null;
	const innerContent = asRecord(root.inner_content ?? root.innerContent);
	const externalContent = parseExternalContent(root.external_content ?? root.externalContent);
	const createdAt = root.createdTime ?? root.createdAt ?? root.created_at
		?? innerContent?.createdTime ?? innerContent?.createdAt ?? innerContent?.created_at
		?? externalContent?.createdTime ?? externalContent?.createdAt ?? externalContent?.created_at;
	if (typeof createdAt !== 'string' && typeof createdAt !== 'number') return null;
	const timestamp = Date.parse(String(createdAt));
	return Number.isNaN(timestamp) ? null : timestamp;
}

export function selectLatestVehicleResource(values: unknown[]): unknown | null {
	if (values.length === 1) return values[0];
	const ranked = values.map((value) => {
		const root = asRecord(unwrapResource(value));
		const id = String(root?.id ?? '').trim();
		const numericId = /^\d+$/u.test(id) ? Number(id) : null;
		return { value, createdAt: getResourceCreatedAt(value), numericId };
	});
	ranked.sort((left, right) => {
		if (left.createdAt !== null || right.createdAt !== null) {
			if (left.createdAt === null) return 1;
			if (right.createdAt === null) return -1;
			if (left.createdAt !== right.createdAt) return right.createdAt - left.createdAt;
		}
		if (left.numericId !== null && right.numericId !== null && left.numericId !== right.numericId) {
			return right.numericId - left.numericId;
		}
		return 0;
	});
	const [latest, next] = ranked;
	if (latest.createdAt === next.createdAt
		&& (latest.numericId === null || next.numericId === null || latest.numericId === next.numericId)) {
		return null;
	}
	return latest.value;
}

function extractResourceRows(payload: unknown): unknown[] {
	if (Array.isArray(payload)) return payload.flatMap(extractResourceRows);
	const record = asRecord(payload);
	if (!record) return [];
	if (record.resource_name === 'VehicleResource' || record.resourceName === 'VehicleResource') {
		return [record];
	}
	for (const key of ['items', 'Items', 'records', 'Records', 'resources', 'Resources', 'data', 'Data', 'result', 'Result']) {
		const nested = record[key];
		if (Array.isArray(nested)) return nested.flatMap(extractResourceRows);
		if (asRecord(nested)) {
			const rows = extractResourceRows(nested);
			if (rows.length) return rows;
		}
	}
	if (asRecord(record.inner_content ?? record.innerContent)) return [record];
	return [];
}

export async function readVehicleResource(
	vehicleId: string,
	vehicleNumber: string,
): Promise<VehicleResourceDocument> {
	const requestedVehicleId = vehicleId.trim();
	const query = vehicleNumber.trim();
	if (!requestedVehicleId && !query) {
		throw new Error('A TQMS VehicleId or vehicle number is required to read VehicleResource.');
	}

	const readMatches = async (field: string, value: string): Promise<unknown[]> => {
		try {
			const payload = await apiClient.get<unknown>(
				endpoints.resources.vehicle.search(field, value, 'all'),
			);
			return extractResourceRows(payload);
		} catch (error) {
			if (error instanceof Error
				&& /Request failed \(404\).*No resources found for search query/iu.test(error.message)) {
				return [];
			}
			throw error;
		}
	};
	const getInnerContent = (value: unknown) => {
		const candidate = asRecord(unwrapResource(value));
		return asRecord(candidate?.inner_content ?? candidate?.innerContent);
	};
	const getVehicleId = (value: unknown) => String(getInnerContent(value)?.VehicleId ?? '').trim();
	const normalizeVehicleNumber = (value: unknown) => String(value ?? '')
		.toLowerCase()
		.replace(/[^a-z0-9]/gu, '');
	const resolveCandidates = (idMatches: unknown[], numberMatches: unknown[]) => {
		const matchingBoth = requestedVehicleId
			? numberMatches.filter((value) => getVehicleId(value) === requestedVehicleId)
			: [];
		if (idMatches.length > 0) {
			const latestById = selectLatestVehicleResource(idMatches);
			if (latestById) return [latestById];
			if (matchingBoth.length === 1) return matchingBoth;
			throw new Error('Could not determine the current VehicleResource from its history records.');
		}
		if (matchingBoth.length > 0) {
			const latestMatchingBoth = selectLatestVehicleResource(matchingBoth);
			if (latestMatchingBoth) return [latestMatchingBoth];
			throw new Error('Could not determine the current VehicleResource from its history records.');
		}
		if (numberMatches.length === 0) return idMatches;
		if (numberMatches.length === 1) return numberMatches;
		const numberMatchVehicleIds = numberMatches.map(getVehicleId);
		if (numberMatchVehicleIds[0]
			&& numberMatchVehicleIds.every((candidateId) => candidateId === numberMatchVehicleIds[0])) {
			const latestByNumber = selectLatestVehicleResource(numberMatches);
			if (latestByNumber) return [latestByNumber];
			throw new Error('Could not determine the current VehicleResource from its history records.');
		}
		return idMatches.length > 0 ? idMatches : numberMatches;
	};

	let idMatches: unknown[] = [];
	if (requestedVehicleId) {
		idMatches = (await readMatches('VehicleId', requestedVehicleId))
			.filter((value) => getVehicleId(value) === requestedVehicleId);
	}

	let matches = idMatches;
	if (idMatches.length !== 1 && query) {
		const normalizedQuery = normalizeVehicleNumber(query);
		const numberMatches = (await readMatches('VehicleNumber', query)).filter((value) => {
			const content = getInnerContent(value);
			return normalizeVehicleNumber(content?.VehicleNumber ?? content?.NormalizedVehicleNumber)
				=== normalizedQuery;
		});
		matches = resolveCandidates(idMatches, numberMatches);
	}

	if (matches.length === 0) {
		let resources: unknown[] = [];
		try {
			const payload = await apiClient.get<unknown>(endpoints.resources.vehicle.list());
			resources = extractResourceRows(payload);
		} catch (error) {
			if (!(error instanceof Error
				&& /Request failed \(404\).*No resources found/iu.test(error.message))) {
				throw error;
			}
		}
		idMatches = requestedVehicleId
			? resources.filter((value) => getVehicleId(value) === requestedVehicleId)
			: [];
		const normalizedQuery = normalizeVehicleNumber(query);
		const numberMatches = query
			? resources.filter((value) => {
				const content = getInnerContent(value);
				return normalizeVehicleNumber(content?.VehicleNumber ?? content?.NormalizedVehicleNumber)
					=== normalizedQuery;
			})
			: [];
		matches = resolveCandidates(idMatches, numberMatches);
	}

	if (matches.length === 0) {
		const identity = requestedVehicleId
			? `TQMS VehicleId ${requestedVehicleId}`
			: `vehicle number ${query}`;
		throw new Error(`No VehicleResource was found for ${identity}${query ? ` or vehicle number ${query}` : ''}.`);
	}
	if (matches.length > 1) {
		throw new Error(`Multiple VehicleResource records matched ${requestedVehicleId || query}; refusing to update an ambiguous vehicle.`);
	}
	const root = asRecord(unwrapResource(matches[0]));
	const innerContent = asRecord(root?.inner_content ?? root?.innerContent);
	const tqmsVehicleId = String(innerContent?.VehicleId ?? '').trim();
	if (!root || !innerContent) throw new Error(`VehicleResource for ${requestedVehicleId || query} is missing inner_content.`);
	if (!tqmsVehicleId) throw new Error(`VehicleResource for ${requestedVehicleId || query} is missing its TQMS VehicleId.`);
	if ((root.resource_name ?? root.resourceName) !== undefined
		&& (root.resource_name ?? root.resourceName) !== 'VehicleResource') {
		throw new Error(`VehicleResource lookup for ${tqmsVehicleId} returned another resource type.`);
	}
	const resourceId = String(root.id ?? '').trim();
	if (!resourceId) {
		throw new Error(`VehicleResource for TQMS VehicleId ${tqmsVehicleId} is missing its resource id.`);
	}
	return {
		id: resourceId,
		resource: root,
		innerContent,
		externalContent: parseExternalContent(root.external_content ?? root.externalContent),
	};
}

export async function findVehicleResource(
	vehicleId: string,
	vehicleNumber: string,
): Promise<VehicleResourceDocument | null> {
	try {
		return await readVehicleResource(vehicleId, vehicleNumber);
	} catch (error) {
		if (
			error instanceof Error &&
			(error.message.includes('No VehicleResource was found') ||
				/Request failed \(404\).*No resources found/iu.test(error.message))
		) {
			return null;
		}
		throw error;
	}
}

function extractCreatedResourceId(value: unknown): string | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const record = value as Record<string, unknown>;
	for (const key of ['id', 'Id', 'ID', 'resourceId', 'resource_id', 'ResourceId']) {
		const id = record[key];
		if (typeof id === 'string' || typeof id === 'number') {
			const normalized = String(id).trim();
			if (normalized) return normalized;
		}
	}
	for (const key of ['data', 'Data', 'result', 'Result', 'resource', 'Resource', 'record', 'Record']) {
		const nestedId = extractCreatedResourceId(record[key]);
		if (nestedId) return nestedId;
	}
	return null;
}

export async function createVehicleResource(vehicle: BillingVehicle): Promise<string | null> {
	if (!vehicle.tqmsVehicleId.trim()) {
		throw new Error('A TQMS VehicleId is required to create VehicleResource.');
	}
	const existingMetadata = asRecord(vehicle.resourceContent?.metadata) ?? {};
	const smsPhone = (vehicle.smsPhone ?? '').trim();
	const mainPhone = (vehicle.phone ?? '').trim();
	const hasCustomSmsPhone = Boolean(smsPhone && smsPhone !== mainPhone);
	const metadata = hasCustomSmsPhone
		? buildSmsPhoneMetadata(existingMetadata, smsPhone, mainPhone)
		: undefined;
	const response = await apiClient.post<unknown>(endpoints.resources.vehicle.create(), {
		resource_name: 'VehicleResource',
		inner_content: {
			...vehicle.resourceContent,
			VehicleId: vehicle.tqmsVehicleId,
			VehicleNumber: vehicle.vehicleNumber,
			VehicleType: vehicle.vehicleType,
			...(vehicle.tqmsVehicleTypeId ? { VehicleTypeId: vehicle.tqmsVehicleTypeId } : {}),
			...(metadata ? { metadata } : {}),
		},
		external_content: null,
	});
	return extractCreatedResourceId(response);
}

export async function ensureVehicleResourceId(vehicle: BillingVehicle): Promise<string | undefined> {
	const directId = vehicle.vehicleResourceId?.trim();
	if (directId) return directId;

	const existing = await findVehicleResource(vehicle.tqmsVehicleId, vehicle.vehicleNumber);
	const existingId = existing?.id?.trim();
	if (existingId) return existingId;

	if (!vehicle.tqmsVehicleId.trim()) return undefined;

	const createdId = await createVehicleResource(vehicle);
	if (createdId?.trim()) return createdId.trim();

	const refetched = await findVehicleResource(vehicle.tqmsVehicleId, vehicle.vehicleNumber);
	return refetched?.id?.trim() || undefined;
}

function resourceIdValue(value: string): string | number {
	return /^\d+$/u.test(value) ? Number(value) : value;
}

export async function updateVehicleResource(
	resource: VehicleResourceDocument,
	innerContent: Record<string, unknown>,
	externalContent: Record<string, unknown>,
): Promise<void> {
	const id = resource.id.trim();
	if (!id) throw new Error('A VehicleResource resource id is required to update VehicleResource.');
	await apiClient.put<void>(
		endpoints.resources.vehicle.update(id),
		{
			...resource.resource,
			id: resourceIdValue(id),
			resource_name: 'VehicleResource',
			inner_content: innerContent,
			external_content: externalContent,
		},
	);
}

export function buildSmsPhoneMetadata(
	metadata: Record<string, unknown>,
	smsPhone: string,
	mainOwnerPhone = '',
): Record<string, unknown> {
	const nextPhone = (smsPhone ?? '').trim();
	const basePhone = (mainOwnerPhone ?? '').trim();
	const currentTags = getMetadataTags(metadata).filter(
		(tag) => !tag.toLocaleLowerCase().startsWith('sms:'),
	);
	const nextTags = nextPhone && nextPhone !== basePhone
		? [...currentTags, `sms:${nextPhone}`]
		: currentTags;

	return {
		...metadata,
		smsPhone: nextPhone,
		tags: [...new Set(nextTags)],
	};
}

export async function readActiveVehicleSmsPhone(
	vehicleId: string,
	vehicleNumber: string,
): Promise<string> {
	const resource = await readVehicleResource(vehicleId, vehicleNumber);
	const innerMetadata = asRecord(resource.innerContent.metadata);
	const resourceMetadata = asRecord(resource.resource.metadata);
	const externalMetadata = asRecord(resource.externalContent.metadata);

	const savedSmsPhone = innerMetadata?.smsPhone
		?? resourceMetadata?.smsPhone
		?? externalMetadata?.smsPhone
		?? resource.externalContent.smsPhone;
	if ((typeof savedSmsPhone === 'string' || typeof savedSmsPhone === 'number')
		&& String(savedSmsPhone).trim()) {
		return String(savedSmsPhone).trim();
	}

	for (const tags of [
		innerMetadata?.tags,
		resourceMetadata?.tags,
		externalMetadata?.tags,
		resource.innerContent.tags,
	]) {
		if (!Array.isArray(tags)) continue;
		const taggedPhone = tags
			.filter((tag): tag is string => typeof tag === 'string')
			.map((tag) => tag.trim())
			.find((tag) => tag.toLocaleLowerCase().startsWith('sms:'))
			?.slice(4)
			.trim();
		if (taggedPhone) return taggedPhone;
	}

	return resolveTqmsVehicleOwners(
		resource.innerContent.Owners ?? resource.innerContent.owners,
	).phone;
}

export async function updateVehicleSmsPhone(
	vehicle: BillingVehicle,
	input: VehiclePhoneUpdateInput,
): Promise<void> {
	const resource = await readVehicleResource(vehicle.tqmsVehicleId, vehicle.vehicleNumber);
	const metadata = getVehicleMetadata(resource);
	const ownersRaw = resource.innerContent.Owners ?? resource.innerContent.owners;
	const firstOwner = Array.isArray(ownersRaw) ? asRecord(ownersRaw[0]) : null;
	const rawFirstOwnerPhone = firstOwner?.Phone ?? firstOwner?.phone;
	const firstOwnerPhone = typeof rawFirstOwnerPhone === 'string' || typeof rawFirstOwnerPhone === 'number'
		? String(rawFirstOwnerPhone).trim()
		: '';
	const mainOwnerPhone = firstOwnerPhone || (vehicle.phone ?? '').trim();

	await updateVehicleResource(
		resource,
		{
			...resource.innerContent,
			metadata: buildSmsPhoneMetadata(metadata, input.phone, mainOwnerPhone),
		},
		resource.externalContent,
	);
}

function getVehicleMetadata(resource: VehicleResourceDocument): Record<string, unknown> {
	return {
		...(Array.isArray(resource.innerContent.tags) ? { tags: resource.innerContent.tags } : {}),
		...asRecord(resource.externalContent.metadata),
		...asRecord(resource.resource.metadata),
		...asRecord(resource.innerContent.metadata),
	};
}

function getMetadataTags(metadata: Record<string, unknown>): string[] {
	const tags = metadata.tags ?? [];
	if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')) {
		throw new Error('VehicleResource metadata.tags must be a list of strings.');
	}
	return tags.map((tag) => tag.trim()).filter(Boolean);
}

export async function readVehicleManagementTags(vehicle: BillingVehicle): Promise<VehicleManagementTag[]> {
	const resource = await readVehicleResource(vehicle.tqmsVehicleId, vehicle.vehicleNumber);
	const tags = new Set(getMetadataTags(getVehicleMetadata(resource)).map((tag) => tag.toLowerCase()));
	return VEHICLE_MANAGEMENT_TAGS.filter((tag) => tags.has(tag));
}

export async function updateVehicleManagementTags(
	vehicle: BillingVehicle,
	managementTags: VehicleManagementTag[],
): Promise<void> {
	const resource = await readVehicleResource(vehicle.tqmsVehicleId, vehicle.vehicleNumber);
	const metadata = getVehicleMetadata(resource);
	const currentTags = getMetadataTags(metadata);
	const managedTagSet = new Set<string>(VEHICLE_MANAGEMENT_TAGS);
	const nextTags = [
		...currentTags.filter((tag) => !managedTagSet.has(tag.toLowerCase())),
		...VEHICLE_MANAGEMENT_TAGS.filter((tag) => managementTags.includes(tag)),
	];
	await updateVehicleResource(
		resource,
		{
			...resource.innerContent,
			metadata: {
				...metadata,
				tags: [...new Set(nextTags)],
			},
		},
		resource.externalContent,
	);
}

export async function updateVehicleDisplacement(
	vehicleId: string,
	vehicleNumber: string,
	input: VehicleDisplacementInput,
): Promise<void> {
	if (input.isDisplaced && !input.reason?.trim()) {
		throw new Error('विस्थापितको कारण लेख्नुहोस्।');
	}
	const resource = await readVehicleResource(vehicleId, vehicleNumber);
	const metadata = {
		...(Array.isArray(resource.innerContent.tags) ? { tags: resource.innerContent.tags } : {}),
		...asRecord(resource.externalContent.metadata),
		...asRecord(resource.resource.metadata),
		...asRecord(resource.innerContent.metadata),
	};
	const tags = metadata.tags ?? [];
	if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')) {
		throw new Error('VehicleResource metadata.tags must be a list of strings.');
	}
	const currentTags = tags.map((tag) => tag.trim()).filter(Boolean);
	const tagsWithoutDisplaced = currentTags.filter((tag) => tag.toLocaleLowerCase() !== 'displaced');
	const nextTags = input.isDisplaced
		? [...tagsWithoutDisplaced, 'displaced']
		: tagsWithoutDisplaced;
	const nextMetadata: Record<string, unknown> = {
		...metadata,
		tags: [...new Set(nextTags)],
		isDisplaced: input.isDisplaced,
	};

	if (input.isDisplaced) {
		nextMetadata.displacedReason = input.reason?.trim() ?? '';
		nextMetadata.displacedAt = input.taggedAt ?? new Date().toISOString();
		nextMetadata.displacedBy = input.performedBy?.trim() || null;
	} else {
		delete nextMetadata.displacedReason;
		delete nextMetadata.displacedAt;
		delete nextMetadata.displacedBy;
	}

	await updateVehicleResource(
		resource,
		{
			...resource.innerContent,
			metadata: nextMetadata,
		},
		resource.externalContent,
	);
}

export async function readVehicleAttachments(
	vehicleId: string,
	vehicleNumber: string,
): Promise<StoredFileReference[]> {
	const resource = await readVehicleResource(vehicleId, vehicleNumber);
	return extractResourceAttachments(getVehicleMetadata(resource), 'attachments');
}

export async function updateVehicleAttachments(
	vehicleId: string,
	vehicleNumber: string,
	attachments: readonly StoredFileReference[],
): Promise<void> {
	const resource = await readVehicleResource(vehicleId, vehicleNumber);
	const metadata = getVehicleMetadata(resource);
	await updateVehicleResource(
		resource,
		{
			...resource.innerContent,
			metadata: buildMetadataWithAttachments(metadata, attachments, 'attachments'),
		},
		resource.externalContent,
	);
}

export async function readVehicleInsuranceAttachments(
	vehicleId: string,
	vehicleNumber: string,
): Promise<StoredFileReference[]> {
	const resource = await readVehicleResource(vehicleId, vehicleNumber);
	return extractResourceAttachments(getVehicleMetadata(resource), 'insuranceAttachments');
}

export async function updateVehicleInsuranceAttachments(
	vehicleId: string,
	vehicleNumber: string,
	attachments: readonly StoredFileReference[],
): Promise<void> {
	const resource = await readVehicleResource(vehicleId, vehicleNumber);
	const metadata = getVehicleMetadata(resource);
	await updateVehicleResource(
		resource,
		{
			...resource.innerContent,
			metadata: buildMetadataWithAttachments(metadata, attachments, 'insuranceAttachments'),
		},
		resource.externalContent,
	);
}
