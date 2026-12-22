import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import type { SimilarPhysicalVehicleCandidate } from '@/features/vehicle/identity/utils/vehicle-identity-matcher';
import type {
	OwnerChangeType,
	ReconciliationFieldDiff,
	ReconciliationOption,
} from '../types/reconciliation.types';

export type EvaluateReconciliationStatus =
	| 'MATCHED'
	| 'NEW_VEHICLE'
	| 'RECONCILIATION_REQUIRED'
	| 'IDENTITY_LINK_REQUIRED'
	| 'BLACKLISTED';

export interface EvaluateReconciliationRequest {
	vehicleNumber: string;
	tqmsVehicleId?: string;
	tqmsSnapshot?: Record<string, unknown>;
	tqmsSnapshotFetchedAt?: string;
	includeReceipts?: boolean;
	receiptsLimit?: number;
	includeSimilarCandidates?: boolean;
	includeRouteDetails?: boolean;
}

export interface EvaluateReconciliationPermissions {
	canReconcile: boolean;
	canConfirmNumberChange: boolean;
	canChangeOwner: boolean;
	missingPermissions: string[];
}

export interface EvaluateReconciliationBlacklist {
	isBlacklisted: boolean;
	reason: string | null;
	matchedVia: string | null;
}

export interface EvaluateReconciliationRoutePermit {
	route: string;
	expiryBs?: string | null;
	expiryAd?: string | null;
	cached?: boolean;
}

export interface EvaluateReconciliationResponse {
	success: boolean;
	status: EvaluateReconciliationStatus;
	vehicleUid: string | null;
	vehicleResourceId: string | null;
	version: number | null;
	hasBillingHistory: boolean;
	tqmsFingerprint: string | null;
	confirmedFingerprint: string | null;
	isDeferredForCurrentTqms: boolean;
	blacklist: EvaluateReconciliationBlacklist;
	permissions: EvaluateReconciliationPermissions;
	requiresVehicleDecision: boolean;
	requiresOwnerDecision: boolean;
	diffs: ReconciliationFieldDiff[];
	billingVehicle: BillingVehicle | null;
	tqmsVehicle: BillingVehicle | null;
	similarCandidates: SimilarPhysicalVehicleCandidate[];
	routePermit: EvaluateReconciliationRoutePermit | null;
	raw: Record<string, unknown>;
}

export interface CommitReconciliationRequest {
	vehicleResourceId: string;
	expectedVersion: number;
	tqmsFingerprint: string;
	decision: Exclude<ReconciliationOption, 'CREATE_NEW_MEMBER'>;
	ownerChangeType: OwnerChangeType | null;
	reason: string;
	tqmsSnapshot: Record<string, unknown>;
}

export interface CommitReconciliationResponse {
	success: boolean;
	version: number | null;
	vehicleUid: string | null;
	vehicleResourceId: string | null;
	billingVehicle: BillingVehicle | null;
	historyRecordId: string | null;
	auditTrailId: string | null;
}

export class ReconciliationConflictError extends Error {
	readonly status = 409;
	readonly currentVersion: number | null;
	readonly latestEvaluation: EvaluateReconciliationResponse | null;

	constructor(
		message: string,
		options?: {
			currentVersion?: number | null;
			latestEvaluation?: EvaluateReconciliationResponse | null;
		},
	) {
		super(message);
		this.name = 'ReconciliationConflictError';
		this.currentVersion = options?.currentVersion ?? null;
		this.latestEvaluation = options?.latestEvaluation ?? null;
	}
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? value as JsonRecord
		: null;
}

function asText(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	return '';
}

function asNumber(value: unknown): number | null {
	if (typeof value === 'number' && Number.isFinite(value)) return value;
	if (typeof value === 'string' && value.trim()) {
		const parsed = Number(value.trim());
		if (Number.isFinite(parsed)) return parsed;
	}
	return null;
}

function asStringArray(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return Array.from(new Set(
		value
			.map((item) => (typeof item === 'string' ? item.trim() : ''))
			.filter(Boolean),
	));
}

