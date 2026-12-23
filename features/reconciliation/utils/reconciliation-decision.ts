import {
	readVehicleResource,
	updateVehicleResource,
	type VehicleResourceDocument,
} from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import { recordVehicleHistory } from '@/features/vehicle/history/api/vehicle-history.api';
import type {
	RecordVehicleHistoryInput,
	VehicleHistoryChangeType,
	VehicleHistoryChangedField,
} from '@/features/vehicle/history/types/vehicle-history.types';
import type {
	OwnerChangeType,
	ReconciliationFieldDiff,
	ReconciliationOption,
} from '../types/reconciliation.types';
import {
	cleanVehicleInnerContent,
	isOwnerReconciliationDiff,
	prepareNewMemberPayload,
	prepareOwnerChangePayload,
	prepareTqmsUpdatePayload,
	recordReconciledVehicleSnapshot,
} from './reconciliation-helpers';

export type ReconciliationDecisionAttempt = {
	option: ReconciliationOption | null;
	ownerChangeType: OwnerChangeType | null;
	reason: string;
	performedBy: string;
	billingVehicle: BillingVehicle;
	tqmsVehicle: BillingVehicle;
	billingResource: VehicleResourceDocument;
	diffs: ReconciliationFieldDiff[];
	timestamp?: string;
};

type PreparedVehiclePayload = {
	innerContent: Record<string, unknown>;
	externalContent: Record<string, unknown>;
};

export type ReconciliationAttemptCheckpoint = {
	key: string;
	timestamp: string;
	resourceUpdated: boolean;
	historyRecorded: boolean;
	targetResource: VehicleResourceDocument;
	preparedPayload?: PreparedVehiclePayload;
	updatedVehicle: BillingVehicle;
};

function toDbIdValue(id: string): string | number {
	const trimmed = id.trim();
	return /^\d+$/u.test(trimmed) ? Number(trimmed) : trimmed;
}

function resolveStableVehicleUid(params: {
	billingResource: VehicleResourceDocument;
	billingVehicle: BillingVehicle;
	tqmsVehicle: BillingVehicle;
}): string {
	const existingUid = [
		params.billingResource.innerContent?.vehicleUid,
		params.billingResource.externalContent?.vehicleUid,
	].find((value): value is string => typeof value === 'string' && Boolean(value.trim()));
	if (existingUid) {
		return existingUid.trim();
	}
	const stableVehicleId = (
		params.tqmsVehicle.tqmsVehicleId
		|| params.billingVehicle.tqmsVehicleId
		|| params.billingResource.id
	).trim();
	return `VUID-${stableVehicleId}`;
}

function resolveHistoryChangeType(
	option: ReconciliationOption | null,
	diffs: readonly ReconciliationFieldDiff[],
): VehicleHistoryChangeType {
	if (option === 'UPDATE_TQMS' || option === 'CREATE_NEW_MEMBER') {
		if (diffs.some((diff) => diff.key === 'tqmsVehicleId' && diff.isChanged)) {
			return 'IDENTITY_CHANGE';
		}
		if (diffs.some((diff) => diff.key === 'vehicleNumber' && diff.isChanged)) {
			return 'VEHICLE_NUMBER_CHANGE';
		}
	}
	if (option === 'CREATE_NEW_MEMBER') {
		return 'IDENTITY_CHANGE';
	}
	return 'UPDATE';
}

function formatReconciliationHistoryReason(
	option: ReconciliationOption | null,
	ownerChangeType: OwnerChangeType | null,
	reason: string,
): string {
	const decisionTag =
		option === 'CREATE_NEW_MEMBER'
			? 'CREATE_NEW_MEMBER'
			: option === 'UPDATE_TQMS'
				? ownerChangeType
					? `UPDATE_TQMS:${ownerChangeType}`
					: 'UPDATE_TQMS'
				: (ownerChangeType ?? 'KEEP_BILLING');
	const keepsExistingVehicle = option === null || option === 'KEEP_BILLING';
	const baseReason =
		reason.trim() ||
		(keepsExistingVehicle && !ownerChangeType ? 'Billing विवरण यथावत राखियो' : '');
	if (!baseReason) {
		return `[${decisionTag}]`;
	}
	if (baseReason.startsWith(`[${decisionTag}]`)) {
		return baseReason;
	}
	return `[${decisionTag}] ${baseReason}`;
}