function extractSmsPhoneFromTags(tagsRaw: unknown): string {
	if (!Array.isArray(tagsRaw)) return '';
	for (const raw of tagsRaw) {
		if (typeof raw !== 'string') continue;
		const trimmed = raw.trim();
		if (trimmed.toLocaleLowerCase().startsWith('sms:')) {
			const candidate = trimmed.slice(4).trim();
			if (candidate) return candidate;
		}
	}
	return '';
}

function extractManagementTagsFromContent(
	rawVehicle: JsonRecord,
	resourceContent: JsonRecord,
): string[] {
	const direct = asStringArray(rawVehicle.managementTags);
	if (direct.length > 0) return direct;

	const meta = asRecord(resourceContent.metadata);
	const metaTags = asStringArray(meta?.tags);
	const filtered = metaTags.filter((tag) => {
		const lower = tag.toLowerCase();
		return lower === 'swoyam' || lower === 'sangh';
	});
	return filtered.slice(0, 1);
}

export function unwrapV2ResponsePayload(payload: unknown): JsonRecord {
	const root = asRecord(payload);
	if (!root) {
		throw new Error('Invalid JSON object received from V2 reconciliation endpoint.');
	}
	const nested = asRecord(root.data ?? root.Data ?? root.result ?? root.Result);
	if (nested && ('status' in nested || 'vehicleResourceId' in nested || 'billingVehicle' in nested || 'success' in nested)) {
		return nested;
	}
	return root;
}

export function mapEvaluatedVehicleToBillingVehicle(
	rawVehicleValue: unknown,
	fallbackVehicle?: BillingVehicle | null,
	fallbackSmsPhone = '',
): BillingVehicle | null {
	const raw = asRecord(rawVehicleValue);
	if (!raw) return null;

	const rawResourceContent = asRecord(raw.resourceContent) ?? asRecord(raw.resource_content) ?? {};
	const resourceContent: JsonRecord = {
		...(fallbackVehicle?.resourceContent ?? {}),
		...rawResourceContent,
	};

	const rawOwners = resourceContent.Owners ?? resourceContent.owners;
	const hasOwnersList = Array.isArray(rawOwners) && rawOwners.length > 0;
	const resolvedOwners = hasOwnersList
		? resolveTqmsVehicleOwners(rawOwners)
		: null;

	const vehicleNumber = asText(raw.vehicleNumber)
		|| asText(resourceContent.VehicleNumber)
		|| fallbackVehicle?.vehicleNumber
		|| '';
	const tqmsVehicleId = asText(raw.tqmsVehicleId)
		|| asText(resourceContent.VehicleId)
		|| fallbackVehicle?.tqmsVehicleId
		|| '';
	const vehicleResourceId = asText(raw.vehicleResourceId)
		|| asText(raw.id)
		|| fallbackVehicle?.vehicleResourceId
		|| '';
	const vehicleUid = asText(raw.vehicleUid) || fallbackVehicle?.vehicleUid || undefined;
	const version = asNumber(raw.version) ?? fallbackVehicle?.vehicleResourceVersion ?? undefined;

	const tqmsSnapshot = asRecord(resourceContent.tqmsSnapshot ?? resourceContent.tqms_snapshot);
	const tqmsVehicleTypeId = asText(raw.tqmsVehicleTypeId)
		|| asText(resourceContent.VehicleTypeId ?? resourceContent.VehicleTypeID ?? resourceContent.TQMSVehicleTypeId)
		|| asText(tqmsSnapshot?.VehicleTypeId ?? tqmsSnapshot?.VehicleTypeID ?? tqmsSnapshot?.TQMSVehicleTypeId)
		|| fallbackVehicle?.tqmsVehicleTypeId
		|| '';
	const vehicleCategoryId = asText(raw.vehicleCategoryId ?? resourceContent.vehicleCategoryId ?? resourceContent.VehicleCategoryId)
		|| asText(tqmsSnapshot?.vehicleCategoryId ?? tqmsSnapshot?.VehicleCategoryId ?? tqmsSnapshot?.vehicle_category_id)
		|| fallbackVehicle?.vehicleCategoryId;
	const vehicleCategoryName = asText(raw.vehicleCategoryName ?? resourceContent.vehicleCategoryName ?? resourceContent.VehicleCategoryName)
		|| asText(
			tqmsSnapshot?.vehicleCategoryName
			?? tqmsSnapshot?.VehicleCategoryName
			?? tqmsSnapshot?.vehicle_category_name
			?? tqmsSnapshot?.billingCategory,
		)
		|| fallbackVehicle?.vehicleCategoryName;

	const metadata = asRecord(resourceContent.metadata);
	const managementTags = extractManagementTagsFromContent(raw, resourceContent);
	const smsFromMeta = asText(metadata?.smsPhone) || extractSmsPhoneFromTags(metadata?.tags);

	const ownerName = resolvedOwners?.ownerName
		|| asText(raw.ownerName)
		|| fallbackVehicle?.ownerName
		|| '';
	const operatorName = resolvedOwners
		? (resolvedOwners.operatorName || undefined)
		: (asText(raw.operatorName) || fallbackVehicle?.operatorName || undefined);
	const phone = resolvedOwners?.phone
		|| asText(raw.phone)
		|| fallbackVehicle?.phone
		|| '';
	const smsPhone = asText(raw.smsPhone)
		|| smsFromMeta
		|| phone
		|| fallbackSmsPhone.trim()
		|| fallbackVehicle?.smsPhone
		|| '';
	const ownerAddress = resolvedOwners?.ownerAddress
		|| asText(raw.ownerAddress)
		|| fallbackVehicle?.ownerAddress
		|| '';
	const branch = resolvedOwners?.branch
		|| asText(raw.branch)
		|| asText(resourceContent.sanghBranch ?? resourceContent.SanghBranch)
		|| fallbackVehicle?.branch
		|| '';

	return {
		id: vehicleResourceId || tqmsVehicleId || vehicleNumber || fallbackVehicle?.id || '',
		...(vehicleResourceId ? { vehicleResourceId, cacheId: fallbackVehicle?.cacheId || vehicleResourceId } : {}),
		...(vehicleUid ? { vehicleUid } : {}),
		...(version !== undefined && version !== null ? { vehicleResourceVersion: version } : {}),
		...(managementTags.length > 0 || Array.isArray(raw.managementTags) ? { managementTags } : {}),
		tqmsVehicleId,
		tqmsVehicleTypeId,
		...(vehicleCategoryId ? { vehicleCategoryId } : {}),
		...(vehicleCategoryName ? { vehicleCategoryName } : {}),
		vehicleNumber,
		vehicleType: asText(raw.vehicleType)
			|| asText(resourceContent.VehicleType)
			|| fallbackVehicle?.vehicleType
			|| 'सवारी प्रकार उपलब्ध छैन',
		ownerName,
		...(operatorName ? { operatorName } : {}),
		...(fallbackVehicle?.route ? { route: fallbackVehicle.route } : {}),
		phone,
		smsPhone,
		ownerAddress,
		branch,
		fiscalYear: fallbackVehicle?.fiscalYear ?? '',
		billingDate: fallbackVehicle?.billingDate ?? '',
		periodStart: fallbackVehicle?.periodStart ?? '',
		periodEnd: fallbackVehicle?.periodEnd ?? '',
		billingMonths: fallbackVehicle?.billingMonths ?? 0,
		company: fallbackVehicle?.company ?? '',
		companyShare: fallbackVehicle?.companyShare ?? '',
		rate: fallbackVehicle?.rate ?? '',
		rateDate: fallbackVehicle?.rateDate ?? '',
		previousPeriod: fallbackVehicle?.previousPeriod ?? '',
		remainingPeriod: fallbackVehicle?.remainingPeriod ?? '',
		resourceContent: {
			...resourceContent,
			...(hasOwnersList ? { Owners: resolvedOwners?.owners ?? rawOwners } : {}),
		},
	};
}