function selectAppliedDiffs(
	option: ReconciliationOption | null,
	ownerChangeType: OwnerChangeType | null,
	diffs: readonly ReconciliationFieldDiff[],
): VehicleHistoryChangedField[] {
	if ((option === null || option === 'KEEP_BILLING') && !ownerChangeType) {
		return [];
	}

	return diffs
		.filter((diff) => {
			if (!diff.isChanged) return false;
			if (option === null || option === 'KEEP_BILLING') {
				return isOwnerReconciliationDiff(diff);
			}
			if (option === 'UPDATE_TQMS') {
				return Boolean(ownerChangeType) || !isOwnerReconciliationDiff(diff);
			}
			return true;
		})
		.map((diff) => ({
			field: diff.key,
			before: diff.billingValue,
			after: diff.tqmsValue,
		}));
}

function resolveUpdatedVehicleAndPayload(input: ReconciliationDecisionAttempt): {
	preparedPayload?: PreparedVehiclePayload;
	updatedVehicle: BillingVehicle;
} {
	const {
		option,
		ownerChangeType,
		reason,
		performedBy,
		billingVehicle,
		tqmsVehicle,
		billingResource,
		diffs,
	} = input;

	const preservedTypeId = (
		billingVehicle.tqmsVehicleTypeId?.trim()
		|| tqmsVehicle.tqmsVehicleTypeId?.trim()
		|| ''
	);
	const preservedCategoryId = (
		billingVehicle.vehicleCategoryId?.trim()
		|| tqmsVehicle.vehicleCategoryId?.trim()
		|| undefined
	);
	const preservedCategoryName = (
		billingVehicle.vehicleCategoryName?.trim()
		|| tqmsVehicle.vehicleCategoryName?.trim()
		|| undefined
	);
	const preservedCategoryFields = {
		tqmsVehicleTypeId: preservedTypeId,
		...(preservedCategoryId ? { vehicleCategoryId: preservedCategoryId } : {}),
		...(preservedCategoryName ? { vehicleCategoryName: preservedCategoryName } : {}),
	};

	if ((option === null || option === 'KEEP_BILLING') && !ownerChangeType) {
		return {
			updatedVehicle: {
				...billingVehicle,
				...preservedCategoryFields,
				vehicleResourceId: billingResource.id,
				cacheId: billingVehicle.cacheId?.trim() || billingResource.id,
			},
		};
	}

	if (option === null || option === 'KEEP_BILLING') {
		if (!ownerChangeType) {
			return {
				updatedVehicle: {
					...billingVehicle,
					...preservedCategoryFields,
					vehicleResourceId: billingResource.id,
					cacheId: billingVehicle.cacheId?.trim() || billingResource.id,
				},
			};
		}
		const preparedPayload = prepareOwnerChangePayload(
			billingResource,
			tqmsVehicle,
			diffs,
			ownerChangeType,
			performedBy,
			reason,
		);
		return {
			preparedPayload,
			updatedVehicle: {
				...billingVehicle,
				...preservedCategoryFields,
				vehicleResourceId: billingResource.id,
				cacheId: billingVehicle.cacheId?.trim() || billingResource.id,
				ownerName: tqmsVehicle.ownerName,
				operatorName: tqmsVehicle.operatorName,
				phone: tqmsVehicle.phone,
				ownerAddress: tqmsVehicle.ownerAddress,
				branch: tqmsVehicle.branch,
				resourceContent: {
					...billingVehicle.resourceContent,
					Owners: tqmsVehicle.resourceContent.Owners ?? tqmsVehicle.resourceContent.owners,
				},
			},
		};
	}

	if (option === 'UPDATE_TQMS') {
		const preparedPayload = prepareTqmsUpdatePayload(
			billingResource,
			tqmsVehicle,
			diffs,
			performedBy,
			reason,
			ownerChangeType,
		);
		const ownersApplied = ownerChangeType !== null;
		return {
			preparedPayload,
			updatedVehicle: {
				...tqmsVehicle,
				...preservedCategoryFields,
				...(ownersApplied
					? {}
					: {
							ownerName: billingVehicle.ownerName,
							operatorName: billingVehicle.operatorName,
							phone: billingVehicle.phone,
							ownerAddress: billingVehicle.ownerAddress,
							resourceContent: {
								...tqmsVehicle.resourceContent,
								Owners: preparedPayload.innerContent.Owners
									?? billingVehicle.resourceContent.Owners
									?? billingVehicle.resourceContent.owners,
							},
						}),
				id: billingResource.id,
				vehicleResourceId: billingResource.id,
				cacheId: billingVehicle.cacheId?.trim() || billingResource.id,
				smsPhone: billingVehicle.smsPhone || tqmsVehicle.smsPhone,
			},
		};
	}

	if (option === 'CREATE_NEW_MEMBER') {
		const preparedPayload = prepareNewMemberPayload(
			billingResource,
			tqmsVehicle,
			diffs,
			performedBy,
			reason,
		);
		return {
			preparedPayload,
			updatedVehicle: {
				...tqmsVehicle,
				...preservedCategoryFields,
				id: billingResource.id,
				vehicleResourceId: billingResource.id,
				cacheId: billingVehicle.cacheId?.trim() || billingResource.id,
				smsPhone: tqmsVehicle.smsPhone || billingVehicle.smsPhone,
			},
		};
	}

	throw new Error('अमान्य विकल्प चयन गरियो।');
}