function normalizeDiffs(rawDiffs: unknown): ReconciliationFieldDiff[] {
	if (!Array.isArray(rawDiffs)) return [];
	const diffs: ReconciliationFieldDiff[] = [];
	for (const item of rawDiffs) {
		const rec = asRecord(item);
		if (!rec) continue;
		const key = asText(rec.key);
		if (!key) continue;
		diffs.push({
			key,
			label: asText(rec.label, ) || key,
			billingValue: asText(rec.billingValue),
			tqmsValue: asText(rec.tqmsValue),
			isChanged: rec.isChanged === undefined ? true : Boolean(rec.isChanged),
		});
	}
	return diffs;
}

function normalizeEvaluateStatus(rawStatus: unknown): EvaluateReconciliationStatus {
	const normalized = asText(rawStatus).toUpperCase();
	switch (normalized) {
		case 'NEW_VEHICLE':
		case 'RECONCILIATION_REQUIRED':
		case 'IDENTITY_LINK_REQUIRED':
		case 'BLACKLISTED':
			return normalized;
		default:
			return 'MATCHED';
	}
}

export function mapEvaluatedSimilarCandidates(
	rawCandidates: unknown,
): SimilarPhysicalVehicleCandidate[] {
	if (!Array.isArray(rawCandidates)) return [];
	const mapped: SimilarPhysicalVehicleCandidate[] = [];
	for (const item of rawCandidates) {
		const rec = asRecord(item);
		if (!rec) continue;
		const vehicleId = asText(rec.vehicleId ?? rec.tqmsVehicleId);
		const vehicleNumber = asText(rec.vehicleNumber);
		const resourceId = asText(rec.resourceId ?? rec.vehicleResourceId) || undefined;
		if (!vehicleId && !vehicleNumber && !resourceId) continue;
		const rawSource = asText(rec.source);
		const isBlacklisted = rec.isBlacklisted === true || rawSource === 'blacklist';
		const source = rawSource === 'blacklist' || (!rawSource && isBlacklisted)
			? 'blacklist'
			: 'billing-resource';
		const reasonsFromArray = asStringArray(rec.reasons);
		const matchReason = asText(rec.matchReason ?? rec.match_reason);
		const reasons = Array.from(new Set([
			...reasonsFromArray,
			...(matchReason ? [matchReason] : []),
		]));
		mapped.push({
			key: asText(rec.key) || `${source === 'blacklist' ? 'bl' : 'vr'}:${resourceId || vehicleId}:${vehicleNumber.toLowerCase()}`,
			source,
			isBlacklisted,
			blacklistedReason: asText(rec.blacklistedReason ?? rec.blacklisted_reason) || null,
			vehicleId,
			...(resourceId ? { resourceId } : {}),
			vehicleNumber,
			vehicleType: asText(rec.vehicleType ?? rec.vehicle_type),
			ownerName: asText(rec.ownerName ?? rec.owner_name),
			phone: asText(rec.phone),
			branch: asText(rec.branch ?? rec.branchName ?? rec.sanghBranch),
			score: asNumber(rec.score) ?? 50,
			reasons,
		});
	}
	return mapped;
}