export function buildReconciliationAttemptKey(input: ReconciliationDecisionAttempt): string {
	const diffsSignature = input.diffs
		.filter((diff) => diff.isChanged)
		.map((diff) => `${diff.key}:${diff.billingValue}=>${diff.tqmsValue}`)
		.join('|');
	return JSON.stringify([
		input.billingResource.id,
		input.billingVehicle.tqmsVehicleId,
		input.tqmsVehicle.tqmsVehicleId,
		input.billingVehicle.vehicleNumber,
		input.tqmsVehicle.vehicleNumber,
		input.option ?? 'KEEP_BILLING',
		input.ownerChangeType ?? 'NONE',
		input.reason.trim(),
		diffsSignature,
	]);
}

export function buildReconciliationVehicleHistoryPayload(
	input: ReconciliationDecisionAttempt & {
		resultingInnerContent: Record<string, unknown>;
		timestamp: string;
	},
): RecordVehicleHistoryInput {
	const {
		option,
		ownerChangeType,
		reason,
		performedBy,
		billingVehicle,
		tqmsVehicle,
		billingResource,
		diffs,
		resultingInnerContent,
		timestamp,
	} = input;

	const dbId = toDbIdValue(billingResource.id);
	const previousVehicleId = (
		billingVehicle.tqmsVehicleId
		|| String(billingResource.innerContent.VehicleId ?? billingResource.id)
	).trim();
	const keepsExistingVehicle = option === null || option === 'KEEP_BILLING';
	const newVehicleId = keepsExistingVehicle
		? previousVehicleId
		: (tqmsVehicle.tqmsVehicleId || previousVehicleId).trim();
	const previousVehicleNumber = billingVehicle.vehicleNumber.trim();
	const newVehicleNumber = keepsExistingVehicle
		? previousVehicleNumber
		: (tqmsVehicle.vehicleNumber.trim() || previousVehicleNumber);

	return {
		vehicleUid: resolveStableVehicleUid({ billingResource, billingVehicle, tqmsVehicle }),
		previousDbId: dbId,
		newDbId: dbId,
		previousVehicleId,
		newVehicleId,
		previousVehicleNumber,
		newVehicleNumber,
		changeType: resolveHistoryChangeType(option, diffs),
		reason: formatReconciliationHistoryReason(option, ownerChangeType, reason),
		changedBy: performedBy.trim() || 'System',
		timestamp,
		changedFields: selectAppliedDiffs(option, ownerChangeType, diffs),
		snapshot: cleanVehicleInnerContent(resultingInnerContent),
	};
}

export async function executeReconciliationDecision(
	input: ReconciliationDecisionAttempt,
	checkpoints: Map<string, ReconciliationAttemptCheckpoint>,
): Promise<BillingVehicle> {
	const key = buildReconciliationAttemptKey(input);
	let checkpoint = checkpoints.get(key);
	if (!checkpoint) {
		const willUpdateResource = Boolean(
			input.ownerChangeType || (input.option !== null && input.option !== 'KEEP_BILLING'),
		);
		let effectiveBillingResource = input.billingResource;
		if (willUpdateResource && input.billingResource.id.trim()) {
			const liveResource = await readVehicleResource(
				input.tqmsVehicle.tqmsVehicleId || input.billingVehicle.tqmsVehicleId,
				input.billingVehicle.vehicleNumber,
				input.billingResource.id,
			).catch(() => null);
			if (liveResource) {
				const liveInner = cleanVehicleInnerContent(liveResource.innerContent);
				const inputInner = cleanVehicleInnerContent(input.billingResource.innerContent);
				effectiveBillingResource = {
					...liveResource,
					innerContent: {
						...liveInner,
						...inputInner,
						...(inputInner.metadata === undefined && liveInner.metadata !== undefined
							? { metadata: liveInner.metadata }
							: {}),
					},
					externalContent: {
						...liveResource.externalContent,
						...input.billingResource.externalContent,
					},
				};
			}
		}

		const { preparedPayload, updatedVehicle } = resolveUpdatedVehicleAndPayload({
			...input,
			billingResource: effectiveBillingResource,
		});
		checkpoint = {
			key,
			timestamp: input.timestamp ?? new Date().toISOString(),
			resourceUpdated: false,
			historyRecorded: false,
			targetResource: effectiveBillingResource,
			...(preparedPayload ? { preparedPayload } : {}),
			updatedVehicle,
		};
		checkpoints.set(key, checkpoint);
	}

	if (checkpoint.preparedPayload && !checkpoint.resourceUpdated) {
		await updateVehicleResource(
			checkpoint.targetResource,
			checkpoint.preparedPayload.innerContent,
			checkpoint.preparedPayload.externalContent,
		);
		checkpoint.resourceUpdated = true;
	}

	if (!checkpoint.historyRecorded) {
		const historyPayload = buildReconciliationVehicleHistoryPayload({
			...input,
			billingResource: checkpoint.targetResource,
			resultingInnerContent: checkpoint.preparedPayload
				? checkpoint.preparedPayload.innerContent
				: checkpoint.targetResource.innerContent,
			timestamp: checkpoint.timestamp,
		});
		try {
			await recordVehicleHistory(historyPayload);
			checkpoint.historyRecorded = true;
		} catch (error) {
			if (checkpoint.resourceUpdated && checkpoint.preparedPayload) {
				const detail = error instanceof Error ? error.message : 'अज्ञात त्रुटि';
				throw new Error(
					`सवारी विवरण सुरक्षित भयो, तर सवारी इतिहास रेकर्ड गर्न सकिएन (पुनः प्रयास गर्दा इतिहास दोहोरिने छैन): ${detail}`,
				);
			}
			throw error;
		}
	}

	if (checkpoint.preparedPayload) {
		recordReconciledVehicleSnapshot({
			cacheId: checkpoint.targetResource.id,
			tqmsVehicleId: input.tqmsVehicle.tqmsVehicleId || input.billingVehicle.tqmsVehicleId,
			innerContent: checkpoint.preparedPayload.innerContent,
			externalContent: checkpoint.preparedPayload.externalContent,
			previousInnerContent: checkpoint.targetResource.innerContent,
		});
	}

	return checkpoint.updatedVehicle;
}