export function parseEvaluateReconciliationResponse(
	payload: unknown,
	fallbackTqmsVehicle?: BillingVehicle | null,
	fallbackSmsPhone = '',
): EvaluateReconciliationResponse {
	const root = unwrapV2ResponsePayload(payload);
	const blacklistRec = asRecord(root.blacklist);
	const permissionsRec = asRecord(root.permissions);
	const routePermitRec = asRecord(root.routePermit);

	const tqmsVehicle = mapEvaluatedVehicleToBillingVehicle(
		root.tqmsVehicle,
		fallbackTqmsVehicle,
		fallbackSmsPhone,
	) ?? fallbackTqmsVehicle ?? null;
	const billingVehicle = mapEvaluatedVehicleToBillingVehicle(
		root.billingVehicle,
		tqmsVehicle,
		fallbackSmsPhone,
	);

	const vehicleResourceId = asText(root.vehicleResourceId)
		|| billingVehicle?.vehicleResourceId
		|| null;
	const vehicleUid = asText(root.vehicleUid)
		|| billingVehicle?.vehicleUid
		|| null;
	const version = asNumber(root.version) ?? billingVehicle?.vehicleResourceVersion ?? null;

	return {
		success: root.success !== false,
		status: normalizeEvaluateStatus(root.status),
		vehicleUid,
		vehicleResourceId,
		version,
		hasBillingHistory: Boolean(root.hasBillingHistory),
		tqmsFingerprint: asText(root.tqmsFingerprint) || null,
		confirmedFingerprint: asText(root.confirmedFingerprint) || null,
		isDeferredForCurrentTqms: Boolean(root.isDeferredForCurrentTqms),
		blacklist: {
			isBlacklisted: Boolean(blacklistRec?.isBlacklisted),
			reason: asText(blacklistRec?.reason) || null,
			matchedVia: asText(blacklistRec?.matchedVia) || null,
		},
		permissions: {
			canReconcile: permissionsRec?.canReconcile !== false,
			canConfirmNumberChange: permissionsRec?.canConfirmNumberChange !== false,
			canChangeOwner: permissionsRec?.canChangeOwner !== false,
			missingPermissions: asStringArray(permissionsRec?.missingPermissions),
		},
		requiresVehicleDecision: Boolean(root.requiresVehicleDecision),
		requiresOwnerDecision: Boolean(root.requiresOwnerDecision),
		diffs: normalizeDiffs(root.diffs),
		billingVehicle,
		tqmsVehicle,
		similarCandidates: mapEvaluatedSimilarCandidates(root.similarCandidates),
		routePermit: routePermitRec
			? {
				route: asText(routePermitRec.route),
				expiryBs: asText(routePermitRec.expiryBs) || null,
				expiryAd: asText(routePermitRec.expiryAd) || null,
				cached: Boolean(routePermitRec.cached),
			}
			: null,
		raw: root,
	};
}

export function buildVehicleResourceDocumentFromEvaluation(
	evaluation: EvaluateReconciliationResponse,
	billingVehicle: BillingVehicle,
): VehicleResourceDocument {
	const resourceId = evaluation.vehicleResourceId || billingVehicle.vehicleResourceId || billingVehicle.id;
	const innerContent: JsonRecord = {
		...billingVehicle.resourceContent,
		...(evaluation.vehicleUid ? { vehicleUid: evaluation.vehicleUid } : {}),
	};
	const externalContent: JsonRecord = {
		...(evaluation.vehicleUid ? { vehicleUid: evaluation.vehicleUid } : {}),
		...(evaluation.tqmsFingerprint ? { reconciledTqmsFingerprint: evaluation.tqmsFingerprint } : {}),
	};
	return {
		id: resourceId,
		resource: {
			id: resourceId,
			resource_name: 'VehicleResource',
			...(evaluation.version !== null ? { version: evaluation.version } : {}),
			inner_content: innerContent,
			external_content: externalContent,
		},
		innerContent,
		externalContent,
	};
}

export function parseCommitReconciliationResponse(
	payload: unknown,
	fallbackVehicle?: BillingVehicle | null,
): CommitReconciliationResponse {
	const root = unwrapV2ResponsePayload(payload);
	const version = asNumber(root.version);
	const vehicleUid = asText(root.vehicleUid) || null;
	const vehicleResourceId = asText(root.vehicleResourceId) || null;
	const billingVehicle = mapEvaluatedVehicleToBillingVehicle(
		root.billingVehicle,
		fallbackVehicle,
	);
	if (billingVehicle) {
		if (vehicleResourceId && !billingVehicle.vehicleResourceId) {
			billingVehicle.vehicleResourceId = vehicleResourceId;
		}
		if (vehicleUid && !billingVehicle.vehicleUid) {
			billingVehicle.vehicleUid = vehicleUid;
		}
		if (version !== null) {
			billingVehicle.vehicleResourceVersion = version;
		}
	}

	return {
		success: root.success !== false,
		version,
		vehicleUid,
		vehicleResourceId,
		billingVehicle,
		historyRecordId: asText(root.historyRecordId) || null,
		auditTrailId: asText(root.auditTrailId) || null,
	};
}
